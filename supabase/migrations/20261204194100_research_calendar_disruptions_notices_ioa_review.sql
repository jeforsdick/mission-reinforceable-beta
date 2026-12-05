-- Fieldwork disruption log, private observer notices, and explicit replacement decisions.
create table public.research_spring_disruptions(
 id uuid primary key default gen_random_uuid(),
 plan_slot_id uuid not null unique references public.research_spring_planner_slots(id) on delete restrict,
 reason text not null check(reason in ('student_absence','teacher_absence','school_schedule_disruption','observer_issue','technical_issue','missed_observation','other')),
 brief_note text not null check(char_length(btrim(brief_note)) between 1 and 700),
 affects_phase_interpretation boolean not null,
 study_event_id uuid unique references public.research_study_events(id) on delete restrict,
 recorded_by uuid not null references auth.users(id),
 recorded_at timestamptz not null default now(),
 resolution text not null default 'pending' check(resolution in ('pending','replacement_planned','reviewed_skip')),
 replacement_slot_id uuid unique references public.research_spring_planner_slots(id) on delete restrict,
 resolution_note text check(char_length(btrim(resolution_note)) between 1 and 700),
 resolved_by uuid references auth.users(id),
 resolved_at timestamptz,
 check ((resolution='pending' and replacement_slot_id is null and resolution_note is null and resolved_by is null and resolved_at is null)
 or (resolution='replacement_planned' and replacement_slot_id is not null and replacement_slot_id<>plan_slot_id and resolution_note is not null and resolved_by is not null and resolved_at is not null)
 or (resolution='reviewed_skip' and replacement_slot_id is null and resolution_note is not null and resolved_by is not null and resolved_at is not null))
);
create table public.research_spring_observer_notices(
 id uuid primary key default gen_random_uuid(),
 disruption_id uuid not null references public.research_spring_disruptions(id) on delete restrict,
 observer_id uuid not null references public.research_observers(id) on delete restrict,
 observation_date date not null,
 planned_start time not null,
 planned_end time not null,
 created_at timestamptz not null default now(),
 acknowledged_at timestamptz,
 acknowledged_by uuid references auth.users(id),
 unique(disruption_id,observer_id),
 check((acknowledged_at is null)=(acknowledged_by is null))
);
create table public.research_spring_ioa_priority_events(
 id uuid primary key default gen_random_uuid(),
 plan_slot_id uuid not null references public.research_spring_planner_slots(id) on delete restrict,
 previous_priority boolean not null,
 new_priority boolean not null,
 reason text not null check(char_length(btrim(reason)) between 1 and 500),
 recorded_by uuid not null references auth.users(id),
 recorded_at timestamptz not null default now(),
 check(previous_priority<>new_priority)
);
alter table public.research_spring_disruptions enable row level security;
alter table public.research_spring_observer_notices enable row level security;
alter table public.research_spring_ioa_priority_events enable row level security;
revoke all on public.research_spring_disruptions,public.research_spring_observer_notices,public.research_spring_ioa_priority_events from public,anon,authenticated;
grant select on public.research_spring_disruptions,public.research_spring_observer_notices,public.research_spring_ioa_priority_events to authenticated;
create policy "Admin reads fieldwork disruptions" on public.research_spring_disruptions for select to authenticated using ((select public.is_research_admin()));
create policy "Admin reads fieldwork notices" on public.research_spring_observer_notices for select to authenticated using ((select public.is_research_admin()));
create policy "Admin reads IOA priority history" on public.research_spring_ioa_priority_events for select to authenticated using ((select public.is_research_admin()));

create function public.research_admin_spring_record_disruption(target_plan_id uuid,target_reason text,target_note text,target_phase_review boolean default true)
returns uuid language plpgsql security definer set search_path='' as $$
declare s public.research_spring_planner_slots%rowtype; l public.research_observation_schedule_slots%rowtype;
 d uuid; event_id uuid; recipients uuid[]; actor uuid:=auth.uid(); today date:=(now() at time zone 'America/Denver')::date;
 review boolean; event_note text;
