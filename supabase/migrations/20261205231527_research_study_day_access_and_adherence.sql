-- Protect the status reader using the existing table RLS policies.
-- Keep the researcher/service and assigned-coach summary contract.
-- Function/privilege changes only: no participant records are modified.
ALTER FUNCTION public.current_participant_study_day_status(uuid,uuid) SECURITY INVOKER;
REVOKE EXECUTE ON FUNCTION public.current_participant_study_day_status(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_participant_study_day_status(uuid,uuid) TO authenticated, service_role;

-- Restore the expected-day denominator when no status event exists or an admin correction
-- clears the reason. Preserve the existing signature, grants, time zone, phase-period caller
-- responsibility, and case-authorization behavior. No participant data are modified.
CREATE OR REPLACE FUNCTION public.mission_adherence_summary(target_case_id uuid, period_start date, period_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
  if period_start is null or period_end is null or period_end < period_start then
    raise exception 'valid adherence period required' using errcode = '22023';
  end if;
  if not (coalesce(auth.role()='service_role',false) or public.is_research_admin() or public.is_active_case_coach(target_case_id)) then raise exception 'case access required' using errcode='42501'; end if;

  with scheduled as (
    select day::date study_date
    from generate_series(period_start,period_end,interval '1 day') day
    where public.is_mr_dissertation_study_day(day::date)
  ), current_status as (
    select status.study_date,status.reason
    from public.participants p
    cross join lateral public.current_participant_study_day_status(p.id,target_case_id) status
    where p.case_id=target_case_id
  ), days as (
    select s.study_date,coalesce(cs.reason='teacher_unavailable',false) excused,
      exists(select 1 from public.game_sessions gs where gs.case_id=target_case_id
        and gs.status='completed' and not gs.qa_mode
        and (coalesce(gs.ended_at,gs.started_at) at time zone 'America/Denver')::date=s.study_date) completed
    from scheduled s left join current_status cs using(study_date)
  )
  select jsonb_build_object(
    'scheduledStudyDays',count(*),
    'excusedStudyDays',count(*) filter(where excused),
    'expectedMissionDays',count(*) filter(where not excused),
    'completedExpectedMissionDays',count(*) filter(where not excused and completed),
    'periodStart',period_start,'periodEnd',period_end,'authoritativeTimezone','America/Denver'
  ) into result from days;
  return result;
end $function$;


REVOKE EXECUTE ON FUNCTION public.mission_adherence_summary(uuid,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mission_adherence_summary(uuid,date,date) TO authenticated, service_role;
