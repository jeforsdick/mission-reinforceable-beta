-- Independent delivery reliability. Private storage; explicitly scoped RPCs are the only browser entry points.
create schema research_delivery_private;
revoke all on schema research_delivery_private from public,anon,authenticated;
create table research_delivery_private.reviewer_authorizations (
 id uuid primary key default gen_random_uuid(),
 observer_id uuid not null references public.research_observers(id) on delete restrict,
 reviewer_user_id uuid not null references auth.users(id) on delete restrict,
 enabled boolean not null,
 training_date date,
 decision_note text not null check(char_length(btrim(decision_note)) between 1 and 700),
 recorded_by uuid not null references auth.users(id),
 recorded_at timestamptz not null default clock_timestamp(),
 check(not enabled or training_date is not null)
);
create table research_delivery_private.assignments (
 id uuid primary key default gen_random_uuid(),
 primary_review_id uuid not null references public.mr_procedural_fidelity_reviews(id) on delete restrict,
 observer_id uuid not null references public.research_observers(id) on delete restrict,
 reviewer_user_id uuid not null references auth.users(id) on delete restrict,
 authorization_id uuid not null references research_delivery_private.reviewer_authorizations(id) on delete restrict,
 evidence_snapshot jsonb not null check(jsonb_typeof(evidence_snapshot)='object'),
 sample_reason text not null check(char_length(btrim(sample_reason)) between 1 and 700),
 assigned_by uuid not null references auth.users(id),
 assigned_at timestamptz not null default clock_timestamp(),
 cancelled_at timestamptz,
 cancelled_by uuid references auth.users(id),
 cancellation_reason text check(char_length(btrim(cancellation_reason)) between 1 and 700),
 check((cancelled_at is null and cancelled_by is null and cancellation_reason is null) or
 (cancelled_at is not null and cancelled_by is not null and cancellation_reason is not null))
);
create unique index delivery_assignment_active_revision on research_delivery_private.assignments(primary_review_id) where cancelled_at is null;
create table research_delivery_private.submissions (
 id uuid primary key default gen_random_uuid(),
 assignment_id uuid not null unique references research_delivery_private.assignments(id) on delete restrict,
 reviewer_user_id uuid not null references auth.users(id),
 components jsonb not null check(jsonb_typeof(components)='object'),
 independent_attestation boolean not null check(independent_attestation),
 agreements smallint not null check(agreements>=0),
 disagreements smallint not null check(disagreements>=0),
 both_na smallint not null check(both_na>=0 and both_na<=agreements),
 agreement_percent numeric(5,2) not null check(agreement_percent between 0 and 100),
 comparable_agreement_percent numeric(5,2) check(comparable_agreement_percent between 0 and 100),
 scoring_rule text not null default 'exact-yes-no-na-v1' check(scoring_rule='exact-yes-no-na-v1'),
 submitted_at timestamptz not null default clock_timestamp(),
 check(agreements+disagreements in (2,3))
);
alter table research_delivery_private.reviewer_authorizations enable row level security;
alter table research_delivery_private.assignments enable row level security;
alter table research_delivery_private.submissions enable row level security;
revoke all on all tables in schema research_delivery_private from public,anon,authenticated;
create index delivery_authorization_lookup on research_delivery_private.reviewer_authorizations(observer_id,recorded_at desc,id desc);
create index delivery_assignment_reviewer on research_delivery_private.assignments(reviewer_user_id);
create function research_delivery_private.immutable_record() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Independent reliability history is append-only' using errcode='55000';end $$;
create trigger immutable_delivery_authorization before update or delete on research_delivery_private.reviewer_authorizations for each row execute function research_delivery_private.immutable_record();
create trigger immutable_delivery_submission before update or delete on research_delivery_private.submissions for each row execute function research_delivery_private.immutable_record();

create function research_delivery_private.account_for(target_observer uuid) returns uuid language sql stable set search_path='' as $$
 select a.auth_user_id from public.research_observer_accounts a
 join public.research_observers o on o.id=a.observer_id and o.active and o.observer_type='trained_observer'
 left join public.research_observer_clearance c on c.observer_id=o.id
 where a.observer_id=target_observer and a.active and a.auth_user_id is not null
 and coalesce(c.clearance_status,'pending')<>'revoked'
 -- Reviewer must use an observer-only account; no teacher, coach or research-admin access.
 and not exists(select 1 from public.profiles p where p.id=a.auth_user_id)
