// Authenticated Research Admin only. Read-only, paginated evidence loading.
import { buildIntegrity, MONITOR_VERSION } from './study-integrity-model.mjs?v=20261205-batch2';
import {researchCases,participantLabel,PHASE_LABELS,dateKey} from './research-workspace-model.mjs';
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pct=(n,d)=>d>0&&n!==null?Math.round(1000*n/d)/10+'%':'—';
const out=(v)=>v===null||v===undefined?'—':e(v);
async function safe(fn){
 try{return {ok:true,data:await fn()};}catch{return {ok:false,data:null};}
}
async function rpc(client,name,args={}){
 const r=await client.rpc(name,args);
 if(r.error)throw new Error('Evidence not available');
 return r.data;
}
// Always read each complete page; fail closed if a query is truncated or returns an error.
async function rows(client,table,columns,ids,configure=q=>q,key='case_id'){
 if(!ids.length)return [];
 const result=[];
 for(let offset=0;offset<100000;offset+=500){
  const q=configure(client.from(table).select(columns).in(key,ids)).order('id').range(offset,offset+499);
  const r=await q;if(r.error||!Array.isArray(r.data))throw new Error('Evidence not available');
  result.push(...r.data);if(r.data.length<500)return result;
 }
 throw new Error('Evidence requires additional pagination');
}
export async function loadIntegrityEvidence(client,cases){
 const ids=cases.map(c=>c.id);
 if(!ids.length)return {...Object.fromEntries(['formal','raw','slots','comparisons','delivery','weekly','sessions','availability'].map(k=>[k,{ok:true,data:['delivery','weekly'].includes(k)?{}:[]}])),reliability:await safe(()=>rpc(client,'research_admin_delivery_reliability_dashboard')),teacherResponses:await safe(()=>rpc(client,'research_admin_teacher_measures_dashboard'))};
 const mapCase=async(fn)=>Object.fromEntries(await Promise.all(cases.map(async c=>[c.id,await fn(c)])));
 const [formal,raw,slots,delivery,sessions,availability,reliability,teacherResponses]=await Promise.all([
  safe(()=>rpc(client,'research_admin_spring_ioa_progress')),
  safe(()=>rows(client,'research_observation_records_v2','id,case_id,slot_id,observer_id,observer_role,status,phase,observation_date,elapsed_seconds,interval_count,interval_seconds,interval_scores,fidelity_scores,fidelity_target_snapshot,teacher_fidelity_percent,student_target_behavior_percent,started_at,collection_ended_at,target_routine_snapshot,target_behavior_definition_snapshot',ids)),
  safe(()=>rows(client,'research_observation_schedule_slots','id,case_id,observation_id,observation_date,status',ids)),
  safe(()=>mapCase(c=>rpc(client,'research_admin_procedural_fidelity_dashboard',{target_case_id:c.id}))),
  safe(()=>rows(client,'game_sessions','id,case_id,status,started_at,ended_at,qa_mode',ids,q=>q.eq('qa_mode',false).eq('status','completed'))),
  safe(()=>rows(client,'participant_study_day_status_events','id,case_id,study_date,reason,recorded_at',ids)),
  safe(()=>rpc(client,'research_admin_delivery_reliability_dashboard')),
  safe(()=>rpc(client,'research_admin_teacher_measures_dashboard'))
 ]);
 const comparisons=slots.ok?await safe(async()=>{
  const ids=[...new Set(slots.data.map(s=>s.id).filter(Boolean))],all=[];
  for(let i=0;i<ids.length;i+=100)all.push(...await rows(client,'research_observation_comparisons_v2','id,slot_id,primary_record_id,secondary_record_id,secondary_role,counts_toward_ioa,teacher_fidelity_ioa_percent,student_behavior_ioa_percent,teacher_agreements,teacher_disagreements,student_agreements,student_disagreements,excluded_intervals',ids.slice(i,i+100),q=>q,'slot_id'));
  return all;
 }):{ok:false,data:null};
 const weekly=delivery.ok?await safe(()=>mapCase(c=>{
  const id=delivery.data[c.id]?.participant_id;
  if(!id)throw new Error('Participant link missing');
  return rpc(client,'research_admin_weekly_checkins',{target_participant_id:id,target_case_id:c.id});
 })):{ok:false,data:null};
 return {formal,raw,slots,comparisons,delivery,weekly,sessions,availability,reliability,teacherResponses};
}
const button=(c,stage,label='Open record')=>'<button type="button" class="quiet" data-rw-case="'+e(c.id)+'" data-rw-tab="operations" data-rw-stage="'+e(stage)+'">'+e(label)+'</button>';
const titleFor=({level})=>({action:'Action',review:'Review',pending:'Not integrated',track:'Track'}[level]||'Review');
export function integrityMarkup(report,state,{filter='all',category='all'}={}){
 const {counts,items,caseReports,study}=report;
 const filtered=items.filter(x=>(filter==='all'||x.level===filter)&&(category==='all'||x.category===category));
 const categories=[...new Set(items.map(i=>i.category))].sort();
 const totals=[['action','Needs action',counts.action],['review','Researcher review',counts.review],['track','Monitor target',counts.track],['pending','Data workflow gap',counts.pending]];
 return '<section class="si-summary"><div class="si-tiles">'+totals.map(([key,label,n])=>'<button type="button" class="si-tile" data-si-filter="'+key+'" aria-pressed="'+String(filter===key)+'"><small>'+e(label)+'</small><strong>'+n+'</strong></button>').join('')+'</div><p class="rw-note">As of '+e(report.today)+' · '+report.cases+' active real research records. Counts describe flags, not a compliance percentage. Planned dates do not count as collected data.</p></section>'+
 '<section class="rw-panel"><div class="rw-panel-head"><h2>Review queue</h2><button class="quiet" type="button" data-si-refresh>Refresh evidence</button></div><div class="si-filters"><label>Show <select data-si-level>'+[['all','All checks'],['action','Needs action'],['review','Researcher review'],['track','Monitor target'],['pending','Data workflow gap']].map(([k,v])=>'<option value="'+k+'"'+(k===filter?' selected':'')+'>'+v+'</option>').join('')+'</select></label><label>Area <select data-si-category><option value="all">All areas</option>'+categories.map(k=>'<option value="'+e(k)+'"'+(category===k?' selected':'')+'>'+e(k)+'</option>').join('')+'</select></label></div>'+
 (filtered.length?'<div class="si-queue">'+filtered.map(i=>{const c=caseReports.find(x=>x.c.id===i.caseId)?.c;return '<article class="si-item"><span class="si-status si-'+e(i.level)+'">'+e(titleFor(i))+'</span><div><small>'+e(c?participantLabel(c,state):'Study-wide')+' · '+e(i.category)+'</small><strong>'+e(i.title)+'</strong><p>'+e(i.detail)+'</p></div>'+(i.stage==='teacher-reconciliation'?'<a class="quiet" href="#teacher-measures" data-rw-nav="teacher-measures"'+(c?' data-rw-measure-case="'+e(c.id)+'"':'')+'>Reconcile measures</a>':i.stage==='delivery-reliability'?'<button type="button" class="quiet" data-si-delivery>Review assignments</button>':c?button(c,i.stage):i.stage==='observer-team'?'<a class="quiet" href="#observer-team" data-rw-nav="observer-team">Observer Team</a>':'')+'</article>';}).join('')+'</div>':'<p class="rw-empty">No checks match these filters.</p>')+'</section>'+
 '<section class="rw-panel"><div class="rw-panel-head"><h2>Study-level design and readiness</h2></div><div class="si-study-checks">'+study.map(s=>'<div><strong>'+e(s.label)+'</strong><span>'+out(s.value)+' / '+out(s.target)+'</span><small>'+e(s.note)+'</small></div>').join('')+'</div></section>'+
 '<section class="rw-panel"><div class="rw-panel-head"><h2>Formal classroom IOA</h2></div><p class="rw-note">20% protocol minimum; 50% working goal within each dyad and phase. These counts reflect recorded formal independent comparisons. The separate raw-record audit verifies arithmetic and flags synchronization, missing intervals and comparison inconsistencies; recorded designation alone is not methodological verification.</p>'+
 (caseReports.length?'<div class="rw-table-scroll"><table class="rw-table"><thead><tr><th>Participant</th><th>Phase</th><th>Finalized</th><th>Recorded formal pairs</th><th>Actual</th><th>20% gap*</th><th>50% gap*</th><th>Summary-only</th></tr></thead><tbody>'+caseReports.flatMap(x=>x.coverage.map(p=>'<tr><td>'+e(participantLabel(x.c,state))+'</td><td>'+e(PHASE_LABELS[p.phase])+'</td><td>'+p.n+'</td><td>'+out(p.verified)+'</td><td>'+pct(p.verified,p.n)+'</td><td>'+out(p.minimumGap)+'</td><td>'+out(p.gap)+'</td><td>'+out(p.summaryOnly)+'</td></tr>')).join('')+'</tbody></table></div><p class="rw-note">*Gap uses the current finalized denominator, not a forecast of additional sessions.</p>':'<p class="rw-empty">No active research records with data to review.</p>')+'</section>'+
 '<section class="rw-panel"><div class="rw-panel-head"><h2>Independent raw-data recalculation</h2></div><p class="rw-note">Read-only audit of linked, finalized primary records and saved comparisons. Percentages are recalculated from original checklist statuses and 120 interval values. Revised summaries are retained, not overwritten. Missing or not-observed intervals and differing start timestamps need researcher review.</p>'+
 (caseReports.some(x=>x.measurementAudit)?'<div class="rw-table-scroll"><table class="rw-table"><thead><tr><th>Participant</th><th>Linked primary / summaries</th><th>Raw arithmetic discrepancies</th><th>Original / revised summary review</th><th>Not-observed intervals</th><th>Recomputed / recorded formal pairs*</th><th>Timing review*</th></tr></thead><tbody>'+caseReports.map(x=>{const a=x.measurementAudit;return '<tr><td>'+e(participantLabel(x.c,state))+'</td><td>'+(a?a.linkedPrimary+' / '+a.summaries:'—')+'</td><td>'+(a?a.rawScoreMismatch+'; '+a.invalidRaw+' invalid':'—')+'</td><td>'+(a?a.summaryMismatch+' / '+a.revisionReview:'—')+'</td><td>'+(a?a.notObservedIntervals:'—')+'</td><td>'+(a?.comparisonEvidenceAvailable?a.formalRecomputed+' / '+a.formalRecorded:'—')+'</td><td>'+(a?.comparisonEvidenceAvailable?a.formalTimingReview:'—')+'</td></tr>';}).join('')+'</tbody></table></div>':'<p class="rw-empty">No raw observation evidence available to recalculate yet.</p>')+'<p class="rw-note">* Arithmetic agreement and timer alignment are separate. The current digital convention includes exact mutual no-opportunity checklist matches and excludes intervals not observed by either observer; document the investigator-approved analysis rule before final export.</p></section>'+
 '<section class="rw-panel"><div class="rw-panel-head"><h2>Intervention delivery, exposure and teacher reports</h2></div><p class="rw-note">Eligible calendar days, teacher-availability exceptions, mission completion, delivery fidelity and survey completion are distinct. Delivery reliability requires independent scoring, not a second edit to the primary review.</p>'+
 (caseReports.some(x=>x.delivery)?caseReports.filter(x=>x.delivery).map(x=>{const d=x.delivery,a=d.adherence;return '<article class="si-delivery"><div class="si-delivery-head"><strong>'+e(participantLabel(x.c,state))+'</strong>'+button(x.c,'intervention','Review delivery')+'</div><div class="si-delivery-grid">'+[
 ['Elapsed instructional dates',d.days+' / 20','Calendar estimate, excludes today'],
 ['Expected mission days',a?out(a.expectedMissionDays):'—',a?out(a.excusedStudyDays)+' excused':'Availability evidence unavailable'],
 ['Completed expected missions',a?out(a.completedExpectedMissionDays):'—','Non-QA completed mission days'],
 ['Primary delivery reviews',out(d.reviewed)+' / '+d.expected,'Daily and weekly due periods'],
 ['Procedural fidelity',d.percent===null?'—':Math.round(d.percent*10)/10+'%',d.reviewed===null?'Evidence unavailable':d.yes+' yes / '+d.applicable+' applicable reviewed components'],
 ['Independent reliability coverage',d.independentVerified===null?'—':d.independentVerified+' / '+d.independentRequired,'Completed pairs / planned minimum (20% of due records). Recorded-primary minimum: '+out(d.independentReviewedTarget)],
 ['Independent scoring pending',out(d.independentPending),'Assigned and authorized, not yet submitted'],
 ['Exact item agreement',d.independentAgreement===null?'—':Math.round(d.independentAgreement*10)/10+'%','Matching Yes, No, or N/A. Mutual N/A: '+(d.independentVerified===null?'—':d.independentItems.mutualNA)],
 ['Sample distribution',d.sampleWeeks===null?'—':d.sampleWeeks.length+' / '+d.dueWeeks.length+' weeks','Daily: '+out(d.independentDaily)+' · Weekly: '+out(d.independentWeekly)+' completed pairs'],
 ['Weekly report links',d.reports?d.reports.issued+' / '+d.reports.expected:'—','Administration status'],
 ['Weekly reports completed',d.reports?d.reports.completed+' / '+d.reports.expected:'—','Completion, not item-level responses']
 ].map(([label,value,note])=>'<div><small>'+e(label)+'</small><strong>'+e(value)+'</strong><span>'+e(note)+'</span></div>').join('')+'</div>'+(d.missing?.length?'<details><summary>Missing review dates ('+d.missing.length+')</summary><ul>'+d.missing.map(m=>'<li>'+e(m.scope+' · '+m.date)+'</li>').join('')+'</ul></details>':'')+'</article>';}).join(''):'<p class="rw-empty">Intervention has not begun in the loaded research records.</p>')+'</section>'+
 '<section class="rw-panel"><div class="rw-panel-head"><h2>Participant closeout readiness</h2></div><p class="rw-note">Completion tracking does not authorize final closeout. Review raw records, measures, methodological decisions and the final analysis export separately.</p>'+
 (caseReports.length?'<div class="rw-table-scroll"><table class="rw-table"><thead><tr><th>Participant</th><th>Current phase</th><th>Finalized observations</th><th>Due measures not complete</th><th>Coaching contacts</th><th>Unresolved events</th><th>Review</th></tr></thead><tbody>'+caseReports.map(x=>'<tr><td>'+e(participantLabel(x.c,state))+'</td><td>'+e(PHASE_LABELS[x.phase]||x.phase)+'</td><td>'+x.observations+'</td><td>'+x.missingMeasures.length+'</td><td>'+x.coaching+'</td><td>'+x.events+'</td><td>'+button(x.c,'closeout')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="rw-empty">No active participant records.</p>')+'</section>';
}
export function mountIntegrityMonitor(root,state){
 if(!root)return;
 const token=Symbol('integrity');root._siToken=token;
 let report=null,filter='all',category='all';
 const active=()=>root._siToken===token&&window.__mrResearchAdminState===state;
 const glance=document.getElementById('rw-integrity-glance');
 const render=()=>{if(!active()||!report)return;root.innerHTML=integrityMarkup(report,state,{filter,category});if(glance)glance.innerHTML='<div class="si-glance"><strong>'+report.counts.action+' action items · '+report.counts.review+' research reviews</strong><p class="rw-note">'+report.counts.track+' monitoring flags · '+report.counts.pending+' data workflow gaps. Open Study Integrity to review the evidence and individual records.</p></div>';};

 async function refresh(){
  if(!active())return;
  root.innerHTML='<p class="rw-note" role="status">Checking research evidence…</p>';
  if(glance)glance.innerHTML='<p class="rw-note">Checking research evidence…</p>';
  try{
   const evidence=await loadIntegrityEvidence(state.client,researchCases(state));
   if(!active())return;
   report=buildIntegrity(state,evidence);render();
  }catch{
   if(!active())return;
   root.innerHTML='<p role="alert">Integrity review unavailable. No compliance determination has been made.</p><button class="quiet" type="button" data-si-refresh>Retry</button>';
   if(glance)glance.innerHTML='<p class="rw-note">Evidence unavailable. Open Study Integrity to retry.</p>';
  }
 }
 root.onclick=ev=>{
  if(ev.target.closest('[data-si-delivery]')){document.getElementById('rw-delivery-reliability-section')?.scrollIntoView({behavior:'smooth',block:'start'});return;}
  const b=ev.target.closest('[data-si-refresh],[data-si-filter]');
  if(!b)return;
  if(b.hasAttribute('data-si-refresh')){void refresh();return;}
  const key=b.dataset.siFilter;filter=filter===key?'all':key;render();
 };
 root.onchange=ev=>{
  if(ev.target.matches('[data-si-level]'))filter=ev.target.value;
  else if(ev.target.matches('[data-si-category]'))category=ev.target.value;
  else return;render();
 };
 void refresh();
}
