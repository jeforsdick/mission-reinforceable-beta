\set ON_ERROR_STOP on
begin;
-- Fictional identities only; this script is intended exclusively for isolated local replay.
do $guard$
begin
 if inet_server_addr() is not null or current_database()<>'postgres' or current_user<>'postgres' then raise exception 'Local replay only';end if;
 if (now() at time zone 'America/Denver')::date>date '2027-05-15' then raise exception 'Spring 2027 recruitment test window has passed; retire the calendar before replaying';end if;
 if has_schema_privilege('anon','research_volunteer_private','USAGE') or has_schema_privilege('authenticated','research_volunteer_private','USAGE') or
 has_function_privilege('anon','public.research_admin_volunteer_list()','EXECUTE') or
 has_function_privilege('anon','public.research_admin_volunteer_review(uuid,text,uuid)','EXECUTE') or
 has_function_privilege('anon','public.research_admin_volunteer_set_open(boolean)','EXECUTE') then raise exception 'Recruiting privacy grants failed';end if;
 if public.research_volunteer_calendar()->>'open'<>'false' then raise exception 'Recruitment must default closed';end if;
end $guard$;
do $seed$
declare d date:=greatest(date '2027-01-05',current_date+2);
begin
 insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at)
 select ('b7c72000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'authenticated','authenticated','volunteer-fixture-'||i||'@example.invalid',now(),now(),now() from generate_series(1,3) i;
 insert into public.profiles(id,display_name,email,role,active) values('b7c72000-0000-4000-8000-000000000001','Fictional admin','volunteer-fixture-1@example.invalid','research_admin',true) on conflict(id) do update set role='research_admin',active=true;
 insert into public.research_observers(id,observer_code,display_name,observer_type,created_by,login_email)
 select ('b7c72000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'VOL-TEST-'||i,'Fictional observer '||i,'trained_observer','b7c72000-0000-4000-8000-000000000001'::uuid,'volunteer-fixture-'||i||'@example.invalid' from generate_series(2,3) i;
 insert into public.research_observer_accounts(observer_id,auth_user_id,active) select id,id,true from public.research_observers where observer_code like 'VOL-TEST-%' on conflict(observer_id) do update set auth_user_id=excluded.auth_user_id,active=true;
 insert into public.research_spring_planner_members(observer_id,enabled) select id,observer_code='VOL-TEST-2' from public.research_observers where observer_code like 'VOL-TEST-%' on conflict(observer_id) do update set enabled=excluded.enabled;
 insert into public.research_spring_planner_slots(id,tier,observation_date,planned_start,planned_end,school,teacher_initials,phase,purpose,ioa_target,status) values
 ('b7c72000-0000-4000-8000-000000000010',1,d,'09:07','09:37','Vista Elementary','ZZ','baseline','Fictional probe',true,'open'),
 ('b7c72000-0000-4000-8000-000000000011',2,d,'10:07','10:37','Fictional protected school','YY','baseline','Fictional probe',true,'open'),
 ('b7c72000-0000-4000-8000-000000000012',3,d,'11:07','11:37','Fictional protected school','XX','baseline','Fictional held probe',false,'hold');
 perform set_config('mr.fixture_token1',(select token from research_volunteer_private.available_slots() where slot_id='b7c72000-0000-4000-8000-000000000010'),true);
 perform set_config('mr.fixture_token2',(select token from research_volunteer_private.available_slots() where slot_id='b7c72000-0000-4000-8000-000000000011'),true);
end $seed$;
set local role anon;
do $closed$
begin
 if jsonb_array_length(public.research_volunteer_calendar()->'slots')<>0 then raise exception 'Closed calendar disclosed slots';end if;
 begin perform public.research_volunteer_submit(gen_random_uuid(),'Fake volunteer','volunteer-fixture-2@example.invalid','masters',array[]::text[],true,'');raise exception 'Closed submission accepted';exception when sqlstate '55000' then null;end;
end $closed$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','b7c72000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"b7c72000-0000-4000-8000-000000000001"}',true);
select public.research_admin_volunteer_set_open(true);
reset role;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $public$
declare c jsonb:=public.research_volunteer_calendar();a text:=current_setting('mr.fixture_token1');b text:=current_setting('mr.fixture_token2');k uuid:='b7c72000-0000-4000-8000-000000000020';
begin
 if c->>'open'<>'true' or not exists(select 1 from jsonb_array_elements(c->'slots') s where s->>'token'=a) then raise exception 'Open calendar missing fixture';end if;
 if exists(select 1 from jsonb_array_elements(c->'slots') s where (select count(*) from jsonb_object_keys(s))<>5 or not (s ?& array['token','date','start','end','school'])) then raise exception 'Calendar includes nonpublic fields';end if;
 if not exists(select 1 from jsonb_array_elements(c->'slots') s where s->>'token'=a and s->>'school'='Vista Elementary') or not exists(select 1 from jsonb_array_elements(c->'slots') s where s->>'token'=b and s->>'school'='School to be confirmed') then raise exception 'School location allowlist failed';end if;
 if c::text like '%Fictional protected school%' or c::text like '%b7c72000%' or exists(select 1 from jsonb_array_elements(c->'slots') s where s->>'start'='11:07:00') then raise exception 'Private or held slot exposed';end if;
 begin perform public.research_admin_volunteer_list();raise exception 'Anonymous list access';exception when insufficient_privilege then null;end;
 begin perform public.research_volunteer_submit(gen_random_uuid(),'Fake volunteer','volunteer-fixture-2@example.invalid','masters',array[a],false,'');raise exception 'Missing consent accepted';exception when invalid_parameter_value then null;end;
 begin perform public.research_volunteer_submit(gen_random_uuid(),'Fake volunteer','volunteer-fixture-2@example.invalid','masters',array['00000000000000000000000000000000'],true,'');raise exception 'Forged slot accepted';exception when sqlstate '55000' then null;end;
 if public.research_volunteer_submit(k,'Fake volunteer','VOLUNTEER-FIXTURE-2@example.invalid','masters',array[a,b],true,'')->>'accepted'<>'true' then raise exception 'Submission failed';end if;
 perform public.research_volunteer_submit(k,'Fake volunteer','VOLUNTEER-FIXTURE-2@example.invalid','masters',array[a,b],true,'');
 perform public.research_volunteer_submit(gen_random_uuid(),'Another fake','volunteer-fixture-3@example.invalid','undergraduate',array[a],true,'');
end $public$;
reset role;
do $before$
begin
 if (select count(*) from research_volunteer_private.requests where email like 'volunteer-fixture-%')<>2 then raise exception 'Duplicate retry created new request';end if;
 if exists(select 1 from research_spring_private.availability where observer_id in ('b7c72000-0000-4000-8000-000000000002','b7c72000-0000-4000-8000-000000000003')) then raise exception 'Anonymous submission assigned availability';end if;
 -- Change a selected window: transfer must reject its old revision.
 update public.research_spring_planner_slots set planned_start='10:17',planned_end='10:47' where id='b7c72000-0000-4000-8000-000000000011';
end $before$;
set local role authenticated;
select set_config('request.jwt.claim.sub','b7c72000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"b7c72000-0000-4000-8000-000000000002"}',true);
do $unauthorized$
begin
 begin perform public.research_admin_volunteer_list();raise exception 'Nonadmin contact access';exception when insufficient_privilege then null;end;
 begin perform public.research_admin_volunteer_set_open(false);raise exception 'Nonadmin setting change';exception when insufficient_privilege then null;end;
end $unauthorized$;
select set_config('request.jwt.claim.sub','b7c72000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"b7c72000-0000-4000-8000-000000000001"}',true);
do $admin$
declare q jsonb:=public.research_admin_volunteer_list();r uuid; r2 uuid; result jsonb;
begin
 select (x->>'id')::uuid into r from jsonb_array_elements(q->'requests') x where x->>'email'='volunteer-fixture-2@example.invalid';
 select (x->>'id')::uuid into r2 from jsonb_array_elements(q->'requests') x where x->>'email'='volunteer-fixture-3@example.invalid';
 if r is null or r2 is null then raise exception 'Admin queue missing';end if;
 begin perform public.research_admin_volunteer_review(r,'import','b7c72000-0000-4000-8000-000000000003');raise exception 'Wrong account import accepted';exception when sqlstate '55000' then null;end;
 begin perform public.research_admin_volunteer_review(r2,'import','b7c72000-0000-4000-8000-000000000003');raise exception 'Disabled planner import accepted';exception when sqlstate '55000' then null;end;
 result:=public.research_admin_volunteer_review(r,'import','b7c72000-0000-4000-8000-000000000002');
 if result->>'imported'<>'1' or result->>'skipped'<>'1' then raise exception 'Unexpected import counts: %',result;end if;
 begin perform public.research_admin_volunteer_review(r,'import','b7c72000-0000-4000-8000-000000000002');raise exception 'Repeated import accepted';exception when sqlstate '55000' then null;end;
 perform public.research_admin_volunteer_set_open(false);
end $admin$;
reset role;
do $check$
begin
 if (select count(*) from research_spring_private.availability where observer_id='b7c72000-0000-4000-8000-000000000002' and withdrawn_at is null)<>1 or not exists(select 1 from research_spring_private.availability where observer_id='b7c72000-0000-4000-8000-000000000002' and slot_id='b7c72000-0000-4000-8000-000000000010' and withdrawn_at is null) then raise exception 'Availability transfer failed';end if;
 if exists(select 1 from research_spring_private.role_plans where primary_id='b7c72000-0000-4000-8000-000000000002' or secondary_id='b7c72000-0000-4000-8000-000000000002') or exists(select 1 from public.research_spring_planner_slots where id in ('b7c72000-0000-4000-8000-000000000010','b7c72000-0000-4000-8000-000000000011') and (live_slot_id is not null or claimed_by is not null)) then raise exception 'Assignment bypass';end if;
 if exists(select 1 from public.research_observer_clearance where observer_id='b7c72000-0000-4000-8000-000000000002' and clearance_status='cleared') then raise exception 'Clearance bypass';end if;
 raise notice 'Volunteer privacy, submission, duplicate prevention, role checks, stale-window skip, transfer and clearance isolation passed.';
end $check$;
rollback;