begin
 if actor is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if target_reason is null or target_reason not in ('student_absence','teacher_absence','school_schedule_disruption','observer_issue','technical_issue','missed_observation','other')
 or coalesce(char_length(btrim(target_note)),0) not between 1 and 700 then raise exception 'Choose a reason and enter a brief non-identifying note' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 select * into s from public.research_spring_planner_slots where id=target_plan_id for update;
 if not found or s.superseded_at is not null or s.status not in ('draft','open') then raise exception 'Only an active, unheld observation can be disrupted' using errcode='55000';end if;
 if exists(select 1 from public.research_spring_disruptions where plan_slot_id=s.id) then raise exception 'A disruption already exists; review its replacement decision' using errcode='55000';end if;
 review:=s.phase='baseline' or coalesce(target_phase_review,true);
 recipients:=array[s.claimed_by];
 if s.live_slot_id is not null then
   select * into l from public.research_observation_schedule_slots where id=s.live_slot_id for update;
   if not found or l.status not in ('needs_assignment','scheduled','confirmed','needs_reschedule','cancelled')
   or l.observation_id is not null or exists(select 1 from public.research_observation_records_v2 r where r.slot_id=l.id)
   then raise exception 'Observation collection has started or finished. Use the existing research-record review instead' using errcode='55000';end if;
   recipients:=recipients||array[l.primary_observer_id,l.secondary_observer_id];
   event_note:='Planned observation '||s.observation_date::text||'; reason: '||replace(target_reason,'_',' ')||'. '||btrim(target_note);
   event_id:=(public.research_admin_record_study_event(l.case_id,least(today,s.observation_date),case when s.observation_date>today then 'missed_observation' else target_reason end,event_note,true,false,review,'Scheduling decision pending; no outcome score recorded.')->>'id')::uuid;
 end if;
 insert into public.research_spring_disruptions(plan_slot_id,reason,brief_note,affects_phase_interpretation,study_event_id,recorded_by)
 values(s.id,target_reason,btrim(target_note),review,event_id,actor) returning id into d;
 if s.live_slot_id is not null then
   update public.research_observation_schedule_slots set status='needs_reschedule',
   attendance_status=case when target_reason='student_absence' and s.observation_date=today then 'student_absent' else 'unchecked' end,
   reschedule_reason=replace(target_reason,'_',' '),updated_by=actor,updated_at=now() where id=l.id;
 else
   update public.research_spring_planner_slots set status='cancelled',claimed_by=null,claim_status=null,updated_at=now() where id=s.id;
 end if;
 insert into public.research_spring_observer_notices(disruption_id,observer_id,observation_date,planned_start,planned_end)
 select distinct d,x,s.observation_date,s.planned_start,s.planned_end from unnest(recipients) x
 join public.research_observers o on o.id=x and o.active and o.observer_type<>'primary_researcher'
 where exists(select 1 from public.research_observer_accounts a where a.observer_id=o.id and a.active and a.auth_user_id is not null)
 on conflict(disruption_id,observer_id) do nothing;
 return d;
