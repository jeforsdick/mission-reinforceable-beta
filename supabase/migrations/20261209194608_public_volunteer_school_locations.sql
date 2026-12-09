-- Travel planning: disclose only explicitly approved public school names.
-- Existing tokens, selections, permissions, and availability rules stay unchanged.
create or replace function public.research_volunteer_calendar()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare opened boolean;
begin
 select enabled into opened from research_volunteer_private.settings where singleton;
 return jsonb_build_object('open',coalesce(opened,false),'slots',
 case when opened then coalesce((select jsonb_agg(jsonb_build_object(
 'token',v.token,'date',v.observation_date,'start',v.planned_start,'end',v.planned_end,
 'school',case when s.school in ('Fremont Elementary','Farnsworth Elementary','Lincoln Elementary','Vista Elementary') then s.school else 'School to be confirmed' end
 ) order by v.observation_date,v.planned_start)
 from research_volunteer_private.available_slots() v
 join public.research_spring_planner_slots s on s.id=v.slot_id),'[]'::jsonb) else '[]'::jsonb end);
end $$;
revoke all on function public.research_volunteer_calendar() from public,anon,authenticated;
grant execute on function public.research_volunteer_calendar() to anon,authenticated;
notify pgrst,'reload schema';
