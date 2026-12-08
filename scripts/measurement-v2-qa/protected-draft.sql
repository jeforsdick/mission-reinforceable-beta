-- DRAFT ONLY. Not a deployable migration. Run exclusively in the disposable local replay.
\set ON_ERROR_STOP on
begin;
do $$ begin
 if inet_server_addr() is not null or current_database()<>'postgres' or current_user<>'postgres'
    or current_setting('mr.measurement_v2_local_qa',true) is distinct from 'true' then
  raise exception 'Protected measurement draft requires explicitly armed local replay';
 end if;
end $$;
create schema research_measurement_private;
revoke all on schema research_measurement_private from public,anon,authenticated;
-- Version enrollment is owned by the database owner in this QA contract. No observer-facing activation RPC.
create table research_measurement_private.slot_plan (
 slot_id uuid primary key references public.research_observation_schedule_slots(id) on delete restrict,
 guide_version text not null check (length(guide_version) between 1 and 100),
 target_guide jsonb not null check (jsonb_typeof(target_guide)='array' and jsonb_array_length(target_guide)>0),
 timestamp_basis text not null check (timestamp_basis in ('score_click','opportunity_onset')),
 enabled boolean not null default false
);
create table research_measurement_private.submissions (
 record_id uuid primary key references public.research_observation_records_v2(id) on delete restrict,
 slot_id uuid not null references research_measurement_private.slot_plan(slot_id) on delete restrict,
 observer_id uuid not null references public.research_observers(id) on delete restrict,
 observer_role text not null check (observer_role in ('primary','secondary')),
 raw_record jsonb not null,
 computed_summary jsonb not null,
 submitted_at timestamptz not null default clock_timestamp(),
 unique(slot_id,observer_id)
);
alter table research_measurement_private.slot_plan enable row level security;
alter table research_measurement_private.submissions enable row level security;
revoke all on all tables in schema research_measurement_private from public,anon,authenticated;
CREATE FUNCTION research_measurement_private.require(ok boolean,msg text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$ BEGIN
 IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%', msg USING ERRCODE='22023'; END IF;
END $$;
CREATE FUNCTION research_measurement_private.pct(n bigint,d bigint) RETURNS numeric
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$ SELECT 100.0*n/nullif(d,0) $$;
CREATE FUNCTION research_measurement_private.nonempty_string(v jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$ SELECT jsonb_typeof(v)='string' AND length(btrim(v#>>'{}'))>0 $$;
CREATE FUNCTION research_measurement_private.contains_time(w jsonb, seconds numeric) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT seconds >= (w->>'start_seconds')::numeric AND (seconds < (w->>'end_seconds')::numeric OR (seconds=1800 AND (w->>'end_seconds')::numeric=1800))
$$;
CREATE FUNCTION research_measurement_private.compute_summary(r jsonb, trusted_targets jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 t jsonb; e jsonb; w jsonb; k text; target_id text; expected text; es jsonb;
 c bigint; n bigint; u bigint; wc bigint; sc bigint;
 correct_total bigint:=0; incorrect_total bigint:=0; unobs_total bigint:=0;
 item_correct bigint:=0; item_scoreable bigint:=0; all_absent boolean:=true;
 occurred bigint; absent bigint; not_observed bigint; by_target jsonb:='[]'::jsonb;
 anchor numeric; scored numeric; start_s numeric; end_s numeric;
BEGIN
 PERFORM research_measurement_private.require(jsonb_typeof(r)='object' AND r->>'measurement_version'='mr-observation-v2-draft-1','Invalid measurement version');
 PERFORM research_measurement_private.require(r->'duration_seconds'='1800'::jsonb AND r->'interval_seconds'='15'::jsonb,'Invalid session duration');
 PERFORM research_measurement_private.require(research_measurement_private.nonempty_string(r->'started_at'),'Missing start time');
 -- Require explicit UTC/offset. Parsing checks dates without silently accepting malformed text.
 PERFORM research_measurement_private.require((r->>'started_at') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$','Invalid start time');
 PERFORM (r->>'started_at')::timestamptz;
 PERFORM research_measurement_private.require(r->'targets'=trusted_targets AND jsonb_typeof(trusted_targets)='array','Guide snapshot mismatch');
 PERFORM research_measurement_private.require(jsonb_array_length(trusted_targets)>0,'No targets');
 PERFORM research_measurement_private.require(jsonb_typeof(r->'events')='array' AND jsonb_typeof(r->'unobservable_windows')='array' AND jsonb_typeof(r->'target_reviews')='object' AND jsonb_typeof(r->'interval_scores')='array','Incomplete raw record');
 PERFORM research_measurement_private.require(jsonb_array_length(r->'events')<=300 AND jsonb_array_length(r->'unobservable_windows')<=300,'QA payload too large');
 PERFORM research_measurement_private.require(jsonb_array_length(r->'interval_scores')=120,'Resolve 120 intervals');
 PERFORM research_measurement_private.require(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'interval_scores') q(v) WHERE jsonb_typeof(q.v)<>'string' OR q.v#>>'{}' NOT IN ('occurred','did_not_occur','not_observed')),'Invalid interval score');
 PERFORM research_measurement_private.require((SELECT count(*) FROM jsonb_object_keys(r->'target_reviews'))=jsonb_array_length(trusted_targets),'Every target requires explicit review');
 PERFORM research_measurement_private.require((SELECT count(DISTINCT q.v->>'id') FROM jsonb_array_elements(trusted_targets) q(v))=jsonb_array_length(trusted_targets),'Duplicate or missing target key');
 FOR t IN SELECT value FROM jsonb_array_elements(trusted_targets) LOOP
  FOREACH k IN ARRAY ARRAY['id','description','opportunity','correct','incorrect','repeat_rule','exclusions','time_anchor'] LOOP
   PERFORM research_measurement_private.require(research_measurement_private.nonempty_string(t->k),'Incomplete guide definition');
  END LOOP;
 END LOOP;
 PERFORM research_measurement_private.require((SELECT count(DISTINCT q.v->>'event_id') FROM jsonb_array_elements(r->'events') q(v))=jsonb_array_length(r->'events'),'Duplicate or missing event ID');
 FOR e IN SELECT value FROM jsonb_array_elements(r->'events') LOOP
  PERFORM research_measurement_private.require(research_measurement_private.nonempty_string(e->'event_id') AND EXISTS(SELECT 1 FROM jsonb_array_elements(trusted_targets) q(v) WHERE q.v->>'id'=e->>'target_id'),'Invalid event ID or target');
  PERFORM research_measurement_private.require(jsonb_typeof(e->'anchor_seconds')='number' AND jsonb_typeof(e->'scored_seconds')='number','Timestamps must be numeric');
  anchor:=(e->>'anchor_seconds')::numeric;scored:=(e->>'scored_seconds')::numeric;
  PERFORM research_measurement_private.require(anchor>=0 AND scored>=anchor AND scored<=1800,'Invalid event time');
  PERFORM research_measurement_private.require(e->>'implementation' IN ('implemented','not_implemented','unobservable'),'Invalid implementation classification');
  IF e->>'implementation'='implemented' THEN
   PERFORM research_measurement_private.require(e->>'desired_outcome' IN ('yes','no','unclear'),'Correct event needs desired outcome');
  ELSE
   PERFORM research_measurement_private.require(e->>'desired_outcome' IS NULL,'Desired outcome not applicable');
  END IF;
  IF e->>'implementation'='unobservable' THEN
   PERFORM research_measurement_private.require(research_measurement_private.nonempty_string(e->'reason'),'Unobservable event needs reason');
  END IF;
 END LOOP;
 FOR w IN SELECT value FROM jsonb_array_elements(r->'unobservable_windows') LOOP
  PERFORM research_measurement_private.require(EXISTS(SELECT 1 FROM jsonb_array_elements(trusted_targets) q(v) WHERE q.v->>'id'=w->>'target_id'),'Invalid window target');
  PERFORM research_measurement_private.require(jsonb_typeof(w->'start_seconds')='number' AND jsonb_typeof(w->'end_seconds')='number','Window timestamps must be numeric');
  start_s:=(w->>'start_seconds')::numeric;end_s:=(w->>'end_seconds')::numeric;
  PERFORM research_measurement_private.require(start_s>=0 AND end_s>start_s AND end_s<=1800 AND research_measurement_private.nonempty_string(w->'reason'),'Invalid unobservable window');
  PERFORM research_measurement_private.require(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'events') q(v) WHERE q.v->>'target_id'=w->>'target_id' AND research_measurement_private.contains_time(w,(q.v->>'anchor_seconds')::numeric)),'Event overlaps own unobservable occurrence period');
 END LOOP;
 FOR t IN SELECT value FROM jsonb_array_elements(trusted_targets) LOOP
  target_id:=t->>'id';
  SELECT count(*) FILTER(WHERE q.v->>'implementation'='implemented'),count(*) FILTER(WHERE q.v->>'implementation'='not_implemented'),count(*) FILTER(WHERE q.v->>'implementation'='unobservable') INTO c,n,u FROM jsonb_array_elements(r->'events') q(v) WHERE q.v->>'target_id'=target_id;
  SELECT count(*) INTO wc FROM jsonb_array_elements(r->'unobservable_windows') q(v) WHERE q.v->>'target_id'=target_id;
  sc:=c+n;
  expected:=CASE WHEN wc>0 OR u>0 THEN 'limited_observability' WHEN sc>0 THEN 'events_reviewed' ELSE 'no_opportunity' END;
  PERFORM research_measurement_private.require(r->'target_reviews'->>target_id=expected,'Missing or inconsistent target review');
  all_absent:=all_absent AND expected='no_opportunity';
  correct_total:=correct_total+c;incorrect_total:=incorrect_total+n;unobs_total:=unobs_total+u;
  IF sc>0 THEN item_scoreable:=item_scoreable+1;IF n=0 THEN item_correct:=item_correct+1;END IF;END IF;
  by_target:=by_target||jsonb_build_array(jsonb_build_object('target_id',target_id,'correct',c,'incorrect',n,'unobservable',u,'scoreable',sc,'percent',research_measurement_private.pct(c,sc),'review',expected,'unobservable_window_count',wc,'item_score',CASE WHEN sc=0 THEN NULL WHEN n=0 THEN 'implemented' ELSE 'not_implemented' END));
 END LOOP;
 SELECT count(*) FILTER(WHERE q.v#>>'{}'='occurred'),count(*) FILTER(WHERE q.v#>>'{}'='did_not_occur'),count(*) FILTER(WHERE q.v#>>'{}'='not_observed') INTO occurred,absent,not_observed FROM jsonb_array_elements(r->'interval_scores') q(v);
 RETURN jsonb_build_object('measurement_version',r->>'measurement_version',
 'fidelity',jsonb_build_object('correct',correct_total,'incorrect',incorrect_total,'scoreable',correct_total+incorrect_total,'unobservable',unobs_total,'percent',research_measurement_private.pct(correct_total,correct_total+incorrect_total),'recorded_correct_per_minute',correct_total/30.0,'recorded_incorrect_per_minute',incorrect_total/30.0,'missing_reason',CASE WHEN correct_total+incorrect_total>0 THEN NULL WHEN all_absent THEN 'no_opportunities' ELSE 'no_scoreable_opportunities' END,'item_correct',item_correct,'item_scoreable',item_scoreable,'item_percent',research_measurement_private.pct(item_correct,item_scoreable),'by_target',by_target),
 'student',jsonb_build_object('occurred',occurred,'did_not_occur',absent,'not_observed',not_observed,'observed',occurred+absent,'percent',research_measurement_private.pct(occurred,occurred+absent),'missing_reason',CASE WHEN occurred+absent>0 THEN NULL ELSE 'no_observed_intervals' END));
END $$;

create function research_measurement_private.reject_mutation() returns trigger
language plpgsql security invoker set search_path='' as $$ begin raise exception 'Immutable measurement draft record' using errcode='55000'; end $$;
create trigger locked_submissions before update or delete on research_measurement_private.submissions for each row execute function research_measurement_private.reject_mutation();
create trigger locked_slot_plan before update or delete on research_measurement_private.slot_plan for each row execute function research_measurement_private.reject_mutation();

-- Reuse the existing start function rather than duplicating its permission and clearance policy.
-- Do not accept observer IDs, role, dates, case, guide, or phase from the browser.
create function research_measurement_private.context_for_slot(target_slot uuid,create_if_missing boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 caller uuid:=auth.uid(); oid uuid; slot public.research_observation_schedule_slots%rowtype;
 plan research_measurement_private.slot_plan%rowtype; rec public.research_observation_records_v2%rowtype;
 started jsonb; expected jsonb; actual jsonb;
begin
 if caller is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select a.observer_id into oid from public.research_observer_accounts a
 join public.research_observers o on o.id=a.observer_id and o.active
 where a.auth_user_id=caller and a.active;
 if oid is null then raise exception 'Active assigned observer required' using errcode='42501';end if;
 select * into slot from public.research_observation_schedule_slots s where s.id=target_slot for update;
 if slot.id is null or (oid is distinct from slot.primary_observer_id and oid is distinct from slot.secondary_observer_id) then
  raise exception 'Assigned slot required' using errcode='42501';
 end if;
 select * into plan from research_measurement_private.slot_plan p where p.slot_id=target_slot and p.enabled;
 if plan.slot_id is null then raise exception 'Measurement draft not enabled for this slot' using errcode='55000';end if;
 if slot.observation_id is not null or slot.status not in ('scheduled','confirmed') then raise exception 'Slot not available for draft' using errcode='55000';end if;
 -- Existing phase history is authoritative, including if a case was withdrawn after start.
 if coalesce((select e.phase from public.research_case_phase_events e where e.case_id=slot.case_id and e.effective_date<=slot.observation_date order by e.effective_date desc,e.recorded_at desc,e.id desc limit 1),'prebaseline') not in ('baseline','intervention','maintenance') then
  raise exception 'Collection phase not available' using errcode='55000';
 end if;
 select * into rec from public.research_observation_records_v2 r where r.slot_id=target_slot and r.observer_id=oid;
 if rec.id is null and not create_if_missing then raise exception 'Start the assigned observation first' using errcode='55000';end if;
 started:=public.research_observer_start_observation(target_slot);
 select * into rec from public.research_observation_records_v2 r where r.id=(started->>'id')::uuid for update;
 if rec.id is null or rec.auth_user_id is distinct from caller or rec.observer_id is distinct from oid or rec.status<>'draft'
    or rec.case_id is distinct from slot.case_id or rec.observer_role is distinct from (case when oid=slot.primary_observer_id then 'primary' else 'secondary' end) then
  raise exception 'Current assigned draft required' using errcode='55000';
 end if;
 -- A changed active checklist must not silently alter the frozen scoring guide.
 select jsonb_agg(jsonb_build_object('id',v->>'id','description',v->>'description') order by v->>'id') into expected from jsonb_array_elements(rec.fidelity_target_snapshot) v;
 select jsonb_agg(jsonb_build_object('id',v->>'id','description',v->>'description') order by v->>'id') into actual from jsonb_array_elements(plan.target_guide) v;
 if expected is null or expected is distinct from actual then raise exception 'Scoring guide does not match frozen legacy checklist' using errcode='55000';end if;
 return jsonb_build_object('record_id',rec.id,'slot_id',slot.id,'observer_id',oid,'observer_role',rec.observer_role,
 'started_at',rec.started_at,'phase',rec.phase,'guide_version',plan.guide_version,'targets',plan.target_guide,'timestamp_basis',plan.timestamp_basis);
end $$;

create function research_measurement_private.prepare(target_slot uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c jsonb; saved research_measurement_private.submissions%rowtype;
begin
 c:=research_measurement_private.context_for_slot(target_slot,true);
 select * into saved from research_measurement_private.submissions s where s.record_id=(c->>'record_id')::uuid;
 return c||jsonb_build_object('draft_only',true,'submitted',saved.record_id is not null,
  'submission',case when saved.record_id is null then null else jsonb_build_object('record',saved.raw_record,'summary',saved.computed_summary) end);
end $$;

create function research_measurement_private.submit(target_slot uuid,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c jsonb; r jsonb; normalized jsonb; summary jsonb; ev jsonb; event_list jsonb:='[]'::jsonb;
 basis text; saved research_measurement_private.submissions%rowtype;
begin
 c:=research_measurement_private.context_for_slot(target_slot,false);
 basis:=c->>'timestamp_basis';
 perform research_measurement_private.require(jsonb_typeof(payload)='object','Object payload required');
 perform research_measurement_private.require((payload->'elapsed_seconds')='1800'::jsonb,'Full scheduled observation required');
 perform research_measurement_private.require(clock_timestamp()>=(c->>'started_at')::timestamptz+interval '1800 seconds','Observation has not elapsed');
 perform research_measurement_private.require(not exists(select 1 from jsonb_object_keys(payload) k where k not in ('elapsed_seconds','events','unobservable_windows','target_reviews','interval_scores','timestamp_basis')),'Unexpected field: use server-owned identity and guide');
 perform research_measurement_private.require(payload->>'timestamp_basis'=basis,'Timestamp basis must match frozen guide');
 perform research_measurement_private.require(jsonb_typeof(payload->'events')='array' and jsonb_array_length(payload->'events')<=300,'Bounded events required');
 for ev in select value from jsonb_array_elements(payload->'events') loop
  if basis='score_click' then
   perform research_measurement_private.require(jsonb_typeof(ev->'elapsed_seconds')='number' and not(ev?'anchor_seconds') and not(ev?'scored_seconds'),'Use recorded scoring-click time; do not assert onset');
   -- Internal arithmetic adapter only. Stored raw record retains the original click, never a fabricated onset.
   event_list:=event_list||jsonb_build_array((ev-'elapsed_seconds')||jsonb_build_object('anchor_seconds',ev->'elapsed_seconds','scored_seconds',ev->'elapsed_seconds'));
  else
   perform research_measurement_private.require(not(ev?'elapsed_seconds'),'Onset candidate requires separately recorded timestamps');
   event_list:=event_list||jsonb_build_array(ev);
  end if;
 end loop;
 -- Legacy score-click timing does not establish an event's onset or its position within an unobservable occurrence window.
 -- Until calibration settles that issue, do not permit window-based scoring with score-click-only records.
 if basis='score_click' then
  perform research_measurement_private.require(payload->'unobservable_windows'='[]'::jsonb,'Score-click window exclusions require calibration; do not infer onset');
 end if;
 r:=jsonb_build_object('measurement_version','mr-observation-v2-draft-1','observation_key',c->>'slot_id','observer_key',c->>'observer_id',
 'guide_version',c->>'guide_version','started_at',to_char((c->>'started_at')::timestamptz at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
 'duration_seconds',1800,'interval_seconds',15,'targets',c->'targets','timestamp_basis',basis,'events',payload->'events',
 'unobservable_windows',payload->'unobservable_windows','target_reviews',payload->'target_reviews','interval_scores',payload->'interval_scores');
 normalized:=jsonb_set(r,'{events}',event_list);
 summary:=research_measurement_private.compute_summary(normalized,c->'targets');
 -- Exact retries are idempotent. A different payload may never overwrite a submitted record.
 select * into saved from research_measurement_private.submissions s where s.record_id=(c->>'record_id')::uuid;
 if saved.record_id is not null then
  if saved.raw_record is distinct from r then raise exception 'Submitted measurement draft is locked' using errcode='55000';end if;
 else
  insert into research_measurement_private.submissions(record_id,slot_id,observer_id,observer_role,raw_record,computed_summary)
  values((c->>'record_id')::uuid,target_slot,(c->>'observer_id')::uuid,c->>'observer_role',r,summary) returning * into saved;
 end if;
 return jsonb_build_object('draft_only',true,'record',saved.raw_record,'summary',saved.computed_summary,'record_id',saved.record_id);
end $$;
create function research_measurement_private.admin_read(target_slot uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('record_id',s.record_id,'observer_role',s.observer_role,'record',s.raw_record,'summary',s.computed_summary) order by s.observer_role)
 from research_measurement_private.submissions s where s.slot_id=target_slot),'[]'::jsonb);
end $$;
-- The private definer functions check auth.uid() and assignment/role on every call.
-- The exposed wrappers run as the caller. No private table grants.
create function public.research_observer_measurement_draft_prepare(target_slot uuid) returns jsonb
language sql security invoker set search_path='' as $$ select research_measurement_private.prepare(target_slot) $$;
create function public.research_observer_measurement_draft_submit(target_slot uuid,payload jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select research_measurement_private.submit(target_slot,payload) $$;
create function public.research_admin_measurement_draft_read(target_slot uuid) returns jsonb
language sql security invoker set search_path='' as $$ select research_measurement_private.admin_read(target_slot) $$;
revoke all on all functions in schema research_measurement_private from public,anon,authenticated;
grant usage on schema research_measurement_private to authenticated;
grant execute on function research_measurement_private.prepare(uuid),research_measurement_private.submit(uuid,jsonb),research_measurement_private.admin_read(uuid) to authenticated;
revoke all on function public.research_observer_measurement_draft_prepare(uuid),public.research_observer_measurement_draft_submit(uuid,jsonb),public.research_admin_measurement_draft_read(uuid) from public,anon,authenticated;
grant execute on function public.research_observer_measurement_draft_prepare(uuid),public.research_observer_measurement_draft_submit(uuid,jsonb),public.research_admin_measurement_draft_read(uuid) to authenticated;
commit;
