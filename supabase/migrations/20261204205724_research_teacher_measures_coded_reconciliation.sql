-- Coded numeric teacher responses only. Original survey exports stay in authorized research storage.
create schema research_measures_private;
revoke all on schema research_measures_private from public,anon,authenticated;
create table research_measures_private.import_batches(
 id uuid primary key default gen_random_uuid(),
 measure text not null check(measure in ('tses_pre','tses_post','urp_ir','weekly_teacher_report')),
 source_kind text not null check(source_kind in ('qualtrics','paper')),
 mapping jsonb not null check(jsonb_typeof(mapping)='object'),
 rationale text not null check(char_length(btrim(rationale)) between 1 and 700),
 scoring_version text not null default 'mr-measures-2026-12-04-v1',
 storage_confirmed boolean not null check(storage_confirmed),
 mapping_confirmed boolean not null check(mapping_confirmed),
 imported_by uuid not null references auth.users(id),
 imported_at timestamptz not null default clock_timestamp()
);
create table research_measures_private.responses(
 id uuid primary key default gen_random_uuid(),
 batch_id uuid not null references research_measures_private.import_batches(id) on delete restrict,
 participant_id uuid not null,
 case_id uuid not null,
 measure text not null check(measure in ('tses_pre','tses_post','urp_ir','weekly_teacher_report')),
 source_kind text not null check(source_kind in ('qualtrics','paper')),
 source_ref text not null check(source_ref ~ '^(R_|PAPER_)[A-Za-z0-9_-]{3,100}$'),
 response_date date not null,
 finished boolean not null,
 week_number integer,
 week_start date,
 items jsonb not null check(jsonb_typeof(items)='array'),
 revision_number integer not null check(revision_number>=1),
 prior_revision_id uuid unique references research_measures_private.responses(id) on delete restrict,
 recorded_at timestamptz not null default clock_timestamp(),
 foreign key(participant_id,case_id) references public.participants(id,case_id) on delete restrict,
 check((measure='weekly_teacher_report' and week_number>0 and week_start is not null and extract(isodow from week_start)=1) or
 (measure<>'weekly_teacher_report' and week_number is null and week_start is null)),
 check((revision_number=1 and prior_revision_id is null) or (revision_number>1 and prior_revision_id is not null)),
 check(jsonb_array_length(items)=case measure when 'urp_ir' then 29 when 'weekly_teacher_report' then 7 else 12 end)
);
create unique index teacher_measure_revision_key on research_measures_private.responses(case_id,measure,coalesce(week_start,date '0001-01-01'),revision_number);
create index teacher_measure_source_key on research_measures_private.responses(measure,source_kind,source_ref);
alter table research_measures_private.import_batches enable row level security;
alter table research_measures_private.responses enable row level security;
revoke all on all tables in schema research_measures_private from public,anon,authenticated;
create function research_measures_private.immutable_record() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Teacher measure history is append-only' using errcode='55000';end $$;
create trigger immutable_teacher_measure_import before update or delete on research_measures_private.import_batches for each row execute function research_measures_private.immutable_record();
create trigger immutable_teacher_measure_response before update or delete on research_measures_private.responses for each row execute function research_measures_private.immutable_record();

-- Match the existing weekly report URL's intervention-week numbering, including partial calendar weeks.
create function research_measures_private.reporting_weeks(target_case uuid) returns table(week_number integer,week_start date)
language sql stable set search_path='' as $$
 with phases as (
  select distinct on(effective_date) phase,effective_date from public.research_case_phase_events where case_id=target_case
  order by effective_date,recorded_at desc,id desc
 ), first_iv as (
  select min(effective_date) start_day from phases where phase='intervention' and effective_date<=(now() at time zone 'America/Denver')::date
 ), span as (
  select start_day,least(coalesce((select min(effective_date)-1 from phases where effective_date>start_day and phase<>'intervention'),(now() at time zone 'America/Denver')::date),(now() at time zone 'America/Denver')::date) end_day from first_iv
 ), weeks as (
  select g::date monday from span cross join lateral generate_series(start_day-(extract(isodow from start_day)::int-1),end_day,interval '7 days') g
  where start_day is not null and end_day>=start_day and exists(select 1 from generate_series(g::date,g::date+4,interval '1 day') d where public.is_mr_dissertation_study_day(d::date))
 )
 select row_number() over(order by monday)::integer,monday from weeks
