-- Run ONLY against the disposable local Supabase replay database.
\set ON_ERROR_STOP on
begin;
do $test$
declare
 c uuid; p uuid; t uuid; fixture_user uuid:=gen_random_uuid(); admin_user uuid:=gen_random_uuid(); coach_user uuid:=gen_random_uuid(); result jsonb;
begin
 if inet_server_addr() is not null or current_database()<>'postgres' or current_user<>'postgres' then
  raise exception 'Adherence fixture requires the local replay container Unix socket';
 end if;
 perform set_config('request.jwt.claim.role','service_role',true);
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 insert into public.cases(case_code,student_alias,active) values('CASE-ADHERENCE-LOCAL-FIXTURE','Fictional local test',true) returning id into c;
 insert into auth.users(id,aud,role,email,created_at,updated_at) values(fixture_user,'authenticated','authenticated','fictional-adherence-local@example.invalid',now(),now());
 insert into public.participants(auth_user_id,case_id,participant_code,active,is_test) values(fixture_user,c,'MR-ADHERENCE-LOCAL-FIXTURE',false,false) returning id into p;
 -- Jan 14/15/19/20 are instructional days; weekend and Jan 18 are excluded.
 insert into public.participant_study_day_status_tokens(token_hash,participant_id,case_id,study_date,reason,expires_at)
 values(repeat('a',64),p,c,date '2027-01-15','teacher_unavailable',now()+interval '1 day') returning id into t;
 insert into public.participant_study_day_status_events(participant_id,case_id,study_date,reason,source,token_id,recorded_by_type,recorded_at)
 values(p,c,date '2027-01-15','teacher_unavailable','daily_email',t,'teacher_link',now()-interval '1 minute');
 insert into public.participant_study_day_status_tokens(token_hash,participant_id,case_id,study_date,reason,expires_at)
 values(repeat('b',64),p,c,date '2027-01-19','student_absent',now()+interval '1 day') returning id into t;
 insert into public.participant_study_day_status_events(participant_id,case_id,study_date,reason,source,token_id,recorded_by_type,recorded_at)
 values(p,c,date '2027-01-19','student_absent','daily_email',t,'teacher_link',now()-interval '1 minute');
 insert into public.game_sessions(participant_id,case_id,mode,mission_id,started_at,ended_at,status,qa_mode) values
 (p,c,'daily','fixture-a','2027-01-14 16:00:00+00','2027-01-14 16:05:00+00','completed',false),
 (p,c,'daily','fixture-duplicate','2027-01-14 17:00:00+00','2027-01-14 17:05:00+00','completed',false),
 (p,c,'daily','fixture-qa','2027-01-19 16:00:00+00','2027-01-19 16:05:00+00','completed',true),
 (p,c,'daily','fixture-holiday','2027-01-18 16:00:00+00','2027-01-18 16:05:00+00','completed',false),
 (p,c,'daily','fixture-excused','2027-01-15 16:00:00+00','2027-01-15 16:05:00+00','completed',false),
 (p,c,'daily','fixture-timezone','2027-01-21 04:00:00+00','2027-01-21 04:05:00+00','completed',false);
 result:=public.mission_adherence_summary(c,date '2027-01-14',date '2027-01-20');
 if result->>'scheduledStudyDays' is distinct from '4' or result->>'excusedStudyDays' is distinct from '1'
 or result->>'expectedMissionDays' is distinct from '3' or result->>'completedExpectedMissionDays' is distinct from '2'
 then raise exception 'Mission adherence denominator regression: %',result;end if;
 result:=public.mission_adherence_summary(c,date '2027-03-29',date '2027-04-05');
 if result->>'scheduledStudyDays' is distinct from '0' or result->>'expectedMissionDays' is distinct from '0' then raise exception 'School-break regression: %',result;end if;
 -- Keep all role-switch fixtures transaction-local.
 insert into auth.users(id,aud,role,email,created_at,updated_at) values
 (admin_user,'authenticated','authenticated','fictional-adherence-admin@example.invalid',now(),now()),
 (coach_user,'authenticated','authenticated','fictional-adherence-coach@example.invalid',now(),now());
 insert into public.profiles(id,display_name,email,role,active) values
 (admin_user,'Fictional administrator','fictional-adherence-admin@example.invalid','research_admin',true),
 (coach_user,'Fictional coach','fictional-adherence-coach@example.invalid','coach',true)
 on conflict(id) do update set role=excluded.role,active=true;
 insert into public.case_coaches(case_id,coach_user_id,primary_coach,active) values(c,coach_user,true,true);
 perform set_config('mr.fixture_case',c::text,true);
 perform set_config('mr.fixture_participant',p::text,true);
 perform set_config('mr.fixture_admin',admin_user::text,true);
 perform set_config('mr.fixture_coach',coach_user::text,true);
 perform set_config('mr.fixture_unassigned',fixture_user::text,true);
 raise notice 'Local mission adherence denominator and school-calendar checks passed.';