$$;
create function research_delivery_private.authorization_for(target_observer uuid) returns uuid language sql stable set search_path='' as $$
 select a.id from (
  select x.* from research_delivery_private.reviewer_authorizations x
  where x.observer_id=target_observer order by x.recorded_at desc,x.id desc limit 1
 ) a where a.enabled and a.reviewer_user_id=research_delivery_private.account_for(target_observer)
$$;
create function research_delivery_private.actual_phase(target_case uuid,target_day date) returns text language sql stable set search_path='' as $$
 select coalesce((select phase from public.research_case_phase_events e where e.case_id=target_case and e.effective_date<=target_day order by e.effective_date desc,e.recorded_at desc,e.id desc limit 1),'prebaseline')
$$;
create function research_delivery_private.component_keys(scope text) returns text[] language sql immutable set search_path='' as $$
 select case scope when 'daily' then array['daily_prompt_delivered','mission_available','functional_access_available'] when 'weekly' then array['weekly_usage_summary_delivered','weekly_teacher_checkin_distributed'] else null end
$$;
create function research_delivery_private.is_current(r public.mr_procedural_fidelity_reviews) returns boolean language sql stable set search_path='' as $$
 select not exists(select 1 from public.mr_procedural_fidelity_reviews q where q.participant_id=r.participant_id and q.case_id=r.case_id and q.review_scope=r.review_scope and coalesce(q.study_date,q.week_start)=coalesce(r.study_date,r.week_start) and (q.reviewed_at,q.id)>(r.reviewed_at,r.id))
$$;
create function research_delivery_private.eligible(r public.mr_procedural_fidelity_reviews) returns boolean language sql stable set search_path='' as $$
 select research_delivery_private.is_current(r)
 and exists(select 1 from public.participants p join public.cases c on c.id=p.case_id where p.id=r.participant_id and p.case_id=r.case_id and p.is_test is false and c.archived_at is null and p.participant_code !~* '^(MR|CASE)[-_]?(QA|DEMO|TEST)([-_]|$)' and c.case_code !~* '^(MR|CASE)[-_]?(QA|DEMO|TEST)([-_]|$)')
 and (case when r.review_scope='daily' then r.study_date<(now() at time zone 'America/Denver')::date and public.is_mr_dissertation_study_day(r.study_date) and research_delivery_private.actual_phase(r.case_id,r.study_date)='intervention'
 when r.review_scope='weekly' then
  exists(select 1 from generate_series(r.week_start,r.week_end,interval '1 day') d where d::date<(now() at time zone 'America/Denver')::date and public.is_mr_dissertation_study_day(d::date) and research_delivery_private.actual_phase(r.case_id,d::date)='intervention')
  and (r.week_end<(now() at time zone 'America/Denver')::date or (r.week_start<(now() at time zone 'America/Denver')::date and research_delivery_private.actual_phase(r.case_id,(now() at time zone 'America/Denver')::date) in ('maintenance','complete','withdrawn')))
 else false end)
 and jsonb_typeof(r.components)='object'
 and (select array_agg(k order by k) from jsonb_object_keys(r.components) k)=(select array_agg(k order by k) from unnest(research_delivery_private.component_keys(r.review_scope)) k)
 and not exists(select 1 from jsonb_each(r.components) j where coalesce(j.value->>'status','') not in ('yes','no','na'))
