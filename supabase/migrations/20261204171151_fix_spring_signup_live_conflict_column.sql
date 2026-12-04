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
   if s.id is null or s.status<>'open' or s.observation_date<(now() at time zone 'America/Denver')::date then raise exception 'A selected slot is no longer available';end if;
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
     if exists(select 1 from public.research_observation_schedule_slots q where q.observation_date=s.observation_date and q.status in ('scheduled','confirmed') and (q.primary_observer_id=oid or q.secondary_observer_id=oid)
       and not (q.planned_end_time + interval '30 minutes' <= s.planned_start or s.planned_end + interval '30 minutes' <= q.planned_start_time))
       then raise exception 'A scheduled live observation may conflict. Ask the researcher to review';end if;
     update public.research_spring_planner_slots set claimed_by=oid,claim_status='requested',updated_at=now() where id=sid;
   end if;
 end loop;
 return public.research_spring_signup_list();
end $function$;
revoke all on function public.research_spring_signup_change(uuid[],text) from public,anon,authenticated;
grant execute on function public.research_spring_signup_change(uuid[],text) to authenticated;