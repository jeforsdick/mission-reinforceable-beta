-- Enforce a final same-day check on the raw record insertion path for linked slots.
create function public.research_guard_linked_observation_record() returns trigger
language plpgsql security definer set search_path='' as $$
declare plan public.research_spring_planner_slots%rowtype; live public.research_observation_schedule_slots%rowtype; actual_phase text;
begin
 select * into plan from public.research_spring_planner_slots where live_slot_id=new.slot_id;
 if not found then return new;end if;
 select * into live from public.research_observation_schedule_slots where id=new.slot_id;
 select phase into actual_phase from public.research_case_phase_events where case_id=live.case_id and effective_date<=live.observation_date order by effective_date desc,recorded_at desc,id desc limit 1;
 if live.attendance_status is distinct from 'student_present' or live.status not in ('scheduled','confirmed')
 or live.observation_date<>(now() at time zone 'America/Denver')::date
 or new.case_id is distinct from live.case_id or new.observation_date is distinct from live.observation_date
 or new.phase is distinct from plan.phase or actual_phase is distinct from plan.phase
 or not exists(select 1 from public.cases c join public.participants p on p.case_id=c.id where c.id=live.case_id and c.archived_at is null and p.is_test is false)
 then raise exception 'Linked observation requires same-day attendance, active real case and matching actual phase' using errcode='55000';end if;
 return new;
end $$;
revoke all on function public.research_guard_linked_observation_record() from public,anon,authenticated;
create trigger guard_linked_observation_record before insert on public.research_observation_records_v2 for each row execute function public.research_guard_linked_observation_record();