end $$;
revoke all on function public.research_admin_spring_record_disruption(uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.research_admin_spring_record_disruption(uuid,text,text,boolean) to authenticated;

create function public.research_admin_spring_resolve_disruption(target_disruption_id uuid,target_resolution text,target_date date,target_note text)
returns uuid language plpgsql security definer set search_path='' as $$
declare d public.research_spring_disruptions%rowtype; s public.research_spring_planner_slots%rowtype; replacement uuid; case_id uuid; actual_phase text;
 today date:=(now() at time zone 'America/Denver')::date;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if target_resolution is null or target_resolution not in ('replacement_planned','reviewed_skip') or coalesce(char_length(btrim(target_note)),0) not between 1 and 700 then raise exception 'Document a reviewed scheduling decision' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 select * into d from public.research_spring_disruptions where id=target_disruption_id for update;
 if not found or d.resolution<>'pending' then raise exception 'Disruption is not awaiting a decision' using errcode='55000';end if;
 select * into s from public.research_spring_planner_slots where id=d.plan_slot_id for update;
 if target_resolution='reviewed_skip' then
   if target_date is not null then raise exception 'A reviewed skip has no replacement date';end if;
 else
   if target_date is null or target_date<=s.observation_date or target_date<today or target_date<'2027-01-05' or target_date>'2027-05-25'
   or extract(isodow from target_date) not between 1 and 4 or target_date in ('2027-01-18','2027-02-11','2027-02-15','2027-02-16','2027-03-11','2027-03-15','2027-03-29','2027-03-30','2027-03-31','2027-04-01','2027-04-05')
   then raise exception 'Choose a later eligible full observation day (Monday–Thursday)' using errcode='22023';end if;
   if exists(select 1 from public.research_spring_planner_slots q where q.tier=s.tier and q.observation_date=target_date)
   then raise exception 'A plan record already exists for this participant/date, including historical slots' using errcode='55000';end if;
   if exists(select 1 from public.research_spring_planner_slots q where q.tier=s.tier and q.superseded_at is null and q.status<>'cancelled'
   and q.observation_date<=target_date and q.phase<>s.phase and q.observation_date>s.observation_date
   and not exists(select 1 from public.research_spring_disruptions x where x.plan_slot_id=q.id))
   then raise exception 'Replacement crosses the planned phase boundary. Review the stagger and revise the plan deliberately before replacing' using errcode='55000';end if;
   if exists(select 1 from public.research_spring_planner_slots q where q.observation_date=target_date and q.superseded_at is null and q.status<>'cancelled'
   and not exists(select 1 from public.research_spring_disruptions x where x.plan_slot_id=q.id)
   and (not(q.planned_end+case when lower(q.school)=lower(s.school) then interval '5 minutes' else interval '30 minutes' end<=s.planned_start
   or s.planned_end+case when lower(q.school)=lower(s.school) then interval '5 minutes' else interval '30 minutes' end<=q.planned_start)
   or (s.tier=2 and q.planned_start>s.planned_start) or (q.tier=2 and s.planned_start>q.planned_start)
   or (lower(s.school) like '%vista%' and lower(q.school) not like '%vista%' and q.planned_start>s.planned_start)
   or (lower(q.school) like '%vista%' and lower(s.school) not like '%vista%' and s.planned_start>q.planned_start)))
   then raise exception 'Replacement conflicts with the daily route or travel buffer' using errcode='55000';end if;
   if s.live_slot_id is not null then
      select l.case_id into case_id from public.research_observation_schedule_slots l where l.id=s.live_slot_id;
      select phase into actual_phase from public.research_case_phase_events e where e.case_id=case_id and e.effective_date<=target_date order by e.effective_date desc,e.recorded_at desc,e.id desc limit 1;
      if actual_phase is distinct from s.phase then raise exception 'Actual phase differs from the missed session. Do not schedule a replacement in the wrong phase' using errcode='55000';end if;
      if exists(select 1 from public.research_observation_schedule_slots l where l.case_id=case_id and l.observation_date=target_date) then raise exception 'An official observation already exists for that date';end if;
   end if;
   insert into public.research_spring_planner_slots(tier,observation_date,planned_start,planned_end,school,phase,purpose,ioa_target,researcher_required,status,teacher_initials)
   values(s.tier,target_date,s.planned_start,s.planned_end,s.school,s.phase,left('Replacement: '||s.purpose,100),s.ioa_target,s.researcher_required,'draft',s.teacher_initials) returning id into replacement;
 end if;
 update public.research_spring_disruptions set resolution=target_resolution,replacement_slot_id=replacement,resolution_note=btrim(target_note),resolved_by=auth.uid(),resolved_at=now() where id=d.id;
 -- Do not resolve a methodological study event merely because a replacement is planned.
 return replacement;
end $$;
revoke all on function public.research_admin_spring_resolve_disruption(uuid,text,date,text) from public,anon,authenticated;
grant execute on function public.research_admin_spring_resolve_disruption(uuid,text,date,text) to authenticated;

create function public.research_admin_spring_set_ioa_priority(target_plan_id uuid,target_priority boolean,target_note text)
returns boolean language plpgsql security definer set search_path='' as $$
declare s public.research_spring_planner_slots%rowtype;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if target_priority is null or coalesce(char_length(btrim(target_note)),0) not between 1 and 500 then raise exception 'Document the reason for the IOA priority change';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 select * into s from public.research_spring_planner_slots where id=target_plan_id for update;
 if not found or s.superseded_at is not null or s.live_slot_id is not null or s.claimed_by is not null or s.status not in ('draft','open','hold') or s.observation_date<(now() at time zone 'America/Denver')::date
 or exists(select 1 from public.research_spring_disruptions d where d.plan_slot_id=s.id) then raise exception 'Only an unclaimed future planning slot may change priority' using errcode='55000';end if;
 if s.ioa_target=target_priority then return target_priority;end if;
 insert into public.research_spring_ioa_priority_events(plan_slot_id,previous_priority,new_priority,reason,recorded_by) values(s.id,s.ioa_target,target_priority,btrim(target_note),auth.uid());
 update public.research_spring_planner_slots set ioa_target=target_priority,updated_at=now() where id=s.id;
 return target_priority;
end $$;
revoke all on function public.research_admin_spring_set_ioa_priority(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.research_admin_spring_set_ioa_priority(uuid,boolean,text) to authenticated;

-- Observer-facing RPCs intentionally return only their own schedule notice; no student/teacher identity or reason.
create function public.research_observer_spring_notices() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare oid uuid; result jsonb;
begin
 select a.observer_id into oid from public.research_observer_accounts a join public.research_observers o on o.id=a.observer_id and o.active where a.auth_user_id=auth.uid() and a.active;
 if oid is null then raise exception 'Active observer account required' using errcode='42501';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'observation_date',n.observation_date,'planned_start',n.planned_start,'planned_end',n.planned_end,'created_at',n.created_at,'acknowledged_at',n.acknowledged_at) order by n.created_at desc),'[]'::jsonb)
 into result from public.research_spring_observer_notices n where n.observer_id=oid and (n.acknowledged_at is null or n.created_at>=now()-interval '30 days');
 return result;