$$;
-- Allowlist only scalar system facts from the primary review's saved evidence.
-- Exclude suggested scores, narrative, provider identifiers, notes and primary ratings.
create function research_delivery_private.blind_evidence(source jsonb,scope text) returns jsonb
language plpgsql immutable set search_path='' as $$
declare group_name text; fact_key text; v jsonb; facts jsonb; result jsonb:='{}'::jsonb;
begin
 foreach group_name in array (case scope when 'daily' then array['daily_prompt','mission_availability','functional_access'] when 'weekly' then array['weekly_usage_summary','qualtrics_weekly_report'] else array[]::text[] end) loop
   facts:='{}'::jsonb;
   foreach fact_key in array array['recorded','status','attempt_count','last_attempt_at','provider_message_id_present','case_active','participant_active','protected_content_present','protected_content_version','auth_user_linked','active_teacher_profile','non_qa_session_count','link_issued_at','completed_at','qa_mode','week_start','week_end'] loop
     v:=source->group_name->fact_key;
     if jsonb_typeof(v) in ('number','boolean','null') or (jsonb_typeof(v)='string' and ((fact_key='status' and (v#>>'{}') in ('sent','failed','pending','sending','skipped','queued')) or (fact_key in ('last_attempt_at','link_issued_at','completed_at','week_start','week_end') and (v#>>'{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9:.+-]+Z?)?$'))) then
       facts:=facts||jsonb_build_object(fact_key,v);
     end if;
   end loop;
   result:=result||jsonb_build_object(group_name,facts);
 end loop;
 return result;
end $$;
create function research_delivery_private.validate_components(scope text,submitted jsonb) returns void language plpgsql immutable set search_path='' as $$
declare key_name text; v jsonb; expected text[]:=research_delivery_private.component_keys(scope);
begin
 if expected is null or jsonb_typeof(submitted) is distinct from 'object' then raise exception 'A complete checklist is required' using errcode='22023';end if;
 if (select array_agg(k order by k) from jsonb_object_keys(submitted) k) is distinct from (select array_agg(k order by k) from unnest(expected) k) then raise exception 'Exact checklist components required' using errcode='22023';end if;
 foreach key_name in array expected loop
  v:=submitted->key_name;
  if jsonb_typeof(v) is distinct from 'object' or v-array['status','note']<>'{}'::jsonb or coalesce(v->>'status','') not in ('yes','no','na')
  or (v?'note' and jsonb_typeof(v->'note') not in ('string','null')) or char_length(coalesce(v->>'note',''))>700
  or (v->>'status' in ('no','na') and nullif(btrim(coalesce(v->>'note','')),'') is null)
  then raise exception 'Invalid component or missing reason for No/N/A: %',key_name using errcode='22023';end if;
 end loop;
end $$;
revoke all on all functions in schema research_delivery_private from public,anon,authenticated;

create function public.research_admin_delivery_authorize(target_observer_id uuid,target_enabled boolean,target_training_date date,target_note text) returns uuid
language plpgsql security definer set search_path='' as $$
declare uid uuid; result uuid; today date:=(now() at time zone 'America/Denver')::date;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if target_enabled is null or coalesce(char_length(btrim(target_note)),0) not between 1 and 700 or (target_enabled and (target_training_date is null or target_training_date>today)) then raise exception 'Document approved access and procedural-checklist training' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('mr-delivery-reliability-v1'));
 uid:=research_delivery_private.account_for(target_observer_id);
 if not target_enabled and uid is null then select reviewer_user_id into uid from research_delivery_private.reviewer_authorizations where observer_id=target_observer_id order by recorded_at desc,id desc limit 1;end if;
 if uid is null or uid=auth.uid() then raise exception 'An active observer-only account is required' using errcode='55000';end if;
 insert into research_delivery_private.reviewer_authorizations(observer_id,reviewer_user_id,enabled,training_date,decision_note,recorded_by) values(target_observer_id,uid,target_enabled,case when target_enabled then target_training_date else null end,btrim(target_note),auth.uid()) returning id into result;
 return result;
end $$;
create function public.research_admin_delivery_assign(target_primary_review_id uuid,target_observer_id uuid,target_sample_reason text,evidence_reviewed boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare r public.mr_procedural_fidelity_reviews%rowtype; uid uuid; permission_id uuid; result uuid;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if evidence_reviewed is distinct from true or coalesce(char_length(btrim(target_sample_reason)),0) not between 1 and 700 then raise exception 'Document why this period was sampled and confirm that the saved evidence is adequate for independent review' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('mr-delivery-reliability-v1'));
 select * into r from public.mr_procedural_fidelity_reviews where id=target_primary_review_id;
 if not found or not coalesce(research_delivery_private.eligible(r),false) then raise exception 'Select a current primary review for a completed real intervention delivery period' using errcode='55000';end if;
 uid:=research_delivery_private.account_for(target_observer_id);permission_id:=research_delivery_private.authorization_for(target_observer_id);
 if uid is null or permission_id is null or uid=r.reviewed_by or uid=auth.uid() then raise exception 'Select a separately authorized independent reviewer' using errcode='42501';end if;
 if exists(select 1 from research_delivery_private.assignments a where a.primary_review_id=r.id and a.cancelled_at is null) then raise exception 'This primary revision already has an assignment' using errcode='55000';end if;
 insert into research_delivery_private.assignments(primary_review_id,observer_id,reviewer_user_id,authorization_id,evidence_snapshot,sample_reason,assigned_by)
 values(r.id,target_observer_id,uid,permission_id,research_delivery_private.blind_evidence(r.system_evidence,r.review_scope),btrim(target_sample_reason),auth.uid()) returning id into result;
 return result;
end $$;
create function public.research_admin_delivery_cancel(target_assignment_id uuid,target_note text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if coalesce(char_length(btrim(target_note)),0) not between 1 and 700 then raise exception 'Document the cancellation reason' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('mr-delivery-reliability-v1'));
 update research_delivery_private.assignments a set cancelled_at=clock_timestamp(),cancelled_by=auth.uid(),cancellation_reason=btrim(target_note)
 where a.id=target_assignment_id and a.cancelled_at is null and not exists(select 1 from research_delivery_private.submissions s where s.assignment_id=a.id);
 if not found then raise exception 'Only an unsubmitted assignment may be cancelled' using errcode='55000';end if;return true;
end $$;
create function public.research_observer_delivery_tasks() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare oid uuid; result jsonb;
begin
 select a.observer_id into oid from public.research_observer_accounts a where a.auth_user_id=auth.uid() and a.active;
 if oid is null or research_delivery_private.account_for(oid) is distinct from auth.uid() or research_delivery_private.authorization_for(oid) is null then
  return jsonb_build_object('authorized',false,'tasks','[]'::jsonb);
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'study_id',p.participant_code,'scope',r.review_scope,'date',coalesce(r.study_date,r.week_start),'evidence',a.evidence_snapshot,'captured_at',r.reviewed_at,'assigned_at',a.assigned_at,'status',case when s.id is not null then 'submitted' when not research_delivery_private.eligible(r) then 'superseded' else 'pending' end,'submitted_at',s.submitted_at) order by a.assigned_at desc),'[]'::jsonb) into result
 from research_delivery_private.assignments a join public.mr_procedural_fidelity_reviews r on r.id=a.primary_review_id join public.participants p on p.id=r.participant_id and p.case_id=r.case_id
 left join research_delivery_private.submissions s on s.assignment_id=a.id
 where a.observer_id=oid and a.reviewer_user_id=auth.uid() and a.cancelled_at is null and p.is_test is false;
 return jsonb_build_object('authorized',true,'tasks',result);
