-- Run ONLY against the disposable local Supabase replay database.
begin;
do $test$
declare
 c uuid; p uuid; t uuid; fixture_user uuid:=gen_random_uuid(); result jsonb;
begin
 perform set_config('request.jwt.claim.role','service_role',true);
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 insert into public.cases(case_code,student_alias,active) values('CASE-ADHERENCE-LOCAL-FIXTURE','Fictional local test',false) returning id into c;
 insert into auth.users(id,aud,role,email,created_at,updated_at) values(fixture_user,'authenticated','authenticated','fictional-adherence-local@example.invalid',now(),now());
 insert into public.participants(auth_user_id,case_id,participant_code,active,is_test) values(fixture_user,c,'MR-ADHERENCE-LOCAL-FIXTURE',false,false) returning id into p;
 -- Jan 14/15/19/20 are instructional days; weekend and Jan 18 are excluded.
 insert into public.participant_study_day_status_tokens(token_hash,participant_id,case_id,study_date,reason,expires_at)
 values(repeat('a',64),p,c,date '2027-01-15','teacher_unavailable',now()+interval '1 day') returning id into t;
 insert into public.participant_study_day_status_events(participant_id,case_id,study_date,reason,source,token_id,recorded_by_type)
 values(p,c,date '2027-01-15','teacher_unavailable','daily_email',t,'teacher_link');
 insert into public.participant_study_day_status_tokens(token_hash,participant_id,case_id,study_date,reason,expires_at)
 values(repeat('b',64),p,c,date '2027-01-19','student_absent',now()+interval '1 day') returning id into t;
 insert into public.participant_study_day_status_events(participant_id,case_id,study_date,reason,source,token_id,recorded_by_type)
 values(p,c,date '2027-01-19','student_absent','daily_email',t,'teacher_link');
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
 raise notice 'Local mission adherence regression passed (fictional data, rolled back).';
end $test$;
rollback;
