-- Disposable local replay only. All people, schools and slots are fictional; roll back.
\set ON_ERROR_STOP on
begin;
do $seed$
declare d date := date_trunc('week', current_date)::date+14;
begin
 if inet_server_addr() is not null or current_database()<>'postgres' or current_user<>'postgres' then raise exception 'Local replay only';end if;
 insert into auth.users(id,aud,role,email,created_at,updated_at)
 select ('f1c72000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'authenticated','authenticated','availability-fixture-'||i||'@example.invalid',now(),now() from generate_series(1,4) i;
 insert into public.profiles(id,display_name,email,role,active) values('f1c72000-0000-4000-8000-000000000001','Fictional admin','availability-fixture-1@example.invalid','research_admin',true) on conflict(id) do update set role='research_admin',active=true;
 insert into public.research_observers(id,observer_code,display_name,observer_type,created_by)
 select ('f1c72000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'AVAIL-TEST-'||i,'Fictional observer '||i,case when i=1 then 'primary_researcher' else 'trained_observer' end,'f1c72000-0000-4000-8000-000000000001'::uuid from generate_series(1,4) i;
 insert into public.research_observer_accounts(observer_id,auth_user_id,active) select id,id,true from public.research_observers where observer_code like 'AVAIL-TEST-%' on conflict(observer_id) do update set auth_user_id=excluded.auth_user_id,active=true;
 insert into public.research_observer_clearance(observer_id,clearance_status) select id,case when observer_code='AVAIL-TEST-4' then 'pending' else 'cleared' end from public.research_observers where observer_code like 'AVAIL-TEST-%' on conflict(observer_id) do update set clearance_status=excluded.clearance_status;
 insert into public.research_spring_planner_members(observer_id,enabled) select id,true from public.research_observers where observer_code like 'AVAIL-TEST-%' on conflict(observer_id) do update set enabled=true;
 insert into public.research_spring_planner_slots(id,tier,observation_date,planned_start,planned_end,school,phase,purpose,ioa_target,status)
 values('f1c72000-0000-4000-8000-000000000010',1,d,'09:00','09:30','Fictional school','baseline','Fictional probe',true,'open'),
 ('f1c72000-0000-4000-8000-000000000011',2,d,'09:00','09:30','Fictional school','baseline','Fictional conflicting probe',false,'open'),
 ('f1c72000-0000-4000-8000-000000000012',3,d,'10:00','10:30','Fictional school','baseline','Fictional held probe',false,'hold');
end $seed$;
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','f1c72000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"f1c72000-0000-4000-8000-000000000002"}',true);
do $first$
declare a uuid:='f1c72000-0000-4000-8000-000000000010';b uuid:='f1c72000-0000-4000-8000-000000000011'; h uuid:='f1c72000-0000-4000-8000-000000000012';result jsonb;
begin
 result:=public.research_spring_signup_change(array[a,b],'request');
 if not exists(select 1 from jsonb_array_elements(result->'slots') x where x->>'id'=a::text and x->>'state'='requested') then raise exception 'First collector availability missing';end if;
 if exists(select 1 from jsonb_array_elements(result->'slots') x where x->>'id'=h::text) then raise exception 'Held slot exposed';end if;
 begin perform public.research_spring_signup_change(array[h],'request');raise exception 'Held signup accepted';exception when sqlstate '55000' then null;end;
 begin perform public.research_admin_spring_availability_review();raise exception 'Collector read private review';exception when insufficient_privilege then null;end;
 begin perform public.research_admin_spring_plan_roles(a,null,null,false);raise exception 'Collector assigned roles';exception when insufficient_privilege then null;end;
end $first$;
select set_config('request.jwt.claim.sub','f1c72000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"f1c72000-0000-4000-8000-000000000003"}',true);
do $second$
declare a uuid:='f1c72000-0000-4000-8000-000000000010';result jsonb;
begin
 result:=public.research_spring_signup_list();
 if not exists(select 1 from jsonb_array_elements(result->'slots') x where x->>'id'=a::text and x->>'state'='available') then raise exception 'Another collector blocked sign-up';end if;
 result:=public.research_spring_signup_change(array[a],'request');
 if not exists(select 1 from jsonb_array_elements(result->'slots') x where x->>'id'=a::text and x->>'state'='requested' and x->>'planned_role' is null) then raise exception 'Availability was treated as assignment';end if;
 if position('f1c72000-0000-4000-8000-000000000002' in result::text)>0 then raise exception 'Other collector identity exposed';end if;
end $second$;
select set_config('request.jwt.claim.sub','f1c72000-0000-4000-8000-000000000004',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"f1c72000-0000-4000-8000-000000000004"}',true);
select public.research_spring_signup_change(array['f1c72000-0000-4000-8000-000000000010'::uuid],'request');
select set_config('request.jwt.claim.sub','f1c72000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"f1c72000-0000-4000-8000-000000000001"}',true);
do $admin$
declare a uuid:='f1c72000-0000-4000-8000-000000000010'; b uuid:='f1c72000-0000-4000-8000-000000000011'; p uuid:='f1c72000-0000-4000-8000-000000000002'; q uuid:='f1c72000-0000-4000-8000-000000000003'; trainee uuid:='f1c72000-0000-4000-8000-000000000004';result jsonb;
begin
 result:=public.research_admin_spring_availability_review();
 if (select count(*) from jsonb_array_elements(result->'availability') x where x->>'slot_id'=a::text)<>3 or jsonb_array_length(result->'plans')<>0 then raise exception 'Multiple availability requests or no-auto-assignment failed';end if;
 begin perform public.research_admin_spring_plan_roles(a,p,trainee,false);raise exception 'Unqualified IOA accepted';exception when sqlstate '55000' then null;end;
 begin perform public.research_admin_spring_plan_roles(a,p,p,false);raise exception 'Duplicate roles accepted';exception when invalid_parameter_value then null;end;
 begin perform public.research_admin_spring_plan_roles(a,p,null,false);raise exception 'Priority solo not reviewed';exception when sqlstate '55000' then null;end;
 perform public.research_admin_spring_plan_roles(a,p,q,false);
 result:=public.research_admin_spring_availability_review();
 if not exists(select 1 from jsonb_array_elements(result->'plans') x where x->>'slot_id'=a::text and x->>'primary_id'=p::text and x->>'secondary_id'=q::text) then raise exception 'Independent roles not saved';end if;
 begin perform public.research_admin_spring_plan_roles(b,p,null,false);raise exception 'Assignment conflict accepted';exception when sqlstate '55000' then null;end;
 begin perform public.research_admin_link_spring_slot(a,'00000000-0000-0000-0000-000000000000',false);raise exception 'Official assignment bypassed readiness';exception when sqlstate '55000' then null;end;
end $admin$;
select set_config('request.jwt.claim.sub','f1c72000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"f1c72000-0000-4000-8000-000000000002"}',true);
do $chosen$
declare result jsonb;
begin
 result:=public.research_spring_signup_list();
 if not exists(select 1 from jsonb_array_elements(result->'slots') x where x->>'id'='f1c72000-0000-4000-8000-000000000010' and x->>'planned_role'='primary') then raise exception 'Planned primary not visible';end if;
 if has_schema_privilege('authenticated','research_spring_private','USAGE') then raise exception 'Private schema exposed';end if;
end $chosen$;
reset role;
do $check$
begin
 if has_function_privilege('anon','public.research_spring_signup_change(uuid[],text)','EXECUTE') or has_function_privilege('anon','public.research_admin_spring_availability_review()','EXECUTE') then raise exception 'Anonymous grants';end if;
 if exists(select 1 from public.research_spring_planner_slots where id='f1c72000-0000-4000-8000-000000000010' and (claimed_by is not null or live_slot_id is not null)) then raise exception 'Legacy assignment or official data mutated';end if;
 raise notice 'Multi-observer availability, qualification, privacy, explicit roles, conflicts and readiness gates passed.';
end $check$;
rollback;
