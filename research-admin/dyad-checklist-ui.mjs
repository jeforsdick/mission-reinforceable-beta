// Simple click-to-save checklist for each dyad.
import {buildDyadChecklists} from './dyad-checklist-model.mjs?v=20261205-checklist2';
import {trackerScope,savedTrackerCheck} from './dyad-tracker-storage.mjs?v=20261205-checkbox1';
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nav=(page,label)=>'<a class="dc-action" href="#'+e(page)+'" data-rw-nav="'+e(page)+'">'+e(label)+'</a>';
// Short checklist labels. Detailed measurement, research and launch tools remain in the case record.
const sections=[
 ['Enrollment',[
  ['contact','Contact teacher'],['eligibility','Confirm eligibility'],['study_record','Create participant record'],
  ['teacher_consent','Teacher consent'],['parent_permission','Parent/guardian permission'],['student_assent','Student assent'],['tses_pre','TSES Pre']]],
 ['Before baseline',[
  ['bsp_technical_review','BIP/BSP received and reviewed'],['safety_screen','Safety review'],['measurement_setup','Observation setup'],['fidelity_ready','Fidelity checklist'],['observers_ready','Observers ready'],['baseline_orientation','Baseline orientation']]],
 ['Intervention',[
  ['baseline_minimum','Baseline observation minimum'],['game_created','Game created and published'],['resource_map','Resource Map'],['game_review','Game reviewed and tested'],['teacher_account','Teacher account ready'],['intervention_orientation','MR orientation'],['intervention_start','Begin intervention']]],
 ['Follow-up',[
  ['withdraw_mr','Intervention complete / MR withdrawn'],['tses_post','TSES Post'],['urp_ir','URP-IR'],['teacher_interview','Teacher interview'],['maintenance_probes','Maintenance observations'],['closeout','Close case']]]
];
export function trackerCards(report,state){
 const tasks=state?.operations?.study_wide_tasks||[];
 return buildDyadChecklists(report,state).map(card=>{
  const scope=trackerScope(card);
  const derived=new Map(card.groups.flatMap(g=>g.items).map(t=>[t.key,t]));
  const groups=sections.map(([title,items])=>({title,items:items.map(([key,label])=>{
   const base=derived.get(key),saved=scope?savedTrackerCheck(tasks,scope,key):null;
   return {key,label,checked:saved===null?base?.done===true:saved,scope};
  })}));
  const items=groups.flatMap(g=>g.items);
  return {...card,scope,groups,done:items.filter(t=>t.checked).length,total:items.length};
 });
}
function row(item,card){
 return '<label class="dc-click-row"><input type="checkbox" data-dyad-check data-dc-card="'+e(card.key)+'" data-dc-key="'+e(item.key)+'"'+(item.checked?' checked':'')+(!card.scope?' disabled':'')+'><span>'+e(item.label)+'</span></label>';
}
function cardMarkup(card,open){
 return '<details class="dc-card" data-dyad-checklist="'+e(card.key)+'" '+(open?'open':'')+'><summary><div class="dc-card-title"><strong>'+e(card.title)+'</strong><small>'+e([card.school,card.status].filter(Boolean).join(' · '))+'</small></div><div class="dc-count"><strong data-dc-count>'+card.done+' / '+card.total+'</strong><small>completed</small></div></summary><div class="dc-card-body">'+
 '<div class="dc-card-tools">'+(card.actual?'<button type="button" class="quiet" data-rw-case="'+e(card.record.c.id)+'" data-rw-tab="operations" data-rw-stage="overview">Open participant record</button>':nav('intake-queue-section','Open intake queue'))+'</div>'+
 '<div class="dc-groups">'+card.groups.map(g=>'<section class="dc-group"><h3>'+e(g.title)+'</h3><div class="dc-click-list">'+g.items.map(item=>row(item,card)).join('')+'</div></section>').join('')+'</div></div></details>';
}
export function dyadChecklistMarkup(report,state,{openKeys=null}={}){
 const cards=trackerCards(report,state);
 return '<div class="dc-head"><h2>Dyad checklists</h2><button type="button" class="quiet" data-prep-refresh>Refresh</button></div><p class="dc-note">Tracking only. Official consent, survey and phase records remain separate.</p><p class="dc-save-status" data-dc-save-status role="status" aria-live="polite"></p>'+
 (cards.length?'<div class="dc-list">'+cards.map((c,i)=>cardMarkup(c,openKeys?openKeys.has(c.key):i===0)).join('')+'</div>':'<p>No dyads or participant records.</p>')+
 (report.unmatchedLoaded?'<p role="alert" class="rw-note">'+report.unmatchedLoaded+' record(s) could not be loaded. Refresh and review.</p>':'');
}
export function dyadGlanceMarkup(report,state){
 const cards=trackerCards(report,state);
 return '<div class="dc-glance">'+(cards.length?cards.map(c=>'<div><strong>'+e(c.title)+'</strong><span>'+e(c.status)+'</span><small>'+c.done+'/'+c.total+' complete</small></div>').join(''):'<p>No dyads recorded.</p>')+'</div>'+nav('rw-preparation-section','Open dyad checklists');
}
