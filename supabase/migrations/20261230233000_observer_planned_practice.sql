create or replace function public.research_observer_planned_practice() returns jsonb language sql stable security definer set search_path='' as $$
with packets as materialized (select j->>'case_code' code from jsonb_array_elements(public.research_observer_rehearsal_packets()) j)
select coalesce(jsonb_agg(jsonb_build_object('case_code',c.case_code,'observation_date',s.observation_date,'start',s.planned_start,'end',s.planned_end,'school',s.school,'confirmed',s.time_confirmed) order by s.observation_date,s.planned_start),'[]'::jsonb)
from public.research_observer_accounts a join public.research_observers o on o.id=a.observer_id
join research_spring_private.role_plans rp on o.id in (rp.primary_id,rp.secondary_id)
join public.research_spring_planner_slots s on s.id=rp.slot_id
join public.research_case_protocol p on p.stagger_position=s.tier
join public.cases c on c.id=p.case_id join packets on packets.code=c.case_code
join public.case_intake i on i.case_id=c.id
where a.auth_user_id=auth.uid() and a.active and o.active and public.research_observer_status(o.id,(now() at time zone 'America/Denver')::date)='qualified'
and s.observation_date>=(now() at time zone 'America/Denver')::date and s.status in ('open','draft') and s.live_slot_id is null and s.superseded_at is null and c.archived_at is null
and s.teacher_initials=upper(left(trim(i.teacher_name),1)||left(regexp_replace(trim(i.teacher_name),'^.*[[:space:]]',''),1))
and research_spring_private.eligible_choice(s.id,o.id)
$$;
revoke all on function public.research_observer_planned_practice() from public,anon;
grant execute on function public.research_observer_planned_practice() to authenticated;