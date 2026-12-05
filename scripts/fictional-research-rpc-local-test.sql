-- Disposable local Supabase replay ONLY. No remote URLs, no production records.
\set ON_ERROR_STOP on
begin;
do $seed$
begin
 if inet_server_addr() is not null or current_database()<>'postgres' or current_user<>'postgres' then
  raise exception 'Fictional research RPC tests require the local replay container Unix socket';
 end if;
 insert into auth.users(id,aud,role,email,created_at,updated_at) values
 ('f1c71000-0000-4000-8000-000000000001','authenticated','authenticated','fictional-admin@example.invalid',now(),now()),
 ('f1c71000-0000-4000-8000-000000000002','authenticated','authenticated','fictional-nonadmin@example.invalid',now(),now()),
 ('f1c71000-0000-4000-8000-000000000003','authenticated','authenticated','fictional-teacher-1@example.invalid',now(),now()),
 ('f1c71000-0000-4000-8000-000000000004','authenticated','authenticated','fictional-teacher-2@example.invalid',now(),now()),
 ('f1c71000-0000-4000-8000-000000000005','authenticated','authenticated','fictional-teacher-qa@example.invalid',now(),now());
 insert into public.profiles(id,display_name,email,role,active) values
 ('f1c71000-0000-4000-8000-000000000001','Fictional administrator','fictional-admin@example.invalid','research_admin',true)
 on conflict(id) do update set role='research_admin',active=true;
 update public.profiles set active=false where id='f1c71000-0000-4000-8000-000000000002';
 insert into public.cases(id,case_code,student_alias,active) values
 ('f1c71000-0000-4000-8000-000000000010','CASE-SIM-DB-001','Fictional complete',false),
 ('f1c71000-0000-4000-8000-000000000011','CASE-SIM-DB-002','Fictional prospect',false),
 ('f1c71000-0000-4000-8000-000000000012','CASE-DEMO-SIM-DB','Fictional QA',false);
 insert into public.participants(auth_user_id,case_id,participant_code,active,is_test) values
 ('f1c71000-0000-4000-8000-000000000003','f1c71000-0000-4000-8000-000000000010','MR-SIM-DB-001',false,false),
 ('f1c71000-0000-4000-8000-000000000004','f1c71000-0000-4000-8000-000000000011','MR-SIM-DB-002',false,false),
 ('f1c71000-0000-4000-8000-000000000005','f1c71000-0000-4000-8000-000000000012','MR-DEMO-SIM-DB',false,true);
 -- Seed a completed historical fictional lifecycle to exercise actual coded reporting-week resolution.
 -- These are fixture phase events, not an attempt to bypass launch prerequisites in an actual study.
 insert into public.research_case_phase_events(case_id,phase,effective_date,recorded_by) values
 ('f1c71000-0000-4000-8000-000000000010','baseline','2026-09-01','f1c71000-0000-4000-8000-000000000001'),
 ('f1c71000-0000-4000-8000-000000000010','intervention','2026-09-14','f1c71000-0000-4000-8000-000000000001'),
 ('f1c71000-0000-4000-8000-000000000010','maintenance','2026-10-13','f1c71000-0000-4000-8000-000000000001'),
 ('f1c71000-0000-4000-8000-000000000010','complete','2026-11-09','f1c71000-0000-4000-8000-000000000001');
end $seed$;

