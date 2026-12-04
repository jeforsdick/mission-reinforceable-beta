-- Research preparation and follow-up history. Logistics only; never creates study cases,
-- changes enrollment/consent, activates an intervention, or contacts participants.
create schema research_prep_private;
revoke all on schema research_prep_private from public,anon,authenticated;
create table research_prep_private.events(
 id uuid primary key default gen_random_uuid(),
 scope text not null check(scope in ('study','plan','case')),
 scope_key text not null check(char_length(scope_key) between 1 and 100),
 task_key text not null check(char_length(task_key) between 1 and 80),
 status text not null check(status in ('pending','waiting','complete','closed','scheduled','clear')),
 due_date date,
 event_date date not null,
 note text not null check(char_length(btrim(note)) between 1 and 700),
 recorded_by uuid not null references auth.users(id),
 recorded_at timestamptz not null default clock_timestamp(),
 previous_id uuid unique references research_prep_private.events(id) on delete restrict,
 check(status not in ('waiting','scheduled') or due_date is not null),
 check(status not in ('complete','closed','clear') or due_date is null)
);
create index prep_events_lookup on research_prep_private.events(scope,scope_key,task_key,recorded_at desc,id desc);
alter table research_prep_private.events enable row level security;
revoke all on all tables in schema research_prep_private from public,anon,authenticated;
create function research_prep_private.prevent_mutation() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Preparation and follow-up history is append-only' using errcode='55000';end $$;
create trigger immutable_prep_events before update or delete on research_prep_private.events for each row execute function research_prep_private.prevent_mutation();

-- Keep prospective roster labels tied to the planner's exact identity snapshot. Do not
-- reuse a contact record for a changed teacher/school merely because a tier is reused.
create function research_prep_private.plan_targets() returns table(scope_key text,tier integer,teacher_initials text,school text,first_baseline date,baseline_slots bigint,confirmed_baseline bigint,held_slots bigint,total_slots bigint,published_slots bigint,linked_slots bigint)
language sql stable set search_path='' as $$
 select 'plan:'||s.tier::text||':'||md5(coalesce(s.teacher_initials,'')||chr(31)||s.school),s.tier::integer,s.teacher_initials,s.school,
 min(s.observation_date) filter(where s.phase='baseline'),count(*) filter(where s.phase='baseline'),
 count(*) filter(where s.phase='baseline' and s.time_confirmed),count(*) filter(where s.status='hold'),
 count(*),count(*) filter(where s.status='open'),count(*) filter(where s.live_slot_id is not null)
 from public.research_spring_planner_slots s
 where s.superseded_at is null and s.status<>'cancelled'
 and not exists(select 1 from public.research_spring_disruptions d where d.plan_slot_id=s.id)
 group by s.tier,s.teacher_initials,s.school
$$;
create function research_prep_private.real_cases() returns table(case_id uuid,study_id text,tier integer,teacher_initials text,current_phase text,schedule_active boolean,schedule_start time,schedule_end time)
language sql stable set search_path='' as $$
 select c.id,p.participant_code,cp.stagger_position::integer,
 (select upper(left(split_part(btrim(i.teacher_name),' ',1),1)||left(regexp_replace(btrim(i.teacher_name),'^.*[[:space:]]',''),1)) from public.intake_requests i where i.converted_case_id=c.id and i.status='converted' order by i.converted_at desc nulls last,i.id desc limit 1),
 coalesce((select e.phase from public.research_case_phase_events e where e.case_id=c.id and e.effective_date<=(now() at time zone 'America/Denver')::date order by e.effective_date desc,e.recorded_at desc,e.id desc limit 1),'prebaseline'),
 coalesce(s.active,false),s.routine_start_time,s.routine_end_time
 from public.cases c join public.participants p on p.case_id=c.id and p.is_test is false
 left join public.research_case_protocol cp on cp.case_id=c.id
 left join public.research_case_observation_schedule s on s.case_id=c.id
 where c.archived_at is null and p.participant_code !~* '^(MR|CASE)[-_]?(QA|DEMO|TEST)([-_]|$)'
 and c.case_code !~* '^(MR|CASE)[-_]?(QA|DEMO|TEST)([-_]|$)'
 and not exists(select 1 from public.participants other where other.case_id=c.id and other.id<>p.id)
