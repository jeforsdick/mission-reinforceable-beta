// Research preparation: derived requirements plus append-only logistical follow-up.
import {CHECKLIST,MEASURES,baselineReadiness,gamePreparationReadiness,currentByKey,observerBaselineReady} from './operations-model.mjs';
import {WORKING_PROTOCOL as P,researchCases,validStudyCode,participantLabel,dateKey,interventionEstimate,finalizedRows,pendingTasks} from './research-workspace-model.mjs';
export const STUDY_TASKS=[
 ['protocol_review','Reconcile protocol and committee decisions','Study governance','study-integrity','Document concurrent multiple-probe procedures, instructional-day duration and maintenance plan; verify applicable approved protocol.'],
 ['approved_storage','Verify approved research storage','Study governance','data-exports','Confirm storage, permissions and coded-data procedures before collecting or importing study data.'],
 ['presurvey_setup','Verify coded TSES Pre administration','Before baseline','data-exports','Test participant-code entry and numeric scale mapping with a fictional response.'],
 ['observer_irb_training','Verify observer authorization and training','Before baseline','observer-team','Confirm approved research personnel, human-subjects training and independent collection qualifications.'],
 ['calendar_review','Review spring observation plan','Before baseline','calendar','Confirm actual participants, stagger, overlapping probes and routine times.'],
 ['signup_qa','Verify observer sign-up workflow','Before baseline','calendar','Test sign-up, reservations, attendance and exception handling before publication.'],
 ['baseline_collection_qa','Verify baseline data collection and IOA','Before baseline','research-data','Complete fictional simultaneous 30-minute observation, finalization and paired IOA test.'],
 ['release_review','Review and approve production release','Before baseline','overview','Complete authenticated browser and regression testing; no automatic deployment.']
];
export const PROSPECT_TASKS=[
 ['teacher_contact','Teacher contact and reply','Outreach','Contact/reply only; does not establish consent.'],
 ['eligibility_contact','Review interest and eligibility','Enrollment','Confirm grade, existing individualized function-based BSP, coaching and appropriate safety screening.'],
 ['enrollment_followup','Arrange intake and participant record','Enrollment','Follow up on enrollment and the coded research record; not an enrollment decision.'],
 ['family_permission_followup','Parent permission follow-up','Permissions','Log coordination only; actual permission belongs in the research record.'],
 ['student_assent_followup','Student assent follow-up','Permissions','Log visit/coordination only; actual assent belongs in the research record.'],
 ['premeasure_followup','TSES Pre follow-up','Teacher measures','Send the coded pre-measure after teacher consent; completion must be recorded separately.'],
 ['routine_followup','Confirm classroom routine and time','Fieldwork','Coordinate a suitable observation routine and classroom time.']
];
const CASE_LOGISTICS=[
 ['teacher_contact','Teacher contact and reply','Enrollment','setup','Contact logistics only; teacher consent is separate.'],
 ['eligibility_review','Eligibility reviewed','Enrollment','setup','Document investigator eligibility review, not a replacement for formal screening.'],
 ['time_confirmation','Classroom observation time confirmed','Measurement','setup','Confirm time with teacher and review the planned/live calendar.'],
 ['case_observer_review','Participant-specific observer preparation','Measurement','setup','Review operational definitions and fidelity scoring with observers before independent collection.'],
 ['coaching_documentation','Coaching-as-usual documentation arranged','Measurement','history','Confirm how existing district or school coaching contacts will be documented.'],
 ['condition_check','Verify baseline condition separation','Baseline readiness','setup','Confirm no MR access, prompts or researcher-delivered performance feedback before intervention.']
];
const stageFor=key=>key==='tses_pre'||['tses_post','urp_ir','teacher_interview'].includes(key)?'measures':['stagger_assignment','observation_setup','active_fidelity_targets','observer_readiness','study_code'].includes(key)?'setup':key==='intervention_orientation'||key==='intervention_preparation'||key==='intervention_decision'?'intervention':key==='maintenance_review'?'maintenance':key==='closeout_review'?'closeout':'setup';
const contactLabels={pending:'Needs contact',waiting:'Awaiting reply',complete:'Reply documented',closed:'Outreach closed'};
const logisticsLabels={pending:'Needs action',waiting:'Waiting / follow-up',complete:'Action documented',closed:'Closed / review'};
const dateValid=d=>/^\d{4}-\d{2}-\d{2}$/.test(String(d||''));
const newest=(a,b)=>String(a.recorded_at||'').localeCompare(String(b.recorded_at||''))||String(a.id||'').localeCompare(String(b.id||''));
export function latestEvents(events=[]){
 const map=new Map();
 for(const row of [...events].sort(newest))map.set([row.scope,row.scope_key,row.task_key].join('|'),row);
 return map;
}
function getEvent(map,scope,key,task){return map.get([scope,key,task].join('|'))||null;}
function logistics(map,scope,key,task,label,group,stage,help){
 const event=getEvent(map,scope,key,task),status=event?.status||'pending';
 return {scope,scopeKey:key,key:task,label,group,stage,help,event,kind:'logistics',status,display:(task==='teacher_contact'?contactLabels:logisticsLabels)[status]||'Not recorded',done:status==='complete',closed:status==='closed',due:dateValid(event?.due_date)?event.due_date:null};
}
function evidence(map,key,task,label,group,done,help,{na=false,review=false}={}){
 const event=getEvent(map,'case',key,task);
 return {scope:'case',scopeKey:key,key:task,label,group,stage:stageFor(task),help,event,kind:'evidence',status:done?'recorded':review?'review':'needed',display:done?(na?'Not applicable · recorded':'Recorded complete'):review?'Review needed':'Evidence needed',done:!!done,closed:false,due:!done&&event?.status==='scheduled'&&dateValid(event?.due_date)?event.due_date:null};
}
// A match is an aid to finding a record, not a newly created enrollment or authorization.
export function matchPlan(plan,cases,plans){
 const matches=cases.filter(c=>Number(c.tier)===Number(plan.tier)&&c.teacher_initials&&c.teacher_initials===plan.teacher_initials&&!['withdrawn','complete'].includes(c.current_phase));
 const same=plans.filter(p=>Number(p.tier)===Number(plan.tier));
 return matches.length===1&&same.length===1?matches[0]:null;
}
const actualCase=(state,ref)=>researchCases(state).find(c=>c.id===ref.case_id)||null;
export function casePreparation(c,ref,events,plan=null,today=dateKey()){
 const key=c.id,map=events instanceof Map?events:latestEvents(events),checklist=currentByKey(c.checklist||[]),measures=currentByKey(c.measures||[],'measure_key');
 const phase=ref.current_phase||c.current_phase||'prebaseline';
 const codeOk=validStudyCode(c.study_id)&&c.study_id===ref.study_id;
 const baselineItems=CHECKLIST.slice(0,10).map(([k,label])=>{
  const row=checklist[k],na=k==='student_assent'&&row?.status==='not_applicable',done=(row?.status==='complete'||na)&&dateValid(row?.status_date)&&row.status_date<=today;
  return evidence(map,key,k,label,['teacher_consent','parent_permission','student_assent'].includes(k)?'Permissions':k==='baseline_orientation'?'Baseline readiness':'Measurement',done,'Use the original protocol checklist event, including its recorded date.',{na,review:!!row&&['complete','not_applicable'].includes(row.status)&&!done});
 });
 const measure=(k,label,group='Teacher measures')=>{
  const m=measures[k],done=m?.status==='complete'&&dateValid(m.completed_on)&&m.completed_on<=today;
  return evidence(map,key,k,label,group,done,'Use the original teacher measure administration record. Survey responses/scoring are reconciled separately.',{review:m?.status==='complete'&&!done});
 };
 const tier=Number(c.protocol?.stagger_position),min=Number(c.protocol?.planned_baseline_observations);
 const assignment=tier>=1&&tier<=5&&Number(ref.tier)===tier&&P.baselineMinimums[tier-1]===min;
 const setup=(c.observation_data?.setups||[]).some(s=>s.case_id===key&&String(s.target_routine||'').trim()&&String(s.target_behavior_definition||'').trim());
 const log=CASE_LOGISTICS.map(([k,label,group,stage,help])=>logistics(map,'case',key,k,label,group,stage,help));
 // Do not infer classroom availability from a plan slot or count logistics as consent.
 const time=log.find(x=>x.key==='time_confirmation');
 if(time.done&&!(ref.schedule_active&&ref.schedule_start&&ref.schedule_end)&&!(plan&&Number(plan.confirmed_baseline)>0)){
  time.done=false;time.display='Review calendar evidence';time.status='review';time.help+=' No confirmed baseline time or active routine schedule is loaded.';
 }
 const condition=log.find(x=>x.key==='condition_check');
 if(condition.done&&(c.case_active===true||c.participant_active===true||c.prepared_content?.reminders_enabled===true)&&['prebaseline','baseline'].includes(phase)){
  condition.done=false;condition.status='review';condition.display='Review access settings';condition.help+=' Game or reminder settings may still be active.';
 }
 const all=[
  ...log.filter(x=>['teacher_contact','eligibility_review'].includes(x.key)),
  evidence(map,key,'study_code','Unique coded participant ID','Enrollment',codeOk,'Study ID must be a valid, unique non-QA code.'),
  ...baselineItems.filter(x=>x.group==='Permissions'),
  measure('tses_pre','TSES Pre','Baseline readiness'),
  ...baselineItems.filter(x=>x.group==='Measurement'),
  evidence(map,key,'observation_setup','Observation measurement setup','Measurement',setup,'Verify the actual routine and target-behavior definitions.'),
  evidence(map,key,'active_fidelity_targets','Active individualized fidelity checklist','Measurement',Number(c.active_fidelity_target_count)>0,'Active measurement targets, not game-content readiness.'),
  ...log.filter(x=>['time_confirmation','case_observer_review','coaching_documentation'].includes(x.key)),
  evidence(map,key,'observer_readiness','Qualified observer available','Measurement',observerBaselineReady(c),'Current formal clearance is distinct from training completion.'),
  evidence(map,key,'stagger_assignment','Stagger and minimum baseline assignment','Baseline readiness',assignment,'Verify the recorded stagger and minimum 6/8/10/12/14 observations.'),
  ...baselineItems.filter(x=>x.group==='Baseline readiness'),
  condition
 ];
 const baseline=baselineReadiness(c);
 const formal=all.filter(x=>x.kind==='evidence');
 const manual=all.filter(x=>x.kind==='logistics'&&x.key!=='teacher_contact');
 // Advisory count only; does not change the existing server-side phase gate.
 const prepDone=formal.filter(x=>x.done).length;
 const followup=all.filter(x=>!x.done&&!x.closed);
 const later=[];
 if(phase==='baseline'){
  const game=gamePreparationReadiness(c,c.prepared_content||{});
  later.push(evidence(map,key,'intervention_preparation','Prepare game and resources before intervention','Intervention preparation',game.ready,'Review protected content, resources, QA and account setup separately.'));
  later.push(evidence(map,key,'intervention_decision','Review baseline probes and phase introduction','Intervention preparation',false,'Researcher reviews data, overlapping probes and launch readiness; never an automatic switch.'));
 }else if(phase==='intervention'){
  const iv=interventionEstimate(c,today);
  const orientation=checklist.intervention_orientation;
  later.push(evidence(map,key,'intervention_orientation','Intervention orientation','Intervention',orientation?.status==='complete'&&dateValid(orientation.status_date)&&orientation.status_date<=today,'Use the documented intervention-orientation record.'));
  if(iv?.reviewDue)later.push(evidence(map,key,'intervention_decision','Review intervention duration and fidelity','Intervention',false,'Review 20 eligible instructional days, recent fidelity, visual trend and committee consultation if extension is needed.'));
 }else if(phase==='maintenance'){
  later.push(evidence(map,key,'maintenance_review','Review follow-up observations','Maintenance',finalizedRows(c).filter(r=>r.phase==='maintenance'&&r.observation_date<=today).length>=3,'Three planned weekly probes; confirm withdrawal and exceptions.'));
  later.push(measure('tses_post','TSES Post'),measure('urp_ir','URP-IR'),measure('teacher_interview','Teacher interview'));
  later.push(evidence(map,key,'closeout_review','Review closeout','Closeout',false,'Final closeout is an investigator decision, not a checklist toggle.'));
 }
 const active=!['withdrawn','complete'].includes(phase);
 return {c,ref,plan,phase,active,all,later,followup,formalDone:prepDone,formalTotal:formal.length,manualDone:manual.filter(x=>x.done).length,manualTotal:manual.length,baselineReady:baseline.ready,preparationReview:baseline.ready&&formal.every(x=>x.done)&&manual.every(x=>x.done)};
}
function dueBucket(task,today){
 if(task.done||task.closed)return 'complete';
 if(task.due)return task.due<=today?'due':'upcoming';
 return task.status==='waiting'?'waiting':'next';
}
export function preparationBoard(state,evidence,today=evidence?.today||dateKey()){
 if(!evidence||!Array.isArray(evidence.plan_targets)||!Array.isArray(evidence.real_cases)||!Array.isArray(evidence.events))throw Error('Preparation evidence unavailable');
 const events=latestEvents(evidence.events),plans=evidence.plan_targets,refs=evidence.real_cases;
 const study=STUDY_TASKS.map(([key,label,group,stage,help])=>logistics(events,'study','study',key,label,group,stage,help));
 const prospects=plans.map(plan=>{
  const match=matchPlan(plan,refs,plans),c=match?actualCase(state,match):null;
  const tasks=PROSPECT_TASKS.map(([k,label,group,help])=>logistics(events,'plan',plan.scope_key,k,label,group,'participants',help));
  return {plan,match:c?match:null,tasks,owner:(plan.teacher_initials||'Unconfirmed')+' · Tier '+plan.tier,held:Number(plan.held_slots)>0};
 });
 const reports=refs.map(ref=>{
  const c=actualCase(state,ref);
  if(!c)return null;
  const plan=prospects.find(p=>p.match?.case_id===c.id)?.plan||null;
  return casePreparation(c,ref,events,plan,today);
 }).filter(Boolean);
 const queue=[],add=(task,owner,extra={})=>{const bucket=dueBucket(task,today);if(bucket!=='complete')queue.push({...task,owner,bucket,...extra});};
 function collect(tasks,owner,extra={},suggest=true){
  for(const t of tasks.filter(x=>!x.done&&!x.closed&&x.due))add(t,owner,extra);
  if(suggest){const next=tasks.find(x=>!x.done&&!x.closed&&!x.due&&x.status!=='waiting');if(next)add(next,owner,extra);}
 }
 // Don't turn every missing prerequisite into a separate overdue task. Only dated follow-ups
 // and one next undated action per record are prominent; all other items remain in the checklist.
 collect(study,'Study-wide');
 for(const p of prospects){
  if(p.match){collect(p.tasks.filter(t=>t.key==='teacher_contact'),p.owner,{prospect:true},false);continue;}
  if(p.tasks[0].closed)continue;
  // While awaiting a reply, surface the dated follow-up rather than suggesting unrelated outreach.
  const contact=p.tasks[0];
  if(!contact.done){
   collect(p.tasks.filter(t=>t.key==='teacher_contact'||t.due),p.owner,{prospect:true},contact.status!=='waiting');
  }else collect(p.tasks,p.owner,{prospect:true},true);
 }
 for(const r of reports.filter(r=>r.active)){
  const owner=participantLabel(r.c,state);
  if(r.phase==='prebaseline'){
   const consent=r.all.find(t=>t.key==='teacher_consent'),contact=r.all.find(t=>t.key==='teacher_contact');
   const remaining=r.all.filter(t=>t.key!=='teacher_contact'||!consent?.done||t.due);
   if(contact?.status==='waiting'&&!consent?.done)collect(remaining.filter(t=>t.due||t.key==='teacher_contact'),owner,{caseId:r.c.id},false);
   else collect(remaining,owner,{caseId:r.c.id});
  }
  else{collect(r.all.filter(t=>!t.done&&t.due),owner,{caseId:r.c.id},false);collect(r.later,owner,{caseId:r.c.id});}
 }
 const manual=pendingTasks(state,today);
 for(const t of manual){
  const beforeIntervention=['Configure Weekly Teacher Report personalization in Qualtrics','Complete final Weekly Teacher Report email QA before launch'].includes(t.title);
  const deferred=beforeIntervention&&!t.due_date&&!reports.some(r=>r.phase==='intervention'&&(!t.caseId||r.c.id===t.caseId));
  queue.push({key:'manual:'+t.id,scope:t.caseId?'case':'study',scopeKey:t.caseId||'study',owner:t.owner,label:t.title||'Research task',group:'Saved task',stage:t.caseId?'history':'overview',help:deferred?'Intervention preparation, not a baseline prerequisite. Existing weekly survey setup instructions need review for individualized survey links.':'Original research task record.',kind:'manual',caseId:t.caseId,due:t.due_date||null,bucket:deferred?'upcoming':t.due_date?t.due_date<=today?'due':'upcoming':'next',event:null});
 }
 const order={due:0,next:1,upcoming:2,waiting:3};
 queue.sort((a,b)=>order[a.bucket]-order[b.bucket]||String(a.due||'9999').localeCompare(String(b.due||'9999'))||a.owner.localeCompare(b.owner)||a.label.localeCompare(b.label));
 return {today,study,prospects,reports,queue,events:evidence.events,activeCases:refs.length,unmatchedLoaded:refs.length-reports.length,counts:{due:queue.filter(x=>x.bucket==='due').length,next:queue.filter(x=>x.bucket==='next').length,upcoming:queue.filter(x=>x.bucket==='upcoming').length,preparing:reports.filter(r=>r.phase==='prebaseline').length,planned:prospects.length}};
}