set local role authenticated;
select set_config('request.jwt.claim.sub','f1c71000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"f1c71000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select set_config('request.jwt.claim.role','authenticated',true);
do $denied$
begin
 if public.is_research_admin() then raise exception 'Nonadmin unexpectedly authorized';end if;
 begin perform public.research_admin_teacher_measures_dashboard();raise exception 'Nonadmin read succeeded';
 exception when insufficient_privilege then null;end;
 begin perform public.research_admin_preparation_dashboard();raise exception 'Nonadmin preparation read succeeded';
 exception when insufficient_privilege then null;end;
 begin perform public.research_admin_delivery_reliability_dashboard();raise exception 'Nonadmin reliability read succeeded';
 exception when insufficient_privilege then null;end;
 begin perform public.research_admin_import_teacher_measures('tses_pre','qualtrics','{}','[]','Fictional denied request',true,true,false);raise exception 'Nonadmin import succeeded';
 exception when insufficient_privilege then null;end;
 begin perform public.research_admin_record_preparation_event('study','study','protocol_review','complete',null,'2026-09-01','Fictional denied request',null);raise exception 'Nonadmin task update succeeded';
 exception when insufficient_privilege then null;end;
end $denied$;

select set_config('request.jwt.claim.sub','f1c71000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"f1c71000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $authorized$
declare
 mapping jsonb; week_mapping jsonb; row_data jsonb; week_data jsonb; result jsonb; dashboard jsonb; prior uuid;
 prep_id uuid; prep_key text:='f1c71000-0000-4000-8000-000000000011';
begin
 if not public.is_research_admin() then raise exception 'Fixture admin not authorized';end if;
 dashboard:=public.research_admin_teacher_measures_dashboard();
 if not exists(select 1 from jsonb_array_elements(dashboard->'cases') e where e->>'study_id'='MR-SIM-DB-001')
 or exists(select 1 from jsonb_array_elements(dashboard->'cases') e where e->>'study_id'='MR-DEMO-SIM-DB') then raise exception 'Coded roster isolation failed';end if;
 select jsonb_object_agg(k,n) into mapping from unnest(array['participant_code','source_ref','response_date','finished']||(select array_agg('q'||i order by i) from generate_series(1,12) i)) with ordinality u(k,n);
 select jsonb_object_agg(k,n) into week_mapping from unnest(array['participant_code','source_ref','response_date','finished','week_number']||(select array_agg('q'||i order by i) from generate_series(1,7) i)) with ordinality u(k,n);
 row_data:=jsonb_build_object('participant_code','MR-SIM-DB-001','source_ref','R_fixture_pre','response_date','2026-08-31','finished',true,'items','[null,5,5,5,5,5,5,5,5,5,5,5]'::jsonb);
 result:=public.research_admin_import_teacher_measures('tses_pre','qualtrics',mapping,jsonb_build_array(row_data),'Fictional approved storage and mapping test',true,true,false);
 if result->>'inserted' is distinct from '1' then raise exception 'First import did not insert exactly one';end if;
 result:=public.research_admin_import_teacher_measures('tses_pre','qualtrics',mapping,jsonb_build_array(row_data),'Fictional idempotent retry',true,true,false);
 if result->>'unchanged' is distinct from '1' or result->>'inserted' is distinct from '0' then raise exception 'Duplicate response not idempotent';end if;
 dashboard:=public.research_admin_teacher_measures_dashboard();
 select (e->>'id')::uuid into strict prior from jsonb_array_elements(dashboard->'responses') e where e->>'study_id'='MR-SIM-DB-001' and e->>'measure'='tses_pre' and (e->>'is_current')::boolean;
 row_data:=jsonb_set(row_data,'{items,1}','6'::jsonb);
 begin perform public.research_admin_import_teacher_measures('tses_pre','qualtrics',mapping,jsonb_build_array(row_data),'Fictional unauthorized revision',true,true,false);raise exception 'Revision without permission succeeded';
 exception when object_not_in_prerequisite_state then null;end;
 row_data:=row_data||jsonb_build_object('expected_prior_id',prior);
 result:=public.research_admin_import_teacher_measures('tses_pre','qualtrics',mapping,jsonb_build_array(row_data),'Fictional explicitly reviewed correction',true,true,true);
 if result->>'revised' is distinct from '1' then raise exception 'Authorized revision failed';end if;
 dashboard:=public.research_admin_teacher_measures_dashboard();
 if (select count(*) from jsonb_array_elements(dashboard->'responses') e where e->>'study_id'='MR-SIM-DB-001' and e->>'measure'='tses_pre')<>2
 or not exists(select 1 from jsonb_array_elements(dashboard->'responses') e where e->>'study_id'='MR-SIM-DB-001' and e->>'measure'='tses_pre' and (e->>'is_current')::boolean and e->>'prior_revision_id'=prior::text and e->'items'->0='null'::jsonb and e->'items'->1='6'::jsonb)
 then raise exception 'Response revision or missing value lost';end if;
 begin
  perform public.research_admin_import_teacher_measures('tses_pre','qualtrics',mapping,jsonb_build_array((row_data-'expected_prior_id')||'{"participant_code":"MR-DEMO-SIM-DB","source_ref":"R_fixture_qa"}'::jsonb),'Fictional QA denial',true,true,false);
  raise exception 'QA import succeeded';
 exception when invalid_parameter_value then null;end;
 -- A mixed valid/invalid batch must roll back, rather than silently retain partial rows.
 begin
  perform public.research_admin_import_teacher_measures('tses_post','qualtrics',mapping,jsonb_build_array(
   (row_data-'expected_prior_id')||'{"source_ref":"R_fixture_post","response_date":"2026-10-13"}'::jsonb,
   (row_data-'expected_prior_id')||'{"participant_code":"MR-UNKNOWN-FIXTURE","source_ref":"R_fixture_unknown","response_date":"2026-10-13"}'::jsonb),'Fictional atomic-batch test',true,true,false);
  raise exception 'Mixed invalid batch succeeded';
 exception when invalid_parameter_value then null;end;
 dashboard:=public.research_admin_teacher_measures_dashboard();
 if exists(select 1 from jsonb_array_elements(dashboard->'responses') e where e->>'study_id'='MR-SIM-DB-001' and e->>'measure'='tses_post') then raise exception 'Partial invalid batch was retained';end if;
 week_data:=jsonb_build_object('participant_code','MR-SIM-DB-001','source_ref','R_fixture_week','response_date','2026-09-17','finished',true,'week_number',1,'items','[4,5,4,4,5,2,4]'::jsonb);
 result:=public.research_admin_import_teacher_measures('weekly_teacher_report','qualtrics',week_mapping,jsonb_build_array(week_data),'Fictional coded weekly report',true,true,false);
 if result->>'inserted' is distinct from '1' then raise exception 'Weekly import failed';end if;
 dashboard:=public.research_admin_teacher_measures_dashboard();
 if not exists(select 1 from jsonb_array_elements(dashboard->'responses') e where e->>'study_id'='MR-SIM-DB-001' and e->>'measure'='weekly_teacher_report' and e->>'week_start'='2026-09-14') then raise exception 'Actual phase reporting-week resolution failed';end if;
 begin perform public.research_admin_import_teacher_measures('weekly_teacher_report','qualtrics',week_mapping,jsonb_build_array(week_data||'{"week_number":99,"source_ref":"R_fixture_badweek"}'::jsonb),'Fictional invalid week',true,true,false);raise exception 'Nonexistent intervention week accepted';
 exception when invalid_parameter_value then null;end;

 -- Reminder workflow is not authoritative consent evidence.
 prep_id:=public.research_admin_record_preparation_event('case',prep_key,'teacher_contact','waiting','2026-12-10','2026-09-01','Fictional follow-up',null);
 dashboard:=public.research_admin_preparation_dashboard();
 if not exists(select 1 from jsonb_array_elements(dashboard->'events') e where e->>'id'=prep_id::text and e->>'status'='waiting') then raise exception 'Follow-up not visible on dashboard';end if;
 begin perform public.research_admin_record_preparation_event('case',prep_key,'teacher_contact','complete',null,'2026-09-02','Fictional stale action',null);raise exception 'Stale prep write accepted';
 exception when object_not_in_prerequisite_state then null;end;
 begin perform public.research_admin_record_preparation_event('case',prep_key,'parent_permission','complete',null,'2026-09-02','Fictional false permission',null);raise exception 'Reminder overrode permission evidence';
 exception when invalid_parameter_value then null;end;
 perform public.research_admin_record_preparation_event('case',prep_key,'teacher_contact','complete',null,'2026-09-02','Fictional reviewed follow-up',prep_id);
 -- Even the research-admin browser identity should use guarded RPCs, not raw private tables.
 begin execute 'select count(*) from research_measures_private.responses';raise exception 'Direct private response table accessible';
 exception when insufficient_privilege then null;end;
 raise notice 'Fictional authenticated RPC regression passed: role denial, roster exclusion, idempotency, revision, batch rollback, reporting-week mapping, task concurrency and permission guard.';
end $authorized$;

reset role;
rollback;
