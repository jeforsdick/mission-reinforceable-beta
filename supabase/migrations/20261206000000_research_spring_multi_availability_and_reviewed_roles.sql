-- Provisional availability and reviewed roles are separate from official research observations.
-- No existing calendar date, case, score, permission, or historical record is altered.
do $preflight$ begin
 if exists(select 1 from public.research_spring_planner_slots where superseded_at is null and live_slot_id is null and claimed_by is not null) then raise exception 'Review legacy reservations before migrating'; end if;
end $preflight$;
create schema research_spring_private;
revoke all on schema research_spring_private from public,anon,authenticated;
create table research_spring_private.availability (
 slot_id uuid not null references public.research_spring_planner_slots(id) on delete restrict,
 observer_id uuid not null references public.research_observers(id) on delete restrict,
 submitted_at timestamptz not null default now(), withdrawn_at timestamptz,
 primary key(slot_id,observer_id)
);
create table research_spring_private.role_plans (
 slot_id uuid primary key references public.research_spring_planner_slots(id) on delete restrict,
 primary_id uuid not null references public.research_observers(id) on delete restrict,
 secondary_id uuid references public.research_observers(id) on delete restrict,
 allow_priority_solo boolean not null default false,
 reviewed_by uuid not null references auth.users(id), reviewed_at timestamptz not null default now(),
 check(secondary_id is null or secondary_id<>primary_id)
);
alter table research_spring_private.availability enable row level security;
alter table research_spring_private.role_plans enable row level security;
revoke all on all tables in schema research_spring_private from public,anon,authenticated;

-- An availability request is not a commitment; eligibility is checked again at assignment.
create function research_spring_private.eligible_choice(slot uuid, observer uuid) returns boolean
language sql stable set search_path to '' as $$
 select exists(select 1 from public.research_spring_planner_slots s
 join public.research_observers o on o.id=observer and o.active
 join public.research_observer_accounts a on a.observer_id=o.id and a.active and a.auth_user_id is not null
 where s.id=slot and public.research_observer_status(o.id,s.observation_date)='qualified'
 and (o.observer_type='primary_researcher' or (o.observer_type='trained_observer' and exists(select 1 from public.research_spring_planner_members m where m.observer_id=o.id and m.enabled)
 and exists(select 1 from research_spring_private.availability av where av.slot_id=slot and av.observer_id=o.id and av.withdrawn_at is null))));
$$;
revoke all on function research_spring_private.eligible_choice(uuid,uuid) from public,anon,authenticated;

create or replace function public.research_spring_signup_list() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare oid uuid; result jsonb;
begin
 select a.observer_id into oid from public.research_observer_accounts a
 join public.research_observers o on o.id=a.observer_id and o.active
 join public.research_spring_planner_members m on m.observer_id=o.id and m.enabled
 left join public.research_observer_clearance c on c.observer_id=o.id
 where a.auth_user_id=auth.uid() and a.active and coalesce(c.clearance_status,'pending')<>'revoked';
 if oid is null then return jsonb_build_object('allowed',false,'slots','[]'::jsonb);end if;
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',s.id,'tier',s.tier,'teacher_initials',s.teacher_initials,'observation_date',s.observation_date,'planned_start',s.planned_start,
 'planned_end',s.planned_end,'school',s.school,'phase',s.phase,'purpose',s.purpose,'ioa_target',s.ioa_target,'time_confirmed',s.time_confirmed,
 'state',case when rp.primary_id=oid or rp.secondary_id=oid then 'approved' when av.observer_id is not null then 'requested' else 'available' end,
 'planned_role',case when rp.primary_id=oid then 'primary' when rp.secondary_id=oid then 'ioa' else null end
 ) order by s.observation_date,s.planned_start),'[]'::jsonb) into result
 from public.research_spring_planner_slots s
 left join research_spring_private.availability av on av.slot_id=s.id and av.observer_id=oid and av.withdrawn_at is null
 left join research_spring_private.role_plans rp on rp.slot_id=s.id
 where s.status='open' and s.live_slot_id is null and s.superseded_at is null and s.observation_date>=(now() at time zone 'America/Denver')::date;
 return jsonb_build_object('allowed',true,'slots',result);
