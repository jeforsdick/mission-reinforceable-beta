CREATE OR REPLACE FUNCTION public.research_admin_spring_resolve_disruption(target_disruption_id uuid, target_resolution text, target_date date, target_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d public.research_spring_disruptions%rowtype; s public.research_spring_planner_slots%rowtype; replacement uuid; linked_case_id uuid; actual_phase text;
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
      select l.case_id into linked_case_id from public.research_observation_schedule_slots l where l.id=s.live_slot_id;
      select phase into actual_phase from public.research_case_phase_events e where e.case_id=linked_case_id and e.effective_date<=target_date order by e.effective_date desc,e.recorded_at desc,e.id desc limit 1;
      if actual_phase is distinct from s.phase then raise exception 'Actual phase differs from the missed session. Do not schedule a replacement in the wrong phase' using errcode='55000';end if;
      if exists(select 1 from public.research_observation_schedule_slots l where l.case_id=linked_case_id and l.observation_date=target_date) then raise exception 'An official observation already exists for that date';end if;
   end if;
   insert into public.research_spring_planner_slots(tier,observation_date,planned_start,planned_end,school,phase,purpose,ioa_target,researcher_required,status,teacher_initials)
   values(s.tier,target_date,s.planned_start,s.planned_end,s.school,s.phase,left('Replacement: '||s.purpose,100),s.ioa_target,s.researcher_required,'draft',s.teacher_initials) returning id into replacement;
 end if;
 update public.research_spring_disruptions set resolution=target_resolution,replacement_slot_id=replacement,resolution_note=btrim(target_note),resolved_by=auth.uid(),resolved_at=now() where id=d.id;
 -- Do not resolve a methodological study event merely because a replacement is planned.
 return replacement;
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
CREATE OR REPLACE FUNCTION public.research_admin_spring_attendance(target_plan_id uuid, attendance text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.research_spring_planner_slots%rowtype; l public.research_observation_schedule_slots%rowtype; next_status text;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if attendance is null or attendance not in ('student_present','student_absent') then raise exception 'Select present or absent' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 select * into s from public.research_spring_planner_slots where id=target_plan_id and live_slot_id is not null for update;
 if not found then raise exception 'Create the official assignment first' using errcode='55000';end if;
 select * into l from public.research_observation_schedule_slots where id=s.live_slot_id for update;
 if l.observation_date<>(now() at time zone 'America/Denver')::date or l.status not in ('needs_assignment','scheduled','confirmed','needs_reschedule') or l.observation_id is not null or exists(select 1 from public.research_observation_records_v2 r where r.slot_id=l.id) then raise exception 'Attendance is for today, before data collection. Review existing records if already started' using errcode='55000';end if;
 if attendance='student_absent' then
   perform public.research_admin_spring_record_disruption(target_plan_id,'student_absence','Student unavailable for scheduled observation.',true);
   return 'needs_reschedule';
 end if;
 next_status:='confirmed';
 update public.research_observation_schedule_slots set attendance_status=attendance,status=next_status,reschedule_reason=case when attendance='student_absent' then 'Student absent' else null end,updated_by=auth.uid(),updated_at=now() where id=l.id;
 return next_status;
end $function$;
CREATE OR REPLACE FUNCTION public.research_protect_linked_planner_slot()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if old.superseded_at is not null or old.live_slot_id is not null or exists(select 1 from public.research_spring_disruptions d where d.plan_slot_id=old.id) then
   raise exception 'This plan slot is historical or linked to an official observation. Review the live assignment; do not edit the original reservation.' using errcode='55000';
 end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end $function$;
