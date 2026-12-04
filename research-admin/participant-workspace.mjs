// Participant workspace: derived research summaries, not phase or intervention mutations.
import {WORKING_PROTOCOL as P,PHASE_LABELS,validPercent,finalizedRows,phaseCoverage,interventionEstimate,teacherInitials,addDays} from './research-workspace-model.mjs';
import {baselineReadiness,currentByKey,attentionForCase} from './operations-model.mjs';
export const PARTICIPANT_STAGES=Object.freeze([
 ['overview','Overview'],['setup','Enrollment & Setup'],['observations','Observations'],['intervention','Intervention'],['measures','Teacher Measures'],['maintenance','Maintenance'],['history','Context & History'],['closeout','Closeout']
]);
export function resolveParticipantStage(value){return value==='baseline'?'observations':PARTICIPANT_STAGES.some(([key])=>key===value)?value:'overview';}
export function observationPhase(phase){return ['baseline','intervention','maintenance'].includes(phase)?phase:['complete','withdrawn'].includes(phase)?'maintenance':'baseline';}
const percent=v=>validPercent(v)?Number(v).toFixed(Number.isInteger(Number(v))?0:1)+'%':'—';
const label=phase=>PHASE_LABELS[phase]||'Not recorded';
const phaseKeys=['baseline','intervention','maintenance'];
export function participantSummary(item,today){
 const rows=finalizedRows(item),phase=item.current_phase||'prebaseline',measures=currentByKey(item.measures,'measure_key');
 const baseline=baselineReadiness(item),coverage=phaseKeys.map(p=>phaseCoverage(item,p));
 const count=p=>rows.filter(r=>r.phase===p).length;
 const elapsed=interventionEstimate(item,today);
 const last=rows.at(-1)||null;
 const missingMeasures=(phase==='prebaseline'||phase==='baseline'||phase==='intervention'?['tses_pre']:['tses_pre','tses_post','urp_ir','teacher_interview']).filter(k=>measures[k]?.status!=='complete');
 const pending=(item.tasks||[]).filter(t=>t.status==='pending').length;
 const events=(item.study_events||[]).filter(t=>!t.resolved_at).length;
 const minimum=Number(item.protocol?.planned_baseline_observations)||null;
 const baselineRows=rows.filter(r=>r.phase==='baseline');
 let next;
 if(phase==='withdrawn')next={text:'Review withdrawal documentation and retain research records.',stage:'history'};
 else if(phase==='complete')next={text:'Review closeout and export readiness.',stage:'closeout'};
 else if(phase==='prebaseline')next=baseline.ready?{text:'Preparation checks are complete. Review eligibility and deliberately record baseline when ready.',stage:'setup'}:{text:baseline.missing[0]||'Finish preparation checks.',stage:baseline.missing[0]?.includes('TSES')?'measures':'setup'};
 else if(phase==='baseline')next={text:minimum===null?'Confirm randomized stagger position and baseline minimum.':count('baseline')<minimum?'Continue the planned baseline/probe series.':'Baseline count minimum met. Review overlapping probes, the final series, visual pattern, and intervention preparation before launch.',stage:minimum===null?'setup':'observations'};
 else if(phase==='intervention')next={text:elapsed?.reviewDue?'Review actual exposure, the three latest fidelity observations, trend and contextual events. Consult the committee if an extension is needed.':elapsed?'Continue intervention and classroom observations. The 20-day calendar estimate is advisory.':'Confirm the recorded intervention start.',stage:'intervention'};
 else if(phase==='maintenance')next={text:count('maintenance')<3?'Verify withdrawal and collect the next planned weekly maintenance probe.':'Review maintenance patterns, remaining measures, and closeout requirements.',stage:count('maintenance')<3?'maintenance':'closeout'};
 else next={text:'Review current research status.',stage:'setup'};
 return {phase,rows,last,minimum,baseline,coverage,elapsed,counts:Object.fromEntries(phaseKeys.map(p=>[p,count(p)])),missingMeasures,pending,events,next,baselineRoles:{initial:baselineRows.filter(r=>r.baseline_measurement_role==='initial_series').length,intermittent:baselineRows.filter(r=>r.baseline_measurement_role==='intermittent_probe').length,final:baselineRows.filter(r=>r.baseline_measurement_role==='preintervention_series').length},measurementReview:attentionForCase(item)};
}
const jump=(stage,text,cls='pw-link')=>'<button type="button" class="'+cls+'" data-operations-stage-target="'+stage+'">'+text+' <span aria-hidden="true">›</span></button>';
const stat=(title,value,sub,e)=>'<div class="pw-stat"><span>'+e(title)+'</span><strong>'+e(value)+'</strong><small>'+e(sub)+'</small></div>';
export function renderParticipantHeader(row,item,prepared,e){
 const initials=teacherInitials(row?.teacher_name);
 const code=prepared?.participant?.participant_code||item?.study_id||'Study record';
 const phase=item?.current_phase||'prebaseline';
 return '<header class="pw-header"><div><p class="pw-kicker">PARTICIPANT RESEARCH RECORD'+(item?.is_test===true?' · QA ONLY':'')+'</p><h1>'+e(initials?initials+' · '+code:code)+'</h1><p>'+e(item?.protocol?.stagger_position?'Stagger position '+item.protocol.stagger_position:'Stagger not assigned')+' · '+e(item?.protocol?.planned_baseline_observations?item.protocol.planned_baseline_observations+' baseline minimum':'Baseline minimum pending')+(row?.grade_level?' · Grade '+e(row.grade_level):'')+'</p></div><div class="pw-header-right"><span class="pw-phase">'+e(label(phase))+'</span><button id="download-case-pdf" class="quiet case-report-button" type="button">Print case report</button></div></header>';
}
export function renderParticipantOverview(item,e){
 const x=participantSummary(item),pre=x.phase==='prebaseline',elapsed=x.elapsed;
 const steps=[['prebaseline','setup','Enrollment & setup'],['baseline','observations','Baseline'],['intervention','intervention','Intervention'],['maintenance','maintenance','Maintenance'],['complete','closeout','Closeout']];
 const current=steps.findIndex(s=>s[0]===x.phase);
 const flow=steps.map(([phase,stage,name],i)=>'<button type="button" class="pw-step '+(i===current?'current':i<current&&current>=0?'past':'')+'" data-operations-stage-target="'+stage+'" '+(i===current?'aria-current="step"':'')+'><span>'+String(i+1)+'</span>'+e(name)+'</button>').join('');
 const alerts=x.measurementReview.filter(r=>!/^baseline observation count below/i.test(r)).slice(0,5);
 const metrics=stat('Teacher fidelity',percent(x.last?.teacher_fidelity_percent),x.last?.observation_date||'No finalized observation',e)+stat('Student target behavior',percent(x.last?.student_target_behavior_percent),'15-second partial intervals',e)+stat('Finalized observations',x.rows.length,'All recorded phases',e)+stat('Open research items',x.pending+x.events,x.pending+' tasks · '+x.events+' unresolved events',e);
 const progress=x.coverage.map(c=>'<tr><td>'+e(label(c.phase))+'</td><td>'+c.n+(c.phase==='baseline'&&x.minimum?' / '+x.minimum:c.phase==='maintenance'?' / 3 planned':'')+'</td><td>'+c.paired+'</td><td>'+(c.percent===null?'—':percent(c.percent*100))+'</td><td>'+(c.n?c.gap:'—')+'</td></tr>').join('');
 return '<section id="operations-overview" class="pw-overview operations-stage-panel" data-operations-stage-panel="overview"><div class="pw-flow" aria-label="Research lifecycle">'+flow+'</div><section class="pw-next"><div><p class="pw-kicker">NEXT RESEARCH ACTION</p><h2>'+e(x.next.text)+'</h2><p>Research decisions remain with the investigator. Dates and thresholds are review aids, not automatic phase changes.</p></div>'+jump(x.next.stage,'Open workspace','pw-primary')+'</section><div class="pw-stats">'+metrics+'</div><div class="pw-grid"><section class="pw-panel"><h2>Observation progress</h2><div class="pw-table-wrap"><table class="pw-table"><thead><tr><th>Phase</th><th>Finalized</th><th>Paired</th><th>Coverage</th><th>50% gap*</th></tr></thead><tbody>'+progress+'</tbody></table></div><p class="pw-note">*Recorded paired summaries, not an audit of independent formal IOA. Gap is based on completed sessions to date.</p>'+jump('observations','Review observations')+'</section><section class="pw-panel"><h2>Research checks</h2>'+ (alerts.length?'<ul class="pw-check-list">'+alerts.map(a=>'<li>'+e(a)+'</li>').join('')+'</ul>':'<p class="pw-note">No additional checks flagged by the currently loaded research record.</p>')+'<div class="pw-quick">'+jump('setup','Enrollment & measurement')+jump('measures','Teacher measures ('+x.missingMeasures.length+' not complete)')+jump('history','Context and tasks')+'</div></section></div>'+
 (elapsed?'<section class="pw-panel"><h2>Intervention duration and fidelity review</h2><p><strong>'+elapsed.days+' / '+P.instructionalDays+'</strong> elapsed instructional days (calendar estimate; excludes today). '+elapsed.observations+' finalized intervention observations.</p><p>'+ (elapsed.mastery?'Three most recent intervention observations are ≥90%; review trend and context.':'Three-observation ≥90% target is not yet documented.')+'</p><p class="pw-note">This does not determine actual exposure or authorize withdrawal. Verify eligible days, actual delivery, and committee decisions.</p>'+jump('intervention','Intervention records')+'</section>':'')+'</section>';
}
export function renderObservationNavigator(item,e){
 const x=participantSummary(item);
 const defaultPhase=observationPhase(x.phase);
 return '<section class="pw-panel pw-observations-head operations-stage-panel" data-operations-stage-panel="observations" hidden><h2>Classroom observations</h2><p class="pw-note">30 minutes of simultaneous teacher fidelity and student target behavior measurement. Open a phase to review original observations, scoring records and IOA. Live scheduling and the observer collection tool remain authoritative.</p><div class="pw-obs-tabs" aria-label="Observation phase">'+phaseKeys.map(p=>'<button type="button" class="pw-chip" data-pw-observation-phase="'+p+'" aria-pressed="'+String(p===defaultPhase)+'">'+e(label(p))+' <small>'+x.counts[p]+'</small></button>').join('')+'</div></section>';
}
export function renderInterventionReview(item,e){
 const x=participantSummary(item),a=item.study_day_status?.adherence,elapsed=x.elapsed;
 const usable=a&&a.scheduledStudyDays!==undefined&&item.study_day_status?.adherence_state!=='intervention_not_started';
 const known=v=>v===undefined||v===null?'—':v;
 return '<section class="pw-panel"><h2>Exposure and adherence</h2><div class="pw-stats pw-stats-small">'+stat('Instructional days',elapsed?elapsed.days+' / '+P.instructionalDays:'—','Calendar estimate',e)+stat('Expected missions',usable?known(a.expectedMissionDays):'—','Recorded eligible opportunities',e)+stat('Completed missions',usable?known(a.completedExpectedMissionDays):'—','Actual engagement',e)+stat('Excused study days',usable?known(a.excusedStudyDays):'—','Recorded availability exclusions',e)+'</div><p class="pw-note">Mission completion is not classroom fidelity. Missed practice is documented; it does not automatically extend intervention. '+(elapsed?.reviewDue?'Review actual exposure and fidelity; consult the committee if extension is needed.':'Review the 20-day target, ≥90% across three consecutive observations, and trend before phase decisions.')+'</p>'+jump('observations','Classroom outcome data')+'</section>';
}
export function renderMaintenancePlan(item,e){
 const x=participantSummary(item);
 const date=[...(item.phase_history||[])].filter(p=>p.phase==='maintenance'&&/^\d{4}-\d{2}-\d{2}$/.test(p.effective_date||'')).sort((a,b)=>a.effective_date.localeCompare(b.effective_date)).at(-1)?.effective_date;
 const rows=x.rows.filter(r=>r.phase==='maintenance');
 return '<section class="pw-panel"><h2>Follow-up plan</h2><p class="pw-note">Working plan: three weekly probes following actual withdrawal, with weeks four and five available if needed. Verify withdrawal timing before scheduling. These are target dates, not confirmed assignments.</p><div class="pw-followup">'+P.maintenanceWeeks.map(w=>'<div><strong>Week '+w+'</strong><span>'+e(date?'Around '+addDays(date,w*7):'After withdrawal')+'</span></div>').join('')+'</div><p><strong>'+rows.length+' / 3</strong> planned probes completed. Target IOA: 2 of 3. Original protocol range is 2–3 probes; review exceptions deliberately.</p>'+jump('observations','Maintenance observation records')+' '+jump('measures','Post-intervention measures')+'</section>';
}
