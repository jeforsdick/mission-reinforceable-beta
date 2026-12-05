// Research-first read model. No phase transitions, reminders, or mutations here.
import { isStudyDay } from './procedural-fidelity.mjs';
export const PAGES = Object.freeze([
 {id:'overview',label:'Overview',group:'Research',icon:'dashboard',description:'Today, next actions, and study progress.'},
 {id:'participants',label:'Participants',group:'Research',icon:'users',description:'Enrollment, preparation, and individual research records.'},
 {id:'calendar',label:'Calendar',group:'Research',icon:'calendar',description:'Semester planning, IOA reservations, and live assignments.'},
 {id:'research-data',label:'Research Data',group:'Research',icon:'chart',description:'Classroom outcomes and finalized observations.'},
 {id:'teacher-measures',label:'Teacher Measures',group:'Research',icon:'clipboard',description:'Administration, coded responses and descriptive scoring.'},
 {id:'study-integrity',label:'Study Integrity',group:'Research',icon:'shield',description:'Protocol, reliability, and data-quality checks.'},
 {id:'observer-team',label:'Observer Team',group:'Research',icon:'team',description:'Training, qualification, and calibration.'},
 {id:'game-studio',label:'Game Studio',group:'Tools',icon:'game',description:'Intervention preparation, individualized content, and QA.'},
 {id:'data-exports',label:'Data & Exports',group:'Tools',icon:'download',description:'Research datasets and export readiness.'}
]);
const ALIASES = Object.freeze({
 'today-section':'overview','study-wide-tasks':'overview','rw-preparation-section':'participants','current-records-section':'participants','intake-queue-section':'participants','archived-records-section':'participants',
 'spring-planner-section':'calendar','weekly-schedule-section':'calendar','rw-teacher-measures-section':'teacher-measures','rw-export-center':'data-exports',
 'study-ioa-section':'study-integrity','rw-delivery-reliability-section':'study-integrity','observer-team-section':'observer-team','observer-calibration-section':'observer-team','observer-training-section':'observer-team','qa-case-tools':'game-studio','study-overview-section':'game-studio'
});
export function resolveRoute(hash=''){
 const key=String(hash).replace(/^#/,'');
 if(PAGES.some(p=>p.id===key))return {page:key,key,anchor:null};
 if(Object.hasOwn(ALIASES,key))return {page:ALIASES[key],key,anchor:key};
 return {page:'overview',key:'overview',anchor:null};
}
export function resolvePage(hash=''){return resolveRoute(hash).page;}
export function createPageActivation(){
 let visited=new Set(),previous=null;
 return {
  reset(){visited.clear();previous=null;},
  invalidate(page){visited.delete(page);},
  enter(page){const result={first:!visited.has(page),changed:previous!==page};visited.add(page);previous=page;return result;}
 };
}
// Researcher-confirmed working specification; not an IRB approval record or a new launch gate.
export const WORKING_PROTOCOL=Object.freeze({
 version:'2026-12-04-working',design:'Concurrent multiple-probe across dyads',
 baselineMinimums:[6,8,10,12,14],initialProbes:3,intermittent:'At least weekly and at intervention introduction in another tier',finalProbes:3,
 instructionalDays:20,interventionObservationsPerWeek:3,masteryPercent:90,masteryConsecutive:3,
 maintenanceWeeks:[1,2,3],maintenanceBackupWeeks:[4,5],
 observationMinutes:30,studentIntervalSeconds:15,studentIntervals:120,
 classroomIoaMinimum:.20,classroomIoaGoal:.50,trainingAgreement:.85,proceduralIoaMinimum:.20
});
export const PHASE_LABELS={prebaseline:'Preparation',baseline:'Baseline',intervention:'Intervention',maintenance:'Maintenance',complete:'Complete',withdrawn:'Withdrawn'};
const fixture = c => /^(?:CASE|MR)[-_]?(?:DEMO|QA|TEST)(?:[-_]|$)/i.test(String(c?.case_code||''))||/^(?:CASE|MR)[-_]?(?:DEMO|QA|TEST)(?:[-_]|$)/i.test(String(c?.study_id||''));
export const isResearchCase=c=>Boolean(c&&c.is_test===false&&!fixture(c));
export function researchCases(state,{includeArchived=false}={}){
 return (state?.operations?.cases||[]).filter(c=>isResearchCase(c)&&(includeArchived||c.archived_at==null))
  .slice().sort((a,b)=>(Number(a.protocol?.stagger_position)||99)-(Number(b.protocol?.stagger_position)||99)||String(a.study_id||a.case_code).localeCompare(String(b.study_id||b.case_code)));
}
export const validPercent=v=>v!==null&&v!==undefined&&v!==''&&typeof v!=='boolean'&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=100;
export function finalizedRows(c){
 return (c?.observation_data?.observations||[]).filter(r=>r.summary_revision_id&&r.case_id===c.id&&['baseline','intervention','maintenance'].includes(r.phase))
  .slice().sort((a,b)=>String(a.observation_date).localeCompare(String(b.observation_date))||Number(a.session_number||0)-Number(b.session_number||0));
}
export function summaryIoa(r){
 // Legacy finalized summary indicator, not a substitute for auditing formal independent comparisons.
 return validPercent(r.ioa?.teacher_fidelity_ioa_percent)&&validPercent(r.ioa?.student_behavior_ioa_percent);
}
export function phaseCoverage(c,phase){
 const rows=finalizedRows(c).filter(r=>r.phase===phase),paired=rows.filter(summaryIoa).length,n=rows.length;
 return {phase,n,paired,percent:n?paired/n:null,target:Math.ceil(n*WORKING_PROTOCOL.classroomIoaGoal),gap:Math.max(0,Math.ceil(n*WORKING_PROTOCOL.classroomIoaGoal)-paired)};
}
export function teacherInitials(name){
 const parts=String(name||'').trim().split(/\s+/).filter(Boolean);
 if(!parts.length)return '';
 return (parts.length===1?parts[0].slice(0,2):parts[0][0]+parts.at(-1)[0]).toUpperCase().replace(/[^A-Z]/g,'');
}
export function participantLabel(c,state){
 const intake=(state?.intakes||[]).find(r=>r.converted_case_id===c.id);
 const initials=teacherInitials(intake?.teacher_name);
 const code=c.study_id||c.case_code||'Unassigned';
 return initials?initials+' · '+code:code;
}
export function dateKey(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const v=Object.fromEntries(parts.map(p=>[p.type,p.value]));
 return v.year+'-'+v.month+'-'+v.day;
}
export function addDays(key,n){const d=new Date(key+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
export function countInstructionalDays(start,end,eligible=isStudyDay){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(start||'')||!/^\d{4}-\d{2}-\d{2}$/.test(end||'')||start>end)return 0;
 const lo=new Date(start+'T12:00:00Z'),hi=new Date(end+'T12:00:00Z');
 if(!Number.isFinite(+lo)||!Number.isFinite(+hi)||(+hi-+lo)/86400000>3660)return 0;
 let n=0;for(let d=start;d<=end;d=addDays(d,1)){if(eligible(d))n++;}
 return n;
}
export function interventionEstimate(c,today=dateKey()){
 const history=[...(c.phase_history||[])].filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.effective_date||'')).sort((a,b)=>a.effective_date.localeCompare(b.effective_date)||String(a.recorded_at||'').localeCompare(String(b.recorded_at||'')));
 const start=[...history].reverse().find(x=>x.phase==='intervention');
 if(!start)return null;
 const later=history.find(x=>x.effective_date>=start.effective_date&&['maintenance','complete','withdrawn'].includes(x.phase));
 // Count completed instructional dates, not mission completion or calendar days. Exclude today.
 const end=later&&later.effective_date<=today?addDays(later.effective_date,-1):addDays(today,-1);
 const rows=finalizedRows(c).filter(r=>r.phase==='intervention');
 const lastThree=rows.slice(-3);
 const mastery=lastThree.length===3&&lastThree.every(r=>validPercent(r.teacher_fidelity_percent)&&Number(r.teacher_fidelity_percent)>=WORKING_PROTOCOL.masteryPercent);
 const days=countInstructionalDays(start.effective_date,end);
 return {start:start.effective_date,end,days,observations:rows.length,mastery,reviewDue:days>=WORKING_PROTOCOL.instructionalDays&&c.current_phase==='intervention'};
}
export function pendingTasks(state,today=dateKey()){
 const all=[...(state?.operations?.study_wide_tasks||[]).map(t=>({...t,owner:'Study'})),...researchCases(state).flatMap(c=>(c.tasks||[]).map(t=>({...t,owner:participantLabel(c,state),caseId:c.id})))];
 const seen=new Set();
 return all.filter(t=>{if(t.status!=='pending'||!t.id||seen.has(t.id))return false;seen.add(t.id);return true;}).map(t=>({...t,overdue:!!t.due_date&&t.due_date<today}))
 .sort((a,b)=>String(a.due_date||'9999').localeCompare(String(b.due_date||'9999'))||String(a.title||'').localeCompare(String(b.title||'')));
}
export function validStudyCode(code){return /^MR-[A-Z0-9][A-Z0-9_-]{0,39}$/i.test(String(code||''))&&!fixture({study_id:code});}
export function summaryExport(state){
 const cases=researchCases(state,{includeArchived:true}),seen=new Set(),rows=[],issues=[];
 const codes=new Map();for(const c of cases){if(validStudyCode(c.study_id))codes.set(c.study_id,(codes.get(c.study_id)||0)+1);}
 for(const c of cases){
  if(!validStudyCode(c.study_id)||codes.get(c.study_id)!==1){issues.push('Missing or duplicate study code; a case was omitted.');continue;}
  for(const r of finalizedRows(c)){
   if(!r.id||seen.has(r.id)){issues.push('Missing or duplicate observation key; a row was omitted.');continue;}
   seen.add(r.id);
   if(!/^\d{4}-\d{2}-\d{2}$/.test(r.observation_date||'')){issues.push('Invalid observation date; a row was omitted.');continue;}
   const p=v=>validPercent(v)?Number(v):'';
   if(!validPercent(r.teacher_fidelity_percent)||!validPercent(r.student_target_behavior_percent))issues.push('At least one outcome is missing or invalid; the cell is blank, not zero.');
   rows.push([c.study_id,c.protocol?.stagger_position??'',r.id,r.observation_date,r.phase,r.session_number??'',r.baseline_measurement_role??'',p(r.teacher_fidelity_percent),p(r.student_target_behavior_percent),p(r.ioa?.teacher_fidelity_ioa_percent),p(r.ioa?.student_behavior_ioa_percent),r.summary_revision_number??'',c.current_phase==='withdrawn'?'withdrawn':c.archived_at?'archived':'current']);
  }
 }
 return {headers:['study_id','stagger_position','observation_key','observation_date','phase','session_number','baseline_measurement_role','teacher_fidelity_percent','student_target_behavior_percent','teacher_fidelity_ioa_percent','student_behavior_ioa_percent','summary_revision_number','case_record_status'],rows,issues:[...new Set(issues)]};
}
export function csvCell(value){
 let s=String(value??'');
 // Protect spreadsheet consumers from formula interpretation. Numeric negative values aren't expected.
 if(/^[\s\uFEFF]*[=+\-@]/.test(s))s="'"+s;
 return '"'+s.replaceAll('"','""')+'"';
}
export function summaryCsv(state){const x=summaryExport(state);return [x.headers,...x.rows].map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n';}