end $$;
create function public.research_observer_submit_delivery_review(target_assignment_id uuid,submitted_components jsonb,independent_attestation boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare a research_delivery_private.assignments%rowtype; r public.mr_procedural_fidelity_reviews%rowtype; k text; pri text; sec text; agree int:=0; disagree int:=0; na_count int:=0; total int; result uuid;
begin
 if auth.uid() is null or independent_attestation is distinct from true then raise exception 'Independent scoring attestation required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtext('mr-delivery-reliability-v1'));
 select * into a from research_delivery_private.assignments where id=target_assignment_id for update;
 if not found or a.cancelled_at is not null or a.reviewer_user_id is distinct from auth.uid() or research_delivery_private.account_for(a.observer_id) is distinct from auth.uid() or research_delivery_private.authorization_for(a.observer_id) is null then raise exception 'Assigned authorized reviewer required' using errcode='42501';end if;
 if exists(select 1 from research_delivery_private.submissions s where s.assignment_id=a.id) then raise exception 'Independent score is already locked' using errcode='55000';end if;
 select * into r from public.mr_procedural_fidelity_reviews where id=a.primary_review_id;
 if not coalesce(research_delivery_private.eligible(r),false) or r.reviewed_by=auth.uid() then raise exception 'Primary revision no longer eligible; ask the coordinator to review the assignment' using errcode='55000';end if;
 perform research_delivery_private.validate_components(r.review_scope,submitted_components);
 foreach k in array research_delivery_private.component_keys(r.review_scope) loop
  pri:=r.components->k->>'status';sec:=submitted_components->k->>'status';
  if pri=sec then agree:=agree+1;if pri='na' then na_count:=na_count+1;end if;else disagree:=disagree+1;end if;
 end loop;
 total:=agree+disagree;
 insert into research_delivery_private.submissions(assignment_id,reviewer_user_id,components,independent_attestation,agreements,disagreements,both_na,agreement_percent,comparable_agreement_percent)
 values(a.id,auth.uid(),submitted_components,true,agree,disagree,na_count,round(100.0*agree/total,2),case when total>na_count then round(100.0*(agree-na_count)/(total-na_count),2) else null end) returning id into result;
 return result;
end $$;
create function public.research_admin_delivery_reliability_dashboard() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare reviewers jsonb; candidates jsonb; records jsonb;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 select coalesce(jsonb_agg(jsonb_build_object('observer_id',o.id,'label',o.display_name,'account_ready',research_delivery_private.account_for(o.id) is not null,'authorized',research_delivery_private.authorization_for(o.id) is not null,'training_date',a.training_date,'authorization_recorded_at',a.recorded_at) order by o.display_name),'[]'::jsonb) into reviewers
 from public.research_observers o left join lateral(select x.* from research_delivery_private.reviewer_authorizations x where x.observer_id=o.id order by x.recorded_at desc,x.id desc limit 1) a on true
 where o.observer_type='trained_observer' and (o.active or a.id is not null);
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'case_id',r.case_id,'study_id',p.participant_code,'scope',r.review_scope,'date',coalesce(r.study_date,r.week_start),'reviewed_at',r.reviewed_at) order by coalesce(r.study_date,r.week_start),p.participant_code),'[]'::jsonb) into candidates
 from public.mr_procedural_fidelity_reviews r join public.participants p on p.id=r.participant_id and p.case_id=r.case_id where research_delivery_private.eligible(r)
 and not exists(select 1 from research_delivery_private.assignments a where a.primary_review_id=r.id and a.cancelled_at is null);
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'primary_review_id',r.id,'case_id',r.case_id,'study_id',p.participant_code,'scope',r.review_scope,'date',coalesce(r.study_date,r.week_start),'observer_id',a.observer_id,'reviewer',o.display_name,'assigned_at',a.assigned_at,'sample_reason',a.sample_reason,'cancelled_at',a.cancelled_at,'cancellation_reason',a.cancellation_reason,'current',research_delivery_private.is_current(r),'eligible',research_delivery_private.eligible(r),'reviewer_authorized',research_delivery_private.authorization_for(a.observer_id) is not null and research_delivery_private.account_for(a.observer_id)=a.reviewer_user_id,'submitted_at',s.submitted_at,'agreements',s.agreements,'disagreements',s.disagreements,'both_na',s.both_na,'agreement_percent',s.agreement_percent,'comparable_agreement_percent',s.comparable_agreement_percent,'scoring_rule',s.scoring_rule,'primary_components',case when s.id is not null then r.components else null end,'secondary_components',s.components) order by a.assigned_at desc),'[]'::jsonb) into records
 from research_delivery_private.assignments a join public.mr_procedural_fidelity_reviews r on r.id=a.primary_review_id join public.participants p on p.id=r.participant_id and p.case_id=r.case_id join public.research_observers o on o.id=a.observer_id left join research_delivery_private.submissions s on s.assignment_id=a.id;
 return jsonb_build_object('reviewers',reviewers,'candidates',candidates,'assignments',records,'scoring_rule','exact-yes-no-na-v1');
end $$;
revoke all on function public.research_admin_delivery_authorize(uuid,boolean,date,text),public.research_admin_delivery_assign(uuid,uuid,text,boolean),public.research_admin_delivery_cancel(uuid,text),public.research_observer_delivery_tasks(),public.research_observer_submit_delivery_review(uuid,jsonb,boolean),public.research_admin_delivery_reliability_dashboard() from public,anon,authenticated;
grant execute on function public.research_admin_delivery_authorize(uuid,boolean,date,text),public.research_admin_delivery_assign(uuid,uuid,text,boolean),public.research_admin_delivery_cancel(uuid,text),public.research_observer_delivery_tasks(),public.research_observer_submit_delivery_review(uuid,jsonb,boolean),public.research_admin_delivery_reliability_dashboard() to authenticated;
