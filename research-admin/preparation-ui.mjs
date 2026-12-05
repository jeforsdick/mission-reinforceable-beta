// Authenticated Research Admin follow-up board. All mutations require an explicit reviewed action.
import {preparationBoard,casePreparation,latestEvents} from './preparation-model.mjs?v=20261204-prep-1';
import {participantLabel} from './research-workspace-model.mjs';
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const formatDate=d=>d?new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z')):'No date set';
const id=t=>[t.scope,t.scopeKey,t.key].join('|');
const opts=(rows,selected)=>rows.map(([k,label])=>'<option value="'+e(k)+'"'+(k===selected?' selected':'')+'>'+e(label)+'</option>').join('');
const groups=tasks=>[...new Set(tasks.map(t=>t.group))];
const activeSession=state=>window.__mrResearchAdminState===state;
const actionLink=(r,stage,label='Open record')=>'<button type="button" class="quiet" data-rw-case="'+e(r.c.id)+'" data-rw-tab="operations" data-rw-stage="'+e(stage)+'">'+e(label)+'</button>';
const navigation=(page,label)=>'<a href="#'+e(page)+'" data-rw-nav="'+e(page)+'" class="quiet">'+e(label)+'</a>';
const edit=(t,label)=>'<button type="button" class="quiet" data-prep-edit="'+e(id(t))+'">'+e(label|| (t.kind==='evidence'?'Set follow-up':'Update'))+'</button>';
function statusText(t){
 return t.done?'Recorded':t.closed?'Closed':t.status==='waiting'?'Waiting':t.display||'Needs review';
}
function taskRow(t,{record,compact=false}={}){
 const due=t.due&&!t.done&&!t.closed?' · '+formatDate(t.due):'';
 const last=t.event?'<small class="pr-last">Last action: '+e(formatDate(t.event.event_date))+' · '+e(t.event.note)+'</small>':'';
 const controls=(t.kind==='evidence'&&record&&!compact?actionLink(record,t.stage,'Review evidence'):'')+(!t.done||t.kind==='logistics'?edit(t):t.kind==='evidence'&&t.event?.status==='scheduled'?edit(t,'Clear reminder'):'');
 return '<div class="pr-task"><div class="pr-task-main"><strong>'+e(t.label)+'</strong><small>'+e(t.help)+'</small>'+last+'</div><div class="pr-task-actions"><span class="pr-state '+(t.done?'pr-done':t.closed?'pr-closed':t.status==='waiting'?'pr-wait':'')+'">'+e(statusText(t)+due)+'</span><div>'+controls+'</div></div></div>';
}
function taskGroups(tasks,opts){
 return groups(tasks).map(g=>'<div class="pr-group"><h4>'+e(g)+'</h4>'+tasks.filter(t=>t.group===g).map(t=>taskRow(t,opts)).join('')+'</div>').join('');
}
function queueMarkup(report,filter='attention'){
 const queue=report.queue.filter(x=>filter==='all'||(filter==='attention'?['due','next'].includes(x.bucket):x.bucket===filter));
 if(!queue.length)return '<div class="pr-empty"><strong>No follow-ups in this view</strong><span>Review the full preparation checklist and set dates when needed.</span></div>';
 return '<div class="pr-queue">'+queue.map(t=>{
  const r=report.reports.find(x=>x.c.id===t.caseId);
  const controls=t.kind==='manual'?(r?actionLink(r,'history','Open saved task'):navigation('study-wide-tasks','Study tasks')):edit(t,t.kind==='evidence'?'Schedule follow-up':'Log / follow up')+(r&&t.kind==='evidence'?actionLink(r,t.stage,'Review record'):'');
  return '<div class="pr-queue-row"><div><small>'+e(t.owner)+' · '+e(t.group)+'</small><strong>'+e(t.label)+'</strong><small>'+e(t.due?formatDate(t.due):t.bucket==='upcoming'?'Deferred / later':'No due date')+(t.help?' · '+e(t.help):'')+'</small></div><div class="pr-queue-controls">'+controls+'</div></div>';
 }).join('')+'</div>';
}
function prospectMarkup(p,report){
 const t=p.tasks[0],plan=p.plan,r=report.reports.find(x=>x.c.id===p.match?.case_id);
 const progress=p.tasks.filter(x=>x.done).length;
 return '<details class="pr-roster-card"><summary><div><strong>'+e(p.owner)+'</strong><span>'+e(plan.school||'School not recorded')+'</span></div><div><span class="pr-state">'+e(r?'Record matches tier / initials':p.held?'Enrollment on hold':'Prospective · not enrolled')+'</span><small>'+e(t.display)+(t.due?' · '+e(formatDate(t.due)):'')+'</small></div></summary><div class="pr-roster-body"><div class="pr-detail-line"><span>First provisional baseline: <strong>'+e(plan.first_baseline?formatDate(plan.first_baseline):'Not scheduled')+'</strong></span><span>'+Number(plan.confirmed_baseline||0)+'/'+Number(plan.baseline_slots||0)+' baseline times confirmed</span></div>'+
 (r?'<p class="pr-help">A current record has matching stagger position and teacher initials. Verify identity in the original intake; this does not merge or establish eligibility.</p>'+actionLink(r,'setup','Open matching record'):'<p class="pr-help">Track contact and coordination here. Formal consent, assent, TSES completion and measurement readiness must be recorded in an actual eligible research case. No participant record is created by this board.</p>')+
 '<p class="pr-help">'+progress+'/'+p.tasks.length+' logistics actions documented. Not an enrollment or readiness percentage.</p>'+taskGroups(p.tasks)+'<div class="pr-links">'+navigation('calendar','Review planned dates')+'</div></div></details>';
}
function caseMarkup(r,state){
 const name=participantLabel(r.c,state),phase=r.phase;
 const prep=r.formalDone+'/'+r.formalTotal+' evidence items recorded';
 return '<details class="pr-roster-card"><summary><div><strong>'+e(name)+'</strong><span>'+e(phase==='prebaseline'?'Preparation':phase)+'</span></div><div><span class="pr-state '+(r.preparationReview?'pr-done':'')+'">'+e(r.preparationReview?'Preparation documented':prep)+'</span><small>'+r.manualDone+'/'+r.manualTotal+' additional logistics checks</small></div></summary><div class="pr-roster-body"><p class="pr-help">Formal readiness is derived from saved records. Logistics updates do not establish permission, score a measure or authorize a phase change. Existing baseline gate: '+e(r.baselineReady?'recorded requirements complete':'requirements still missing')+'.</p>'+actionLink(r,'setup','Open participant preparation')+'<details class="pr-later"><summary>Review checklist and schedule follow-ups</summary>'+taskGroups(r.all,{record:r})+'</details>'+(r.later.length?'<details class="pr-later"><summary>Later phase follow-ups</summary>'+taskGroups(r.later,{record:r})+'</details>':'')+'</div></details>';
}
export function preparationMarkup(report,state,filter='attention'){
 return '<div class="pr-header"><div><p class="pr-kicker">JANUARY BASELINE PREPARATION</p><h2>Preparation &amp; follow-ups</h2><p>Track prospective participants, required research evidence and dated logistics in one place. No automatic messages or phase changes.</p></div><button type="button" class="quiet" data-prep-refresh>Refresh</button></div>'+
 '<div class="pr-kpis">'+[['Due now / overdue',report.counts.due],['Suggested next actions',report.counts.next],['Upcoming / deferred',report.counts.upcoming],['Prospective plan positions',report.counts.planned],['Real research records',report.activeCases]].map(([k,v])=>'<div><small>'+e(k)+'</small><strong>'+v+'</strong></div>').join('')+'</div>'+
 '<section class="pr-block"><div class="pr-header"><div><h3>Daily action queue</h3><p>Explicit follow-up dates first, then one suggested next action per record. Undated intervention preparation stays in Upcoming / deferred.</p></div><label>Show <select data-prep-filter>'+opts([['attention','Due and next'],['due','Dated due'],['upcoming','Upcoming / deferred'],['all','All open']],filter)+'</select></label></div>'+queueMarkup(report,filter)+'</section>'+
 '<section class="pr-block"><h3>Prospective spring roster</h3><p class="pr-help">Private planner labels, not enrollment evidence. A held position stays conditional.</p>'+(report.prospects.length?report.prospects.map(p=>prospectMarkup(p,report)).join(''):'<div class="pr-empty">No provisional roster found.</div>')+'</section>'+
 '<section class="pr-block"><h3>Preparation checklists for current coded records</h3><p class="pr-help">Use these checklists once the actual participant record has been created and reviewed. Archived and QA cases are not preparation targets.</p>'+(report.reports.length?report.reports.map(r=>caseMarkup(r,state)).join(''):'<div class="pr-empty"><strong>No current real research records loaded</strong><span>Use the intake queue to create the actual coded research records. Prospective contact records are available above.</span></div>')+(report.unmatchedLoaded?'<p class="pr-help" role="alert">'+report.unmatchedLoaded+' real case(s) could not be reconciled with the loaded operations records. Refresh and investigate before relying on readiness.</p>':'')+'</section>'+
 '<section class="pr-block"><h3>Study-wide preparation</h3><p class="pr-help">Log explicit investigator reviews. These are advisory records, not automated compliance certifications.</p>'+taskGroups(report.study)+'</section>'+
 '<details class="pr-history"><summary>Preparation history ('+report.events.length+')</summary><p class="pr-help">All previous follow-up actions are retained. This history does not replace formal permission or observation evidence.</p>'+(report.events.length?'<div class="rw-table-scroll"><table class="rw-table"><thead><tr><th>Scope</th><th>Task</th><th>Status</th><th>Action date</th><th>Follow-up</th><th>Note</th></tr></thead><tbody>'+report.events.map(x=>'<tr><td>'+e(historyOwner(x,report,state))+'</td><td>'+e(x.task_key.replaceAll('_',' '))+'</td><td>'+e(x.status)+'</td><td>'+e(x.event_date)+'</td><td>'+e(x.due_date||'—')+'</td><td>'+e(x.note)+'</td></tr>').join('')+'</tbody></table></div>':'<p>No follow-up actions recorded.</p>')+'</details>';
}
function historyOwner(x,report,state){
 if(x.scope==='study')return 'Study-wide';
 if(x.scope==='plan')return report.prospects.find(p=>p.plan.scope_key===x.scope_key)?.owner||'Prior planner identity';
 const r=report.reports.find(r=>r.c.id===x.scope_key);return r?participantLabel(r.c,state):'Prior research record';
}
function editMarkup(t,today){
 const isEvidence=t.kind==='evidence',contact=t.key==='teacher_contact';
 const choices=isEvidence?[['scheduled','Set or change follow-up date'],['clear','Clear follow-up reminder']]:contact?[['pending','Needs initial contact / follow-up'],['waiting','Contacted · awaiting reply'],['complete','Reply documented'],['closed','Close outreach · not pursuing / review']]:[['pending','Needs action'],['waiting','Waiting for follow-up'],['complete','Logistics action documented'],['closed','Close logistics action · review']];
 const selected=isEvidence?t.event?.status==='scheduled'?'scheduled':'scheduled':choices.some(([k])=>k===t.event?.status)?t.event.status:'pending';
 return '<form data-prep-form class="pr-edit-form"><h3>'+e(t.label)+'</h3><p class="pr-help">'+e(t.help)+'</p><p class="pr-help">'+(isEvidence?'Changing this reminder does not complete or change the original research record.':'Record only what has actually happened; do not record participant identifiers in notes.')+'</p>'+
 '<label>Action<select name="status" required>'+opts(choices,selected)+'</select></label><label>Actual action date<input type="date" name="event_date" max="'+e(today)+'" value="'+e(today)+'" required></label>'+
 '<label data-prep-due>Next follow-up date<input type="date" name="due_date" value="'+e(t.due||'')+'"></label><label>Brief non-identifying note<textarea name="note" maxlength="700" required placeholder="Document the contact or follow-up decision."></textarea></label>'+
 '<div data-prep-feedback role="alert"></div><div class="pr-edit-buttons"><button type="button" class="quiet" data-prep-close>Cancel</button><button class="primary" type="submit">Save follow-up record</button></div></form>';
}
function updateDue(form){
 const status=form.elements.status.value,input=form.elements.due_date,wrap=form.querySelector('[data-prep-due]'),allowed=['pending','waiting','scheduled'].includes(status);
 wrap.hidden=!allowed;input.disabled=!allowed;input.required=['waiting','scheduled'].includes(status);if(!allowed)input.value='';
}
async function rpc(client,name,args={}){const r=await client.rpc(name,args);if(r.error)throw Error(r.error.message||'Preparation evidence unavailable');return r.data;}
function taskList(report){return [...report.study,...report.prospects.flatMap(p=>p.tasks),...report.reports.flatMap(r=>[...r.all,...r.later])];}
function attachControls(root,state,{active,readTasks,readToday,refresh,onFilter}){
 let editing=null,busy=false;
 root.onclick=ev=>{
  if(!active()||busy)return;
  if(ev.target.closest('[data-prep-refresh]')){void refresh();return;}
  const btn=ev.target.closest('[data-prep-edit]');
  if(btn){const t=readTasks().find(x=>id(x)===btn.dataset.prepEdit);if(!t)return;editing=t;
   const dialog=root.querySelector('[data-prep-dialog]');dialog.innerHTML=editMarkup(t,readToday());updateDue(dialog.querySelector('form'));dialog.showModal();return;}
  if(ev.target.closest('[data-prep-close]'))root.querySelector('[data-prep-dialog]')?.close();
 };
 root.onchange=ev=>{
  if(!active()||busy)return;
  if(ev.target.matches('[data-prep-filter]'))onFilter?.(ev.target.value);
  else if(ev.target.matches('[name=status]')&&ev.target.closest('[data-prep-form]'))updateDue(ev.target.form);
 };
 root.onsubmit=async ev=>{
  if(!ev.target.matches('[data-prep-form]'))return;
  ev.preventDefault();if(!active()||busy||!editing)return;
  const form=ev.target,f=new FormData(form),feedback=form.querySelector('[data-prep-feedback]'),status=f.get('status'),due=['pending','waiting','scheduled'].includes(status)?f.get('due_date')||null:null;
  if(['waiting','scheduled'].includes(status)&&!due){feedback.textContent='Choose the next follow-up date.';return;}
  const note=String(f.get('note')||'').trim();if(!note){feedback.textContent='Enter a brief non-identifying note.';return;}
  const t=editing;busy=true;const submit=form.querySelector('[type=submit]');submit.disabled=true;
  try{
   await rpc(state.client,'research_admin_record_preparation_event',{target_scope:t.scope,target_scope_key:t.scopeKey,target_task_key:t.key,target_status:status,target_due_date:due,target_event_date:f.get('event_date'),target_note:note,expected_previous_id:t.event?.id||null});
   if(!active())return;
   root.querySelector('[data-prep-dialog]')?.close();editing=null;await refresh('Follow-up recorded. Formal research evidence was not changed.');
  }catch(err){if(active()){feedback.textContent=err.message;submit.disabled=false;}}finally{busy=false;}
 };
}
export function mountPreparationBoard(root,glance,state){
 if(!root)return;
 const token=Symbol();root._prepToken=token;let report=null,filter='attention';
 const active=()=>root._prepToken===token&&activeSession(state);
 const draw=(message='')=>{
  if(!active()||!report)return;
  root.innerHTML=(message?'<p class="pr-message" role="status">'+e(message)+'</p>':'')+preparationMarkup(report,state,filter)+'<dialog class="pr-dialog" data-prep-dialog aria-label="Record preparation follow-up"></dialog>';
  if(glance)glance.innerHTML='<div class="pr-glance"><strong>'+report.counts.due+' dated follow-ups due · '+report.counts.next+' suggested next actions</strong><p>'+report.counts.planned+' prospective positions · '+report.activeCases+' current real records.</p>'+report.queue.filter(t=>['due','next'].includes(t.bucket)).slice(0,4).map(t=>'<div><span>'+e(t.owner+' · '+t.label)+'</span><small>'+e(t.due?formatDate(t.due):'Next action')+'</small></div>').join('')+navigation('rw-preparation-section','Open preparation board')+'</div>';
 };
 async function refresh(message=''){
  if(!active())return;root.innerHTML='<p class="rw-note" role="status">Loading preparation evidence…</p>';
  if(glance)glance.innerHTML='<p class="rw-note">Checking preparation and follow-ups…</p>';
  try{const evidence=await rpc(state.client,'research_admin_preparation_dashboard');if(!active())return;report=preparationBoard(state,evidence);draw(message);}
  catch(err){if(active()){root.innerHTML='<p role="alert" class="rw-note">Preparation evidence unavailable. No readiness determination was made.</p><button type="button" class="quiet" data-prep-refresh>Retry</button>';if(glance)glance.innerHTML='<p class="rw-note">Preparation evidence unavailable.</p>'+navigation('rw-preparation-section','Review preparation board');}}
 }
 attachControls(root,state,{active,readTasks:()=>report?taskList(report):[],readToday:()=>report?.today,refresh,onFilter:v=>{filter=v;draw();}});
 void refresh();
}
export function mountPreparationCase(root,state,caseId){
 if(!root||!caseId)return;
 const token=Symbol();root._prepToken=token;let report=null,today=null;
 const active=()=>root._prepToken===token&&activeSession(state)&&state.caseOperations?.id===caseId&&!document.getElementById('detail-view')?.hidden;
 const render=(message='')=>{
  if(!active()||!report)return;
  const items=report.all.filter(t=>t.kind==='logistics'||(!t.done&&t.due));
  root.innerHTML=(message?'<p class="pr-message" role="status">'+e(message)+'</p>':'')+'<div class="pr-header"><div><h3>Contact, readiness logistics &amp; follow-ups</h3><p>Formal evidence is recorded in the existing checklist above. '+report.formalDone+'/'+report.formalTotal+' formal evidence items recorded.</p></div><button type="button" class="quiet" data-prep-refresh>Refresh</button></div>'+taskGroups(items,{compact:true})+navigation('rw-preparation-section','Full preparation board and all reminders')+'<dialog class="pr-dialog" data-prep-dialog aria-label="Record participant follow-up"></dialog>';
 };
 async function refresh(message=''){
  if(!active())return;root.innerHTML='<p class="rw-note">Loading follow-ups…</p>';
  try{const data=await rpc(state.client,'research_admin_preparation_dashboard');if(!active())return;const ref=data.real_cases.find(r=>r.case_id===caseId);
   if(!ref){root.innerHTML='<p class="rw-note">Preparation tracking is available for current real research records, not QA or archived cases.</p>';return;}
   const plan=data.plan_targets.filter(p=>Number(p.tier)===Number(ref.tier)&&p.teacher_initials===ref.teacher_initials);
   today=data.today;report=casePreparation(state.caseOperations,ref,latestEvents(data.events),plan.length===1?plan[0]:null,today);render(message);
  }catch{if(active())root.innerHTML='<p role="alert" class="rw-note">Follow-up evidence unavailable.</p><button type="button" class="quiet" data-prep-refresh>Retry</button>';}
 }
 attachControls(root,state,{active,readTasks:()=>report?[...report.all,...report.later]:[],readToday:()=>today,refresh});
 void refresh();
}
