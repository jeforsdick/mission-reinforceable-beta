// One longitudinal checklist per planned dyad or unmatched real record.
 // Display only. Official permission, measure, phase, and observation records remain authoritative.
import {currentByKey} from './operations-model.mjs';
import {WORKING_PROTOCOL as P,PHASE_LABELS,finalizedRows,participantLabel,dyadLabel,validStudyCode} from './research-workspace-model.mjs';
import {validStudyDate,phaseEpisodes,phaseOnDate} from './research-timing.mjs';
const logged=(tasks,key)=>tasks?.find(t=>t.key===key)||null;
const valid=(d,today)=>validStudyDate(d)&&d<=today;
const milestone=(key,label,{done=false,status=null,date=null,task=null,stage=null,tab='operations',page=null,detail='',focus=null,formal=false,children=null}={})=>({key,label,done:!!done,status:status||(done?'Complete':'Not complete'),date,task,stage,tab,page,detail,focus,formal,children});
export function dyadChecklist({prospect=null,record=null,state={},today}){
 const c=record?.c,plan=prospect?.plan,protocol=c?.protocol||{},phase=c?.current_phase||'prebaseline';
 const checklist=currentByKey(c?.checklist||[]),measures=currentByKey(c?.measures||[],'measure_key');
 const position=Number(protocol.stagger_position||plan?.tier)||null;
 const pTasks=prospect?.tasks||[],rTasks=record?.all||[];
 const actual=Boolean(c),inactive=['complete','withdrawn'].includes(phase);
 const canEdit=actual&&!inactive;
 const code=c?.study_id||'';
 const contact=logged(rTasks,'teacher_contact')?.event?logged(rTasks,'teacher_contact'):logged(pTasks,'teacher_contact')||logged(rTasks,'teacher_contact');
 const eligibility=actual?logged(rTasks,'eligibility_review'):logged(pTasks,'eligibility_contact');
 const time=actual?logged(rTasks,'time_confirmation'):logged(pTasks,'routine_followup');
 const logRow=(key,label,task)=>milestone(key,label,{done:!!task?.done,date:task?.done?task.event?.event_date:null,status:task?.closed?'Closed':task?.status==='waiting'?'Waiting':task?.status==='review'?'Review':null,task:canEdit||!actual?task:null,detail:task?.due&&!task.done?'Follow up '+task.due:''});
 const linkedAction=(stage,focus,tab='operations')=>actual?{stage,focus,tab}:{};
 const original=(key,label,{measure=false,stage='setup',focus=null,followup=null}={})=>{
  const row=measure?measures[key]:checklist[key],date=measure?row?.completed_on:row?.status_date;
  const na=key==='student_assent'&&row?.status==='not_applicable';
  const done=(row?.status==='complete'||na)&&valid(date,today);
  const review=(row?.status==='complete'||na)&&!done;
  const task=!actual&&followup?logged(pTasks,followup):null;
  const status=na&&done?'N/A':review?'Review date':done?'Complete':row?.status==='declined'?'Declined':row?.status==='not_applicable'?'N/A recorded':!actual&&task?.done?'Follow-up logged':!actual&&task?.status==='waiting'?'Waiting':'Not recorded';
  return milestone(key,label,{done,date:done?date:null,status,formal:true,task,...linkedAction(stage,focus||key),page:!actual&&!task?'intake-queue-section':null,detail:task?.due&&!done?'Follow up '+task.due:''});
 };
 const derived=(key,label,done,stage='setup',extra={})=>milestone(key,label,{done,...linkedAction(stage,extra.focus||key,extra.tab||'operations'),...extra});
 const ready=key=>logged(rTasks,key)?.done===true;
 const rows=actual?finalizedRows(c).filter(r=>valid(r.observation_date,today)&&phaseOnDate(c,r.observation_date)===r.phase):[];
 const episodes=actual?phaseEpisodes(c,today):[];
 const phaseStart=p=>episodes.filter(x=>x.phase===p).at(-1)?.start||null;
 const baseline=rows.filter(r=>r.phase==='baseline').length,maintenance=rows.filter(r=>r.phase==='maintenance').length;
 const min=Number(protocol.planned_baseline_observations)||P.baselineMinimums[(position||0)-1]||null;
 const game=c?.prepared_content||{},resource=game.resource_map||{};
 const published=game.protected_content?.present===true||game.protected_content_present===true;
 const resourceReady=resource.status==='Ready'||game.resource_map_ready===true;
 const phaseRow=(key,label,p,stage='overview')=>derived(key,label,!!phaseStart(p),stage,{date:phaseStart(p),focus:'operations-phase-decision'});
 const enrollment=[
  logRow('contact','Contact teacher',contact),
  logRow('eligibility',actual?'Eligibility reviewed':'Discuss eligibility',eligibility),
  milestone('study_record','Create coded participant record',{done:actual&&validStudyCode(code),status:actual&&validStudyCode(code)?'Complete':actual?'Review ID':'Not created',detail:code,page:actual?null:'intake-queue-section',stage:actual?'setup':null,task:!actual?logged(pTasks,'enrollment_followup'):null}),
  original('teacher_consent','Teacher consent',{focus:'teacher_consent'}),
  original('parent_permission','Parent/guardian permission',{followup:'family_permission_followup'}),
  original('student_assent','Student assent',{followup:'student_assent_followup'}),
  original('tses_pre','TSES Pre',{measure:true,stage:'measures',followup:'premeasure_followup'})
 ];
 const before=[
  original('bsp_technical_review','BIP/BSP received and reviewed'),
  original('safety_screen','Safety review'),
  original('target_routine_finalized','Observation routine finalized'),
  original('target_behavior_definition','Target behavior definition'),
  original('fidelity_checklist_finalized','Teacher fidelity checklist finalized'),
  original('fidelity_checklist_second_review','Second fidelity checklist review'),
  derived('observation_setup','Observation form configured',ready('observation_setup'),'setup',{focus:'operations-prebaseline'}),
  derived('active_fidelity_targets','Active fidelity targets',ready('active_fidelity_targets'),'setup',{tab:'game-creation'}),
  logRow('observation_time','Classroom observation time',time),
  derived('observer_readiness','Observer cleared for collection',ready('observer_readiness'),'setup',{focus:'operations-prebaseline'}),
  logRow('observer_preparation','Review scoring with observers',logged(rTasks,'case_observer_review')),
  logRow('coaching','Plan coaching-as-usual documentation',logged(rTasks,'coaching_documentation')),
  derived('stagger','Dyad assigned / baseline minimum',ready('stagger_assignment'),'setup',{focus:'protocol-form',detail:min?min+' observations':''}),
  original('baseline_orientation','Baseline orientation',{focus:'baseline_orientation'}),
  logRow('condition','Verify baseline condition (MR off)',logged(rTasks,'condition_check'))
 ];
 const intervention=[
  phaseRow('baseline_start','Begin baseline','baseline'),
  derived('baseline_minimum','Baseline observation minimum',!!min&&baseline>=min,'baseline',{detail:baseline+' / '+(min||'—'),focus:null}),
  derived('game_created','Game created and published',published,'setup',{tab:'game-creation'}),
  derived('resource_map','Resource Map ready',resourceReady,'setup',{tab:'game-creation'}),
  derived('behavior_review','Game behavior review',resource.behavior_reviewed===true,'setup',{focus:'operations-game-ready'}),
  derived('privacy_review','Game privacy review',resource.privacy_reviewed===true,'setup',{focus:'operations-game-ready'}),
  derived('qa_preview','Game tested (QA preview)',resource.qa_previewed===true,'setup',{focus:'operations-game-ready'}),
  derived('teacher_account','Teacher account ready',game.teacher_account_ready===true,'setup',{focus:'participant-setup-details'}),
  original('intervention_orientation','MR intervention orientation',{stage:'overview',focus:'operations-phase-decision'}),
  phaseRow('intervention_start','Review baseline / start intervention','intervention')
 ];
 const post=[
  phaseRow('withdraw_mr','Withdraw MR / begin maintenance','maintenance','overview'),
  original('tses_post','TSES Post',{measure:true,stage:'measures'}),
  original('urp_ir','URP-IR',{measure:true,stage:'measures'}),
  original('teacher_interview','Teacher interview',{measure:true,stage:'measures'}),
  derived('maintenance_probes','Maintenance observations',maintenance>=P.maintenanceWeeks.length,'maintenance',{detail:maintenance+' / '+P.maintenanceWeeks.length,focus:null}),
  phaseRow('closeout','Review and close case','complete','overview')
 ];
 // A prospective follow-up is never proof of consent, assent, or survey completion.
 // Closed/withdrawn cases retain recorded outcomes; no completion inferred from phase alone.
 const pick=(items,keys)=>keys.map(k=>items.find(t=>t.key===k));
 const combine=(key,label,children)=>milestone(key,label,{done:children.every(t=>t.done),status:children.filter(t=>t.done).length+' / '+children.length+' complete',children});
 const groups=[
  {title:'Enrollment',items:enrollment},
  {title:'Before baseline',items:[
   ...pick(before,['bsp_technical_review','safety_screen']),
   combine('measurement_setup','Observation setup',pick(before,['target_routine_finalized','target_behavior_definition','observation_setup','observation_time'])),
   combine('fidelity_ready','Fidelity checklist ready',pick(before,['fidelity_checklist_finalized','fidelity_checklist_second_review','active_fidelity_targets'])),
   combine('observers_ready','Observers ready',pick(before,['observer_readiness','observer_preparation'])),
   combine('baseline_logistics','Baseline logistics',pick(before,['stagger','condition','coaching'])),
   ...pick(before,['baseline_orientation'])
  ]},
  {title:'Baseline & intervention',items:[
   ...pick(intervention,['baseline_start','baseline_minimum','game_created','resource_map']),
   combine('game_review','Game reviewed and tested',pick(intervention,['behavior_review','privacy_review','qa_preview'])),
   ...pick(intervention,['teacher_account','intervention_orientation','intervention_start'])
  ]},
  {title:'Follow-up & closeout',items:post}
 ];
 const items=groups.flatMap(g=>g.items),done=items.filter(t=>t.done).length;
 return {key:plan?.scope_key||c?.id||('unassigned-'+position),position,prospect,record,actual,phase,groups,done,total:items.length,title:prospect?.owner||(c?participantLabel(c,state):'Unassigned dyad'),school:plan?.school||'',status:actual?(PHASE_LABELS[phase]||phase):prospect?.held?'On hold':'Prospective',next:items.find(t=>!t.done&&!['Closed'].includes(t.status))?.label||'Complete'};
}
export function buildDyadChecklists(report,state){
 const used=new Set(),cards=[];
 for(const p of [...report.prospects].sort((a,b)=>Number(a.plan.tier)-Number(b.plan.tier)||a.owner.localeCompare(b.owner))){
  let r=report.reports.find(x=>x.c.id===p.match?.case_id&&!used.has(x.c.id));
  // Match a closed record for display only when identity and position are unique.
  if(!r){
   const matches=report.reports.filter(x=>Number(x.ref.tier)===Number(p.plan.tier)&&x.ref.teacher_initials===p.plan.teacher_initials&&x.ref.teacher_initials&&['complete','withdrawn'].includes(x.phase)&&!used.has(x.c.id));
   if(matches.length===1&&report.prospects.filter(q=>Number(q.plan.tier)===Number(p.plan.tier)).length===1&&!report.reports.some(x=>Number(x.ref.tier)===Number(p.plan.tier)&&!['complete','withdrawn'].includes(x.phase)))r=matches[0];
  }
  if(r)used.add(r.c.id);
  cards.push(dyadChecklist({prospect:p,record:r,state,today:report.today}));
 }
 for(const r of report.reports.filter(x=>!used.has(x.c.id)))cards.push(dyadChecklist({record:r,state,today:report.today}));
 return cards.sort((a,b)=>(a.position||99)-(b.position||99)||a.title.localeCompare(b.title));
}
