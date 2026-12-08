-- Run only after the protected draft SQL in a disposable Supabase stack.
\set ON_ERROR_STOP on
begin;
do $seed$
declare d date:=(now() at time zone 'America/Denver')::date;
begin
 if inet_server_addr() is not null or current_database()<>'postgres' or current_user<>'postgres' then raise exception 'Local replay only';end if;
 insert into auth.users(id,aud,role,email,created_at,updated_at)
 select ('f1c73000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'authenticated','authenticated','measurement-fixture-'||i||'@example.invalid',now(),now() from generate_series(1,4) i;
 insert into public.profiles(id,display_name,email,role,active) values('f1c73000-0000-4000-8000-000000000001','Fictional admin','measurement-fixture-1@example.invalid','research_admin',true) on conflict(id) do update set role='research_admin',active=true;
 insert into public.research_observers(id,observer_code,display_name,observer_type,created_by)
 select ('f1c73000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'MEASURE-'||i,'Fictional observer '||i,case when i=1 then 'primary_researcher' else 'trained_observer' end,'f1c73000-0000-4000-8000-000000000001'::uuid from generate_series(1,4) i;
 insert into public.research_observer_accounts(observer_id,auth_user_id,active) select id,id,true from public.research_observers where observer_code like 'MEASURE-%';
 insert into public.research_observer_clearance(observer_id,clearance_status) select id,'cleared' from public.research_observers where observer_code like 'MEASURE-%' on conflict(observer_id) do update set clearance_status=excluded.clearance_status;
 insert into public.cases(id,case_code,student_alias,active) values
 ('f1c73000-0000-4000-8000-000000000010','CASE-SIM-MEAS-01','Fictional A',true),
 ('f1c73000-0000-4000-8000-000000000011','CASE-SIM-MEAS-02','Fictional B',true);
 insert into public.research_observation_setup(case_id,target_routine,target_behavior_definition,created_by,updated_by)
 select id,'Fictional routine','Fictional student behavior','f1c73000-0000-4000-8000-000000000001','f1c73000-0000-4000-8000-000000000001' from public.cases where case_code like 'CASE-SIM-MEAS-%';
 insert into public.research_case_phase_events(case_id,phase,effective_date,recorded_by)
 select id,'baseline',d,'f1c73000-0000-4000-8000-000000000001' from public.cases where case_code like 'CASE-SIM-MEAS-%';
 insert into public.fidelity_targets(id,case_id,domain,description,sort_order,active,target_key) values
 ('f1c73000-0000-4000-8000-000000000020','f1c73000-0000-4000-8000-000000000010','proactive','Fictional target',1,true,'proactive_01'),
 ('f1c73000-0000-4000-8000-000000000021','f1c73000-0000-4000-8000-000000000011','proactive','Fictional target',1,true,'proactive_01');
 insert into public.research_observation_schedule_slots(id,case_id,observation_date,planned_start_time,planned_end_time,primary_observer_id,secondary_observer_id,secondary_role,status,attendance_status,created_by,case_code_snapshot,routine_label_snapshot) values
 ('f1c73000-0000-4000-8000-000000000030','f1c73000-0000-4000-8000-000000000010',d,'09:00','09:30','f1c73000-0000-4000-8000-000000000002','f1c73000-0000-4000-8000-000000000003','formal_ioa','confirmed','student_present','f1c73000-0000-4000-8000-000000000001','CASE-SIM-MEAS-01','Fictional routine'),
 ('f1c73000-0000-4000-8000-000000000031','f1c73000-0000-4000-8000-000000000011',d,'10:00','10:30','f1c73000-0000-4000-8000-000000000002',null,null,'confirmed','student_present','f1c73000-0000-4000-8000-000000000001','CASE-SIM-MEAS-02','Fictional routine');
 insert into research_measurement_private.slot_plan(slot_id,guide_version,target_guide,timestamp_basis,enabled)
 values ('f1c73000-0000-4000-8000-000000000030','fictional-guide-1','[{"id":"f1c73000-0000-4000-8000-000000000020","description":"Fictional target","opportunity":"Fictional task starts","correct":"Expected response","incorrect":"Omission","repeat_rule":"New task","exclusions":"Not observable","time_anchor":"Scoring click"}]','score_click',true);
end $seed$;
set local role authenticated;
select set_config('request.jwt.claim.sub','f1c73000-0000-4000-8000-000000000004',true);
select set_config('request.jwt.claims','{"sub":"f1c73000-0000-4000-8000-000000000004","role":"authenticated"}',true);
do $$ begin
 begin perform public.research_observer_measurement_draft_prepare('f1c73000-0000-4000-8000-000000000030');raise exception 'Unassigned start accepted';exception when insufficient_privilege then null;end;
 begin perform public.research_admin_measurement_draft_read('f1c73000-0000-4000-8000-000000000030');raise exception 'Nonadmin read accepted';exception when insufficient_privilege then null;end;
 if has_table_privilege('authenticated','research_measurement_private.submissions','SELECT') or has_table_privilege('authenticated','research_measurement_private.submissions','INSERT') or has_table_privilege('authenticated','research_measurement_private.slot_plan','UPDATE') then raise exception 'Private table grant';end if;
end $$;
select set_config('request.jwt.claim.sub','f1c73000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"f1c73000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ declare x jsonb;begin
 begin perform public.research_observer_measurement_draft_prepare('f1c73000-0000-4000-8000-000000000031');raise exception 'Unarmed slot accepted';exception when sqlstate '55000' then null;end;
 x:=public.research_observer_measurement_draft_prepare('f1c73000-0000-4000-8000-000000000030');
 if x->>'observer_role'<>'primary' or x->>'timestamp_basis'<>'score_click' or x->>'submitted'<>'false' then raise exception 'Wrong primary context';end if;
 begin perform public.research_observer_measurement_draft_submit('f1c73000-0000-4000-8000-000000000030','{"elapsed_seconds":1800}');raise exception 'Premature completion accepted';exception when invalid_parameter_value then null;end;
end $$;
select set_config('request.jwt.claim.sub','f1c73000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"f1c73000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ declare x jsonb;begin
 x:=public.research_observer_measurement_draft_prepare('f1c73000-0000-4000-8000-000000000030');
 if x->>'observer_role'<>'secondary' or x->>'submitted'<>'false' then raise exception 'Wrong secondary context';end if;
end $$;
reset role;
-- Only the test owner moves fixture start timestamps so the test need not wait 30 minutes.
update public.research_observation_records_v2 set started_at=clock_timestamp()-interval '31 minutes' where slot_id='f1c73000-0000-4000-8000-000000000030';
set local role authenticated;
select set_config('request.jwt.claim.sub','f1c73000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"f1c73000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $primary$
declare s uuid:='f1c73000-0000-4000-8000-000000000030'; t text:='f1c73000-0000-4000-8000-000000000020'; p jsonb; x jsonb; again jsonb;
begin
 p:=jsonb_build_object('elapsed_seconds',1800,'timestamp_basis','score_click','events','[]'::jsonb,'unobservable_windows','[]'::jsonb,'target_reviews',jsonb_build_object(t,'no_opportunity'),'interval_scores',(select jsonb_agg('did_not_occur'::text) from generate_series(1,120)));
 begin perform public.research_observer_measurement_draft_submit(s,p||jsonb_build_object('observer_id','forged'));raise exception 'Spoof accepted';exception when invalid_parameter_value then null;end;
 begin perform public.research_observer_measurement_draft_submit(s,jsonb_set(p,'{interval_scores}','[]'));raise exception 'Incomplete intervals accepted';exception when invalid_parameter_value then null;end;
 x:=public.research_observer_measurement_draft_submit(s,p);
 if x->'summary'->'fidelity'->'percent' is distinct from 'null'::jsonb or x->'summary'->'student'->>'percent'<>'0.00000000000000000000' and (x->'summary'->'student'->>'percent')::numeric<>0 then raise exception 'Missing fidelity or valid student outcome lost: %',x->'summary';end if;
 again:=public.research_observer_measurement_draft_submit(s,p);if x is distinct from again then raise exception 'Retry changed submitted result';end if;
 begin perform public.research_observer_measurement_draft_submit(s,jsonb_set(p,'{interval_scores,0}','"occurred"'));raise exception 'Overwrite accepted';exception when sqlstate '55000' then null;end;
 if public.research_observer_measurement_draft_prepare(s)->>'submitted'<>'true' then raise exception 'Own reload failed';end if;
 raise notice 'PASS protected primary missing fidelity, valid student, spoof rejection, idempotency, immutable retry';
end $primary$;
select set_config('request.jwt.claim.sub','f1c73000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"f1c73000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $secondary$
declare s uuid:='f1c73000-0000-4000-8000-000000000030'; t text:='f1c73000-0000-4000-8000-000000000020'; p jsonb; x jsonb;
begin
 if public.research_observer_measurement_draft_prepare(s)->>'submitted'<>'false' then raise exception 'Partner submission leaked';end if;
 p:=jsonb_build_object('elapsed_seconds',1800,'timestamp_basis','score_click','events',jsonb_build_array(jsonb_build_object('event_id','fixture-e1','target_id',t,'elapsed_seconds',10,'implementation','implemented','desired_outcome','yes')),'unobservable_windows','[]'::jsonb,'target_reviews',jsonb_build_object(t,'events_reviewed'),'interval_scores',(select jsonb_agg('not_observed'::text) from generate_series(1,120)));
 x:=public.research_observer_measurement_draft_submit(s,p);
 if (x->'summary'->'fidelity'->>'percent')::numeric is distinct from 100::numeric or x->'summary'->'student'->'percent' is distinct from 'null'::jsonb then raise exception 'Missing student or valid fidelity lost';end if;
 if x->'record'->'events'->0?'anchor_seconds' or not(x->'record'->'events'->0?'elapsed_seconds') then raise exception 'Legacy click misrepresented';end if;
 begin perform public.research_admin_measurement_draft_read(s);raise exception 'Observer admin read accepted';exception when insufficient_privilege then null;end;
 raise notice 'PASS independent secondary missing student, valid fidelity, preserved score-click semantics';
end $secondary$;
reset role;
update public.research_observer_clearance set clearance_status='revoked' where observer_id='f1c73000-0000-4000-8000-000000000003';
set local role authenticated;
do $$ begin
 begin perform public.research_observer_measurement_draft_prepare('f1c73000-0000-4000-8000-000000000030');raise exception 'Revoked observer accepted';exception when sqlstate '55000' then null;end;
end $$;
select set_config('request.jwt.claim.sub','f1c73000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"f1c73000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$ declare x jsonb;begin
 x:=public.research_admin_measurement_draft_read('f1c73000-0000-4000-8000-000000000030');
 if jsonb_array_length(x)<>2 then raise exception 'Admin expected two separate records';end if;
 raise notice 'PASS authenticated research admin review, revoked clearance enforcement';
end $$;
reset role;
do $$ begin
 if has_function_privilege('anon','public.research_observer_measurement_draft_prepare(uuid)','EXECUTE') or has_function_privilege('anon','public.research_observer_measurement_draft_submit(uuid,jsonb)','EXECUTE') or has_function_privilege('anon','public.research_admin_measurement_draft_read(uuid)','EXECUTE') then raise exception 'Anonymous grant';end if;
 if (select count(*) from research_measurement_private.submissions)<>2 then raise exception 'Unexpected draft count';end if;
 if exists(select 1 from public.research_observation_records_v2 where slot_id='f1c73000-0000-4000-8000-000000000030' and status<>'draft') or exists(select 1 from public.research_observation_schedule_slots where id='f1c73000-0000-4000-8000-000000000030' and (status='completed' or observation_id is not null)) then raise exception 'Official workflow changed';end if;
 if exists(select 1 from public.research_classroom_observations where case_id='f1c73000-0000-4000-8000-000000000010') then raise exception 'Draft entered official outcome table';end if;
 begin update research_measurement_private.submissions set computed_summary='{}';raise exception 'Mutation succeeded';exception when sqlstate '55000' then null;end;
 raise notice 'PASS no official outcomes, no anonymous grants, immutable independent records';
end $$;
rollback;
