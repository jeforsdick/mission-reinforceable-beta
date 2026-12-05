import {mountPreparationBoard} from './preparation-ui.mjs?v=20261205-batch1';
import {mountTeacherMeasures} from './teacher-measures-ui.mjs?v=20261205-batch2';
import {mountDeliveryAdmin} from '../shared/delivery-reliability.mjs?v=20261204-integrity-2';
import { mountIntegrityMonitor } from './study-integrity-ui.mjs?v=20261205-batch2';
// Private Research Admin workspace. Reuses existing authenticated records and workflows.
import {PAGES,resolvePage,resolveRoute,createPageActivation,WORKING_PROTOCOL as P,PHASE_LABELS,researchCases,participantLabel,finalizedRows,phaseCoverage,validPercent,interventionEstimate,pendingTasks,dateKey,summaryExport,summaryCsv} from './research-workspace-model.mjs?v=20261205-batch2';
import {nextAction,baselineReadiness,gamePreparationReadiness} from './operations-model.mjs';

const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pct=v=>validPercent(v)?Number(v).toFixed(Number.isInteger(Number(v))?0:1)+'%':'—';
const phase=c=>PHASE_LABELS[c.current_phase]||'Not recorded';
const fmtDay=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')?new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z')):'—';
const fmtTime=t=>{const m=String(t||'').match(/^(\d\d):(\d\d)/);if(!m)return '—';const h=+m[1];return (h%12||12)+':'+m[2]+(h<12?' AM':' PM');};
const icon=(name)=>{
 const paths={clipboard:'<rect x="5" y="4" width="14" height="17" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="M8 11h8M8 15h8"/>',dashboard:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',users:'<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M16 3.5a4 4 0 0 1 0 8M22 21v-2a4 4 0 0 0-3-3.9"/><circle cx="10" cy="7" r="4"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',chart:'<path d="M3 3v18h18M6 15l5-5 4 3 6-7"/>',shield:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11zM9 12l2 2 4-4"/>',team:'<circle cx="10" cy="7" r="4"/><path d="M4 21v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M17 11l2 2 3-4"/>',game:'<path d="M6 8h12a4 4 0 0 1 4 3l1 6a2 2 0 0 1-3 2l-4-3H8l-4 3a2 2 0 0 1-3-2l1-6a4 4 0 0 1 4-3zM5 12h6M8 9v6M16 12h.01M19 14h.01"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>'};
 return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+(paths[name]||'')+'</svg>';
};
const empty=(title,desc)=>'<div class="rw-empty"><strong>'+e(title)+'</strong><p>'+e(desc)+'</p></div>';
const link=(label,page)=>'<a href="#'+e(page)+'" data-rw-nav="'+e(page)+'" class="rw-link">'+e(label)+' <span aria-hidden="true">›</span></a>';
const open=(c,label='Open record',tab='operations',stage='')=>'<button type="button" class="rw-open" data-rw-case="'+e(c.id)+'" data-rw-tab="'+e(tab)+'" data-rw-stage="'+e(stage)+'">'+e(label)+' <span aria-hidden="true">›</span></button>';
function action(c){
 if(c.current_phase==='intervention'){
  const x=interventionEstimate(c);
  if(!x)return 'Confirm the recorded intervention start.';
  if(x.reviewDue)return 'Review the 20-day target and fidelity trend; consult the committee if extension is needed.';
  return 'Continue intervention and observations; '+x.days+' of 20 instructional days elapsed (calendar estimate).';
 }
 return nextAction(c);
}
function readiness(c){const v=baselineReadiness(c);return v.ready?'Preparation checks complete':v.remaining+' preparation checks remaining';}
function phaseRow(c,state){
 const rows=finalizedRows(c),count=p=>rows.filter(r=>r.phase===p).length;
 const min=c.protocol?.planned_baseline_observations;
 return '<tr><td><strong>'+e(participantLabel(c,state))+'</strong><small>Tier '+e(c.protocol?.stagger_position??'unassigned')+'</small></td><td><span class="rw-phase rw-phase-'+e(c.current_phase||'prebaseline')+'">'+e(phase(c))+'</span></td><td>'+count('baseline')+(min!=null?' / '+e(min):'')+'</td><td>'+count('intervention')+'</td><td>'+count('maintenance')+'</td><td class="rw-next">'+e(action(c))+'</td><td>'+open(c)+'</td></tr>';
}
function table(headers,rows){return '<div class="rw-table-scroll"><table class="rw-table"><thead><tr>'+headers.map(h=>'<th scope="col">'+e(h)+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div>';}
function renderParticipants(state,cases){
 const root=document.getElementById('rw-participant-list');if(!root)return;
 root.innerHTML=cases.length?table(['Participant','Phase','Baseline','Intervention','Maintenance','Next action',''],cases.map(c=>phaseRow(c,state)).join('')):empty('No current coded research records','Review preparation and the intake queue. Potential participants and QA cases are not counted as enrolled.');
}
function renderOverview(state,cases){
 const now=dateKey(),tasks=pendingTasks(state,now),active=cases.filter(c=>!['complete','withdrawn'].includes(c.current_phase));
 const records=cases.flatMap(finalizedRows),paired=records.filter(r=>validPercent(r.ioa?.teacher_fidelity_ioa_percent)&&validPercent(r.ioa?.student_behavior_ioa_percent)).length;
 const decisions=active.filter(c=>interventionEstimate(c,now)?.reviewDue);
 const pre=active.filter(c=>(c.current_phase||'prebaseline')==='prebaseline');
 const openEvents=active.flatMap(c=>(c.study_events||[]).filter(x=>!x.resolved_at).map(x=>({c,x})));
 const intakeCount=(state.intakes||[]).filter(r=>['submitted','approved'].includes(r.status)).length;
 const stats=[
 ['Active study records',active.length,pre.length+' in preparation','participants'],
 ['Finalized observations',records.length,'Actual data, not calendar slots','research-data'],
 ['Paired summary coverage',records.length?Math.round(paired/records.length*100)+'%':'—',paired+' recorded paired summaries · verify formal IOA in Study Integrity','study-integrity'],
 ['Saved research tasks',tasks.length,tasks.filter(t=>t.overdue).length+' overdue · includes future preparation','rw-preparation-section']
 ];
 document.getElementById('rw-overview-kpis').innerHTML=stats.map(([label,value,detail,page])=>'<a class="rw-kpi" href="#'+page+'" data-rw-nav="'+page+'"><span>'+e(label)+'</span><strong>'+e(value)+'</strong><small>'+e(detail)+'</small></a>').join('');
 const items=[];
 if(intakeCount)items.push({title:'Review enrollment queue',desc:intakeCount+' submitted or approved intake'+(intakeCount===1?'':'s'),control:link('Review intake','intake-queue-section')});
 for(const c of decisions)items.push({title:participantLabel(c,state)+' · Phase review',desc:action(c),control:open(c,'Review record')});
 for(const {c,x} of openEvents.slice(0,8))items.push({title:participantLabel(c,state)+' · Context event',desc:String(x.event_type||'Unresolved study event').replaceAll('_',' '),control:open(c,'Review history','operations','history')});
 document.getElementById('rw-action-queue').innerHTML=items.length?items.slice(0,12).map(x=>'<div class="rw-action-row"><div><strong>'+e(x.title)+'</strong><small>'+e(x.desc)+'</small></div>'+x.control+'</div>').join('')+(items.length>12?'<p class="rw-note">Additional context reviews are available in participant records.</p>':''):empty('No phase or context reviews flagged','Check the calendar and participant records for upcoming work.');
 document.getElementById('rw-today-date').textContent=fmtDay(now);
 const status=document.getElementById('rw-participant-status');
 status.innerHTML=cases.length?table(['Participant','Current phase','Next action',''],cases.map(c=>'<tr><td><strong>'+e(participantLabel(c,state))+'</strong></td><td><span class="rw-phase">'+e(phase(c))+'</span></td><td>'+e(action(c))+'</td><td>'+open(c,'Open')+'</td></tr>').join('')):empty('No active participant records','Use Participants to manage enrollment and setup.');
}
async function renderToday(state,cases){
 const root=document.getElementById('rw-today-schedule');if(!root)return;
 const token=Symbol();root._rwLoad=token;
 const current=()=>root._rwLoad===token&&window.__mrResearchAdminState===state;
 if(!cases.length){root.innerHTML=empty('No live sessions today','Semester planning and confirmed data collection are kept distinct.');return;}
 root.innerHTML='<p class="rw-note" role="status">Checking today’s live assignments…</p>';
 try{
  const result=await state.client.from('research_observation_schedule_slots')
   .select('id,case_id,observation_date,planned_start_time,planned_end_time,status,attendance_status,primary_observer_id,secondary_observer_id')
   .eq('observation_date',dateKey()).in('case_id',cases.map(c=>c.id)).order('planned_start_time');
  if(!current())return;
  if(result.error)throw result.error;
  const rows=(result.data||[]).filter(r=>cases.some(c=>c.id===r.case_id)&&r.status!=='cancelled');
  root.innerHTML=rows.length?rows.map(r=>{
   const c=cases.find(c=>c.id===r.case_id),att=String(r.attendance_status||'unchecked').replaceAll('_',' ');
   return '<div class="rw-action-row"><div><strong>'+e(fmtTime(r.planned_start_time)+'–'+fmtTime(r.planned_end_time))+' · '+e(participantLabel(c,state))+'</strong><small>'+e(String(r.status||'unassigned').replaceAll('_',' '))+' · Attendance: '+e(att)+(r.secondary_observer_id?' · Paired observer assigned':'')+'</small></div>'+link('Calendar','calendar')+'</div>';
  }).join(''):empty('No live observations today','Draft semester slots are not live assignments.');
 }catch(err){if(current())root.innerHTML=empty('Unable to load today’s assignments','Open the Calendar or refresh before traveling.');}
}
function outcomePlot(cases,state,key,label){
 const all=cases.flatMap(finalizedRows).filter(r=>/^\d{4}-\d{2}-\d{2}$/.test(r.observation_date||'')&&validPercent(r[key]));
 if(!all.length)return empty('No finalized '+label.toLowerCase()+' data','The chart will populate from actual finalized observations, not planned or practice records.');
 const dates=all.map(r=>r.observation_date).sort(),lo=Date.parse(dates[0]+'T12:00:00Z'),hi=Date.parse(dates.at(-1)+'T12:00:00Z'),range=Math.max(hi-lo,86400000);
 const w=850,x0=130,x1=815,rowH=112,h=cases.length*rowH+40;
 const x=d=>x0+Math.max(0,Math.min(1,(Date.parse(d+'T12:00:00Z')-lo)/range))*(x1-x0);
 const colors={baseline:'#65758b',intervention:'#19776b',maintenance:'#9a7034'};
 const tiers=cases.map((c,i)=>{
  const top=10+i*rowH,bottom=top+80,rs=finalizedRows(c).filter(r=>validPercent(r[key])&&/^\d{4}-\d{2}-\d{2}$/.test(r.observation_date||''));
  let out='<text x="8" y="'+(top+25)+'" class="rw-svg-label">'+e(participantLabel(c,state))+'</text>';
  for(const v of [0,50,100]){const y=bottom-v*.75;out+='<line x1="'+x0+'" x2="'+x1+'" y1="'+y+'" y2="'+y+'" stroke="#e1e8eb"/><text x="'+(x0-7)+'" y="'+(y+3)+'" text-anchor="end" class="rw-svg-tick">'+v+'</text>';}
  for(const event of c.phase_history||[]){const dt=Date.parse(event.effective_date+'T12:00:00Z');if(['intervention','maintenance'].includes(event.phase)&&dt>=lo&&dt<=hi)out+='<line x1="'+x(event.effective_date)+'" x2="'+x(event.effective_date)+'" y1="'+top+'" y2="'+bottom+'" stroke="#7c8896" stroke-dasharray="4 4"><title>'+e(event.phase+' · '+event.effective_date)+'</title></line>';}
  for(const r of rs){const y=bottom-Number(r[key])*.75;out+='<circle cx="'+x(r.observation_date)+'" cy="'+y+'" r="4" fill="'+(colors[r.phase]||'#65758b')+'"><title>'+e(r.observation_date+' · '+r.phase+' · '+pct(r[key]))+'</title></circle>';}
  if(!rs.length)out+='<text x="'+(x0+10)+'" y="'+(top+44)+'" class="rw-svg-tick">No finalized values</text>';
  return out;
 }).join('');
 return '<div class="rw-chart-scroll"><svg viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+e(label+' by participant and observation date; points only')+'">'+tiers+'<text x="'+x0+'" y="'+(h-13)+'" class="rw-svg-tick">'+e(dates[0])+'</text><text x="'+x1+'" y="'+(h-13)+'" text-anchor="end" class="rw-svg-tick">'+e(dates.at(-1))+'</text></svg></div><div class="rw-legend"><span><i style="background:#65758b"></i>Baseline</span><span><i style="background:#19776b"></i>Intervention</span><span><i style="background:#9a7034"></i>Maintenance</span></div><p class="rw-note">Shared observation-date axis; points are actual measurements. Dashed lines mark recorded intervention/maintenance transitions inside the displayed range. No interpolation across probe gaps. Monitoring view, not the final publication graph.</p>';
}
function renderData(state,cases){
 const root=document.getElementById('rw-outcome-view');
 if(!root)return;
 const selected=root.dataset.outcome==='student'?'student':'teacher';root.dataset.outcome=selected;
 const key=selected==='student'?'student_target_behavior_percent':'teacher_fidelity_percent',label=selected==='student'?'Student target behavior':'Teacher implementation fidelity';
 root.innerHTML='<div class="rw-chart-controls"><button class="rw-chip" type="button" data-rw-outcome="teacher" aria-pressed="'+(selected==='teacher')+'">Teacher fidelity</button><button class="rw-chip" type="button" data-rw-outcome="student" aria-pressed="'+(selected==='student')+'">Student behavior</button></div><h3>'+e(label)+'</h3>'+outcomePlot(cases,state,key,label);
 const latest=cases.map(c=>{const rows=finalizedRows(c);return {c,last:rows.at(-1),n:rows.length};});
 document.getElementById('rw-data-table').innerHTML=latest.length?table(['Participant','Finalized','Latest date','Teacher fidelity','Student behavior',''],latest.map(({c,last,n})=>'<tr><td><strong>'+e(participantLabel(c,state))+'</strong></td><td>'+n+'</td><td>'+e(last?.observation_date||'—')+'</td><td>'+pct(last?.teacher_fidelity_percent)+'</td><td>'+pct(last?.student_target_behavior_percent)+'</td><td>'+open(c,'Review observations','operations','observations')+'</td></tr>').join('')):empty('No study data loaded','Study records will appear after enrollment and setup.');
}
function renderIntegrity(state,cases){
 const root=document.getElementById('rw-integrity');if(!root)return;
 mountIntegrityMonitor(root,state);
 mountDeliveryAdmin(document.getElementById('rw-delivery-reliability'),state.client,{isActive:()=>window.__mrResearchAdminState===state,onUpdate:()=>refreshIntegrity(state)});
 const protocol=[
 ['Design',P.design],['Baseline','3 initial overlapping probes; minima 6, 8, 10, 12, 14; weekly and cross-tier probes; 3 final consecutive probes'],
 ['Intervention','20 eligible instructional days; approximately 3 observations per week; review ≥90% across 3 consecutive observations and trend'],
 ['Maintenance','3 planned weekly probes after withdrawal; weeks 4–5 as backup'],
 ['Observation','30 minutes simultaneous teacher fidelity and student behavior; 120 × 15-second partial intervals'],
 ['Classroom IOA','20% protocol minimum; 50% planning goal within each participant and phase'],
 ['Qualification','85% training agreement; periodic recalibration'],['Procedural fidelity IOA','Independent review on ≥20% of delivery records']
 ];
 document.getElementById('rw-protocol-register').innerHTML=protocol.map(([k,v])=>'<div class="rw-protocol-row"><strong>'+e(k)+'</strong><span>'+e(v)+'</span></div>').join('');
}
function renderStudio(state,cases){
 const root=document.getElementById('rw-studio-list');
 const eligible=cases.filter(c=>(state.intakes||[]).some(i=>i.converted_case_id===c.id));
 const items=(rows,tag)=>rows.length?rows.map(c=>{const ready=gamePreparationReadiness(c,c.prepared_content||{});return '<div class="rw-action-row"><div><strong>'+e(tag?c.study_id||c.case_code:participantLabel(c,state))+'</strong><small>'+e(tag?'QA only · excluded from study outcomes':ready.ready?'Intervention preparation checks complete':ready.missing.length+' preparation checks remaining')+'</small></div>'+open(c,'Open Game Studio','game-creation')+'</div>';}).join(''):empty(tag?'No linked QA cases':'No linked participant authoring records','Use Participants to prepare a current research record.');
 root.innerHTML='<h3>Participant intervention preparation</h3>'+items(eligible,false)+'<p class="rw-note">Testing and test-account controls are available in the separate QA section below.</p>'+link('QA cases and test accounts','qa-case-tools');
}
function renderExports(state){
 const x=summaryExport(state);const root=document.getElementById('rw-export-center');
 root.innerHTML='<div class="rw-export-row"><div><strong>Observation summaries · interim CSV</strong><small>'+x.rows.length+' finalized records · coded study ID, actual phase/date, outcomes, recorded IOA, revision number</small><small>Only loaded, explicitly non-QA research cases with unique study codes; archived/withdrawn cases are included when present. No names, school names, or free-text notes.</small></div><button class="rw-open" type="button" data-rw-export="summary" '+(x.rows.length?'':'disabled')+'>Download CSV</button></div>'+
 (x.issues.length?'<div class="rw-notice">'+x.issues.map(i=>'<p>'+e(i)+'</p>').join('')+'</div>':'')+
 '<h3 class="rw-subhead">Final research package · development checklist</h3>'+
 ['Participant and phase history','Observation raw fidelity opportunities and interval scores','Formal classroom IOA comparisons and observer qualification','Intervention exposure, delivery and game telemetry','Procedural fidelity and independent review agreement','Coaching contacts and contextual events','Coded weekly teacher reports, TSES and URP-IR','Interview index, transcript references and analytic memos','Data dictionary, correction history and quality report'].map(x=>'<div class="rw-export-row rw-inventory"><strong>'+e(x)+'</strong><span>'+e(x==='Coded weekly teacher reports, TSES and URP-IR'?'Interim numeric import and export available':'Not yet integrated')+'</span></div>').join('');
}
// One mounted tool per data-refresh generation. Opening another page does not reload unrelated tools.
const activation=createPageActivation();
let workspaceState=null,preparationMounted=false,lastRoute=null;
const byId=id=>document.getElementById(id);
const isCurrent=()=>workspaceState&&window.__mrResearchAdminState===workspaceState;
const rootTokens={
 'rw-preparation-board':'_prepToken','participant-preparation-followups':'_prepToken','rw-integrity':'_siToken',
 'rw-delivery-reliability':'_drToken','rw-teacher-measures':'_tmToken','rw-today-schedule':'_rwLoad'
};
function invalidatePanels({clear=false}={}){
 for(const [id,prop] of Object.entries(rootTokens)){
  const root=byId(id);if(!root)continue;root[prop]=null;
  if(clear){root.innerHTML='';root.onclick=null;root.onchange=null;root.onsubmit=null;}
 }
 const planner=byId('spring-planner-admin');planner?._mrPlannerAbort?.abort();
 if(clear&&planner)planner.innerHTML='';
}
export function clearResearchWorkspace(){
 invalidatePanels({clear:true});workspaceState=null;preparationMounted=false;lastRoute=null;activation.reset();
 const measures=byId('rw-teacher-measures');
 if(measures){measures._tmCanLeave=null;measures._tmDiscardDraft=null;measures._tmFocusCase=null;measures._tmRequestedCase=null;}
 for(const id of ['rw-preparation-glance','rw-integrity-glance','rw-overview-kpis','rw-action-queue','rw-participant-status','rw-participant-list','rw-outcome-view','rw-data-table','rw-export-center','rw-studio-list','intake-list','archived-case-list','study-case-list','observer-team','observer-training-dashboard','weekly-schedule-dashboard','study-wide-tasks','study-ioa','study-attention','counts','detail']){
  const root=byId(id);if(root)root.innerHTML='';
 }
 window.dispatchEvent(new CustomEvent('mr-research-workspace-cleared'));
}
function refreshIntegrity(state){
 if(window.__mrResearchAdminState!==state)return;
 activation.invalidate('study-integrity');
 if(lastRoute?.page==='study-integrity'&&!byId('home-view')?.hidden){
  activation.enter('study-integrity');mountIntegrityMonitor(byId('rw-integrity'),state);
 }else if(byId('rw-integrity-glance'))byId('rw-integrity-glance').innerHTML='<p class="rw-note">Evidence has changed. Open Study Integrity for the updated review.</p>';
}
function activateResearchPage(page){
 if(!isCurrent())return;
 const step=activation.enter(page),state=workspaceState,cases=researchCases(state);
 if(['overview','participants'].includes(page)&&!preparationMounted){
  preparationMounted=true;mountPreparationBoard(byId('rw-preparation-board'),byId('rw-preparation-glance'),state);
 }
 if(page==='overview'&&(step.first||step.changed))void renderToday(state,cases);
 if(step.first){
  if(page==='research-data')renderData(state,cases);
  if(page==='study-integrity')renderIntegrity(state,cases);
  if(page==='teacher-measures')mountTeacherMeasures(byId('rw-teacher-measures'),state,{onUpdate:()=>refreshIntegrity(state)});
  if(page==='game-studio')renderStudio(state,cases);
  if(page==='data-exports')renderExports(state);
 }
 if(step.first||step.changed)window.dispatchEvent(new CustomEvent('mr-research-page-activated',{detail:{page,...step}}));
}
function revealRoute(route,focus=false){
 const target=route.anchor?byId(route.anchor):null;
 if(target){
  if(target.tagName==='DETAILS')target.open=true;
  for(let parent=target.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
  requestAnimationFrame(()=>{if(lastRoute?.key!==route.key)return;target.scrollIntoView({block:'start',behavior:'instant'});if(focus){const heading=target.querySelector('h2,h3,summary')||target;heading.tabIndex=-1;heading.focus({preventScroll:true});}});
 }else if(focus){
  window.scrollTo({top:0,behavior:'instant'});
  const heading=document.querySelector('[data-rw-page="'+route.page+'"] h1');
  if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
 }
}
export function applyResearchPage(hash=window.location.hash,{focus=false}={}){
 const route=resolveRoute(hash),page=route.page;
 lastRoute=route;
 for(const el of document.querySelectorAll('[data-rw-page]'))el.hidden=el.dataset.rwPage!==page;
 for(const a of document.querySelectorAll('#rw-sidebar [data-rw-nav]')){
  if(a.dataset.rwNav===page)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
 }
 document.title=PAGES.find(p=>p.id===page).label+' | Research Admin';
 const select=byId('rw-mobile-nav');if(select)select.value=page;
 const back=byId('back-home');if(back)back.textContent='Back to '+PAGES.find(p=>p.id===page).label;
 activateResearchPage(page);revealRoute(route,focus);
 return page;
}
export function buildResearchNavigation(){
 const nav=byId('rw-nav');if(!nav)return;
 nav.innerHTML=['Research','Tools'].map(g=>'<div class="rw-nav-group"><p>'+g+'</p>'+PAGES.filter(p=>p.group===g).map(p=>'<a href="#'+p.id+'" data-rw-nav="'+p.id+'">'+icon(p.icon)+'<span>'+e(p.label)+'</span></a>').join('')+'</div>').join('');
 const mobile=byId('rw-mobile-nav');if(mobile)mobile.innerHTML=PAGES.map(p=>'<option value="'+p.id+'">'+e(p.label)+'</option>').join('');
}
export function renderResearchWorkspace(state){
 invalidatePanels();workspaceState=state;preparationMounted=false;activation.reset();
 const cases=researchCases(state);
 const glance=byId('rw-integrity-glance');if(glance)glance.innerHTML='<p class="rw-note">Open Study Integrity to run the current evidence checks. Detailed reviews load on demand.</p>';
 renderOverview(state,cases);renderParticipants(state,cases);
 applyResearchPage();
}
export function bindResearchWorkspace({getState,goHome,openCase}){
 buildResearchNavigation();
 function canLeaveMeasures(nextPage,openingCase=false){
  if(lastRoute?.page!=='teacher-measures'||(!openingCase&&nextPage==='teacher-measures'))return true;
  const root=byId('rw-teacher-measures');
  if(root?._tmCanLeave&&!root._tmCanLeave())return false;
  root?._tmDiscardDraft?.();return true;
 }
 function navigate(hash,{history=true,focus=true,measureCase=null}={}){
  if(!isCurrent())return false;
  const route=resolveRoute(hash),dest='#'+route.key;
  if(!canLeaveMeasures(route.page))return false;
  if(measureCase){const root=byId('rw-teacher-measures');if(root)root._tmRequestedCase=measureCase;}
  if(history&&window.location.hash!==dest)window.history.pushState(null,'',dest);
  if(byId('home-view')?.hidden){goHome();applyResearchPage(dest,{focus});}else applyResearchPage(dest,{focus});
  if(measureCase)byId('rw-teacher-measures')?._tmFocusCase?.(measureCase);
  return true;
 }
 document.addEventListener('click',event=>{
  const nav=event.target.closest('[data-rw-nav]');
  if(nav&&!byId('rw-sidebar')?.hidden){
   if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button>0)return;
   event.preventDefault();navigate(nav.dataset.rwNav,{measureCase:nav.dataset.rwMeasureCase||null});return;
  }
  const item=event.target.closest('[data-rw-case]');
  if(item&&!byId('home-view')?.hidden){
   if(!canLeaveMeasures(null,true))return;
   openCase(item.dataset.rwCase,item.dataset.rwTab||'operations',item.dataset.rwStage||'');return;
  }
  const outcome=event.target.closest('[data-rw-outcome]');
  if(outcome&&!byId('home-view')?.hidden){const root=byId('rw-outcome-view');root.dataset.outcome=outcome.dataset.rwOutcome;const state=getState();renderData(state,researchCases(state));return;}
  const download=event.target.closest('[data-rw-export="summary"]');
  if(download&&!download.disabled&&!byId('home-view')?.hidden){
   const x=summaryExport(getState());if(!x.rows.length)return;
   const url=URL.createObjectURL(new Blob([summaryCsv(getState())],{type:'text/csv;charset=utf-8'}));
   const a=document.createElement('a');a.href=url;a.download='MR-interim-observation-summaries-'+dateKey()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
 });
 byId('rw-mobile-nav')?.addEventListener('change',event=>{if(!navigate(event.target.value))event.target.value=lastRoute?.page||'overview';});
 window.addEventListener('hashchange',()=>{
  if(!isCurrent()||byId('rw-sidebar')?.hidden)return;
  if(!navigate(window.location.hash,{history:false}))window.history.replaceState(null,'','#'+(lastRoute?.key||'overview'));
 });
 window.addEventListener('mr-live-schedule-updated',()=>{
  if(!isCurrent())return;
  preparationMounted=false;const root=byId('rw-preparation-board');if(root)root._prepToken=null;
  if(lastRoute?.page==='overview'||lastRoute?.page==='participants')activateResearchPage(lastRoute.page);
  if(lastRoute?.page==='overview')void renderToday(workspaceState,researchCases(workspaceState));
  refreshIntegrity(workspaceState);
 });
}
