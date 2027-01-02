alter table public.research_classroom_observation_summary_revisions
 alter column teacher_fidelity_percent drop not null,
 add column no_scoreable_opportunities boolean not null default false,
 add constraint mr_missing_teacher check(no_scoreable_opportunities=(teacher_fidelity_percent is null));
alter table public.research_observation_comparisons_v2
 alter column teacher_fidelity_ioa_percent drop not null,
 add constraint mr_empty_teacher_pair check(teacher_fidelity_ioa_percent is not null or
 (teacher_agreements+teacher_disagreements=0 and not counts_toward_ioa));

-- Order-preserving pairing. Maximize matches then minimize total timing error.
-- Backtracking reads ratings only AFTER the matches have been selected.
create function research_spring_private.opportunity_pair_v1(targets jsonb, aa jsonb, bb jsonb, notes text, shift_ms bigint)
returns table(agree integer,disagree integer)
language plpgsql immutable set search_path='' as $$
declare t jsonb; a jsonb[]; b jsonb[]; x bigint[]; y bigint[];
 n int;m int;i int;j int;k int;w int;cost bigint[];step int[];gap bigint;candidate bigint;unit bigint;
begin
 agree:=0;disagree:=0;
 for t in select value from jsonb_array_elements(targets) loop
  if ('[Unable to observe '||(t->>'target_key')||']')=any(string_to_array(notes,E'\n'))
   or ('[Session '||(t->>'target_key')||'] Unable to observe')=any(string_to_array(notes,E'\n')) then continue;end if;
  select array_agg(v order by (v->>'elapsed_seconds')::int,ord) into a from jsonb_array_elements(aa) with ordinality e(v,ord) where v->>'target_id'=t->>'id';
  select array_agg(v order by (v->>'elapsed_seconds')::int,ord) into b from jsonb_array_elements(bb) with ordinality e(v,ord) where v->>'target_id'=t->>'id';
  n:=coalesce(cardinality(a),0);m:=coalesce(cardinality(b),0);
  if n*m=0 then disagree:=disagree+n+m;continue;end if;
  if t->>'session_once'='true' or t->>'domain' ilike 'Start Given%' then
   x:=array[0];y:=array[0];
  elsif t->>'block_seconds'='600' then
   x:=array(select least(2,(v->>'elapsed_seconds')::int/600)*10000 from unnest(a)v);
   y:=array(select least(2,(v->>'elapsed_seconds')::int/600)*10000 from unnest(b)v);
  else
   x:=array(select (v->>'elapsed_seconds')::bigint*1000 from unnest(a)v);
   y:=array(select (v->>'elapsed_seconds')::bigint*1000+shift_ms from unnest(b)v);
  end if;
  w:=m+1;unit:=5000::bigint*least(n,m)+1;
  cost:=array_fill(0::bigint,array[(n+1)*w]);step:=array_fill(0,array[(n+1)*w]);
  for i in 1..n loop
   for j in 1..m loop
    k:=i*w+j+1;gap:=abs(x[i]-y[j]);
    cost[k]:=cost[k-w];step[k]:=1;
    if cost[k-1]>cost[k] then cost[k]:=cost[k-1];step[k]:=2;end if;
    candidate:=cost[k-w-1]+unit-gap;
    if gap<=5000 and candidate>cost[k] then cost[k]:=candidate;step[k]:=3;end if;
   end loop;
  end loop;
  i:=n;j:=m;
  while i>0 and j>0 loop
   k:=i*w+j+1;
   if step[k]=3 then
    if a[i]->>'implementation'=b[j]->>'implementation' then agree:=agree+1;else disagree:=disagree+1;end if;
    i:=i-1;j:=j-1;
   else
    disagree:=disagree+1;
    if step[k]=1 then i:=i-1;else j:=j-1;end if;
   end if;
  end loop;
  disagree:=disagree+i+j;
 end loop;
 return next;
end $$;
revoke all on function research_spring_private.opportunity_pair_v1(jsonb,jsonb,jsonb,text,bigint) from public,anon,authenticated;

