-- Additive research-planning bridge. Never changes study phase, game access, or recorded observations.
alter table public.research_spring_planner_slots
 add column superseded_at timestamptz,
 add column live_slot_id uuid unique references public.research_observation_schedule_slots(id) on delete restrict;
create table public.research_spring_planner_snapshots (
 id uuid primary key default gen_random_uuid(),
 snapshot_label text not null,
 captured_at timestamptz not null default now(),
 slots jsonb not null check(jsonb_typeof(slots)='array')
);
alter table public.research_spring_planner_snapshots enable row level security;
revoke all on public.research_spring_planner_snapshots from public,anon,authenticated;
grant select on public.research_spring_planner_snapshots to authenticated;
create policy "Research admins read plan history" on public.research_spring_planner_snapshots for select to authenticated using ((select public.is_research_admin()));

create function public.research_protect_linked_planner_slot() returns trigger
language plpgsql set search_path='' as $$
begin
 if old.superseded_at is not null or old.live_slot_id is not null then
   raise exception 'This plan slot is historical or linked to an official observation. Review the live assignment; do not edit the original reservation.' using errcode='55000';
 end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;
revoke all on function public.research_protect_linked_planner_slot() from public,anon,authenticated;
create trigger protect_linked_planner_slot before update or delete on public.research_spring_planner_slots for each row execute function public.research_protect_linked_planner_slot();

CREATE OR REPLACE FUNCTION public.research_spring_signup_list()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare oid uuid; result jsonb;
begin
 select a.observer_id into oid
 from public.research_observer_accounts a
 join public.research_observers o on o.id=a.observer_id and o.active
 join public.research_spring_planner_members m on m.observer_id=o.id and m.enabled
 left join public.research_observer_clearance c on c.observer_id=o.id
 where a.auth_user_id=auth.uid() and a.active and coalesce(c.clearance_status,'pending')<>'revoked';
 if oid is null then return jsonb_build_object('allowed',false,'slots','[]'::jsonb);end if;
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',s.id,'tier',s.tier,'teacher_initials',s.teacher_initials,'observation_date',s.observation_date,'planned_start',s.planned_start,
 'planned_end',s.planned_end,'school',s.school,'phase',s.phase,'purpose',s.purpose,
 'ioa_target',s.ioa_target,'time_confirmed',s.time_confirmed,
 'state',case when s.claimed_by=oid then s.claim_status when s.claimed_by is null then 'available' else 'filled' end
 ) order by s.observation_date,s.planned_start),'[]'::jsonb) into result
 from public.research_spring_planner_slots s
 where s.status='open' and s.live_slot_id is null and s.superseded_at is null and s.observation_date>=(now() at time zone 'America/Denver')::date;
 return jsonb_build_object('allowed',true,'slots',result);
