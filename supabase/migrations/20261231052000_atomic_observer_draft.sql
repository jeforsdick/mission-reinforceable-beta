CREATE OR REPLACE FUNCTION public.research_observer_rehearsal_packets()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with viewer as (
 select r.id,r.observer_type,(now() at time zone 'America/Denver')::date as today
 from public.research_observer_accounts a join public.research_observers r on r.id=a.observer_id
 where auth.uid() is not null and a.auth_user_id=auth.uid() and a.active and r.active
 and public.research_observer_status(r.id,(now() at time zone 'America/Denver')::date)='qualified'
), permitted as (
 select c.id,c.case_code from public.cases c where c.archived_at is null and exists(
 select 1 from viewer v where
 (v.observer_type='primary_researcher' and public.is_research_admin())
 or (v.observer_type='trained_observer' and
 coalesce((select phase from public.research_case_phase_events e where e.case_id=c.id and e.effective_date<=v.today order by effective_date desc,recorded_at desc,id desc limit 1),'prebaseline') not in ('withdrawn','completed','complete')
 and (
 exists(select 1 from public.research_observation_schedule_slots l
 where l.case_id=c.id and l.observation_date>=v.today and l.status in ('needs_assignment','scheduled','confirmed')
 and l.attendance_status<>'student_absent' and l.observation_id is null
 and v.id in (l.primary_observer_id,l.secondary_observer_id))
 or exists(select 1 from public.research_spring_planner_slots s
 join research_spring_private.role_plans rp on rp.slot_id=s.id
 join public.research_case_protocol cp on cp.stagger_position=s.tier and cp.case_id=c.id
 join public.case_intake i on i.case_id=c.id
 where s.observation_date>=v.today and s.superseded_at is null and s.status in ('draft','open')
 and s.live_slot_id is null and v.id in (rp.primary_id,rp.secondary_id)
 and s.teacher_initials=upper(left(trim(i.teacher_name),1)||left(regexp_replace(trim(i.teacher_name),'^.*[[:space:]]',''),1))
 and research_spring_private.eligible_choice(s.id,v.id))
 )))
)
select coalesce(jsonb_agg(jsonb_build_object(
 'case_code',c.case_code,
 'setup',jsonb_build_object('target_routine',o.target_routine,'target_behavior_definition',o.target_behavior_definition),
 'fidelity_targets',(select jsonb_agg(jsonb_build_object('id',i->'id','domain',i->'domain','target_key',i->'target_key',
 'sort_order',i->'sort_order','description',i->'description','guide',i->'guide','observation_version',i->'observation_version',
 'block_seconds',i->'block_seconds','behavior_label',i->'behavior_label','behavior_examples',i->'behavior_examples') order by pos)
 from jsonb_array_elements(k.items) with ordinality t(i,pos))) order by c.case_code),'[]'::jsonb)
from permitted c join research_spring_private.observer_checklists k on k.case_id=c.id
join public.research_observation_setup o on o.case_id=c.id where jsonb_array_length(k.items)>0
$function$
;
create function public.research_observer_save_complete_draft(
target_slot_id uuid,target_fidelity_scores jsonb,target_interval_scores jsonb,target_elapsed_seconds integer,
target_fidelity_outcomes jsonb,target_fidelity_opportunities jsonb,target_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved jsonb;
begin
 if auth.uid() is null then raise exception 'Observer sign in required' using errcode='42501'; end if;
 if length(target_note)>1000 then raise exception 'Note too long';end if;
 saved:=public.research_observer_save_observation_draft(target_slot_id,target_fidelity_scores,target_interval_scores,target_elapsed_seconds);
 perform public.research_observer_save_fidelity_outcomes(target_slot_id,target_fidelity_outcomes);
 perform public.research_observer_save_fidelity_opportunities(target_slot_id,target_fidelity_opportunities);
 if target_note is not null then
 update public.research_observation_records_v2 set observation_note=nullif(btrim(target_note),'')
 where id=(saved->>'id')::uuid and slot_id=target_slot_id and status='draft' and auth_user_id=auth.uid();
 if not found then raise exception 'Draft changed. Reopen the assigned session.';end if;
 end if;
 return saved;
end $$;
revoke all on function public.research_observer_save_complete_draft(uuid,jsonb,jsonb,integer,jsonb,jsonb,text) from public,anon;
grant execute on function public.research_observer_save_complete_draft(uuid,jsonb,jsonb,integer,jsonb,jsonb,text) to authenticated;