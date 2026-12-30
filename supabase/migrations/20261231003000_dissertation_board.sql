create table research_spring_private.dissertation_plan (id boolean primary key default true check(id), content jsonb not null);
create table research_spring_private.dissertation_updates (item text primary key, state text not null check(state in ('Open','Waiting','Doing','Done','N/A')), note text not null check(length(note)<=1000), revision integer not null default 1, updated_at timestamptz not null default now(), updated_by uuid not null);
revoke all on research_spring_private.dissertation_plan,research_spring_private.dissertation_updates from public,anon,authenticated;
create function public.research_admin_dissertation_save(task_key text,new_state text,new_note text,expected_revision integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare rec research_spring_private.dissertation_updates;
begin
 if auth.uid() is null or public.is_research_admin() is not true then raise exception 'Admin required' using errcode='42501';end if;
 if task_key is null or task_key !~ '^(m([0-9]|[1-9][0-9]|1[0-2][0-9]|130)|c([0-9]|[1-8][0-9]|9[01])|r([0-9]|1[0-7])_[0-9]{4}-[0-9]{2}-[0-9]{2})$' or expected_revision is null or expected_revision<0 then raise exception 'Unknown task';end if;
 perform pg_advisory_xact_lock(hashtext('dissertation-'||task_key));
 if coalesce((select revision from research_spring_private.dissertation_updates where item=task_key),0)<>expected_revision then raise exception 'This item changed. Refresh before editing.';end if;
 insert into research_spring_private.dissertation_updates(item,state,note,updated_by)values(task_key,new_state,new_note,auth.uid()) on conflict(item) do update set state=excluded.state,note=excluded.note,updated_at=now(),updated_by=auth.uid(),revision=dissertation_updates.revision+1 returning * into rec;
 return to_jsonb(rec)-'updated_by';
end $$;
create function public.research_admin_dissertation_board() returns jsonb language plpgsql security definer set search_path='' as $$
declare plan jsonb; answer jsonb;
begin
 if auth.uid() is null or public.is_research_admin() is not true then raise exception 'Admin required' using errcode='42501';end if;
 select content into strict plan from research_spring_private.dissertation_plan;
 with cohort as (select c.id,c.case_code,cp.stagger_position tier,cp.planned_baseline_observations minimum,t->>'name' initials
 from jsonb_array_elements(plan->'links') t join public.cases c on c.id=(t->>'id')::uuid join public.research_case_protocol cp on cp.case_id=c.id and cp.stagger_position=(t->>'tier')::int where c.archived_at is null and exists(select 1 from public.participants p where p.case_id=c.id and p.is_test is false)),
 visits as (
 select s.id,s.tier,s.observation_date d,s.planned_start st,s.school,s.phase::text phase,s.time_confirmed confirmed,s.status::text status,r.primary_id is not null prim,r.secondary_id is not null paired,false live
 from public.research_spring_planner_slots s join cohort c on c.tier=s.tier and c.initials=s.teacher_initials left join research_spring_private.role_plans r on r.slot_id=s.id where s.live_slot_id is null and s.superseded_at is null and s.status in ('open','draft','hold')
 union all
 select l.id,c.tier,l.observation_date,l.planned_start_time,s.school,coalesce(o.phase::text,s.phase::text,'unassigned'),true,l.status::text,l.primary_observer_id is not null,l.secondary_observer_id is not null and l.secondary_role in ('formal_ioa','calibration_and_ioa'),true
 from public.research_observation_schedule_slots l join cohort c on c.id=l.case_id left join public.research_spring_planner_slots s on s.live_slot_id=l.id left join public.research_classroom_observations o on o.id=l.observation_id where l.status<>'cancelled'),
 delivery as (select c.tier,count(*) total,count(*) filter(where exists(select 1 from research_delivery_private.assignments a join research_delivery_private.submissions u on u.assignment_id=a.id where a.primary_review_id=r.id and a.cancelled_at is null and u.submitted_at is not null)) paired from cohort c join public.mr_procedural_fidelity_reviews r on r.case_id=c.id where research_delivery_private.eligible(r) and research_delivery_private.is_current(r) group by c.tier)
 select jsonb_build_object('plan',plan-'links','cases',(select jsonb_agg(to_jsonb(c)||jsonb_build_object('ops',jsonb_build_object('checklist',x->'checklist','measures',x->'measures','phase',x->'current_phase','history',x->'phase_history','prepared',x->'prepared_content','targets',x->'active_fidelity_target_count'))) from cohort c join jsonb_array_elements(public.research_admin_operations_dashboard()->'cases') x on x->>'id'=c.id::text),
 'visits',coalesce((select jsonb_agg(to_jsonb(v) order by d,st) from visits v),'[]'::jsonb),'coverage',public.research_admin_spring_ioa_progress(),'delivery',coalesce((select jsonb_agg(to_jsonb(d)) from delivery d),'[]'::jsonb),
 'updates',coalesce((select jsonb_object_agg(item,to_jsonb(u)-'updated_by') from research_spring_private.dissertation_updates u),'{}'::jsonb),'today',(now() at time zone 'America/Denver')::date) into answer;
 return answer;
end $$;
revoke all on function public.research_admin_dissertation_board(),public.research_admin_dissertation_save(text,text,text,integer) from public,anon;
grant execute on function public.research_admin_dissertation_board(),public.research_admin_dissertation_save(text,text,text,integer) to authenticated;