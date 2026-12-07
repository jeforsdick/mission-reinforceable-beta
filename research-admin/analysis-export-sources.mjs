// Read-only, allowlisted capture through the existing Research Admin authorization and RLS.
// Never persist the source payload or send it to another service. No .select('*'), writes, or token tables.
import {isResearchCase,validStudyCode} from './research-workspace-model.mjs';
export const EXPORT_VERSION='mr-coded-analysis-2026-12-07-v3';
export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const S=(key,table,fields,foreign='case_id',order='id',nonQa=false)=>({key,table,fields,foreign,order,nonQa});
export const TABLES=[
 S('observations','research_classroom_observations','id,case_id,observation_date,phase,session_number,baseline_measurement_role,primary_observer_id,secondary_observer_id,start_time,end_time,target_routine_snapshot,target_behavior_definition_snapshot,created_at'),
 S('revisions','research_classroom_observation_summary_revisions','id,observation_id,revision_number,teacher_fidelity_percent,student_target_behavior_percent,teacher_fidelity_ioa_percent,student_behavior_ioa_percent,recorded_at,correction_reason','observation_id'),
 S('slots','research_observation_schedule_slots','id,case_id,observation_date,planned_start_time,planned_end_time,primary_observer_id,secondary_observer_id,secondary_role,status,attendance_status,observation_id,created_at,updated_at,reschedule_reason'),
 S('raw','research_observation_records_v2','id,slot_id,case_id,observer_id,observer_role,status,observation_date,phase,target_routine_snapshot,target_behavior_definition_snapshot,fidelity_target_snapshot,fidelity_scores,fidelity_outcomes,fidelity_opportunities,interval_seconds,interval_count,interval_scores,teacher_fidelity_percent,student_target_behavior_percent,started_at,collection_ended_at,submitted_at,elapsed_seconds,updated_at'),
 S('comparisons','research_observation_comparisons_v2','id,slot_id,primary_record_id,secondary_record_id,secondary_role,counts_toward_ioa,teacher_fidelity_ioa_percent,student_behavior_ioa_percent,teacher_agreements,teacher_disagreements,student_agreements,student_disagreements,excluded_intervals,calculated_at','slot_id'),
 S('targets','fidelity_targets','id,case_id,domain,sort_order,active,created_at,updated_at'),
 S('setup_history','research_observation_setup_events','id,case_id,target_routine,target_behavior_definition,recorded_at'),
 S('stagger_history','research_case_protocol_events','id,case_id,stagger_position,planned_baseline_observations,recorded_at'),
 S('probe_events','research_baseline_probe_events','id,case_id,event_type,effective_date,recorded_at'),
 S('start_reviews','research_intervention_start_reviews','id,case_id,phase_event_id,baseline_observation_count,planned_baseline_minimum,stagger_position,baseline_pattern_reviewed,recent_series_reviewed,initial_series_count,intermittent_probe_count,preintervention_series_count,orientation_completed,recorded_at'),
 S('launch_events','research_intervention_launch_events','id,case_id,participant_id,action,recorded_at,protected_content_version'),
 S('reminder_events','teacher_reminder_events','id,case_id,participant_id,reminder_type,study_date,status,provider_message_id,attempt_count,last_attempt_at,created_at,updated_at'),
 S('availability','participant_study_day_status_events','id,case_id,participant_id,study_date,reason,source,recorded_at,supersedes_event_id'),
 S('sessions','game_sessions','id,case_id,participant_id,mode,mission_id,game_content_version,started_at,ended_at,status,duration_seconds,active_duration_seconds,score,max_score,accuracy,total_questions,plan_aligned_count,refine_count,missed_count,hints_used,total_hints_opened,questions_with_hints,hint_use_rate,created_at,qa_mode','case_id','id',true),
 S('responses','game_responses','id,session_id,case_id,participant_id,fidelity_target_id,fidelity_domain,mission_id,step_id,step_index,choice_id,selected_score,alignment,hint_opened,hint_open_count,time_to_hint_ms,time_hint_to_answer_ms,response_time_ms,game_content_version,created_at,qa_mode','case_id','id',true),
 S('resources','game_resource_events','id,case_id,participant_id,event_name,section_key,game_content_version,occurred_at,qa_mode','case_id','id',true),
 S('weekly','participant_weekly_checkins','id,case_id,participant_id,week_start,week_end,created_at,link_issued_at,completed_at,qa_mode','case_id','id',true),
 S('training','research_observer_training_events','id,observer_id,event_type,event_date,teacher_fidelity_agreement,student_behavior_agreement,recorded_at','observer_id'),
 S('clearance','research_observer_clearance','observer_id,clearance_status,cleared_at,updated_at','observer_id','observer_id')
];
export function selectExportCases(ops){
 if(!ops||!Array.isArray(ops.cases))throw Error('Invalid participant roster');
 const rows=ops.cases.filter(isResearchCase),ids=new Set(),codes=new Set();
 // Explicit non-QA only, including archived and withdrawn; ambiguity blocks rather than silently dropping.
 for(const c of rows){
  const code=String(c.study_id||'').toUpperCase();
  if(!UUID.test(c.id||'')||!validStudyCode(c.study_id)||ids.has(c.id)||codes.has(code))throw Error('Missing, invalid or duplicated coded participant record');
  ids.add(c.id);codes.add(code);
 }
 if(ops.cases.some(c=>c.is_test!==true&&c.is_test!==false))throw Error('Unclassified participant records');
 return rows.slice().sort((a,b)=>String(a.study_id).localeCompare(String(b.study_id)));
}
export async function readAll(client,spec,ids,active=()=>true){
 const all=[],seen=new Set(),unique=[...new Set(ids)].sort();
 for(let i=0;i<unique.length;i+=80){
  const group=unique.slice(i,i+80);let expected=null,read=0;
  for(let offset=0;offset<150000;offset+=250){
   if(!active())throw Error('Capture canceled');
   let query=client.from(spec.table).select(spec.fields,{count:'exact'}).in(spec.foreign,group);
   if(spec.nonQa)query=query.eq('qa_mode',false);
   const r=await query.order(spec.order,{ascending:true}).range(offset,offset+249);
   if(r.error||!Array.isArray(r.data)||!Number.isSafeInteger(r.count)||r.count<0||r.count>150000||expected!==null&&expected!==r.count)throw Error('Source count or read failed');
   expected=r.count;
   for(const row of r.data){
    if(!group.includes(row[spec.foreign])||!UUID.test(row[spec.order]||'')||seen.has(row[spec.order])||spec.nonQa&&row.qa_mode!==false)throw Error('Source key or scope mismatch');
    seen.add(row[spec.order]);all.push(row);read++;
   }
   if(read===expected)break;
   if(read>expected||r.data.length!==250)throw Error('Source truncated or changed');
  }
  if(read!==expected||all.length>150000)throw Error('Source capture incomplete');
 }
 return all;
}
async function rpc(client,name,args={}){
 const r=await client.rpc(name,args);if(r.error||r.data==null)throw Error('Source unavailable');return r.data;
}
const count=(data)=>Array.isArray(data)?data.length:null;
const rosterSignature=ops=>JSON.stringify(selectExportCases(ops).map(c=>[c.id,c.study_id,c.archived_at,c.current_phase,c.protocol,c.phase_history,c.checklist_history,c.measure_history,c.coaching_contacts,c.study_events]));
export async function captureResearchData(client,{active=()=>true,onProgress=()=>{}}={}){
 const sources=[],data={};let cases=[],ops=null,startedAt=new Date().toISOString();
 const report=()=>{if(active())onProgress(sources.slice());};
 async function get(key,source,fn,validate=()=>true,number=count){
  if(!active())throw Error('Capture canceled');
  try{const value=await fn();if(!active()||!validate(value))throw Error('Source validation failed');data[key]=value;sources.push({key,source,status:'loaded',rows:number(value)});report();return value;}
  catch{sources.push({key,source,status:'unavailable',rows:null});report();return null;}
 }
 const auth=await get('authorization','is_research_admin',()=>rpc(client,'is_research_admin'),x=>x===true,()=>null);
 if(auth!==true)return {ok:false,cases:[],sources,data:{},startedAt};
 ops=await get('operations','research_admin_operations_dashboard',()=>rpc(client,'research_admin_operations_dashboard'),v=>{cases=selectExportCases(v);return true;},()=>cases.length);
 if(!ops)return {ok:false,cases:[],sources,data:{},startedAt};
 const ids=cases.map(c=>c.id),caseSet=new Set(ids);
 const scoped=TABLES.filter(t=>t.foreign==='case_id');
 // Every requested table is checked, including an empty real cohort. No QA case IDs are queried.
 for(const spec of scoped)await get(spec.key,spec.table,()=>readAll(client,spec,ids,active));
 for(const [key,depends,foreign] of [['revisions','observations','id'],['comparisons','slots','id']]){
  const spec=TABLES.find(s=>s.key===key);
  await get(key,spec.table,()=>{if(!Array.isArray(data[depends]))throw Error('Parent source unavailable');return readAll(client,spec,data[depends].map(r=>r[foreign]),active);});
 }
 // Participant binding and exact review history are returned by the existing admin-only RPC.
 await get('delivery','research_admin_procedural_fidelity_dashboard (each real case)',async()=>{
  const result={};
  for(const c of cases){
   if(!active())throw Error('Capture canceled');
   const d=await rpc(client,'research_admin_procedural_fidelity_dashboard',{target_case_id:c.id});
   if(!UUID.test(d?.participant_id||'')||!Array.isArray(d.history)||d.history.some(r=>r.case_id!==c.id||r.participant_id!==d.participant_id))throw Error('Invalid case binding');
   result[c.id]=d;
  }
  return result;
 },v=>new Set(Object.values(v).map(d=>d.participant_id)).size===ids.length,v=>Object.values(v).reduce((n,d)=>n+d.history.length,0));
 await get('reliability','research_admin_delivery_reliability_dashboard',()=>rpc(client,'research_admin_delivery_reliability_dashboard'),v=>Array.isArray(v.assignments)&&Array.isArray(v.reviewers),v=>v.assignments.filter(a=>caseSet.has(a.case_id)).length);
 await get('measures','research_admin_teacher_measures_dashboard',()=>rpc(client,'research_admin_teacher_measures_dashboard'),v=>Array.isArray(v.cases)&&Array.isArray(v.responses)&&cases.every(c=>v.cases.filter(x=>x.case_id===c.id&&x.study_id===c.study_id).length===1),v=>v.responses.filter(r=>caseSet.has(r.case_id)).length);
 const obsIds=[...new Set([...(data.observations||[]).flatMap(r=>[r.primary_observer_id,r.secondary_observer_id]),...(data.slots||[]).flatMap(r=>[r.primary_observer_id,r.secondary_observer_id]),...(data.raw||[]).map(r=>r.observer_id),...(data.reliability?.assignments||[]).filter(r=>caseSet.has(r.case_id)).map(r=>r.observer_id)].filter(Boolean))];
 for(const spec of TABLES.filter(t=>t.foreign==='observer_id'))await get(spec.key,spec.table,()=>readAll(client,spec,obsIds,active));
 // Verify participant/case binding on telemetry rather than trusting a free-standing case_id.
 await get('binding_check','case-to-participant and scoped foreign-key validation',async()=>{
  if(!data.delivery||!Array.isArray(data.observations)||!Array.isArray(data.slots))throw Error('Missing required data');
  for(const k of ['availability','sessions','responses','resources','weekly','launch_events','reminder_events']){
   if(!Array.isArray(data[k])||data[k].some(r=>data.delivery[r.case_id]?.participant_id!==r.participant_id))throw Error('Participant binding mismatch');
  }
  return true;
 },v=>v===true,()=>null);
 // The reads are not a database transaction. Check the controlling roster and history again.
 await get('roster_recheck','research_admin_operations_dashboard (end-of-capture check)',async()=>{
  const end=await rpc(client,'research_admin_operations_dashboard');
  if(rosterSignature(ops)!==rosterSignature(end))throw Error('Study records changed during capture');return true;
 },v=>v===true,()=>null);
 await get('authorization_recheck','is_research_admin (end-of-capture check)',()=>rpc(client,'is_research_admin'),v=>v===true,()=>null);
 const ok=active()&&sources.every(x=>x.status==='loaded');
 return {ok,cases,sources,data:ok?data:{},startedAt,capturedAt:new Date().toISOString()};
}
