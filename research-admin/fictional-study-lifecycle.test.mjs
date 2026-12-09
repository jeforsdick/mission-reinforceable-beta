// Entirely fictional, deterministic, in-memory study. Never connect to Supabase or send email.
// Uses the actual production model and export modules, not a parallel mock calculator.
// The transport double is read-only and fails on unknown RPCs, tables and writes.
import assert from 'node:assert/strict';
import {baselineReadiness,CHECKLIST} from './operations-model.mjs';
import {buildIntegrity} from './study-integrity-model.mjs';
import {interventionTiming,eligibleStudyDates,phaseOnDate,instructionalReviewDate} from './research-timing.mjs';
import {COMPONENTS,weekStart} from './procedural-fidelity.mjs';
import {TABLES,captureResearchData} from './analysis-export-sources.mjs';
import {DATASETS,buildAnalysisPackage,packageZip} from './analysis-export-model.mjs';
import {coverage,activePlan,replacementCandidates,sameSchoolPair,travelWarnings} from '../shared/spring-planner.mjs';

let assertions=0;
const eq=(a,b,message)=>{assertions++;assert.deepEqual(a,b,message);};
const yes=(a,message)=>{assertions++;assert.ok(a,message);};
let seq=1;
const uid=()=> '5f1c7000-0000-4000-8000-'+String(seq++).padStart(12,'0');
const marker='FICTIONAL-PRIVATE-SOURCE-TEXT-NEVER-EXPORT';
const endOfStudy='2027-05-25';
const at=(d,h='18:00:00')=>d+'T'+h+'Z';
const shift=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const dow=d=>new Date(d+'T12:00:00Z').getUTCDay();
// Fixed independent synthetic calendar oracle, copied from the documented spring calendar.
// Includes all study-day closures relevant to this simulation; not a replacement for confirmed school calendars.
const closed=new Set(['2027-01-18','2027-02-12','2027-02-15','2027-02-16','2027-03-12','2027-03-15','2027-03-29','2027-03-30','2027-03-31','2027-04-01','2027-04-02','2027-04-05']);
const days=(a,b)=>{const r=[];for(let d=a;d<=b;d=shift(d,1))if(dow(d)>0&&dow(d)<6&&!closed.has(d))r.push(d);return r;};
const field=(a,b)=>days(a,b).filter(d=>dow(d)<5&&!['2027-02-11','2027-03-11'].includes(d));
const launches=['2027-01-14','2027-01-25','2027-02-04','2027-02-17','2027-03-18'];
const initial=['2027-01-05','2027-01-06','2027-01-07'];
const minima=[6,8,10,12,14];
const percent=(a,b)=>b?Math.round(10000*a/b)/100:null;
const byPhase=(rows,phase)=>rows.filter(r=>r.phase===phase);
const ok=data=>({ok:true,data});
const data=Object.fromEntries(TABLES.map(s=>[s.key,[]]));
const observers=[uid(),uid(),uid(),uid()];
const qualified=observers.map(id=>({id,active:true,observer_type:'trained_observer',status:'qualified'}));
data.training=observers.map(observer_id=>({id:uid(),observer_id,event_type:'training',event_date:'2027-01-04',teacher_fidelity_agreement:90,student_behavior_agreement:95,recorded_at:at('2027-01-04')}));
data.clearance=observers.map(observer_id=>({observer_id,clearance_status:'cleared',cleared_at:at('2027-01-04'),updated_at:at('2027-01-04')}));
data.delivery={};
data.reliability={reviewers:observers.slice(1).map(observer_id=>({observer_id,authorized:true,account_ready:true,training_date:'2027-01-04'})),assignments:[]};
data.measures={cases:[],responses:[]};
const cases=[],formal=[],planner=[],oracle=new Map();
const event=(phase,d)=>({id:uid(),phase,effective_date:d,recorded_at:at(d)});
const admin=(measure_key,d)=>({id:uid(),measure_key,status:'complete',completed_on:d,recorded_at:at(d),external_reference:marker});
const dateSlots=(tier)=>tier===2?['14:00','14:30']:tier===3?['13:15','13:45']:tier===1?['11:40','12:10']:tier===4?['10:40','11:10']:['09:30','10:00'];
const school=tier=>tier===2||tier===3?'Fictional paired school':'Fictional school '+tier;
// Independent synthetic Denver wall-clock conversion (spring DST begins March 14, 2027).
const utc=(d,t)=>new Date(Date.parse(d+'T'+t+':00Z')+(d<'2027-03-14'?7:6)*3600000).toISOString();
const response=(c,measure,items,d,extra={})=>({id:uid(),case_id:c.id,study_id:c.study_id,measure,items,response_date:d,finished:true,revision_number:1,is_current:true,source_kind:'qualtrics',source_ref:marker,recorded_at:at(d),...extra});

