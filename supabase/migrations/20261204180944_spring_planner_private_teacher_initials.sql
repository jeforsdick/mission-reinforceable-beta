alter table public.research_spring_planner_slots add column teacher_initials text check (teacher_initials is null or teacher_initials ~ '^[A-Z]{2,4}$');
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
 where s.status='open' and s.observation_date>=(now() at time zone 'America/Denver')::date;
 return jsonb_build_object('allowed',true,'slots',result);
end $function$;
revoke all on function public.research_spring_signup_list() from public, anon, authenticated;
grant execute on function public.research_spring_signup_list() to authenticated;