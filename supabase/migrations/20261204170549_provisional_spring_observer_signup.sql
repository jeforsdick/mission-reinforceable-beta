
-- Provisional scheduling only. No case, phase, observation, or access writes.
create table if not exists public.research_spring_planner_slots (
 id uuid primary key default gen_random_uuid(),
 tier smallint not null check(tier between 1 and 5),
 observation_date date not null,
 planned_start time not null,
 planned_end time not null,
 school text not null check(char_length(school) between 1 and 100),
 phase text not null check(phase in ('baseline','intervention','maintenance')),
 purpose text not null check(char_length(purpose) between 1 and 100),
 ioa_target boolean not null default false,
 researcher_required boolean not null default false,
 status text not null default 'draft' check(status in ('draft','open','hold','cancelled')),
 claimed_by uuid references public.research_observers(id) on delete restrict,
 claim_status text check(claim_status in ('requested','approved')),
 time_confirmed boolean not null default false,
 updated_at timestamptz not null default now(),
 unique(tier,observation_date),
 check(planned_end=planned_start+interval '30 minutes' and planned_end>planned_start),
 check((claimed_by is null)=(claim_status is null)),
 check(claimed_by is null or status='open'),
 check(extract(isodow from observation_date) between 1 and 4)
);
create table if not exists public.research_spring_planner_members (
 observer_id uuid primary key references public.research_observers(id) on delete cascade,
 enabled boolean not null default false,
 updated_at timestamptz not null default now()
);
alter table public.research_spring_planner_slots enable row level security;
alter table public.research_spring_planner_members enable row level security;
revoke all on public.research_spring_planner_slots, public.research_spring_planner_members from public, anon, authenticated;
grant select on public.research_spring_planner_slots to authenticated;
grant select,insert,update on public.research_spring_planner_members to authenticated;
create policy "Research admin reads provisional slots" on public.research_spring_planner_slots for select to authenticated using ((select public.is_research_admin()));
create policy "Research admin manages planner members" on public.research_spring_planner_members for all to authenticated using ((select public.is_research_admin())) with check ((select public.is_research_admin()));

create or replace function public.research_spring_signup_list()
returns jsonb language plpgsql stable security definer set search_path='' as $$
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
 'id',s.id,'tier',s.tier,'observation_date',s.observation_date,'planned_start',s.planned_start,
 'planned_end',s.planned_end,'school',s.school,'phase',s.phase,'purpose',s.purpose,
 'ioa_target',s.ioa_target,'time_confirmed',s.time_confirmed,
 'state',case when s.claimed_by=oid then s.claim_status when s.claimed_by is null then 'available' else 'filled' end
 ) order by s.observation_date,s.planned_start),'[]'::jsonb) into result
 from public.research_spring_planner_slots s
 where s.status='open' and s.observation_date>=(now() at time zone 'America/Denver')::date;
 return jsonb_build_object('allowed',true,'slots',result);
end $$;
revoke all on function public.research_spring_signup_list() from public,anon,authenticated;
grant execute on function public.research_spring_signup_list() to authenticated;

create or replace function public.research_spring_signup_change(target_ids uuid[], action text)
returns jsonb language plpgsql security definer set search_path='' as $$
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
       and not (q.planned_end_time + interval '30 minutes' <= s.planned_start or s.planned_end + interval '30 minutes' <= q.planned_start))
       then raise exception 'A scheduled live observation may conflict. Ask the researcher to review';end if;
     update public.research_spring_planner_slots set claimed_by=oid,claim_status='requested',updated_at=now() where id=sid;
   end if;
 end loop;
 return public.research_spring_signup_list();
end $$;
revoke all on function public.research_spring_signup_change(uuid[],text) from public,anon,authenticated;
grant execute on function public.research_spring_signup_change(uuid[],text) to authenticated;

create or replace function public.research_spring_planner_manage(target_ids uuid[], action text, new_date date default null, new_start time default null, new_school text default null)
returns integer language plpgsql security definer set search_path='' as $$
declare sid uuid; s public.research_spring_planner_slots%rowtype; n integer:=0;
begin
 if not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if action is null or action not in ('open','hold','draft','cancel','approve','clear','confirm_time','edit') or coalesce(cardinality(target_ids),0) not between 1 and 300 or array_position(target_ids,null) is not null then raise exception 'Invalid selection';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 for sid in select distinct x from unnest(target_ids) x loop
   select * into s from public.research_spring_planner_slots where id=sid for update;
   if s.id is null then raise exception 'Slot not found';end if;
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
end $$;
revoke all on function public.research_spring_planner_manage(uuid[],text,date,time,text) from public,anon,authenticated;
grant execute on function public.research_spring_planner_manage(uuid[],text,date,time,text) to authenticated;