for(let i=0;i<5;i++){
 const tier=i+1,launch=launches[i],case_id=uid(),participant_id=uid();
 const eligible=days(launch,shift(launch,65));
 const nDays=tier===4?23:20; // Explicit documented extension in fictional tier 4.
 const ivDays=eligible.slice(0,nDays),withdraw=shift(ivDays.at(-1),1);
 eq(eligibleStudyDates(launch,shift(withdraw,-1)),ivDays,'calendar matches independent oracle');
 const baselineDays=new Set(initial);
 for(const d of launches.slice(0,i))baselineDays.add(d);
 const allBefore=field(initial[0],shift(launch,-1));
 for(const d of allBefore.slice(-3))baselineDays.add(d);
 const weeks=[...new Set(allBefore.map(weekStart))];
 for(const w of weeks)if(![...baselineDays].some(d=>weekStart(d)===w))baselineDays.add(allBefore.find(d=>weekStart(d)===w));
 for(const d of allBefore)if(baselineDays.size<minima[i])baselineDays.add(d);
 const bl=[...baselineDays].sort();
 yes(bl.length>=minima[i]);yes(initial.every(d=>bl.includes(d)));
 const obsCandidates=field(launch,shift(withdraw,-1));
 const iv=Array.from({length:12},(_,j)=>obsCandidates[Math.round(j*(obsCandidates.length-1)/11)]);
 eq(new Set(iv).size,12);
 // Keep three distinct, roughly weekly probes. A closure can move a probe into the
 // documented fourth/fifth-week backup window, rather than inventing a school day.
 const mt=[];
 for(const n of [7,14,21]){
  const preferred=shift(withdraw,n),afterPrior=mt.length?shift(mt.at(-1),7):preferred;
  const firstDate=preferred>afterPrior?preferred:afterPrior;
  const date=field(firstDate,shift(withdraw,35))[0];
  yes(date,'maintenance backup window exhausted for synthetic tier '+tier);
  mt.push(date);
 }
 const finish=[shift(withdraw,29),shift(mt.at(-1),1)].sort().at(-1);
 yes(mt.every(Boolean),'three maintenance dates');
 yes(finish<=endOfStudy,'closeout before capture');
 const phase_history=[event('baseline',initial[0]),event('intervention',launch),event('maintenance',withdraw),event('complete',finish)];
 const check=CHECKLIST.map(([item_key],j)=>({id:uid(),item_key,status:'complete',status_date:j===10?launch:'2027-01-04',recorded_at:at(j===10?launch:'2027-01-04'),brief_note:marker}));
 const measure=[admin('tses_pre','2027-01-04'),...['tses_post','urp_ir','teacher_interview'].map(k=>admin(k,withdraw))];
 const c={id:case_id,study_id:'MR-SIM-'+String(tier).padStart(3,'0'),case_code:'CASE-SIM-'+tier,is_test:false,current_phase:'complete',case_active:false,participant_active:false,prepared_content:{reminders_enabled:false},protocol:{stagger_position:tier,planned_baseline_observations:minima[i]},phase_history,checklist:check,checklist_history:check,measures:measure,measure_history:measure,active_fidelity_target_count:10,tasks:[],study_events:[],coaching_contacts:[],teacher_name:marker,school:marker,student_alias:marker,observation_data:{observations:[],setups:[{case_id,target_routine:marker,target_behavior_definition:marker}],observers:qualified}};
 cases.push(c);
 const prep={...c,current_phase:'prebaseline',phase_history:[],checklist:check.slice(0,10),measures:measure.slice(0,1)};
 eq(baselineReadiness(prep).ready,true);
 eq(baselineReadiness({...prep,checklist:prep.checklist.filter(x=>x.item_key!=='parent_permission')}).ready,false);
 eq(baselineReadiness({...prep,observation_data:{...prep.observation_data,observers:[]}}).ready,false);
 const targets=Array.from({length:10},(_,j)=>({id:uid(),case_id,domain:'proactive',description:marker,target_key:'synthetic-'+j,sort_order:j+1,active:true}));
 data.targets.push(...targets);data.setup_history.push({id:uid(),case_id,target_routine:marker,target_behavior_definition:marker,recorded_at:at('2027-01-04')});
 data.stagger_history.push({id:uid(),case_id,stagger_position:tier,planned_baseline_observations:minima[i],recorded_at:at('2027-01-04')});
 data.delivery[case_id]={participant_id,history:[]};
 const addContext=(d,type)=>c.study_events.push({id:uid(),event_type:type,event_date:d,affects_observation:type==='student_absence'||type==='observer_issue',affects_mr_exposure:type==='teacher_absence',affects_phase_interpretation:type==='advisor_pi_decision',created_at:at(d),resolved_at:at(d),brief_note:marker,action_taken:marker});
 if(tier===4)addContext(ivDays[19],'advisor_pi_decision');
 for(const [phase,dates] of [['baseline',bl],['intervention',iv],['maintenance',mt]]){
  const paired=Math.ceil(dates.length/2)-(tier===2&&phase==='intervention'?1:0);
  formal.push({tier,phase,finalized:dates.length,formal_ioa:paired,summary_only:0});
  dates.forEach((d,j)=>{
   const [start,end]=dateSlots(tier),obs=uid(),slot=uid(),pair=j<paired,secondary=observers[1+(j+tier)%3];
   const teacher=phase==='baseline'?40+10*(j%3):phase==='maintenance'?90:j<9?70+10*(j%3):100;
   const count=phase==='baseline'?36+j%6:phase==='maintenance'?12:24-j;
   const unobserved=tier===3&&phase==='intervention'&&j===1?1:0;
   // Raw independently scored checklist and partial intervals, with explicit missing intervals.
   const fidelity_scores=Object.fromEntries(targets.map((t,k)=>[t.id,k<teacher/10?'implemented':'not_implemented']));
   const interval_scores=[...Array(count).fill('occurred'),...Array(120-count-unobserved).fill('did_not_occur'),...Array(unobserved).fill('not_observed')];
   const p=percent(count,120-unobserved),primary={id:uid(),case_id,slot_id:slot,observer_id:observers[0],observer_role:'primary',status:'submitted',observation_date:d,phase,target_routine_snapshot:marker,target_behavior_definition_snapshot:marker,fidelity_target_snapshot:targets,fidelity_scores,fidelity_opportunities:[],fidelity_outcomes:{},interval_seconds:15,interval_count:120,interval_scores,elapsed_seconds:1800,teacher_fidelity_percent:teacher,student_target_behavior_percent:p,started_at:utc(d,start),collection_ended_at:utc(d,end),submitted_at:new Date(Date.parse(utc(d,end))+60000).toISOString()};
   const row={id:obs,case_id,observation_date:d,phase,session_number:j+1,baseline_measurement_role:phase==='baseline'?(j<3?'initial_series':j>=dates.length-3?'preintervention_series':'intermittent_probe'):null,primary_observer_id:observers[0],secondary_observer_id:pair?secondary:null,start_time:start+':00',end_time:end+':00',target_routine_snapshot:marker,target_behavior_definition_snapshot:marker};
   const summary={id:uid(),observation_id:obs,revision_number:1,teacher_fidelity_percent:teacher,student_target_behavior_percent:p,teacher_fidelity_ioa_percent:pair?100:null,student_behavior_ioa_percent:pair?100:null,recorded_at:at(d,'19:00:00')};
   data.observations.push(row);data.revisions.push(summary);data.raw.push(primary);
   if(pair){
    const s={...primary,id:uid(),observer_id:secondary,observer_role:'secondary'};data.raw.push(s);
    data.comparisons.push({id:uid(),slot_id:slot,primary_record_id:primary.id,secondary_record_id:s.id,secondary_role:'formal_ioa',counts_toward_ioa:true,teacher_fidelity_ioa_percent:100,student_behavior_ioa_percent:100,teacher_agreements:10,teacher_disagreements:0,student_agreements:120-unobserved,student_disagreements:0,excluded_intervals:unobserved,calculated_at:at(d)});
   }
   // One corrected summary intentionally differs from original raw data: preserve and flag.
   let latest=summary;
   if(tier===1&&phase==='baseline'&&j===0){latest={...summary,id:uid(),revision_number:2,teacher_fidelity_percent:50,recorded_at:at(shift(d,1)),correction_reason:marker};data.revisions.push(latest);}
   c.observation_data.observations.push({...row,...latest,id:obs,summary_revision_id:latest.id,summary_revision_number:latest.revision_number,ioa:{teacher_fidelity_ioa_percent:latest.teacher_fidelity_ioa_percent,student_behavior_ioa_percent:latest.student_behavior_ioa_percent}});
   data.slots.push({id:slot,case_id,observation_id:obs,observation_date:d,status:'completed',attendance_status:'student_present',primary_observer_id:observers[0],secondary_observer_id:pair?secondary:null,secondary_role:pair?'formal_ioa':null,planned_start_time:start+':00',planned_end_time:end+':00'});
   planner.push({id:slot,tier,phase,observation_date:d,planned_start:start,planned_end:end,school:school(tier),status:'open',claim_status:pair?'approved':null,ioa_target:j<Math.ceil(dates.length/2),live:{status:'completed'}});
  });
 }
 // A cancelled visit is an assignment record, not a finalized outcome or zero.
 const absent=ivDays.find(d=>!iv.includes(d));
 yes(absent);
 if(tier===2){addContext(absent,'student_absence');addContext(iv[5],'observer_issue');data.slots.push({id:uid(),case_id,observation_date:absent,status:'cancelled',attendance_status:'student_absent',reschedule_reason:marker,primary_observer_id:observers[0]});}
 const weekly=[...new Set(ivDays.map(weekStart))];
 for(const [j,d] of ivDays.entries()){
  if(j===1)data.availability.push({id:uid(),case_id,participant_id,study_date:d,reason:'teacher_unavailable',source:'daily_email',recorded_at:at(d)});
  if(j===2)data.availability.push({id:uid(),case_id,participant_id,study_date:d,reason:'student_absent',source:'daily_email',recorded_at:at(d)});
  if(j>2){
   const session_id=uid(),mission_id='fixture-'+j;
   data.sessions.push({id:session_id,case_id,participant_id,mode:'daily',mission_id,game_content_version:1,started_at:at(d,'14:00:00'),ended_at:at(d,'14:05:00'),status:'completed',score:40,max_score:50,qa_mode:false});
   for(let k=1;k<=5;k++)data.responses.push({id:uid(),session_id,case_id,participant_id,mission_id,game_content_version:1,step_id:'step-'+k,choice_id:'choice-'+k,step_index:k,selected_score:k===5?0:10,alignment:k===5?'missed':'plan_aligned',fidelity_target_id:targets[k-1].id,fidelity_domain:'proactive',created_at:at(d,'14:03:00'),qa_mode:false});
  }
 }
 // QA telemetry on a real-like synthetic case must not count toward adherence/export.
 data.sessions.push({id:uid(),case_id,participant_id,mode:'daily',mission_id:marker,game_content_version:1,started_at:at(ivDays[0]),ended_at:at(ivDays[0]),status:'completed',qa_mode:true});
 for(const [j,w] of weekly.entries()){
  const complete=!(tier===5&&j===1),d=ivDays.filter(x=>weekStart(x)===w).at(-1);
  const r={id:uid(),case_id,participant_id,week_start:w,week_end:shift(w,4),link_issued_at:at(d),completed_at:complete?at(d):null,qa_mode:false};data.weekly.push(r);
  if(complete&&!(tier===3&&j===0))data.measures.responses.push(response(c,'weekly_teacher_report',[4,5,4,4,5,2,4],d,{week_start:w,week_number:j+1}));
 }
 for(const [scope,dates] of [['daily',ivDays],['weekly',weekly]]){
  dates.forEach((d,j)=>{
   if(tier===5&&scope==='daily'&&j===4)return; // Missing review, not failure.
   const keys=COMPONENTS[scope].map(x=>x[0]),bad=tier===1&&scope==='daily'&&j===5;
   const components=Object.fromEntries(keys.map((k,l)=>[k,{status:bad&&l===0?'no':'yes',notes:marker}]));
   const review={id:uid(),case_id,participant_id,review_scope:scope,study_date:scope==='daily'?d:null,week_start:scope==='weekly'?d:null,reviewed_at:at(d),is_current:true,components,yes_count:keys.length-(bad?1:0),applicable_count:keys.length,fidelity_percent:percent(keys.length-(bad?1:0),keys.length)};
   data.delivery[case_id].history.push(review);
   if(j%4===0)data.reliability.assignments.push({id:uid(),case_id,primary_review_id:review.id,observer_id:observers[1],scope,date:d,assigned_at:at(d),submitted_at:at(shift(d,1)),current:true,eligible:true,reviewer_authorized:true,agreements:keys.length,disagreements:0,both_na:0,agreement_percent:100,comparable_agreement_percent:100,primary_components:components,secondary_components:components});
  });
 }
 const pre=response(c,'tses_pre',Array(12).fill(5),'2027-01-04');
 if(tier===1){data.measures.responses.push({...pre,is_current:false},response(c,'tses_pre',Array(12).fill(6),'2027-01-04',{revision_number:2,prior_revision_id:pre.id}));}else data.measures.responses.push(pre);
 data.measures.responses.push(response(c,'tses_post',tier===3?[null,...Array(11).fill(8)]:Array(12).fill(8),withdraw));
 data.measures.responses.push(response(c,'urp_ir',Array(29).fill(6),withdraw));
 data.measures.cases.push({case_id,study_id:c.study_id,phase_history,measures:measure,weeks:data.weekly.filter(r=>r.case_id===case_id).map((w,j)=>({...w,week_number:j+1}))});
 for(const d of [bl[0],iv[0],mt[0]])c.coaching_contacts.push({id:uid(),contact_date:d,format:'in_person',provider_role:'bcba',focuses:['consultation'],approximate_duration_minutes:20,recorded_at:at(d),brief_note:marker});
 oracle.set(case_id,{tier,bl,iv,mt,ivDays,withdraw,expected:nDays-1,completed:nDays-3});
 const during={...c,current_phase:'intervention',phase_history:phase_history.slice(0,2),case_active:true,participant_active:true,prepared_content:{reminders_enabled:true}};
 const reviewDay=instructionalReviewDate(iv[0]);
 const t=interventionTiming(during,c.observation_data.observations,reviewDay);
 eq(t.instructionalWeeks,4);eq(t.days,eligibleStudyDates(iv[0],shift(reviewDay,-1)).length);eq(t.reviewDue,true);
 eq(interventionTiming(during,c.observation_data.observations,shift(reviewDay,-1)).reviewDue,false);
 eq(c.phase_history.length,4,'advisory check must not mutate phase history');
}
const qa={...cases[0],id:uid(),study_id:'MR-DEMO-SIM',case_code:'CASE-DEMO-SIM',is_test:true};
data.operations={cases:[...cases,qa],study_wide_tasks:[]};
data.sessions.push({id:uid(),case_id:qa.id,participant_id:uid(),qa_mode:false,status:'completed'});
const state={operations:data.operations,intakes:[],observationData:{observers:qualified}};
const evidence={formal:ok(formal),raw:ok(data.raw),slots:ok(data.slots),comparisons:ok(data.comparisons),delivery:ok(data.delivery),weekly:ok(Object.fromEntries(cases.map(c=>[c.id,data.weekly.filter(r=>r.case_id===c.id)]))),sessions:ok(data.sessions),availability:ok(data.availability),reliability:ok(data.reliability),teacherResponses:ok(data.measures)};
const before=JSON.stringify(data);
const report=buildIntegrity(state,evidence,endOfStudy);
eq(report.cases,5);yes(report.study[0].value>=3);
yes(!report.items.some(x=>x.key==='study:stagger-order'||x.key==='study:initial-overlap'));
for(const r of report.caseReports){
 const e=oracle.get(r.c.id);
 eq(r.phase,'complete');eq(r.observations,e.bl.length+e.iv.length+e.mt.length);
 eq(r.delivery.days,e.ivDays.length);eq(r.delivery.adherence.expectedMissionDays,e.expected);eq(r.delivery.adherence.completedExpectedMissionDays,e.completed);
 eq(r.coverage.map(x=>x.n),[e.bl.length,12,3]);
 eq(r.coverage.map(x=>x.gap),[0,e.tier===2?1:0,0]);
 yes(r.measurementAudit.formalRecomputed>0);
}
const issue=(tier,suffix)=>report.items.some(x=>x.key===cases[tier-1].id+':'+suffix);
yes(issue(1,'raw-recalculation'));yes(issue(2,'ioa-gap-intervention'));yes(issue(3,'unobserved-intervals'));yes(issue(3,'measure-score-gaps'));yes(issue(3,'measure-import'));yes(issue(5,'delivery-missing'));yes(issue(5,'weekly-reports'));
const lost=buildIntegrity(state,{...evidence,raw:{ok:false},formal:{ok:false}},endOfStudy);
yes(lost.items.some(x=>x.key==='study:sources'));eq(lost.caseReports[0].coverage[0].verified,null);
eq(JSON.stringify(data),before,'model must not mutate research evidence');