end $$;
revoke all on function public.research_spring_signup_list() from public,anon,authenticated;
grant execute on function public.research_spring_signup_list() to authenticated;

create or replace function public.research_spring_signup_change(target_ids uuid[],action text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare oid uuid; sid uuid; s public.research_spring_planner_slots%rowtype;
begin
 if action is null or action not in ('request','release') or coalesce(cardinality(target_ids),0) not between 1 and 20 or array_position(target_ids,null) is not null then raise exception 'Invalid selection';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 select a.observer_id into oid from public.research_observer_accounts a
 join public.research_observers o on o.id=a.observer_id and o.active
 join public.research_spring_planner_members m on m.observer_id=o.id and m.enabled
 left join public.research_observer_clearance c on c.observer_id=o.id
 where a.auth_user_id=auth.uid() and a.active and coalesce(c.clearance_status,'pending')<>'revoked';
 if oid is null then raise exception 'Planning access is not enabled' using errcode='42501';end if;
 for sid in select distinct x from unnest(target_ids) x loop
  select * into s from public.research_spring_planner_slots where id=sid for update;
  if not found or s.status<>'open' or s.live_slot_id is not null or s.superseded_at is not null or s.observation_date<(now() at time zone 'America/Denver')::date then raise exception 'A selected slot is no longer available' using errcode='55000';end if;
  if action='release' then
   if exists(select 1 from research_spring_private.role_plans rp where rp.slot_id=sid and oid in(rp.primary_id,rp.secondary_id)) then raise exception 'Contact the researcher to change a reviewed role';end if;
   update research_spring_private.availability set withdrawn_at=now() where slot_id=sid and observer_id=oid and withdrawn_at is null;
  else
   -- Multiple observers may independently indicate availability for the same slot.
   -- Potential overlaps are resolved at role assignment, not treated as commitments.
   insert into research_spring_private.availability(slot_id,observer_id) values(sid,oid)
    on conflict(slot_id,observer_id) do update set submitted_at=excluded.submitted_at,withdrawn_at=null
    where research_spring_private.availability.withdrawn_at is not null;
  end if;
 end loop;
 return public.research_spring_signup_list();
end $$;
revoke all on function public.research_spring_signup_change(uuid[],text) from public,anon,authenticated;
grant execute on function public.research_spring_signup_change(uuid[],text) to authenticated;

create function public.research_admin_spring_availability_review() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 return jsonb_build_object(
 'availability',coalesce((select jsonb_agg(jsonb_build_object('slot_id',a.slot_id,'observer_id',a.observer_id,'eligible',research_spring_private.eligible_choice(a.slot_id,a.observer_id))) from research_spring_private.availability a join public.research_spring_planner_slots s on s.id=a.slot_id where a.withdrawn_at is null and s.superseded_at is null and s.status<>'cancelled'),'[]'::jsonb),
 'plans',coalesce((select jsonb_agg(jsonb_build_object('slot_id',rp.slot_id,'primary_id',rp.primary_id,'secondary_id',rp.secondary_id,'allow_priority_solo',rp.allow_priority_solo,'primary_eligible',research_spring_private.eligible_choice(rp.slot_id,rp.primary_id),'secondary_eligible',rp.secondary_id is null or research_spring_private.eligible_choice(rp.slot_id,rp.secondary_id))) from research_spring_private.role_plans rp join public.research_spring_planner_slots s on s.id=rp.slot_id where s.superseded_at is null and s.status<>'cancelled'),'[]'::jsonb),
 'researcher_ids',coalesce((select jsonb_agg(o.id) from public.research_observers o join public.research_observer_accounts a on a.observer_id=o.id and a.active and a.auth_user_id is not null where o.active and o.observer_type='primary_researcher' and public.research_observer_status(o.id)='qualified'),'[]'::jsonb));
end $$;
revoke all on function public.research_admin_spring_availability_review() from public,anon,authenticated;
grant execute on function public.research_admin_spring_availability_review() to authenticated;

create function public.research_admin_spring_plan_roles(target_slot_id uuid,target_primary_id uuid,target_secondary_id uuid,target_allow_priority_solo boolean) returns boolean
language plpgsql security definer set search_path to '' as $$
declare s public.research_spring_planner_slots%rowtype;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 select * into s from public.research_spring_planner_slots where id=target_slot_id for update;
 if not found or s.status<>'open' or s.live_slot_id is not null or s.superseded_at is not null or s.observation_date<(now() at time zone 'America/Denver')::date then raise exception 'Open a reviewed future slot before assigning roles' using errcode='55000';end if;
 if target_primary_id is null then
  if target_secondary_id is not null then raise exception 'A primary observer is required';end if;
  delete from research_spring_private.role_plans where slot_id=s.id;return true;
 end if;
 if target_primary_id=target_secondary_id then raise exception 'Primary and IOA observers must differ' using errcode='22023';end if;
 if not research_spring_private.eligible_choice(s.id,target_primary_id) or (target_secondary_id is not null and not research_spring_private.eligible_choice(s.id,target_secondary_id)) then raise exception 'Choose qualified authorized collectors who indicated availability, or an explicit researcher backup' using errcode='55000';end if;
 if s.ioa_target and target_secondary_id is null and not coalesce(target_allow_priority_solo,false) then raise exception 'Priority IOA needs a second observer or explicit solo review' using errcode='55000';end if;
 if exists(select 1 from research_spring_private.role_plans rp join public.research_spring_planner_slots q on q.id=rp.slot_id
 where q.id<>s.id and q.status='open' and q.live_slot_id is null and q.superseded_at is null and q.observation_date=s.observation_date
 and (rp.primary_id in(target_primary_id,target_secondary_id) or rp.secondary_id in(target_primary_id,target_secondary_id))
 and not(q.planned_end+case when lower(q.school)=lower(s.school) then interval '5 minutes' else interval '30 minutes' end<=s.planned_start or s.planned_end+case when lower(q.school)=lower(s.school) then interval '5 minutes' else interval '30 minutes' end<=q.planned_start)) then raise exception 'Planned role or travel conflict' using errcode='55000';end if;
 if exists(select 1 from public.research_observation_schedule_slots q left join public.research_spring_planner_slots sp on sp.live_slot_id=q.id where q.observation_date=s.observation_date and q.status in ('needs_assignment','scheduled','confirmed')
 and (q.primary_observer_id in(target_primary_id,target_secondary_id) or q.secondary_observer_id in(target_primary_id,target_secondary_id))
 and not(q.planned_end_time+case when lower(sp.school)=lower(s.school) then interval '5 minutes' else interval '30 minutes' end<=s.planned_start or s.planned_end+case when lower(sp.school)=lower(s.school) then interval '5 minutes' else interval '30 minutes' end<=q.planned_start_time)) then raise exception 'Official assignment or travel conflict' using errcode='55000';end if;
 insert into research_spring_private.role_plans(slot_id,primary_id,secondary_id,allow_priority_solo,reviewed_by) values(s.id,target_primary_id,target_secondary_id,coalesce(target_allow_priority_solo,false),auth.uid())
 on conflict(slot_id) do update set primary_id=excluded.primary_id,secondary_id=excluded.secondary_id,allow_priority_solo=excluded.allow_priority_solo,reviewed_by=excluded.reviewed_by,reviewed_at=now();
 return true;
end $$;
revoke all on function public.research_admin_spring_plan_roles(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.research_admin_spring_plan_roles(uuid,uuid,uuid,boolean) to authenticated;

create function public.research_admin_spring_reset_availability(target_slot_id uuid) returns boolean
language plpgsql security definer set search_path to '' as $$
declare s public.research_spring_planner_slots%rowtype;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 select * into s from public.research_spring_planner_slots where id=target_slot_id for update;
 if not found or s.status not in ('open','draft','hold') or s.live_slot_id is not null or s.superseded_at is not null then raise exception 'Historical or official assignments must be reviewed separately' using errcode='55000';end if;
 update research_spring_private.availability set withdrawn_at=now() where slot_id=s.id and withdrawn_at is null;
 delete from research_spring_private.role_plans where slot_id=s.id;
 return true;
end $$;
revoke all on function public.research_admin_spring_reset_availability(uuid) from public,anon,authenticated;
grant execute on function public.research_admin_spring_reset_availability(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.research_admin_link_spring_slot(target_slot_id uuid, target_case_id uuid, allow_priority_solo boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 s public.research_spring_planner_slots%rowtype;
 setup public.research_observation_setup%rowtype;
 c public.cases%rowtype;
 primary_id uuid;
 secondary_id uuid;
 live_id uuid;
 solo_ok boolean;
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

 select rp.primary_id,rp.secondary_id,rp.allow_priority_solo into primary_id,secondary_id,solo_ok from research_spring_private.role_plans rp where rp.slot_id=s.id;
 if primary_id is null then raise exception 'Choose and save a primary observer before creating an official assignment' using errcode='55000';end if;
 if not research_spring_private.eligible_choice(s.id,primary_id) or (secondary_id is not null and not research_spring_private.eligible_choice(s.id,secondary_id)) then raise exception 'Selected observers must still be qualified, authorized, and available' using errcode='55000';end if;
 if primary_id=secondary_id then raise exception 'Observers must be different' using errcode='22023';end if;
 if s.ioa_target and secondary_id is null and not coalesce(solo_ok,false) then raise exception 'Priority IOA needs a second observer or explicit solo review' using errcode='55000';end if;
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
end $function$;

revoke all on function public.research_admin_link_spring_slot(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.research_admin_link_spring_slot(uuid,uuid,boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.research_spring_planner_manage(target_ids uuid[], action text, new_date date DEFAULT NULL::date, new_start time without time zone DEFAULT NULL::time without time zone, new_school text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare sid uuid; s public.research_spring_planner_slots%rowtype; n integer:=0;
begin
 if not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if action is null or action not in ('open','hold','draft','cancel','approve','clear','confirm_time','edit') or coalesce(cardinality(target_ids),0) not between 1 and 300 or array_position(target_ids,null) is not null then raise exception 'Invalid selection';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 for sid in select distinct x from unnest(target_ids) x loop
   select * into s from public.research_spring_planner_slots where id=sid for update;
   if s.id is null then raise exception 'Slot not found';end if;
   if action in ('approve','clear') then raise exception 'Legacy reservations retired. Refresh the calendar and use availability and roles' using errcode='55000';end if;
   if action in ('edit','hold','draft','cancel') and (exists(select 1 from research_spring_private.availability a where a.slot_id=s.id and a.withdrawn_at is null) or exists(select 1 from research_spring_private.role_plans rp where rp.slot_id=s.id)) then
    raise exception 'Contact interested observers and reset provisional availability before editing or holding, or record a disruption' using errcode='55000';
   end if;
   if action='open' then
     if s.status not in ('draft','hold') or s.claimed_by is not null then raise exception 'Only a draft or held slot may be opened';end if;
     update public.research_spring_planner_slots set status='open',updated_at=now() where id=sid;
   elsif action in ('hold','draft','cancel') then
     if s.claimed_by is not null then raise exception 'Clear the reservation and contact its observer before changing status';end if;
     update public.research_spring_planner_slots set status=case when action='cancel' then 'cancelled' else action end,updated_at=now() where id=sid;
   elsif action='clear' then
     update public.research_spring_planner_slots set claimed_by=null,claim_status=null,updated_at=now() where id=sid;
   elsif action='approve' then
     if s.status<>'open' or s.claim_status is distinct from 'requested' or not exists(
      select 1 from public.research_spring_planner_members m join public.research_observers o on o.id=m.observer_id and o.active
      join public.research_observer_accounts a on a.observer_id=o.id and a.active and a.auth_user_id is not null
      left join public.research_observer_clearance c on c.observer_id=o.id
      where m.observer_id=s.claimed_by and m.enabled and coalesce(c.clearance_status,'pending')<>'revoked'
     ) then raise exception 'Only active, authorized pending reservations can be approved';end if;
     update public.research_spring_planner_slots set claim_status='approved',updated_at=now() where id=sid;
   elsif action='confirm_time' then
     if s.status='hold' or s.status='cancelled' then raise exception 'Confirm enrollment before confirming time';end if;
     update public.research_spring_planner_slots set time_confirmed=true,updated_at=now() where id=sid;
   elsif action='edit' then
     if cardinality(target_ids)<>1 or s.claimed_by is not null or new_date is null or new_start is null or nullif(btrim(new_school),'') is null or
       new_date<'2027-01-05' or new_date>'2027-05-25' or extract(isodow from new_date) not between 1 and 4 or new_date in (
       '2027-01-18','2027-02-11','2027-02-15','2027-02-16','2027-03-11','2027-03-15','2027-03-29','2027-03-30','2027-03-31','2027-04-01','2027-04-05'
       ) or new_start<'08:00' or new_start>'15:00' then raise exception 'Choose a valid full school day and 30-minute time; clear existing reservations first';end if;
     if s.tier=2 and new_start<'12:00' then raise exception 'Tier 2 is afternoon-only';end if;
     update public.research_spring_planner_slots set observation_date=new_date,planned_start=new_start,planned_end=new_start+interval '30 minutes',school=btrim(new_school),time_confirmed=false,status=case when status='hold' then 'hold' else 'draft' end,updated_at=now() where id=sid;
   end if;
   n:=n+1;
 end loop;
 return n;
end $function$;

CREATE OR REPLACE FUNCTION public.research_admin_spring_record_disruption(target_plan_id uuid, target_reason text, target_note text, target_phase_review boolean DEFAULT true)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 recipients:=array[s.claimed_by]||array(select a.observer_id from research_spring_private.availability a where a.slot_id=s.id and a.withdrawn_at is null)||array(select rp.primary_id from research_spring_private.role_plans rp where rp.slot_id=s.id)||array(select rp.secondary_id from research_spring_private.role_plans rp where rp.slot_id=s.id);
 if s.live_slot_id is not null then
   select * into l from public.research_observation_schedule_slots where id=s.live_slot_id for update;
   if not found or l.status not in ('needs_assignment','scheduled','confirmed','needs_reschedule','cancelled')
   or l.observation_id is not null or exists(select 1 from public.research_observation_records_v2 r where r.slot_id=l.id)
   then raise exception 'Observation collection has started or finished. Use the existing research-record review instead' using errcode='55000';end if;
   recipients:=recipients||array[l.primary_observer_id,l.secondary_observer_id];
   event_note:='Planned observation '||s.observation_date::text||'; reason: '||replace(target_reason,'_',' ')||'. '||btrim(target_note);
   event_id:=(public.research_admin_record_study_event(l.case_id,least(today,s.observation_date),case when s.observation_date>today then 'missed_observation' else target_reason end,event_note,true,false,review,'Scheduling decision pending; no outcome score recorded.')->>'id')::uuid;
 end if;
 if s.live_slot_id is null then
   update public.research_spring_planner_slots set status='cancelled',claimed_by=null,claim_status=null,updated_at=now() where id=s.id;
 end if;
 insert into public.research_spring_disruptions(plan_slot_id,reason,brief_note,affects_phase_interpretation,study_event_id,recorded_by)
 values(s.id,target_reason,btrim(target_note),review,event_id,actor) returning id into d;
 if s.live_slot_id is not null then
   update public.research_observation_schedule_slots set status='needs_reschedule',
   attendance_status=case when target_reason='student_absence' and s.observation_date=today then 'student_absent' else 'unchecked' end,
   reschedule_reason=replace(target_reason,'_',' '),updated_by=actor,updated_at=now() where id=l.id;
 end if;
 insert into public.research_spring_observer_notices(disruption_id,observer_id,observation_date,planned_start,planned_end)
 select distinct d,x,s.observation_date,s.planned_start,s.planned_end from unnest(recipients) x
 join public.research_observers o on o.id=x and o.active and o.observer_type<>'primary_researcher'
 where exists(select 1 from public.research_observer_accounts a where a.observer_id=o.id and a.active and a.auth_user_id is not null)
 on conflict(disruption_id,observer_id) do nothing;
 return d;
end $function$;