$$;
-- Explicit categories: a reminder attached to an authoritative record is never a completion override.
create function research_prep_private.task_kind(target_scope text,target_task text) returns text
language sql immutable set search_path='' as $$
 select case
 when target_scope='study' and target_task in ('protocol_review','approved_storage','observer_irb_training','calendar_review','signup_qa','baseline_collection_qa','release_review','presurvey_setup') then 'logistics'
 when target_scope='plan' and target_task in ('teacher_contact','eligibility_contact','enrollment_followup','family_permission_followup','student_assent_followup','premeasure_followup','routine_followup') then 'logistics'
 when target_scope='case' and target_task in ('teacher_contact','eligibility_review','case_observer_review','coaching_documentation','time_confirmation','condition_check') then 'logistics'
 when target_scope='case' and target_task in ('teacher_consent','parent_permission','student_assent','bsp_technical_review','safety_screen','target_routine_finalized','target_behavior_definition','fidelity_checklist_finalized','fidelity_checklist_second_review','baseline_orientation','tses_pre','stagger_assignment','observation_setup','active_fidelity_targets','observer_readiness','study_code','intervention_orientation','intervention_decision','intervention_preparation','tses_post','urp_ir','teacher_interview','maintenance_review','closeout_review') then 'evidence'
 else null end
$$;
revoke all on all functions in schema research_prep_private from public,anon,authenticated;
create function public.research_admin_preparation_dashboard() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 select jsonb_build_object(
 'plan_targets',coalesce((select jsonb_agg(to_jsonb(x) order by x.tier,x.teacher_initials,x.school) from research_prep_private.plan_targets() x),'[]'::jsonb),
 'real_cases',coalesce((select jsonb_agg(to_jsonb(x) order by x.tier nulls last,x.study_id) from research_prep_private.real_cases() x),'[]'::jsonb),
 'events',coalesce((select jsonb_agg(to_jsonb(x) order by x.recorded_at desc,x.id desc) from research_prep_private.events x),'[]'::jsonb),
 'today',(now() at time zone 'America/Denver')::date
 ) into result;
 return result;
end $$;
create function public.research_admin_record_preparation_event(target_scope text,target_scope_key text,target_task_key text,target_status text,target_due_date date,target_event_date date,target_note text,expected_previous_id uuid default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare kind text; prior uuid; result uuid; today date:=(now() at time zone 'America/Denver')::date;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 kind:=research_prep_private.task_kind(target_scope,target_task_key);
 if kind is null or target_status is null or coalesce(char_length(btrim(target_note)),0) not between 1 and 700 or target_event_date is null or target_event_date>today or target_event_date<date '2026-01-01'
 then raise exception 'Choose a recognized task and document the actual logistics action' using errcode='22023';end if;
 if (kind='logistics' and target_status not in ('pending','waiting','complete','closed')) or (kind='evidence' and target_status not in ('scheduled','clear')) then raise exception 'Authoritative evidence cannot be marked complete by a task reminder' using errcode='22023';end if;
 if (target_status in ('waiting','scheduled') and target_due_date is null) or (target_status in ('complete','closed','clear') and target_due_date is not null) or (target_due_date is not null and (target_due_date<date '2026-01-01' or target_due_date>date '2028-12-31'))
 then raise exception 'Provide a valid follow-up date for the selected action' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtext('mr-preparation-events-v1'));
 if target_scope='study' and target_scope_key is distinct from 'study' then raise exception 'Invalid study scope' using errcode='22023';
 elsif target_scope='plan' and not exists(select 1 from research_prep_private.plan_targets() p where p.scope_key=target_scope_key) then raise exception 'Prospective planner identity changed; refresh and review roster' using errcode='55000';
 elsif target_scope='case' and not exists(select 1 from research_prep_private.real_cases() c where c.case_id::text=target_scope_key and c.current_phase not in ('withdrawn','complete')) then raise exception 'Only a current real research case may receive a preparation reminder' using errcode='55000';end if;
 select e.id into prior from research_prep_private.events e where e.scope=target_scope and e.scope_key=target_scope_key and e.task_key=target_task_key order by e.recorded_at desc,e.id desc limit 1;
 if prior is distinct from expected_previous_id then raise exception 'This task changed since loading. Refresh before recording another action' using errcode='55000';end if;
 insert into research_prep_private.events(scope,scope_key,task_key,status,due_date,event_date,note,recorded_by,previous_id)
 values(target_scope,target_scope_key,target_task_key,target_status,target_due_date,target_event_date,btrim(target_note),auth.uid(),prior) returning id into result;
 return result;
end $$;
revoke all on function public.research_admin_preparation_dashboard(),public.research_admin_record_preparation_event(text,text,text,text,date,date,text,uuid) from public,anon,authenticated;
grant execute on function public.research_admin_preparation_dashboard(),public.research_admin_record_preparation_event(text,text,text,text,date,date,text,uuid) to authenticated;