// Calendar and no-show recovery are planning operations, not measurements.
const first=planner.find(r=>r.tier===2&&r.observation_date===initial[0]),second=planner.find(r=>r.tier===3&&r.observation_date===initial[0]);
yes(sameSchoolPair([first,second],first).some(r=>r.id===second.id));
eq(travelWarnings(planner.filter(r=>r.observation_date===initial[0])).length,0);
yes(coverage(planner).every(t=>t.phases.every(p=>p.planned===p.target)));
const disrupted={...first,status:'cancelled',disruption:{reason:'student_absence',resolution:'pending'},live:{status:'needs_reschedule'}};
eq(activePlan(disrupted),false);
const replacements=replacementCandidates(disrupted,planner.map(r=>r.id===first.id?disrupted:r),initial[0]);
yes(replacements.length>0);yes(replacements.every(r=>r.date>initial[0]));

// Read-only transport stub exercising the actual export capture, including pagination, authorization, roster checks and case binding.
function client({allow=true,failTable=null,wrongBinding=false}={}){
 const reads=[];let pages=0;
 return {reads,get pages(){return pages;},async rpc(name,args){
  if(name==='is_research_admin')return {data:allow};
  if(name==='research_admin_operations_dashboard')return {data:structuredClone(data.operations)};
  if(name==='research_admin_procedural_fidelity_dashboard')return {data:structuredClone(data.delivery[args.target_case_id])};
  if(name==='research_admin_delivery_reliability_dashboard')return {data:structuredClone(data.reliability)};
  if(name==='research_admin_teacher_measures_dashboard')return {data:structuredClone(data.measures)};
  throw Error('Unexpected RPC '+name);
 },from(table){
  const spec=TABLES.find(t=>t.table===table);if(!spec)throw Error('Unexpected table');
  let selected=[],exact=false,group=[],foreign=null,qaFilter=false,order=null;
  return {select(fields,opts){eq(fields,spec.fields);exact=opts.count==='exact';return this;},in(col,ids){foreign=col;group=ids;return this;},eq(col,value){eq([col,value],['qa_mode',false]);qaFilter=true;return this;},order(col){order=col;return this;},async range(a,b){
   pages++;reads.push({table,group:[...group],a,b});yes(exact);eq(foreign,spec.foreign);eq(order,spec.order);
   if(table===failTable)return {error:{message:'synthetic source unavailable'}};
   selected=data[spec.key].filter(r=>group.includes(r[foreign])&&(!qaFilter||r.qa_mode===false)).sort((a,b)=>String(a[order]).localeCompare(String(b[order])));
   selected=structuredClone(selected.slice(a,b+1));
   if(wrongBinding&&spec.key==='sessions'&&selected.length)selected[0].participant_id=qa.id;
   return {data:selected,count:data[spec.key].filter(r=>group.includes(r[foreign])&&(!qaFilter||r.qa_mode===false)).length};
  }};
 }};
}
const transport=client(),capture=await captureResearchData(transport);
eq(capture.ok,true);eq(capture.cases.length,5);yes(transport.reads.every(r=>!r.group.includes(qa.id)));yes(transport.reads.some(r=>r.a===250),'decision-level data must exercise pagination');
eq((await captureResearchData(client({allow:false}))).ok,false);
eq((await captureResearchData(client({failTable:'game_responses'}))).ok,false);
eq((await captureResearchData(client({wrongBinding:true}))).ok,false);
// Capture is performed at execution time; freeze only its as-of timestamp for future fictional study dates.
const pkg=buildAnalysisPackage({...capture,startedAt:at(endOfStudy),capturedAt:at(endOfStudy)});
const table=name=>pkg.tables[name].map(row=>Object.fromEntries(DATASETS.find(x=>x.name===name).columns.map((col,i)=>[col.field,row[i]])));
eq(pkg.caseCount,5);
// Assert the actual export contract, not a stale pre-adherence count. Recruiting contacts must remain outside it.
const expectedDatasets=["participants","phase_history","stagger_history","permission_preparation_history","probe_events","intervention_start_reviews","setup_history","fidelity_targets","observation_outcomes","observation_summary_revisions","official_observation_slots","observer_records","fidelity_item_scores","fidelity_opportunities","recorded_opportunity_summary","recorded_opportunity_strategy_summary","student_intervals","classroom_ioa","classroom_ioa_coverage","observer_training","observer_clearance","study_day_context_history","intervention_access_events","mission_sessions","mission_decisions","resource_usage","intervention_exposure_days","email_delivery_events","weekly_report_admin","expected_weekly_reports","delivery_reviews","delivery_components","delivery_reliability","delivery_reliability_items","delivery_reviewer_status","coaching_contacts","context_events","measure_admin_history","teacher_response_revisions","teacher_measure_items","teacher_measure_factors","tses_change","qualitative_index"];
eq(DATASETS.map(s=>s.name).sort(),[...expectedDatasets].sort());
eq(Object.keys(pkg.tables).sort(),[...expectedDatasets].sort());
eq(pkg.entries.map(e=>e.name).sort(),[...expectedDatasets.map(n=>n+'.csv'),'source_status.csv','quality_flags.csv','data_dictionary.csv','instrument_scoring_key.csv','manifest.json','README.txt'].sort());
const counts=data.observations.length,pairs=data.comparisons.length;
eq(table('observation_outcomes').length,counts);eq(table('observation_summary_revisions').length,counts+1);
eq(table('student_intervals').length,(counts+pairs)*120);
eq(table('classroom_ioa').length,pairs);yes(table('classroom_ioa').every(r=>r.arithmetic_matches&&r.formal_link_verified));
eq(table('intervention_exposure_days').length,103);
eq(table('intervention_exposure_days').filter(r=>r.mission_expected).length,98);
eq(table('intervention_exposure_days').filter(r=>r.expected_mission_completed).length,88);
eq(table('mission_sessions').length,88);
eq(table('mission_decisions').length,440);yes(table('mission_decisions').every(r=>r.session_link_verified));
eq(table('official_observation_slots').filter(r=>r.status==='cancelled').length,1);
eq(table('observation_outcomes').filter(r=>r.raw_summary_match===false).length,1);
eq(table('teacher_measure_factors').find(r=>r.study_id==='MR-SIM-003'&&r.measure==='tses_post'&&r.factor==='management').mean,null);
eq(table('teacher_measure_items').find(r=>r.measure==='urp_ir'&&r.item_number===9).scored_value,1);
eq(table('tses_change').find(r=>r.study_id==='MR-SIM-001'&&r.factor==='engagement').post_minus_pre,2);
for(const code of ['raw_score','partial_interval','missing_delivery','measure_response','qualitative'])yes(pkg.flags.some(f=>f.code===code),code);
yes(pkg.entries.every(e=>!e.content.includes(marker)&&!e.content.includes(qa.id)&&!e.content.includes('MR-DEMO-SIM')),'no private markers or QA identity in archive');
const zip=packageZip(pkg);yes(zip.length>1000);eq(Array.from(zip.slice(0,4)),[80,75,3,4]);
// Archive/withdrawal remains an analysis inclusion decision; it is not erased.
const archived=structuredClone(capture);
const ac=archived.data.operations.cases.find(c=>c.id===cases[4].id);
ac.archived_at=at(endOfStudy);ac.current_phase='withdrawn';ac.phase_history.push(event('withdrawn',endOfStudy));
const finalArchive=buildAnalysisPackage({...archived,startedAt:at(endOfStudy),capturedAt:at(endOfStudy)});
eq(finalArchive.caseCount,5);eq(finalArchive.manifest.archived_count,1);eq(finalArchive.manifest.withdrawn_count,1);
eq(JSON.stringify(data),before,'full fixture must remain unchanged');
console.log('Fictional lifecycle: '+assertions+' assertions; '+counts+' finalized observations; '+pairs+' formal paired comparisons; '+data.raw.length+' raw records; '+(data.raw.length*120)+' intervals; 103 instructional days; 88 completed missions; '+expectedDatasets.length+' datasets.');