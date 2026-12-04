// Shared UI for procedural fidelity reliability. Browser controls never compute authoritative agreement.
import {COMPONENTS,weekStart} from '../research-admin/procedural-fidelity.mjs';
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const statusLabel={yes:'Yes',no:'No',na:'N/A'};
const groupLabels={daily_prompt:'Daily prompt delivery',mission_availability:'Mission availability',functional_access:'Functional access',weekly_usage_summary:'Weekly usage summary',qualtrics_weekly_report:'Weekly teacher report'};
const factLabels={recorded:'Record exists',status:'System event status',attempt_count:'Attempts',last_attempt_at:'Last attempt',provider_message_id_present:'Provider message reference exists',case_active:'Case active at capture',participant_active:'Participant active at capture',protected_content_present:'Published content present at capture',protected_content_version:'Published content version',auth_user_linked:'Teacher account linked at capture',active_teacher_profile:'Teacher profile active at capture',non_qa_session_count:'Non-QA gameplay sessions on date',link_issued_at:'Report link issued',completed_at:'Report completion recorded',qa_mode:'QA mode',week_start:'Week start',week_end:'Week end'};
const value=v=>v===null?'Not recorded':v===true?'Yes':v===false?'No':String(v);
const fmt=v=>v===null||v===undefined?'—':Number(v).toFixed(2).replace(/\.00$/,'')+'%';
const option=(v,label)=>'<option value="'+e(v)+'">'+e(label)+'</option>';
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
export function rankedDeliveryCandidates(candidates=[],assignments=[]){
 const live=assignments.filter(x=>!x.cancelled_at&&x.current&&x.eligible);
 const count=(c,scope=false)=>live.filter(a=>a.case_id===c.case_id&&(!scope||a.scope===c.scope)).length;
 const week=c=>weekStart(c.date);
 const inWeek=c=>live.filter(a=>a.case_id===c.case_id&&week(a)===week(c)).length;
 return [...candidates].sort((a,b)=>count(a)-count(b)||inWeek(a)-inWeek(b)||count(a,true)-count(b,true)||a.date.localeCompare(b.date)||a.study_id.localeCompare(b.study_id));
}
function factsMarkup(evidence){
 return Object.entries(groupLabels).filter(([k])=>Object.hasOwn(evidence||{},k)).map(([k,label])=>{
  const pairs=Object.entries(evidence[k]||{}).filter(([key,v])=>Object.hasOwn(factLabels,key)&&(v===null||['boolean','number','string'].includes(typeof v)));
  return '<section class="dr-facts"><h4>'+e(label)+'</h4>'+(pairs.length?'<dl>'+pairs.map(([key,v])=>'<div><dt>'+e(factLabels[key])+'</dt><dd>'+e(value(v))+'</dd></div>').join('')+'</dl>':'<p>No recorded system facts in this snapshot.</p>')+'</section>';
 }).join('');
}
export function reviewerMarkup(result){
 if(!result?.authorized)return '<p class="dr-note">Independent delivery-review access has not been authorized. Classroom observer clearance alone does not grant this access.</p>';
 const tasks=Array.isArray(result.tasks)?result.tasks:[];
 return '<p class="dr-note">Score the assigned delivery checklist independently. Your scores lock on submission. Primary scores, notes and agreement results are not shown here.</p>'+
 (tasks.length?tasks.map(t=>{
  const scope=t.scope==='daily'?'Daily delivery':'Weekly delivery',done=t.status==='submitted',pending=t.status==='pending',components=COMPONENTS[t.scope]||[];
  return '<details class="dr-task" '+(pending?'open':'')+'><summary><strong>'+e(t.study_id+' · '+scope+' · '+t.date)+'</strong><span>'+e(done?'Submitted':pending?'Needs independent scoring':'Primary review changed · contact coordinator')+'</span></summary>'+
  (pending?'<div class="dr-task-body"><p class="dr-note">Saved system facts captured '+e(t.captured_at||'at primary review')+'. Availability/account facts describe the capture time, not proof of historical availability. If evidence is insufficient, leave the review pending and ask the investigator for neutral corroborating evidence. Do not guess or use N/A to mean unknown.</p><div class="dr-facts-grid">'+factsMarkup(t.evidence)+'</div><form data-dr-submit class="dr-form"><input type="hidden" name="assignment_id" value="'+e(t.id)+'">'+components.map(([key,label,help])=>'<fieldset><legend>'+e(label)+'</legend><p class="dr-note">'+e(help)+'</p><div class="dr-radios">'+[['yes','Yes'],['no','No'],['na','N/A']].map(([v,l])=>'<label><input type="radio" name="'+e(key)+'" value="'+v+'" required> '+l+'</label>').join('')+'</div><label>Reason / evidence note (required for No or N/A)<textarea name="note_'+e(key)+'" maxlength="700"></textarea></label></fieldset>').join('')+'<label class="dr-check"><input type="checkbox" name="independent" required> I scored this checklist independently, without viewing or discussing the primary reviewer’s ratings.</label><button class="dr-button" type="submit">Submit and lock independent scores</button><p class="dr-note" role="status" data-dr-feedback></p></form></div>':'<p class="dr-note">'+(done?'Submitted '+e(t.submitted_at||'')+'. The original independent scores are preserved.':'The primary record was revised or is no longer eligible. Contact the investigator for a new assignment.')+'</p>')+'</details>';
 }).join(''):'<p class="dr-note">No delivery reliability assignments yet.</p>');
}
export function adminMarkup(result){
 const reviewers=result.reviewers||[],assignments=result.assignments||[],candidates=rankedDeliveryCandidates(result.candidates||[],assignments);
 const ready=reviewers.filter(r=>r.authorized&&r.account_ready);
 const pending=assignments.filter(a=>!a.cancelled_at&&!a.submitted_at&&a.eligible),completed=assignments.filter(a=>!a.cancelled_at&&a.submitted_at&&a.eligible);
 const allAgrees=completed.reduce((n,a)=>n+Number(a.agreements||0),0),allItems=completed.reduce((n,a)=>n+Number(a.agreements||0)+Number(a.disagreements||0),0),bothNA=completed.reduce((n,a)=>n+Number(a.both_na||0),0);
 return '<div class="dr-head"><div><p class="dr-note">Independent delivery fidelity · distinct from classroom IOA</p><h2>Independent reviewer assignments</h2></div><button type="button" class="dr-button dr-outline" data-dr-refresh>Refresh</button></div>'+
 '<div class="dr-metrics">'+[['Authorized reviewers',ready.length],['Pending current reviews',pending.length],['Completed eligible pairs',completed.length],['Pooled exact agreement',allItems?fmt(100*allAgrees/allItems):'—']].map(([l,v])=>'<div><small>'+e(l)+'</small><strong>'+e(v)+'</strong></div>').join('')+'</div>'+
 '<p class="dr-note">Sample at least 20% of eligible delivery records across teachers and periods. Exact categorical agreement counts matching Yes, No or N/A; the supplemental applicable-only agreement excludes mutual N/A. N/A versus Yes/No is disagreement. Pooled exact: '+allAgrees+'/'+allItems+' items; '+bothNA+' mutual N/A. This scoring convention needs investigator approval.</p>'+
 '<details class="dr-task"><summary><strong>Reviewer authorization and training</strong><span>'+ready.length+' authorized</span></summary><div class="dr-task-body"><p class="dr-note">Use a separately authenticated, observer-only account. Before authorizing, confirm the reviewer is approved research personnel and trained to use this specific delivery checklist. Classroom training alone is insufficient.</p>'+
 (reviewers.length?reviewers.map(r=>'<form class="dr-form dr-auth" data-dr-authorize><input type="hidden" name="observer_id" value="'+e(r.observer_id)+'"><input type="hidden" name="enabled" value="'+String(!r.authorized)+'"><div><strong>'+e(r.label)+'</strong><p class="dr-note">'+(r.authorized?'Authorized · trained '+e(r.training_date):r.account_ready?'Not authorized':'Observer-only account unavailable or revoked')+'</p></div>'+(!r.authorized&&r.account_ready?'<label>Checklist training date<input type="date" name="training_date" max="'+today()+'" required></label><label class="dr-check"><input type="checkbox" name="training_confirmed" required> Research authorization and checklist training verified.</label>':'')+(r.authorized||r.account_ready?'<label>Decision note<textarea name="note" maxlength="700" required></textarea></label><button class="dr-button dr-outline" type="submit">'+(r.authorized?'Revoke access':'Authorize independent reviews')+'</button>':'')+'</form>').join(''):'<p class="dr-note">No linked observer-only accounts are available.</p>')+'</div></details>'+
 '<details class="dr-task" open><summary><strong>Assign a sampled review</strong><span>'+candidates.length+' eligible primary records</span></summary><div class="dr-task-body"><p class="dr-note">Candidates are ordered to favor underrepresented participants, weeks and checklist scopes. Review the distribution yourself; this is guidance, not random sampling. Assign a saved primary review only after confirming the evidence is sufficient for independent scoring.</p>'+
 (ready.length&&candidates.length?'<form class="dr-form" data-dr-assign><label>Delivery record<select name="review_id" required><option value="">Choose a completed period</option>'+candidates.map(c=>option(c.id,c.study_id+' · '+(c.scope==='weekly'?'Week of ':'')+c.date+' · '+c.scope)).join('')+'</select></label><label>Independent reviewer<select name="observer_id" required><option value="">Choose reviewer</option>'+ready.map(r=>option(r.observer_id,r.label)).join('')+'</select></label><label>Sampling rationale<textarea name="reason" required maxlength="700" placeholder="Explain how this period supports representative coverage."></textarea></label><label class="dr-check"><input type="checkbox" name="evidence_reviewed" required> I verified the saved evidence is adequate for independent scoring and did not disclose primary ratings.</label><button type="submit" class="dr-button">Assign independent review</button></form>':'<p class="dr-note">'+(!ready.length?'Authorize an eligible trained reviewer first. ':'')+(!candidates.length?'No eligible, completed intervention-period primary reviews are awaiting assignment.':'')+'</p>')+'</div></details>'+
 '<details class="dr-task" open><summary><strong>Assignment and agreement history</strong><span>'+assignments.length+' records</span></summary><div class="dr-task-body">'+(assignments.length?assignments.map(a=>{
  const state=a.cancelled_at?'Cancelled':!a.current?'Superseded primary revision':!a.eligible?'No longer eligible':a.submitted_at?'Independent review complete':!a.reviewer_authorized?'Reviewer access unavailable':'Awaiting independent scoring';
  return '<article class="dr-history"><div class="dr-head"><div><strong>'+e(a.study_id+' · '+a.scope+' · '+a.date)+'</strong><p class="dr-note">'+e(a.reviewer)+' · '+e(state)+'</p></div><strong>'+fmt(a.agreement_percent)+'</strong></div><p class="dr-note">Sampling rationale: '+e(a.sample_reason)+'</p>'+(a.submitted_at?'<p>'+outcome(a)+'</p><details><summary>Compare locked ratings</summary><table class="dr-table"><thead><tr><th>Component</th><th>Primary</th><th>Independent</th></tr></thead><tbody>'+(COMPONENTS[a.scope]||[]).map(([k,label])=>'<tr><td>'+e(label)+'</td><td>'+e(statusLabel[a.primary_components?.[k]?.status]||'—')+'</td><td>'+e(statusLabel[a.secondary_components?.[k]?.status]||'—')+'</td></tr>').join('')+'</tbody></table></details>':!a.cancelled_at?'<form data-dr-cancel class="dr-form"><input type="hidden" name="assignment_id" value="'+e(a.id)+'"><label>Cancellation rationale<input name="note" maxlength="700" required></label><button class="dr-button dr-outline" type="submit">Cancel pending assignment</button></form>':'<p class="dr-note">'+e(a.cancellation_reason)+'</p>')+'</article>';
 }).join(''):'<p class="dr-note">No independent reviews assigned yet.</p>')+'</div></details>';
}
function outcome(a){return e(a.agreements)+' agreements / '+e(Number(a.agreements)+Number(a.disagreements))+' items · '+e(a.both_na)+' mutual N/A · excluding mutual N/A: '+fmt(a.comparable_agreement_percent)+'. Original primary revision and secondary record remain locked.';}
async function rpc(client,name,args={}){const r=await client.rpc(name,args);if(r.error)throw Error(r.error.message||'Request failed');return r.data;}
export function mountDeliveryReviewer(root,client){
 if(!root)return;
 const token=Symbol();root._drToken=token;let data=null,busy=false;
 const active=()=>root._drToken===token&&!document.getElementById('portal-view')?.hidden;
 async function refresh(){if(!active())return;root.innerHTML='<p class="dr-note">Checking delivery review assignments…</p>';try{data=await rpc(client,'research_observer_delivery_tasks');if(active())root.innerHTML=reviewerMarkup(data)+'<button type="button" class="dr-button dr-outline" data-dr-refresh>Refresh assignments</button>';}catch{if(active())root.innerHTML='<p class="dr-note" role="alert">Delivery assignments unavailable.</p><button class="dr-button dr-outline" type="button" data-dr-refresh>Retry</button>';}}
 root.onclick=ev=>{if(ev.target.closest('[data-dr-refresh]')&&!busy)void refresh();};
 root.onsubmit=async ev=>{
  if(!ev.target.matches('[data-dr-submit]'))return;ev.preventDefault();if(!active()||busy)return;
  const form=ev.target,f=new FormData(form),t=data?.tasks?.find(x=>x.id===f.get('assignment_id')&&x.status==='pending');if(!t)return;
  const payload={};for(const [key] of COMPONENTS[t.scope]||[]){const status=f.get(key),note=String(f.get('note_'+key)||'').trim();if(!['yes','no','na'].includes(status)||(['no','na'].includes(status)&&!note)){form.querySelector('[data-dr-feedback]').textContent='Complete each rating and explain all No / N/A choices.';return;}payload[key]={status,note:note||null};}
  if(!f.has('independent')||!window.confirm('Submit and lock your independently scored checklist?'))return;
  busy=true;const btn=form.querySelector('[type=submit]');btn.disabled=true;
  try{await rpc(client,'research_observer_submit_delivery_review',{target_assignment_id:t.id,submitted_components:payload,independent_attestation:true});await refresh();}catch(err){if(active())form.querySelector('[data-dr-feedback]').textContent=err.message;btn.disabled=false;}finally{busy=false;}
 };
 void refresh();
}
export function mountDeliveryAdmin(root,client,{isActive=()=>true,onUpdate=()=>{}}={}){
 if(!root)return;
 const token=Symbol();root._drToken=token;let busy=false;
 const active=()=>root._drToken===token&&isActive();
 async function refresh(message=''){if(!active())return;root.innerHTML='<p class="dr-note">Loading independent reliability records…</p>';try{const result=await rpc(client,'research_admin_delivery_reliability_dashboard');if(active())root.innerHTML=(message?'<p role="status" class="dr-note">'+e(message)+'</p>':'')+adminMarkup(result);}catch{if(active())root.innerHTML='<p role="alert">Independent reliability records unavailable. No coverage determination has been made.</p><button class="dr-button dr-outline" type="button" data-dr-refresh>Retry</button>';}}
 root.onclick=ev=>{if(ev.target.closest('[data-dr-refresh]')&&!busy)void refresh();};
 root.onsubmit=async ev=>{
  const form=ev.target;if(!form.matches('[data-dr-authorize],[data-dr-assign],[data-dr-cancel]'))return;
  ev.preventDefault();if(!active()||busy)return;
  const f=new FormData(form);let name,args,success;
  if(form.matches('[data-dr-authorize]')){
   const enabled=f.get('enabled')==='true';if(enabled&&!f.has('training_confirmed'))return;
   name='research_admin_delivery_authorize';args={target_observer_id:f.get('observer_id'),target_enabled:enabled,target_training_date:enabled?f.get('training_date'):null,target_note:f.get('note')};success=enabled?'Reviewer authorization recorded.':'Reviewer access revoked; previous scores preserved.';
  }else if(form.matches('[data-dr-assign]')){
   if(!f.has('evidence_reviewed'))return;name='research_admin_delivery_assign';args={target_primary_review_id:f.get('review_id'),target_observer_id:f.get('observer_id'),target_sample_reason:f.get('reason'),evidence_reviewed:true};success='Independent review assigned. It will appear in the reviewer portal.';
  }else{name='research_admin_delivery_cancel';args={target_assignment_id:f.get('assignment_id'),target_note:f.get('note')};success='Pending assignment cancelled; history preserved.';}
  if(!window.confirm('Record this research decision?'))return;
  busy=true;const btn=form.querySelector('[type=submit]');btn.disabled=true;
  try{await rpc(client,name,args);await refresh(success);if(active())onUpdate();}catch(err){if(active()){const p=document.createElement('p');p.setAttribute('role','alert');p.textContent=err.message;form.appendChild(p);btn.disabled=false;}}finally{busy=false;}
 };
 void refresh();
}
