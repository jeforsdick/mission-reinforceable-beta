-- Public interest is not clearance, enrollment or an assignment.
create schema research_volunteer_private;
revoke all on schema research_volunteer_private from public,anon,authenticated;
create table research_volunteer_private.settings(singleton boolean primary key default true check(singleton),enabled boolean not null default false,updated_at timestamptz not null default now());
insert into research_volunteer_private.settings(singleton) values(true);
create table research_volunteer_private.requests(
 id uuid primary key default gen_random_uuid(),submission_key uuid not null unique,
 full_name text not null check(length(full_name) between 2 and 120),
 email text not null check(length(email) between 3 and 254),
 program text not null check(program in ('undergraduate','masters','doctoral','other')),
 selections jsonb not null check(jsonb_typeof(selections)='array' and jsonb_array_length(selections)<=250),
 submitted_at timestamptz not null default now(),status text not null default 'new' check(status in ('new','contacted','imported','closed')),
 reviewed_at timestamptz,reviewed_by uuid,imported_observer_id uuid references public.research_observers(id),imported_count integer,skipped_count integer
);
create index volunteer_requests_email_date on research_volunteer_private.requests(email,submitted_at desc);
create index volunteer_requests_date on research_volunteer_private.requests(submitted_at desc);
alter table research_volunteer_private.settings enable row level security;
alter table research_volunteer_private.requests enable row level security;
revoke all on all tables in schema research_volunteer_private from public,anon,authenticated;

-- Revision-bound opaque reference; no public slot IDs, location or participant details.
create function research_volunteer_private.available_slots()
returns table(slot_id uuid,token text,observation_date date,planned_start time,planned_end time)
language sql stable set search_path='' as $$
 select s.id,md5(s.id::text||'|'||s.observation_date::text||'|'||s.planned_start::text||'|'||s.planned_end::text||'|'||s.school||'|'||coalesce(s.teacher_initials,'')||'|'||s.phase),s.observation_date,s.planned_start,s.planned_end
 from public.research_spring_planner_slots s
 where s.status='open' and s.superseded_at is null and s.live_slot_id is null
 and s.observation_date between greatest(date '2027-01-05',(now() at time zone 'America/Denver')::date) and date '2027-05-25'
$$;

create function public.research_volunteer_calendar()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare opened boolean;
begin
 select enabled into opened from research_volunteer_private.settings where singleton;
 return jsonb_build_object('open',coalesce(opened,false),'slots',
 case when opened then coalesce((select jsonb_agg(jsonb_build_object('token',v.token,'date',v.observation_date,'start',v.planned_start,'end',v.planned_end) order by v.observation_date,v.planned_start) from research_volunteer_private.available_slots() v),'[]'::jsonb) else '[]'::jsonb end);
end $$;

create function public.research_volunteer_submit(p_key uuid,p_name text,p_email text,p_program text,p_tokens text[],p_contact_consent boolean,p_website text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare clean_name text:=btrim(coalesce(p_name,'')); clean_email text:=lower(btrim(coalesce(p_email,''))); tokens text[]:=coalesce(p_tokens,array[]::text[]); snapshot jsonb; opened boolean;
begin
 if p_key is null or p_contact_consent is distinct from true or coalesce(p_website,'')<>'' or
 length(clean_name) not between 2 and 120 or length(clean_email) not between 3 and 254 or
 clean_name ~ '[[:cntrl:]]' or clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or
 p_program is null or p_program not in ('undergraduate','masters','doctoral','other') or
 cardinality(tokens)>250 or array_position(tokens,null) is not null or
 exists(select 1 from unnest(tokens) t where t !~ '^[0-9a-f]{32}$') or cardinality(tokens)<>(select count(distinct t) from unnest(tokens) t)
 then raise exception 'Check the form and selected times.' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 perform pg_advisory_xact_lock(hashtext('mr-volunteer-recruitment-v1'));
 select enabled into opened from research_volunteer_private.settings where singleton;
 if opened is distinct from true then raise exception 'Volunteer recruitment is not open.' using errcode='55000';end if;
 if exists(select 1 from research_volunteer_private.requests where submission_key=p_key) then return jsonb_build_object('accepted',true);end if;
 if (select count(*) from research_volunteer_private.requests where submitted_at>now()-interval '1 hour')>=150
 or (select count(*) from research_volunteer_private.requests where email=clean_email and submitted_at>now()-interval '24 hours')>=4
 or (select count(*) from research_volunteer_private.requests where submitted_at>now()-interval '7 days')>=1000
 then raise exception 'Too many requests. Please contact the researcher or try again later.' using errcode='55000';end if;
 select coalesce(jsonb_agg(jsonb_build_object('slot_id',v.slot_id,'token',v.token,'date',v.observation_date,'start',v.planned_start,'end',v.planned_end) order by v.observation_date,v.planned_start),'[]'::jsonb)
 into snapshot from research_volunteer_private.available_slots() v where v.token=any(tokens);
 if jsonb_array_length(snapshot)<>cardinality(tokens) then raise exception 'The calendar changed. Refresh and review your selections.' using errcode='55000';end if;
 insert into research_volunteer_private.requests(submission_key,full_name,email,program,selections) values(p_key,clean_name,clean_email,p_program,snapshot);
 return jsonb_build_object('accepted',true);
end $$;

-- Only a unique, active, verified linked login with matching email can receive availability.
create function research_volunteer_private.match_observer(p_email text)
returns table(observer_id uuid,display_name text,planning_enabled boolean)
language sql stable set search_path='' as $$
 select o.id,o.display_name,coalesce(m.enabled,false)
 from public.research_observers o join public.research_observer_accounts a on a.observer_id=o.id and a.active
 join auth.users u on u.id=a.auth_user_id left join public.research_spring_planner_members m on m.observer_id=o.id
 left join public.research_observer_clearance c on c.observer_id=o.id
 where o.active and o.observer_type='trained_observer' and u.email_confirmed_at is not null and lower(btrim(u.email))=p_email
 and (o.login_email is null or lower(btrim(o.login_email))=p_email) and coalesce(c.clearance_status,'pending')<>'revoked'
$$;
revoke all on all functions in schema research_volunteer_private from public,anon,authenticated;

create function public.research_admin_volunteer_list()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 return jsonb_build_object('open',(select enabled from research_volunteer_private.settings where singleton),'requests',
 coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.full_name,'email',r.email,'program',r.program,'submitted_at',r.submitted_at,'status',r.status,'imported_count',r.imported_count,'skipped_count',r.skipped_count,
 'matches',coalesce((select jsonb_agg(to_jsonb(m)) from research_volunteer_private.match_observer(r.email) m),'[]'::jsonb),
 'selections',coalesce((select jsonb_agg(jsonb_build_object('date',s->>'date','start',s->>'start','end',s->>'end','current',exists(select 1 from research_volunteer_private.available_slots() v where v.slot_id=(s->>'slot_id')::uuid and v.token=s->>'token')) order by s->>'date',s->>'start') from jsonb_array_elements(r.selections) s),'[]'::jsonb)
 ) order by r.submitted_at desc) from research_volunteer_private.requests r),'[]'::jsonb));