end $function$;
revoke all on function public.research_spring_signup_list() from public,anon,authenticated;
grant execute on function public.research_spring_signup_list() to authenticated;
CREATE OR REPLACE FUNCTION public.research_spring_signup_change(target_ids uuid[], action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare oid uuid; sid uuid; s public.research_spring_planner_slots%rowtype;
begin
 if action not in ('request','release') or action is null or coalesce(cardinality(target_ids),0) not between 1 and 20 or array_position(target_ids,null) is not null then raise exception 'Invalid selection';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 select a.observer_id into oid from public.research_observer_accounts a
 join public.research_observers o on o.id=a.observer_id and o.active
 join public.research_spring_planner_members m on m.observer_id=o.id and m.enabled
 left join public.research_observer_clearance c on c.observer_id=o.id
 where a.auth_user_id=auth.uid() and a.active and coalesce(c.clearance_status,'pending')<>'revoked';
 if oid is null then raise exception 'Planning access is not enabled' using errcode='42501'; end if;
 for sid in select distinct x from unnest(target_ids) x loop
   select * into s from public.research_spring_planner_slots where id=sid for update;
   if s.id is null or s.status<>'open' or s.live_slot_id is not null or s.superseded_at is not null or s.observation_date<(now() at time zone 'America/Denver')::date then raise exception 'A selected slot is no longer available';end if;
   if action='release' then
     if s.claimed_by is distinct from oid or s.claim_status<>'requested' then raise exception 'Only your pending requests can be released; contact the researcher for approved reservations';end if;
     update public.research_spring_planner_slots set claimed_by=null,claim_status=null,updated_at=now() where id=sid;
   else
     if s.claimed_by=oid then continue;end if;
     if s.claimed_by is not null then raise exception 'A selected slot has already been claimed';end if;
     if exists(select 1 from public.research_spring_planner_slots q where q.claimed_by=oid and q.observation_date=s.observation_date and q.id<>s.id and
       not (q.planned_end + case when lower(q.school)=lower(s.school) then interval '5 minutes' else interval '30 minutes' end <= s.planned_start
       or s.planned_end + case when lower(q.school)=lower(s.school) then interval '5 minutes' else interval '30 minutes' end <= q.planned_start))
       then raise exception 'These reservations overlap or leave insufficient travel time (5 min same school, 30 min between schools)';end if;
     if exists(select 1 from public.research_observation_schedule_slots q left join public.research_spring_planner_slots sp on sp.live_slot_id=q.id where q.observation_date=s.observation_date and q.status in ('needs_assignment','scheduled','confirmed') and (q.primary_observer_id=oid or q.secondary_observer_id=oid)
       and not (q.planned_end_time + case when lower(sp.school)=lower(s.school) then interval '5 minutes' else interval '30 minutes' end <= s.planned_start or s.planned_end + case when lower(sp.school)=lower(s.school) then interval '5 minutes' else interval '30 minutes' end <= q.planned_start_time))
       then raise exception 'A scheduled live observation may conflict. Ask the researcher to review';end if;
     update public.research_spring_planner_slots set claimed_by=oid,claim_status='requested',updated_at=now() where id=sid;
   end if;
 end loop;
 return public.research_spring_signup_list();
end $function$;
revoke all on function public.research_spring_signup_change(uuid[],text) from public,anon,authenticated;
grant execute on function public.research_spring_signup_change(uuid[],text) to authenticated;

-- Admin-only transaction. Create an assigned slot that cannot be started until attendance is confirmed.
create function public.research_admin_link_spring_slot(target_slot_id uuid,target_case_id uuid,allow_priority_solo boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 s public.research_spring_planner_slots%rowtype;
 setup public.research_observation_setup%rowtype;
 c public.cases%rowtype;
 primary_id uuid;
 secondary_id uuid;
 live_id uuid;
 actual_phase text;
 expected_initials text;
 denver_today date := (now() at time zone 'America/Denver')::date;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 select * into s from public.research_spring_planner_slots where id=target_slot_id for update;
 if not found or s.superseded_at is not null or s.status not in ('draft','open') or not s.time_confirmed then raise exception 'Review enrollment, open or keep the draft, and confirm the observation time first' using errcode='55000';end if;
 if s.live_slot_id is not null then raise exception 'This observation already has an official assignment' using errcode='55000';end if;
 if s.observation_date<denver_today then raise exception 'Do not create past live assignments from a plan' using errcode='55000';end if;
 select * into c from public.cases where id=target_case_id and archived_at is null;
 if c.id is null or not exists(select 1 from public.participants p where p.case_id=c.id and p.is_test is false)
 or exists(select 1 from public.participants p where p.case_id=c.id and p.is_test is distinct from false)
 or c.case_code ~* '^(CASE|MR)[-_]?(DEMO|QA|TEST)([-_]|$)'
 or not exists(select 1 from public.research_case_protocol cp where cp.case_id=c.id and cp.stagger_position=s.tier)
 then raise exception 'Select an active real study record with the matching stagger position' using errcode='55000';end if;
 select upper(left(split_part(btrim(i.teacher_name),' ',1),1)||left(regexp_replace(btrim(i.teacher_name),'^.*[[:space:]]',''),1))
 into expected_initials from public.intake_requests i where i.converted_case_id=c.id and i.status='converted' order by i.converted_at desc nulls last limit 1;
 if s.teacher_initials is null or expected_initials is distinct from s.teacher_initials then raise exception 'Teacher initials do not match the linked intake. Review participant identity privately' using errcode='55000';end if;
 select e.phase into actual_phase from public.research_case_phase_events e where e.case_id=c.id and e.effective_date<=denver_today order by e.effective_date desc,e.recorded_at desc,e.id desc limit 1;
 if actual_phase is distinct from s.phase then raise exception 'Planned phase does not match the actual current study phase. Review phase decisions separately' using errcode='55000';end if;
 select e.phase into actual_phase from public.research_case_phase_events e where e.case_id=c.id and e.effective_date<=s.observation_date order by e.effective_date desc,e.recorded_at desc,e.id desc limit 1;
 if actual_phase is distinct from s.phase then raise exception 'Recorded phase on observation date does not match the plan' using errcode='55000';end if;
 if exists (
   select 1 from unnest(array['teacher_consent','parent_permission','student_assent','bsp_technical_review','safety_screen','target_routine_finalized','target_behavior_definition','fidelity_checklist_finalized','fidelity_checklist_second_review','baseline_orientation']) as keys(k)
   left join lateral (select e.status from public.research_protocol_checklist_events e where e.case_id=c.id and e.item_key=keys.k and e.status_date<=denver_today order by e.status_date desc,e.recorded_at desc,e.id desc limit 1) ck on true
   where ck.status is null or (ck.status<>'complete' and not(keys.k='student_assent' and ck.status='not_applicable'))
 ) then raise exception 'Required consent, eligibility, and measurement preparation must be documented before assignment' using errcode='55000';end if;
 if not exists(select 1 from (select status,completed_on from public.research_measure_events where case_id=c.id and measure_key='tses_pre' order by recorded_at desc,id desc limit 1) a where a.status='complete' and a.completed_on<=denver_today) then raise exception 'Pre-baseline TSES must be recorded' using errcode='55000';end if;
 select * into setup from public.research_observation_setup where case_id=c.id;
 if setup.case_id is null or not exists(select 1 from public.fidelity_targets f where f.case_id=c.id and f.active) then raise exception 'Finalize observation setup and fidelity checklist first' using errcode='55000';end if;

 select o.id into primary_id from public.research_observers o join public.research_observer_accounts a on a.observer_id=o.id and a.active where a.auth_user_id=auth.uid() and o.active and o.observer_type='primary_researcher';
 if primary_id is null or public.research_observer_status(primary_id,s.observation_date) is distinct from 'qualified' then raise exception 'The signed-in researcher must have an active qualified primary-researcher observer account' using errcode='55000';end if;
 if s.claimed_by is not null then
   if s.claim_status is distinct from 'approved' then raise exception 'Approve the IOA reservation first' using errcode='55000';end if;
   secondary_id:=s.claimed_by;
   if secondary_id=primary_id or public.research_observer_status(secondary_id,s.observation_date) is distinct from 'qualified' or not exists(
      select 1 from public.research_observers o join public.research_observer_accounts a on a.observer_id=o.id and a.active and a.auth_user_id is not null
      join public.research_spring_planner_members m on m.observer_id=o.id and m.enabled where o.id=secondary_id and o.active and o.observer_type='trained_observer'
   ) then raise exception 'Reserved observer is not qualified and authorized for independent IOA. Supported calibration uses the existing training workflow.' using errcode='55000';end if;
 elsif s.ioa_target and not coalesce(allow_priority_solo,false) then raise exception 'This is a priority IOA session. Approve a qualified reservation or explicitly confirm solo collection' using errcode='55000';end if;
 if exists(select 1 from public.research_observation_schedule_slots q where q.case_id=c.id and q.observation_date=s.observation_date) then raise exception 'An official slot already exists for this case/date. Review the existing assignment instead of duplicating it' using errcode='55000';end if;
 if exists(select 1 from public.research_observation_schedule_slots q left join public.research_spring_planner_slots sp on sp.live_slot_id=q.id
  where q.observation_date=s.observation_date and q.status in ('needs_assignment','scheduled','confirmed')
  and (q.primary_observer_id in (primary_id,secondary_id) or q.secondary_observer_id in (primary_id,secondary_id))
  and not(q.planned_end_time + case when lower(sp.school)=lower(s.school) then interval '5 minutes' else interval '30 minutes' end<=s.planned_start
    or s.planned_end + case when lower(sp.school)=lower(s.school) then interval '5 minutes' else interval '30 minutes' end<=q.planned_start_time))
 then raise exception 'Official assignment or travel conflict. Review the calendar' using errcode='55000';end if;
 insert into public.research_observation_schedule_slots(case_id,observation_date,planned_start_time,planned_end_time,primary_observer_id,secondary_observer_id,secondary_role,status,attendance_status,case_code_snapshot,routine_label_snapshot,created_by,updated_by)
 values(c.id,s.observation_date,s.planned_start,s.planned_end,primary_id,secondary_id,case when secondary_id is not null then 'formal_ioa' else null end,'needs_assignment','unchecked',c.case_code,setup.target_routine,auth.uid(),auth.uid()) returning id into live_id;
 update public.research_spring_planner_slots set live_slot_id=live_id,updated_at=now() where id=s.id;
 return live_id;
end $$;
revoke all on function public.research_admin_link_spring_slot(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.research_admin_link_spring_slot(uuid,uuid,boolean) to authenticated;

-- The existing schedule/collector functions remain the source of truth. The bridge requires same-day attendance and a phase match before enabling a linked assignment.
create function public.research_guard_linked_live_slot() returns trigger language plpgsql security definer set search_path='' as $$
declare plan public.research_spring_planner_slots%rowtype; actual_phase text;
begin
 select * into plan from public.research_spring_planner_slots where live_slot_id=old.id;
 if not found then return new;end if;
 if new.case_id is distinct from old.case_id or new.observation_date is distinct from old.observation_date
 or new.planned_start_time is distinct from old.planned_start_time or new.planned_end_time is distinct from old.planned_end_time
 or new.primary_observer_id is distinct from old.primary_observer_id or new.secondary_observer_id is distinct from old.secondary_observer_id or new.secondary_role is distinct from old.secondary_role
 then raise exception 'Linked assignment details are locked. Document a schedule disruption and arrange a reviewed replacement' using errcode='55000';end if;
 if new.status in ('scheduled','confirmed') then
   if new.attendance_status<>'student_present' or new.observation_date<>(now() at time zone 'America/Denver')::date then raise exception 'Confirm same-day student attendance before enabling a linked session' using errcode='55000';end if;
   select phase into actual_phase from public.research_case_phase_events where case_id=new.case_id and effective_date<=new.observation_date order by effective_date desc,recorded_at desc,id desc limit 1;
   if actual_phase is distinct from plan.phase then raise exception 'Actual phase differs from the plan. Review before collecting data' using errcode='55000';end if;
 end if;
 if new.status in ('needs_reschedule','cancelled') and (old.observation_id is not null or exists(select 1 from public.research_observation_records_v2 r where r.slot_id=old.id)) then raise exception 'Observation data already exist. Review the research record rather than cancelling' using errcode='55000';end if;
 return new;
end $$;
revoke all on function public.research_guard_linked_live_slot() from public,anon,authenticated;
create trigger guard_linked_live_slot before update on public.research_observation_schedule_slots for each row execute function public.research_guard_linked_live_slot();

create function public.research_admin_spring_attendance(target_plan_id uuid, attendance text) returns text
language plpgsql security definer set search_path='' as $$
declare s public.research_spring_planner_slots%rowtype; l public.research_observation_schedule_slots%rowtype; next_status text;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if attendance is null or attendance not in ('student_present','student_absent') then raise exception 'Select present or absent' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 select * into s from public.research_spring_planner_slots where id=target_plan_id and live_slot_id is not null for update;
 if not found then raise exception 'Create the official assignment first' using errcode='55000';end if;
 select * into l from public.research_observation_schedule_slots where id=s.live_slot_id for update;
 if l.observation_date<>(now() at time zone 'America/Denver')::date or l.status not in ('needs_assignment','scheduled','confirmed','needs_reschedule') or l.observation_id is not null or exists(select 1 from public.research_observation_records_v2 r where r.slot_id=l.id) then raise exception 'Attendance is for today, before data collection. Review existing records if already started' using errcode='55000';end if;
 next_status:=case when attendance='student_present' then 'confirmed' else 'needs_reschedule' end;
 update public.research_observation_schedule_slots set attendance_status=attendance,status=next_status,reschedule_reason=case when attendance='student_absent' then 'Student absent' else null end,updated_by=auth.uid(),updated_at=now() where id=l.id;
 return next_status;
end $$;
revoke all on function public.research_admin_spring_attendance(uuid,text) from public,anon,authenticated;
grant execute on function public.research_admin_spring_attendance(uuid,text) to authenticated;
