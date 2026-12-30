// Authenticated Research Admin follow-up board. All mutations require an explicit reviewed action.
import {preparationBoard,casePreparation,latestEvents} from './preparation-model.mjs?v=20261205-fourweeks1';
import {dyadChecklistMarkup,dyadGlanceMarkup,trackerCards} from './dyad-checklist-ui.mjs?v=20261230-sync1';
import {saveTrackerCheck} from './dyad-tracker-storage.mjs?v=20261205-checkbox1';
import {participantLabel} from './research-workspace-model.mjs?v=20261205-fourweeks1';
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
export function preparationMarkup(report,state,options={}){
 return dyadChecklistMarkup(report,state,typeof options==='object'?options:{})+
 '<details class="pr-history"><summary>Study-wide preparation</summary>'+taskGroups(report.study)+'</details>'+
 '<details class="pr-history"><summary>Follow-up history ('+report.events.length+')</summary>'+(report.events.length?'<div class="rw-table-scroll"><table class="rw-table"><thead><tr><th>Dyad / scope</th><th>Task</th><th>Status</th><th>Date</th><th>Follow-up</th><th>Note</th></tr></thead><tbody>'+report.events.map(x=>'<tr><td>'+e(historyOwner(x,report,state))+'</td><td>'+e(x.task_key.replaceAll('_',' '))+'</td><td>'+e(x.status)+'</td><td>'+e(x.event_date)+'</td><td>'+e(x.due_date||'—')+'</td><td>'+e(x.note)+'</td></tr>').join('')+'</tbody></table></div>':'<p>No follow-ups recorded.</p>')+'</details>';
}
function historyOwner(x,report,state){
 if(x.scope==='study')return 'Study-wide';
 if(x.scope==='plan')return report.prospects.find(p=>p.plan.scope_key===x.scope_key)?.owner||'Prior planner identity';
 const r=report.reports.find(r=>r.c.id===x.scope_key);return r?participantLabel(r.c,state):'Prior research record';
}
function editMarkup(t,today){
 const isEvidence=t.kind==='evidence',contact=t.key==='teacher_contact';
 const choices=isEvidence?[['scheduled','Set or change follow-up date'],['clear','Clear follow-up reminder']]:contact?[['pending','Needs initial contact / follow-up'],['waiting','Contacted · awaiting reply'],['complete','Reply received'],['closed','Close outreach · not pursuing / review']]:[['pending','Not complete'],['waiting','Waiting / follow-up'],['complete','Complete'],['closed','Close logistics action · review']];
 const selected=isEvidence?t.event?.status==='scheduled'?'scheduled':'scheduled':choices.some(([k])=>k===t.event?.status)?t.event.status:'pending';
 return '<form data-prep-form class="pr-edit-form"><h3>'+e(t.label)+'</h3><p class="pr-help">'+e(t.help)+'</p><p class="pr-help">'+(isEvidence?'Changing the reminder does not change the recorded status.':'Use non-identifying notes.')+'</p>'+
 '<label>Action<select name="status" required>'+opts(choices,selected)+'</select></label><label>Actual action date<input type="date" name="event_date" max="'+e(today)+'" value="'+e(today)+'" required></label>'+
 '<label data-prep-due>Next follow-up date<input type="date" name="due_date" value="'+e(t.due||'')+'"></label><label>Brief non-identifying note<textarea name="note" maxlength="700" required placeholder="Document the contact or follow-up decision."></textarea></label>'+
 '<div data-prep-feedback role="alert"></div><div class="pr-edit-buttons"><button type="button" class="quiet" data-prep-close>Cancel</button><button class="primary" type="submit">Save</button></div></form>';
}
function updateDue(form){
 const status=form.elements.status.value,input=form.elements.due_date,wrap=form.querySelector('[data-prep-due]'),allowed=['pending','waiting','scheduled'].includes(status);
 wrap.hidden=!allowed;input.disabled=!allowed;input.required=['waiting','scheduled'].includes(status);if(!allowed)input.value='';
}
async function rpc(client,name,args={}){const r=await client.rpc(name,args);if(r.error)throw Error(r.error.message||'Preparation evidence unavailable');return r.data;}
function taskList(report){return [...report.study,...report.prospects.flatMap(p=>p.tasks),...report.reports.flatMap(r=>[...r.all,...r.later])];}
function attachControls(root,state,{active,readTasks,readToday,refresh,onFilter,onCheck}){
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
  if(ev.target.matches('[data-dyad-check]')){onCheck?.(ev.target);return;}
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
   root.querySelector('[data-prep-dialog]')?.close();editing=null;await refresh('Follow-up saved.');
  }catch(err){if(active()){feedback.textContent=err.message;submit.disabled=false;}}finally{busy=false;}
 };
}
export function mountPreparationBoard(root,glance,state){
 if(!root)return;
 const token=Symbol();root._prepToken=token;let report=null,openKeys=null,saves=0,saveTail=Promise.resolve(),saveError='';
 const rememberOpen=()=>{if(root.querySelectorAll&&root.querySelector('[data-dyad-checklist]'))openKeys=new Set([...root.querySelectorAll('[data-dyad-checklist][open]')].map(x=>x.dataset.dyadChecklist));};
 const active=()=>root._prepToken===token&&activeSession(state);
 const draw=(message='')=>{
  if(!active()||!report)return;
  root.innerHTML=(message?'<p class="pr-message" role="status">'+e(message)+'</p>':'')+preparationMarkup(report,state,{openKeys})+'<dialog class="pr-dialog" data-prep-dialog aria-label="Record preparation follow-up"></dialog>';
  if(glance)glance.innerHTML=dyadGlanceMarkup(report,state);
 };
 async function refresh(message=''){
  if(!active()||saves)return;rememberOpen();root.innerHTML='<p class="rw-note" role="status">Loading checklists…</p>';
  if(glance)glance.innerHTML='<p class="rw-note">Checking preparation and follow-ups…</p>';
  try{
   const [evidence,ops]=await Promise.all([rpc(state.client,'research_admin_preparation_dashboard'),report?rpc(state.client,'research_admin_operations_dashboard'):null]);
   if(!active())return;
   if(ops){if(!Array.isArray(ops.study_wide_tasks))throw Error('Unable to load saved checkboxes.');state.operations.study_wide_tasks=ops.study_wide_tasks;for(const c of state.operations.cases||[]){const fresh=ops.cases.find(x=>x.id===c.id);if(fresh)Object.assign(c,{checklist:fresh.checklist,measures:fresh.measures,checklist_history:fresh.checklist_history,measure_history:fresh.measure_history});}}
   report=preparationBoard(state,evidence);draw(message);
  }
  catch(err){if(active()){root.innerHTML='<p role="alert" class="rw-note">Preparation unavailable. Refresh to retry.</p><button type="button" class="quiet" data-prep-refresh>Retry</button>';if(glance)glance.innerHTML='<p class="rw-note">Preparation evidence unavailable.</p>'+navigation('rw-preparation-section','Review preparation board');}}
 }
 function onCheck(input){
  if(!active()||!report)return;
  const card=trackerCards(report,state).find(c=>c.key===input.dataset.dcCard);
  const item=card?.groups.flatMap(g=>g.items).find(t=>t.key===input.dataset.dcKey);
  if(!card?.scope||!item)return;
  const checked=input.checked;
  let date=report.today;
  if(item.formal){
   if(item.locked){input.checked=item.checked;return;}
   if(item.measure||checked){
    date=window.prompt(card.title+' · '+item.label+'\n'+(item.measure?'Enter the actual completion date':'Record complete as of this status date')+' (YYYY-MM-DD). This saves directly to the study record.',item.measure?'':report.today);
    if(!date||!/^\d{4}-\d\d-\d\d$/.test(date)||date>report.today){input.checked=item.checked;if(date!==null)window.alert('Enter a valid date through today. Nothing saved.');return;}
   }else if(!window.confirm(card.title+' · '+item.label+'\nRecord as pending today? The previous entry stays in history.')){input.checked=item.checked;return;}
  }
  if(!saves)saveError='';
  saves++;input.disabled=true;
  const status=root.querySelector('[data-dc-save-status]');if(status)status.textContent='Saving…';
  saveTail=saveTail.catch(()=>{}).then(async()=>{
   if(!active())return;
   try{
    if(item.formal){
     const row=await rpc(state.client,item.measure?'research_admin_record_measure':'research_admin_record_checklist_status',{
      target_case_id:item.caseId,target_status:checked?'complete':'pending',target_brief_note:'Recorded from Dyad checklists',
      ...(item.measure?{target_measure_key:item.key,target_completed_on:date}:{target_item_key:item.key,target_status_date:date})
     });
     const list=item.measure?'measures':'checklist',key=item.measure?'measure_key':'item_key';
     if(active())for(const c of new Set([card.record.c,state.operations.cases.find(c=>c.id===item.caseId)])){
      if(c)c[list]=[...(c[list]||[]).filter(x=>x[key]!==item.key),row];
     }
     return;
    }
    const rows=await saveTrackerCheck(state.client,{scope:card.scope,key:item.key,title:(card.position?'Dyad '+card.position:'Dyad')+': '+item.label,checked});
    if(active())state.operations.study_wide_tasks=rows;
   }catch(err){if(active())saveError=err.message||'Could not save. Try again.';}
  }).finally(()=>{
   saves--;
   if(!active())return;
   input.disabled=false;
   if(!saves){if(item.formal&&!saveError)void refresh('Study record saved.');else{rememberOpen();draw(saveError||'Saved');}}
  });
 }
 attachControls(root,state,{active,readTasks:()=>report?taskList(report):[],readToday:()=>report?.today,refresh,onCheck});
 void refresh();
}
export function mountPreparationCase(root,state,caseId){
 if(!root||!caseId)return;
 const token=Symbol();root._prepToken=token;let report=null,today=null;
 const active=()=>root._prepToken===token&&activeSession(state)&&state.caseOperations?.id===caseId&&!document.getElementById('detail-view')?.hidden;
 const render=(message='')=>{
  if(!active()||!report)return;
  const items=report.all.filter(t=>t.kind==='logistics'||(!t.done&&t.due));
  root.innerHTML=(message?'<p class="pr-message" role="status">'+e(message)+'</p>':'')+'<div class="pr-header"><div><h3>Preparation &amp; follow-ups</h3><p>Checklist: '+report.formalDone+'/'+report.formalTotal+' formal evidence items recorded.</p></div><button type="button" class="quiet" data-prep-refresh>Refresh</button></div>'+taskGroups(items,{compact:true})+navigation('rw-preparation-section','Full preparation board and all reminders')+'<dialog class="pr-dialog" data-prep-dialog aria-label="Record participant follow-up"></dialog>';
 };
 async function refresh(message=''){
  if(!active())return;root.innerHTML='<p class="rw-note">Loading follow-ups…</p>';
  try{const data=await rpc(state.client,'research_admin_preparation_dashboard');if(!active())return;const ref=data.real_cases.find(r=>r.case_id===caseId);
   if(!ref){root.innerHTML='<p class="rw-note">Current participants only.</p>';return;}
   const plan=data.plan_targets.filter(p=>Number(p.tier)===Number(ref.tier)&&p.teacher_initials===ref.teacher_initials);
   today=data.today;report=casePreparation(state.caseOperations,ref,latestEvents(data.events),plan.length===1?plan[0]:null,today);render(message);
  }catch{if(active())root.innerHTML='<p role="alert" class="rw-note">Follow-up evidence unavailable.</p><button type="button" class="quiet" data-prep-refresh>Retry</button>';}
 }
 attachControls(root,state,{active,readTasks:()=>report?[...report.all,...report.later]:[],readToday:()=>today,refresh});
 void refresh();
}