end $$;
revoke all on function public.research_observer_spring_notices() from public,anon,authenticated;
grant execute on function public.research_observer_spring_notices() to authenticated;
create function public.research_observer_ack_spring_notice(target_notice_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare oid uuid;
begin
 select a.observer_id into oid from public.research_observer_accounts a join public.research_observers o on o.id=a.observer_id and o.active where a.auth_user_id=auth.uid() and a.active;
 if oid is null then raise exception 'Active observer account required' using errcode='42501';end if;
 update public.research_spring_observer_notices set acknowledged_at=coalesce(acknowledged_at,now()),acknowledged_by=coalesce(acknowledged_by,auth.uid()) where id=target_notice_id and observer_id=oid;
 if not found then raise exception 'Notice not found for this observer' using errcode='42501';end if;
 return true;
end $$;
revoke all on function public.research_observer_ack_spring_notice(uuid) from public,anon,authenticated;
grant execute on function public.research_observer_ack_spring_notice(uuid) to authenticated;

-- Formal IOA numerator comes from independent submitted records, not reservations or calibration-only comparisons.
create function public.research_admin_spring_ioa_progress() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 with eligible as (
  select distinct c.id case_id,cp.stagger_position tier from public.cases c
  join public.participants p on p.case_id=c.id and p.is_test is false
  join public.research_case_protocol cp on cp.case_id=c.id
  where c.archived_at is null and c.case_code !~* '^(CASE|MR)[-_]?(DEMO|QA|TEST)([-_]|$)'
  and p.participant_code !~* '^(CASE|MR)[-_]?(DEMO|QA|TEST)([-_]|$)'
  and not exists(select 1 from public.participants pt where pt.case_id=c.id and pt.is_test is distinct from false)
 ), obs as (
  select o.id,o.case_id,o.phase,
   exists(select 1 from public.research_observation_schedule_slots l
    join public.research_observation_comparisons_v2 z on z.slot_id=l.id and z.counts_toward_ioa
    join public.research_observation_records_v2 a on a.id=z.primary_record_id and a.slot_id=l.id and a.status='submitted' and a.observer_role='primary'
    join public.research_observation_records_v2 b on b.id=z.secondary_record_id and b.slot_id=l.id and b.status='submitted' and b.observer_role='secondary'
    where l.observation_id=o.id and l.case_id=o.case_id and l.status='completed' and z.secondary_role in ('formal_ioa','calibration_and_ioa')
    and a.case_id=o.case_id and b.case_id=o.case_id and a.phase=o.phase and b.phase=o.phase and a.observation_date=o.observation_date and b.observation_date=o.observation_date
    and a.observer_id<>b.observer_id and z.teacher_agreements+z.teacher_disagreements>0 and z.student_agreements+z.student_disagreements>0) as formal_pair,
   (sr.teacher_fidelity_ioa_percent is not null and sr.student_behavior_ioa_percent is not null) as summary_pair
   from public.research_classroom_observations o join eligible ec on ec.case_id=o.case_id
   join lateral(select r.teacher_fidelity_ioa_percent,r.student_behavior_ioa_percent from public.research_classroom_observation_summary_revisions r where r.observation_id=o.id order by r.revision_number desc,r.recorded_at desc,r.id desc limit 1) sr on true
   where o.phase in ('baseline','intervention','maintenance')
 ), counts as (
  select e.tier,ph.phase,count(o.id) finalized,count(o.id) filter(where o.formal_pair) formal_ioa,count(o.id) filter(where o.summary_pair and not o.formal_pair) summary_only
  from eligible e cross join unnest(array['baseline','intervention','maintenance']) ph(phase)
  left join obs o on o.case_id=e.case_id and o.phase=ph.phase group by e.tier,ph.phase
 )
 select coalesce(jsonb_agg(to_jsonb(counts) order by tier,phase),'[]'::jsonb) into result from counts;
 return result;
end $$;
revoke all on function public.research_admin_spring_ioa_progress() from public,anon,authenticated;
grant execute on function public.research_admin_spring_ioa_progress() to authenticated;

-- Prevent direct reactivation of a disrupted official slot, including from the previous weekly UI.
create or replace function public.research_guard_linked_live_slot() returns trigger
language plpgsql security definer set search_path='' as $$
declare plan public.research_spring_planner_slots%rowtype; actual_phase text; disrupted boolean;
begin
 select * into plan from public.research_spring_planner_slots where live_slot_id=old.id;
 if not found then return new;end if;
 disrupted:=exists(select 1 from public.research_spring_disruptions d where d.plan_slot_id=plan.id);
 if new.case_id is distinct from old.case_id or new.observation_date is distinct from old.observation_date
 or new.planned_start_time is distinct from old.planned_start_time or new.planned_end_time is distinct from old.planned_end_time
 or new.primary_observer_id is distinct from old.primary_observer_id or new.secondary_observer_id is distinct from old.secondary_observer_id or new.secondary_role is distinct from old.secondary_role
 then raise exception 'Linked assignment details are locked. Document a disruption and arrange a reviewed replacement' using errcode='55000';end if;
 if disrupted and new.status not in ('needs_reschedule','cancelled') then raise exception 'A disrupted session cannot be reactivated. Review the replacement decision' using errcode='55000';end if;
 if new.status in ('scheduled','confirmed') then
   if new.attendance_status<>'student_present' or new.observation_date<>(now() at time zone 'America/Denver')::date then raise exception 'Confirm same-day student attendance before enabling a linked session' using errcode='55000';end if;
   select phase into actual_phase from public.research_case_phase_events where case_id=new.case_id and effective_date<=new.observation_date order by effective_date desc,recorded_at desc,id desc limit 1;
   if actual_phase is distinct from plan.phase then raise exception 'Actual phase differs from the plan. Review before collecting data' using errcode='55000';end if;
 end if;
 if new.status in ('needs_reschedule','cancelled') then
   if old.observation_id is not null or exists(select 1 from public.research_observation_records_v2 r where r.slot_id=old.id) then raise exception 'Observation data already exist. Review the research record rather than cancelling' using errcode='55000';end if;
   if not disrupted then raise exception 'Record the disruption from the semester calendar so notifications and replacement history are preserved' using errcode='55000';end if;
 end if;
 return new;
end $$;
revoke all on function public.research_guard_linked_live_slot() from public,anon,authenticated;
