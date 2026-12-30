create table public.research_schedule_overrides (
 id bigint generated always as identity primary key,
 slot_id uuid not null, scheduled_date date not null, start_time time not null,
 school text not null, reason text not null check(length(btrim(reason)) between 1 and 300),
 recorded_by uuid not null, recorded_at timestamptz not null default now()
);
alter table public.research_schedule_overrides enable row level security;
revoke all on public.research_schedule_overrides from public,anon,authenticated;
grant select on public.research_schedule_overrides to authenticated;
create policy admin_history on public.research_schedule_overrides for select to authenticated using (public.is_research_admin());
create or replace function public.research_admin_override_time(target_slot_id uuid, expected_update timestamptz, explanation text)
returns void language plpgsql security definer set search_path='' as $$
declare s public.research_spring_planner_slots%rowtype;
begin
 if auth.uid() is null or public.is_research_admin() is not true then raise exception 'Research admin required' using errcode='42501'; end if;
 if nullif(btrim(explanation),'') is null or length(btrim(explanation))>300 then raise exception 'Enter a reason of 1 to 300 characters'; end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 select * into s from public.research_spring_planner_slots where id=target_slot_id for update;
 if not found or s.updated_at is distinct from expected_update or s.status not in ('open','draft') or s.live_slot_id is not null or s.superseded_at is not null or s.time_confirmed or s.observation_date<(now() at time zone 'America/Denver')::date then raise exception 'Visit unavailable or changed. Refresh and review the schedule.';end if;
 perform public.research_spring_planner_manage(array[s.id],'confirm_time');
 insert into public.research_schedule_overrides(slot_id,scheduled_date,start_time,school,reason,recorded_by) values(s.id,s.observation_date,s.planned_start,s.school,btrim(explanation),auth.uid());
end $$;
revoke all on function public.research_admin_override_time(uuid,timestamptz,text) from public,anon;
grant execute on function public.research_admin_override_time(uuid,timestamptz,text) to authenticated;