end $test$;

-- The status reader is researcher-only through RLS; the aggregate summary
-- remains available to the active assigned coach, not to unrelated callers.
do $grants$
begin
 if has_function_privilege('anon','public.current_participant_study_day_status(uuid,uuid)','EXECUTE')
 or has_function_privilege('anon','public.mission_adherence_summary(uuid,date,date)','EXECUTE')
 then raise exception 'Anonymous execution grant regression';end if;
 if (select prosecdef from pg_proc where oid='public.current_participant_study_day_status(uuid,uuid)'::regprocedure)
 then raise exception 'Status reader must be security invoker';end if;
end $grants$;
set local role anon;
do $anonymous$
begin
 begin
  perform 1 from public.current_participant_study_day_status(null,null);
  raise exception 'Anonymous status access unexpectedly succeeded';
 exception when insufficient_privilege then null;end;
 begin
  perform public.mission_adherence_summary(current_setting('mr.fixture_case')::uuid,date '2027-01-14',date '2027-01-20');
  raise exception 'Anonymous summary unexpectedly succeeded';
 exception when insufficient_privilege then null;end;
end $anonymous$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub',current_setting('mr.fixture_unassigned'),true);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('mr.fixture_unassigned'))::text,true);
do $unassigned$
begin
 if exists(select 1 from public.current_participant_study_day_status(null,null))
 then raise exception 'Unassigned account received private status rows';end if;
 begin
  perform public.mission_adherence_summary(current_setting('mr.fixture_case')::uuid,date '2027-01-14',date '2027-01-20');
  raise exception 'Unassigned account received summary';
 exception when insufficient_privilege then null;end;
end $unassigned$;

select set_config('request.jwt.claim.sub',current_setting('mr.fixture_coach'),true);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('mr.fixture_coach'))::text,true);
do $coach$
declare c uuid:=current_setting('mr.fixture_case')::uuid; result jsonb;
begin
 if exists(select 1 from public.current_participant_study_day_status(null,null))
 then raise exception 'Coach should not receive private status-event rows';end if;
 result:=public.mission_adherence_summary(c,date '2027-01-14',date '2027-01-20');
 if result->>'expectedMissionDays' is distinct from '3' or result->>'completedExpectedMissionDays' is distinct from '2'
 then raise exception 'Assigned coach summary incorrect';end if;
 begin
  perform public.mission_adherence_summary('00000000-0000-0000-0000-000000000000'::uuid,date '2027-01-14',date '2027-01-20');
  raise exception 'Coach received unrelated case summary';
 exception when insufficient_privilege then null;end;
end $coach$;

select set_config('request.jwt.claim.sub',current_setting('mr.fixture_admin'),true);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('mr.fixture_admin'))::text,true);
do $admin$
declare c uuid:=current_setting('mr.fixture_case')::uuid; p uuid:=current_setting('mr.fixture_participant')::uuid; e uuid; result jsonb;
begin
 if (select count(*) from public.current_participant_study_day_status(p,c))<>2
 then raise exception 'Research administrator lost status access';end if;
 result:=public.mission_adherence_summary(c,date '2027-01-14',date '2027-01-20');
 if result->>'expectedMissionDays' is distinct from '3' or result->>'completedExpectedMissionDays' is distinct from '2'
 then raise exception 'Administrator summary incorrect';end if;
 select event_id into e from public.current_participant_study_day_status(p,c) where study_date=date '2027-01-15';
 perform public.research_admin_correct_study_day_status(e,null,auth.uid());
 result:=public.mission_adherence_summary(c,date '2027-01-14',date '2027-01-20');
 if result->>'excusedStudyDays' is distinct from '0' or result->>'expectedMissionDays' is distinct from '4' or result->>'completedExpectedMissionDays' is distinct from '3'
 then raise exception 'Cleared status reason must restore expected day';end if;
 raise notice 'Local adherence access and correction regressions passed (fictional data, rolled back).';
end $admin$;
reset role;
rollback;