$$;
create function research_measures_private.real_participant(code text) returns uuid language sql stable set search_path='' as $$
 select p.id from public.participants p join public.cases c on c.id=p.case_id
 where p.participant_code=code and p.is_test is false
 and p.participant_code ~ '^MR-[A-Za-z0-9_-]{1,40}$'
 and p.participant_code !~* '^(MR|CASE)[-_]?(QA|DEMO|TEST)([-_]|$)'
 and c.case_code !~* '^(MR|CASE)[-_]?(QA|DEMO|TEST)([-_]|$)'
 and not exists(select 1 from public.participants q where q.case_id=p.case_id and q.id<>p.id)
$$;
create function research_measures_private.validate_items(target_measure text,items jsonb) returns void language plpgsql immutable set search_path='' as $$
declare n integer; ceiling integer; v jsonb;
begin
 n:=case target_measure when 'tses_pre' then 12 when 'tses_post' then 12 when 'urp_ir' then 29 when 'weekly_teacher_report' then 7 end;
 ceiling:=case target_measure when 'tses_pre' then 9 when 'tses_post' then 9 when 'urp_ir' then 6 when 'weekly_teacher_report' then 5 end;
 if n is null or jsonb_typeof(items) is distinct from 'array' then raise exception 'Invalid instrument or item array' using errcode='22023';end if;
 if jsonb_array_length(items)<>n then raise exception 'Exact instrument item count required' using errcode='22023';end if;
 for v in select value from jsonb_array_elements(items) loop
   if v='null'::jsonb then continue;end if;
   if jsonb_typeof(v)<>'number' or (v#>>'{}') !~ '^[1-9]$' or (v#>>'{}')::integer>ceiling then raise exception 'Use original integer scale values or null for skipped items' using errcode='22023';end if;
 end loop;
end $$;
revoke all on all functions in schema research_measures_private from public,anon,authenticated;

-- All rows are validated and committed atomically; duplicate exports are idempotent.
create function public.research_admin_import_teacher_measures(target_measure text,target_source text,target_mapping jsonb,target_rows jsonb,target_rationale text,storage_confirmed boolean,mapping_confirmed boolean,allow_revision boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare n integer; required_keys text[]; field_name text; col jsonb; row_data jsonb; code text; ref text; pid uuid; cid uuid;
 d date; weeknum integer; monday date; prior research_measures_private.responses%rowtype; bid uuid; items jsonb; finished boolean; prior_key uuid;
 inserted integer:=0; revised integer:=0; unchanged integer:=0; seen_keys text[]:=array[]::text[]; row_key text;
 today date:=(now() at time zone 'America/Denver')::date;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if storage_confirmed is distinct from true or mapping_confirmed is distinct from true or coalesce(char_length(btrim(target_rationale)),0) not between 1 and 700 then raise exception 'Confirm approved storage, coding, source mapping and review rationale' using errcode='22023';end if;
 n:=case target_measure when 'tses_pre' then 12 when 'tses_post' then 12 when 'urp_ir' then 29 when 'weekly_teacher_report' then 7 end;
 if n is null or target_source is null or target_source not in ('qualtrics','paper') or jsonb_typeof(target_rows) is distinct from 'array' or jsonb_typeof(target_mapping) is distinct from 'object' then raise exception 'Invalid import request' using errcode='22023';end if;
 if jsonb_array_length(target_rows) not between 1 and 500 then raise exception 'Review 1–500 coded rows per batch' using errcode='22023';end if;
 required_keys:=array['participant_code','source_ref','response_date','finished']||(select array_agg('q'||i::text order by i) from generate_series(1,n) i);
 if target_measure='weekly_teacher_report' then required_keys:=required_keys||array['week_number'];end if;
 if (select array_agg(k order by k) from jsonb_object_keys(target_mapping) k) is distinct from (select array_agg(k order by k) from unnest(required_keys) k)
 then raise exception 'An explicit mapping for every item and required metadata field is required' using errcode='22023';end if;
 foreach field_name in array required_keys loop
  col:=target_mapping->field_name;
  if jsonb_typeof(col)<>'number' or (col#>>'{}') !~ '^[0-9]{1,4}$' or (col#>>'{}')::integer>999 then raise exception 'Invalid source-column mapping' using errcode='22023';end if;
 end loop;
 if (select count(distinct value) from jsonb_each(target_mapping))<>cardinality(required_keys) then raise exception 'Each mapped source column must be distinct' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('mr-teacher-measures-v1'));
 for row_data in select value from jsonb_array_elements(target_rows) loop
   if jsonb_typeof(row_data) is distinct from 'object' or row_data-array['participant_code','source_ref','response_date','finished','week_number','items','expected_prior_id']<>'{}'::jsonb
   then raise exception 'Unexpected response fields: only coded numeric data may be imported' using errcode='22023';end if;
   code:=row_data->>'participant_code';ref:=row_data->>'source_ref';items:=row_data->'items';
   pid:=research_measures_private.real_participant(code);
   if pid is null then raise exception 'Unknown, ambiguous or QA participant code; no rows imported' using errcode='22023';end if;
   select p.case_id into cid from public.participants p where p.id=pid;
   if ref is null or ref !~ '^(R_|PAPER_)[A-Za-z0-9_-]{3,100}$' or (target_source='qualtrics' and ref not like 'R\_%' escape '\') or (target_source='paper' and ref not like 'PAPER\_%' escape '\') then raise exception 'Use an opaque response reference matching the source type' using errcode='22023';end if;
   if coalesce(row_data->>'response_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or jsonb_typeof(row_data->'finished') is distinct from 'boolean' then raise exception 'A date and explicit completion status are required' using errcode='22023';end if;
   d:=(row_data->>'response_date')::date;finished:=(row_data->>'finished')::boolean;
   if d>today or d<date '2026-01-01' then raise exception 'Response date outside the study review window' using errcode='22023';end if;
   perform research_measures_private.validate_items(target_measure,items);
   monday:=null;weeknum:=null;
   if target_measure='weekly_teacher_report' then
     if jsonb_typeof(row_data->'week_number') is distinct from 'number' or coalesce(row_data->>'week_number','') !~ '^[1-9][0-9]?$' then raise exception 'A coded intervention week number is required' using errcode='22023';end if;
     weeknum:=(row_data->>'week_number')::integer;
     select w.week_start into monday from research_measures_private.reporting_weeks(cid) w where w.week_number=weeknum;
     if monday is null or d<monday then raise exception 'Week number does not match an actual intervention reporting week; review phase history and survey date' using errcode='22023';end if;
   elsif row_data->>'week_number' is not null then raise exception 'Only weekly reports have an intervention week number' using errcode='22023';end if;
   row_key:=cid::text||':'||coalesce(monday::text,'single');
   if row_key=any(seen_keys) then raise exception 'Multiple rows for the same participant and measure occasion. Select the intended response before importing' using errcode='22023';end if;
   seen_keys:=array_append(seen_keys,row_key);
   if exists(select 1 from research_measures_private.responses r where r.measure=target_measure and r.source_kind=target_source and r.source_ref=ref and (r.case_id<>cid or r.participant_id<>pid or r.week_start is distinct from monday)) then raise exception 'Response reference belongs to another coded record or reporting week' using errcode='22023';end if;
   -- Also prevent two rows in one batch reusing an external reference.
   if (select count(*) from jsonb_array_elements(target_rows) a where a->>'source_ref'=ref)>1 then raise exception 'Repeated source response reference in the batch' using errcode='22023';end if;
   select * into prior from research_measures_private.responses r where r.case_id=cid and r.measure=target_measure and r.week_start is not distinct from monday order by revision_number desc limit 1;
   if found and prior.source_kind=target_source and prior.source_ref=ref and prior.response_date=d and prior.finished=finished and prior.items=items and prior.week_number is not distinct from weeknum then unchanged:=unchanged+1;continue;end if;
   prior_key:=nullif(row_data->>'expected_prior_id','')::uuid;
   if prior.id is not null and (allow_revision is distinct from true or prior_key is distinct from prior.id) then raise exception 'A current response already exists. Refresh, review and explicitly authorize a new revision' using errcode='55000';end if;
   if prior.id is null and prior_key is not null then raise exception 'Current response changed; refresh before importing' using errcode='55000';end if;
   if bid is null then insert into research_measures_private.import_batches(measure,source_kind,mapping,rationale,storage_confirmed,mapping_confirmed,imported_by)
   values(target_measure,target_source,target_mapping,btrim(target_rationale),true,true,auth.uid()) returning id into bid;end if;
   insert into research_measures_private.responses(batch_id,participant_id,case_id,measure,source_kind,source_ref,response_date,finished,week_number,week_start,items,revision_number,prior_revision_id)
   values(bid,pid,cid,target_measure,target_source,ref,d,finished,weeknum,monday,items,coalesce(prior.revision_number,0)+1,prior.id);
   if prior.id is null then inserted:=inserted+1;else revised:=revised+1;end if;
 end loop;
 return jsonb_build_object('batch_id',bid,'inserted',inserted,'revised',revised,'unchanged',unchanged);
end $$;
revoke all on function public.research_admin_import_teacher_measures(text,text,jsonb,jsonb,text,boolean,boolean,boolean) from public,anon,authenticated;
grant execute on function public.research_admin_import_teacher_measures(text,text,jsonb,jsonb,text,boolean,boolean,boolean) to authenticated;

-- Restricted administration projection; no survey tokens, identities, free-text responses, or raw Qualtrics files.
create function public.research_admin_teacher_measures_dashboard() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare case_rows jsonb; response_rows jsonb;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 select coalesce(jsonb_agg(jsonb_build_object('case_id',c.id,'study_id',p.participant_code,'archived',c.archived_at is not null,
 'phase_history',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'phase',e.phase,'effective_date',e.effective_date,'recorded_at',e.recorded_at) order by e.effective_date,e.recorded_at,e.id) from public.research_case_phase_events e where e.case_id=c.id),'[]'::jsonb),
 'measures',coalesce((select jsonb_agg(jsonb_build_object('measure_key',e.measure_key,'status',e.status,'completed_on',e.completed_on)) from (select distinct on(measure_key) measure_key,status,completed_on from public.research_measure_events where case_id=c.id order by measure_key,recorded_at desc,id desc) e),'[]'::jsonb),
 'weeks',coalesce((select jsonb_agg(jsonb_build_object('week_number',w.week_number,'week_start',w.week_start,'link_issued_at',q.link_issued_at,'completed_at',q.completed_at) order by w.week_number)
 from research_measures_private.reporting_weeks(c.id) w left join lateral(select a.link_issued_at,a.completed_at from public.participant_weekly_checkins a where a.case_id=c.id and a.participant_id=p.id and a.week_start=w.week_start and a.qa_mode is false order by a.created_at desc limit 1) q on true),'[]'::jsonb)
 ) order by p.participant_code),'[]'::jsonb) into case_rows
 from public.participants p join public.cases c on c.id=p.case_id where research_measures_private.real_participant(p.participant_code)=p.id;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'case_id',r.case_id,'study_id',p.participant_code,'measure',r.measure,'source_kind',r.source_kind,'source_ref',r.source_ref,'response_date',r.response_date,'finished',r.finished,'week_number',r.week_number,'week_start',r.week_start,'items',r.items,'revision_number',r.revision_number,'prior_revision_id',r.prior_revision_id,'recorded_at',r.recorded_at,'batch_id',b.id,'mapping',b.mapping,'scoring_version',b.scoring_version,'rationale',b.rationale,'is_current',not exists(select 1 from research_measures_private.responses q where q.prior_revision_id=r.id)) order by r.recorded_at desc,r.id desc),'[]'::jsonb) into response_rows
 from research_measures_private.responses r join public.participants p on p.id=r.participant_id and p.case_id=r.case_id join research_measures_private.import_batches b on b.id=r.batch_id
 where research_measures_private.real_participant(p.participant_code)=p.id;
 return jsonb_build_object('cases',case_rows,'responses',response_rows,'scoring_version','mr-measures-2026-12-04-v1');
end $$;
revoke all on function public.research_admin_teacher_measures_dashboard() from public,anon,authenticated;
grant execute on function public.research_admin_teacher_measures_dashboard() to authenticated;
