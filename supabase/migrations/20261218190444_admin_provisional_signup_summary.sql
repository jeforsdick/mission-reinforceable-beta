CREATE OR REPLACE FUNCTION public.research_admin_spring_availability_review()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 return jsonb_build_object(
 'provisional',coalesce((select jsonb_agg(to_jsonb(p)) from (select distinct o.id observer_id,v.slot_id
 from research_volunteer_private.requests r
 join public.research_observers o on o.login_email=lower(btrim(r.email)) and o.active and o.observer_type='trained_observer'
 join public.research_observer_accounts a on a.observer_id=o.id and a.active
 join auth.users u on u.id=a.auth_user_id and lower(btrim(u.email))=o.login_email and u.deleted_at is null
 join public.research_spring_planner_members m on m.observer_id=o.id and m.enabled
 join public.research_observer_clearance c on c.observer_id=o.id and c.clearance_status<>'revoked'
 cross join lateral jsonb_array_elements(r.selections) sel
 join research_volunteer_private.available_slots() v on v.slot_id::text=sel->>'slot_id' and v.token=sel->>'token'
 where r.status in ('new','contacted') and lower(btrim(r.full_name))=lower(btrim(o.display_name))
 and not exists(select 1 from research_spring_private.availability av where av.observer_id=o.id and av.slot_id=v.slot_id)) p),'[]'::jsonb),
 'availability',coalesce((select jsonb_agg(jsonb_build_object('slot_id',a.slot_id,'observer_id',a.observer_id,'eligible',research_spring_private.eligible_choice(a.slot_id,a.observer_id))) from research_spring_private.availability a join public.research_spring_planner_slots s on s.id=a.slot_id where a.withdrawn_at is null and s.superseded_at is null and s.status<>'cancelled'),'[]'::jsonb),
 'plans',coalesce((select jsonb_agg(jsonb_build_object('slot_id',rp.slot_id,'primary_id',rp.primary_id,'secondary_id',rp.secondary_id,'allow_priority_solo',rp.allow_priority_solo,'primary_eligible',research_spring_private.eligible_choice(rp.slot_id,rp.primary_id),'secondary_eligible',rp.secondary_id is null or research_spring_private.eligible_choice(rp.slot_id,rp.secondary_id))) from research_spring_private.role_plans rp join public.research_spring_planner_slots s on s.id=rp.slot_id where s.superseded_at is null and s.status<>'cancelled'),'[]'::jsonb),
 'researcher_ids',coalesce((select jsonb_agg(o.id) from public.research_observers o join public.research_observer_accounts a on a.observer_id=o.id and a.active and a.auth_user_id is not null where o.active and o.observer_type='primary_researcher' and public.research_observer_status(o.id)='qualified'),'[]'::jsonb));
end $function$
;