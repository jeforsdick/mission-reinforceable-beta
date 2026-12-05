// Compact dyad checklist. Buttons lead to the actual record or existing follow-up editor.
import {buildDyadChecklists} from './dyad-checklist-model.mjs?v=20261205-checklist2';
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const id=t=>[t.scope,t.scopeKey,t.key].join('|');
const fmt=d=>d?new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z')):'';
const nav=(page,label)=>'<a class="dc-action" href="#'+e(page)+'" data-rw-nav="'+e(page)+'">'+e(label)+'</a>';
function row(item,card){
 const task=item.task;
 let action='';
 if(!card.actual&&item.key==='study_record')action=nav('intake-queue-section','Intake');
 else if(card.actual&&item.stage){
  const edit=item.done?'Review':item.tab==='game-creation'?'Open game':item.formal?'Record':'Open';
  action='<button type="button" class="dc-action" data-rw-case="'+e(card.record.c.id)+'" data-rw-tab="'+e(item.tab)+'" data-rw-stage="'+e(item.stage)+'"'+(item.focus?' data-rw-focus="'+e(item.focus)+'"':'')+'>'+edit+'</button>';
 }else if(task){
  action='<button type="button" class="dc-action" data-prep-edit="'+e(id(task))+'">'+(item.done?'Update':item.key===task.key||['contact','eligibility','observation_time'].includes(item.key)?'Update':'Follow-up')+'</button>';
 }else if(item.page&&!card.actual&&item.key==='study_record')action=nav(item.page,'Intake');
 const mark=item.done?'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8l3 3 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>':'';
 const meta=[item.status==='N/A'?'N/A':null,item.date?fmt(item.date):item.status,item.detail].filter(Boolean).join(' · ');
 const label='<strong>'+e(item.label)+'</strong><small>'+e(meta)+'</small>';
 const body=item.children?'<details class="dc-sublist"><summary>'+label+'</summary><ul>'+item.children.map(x=>row(x,card)).join('')+'</ul></details>':label;
 return '<li class="dc-row'+(item.done?' dc-done':'')+'" data-dc-key="'+e(item.key)+'"><span class="dc-check" role="img" aria-label="'+(item.done?'Complete':'Not complete')+'">'+mark+'</span><div class="dc-label">'+body+'</div>'+action+'</li>';
}
function cardMarkup(card,open){
 const header=card.title;
 return '<details class="dc-card" data-dyad-checklist="'+e(card.key)+'" '+(open?'open':'')+'><summary><div class="dc-card-title"><strong>'+e(header)+'</strong><small>'+e([card.school,card.status].filter(Boolean).join(' · '))+'</small></div><div class="dc-count"><strong>'+card.done+' / '+card.total+'</strong><small>completed</small></div></summary><div class="dc-card-body">'+
 '<div class="dc-card-tools">'+(card.actual?'<button type="button" class="quiet" data-rw-case="'+e(card.record.c.id)+'" data-rw-tab="operations" data-rw-stage="overview">Open participant record</button>':nav('intake-queue-section','Open intake queue'))+(card.prospect?nav('calendar','Calendar'):'')+'</div>'+
 (!card.actual?'<p class="dc-note">Create the participant record to record consent and measures. Follow-ups do not mark permission complete.</p>':'')+
 '<div class="dc-groups">'+card.groups.map(g=>'<section class="dc-group"><h3>'+e(g.title)+'</h3><ul>'+g.items.map(item=>row(item,card)).join('')+'</ul></section>').join('')+'</div></div></details>';
}
export function dyadChecklistMarkup(report,state,{openKeys=null}={}){
 const cards=buildDyadChecklists(report,state);
 return '<div class="dc-head"><h2>Dyad checklists</h2><button type="button" class="quiet" data-prep-refresh>Refresh</button></div>'+
 (cards.length?'<div class="dc-list">'+cards.map((c,i)=>cardMarkup(c,openKeys?openKeys.has(c.key):i===0)).join('')+'</div>':'<p>No dyads or participant records.</p>')+
 (report.unmatchedLoaded?'<p role="alert" class="rw-note">'+report.unmatchedLoaded+' record(s) could not be loaded. Refresh and review.</p>':'');
}
export function dyadGlanceMarkup(report,state){
 const cards=buildDyadChecklists(report,state);
 return '<div class="dc-glance">'+(cards.length?cards.map(c=>'<div><strong>'+e(c.title)+'</strong><span>'+e(c.status)+'</span><small>'+c.done+'/'+c.total+' complete</small></div>').join(''):'<p>No dyads recorded.</p>')+'</div>'+nav('rw-preparation-section','Open dyad checklists');
}