end $$;
create function public.research_admin_volunteer_set_open(p_open boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if p_open is null then raise exception 'Choose open or closed';end if;
 perform pg_advisory_xact_lock(hashtext('mr-volunteer-recruitment-v1'));
 update research_volunteer_private.settings set enabled=p_open,updated_at=now() where singleton;return p_open;
end $$;
create function public.research_admin_volunteer_review(p_request uuid,p_action text,p_observer uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r research_volunteer_private.requests%rowtype; n integer:=0; available_count integer:=0; match_count integer;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 if p_action is null or p_action not in ('contacted','closed','import') then raise exception 'Invalid action';end if;
 perform pg_advisory_xact_lock(hashtext('mr-spring-planner-v1'));
 perform pg_advisory_xact_lock(hashtext('mr-volunteer-recruitment-v1'));
 select * into r from research_volunteer_private.requests where id=p_request for update;
 if not found or r.status in ('imported','closed') then raise exception 'Request already reviewed or unavailable' using errcode='55000';end if;
 if p_action='import' then
 select count(*) into match_count from research_volunteer_private.match_observer(r.email);
 if match_count<>1 or not exists(select 1 from research_volunteer_private.match_observer(r.email) m where m.observer_id=p_observer and m.planning_enabled)
 then raise exception 'Verify the volunteer, provision the matching account and enable planning access first.' using errcode='55000';end if;
 if jsonb_array_length(r.selections)=0 then raise exception 'This volunteer has not selected any times.' using errcode='55000';end if;
 -- Never resurrect a withdrawn request. Stale windows must be selected again.
 insert into research_spring_private.availability(slot_id,observer_id)
 select v.slot_id,p_observer from jsonb_array_elements(r.selections) s join research_volunteer_private.available_slots() v on v.slot_id=(s->>'slot_id')::uuid and v.token=s->>'token'
 on conflict(slot_id,observer_id) do nothing;
 get diagnostics n=row_count;
 select count(*) into available_count from jsonb_array_elements(r.selections) s join research_volunteer_private.available_slots() v on v.slot_id=(s->>'slot_id')::uuid and v.token=s->>'token'
 join research_spring_private.availability a on a.slot_id=v.slot_id and a.observer_id=p_observer and a.withdrawn_at is null;
 if available_count=0 then raise exception 'No unchanged available selections remain. Ask the volunteer to select new times.' using errcode='55000';end if;
 update research_volunteer_private.requests set status='imported',reviewed_at=now(),reviewed_by=auth.uid(),imported_observer_id=p_observer,imported_count=available_count,skipped_count=jsonb_array_length(r.selections)-available_count where id=r.id;
 return jsonb_build_object('imported',available_count,'new',n,'skipped',jsonb_array_length(r.selections)-available_count);
 else
 update research_volunteer_private.requests set status=p_action,reviewed_at=now(),reviewed_by=auth.uid() where id=r.id;
 return jsonb_build_object('status',p_action);
 end if;
end $$;
revoke all on function public.research_volunteer_calendar(),public.research_volunteer_submit(uuid,text,text,text,text[],boolean,text),public.research_admin_volunteer_list(),public.research_admin_volunteer_set_open(boolean),public.research_admin_volunteer_review(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.research_volunteer_calendar(),public.research_volunteer_submit(uuid,text,text,text,text[],boolean,text) to anon,authenticated;
grant execute on function public.research_admin_volunteer_list(),public.research_admin_volunteer_set_open(boolean),public.research_admin_volunteer_review(uuid,text,uuid) to authenticated;
notify pgrst,'reload schema';
