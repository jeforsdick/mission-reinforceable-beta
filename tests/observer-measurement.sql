-- Run in a single transaction against a development database after migration.
begin;
do $ioacheck$ declare v record; begin
select * into strict v from research_spring_private.opportunity_pair_v1('[{"id":"1","target_key":"observation_1"}]'::jsonb,'[{"elapsed_seconds":0,"target_id":"1","implementation":"implemented"},{"elapsed_seconds":5,"target_id":"1","implementation":"implemented"}]'::jsonb,'[{"elapsed_seconds":4,"target_id":"1","implementation":"implemented"},{"elapsed_seconds":9,"target_id":"1","implementation":"implemented"}]'::jsonb,'',0);if v.agree<>2 or v.disagree<>0 then raise exception 'bad match %',v;end if;
select * into strict v from research_spring_private.opportunity_pair_v1('[{"id":"1","target_key":"observation_1","session_once":true}]'::jsonb,'[{"elapsed_seconds":5,"target_id":"1","implementation":"implemented"}]'::jsonb,'[{"elapsed_seconds":888,"target_id":"1","implementation":"implemented"}]'::jsonb,'',0);if v.agree<>1 or v.disagree<>0 then raise exception 'bad match %',v;end if;
select * into strict v from research_spring_private.opportunity_pair_v1('[{"id":"1","target_key":"observation_1","domain":"Start Given"}]'::jsonb,'[{"elapsed_seconds":0,"target_id":"1","implementation":"implemented"}]'::jsonb,'[{"elapsed_seconds":17,"target_id":"1","implementation":"implemented"}]'::jsonb,'',0);if v.agree<>1 or v.disagree<>0 then raise exception 'bad match %',v;end if;
select * into strict v from research_spring_private.opportunity_pair_v1('[{"id":"1","target_key":"observation_1","block_seconds":600}]'::jsonb,'[{"elapsed_seconds":599,"target_id":"1","implementation":"implemented"},{"elapsed_seconds":601,"target_id":"1","implementation":"implemented"}]'::jsonb,'[{"elapsed_seconds":600,"target_id":"1","implementation":"implemented"},{"elapsed_seconds":1800,"target_id":"1","implementation":"implemented"}]'::jsonb,'',0);if v.agree<>1 or v.disagree<>2 then raise exception 'bad match %',v;end if;
select * into strict v from research_spring_private.opportunity_pair_v1('[{"id":"1","target_key":"observation_1"}]'::jsonb,'[{"elapsed_seconds":42,"target_id":"1","implementation":"implemented"}]'::jsonb,'[{"elapsed_seconds":40,"target_id":"1","implementation":"implemented"}]'::jsonb,'[Unable to observe observation_1]',0);if v.agree<>0 or v.disagree<>0 then raise exception 'bad match %',v;end if;
select * into strict v from research_spring_private.opportunity_pair_v1('[{"id":"1","target_key":"observation_1"}]'::jsonb,'[{"elapsed_seconds":15,"target_id":"1","implementation":"implemented"}]'::jsonb,'[{"elapsed_seconds":5,"target_id":"1","implementation":"implemented"}]'::jsonb,'',5000);if v.agree<>1 or v.disagree<>0 then raise exception 'bad match %',v;end if;
select * into strict v from research_spring_private.opportunity_pair_v1('[{"id":"1","target_key":"observation_1"}]'::jsonb,'[{"elapsed_seconds":30,"target_id":"1","implementation":"not_implemented"},{"elapsed_seconds":34,"target_id":"1","implementation":"implemented"}]'::jsonb,'[{"elapsed_seconds":33,"target_id":"1","implementation":"implemented"}]'::jsonb,'',0);if v.agree<>1 or v.disagree<>1 then raise exception 'bad match %',v;end if;
end $ioacheck$;
create temp table research_classroom_observation_summary_revisions(like public.research_classroom_observation_summary_revisions including defaults including constraints);
create temp table research_classroom_observations(like public.research_classroom_observations including defaults including constraints);
create temp table research_observation_records_v2(like public.research_observation_records_v2 including defaults including constraints);
create temp table research_observation_schedule_slots(like public.research_observation_schedule_slots including defaults including constraints);
create temp table research_observer_accounts(like public.research_observer_accounts including defaults including constraints);
create temp table research_observation_comparisons_v2(like public.research_observation_comparisons_v2 including defaults including constraints);
create unique index pair_unique on research_observation_comparisons_v2(slot_id);
create trigger test_validation before update on research_observation_records_v2 for each row execute function public.validate_research_observation_outcomes_on_submit();
do $clone$begin execute replace(replace(replace((select pg_get_functiondef(oid) from pg_proc where proname='research_observer_submit_observation' and pronamespace='public'::regnamespace),'public.','pg_temp.'),'SECURITY DEFINER','SECURITY INVOKER'),'auth.uid()','current_setting(''test.actor'')::uuid');end $clone$;
do $test$
declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();c uuid:=gen_random_uuid();s uuid;u uuid; snap jsonb;tid text;ev jsonb;scores jsonb;iv jsonb;res jsonb;z record;v record;
begin
insert into pg_temp.research_observer_accounts(observer_id,auth_user_id,active)values(a,a,true),(b,b,true);
for trial in 1..4 loop
s:=gen_random_uuid();tid:=gen_random_uuid()::text;
snap:=jsonb_build_array(jsonb_build_object('id',tid,'target_key','observation_1','scoring_revision','2027-01-01','observation_version','opportunities_v1'));
insert into pg_temp.research_observation_schedule_slots(id,case_id,observation_date,planned_start_time,planned_end_time,primary_observer_id,secondary_observer_id,secondary_role,status)
values(s,c,current_date,'10:00','10:30',a,case when trial<>3 then b end,case when trial<>3 then 'formal_ioa' end,'confirmed');
foreach u in array array[a,b] loop
if trial=3 and u=b then exit;end if;
perform set_config('test.actor',u::text,true);
select coalesce(jsonb_agg(jsonb_build_object('target_id',tid,'event_id',gen_random_uuid(),'elapsed_seconds',sec,'implementation',case when sec in (30,50) then 'not_implemented' else 'implemented' end,'desired_outcome',null)),'[]') into ev from unnest(case when trial in (2,3) or (trial=4 and u=a) then array[]::int[] when u=a then array[10,30,50] else array[15,34,56] end)sec;
scores:=jsonb_build_object(tid,case when ev='[]' then 'no_opportunity' when u=a then 'not_implemented' else 'implemented' end);
select jsonb_agg(case when i=1 then 'occurred' when i=2 then 'not_observed' else 'did_not_occur' end order by i) into iv from generate_series(1,120)i;
insert into pg_temp.research_observation_records_v2(case_id,slot_id,target_behavior_definition_snapshot,target_routine_snapshot,phase,observation_date,observer_role,observer_id,auth_user_id,fidelity_target_snapshot,fidelity_opportunities,started_at,status)
values(c,s,'sample','sample','baseline',current_date,case when u=a then 'primary' else 'secondary' end,u,u,snap,ev,now()-interval '30 minutes','draft');
res:=pg_temp.research_observer_submit_observation(s,scores,iv,1800);
if u=a and trial<>3 and res->>'waiting_for_partner' is distinct from 'true' then raise exception 'did not wait';end if;
end loop;
select * into strict v from pg_temp.research_classroom_observation_summary_revisions where observation_id=(res->>'observation_id')::uuid;
if v.student_target_behavior_percent is distinct from 0.84 or v.teacher_fidelity_percent is distinct from (case when trial=1 then 33.33 end) then raise exception 'wrong percentages %',res;end if;
if trial<>3 then
select * into strict z from pg_temp.research_observation_comparisons_v2 where slot_id=s;
if z.teacher_fidelity_ioa_percent is distinct from (case trial when 1 then 25 when 4 then 0 end) or z.counts_toward_ioa<>(trial=1) or z.student_agreements<>119 or z.excluded_intervals<>1 then raise exception 'bad pair %',z;end if;
end if;
end loop;
end $test$;
select count(*) as passed from pg_temp.research_classroom_observation_summary_revisions;
rollback;