do $$begin if (select md5(pg_get_functiondef(oid)) from pg_proc where proname='research_observer_submit_observation' and pronamespace='public'::regnamespace) is distinct from '5468f700fcd86eee898b193d760cf960' then raise exception 'Review changed research_observer_submit_observation'; end if; end$$;
CREATE OR REPLACE FUNCTION public.research_observer_submit_observation(target_slot_id uuid, target_fidelity_scores jsonb, target_interval_scores jsonb, target_elapsed_seconds integer, target_collection_ended_at timestamp with time zone DEFAULT NULL::timestamp with time zone, target_observation_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_observer_id uuid;
  slot public.research_observation_schedule_slots%rowtype;
  current_record public.research_observation_records_v2%rowtype;
  primary_record public.research_observation_records_v2%rowtype;
  secondary_record public.research_observation_records_v2%rowtype;
  target_item jsonb; target_id text; score_value text; interval_value text;
  implemented_count integer:=0; not_implemented_count integer:=0; scoreable_count integer:=0;
  occurred_count integer:=0; did_not_occur_count integer:=0; observed_interval_count integer:=0;
  fidelity_percent numeric; behavior_percent numeric;
  teacher_agreements integer:=0; teacher_disagreements integer:=0;
  student_agreements integer:=0; student_disagreements integer:=0; excluded_intervals integer:=0;
  teacher_ioa numeric; student_ioa numeric; counts_toward_ioa boolean:=false;
  finalized_observation public.research_classroom_observations%rowtype;
  next_session integer; index_value integer; primary_value text; secondary_value text;
  canonical_secondary uuid; canonical_teacher_ioa numeric; canonical_student_ioa numeric; canonical_ioa_note text;
begin
  select a.observer_id into current_observer_id
  from public.research_observer_accounts a
  where a.auth_user_id=auth.uid() and a.active=true limit 1;
  if current_observer_id is null then raise exception 'active observer account required' using errcode='42501'; end if;

  select * into slot from public.research_observation_schedule_slots where id=target_slot_id for update;
  if slot.id is null then raise exception 'observation session not found' using errcode='P0002'; end if;
  if current_observer_id<>slot.primary_observer_id and current_observer_id is distinct from slot.secondary_observer_id then
    raise exception 'this observation session is not assigned to you' using errcode='42501';
  end if;
  if slot.status in('cancelled','needs_reschedule') then
    raise exception 'this session is no longer active; contact the research administrator' using errcode='55000';
  end if;
  if slot.status='completed' and slot.observation_id is null then
    raise exception 'completed schedule slot is missing its observation link' using errcode='55000';
  end if;
  if slot.secondary_observer_id is not null and slot.secondary_role not in('formal_ioa','supported_calibration','calibration_and_ioa') then
    raise exception 'paired observation role is not configured' using errcode='55000';
  end if;

  select * into current_record
  from public.research_observation_records_v2 r
  where r.slot_id=slot.id and r.observer_id=current_observer_id for update;
  if current_record.id is null then raise exception 'start the observation before submitting' using errcode='55000'; end if;
  if current_record.status='submitted' then
    return jsonb_build_object('record_id',current_record.id,'submitted',true,
      'waiting_for_partner',slot.secondary_observer_id is not null and slot.observation_id is null,
      'completed',slot.observation_id is not null,'observation_id',slot.observation_id);
  end if;

  if target_elapsed_seconds<>1800 then
    raise exception 'complete the full 30-minute observation before submitting' using errcode='55000';
  end if;
  if jsonb_typeof(target_fidelity_scores)<>'object' or jsonb_typeof(target_interval_scores)<>'array' then
    raise exception 'invalid observation payload' using errcode='22023';
  end if;
  if jsonb_array_length(target_interval_scores)<>120 then
    raise exception 'all 120 observation intervals must be resolved before submission' using errcode='22023';
  end if;

  for target_item in select value from jsonb_array_elements(current_record.fidelity_target_snapshot)
  loop
    target_id:=target_item->>'id';
    score_value:=target_fidelity_scores->>target_id;
    if score_value is null or score_value not in('implemented','not_implemented','no_opportunity') then
      raise exception 'every fidelity checklist item must be resolved before submission' using errcode='22023';
    end if;
    if score_value='implemented' then implemented_count:=implemented_count+1; end if;
    if score_value='not_implemented' then not_implemented_count:=not_implemented_count+1; end if;
  end loop;
  if (select count(*) from jsonb_object_keys(target_fidelity_scores))<>jsonb_array_length(current_record.fidelity_target_snapshot) then
    raise exception 'fidelity payload does not match the assigned checklist' using errcode='22023';
  end if;
  scoreable_count:=implemented_count+not_implemented_count;
  if scoreable_count=0 and (current_record.fidelity_target_snapshot->0->>'scoring_revision') is distinct from '2027-01-01' then raise exception 'at least one fidelity item must have an observable opportunity' using errcode='22023'; end if;
  
  if current_record.fidelity_target_snapshot->0->>'scoring_revision'='2027-01-01' then
    if exists(select 1 from jsonb_array_elements(current_record.fidelity_opportunities) v
      where coalesce(v->>'implementation','') not in ('implemented','not_implemented') or nullif(v->>'event_id','') is null or v->>'elapsed_seconds' is null
      or not exists(select 1 from jsonb_array_elements(current_record.fidelity_target_snapshot) t where t->>'id'=v->>'target_id'))
      or exists(select 1 from jsonb_array_elements(current_record.fidelity_opportunities) v group by v->>'event_id' having count(*)>1)
      then raise exception 'Invalid or duplicate opportunity. Review entries before submitting.';end if;
    if exists(select 1 from jsonb_array_elements(current_record.fidelity_target_snapshot) t
        join jsonb_array_elements(current_record.fidelity_opportunities) v on t->>'id'=v->>'target_id'
        where t->>'session_once'='true' or t->>'domain' ilike 'Start Given%' or t->>'block_seconds'='600'
        group by t->>'id',case when t->>'block_seconds'='600' then least(2,(v->>'elapsed_seconds')::int/600) else 0 end having count(*)>1)
      then raise exception 'Review duplicate start, session or timed block scores.';end if;
    select round(100.0*count(*) filter(where v->>'implementation'='implemented')/nullif(count(*),0),2) into fidelity_percent from jsonb_array_elements(current_record.fidelity_opportunities) v;
    if fidelity_percent is null and (scoreable_count<>0 or current_record.fidelity_opportunities is distinct from '[]'::jsonb) then raise exception 'Review saved opportunities.';end if;
  else
    fidelity_percent:=round(100.0*implemented_count/scoreable_count,2);
  end if;


  for interval_value in select value #>> '{}' from jsonb_array_elements(target_interval_scores)
  loop
    if interval_value='occurred' then occurred_count:=occurred_count+1;
    elsif interval_value='did_not_occur' then did_not_occur_count:=did_not_occur_count+1;
    elsif interval_value='not_observed' then null;
    else raise exception 'invalid interval score' using errcode='22023'; end if;
  end loop;
  observed_interval_count:=occurred_count+did_not_occur_count;
  if observed_interval_count=0 then raise exception 'at least one student-behavior interval must be observable' using errcode='22023'; end if;
  behavior_percent:=round(100.0*occurred_count/observed_interval_count,2);

  if length(target_observation_note)>1000 then raise exception 'observation note exceeds 1000 characters' using errcode='22001'; end if;

  update public.research_observation_records_v2
  set fidelity_scores=target_fidelity_scores,interval_scores=target_interval_scores,
      elapsed_seconds=1800,teacher_fidelity_percent=fidelity_percent,
      student_target_behavior_percent=behavior_percent,
      collection_ended_at=coalesce(target_collection_ended_at,now()),
      observation_note=nullif(btrim(target_observation_note),''),
      status='submitted',submitted_at=now(),updated_at=now()
  where id=current_record.id returning * into current_record;

  select * into primary_record from public.research_observation_records_v2 r
  where r.slot_id=slot.id and r.observer_id=slot.primary_observer_id;

  if slot.secondary_observer_id is not null then
    select * into secondary_record from public.research_observation_records_v2 r
    where r.slot_id=slot.id and r.observer_id=slot.secondary_observer_id;
    if primary_record.status is distinct from 'submitted' or secondary_record.status is distinct from 'submitted' then
      return jsonb_build_object('record_id',current_record.id,'submitted',true,'waiting_for_partner',true,'completed',false);
    end if;

    if (primary_record.fidelity_target_snapshot->0->>'scoring_revision') is distinct from (secondary_record.fidelity_target_snapshot->0->>'scoring_revision') then
      raise exception 'Different scoring revisions require review';
    end if;
    if primary_record.fidelity_target_snapshot->0->>'scoring_revision'='2027-01-01' then
      if primary_record.fidelity_target_snapshot<>secondary_record.fidelity_target_snapshot then raise exception 'Different checklists require review';end if;
      select agree, disagree into teacher_agreements,teacher_disagreements
      from research_spring_private.opportunity_pair_v1(primary_record.fidelity_target_snapshot,
        primary_record.fidelity_opportunities,secondary_record.fidelity_opportunities,
        concat_ws(E'\n',primary_record.observation_note,secondary_record.observation_note),
        round(extract(epoch from secondary_record.started_at-primary_record.started_at)*1000)::bigint);
      teacher_ioa:=round(100.0*teacher_agreements/nullif(teacher_agreements+teacher_disagreements,0),2);
    else
    for target_item in select value from jsonb_array_elements(primary_record.fidelity_target_snapshot)
    loop
      target_id:=target_item->>'id';
      primary_value:=primary_record.fidelity_scores->>target_id;
      secondary_value:=secondary_record.fidelity_scores->>target_id;
      if primary_value is null or secondary_value is null then
        raise exception 'paired fidelity records are incomplete' using errcode='55000';
      elsif primary_value=secondary_value then teacher_agreements:=teacher_agreements+1;
      else teacher_disagreements:=teacher_disagreements+1; end if;
    end loop;
    if teacher_agreements+teacher_disagreements=0 then raise exception 'paired fidelity agreement cannot be calculated' using errcode='55000'; end if;
    teacher_ioa:=round(100.0*teacher_agreements/(teacher_agreements+teacher_disagreements),2);

    end if;
    for index_value in 0..119 loop
      primary_value:=primary_record.interval_scores->>index_value;
      secondary_value:=secondary_record.interval_scores->>index_value;
      if primary_value is null or secondary_value is null or primary_value='not_observed' or secondary_value='not_observed' then
        excluded_intervals:=excluded_intervals+1;
      elsif primary_value=secondary_value then student_agreements:=student_agreements+1;
      else student_disagreements:=student_disagreements+1; end if;
    end loop;
    if student_agreements+student_disagreements=0 then raise exception 'paired student-behavior agreement cannot be calculated' using errcode='55000'; end if;
    student_ioa:=round(100.0*student_agreements/(student_agreements+student_disagreements),2);

    counts_toward_ioa:=teacher_ioa is not null and primary_record.teacher_fidelity_percent is not null and slot.secondary_role in('formal_ioa','calibration_and_ioa');
    insert into public.research_observation_comparisons_v2(
      slot_id,primary_record_id,secondary_record_id,secondary_role,counts_toward_ioa,
      teacher_fidelity_ioa_percent,student_behavior_ioa_percent,
      teacher_agreements,teacher_disagreements,student_agreements,student_disagreements,excluded_intervals
    ) values(
      slot.id,primary_record.id,secondary_record.id,slot.secondary_role,counts_toward_ioa,
      teacher_ioa,student_ioa,teacher_agreements,teacher_disagreements,
      student_agreements,student_disagreements,excluded_intervals
    ) on conflict(slot_id) do nothing;
  elsif primary_record.status is distinct from 'submitted' then
    return jsonb_build_object('record_id',current_record.id,'submitted',true,'waiting_for_partner',false,'completed',false);
  end if;

  if slot.observation_id is not null then
    return jsonb_build_object('record_id',current_record.id,'submitted',true,'waiting_for_partner',false,'completed',true,'observation_id',slot.observation_id);
  end if;

  perform pg_advisory_xact_lock(hashtext(slot.case_id::text||primary_record.phase));
  select coalesce(max(session_number),0)+1 into next_session
  from public.research_classroom_observations
  where case_id=slot.case_id and phase=primary_record.phase;

  if counts_toward_ioa then
    canonical_secondary:=slot.secondary_observer_id;
    canonical_teacher_ioa:=teacher_ioa;
    canonical_student_ioa:=student_ioa;
    canonical_ioa_note:='Automatically calculated from independent digital observer submissions.';
  else
    canonical_secondary:=null; canonical_teacher_ioa:=null; canonical_student_ioa:=null; canonical_ioa_note:=null;
  end if;

  insert into public.research_classroom_observations(
    case_id,observation_date,phase,session_number,target_routine_snapshot,target_behavior_definition_snapshot,
    primary_observer_id,secondary_observer_id,start_time,end_time,context_note,created_by
  ) values(
    slot.case_id,slot.observation_date,primary_record.phase,next_session,
    primary_record.target_routine_snapshot,primary_record.target_behavior_definition_snapshot,
    slot.primary_observer_id,canonical_secondary,
    (primary_record.started_at at time zone 'America/Denver')::time,
    (coalesce(primary_record.collection_ended_at,primary_record.submitted_at) at time zone 'America/Denver')::time,
    primary_record.observation_note,primary_record.auth_user_id
  ) returning * into finalized_observation;

  insert into public.research_classroom_observation_summary_revisions(
    observation_id,revision_number,no_scoreable_opportunities,teacher_fidelity_percent,student_target_behavior_percent,
    teacher_fidelity_ioa_percent,student_behavior_ioa_percent,observation_note,ioa_note,recorded_by
  ) values(
    finalized_observation.id,1,primary_record.teacher_fidelity_percent is null,primary_record.teacher_fidelity_percent,primary_record.student_target_behavior_percent,
    canonical_teacher_ioa,canonical_student_ioa,primary_record.observation_note,canonical_ioa_note,primary_record.auth_user_id
  );

  update public.research_observation_schedule_slots
  set status='completed',attendance_status='student_present',observation_id=finalized_observation.id,
      updated_at=now(),updated_by=auth.uid()
  where id=slot.id;

  return jsonb_build_object(
    'record_id',current_record.id,'submitted',true,'waiting_for_partner',false,'completed',true,
    'observation_id',finalized_observation.id,
    'teacher_fidelity_percent',primary_record.teacher_fidelity_percent,
    'student_target_behavior_percent',primary_record.student_target_behavior_percent,
    'teacher_fidelity_ioa_percent',canonical_teacher_ioa,
    'student_behavior_ioa_percent',canonical_student_ioa,'counts_toward_ioa',counts_toward_ioa
  );
end
$function$;

do $$begin if (select md5(pg_get_functiondef(oid)) from pg_proc where proname='research_admin_start_preintervention_probe_series' and pronamespace='public'::regnamespace) is distinct from '490e32b5e3f6c9964517b7d11fa99433' then raise exception 'Review changed research_admin_start_preintervention_probe_series'; end if; end$$;
CREATE OR REPLACE FUNCTION public.research_admin_start_preintervention_probe_series(target_case_id uuid, target_effective_date date, target_brief_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  denver_today date:=(now() at time zone 'America/Denver')::date;
  current_phase text;
  position_number smallint;
  planned_minimum integer;
  baseline_count integer;
  initial_count integer;
  result public.research_baseline_probe_events%rowtype;
begin
  if not public.is_research_admin() then
    raise exception 'research admin required' using errcode='42501';
  end if;

  if target_effective_date is distinct from denver_today then
    raise exception 'the pre-intervention probe series must begin on the actual start date (America/Denver)'
      using errcode='22023';
  end if;

  if length(target_brief_note)>1000 then
    raise exception 'brief note exceeds 1000 characters' using errcode='22001';
  end if;

  perform pg_advisory_xact_lock(hashtext(target_case_id::text));

  select pe.phase into current_phase
  from public.research_case_phase_events pe
  where pe.case_id=target_case_id
  order by pe.effective_date desc,pe.recorded_at desc,pe.id desc
  limit 1;

  if coalesce(current_phase,'prebaseline')<>'baseline' then
    raise exception 'pre-intervention probe series can only begin during Baseline'
      using errcode='55000';
  end if;

  select cp.stagger_position,cp.planned_baseline_observations
  into position_number,planned_minimum
  from public.research_case_protocol cp
  where cp.case_id=target_case_id;

  if position_number is null then
    raise exception 'baseline assignment is required' using errcode='55000';
  end if;
  if position_number=1 then
    raise exception 'Position 1 uses daily baseline and does not use a separate pre-intervention probe series'
      using errcode='55000';
  end if;

  select
    count(*),
    count(*) filter(where o.baseline_measurement_role='initial_series')
  into baseline_count,initial_count
  from public.research_classroom_observations o
  where o.case_id=target_case_id
    and o.phase='baseline'
    and (select sr.teacher_fidelity_percent from public.research_classroom_observation_summary_revisions sr where sr.observation_id=o.id order by sr.revision_number desc limit 1) is not null;

  if initial_count<3 then
    raise exception 'complete the initial 3-session baseline series before intermittent probes'
      using errcode='55000';
  end if;

  if baseline_count<greatest(planned_minimum-3,3) then
    raise exception 'continue intermittent probes before beginning the final 3-session series: % of % pre-series observations complete',
      baseline_count,greatest(planned_minimum-3,3)
      using errcode='55000';
  end if;

  if exists(
    select 1 from public.research_baseline_probe_events e
    where e.case_id=target_case_id and e.event_type='preintervention_series_started'
  ) then
    raise exception 'pre-intervention probe series has already been started for this case'
      using errcode='55000';
  end if;

  insert into public.research_baseline_probe_events(
    case_id,event_type,effective_date,brief_note,recorded_by
  )
  values(
    target_case_id,'preintervention_series_started',target_effective_date,
    nullif(btrim(target_brief_note),''),auth.uid()
  )
  returning * into result;

  return jsonb_build_object(
    'case_id',target_case_id,
    'mode','preintervention_series',
    'effective_date',result.effective_date,
    'baseline_observation_count',baseline_count,
    'planned_baseline_minimum',planned_minimum
  );
end
$function$;

do $$begin if (select md5(pg_get_functiondef(oid)) from pg_proc where proname='research_admin_start_intervention_v2' and pronamespace='public'::regnamespace) is distinct from '6ad9b1e8311ba894d26d64d2b4dca901' then raise exception 'Review changed research_admin_start_intervention_v2'; end if; end$$;
CREATE OR REPLACE FUNCTION public.research_admin_start_intervention_v2(target_case_id uuid, target_effective_date date, target_baseline_pattern_reviewed boolean, target_recent_series_reviewed boolean, target_orientation_completed boolean, target_decision_note text, target_actor_id uuid DEFAULT auth.uid())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  denver_today date := (now() at time zone 'America/Denver')::date;
  current_phase text;
  target_participant_id uuid;
  teacher_id uuid;
  participant_count integer;
  target_stagger_position smallint;
  target_planned_minimum integer;
  baseline_count integer;
  initial_count integer;
  intermittent_count integer;
  preintervention_count integer;
  final_three_count integer;
  lower_real_count integer;
  current_version integer;
  phase_event public.research_case_phase_events%rowtype;
  changed timestamptz := now();
  reminders_were_enabled boolean := false;
  case_was_active boolean := false;
  participant_was_active boolean := false;
begin
  if not exists(
    select 1 from public.profiles pr
    where pr.id=target_actor_id and pr.role='research_admin' and pr.active
  ) then
    raise exception 'research admin required' using errcode='42501';
  end if;

  if target_effective_date is distinct from denver_today then
    raise exception 'Intervention must be started on the actual launch date (America/Denver).'
      using errcode='22023';
  end if;

  if coalesce(target_baseline_pattern_reviewed,false) is not true then
    raise exception 'baseline visual review confirmation is required'
      using errcode='55000';
  end if;

  if coalesce(target_orientation_completed,false) is not true then
    raise exception 'Mission: Reinforceable orientation must be completed as part of intervention launch'
      using errcode='55000';
  end if;

  if nullif(btrim(target_decision_note),'') is null then
    raise exception 'baseline visual-analysis decision note is required' using errcode='22023';
  end if;

  if char_length(target_decision_note)>1000 then
    raise exception 'phase decision note exceeds 1000 characters' using errcode='22001';
  end if;

  perform pg_advisory_xact_lock(hashtext(target_case_id::text));

  select pe.phase into current_phase
  from public.research_case_phase_events pe
  where pe.case_id=target_case_id
  order by pe.effective_date desc,pe.recorded_at desc,pe.id desc
  limit 1;

  if coalesce(current_phase,'prebaseline')<>'baseline' then
    raise exception 'Intervention can only start from Baseline; current phase is %',coalesce(current_phase,'prebaseline')
      using errcode='55000';
  end if;

  select cp.stagger_position,cp.planned_baseline_observations
  into target_stagger_position,target_planned_minimum
  from public.research_case_protocol cp
  where cp.case_id=target_case_id;

  if target_stagger_position is null or target_planned_minimum is null then
    raise exception 'baseline assignment is required before intervention' using errcode='55000';
  end if;

  select
    count(*),
    count(*) filter(where o.baseline_measurement_role='initial_series'),
    count(*) filter(where o.baseline_measurement_role='intermittent_probe'),
    count(*) filter(where o.baseline_measurement_role='preintervention_series')
  into baseline_count,initial_count,intermittent_count,preintervention_count
  from public.research_classroom_observations o
  where o.case_id=target_case_id
    and o.phase='baseline'
    and (select sr.teacher_fidelity_percent from public.research_classroom_observation_summary_revisions sr where sr.observation_id=o.id order by sr.revision_number desc limit 1) is not null;

  if baseline_count<target_planned_minimum then
    raise exception 'baseline minimum not met: % finalized of % required',baseline_count,target_planned_minimum
      using errcode='55000';
  end if;

  if target_stagger_position>1 then
    if initial_count<3 then
      raise exception 'multiple-probe baseline requires an initial 3-session series before intermittent probes'
        using errcode='55000';
    end if;

    if preintervention_count<3 then
      raise exception 'multiple-probe baseline requires at least 3 finalized observations in the pre-intervention series'
        using errcode='55000';
    end if;

    select count(*) into final_three_count
    from (
      select o.baseline_measurement_role
      from public.research_classroom_observations o
      where o.case_id=target_case_id
        and o.phase='baseline'
        and (select sr.teacher_fidelity_percent from public.research_classroom_observation_summary_revisions sr where sr.observation_id=o.id order by sr.revision_number desc limit 1) is not null
      order by o.observation_date desc,o.session_number desc,o.id desc
      limit 3
    ) final_rows
    where final_rows.baseline_measurement_role='preintervention_series';

    if final_three_count<>3 then
      raise exception 'the final 3 finalized baseline observations must be part of the pre-intervention probe series'
        using errcode='55000';
    end if;

    if coalesce(target_recent_series_reviewed,false) is not true then
      raise exception 'pre-intervention 3-session series review confirmation is required'
        using errcode='55000';
    end if;
  end if;

  select count(*) into lower_real_count
  from public.research_case_protocol cp
  join public.participants p on p.case_id=cp.case_id
  where p.is_test=false
    and cp.stagger_position<target_stagger_position;

  if lower_real_count<>target_stagger_position-1 then
    raise exception 'earlier real dissertation stagger positions must be assigned before this intervention can start'
      using errcode='55000';
  end if;

  if exists(
    select 1
    from public.research_case_protocol cp
    join public.participants p on p.case_id=cp.case_id and p.is_test=false
    where cp.stagger_position<target_stagger_position
      and coalesce((
        select pe.phase
        from public.research_case_phase_events pe
        where pe.case_id=cp.case_id
        order by pe.effective_date desc,pe.recorded_at desc,pe.id desc
        limit 1
      ),'prebaseline') not in('intervention','maintenance','complete','withdrawn')
  ) then
    raise exception 'planned stagger order requires earlier positions to enter intervention first'
      using errcode='55000';
  end if;

  if exists(
    select 1 from public.research_study_events e
    where e.case_id=target_case_id
      and e.resolved_at is null
      and e.affects_phase_interpretation=true
  ) then
    raise exception 'resolve phase-interpretation study events before starting intervention'
      using errcode='55000';
  end if;

  select count(*),min(p.id),min(p.auth_user_id)
  into participant_count,target_participant_id,teacher_id
  from public.participants p
  where p.case_id=target_case_id;

  if participant_count<>1 then
    raise exception 'Exactly one study participant must be linked to the case.' using errcode='55000';
  end if;

  if teacher_id is null or not exists(
    select 1 from public.profiles pr
    where pr.id=teacher_id and pr.active and pr.role='teacher'
  ) then
    raise exception 'An active teacher account is required.' using errcode='55000';
  end if;

  select c.active,p.active,coalesce(rs.enabled,false)
  into case_was_active,participant_was_active,reminders_were_enabled
  from public.cases c
  join public.participants p on p.case_id=c.id and p.id=target_participant_id
  left join public.teacher_reminder_settings rs on rs.participant_id=p.id
  where c.id=target_case_id
  for update of c,p;

  if case_was_active or participant_was_active or reminders_were_enabled then
    raise exception 'pre-intervention exposure state is not clean'
      using errcode='55000';
  end if;

  select gc.version into current_version
  from public.case_game_content gc
  where gc.case_id=target_case_id;

  if current_version is null then
    raise exception 'Current published game content is required.' using errcode='55000';
  end if;

  if not exists(
    select 1
    from public.case_game_content gc
    where gc.case_id=target_case_id
      and gc.version=current_version
      and coalesce(gc.resources->'schemaVersion'='1'::jsonb,false)
      and coalesce(gc.resources->'sections'?&array[
        'bip','functionForest','prevention','replacement','reinforcement',
        'errorCorrection','library','coaching','fidelity'
      ],false)
  ) then
    raise exception 'Current Resource Map must be complete before intervention.' using errcode='55000';
  end if;

  if not exists(
    select 1 from public.case_protected_content_signoffs s
    where s.case_id=target_case_id and s.protected_content_version=current_version
      and s.review_type='resource_behavior_review'
  ) then
    raise exception 'Current published version requires Behavior Review.' using errcode='55000';
  end if;

  if not exists(
    select 1 from public.case_protected_content_signoffs s
    where s.case_id=target_case_id and s.protected_content_version=current_version
      and s.review_type='resource_privacy_review'
  ) then
    raise exception 'Current published version requires Privacy Review.' using errcode='55000';
  end if;

  if not exists(
    select 1 from public.case_protected_content_signoffs s
    where s.case_id=target_case_id and s.protected_content_version=current_version
      and s.review_type='resource_qa_preview'
  ) then
    raise exception 'Current published version requires QA Preview Review.' using errcode='55000';
  end if;

  insert into public.research_protocol_checklist_events(
    case_id,item_key,status,status_date,brief_note,recorded_by
  )
  values(
    target_case_id,'intervention_orientation','complete',target_effective_date,
    'Completed as part of Mission: Reinforceable intervention launch.',target_actor_id
  );

  insert into public.research_case_phase_events(
    case_id,phase,effective_date,decision_note,recorded_by
  )
  values(
    target_case_id,'intervention',target_effective_date,btrim(target_decision_note),target_actor_id
  )
  returning * into phase_event;

  insert into public.research_intervention_start_reviews(
    case_id,phase_event_id,baseline_observation_count,planned_baseline_minimum,
    stagger_position,baseline_pattern_reviewed,recent_series_reviewed,
    decision_note,recorded_by,initial_series_count,intermittent_probe_count,
    preintervention_series_count,orientation_completed
  )
  values(
    target_case_id,phase_event.id,baseline_count,target_planned_minimum,
    target_stagger_position,true,
    case when target_stagger_position=1 then true else target_recent_series_reviewed end,
    btrim(target_decision_note),target_actor_id,initial_count,intermittent_count,
    preintervention_count,true
  );

  update public.cases set active=true where id=target_case_id;

  if exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='participants' and column_name='updated_at'
  ) then
    execute 'update public.participants set active=true,updated_at=$1 where id=$2'
    using changed,target_participant_id;
  else
    update public.participants set active=true where id=target_participant_id;
  end if;

  insert into public.teacher_reminder_settings(
    participant_id,enabled,activated_at,deactivated_at
  )
  values(target_participant_id,true,changed,null)
  on conflict(participant_id) do update set
    enabled=true,activated_at=changed,deactivated_at=null;

  insert into public.research_intervention_launch_events(
    case_id,participant_id,action,actor,recorded_at,protected_content_version
  )
  values
    (target_case_id,target_participant_id,'game_access_enabled',target_actor_id,changed,current_version),
    (target_case_id,target_participant_id,'reminders_enabled',target_actor_id,changed,current_version);

  return jsonb_build_object(
    'phase','intervention',
    'phase_event_id',phase_event.id,
    'baseline_observation_count',baseline_count,
    'planned_baseline_minimum',target_planned_minimum,
    'stagger_position',target_stagger_position,
    'initial_series_count',initial_count,
    'intermittent_probe_count',intermittent_count,
    'preintervention_series_count',preintervention_count,
    'case_active',true,
    'participant_active',true,
    'reminders_enabled',true,
    'orientation_completed',true,
    'started_at',changed
  );
end
$function$;

do $$begin if (select md5(pg_get_functiondef(oid)) from pg_proc where proname='research_admin_spring_ioa_progress' and pronamespace='public'::regnamespace) is distinct from 'dd7094c74c35596606ae548b01780fc7' then raise exception 'Review changed research_admin_spring_ioa_progress'; end if; end$$;
CREATE OR REPLACE FUNCTION public.research_admin_spring_ioa_progress()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
 if auth.uid() is null or not public.is_research_admin() then raise exception 'Research admin required' using errcode='42501';end if;
 with eligible as (
  select distinct c.id case_id,cp.stagger_position tier from public.cases c
  join public.participants p on p.case_id=c.id and p.is_test is false
  join public.research_case_protocol cp on cp.case_id=c.id
  where c.archived_at is null and c.case_code !~* '^(CASE|MR)[-_]?(DEMO|QA|TEST)([-_]|$)'
  and p.participant_code !~* '^(CASE|MR)[-_]?(DEMO|QA|TEST)([-_]|$)'
  and not exists(select 1 from public.participants pt where pt.case_id=c.id and pt.is_test is distinct from false)
 ), obs as (
  select o.id,o.case_id,o.phase,sr.teacher_fidelity_percent,
   exists(select 1 from public.research_observation_schedule_slots l
    join public.research_observation_comparisons_v2 z on z.slot_id=l.id and z.counts_toward_ioa
    join public.research_observation_records_v2 a on a.id=z.primary_record_id and a.slot_id=l.id and a.status='submitted' and a.observer_role='primary'
    join public.research_observation_records_v2 b on b.id=z.secondary_record_id and b.slot_id=l.id and b.status='submitted' and b.observer_role='secondary'
    where l.observation_id=o.id and l.case_id=o.case_id and l.status='completed' and z.secondary_role in ('formal_ioa','calibration_and_ioa')
    and a.case_id=o.case_id and b.case_id=o.case_id and a.phase=o.phase and b.phase=o.phase and a.observation_date=o.observation_date and b.observation_date=o.observation_date
    and a.observer_id<>b.observer_id and z.teacher_agreements+z.teacher_disagreements>0 and z.student_agreements+z.student_disagreements>0) as formal_pair,
   (sr.teacher_fidelity_ioa_percent is not null and sr.student_behavior_ioa_percent is not null) as summary_pair
   from public.research_classroom_observations o join eligible ec on ec.case_id=o.case_id
   join lateral(select r.teacher_fidelity_percent,r.teacher_fidelity_ioa_percent,r.student_behavior_ioa_percent from public.research_classroom_observation_summary_revisions r where r.observation_id=o.id order by r.revision_number desc,r.recorded_at desc,r.id desc limit 1) sr on true
   where o.phase in ('baseline','intervention','maintenance')
 ), counts as (
  select e.tier,ph.phase,count(o.id) finalized,count(o.teacher_fidelity_percent) scoreable,count(o.id) filter(where o.formal_pair) formal_ioa,count(o.id) filter(where o.summary_pair and not o.formal_pair) summary_only
  from eligible e cross join unnest(array['baseline','intervention','maintenance']) ph(phase)
  left join obs o on o.case_id=e.case_id and o.phase=ph.phase group by e.tier,ph.phase
 )
 select coalesce(jsonb_agg(to_jsonb(counts) order by tier,phase),'[]'::jsonb) into result from counts;
 return result;
end $function$;

