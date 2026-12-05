import {auditObservationEvidence} from './measurement-audit.mjs?v=20261205-batch2';
import {reconciliationRows,scoreResponse} from './teacher-measures-model.mjs?v=20261205-batch2';
// Read-only protocol monitor. No launch decisions or writes; use actual phase history, not provisional dates.
import {WORKING_PROTOCOL as P,researchCases,finalizedRows,validPercent,dateKey,addDays} from './research-workspace-model.mjs';
import {isStudyDay,weekStart,COMPONENTS} from './procedural-fidelity.mjs';
import {CHECKLIST,MEASURES,baselineReadiness,currentByKey} from './operations-model.mjs';
import {validStudyDate,canonicalPhases,phaseOnDate,recordedPhasePeriod,eligibleStudyDates,periodObservationRows,interventionTiming,phaseHistoryIssues,phaseEpisodes} from './research-timing.mjs?v=20261205-batch2';

export const MONITOR_VERSION='2026-12-05-integrity-2';
const phaseKeys=['baseline','intervention','maintenance'];
const dateOk=validStudyDate;
export const resolvedPhases=canonicalPhases;
export const actualPhase=phaseOnDate;
export const phasePeriod=recordedPhasePeriod;
export const schoolDays=eligibleStudyDates;
function completeStatus(row,key){return row?.status==='complete'||(key==='student_assent'&&row?.status==='not_applicable');}
function lastBefore(rows,date,key,dateField){
 const valid=rows.filter(r=>r[key]&&dateOk(r[dateField])&&r[dateField]<=date)
  .sort((a,b)=>String(a.recorded_at||'').localeCompare(String(b.recorded_at||''))||String(a.id||'').localeCompare(String(b.id||'')));
 return currentByKey(valid,key);
}
const issuesFor=(items,c)=>items.filter(i=>i.caseId===c.id);
const phaseRows=(c,p,today)=>finalizedRows(c).filter(r=>r.phase===p&&dateOk(r.observation_date)&&r.observation_date<=today&&actualPhase(c,r.observation_date)===p);
const validObservation=(r)=>validPercent(r.teacher_fidelity_percent)&&validPercent(r.student_target_behavior_percent);
const daysOf=rows=>[...new Set(rows.map(r=>r.observation_date).filter(dateOk))].sort();
const check=(items,c,id,level,title,detail,stage='overview',category='Protocol')=>items.push({key:(c?.id||'study')+':'+id,caseId:c?.id||null,level,title,detail,stage,category});
const readAvailable=(e,k)=>e?.[k]?.ok===true;
const data=(e,k)=>e?.[k]?.ok?e[k].data:null;
export function deriveAdherence(caseId,days,evidence){
 if(!readAvailable(evidence,'sessions')||!readAvailable(evidence,'availability'))return null;
 const statuses=[...(data(evidence,'availability')||[])].filter(r=>r.case_id===caseId).sort((a,b)=>String(a.recorded_at||'').localeCompare(String(b.recorded_at||''))||String(a.id).localeCompare(String(b.id)));
 const current=new Map(statuses.map(r=>[r.study_date,r.reason]));
 const sessions=(data(evidence,'sessions')||[]).filter(r=>r.case_id===caseId&&r.qa_mode===false&&r.status==='completed');
 const completed=new Set(sessions.map(r=>{const date=new Date(r.ended_at||r.started_at||'invalid');return Number.isFinite(+date)?dateKey(date):null;}));
 const expected=days.filter(d=>current.get(d)!=='teacher_unavailable'),excused=days.length-expected.length;
 return {scheduledStudyDays:days.length,excusedStudyDays:excused,expectedMissionDays:expected.length,completedExpectedMissionDays:expected.filter(d=>completed.has(d)).length};
}
export function deliveryReview(c,evidence,today=dateKey()){
 const period=phasePeriod(c,'intervention',today);
 if(!period)return null;
 const days=schoolDays(period.start,period.end);
 // Friday recap is a calendar-week obligation. Current partial week remains not due until a completed Friday.
 const weeks=[...new Set(days.map(weekStart))].filter(w=>addDays(w,4)<today||period.closed);
 const f=data(evidence,'delivery')?.[c.id],w=data(evidence,'weekly')?.[c.id],a=deriveAdherence(c.id,days,evidence);
 const current=(f?.history||[]).filter(r=>r.is_current===true);
 const byKey=new Map(current.map(r=>[r.review_scope+':'+(r.study_date||r.week_start),r]));
 const expected=[...days.map(d=>({scope:'daily',date:d})),...weeks.map(d=>({scope:'weekly',date:d}))];
 const reviewed=expected.map(x=>({...x,review:byKey.get(x.scope+':'+x.date)})).filter(x=>x.review);
 const missing=expected.filter(x=>!byKey.has(x.scope+':'+x.date));
 const failures=reviewed.flatMap(x=>Object.entries(x.review.components||{}).filter(([,v])=>v?.status==='no').map(([key])=>({scope:x.scope,date:x.date,key})));
 const yes=reviewed.reduce((n,x)=>n+Number(x.review.yes_count||0),0),applicable=reviewed.reduce((n,x)=>n+Number(x.review.applicable_count||0),0);
 const reportRows=Array.isArray(w)?w.filter(r=>r.qa_mode!==true&&weeks.includes(r.week_start)):[];
 const reliability=data(evidence,'reliability');
 const comparable=!!f&&Array.isArray(reliability?.assignments);
 const currentReviewIds=new Set(reviewed.map(x=>x.review.id).filter(Boolean));
 const pairs=comparable?reliability.assignments.filter(x=>x.case_id===c.id&&x.current===true&&x.eligible===true&&!x.cancelled_at&&currentReviewIds.has(x.primary_review_id)):[];
 const unique=rs=>[...new Map(rs.map(x=>[x.primary_review_id,x])).values()];
 const completed=unique(pairs.filter(x=>x.submitted_at)),pending=unique(pairs.filter(x=>!x.submitted_at&&x.reviewer_authorized));
 const agree=completed.reduce((n,x)=>n+Number(x.agreements||0),0),disagree=completed.reduce((n,x)=>n+Number(x.disagreements||0),0),mutualNA=completed.reduce((n,x)=>n+Number(x.both_na||0),0);
 const sampleWeeks=[...new Set(completed.map(x=>weekStart(x.date)))].sort();
 const dueWeeks=[...new Set(expected.map(x=>weekStart(x.date)))].sort();
 return {period,days:days.length,weeks:weeks.length,expected:expected.length,reviewed:f?reviewed.length:null,missing:f?missing:null,failures:f?failures:null,percent:f&&applicable?100*yes/applicable:null,yes,applicable,independentRequired:Math.ceil(expected.length*P.proceduralIoaMinimum),independentReviewedTarget:f?Math.ceil(reviewed.length*P.proceduralIoaMinimum):null,independentVerified:comparable?completed.length:null,independentPending:comparable?pending.length:null,independentAgreement:comparable&&agree+disagree?100*agree/(agree+disagree):null,independentApplicableAgreement:comparable&&agree+disagree>mutualNA?100*(agree-mutualNA)/(agree+disagree-mutualNA):null,independentItems:{agree,disagree,mutualNA},sampleWeeks:comparable?sampleWeeks:null,dueWeeks,independentDaily:comparable?completed.filter(x=>x.scope==='daily').length:null,independentWeekly:comparable?completed.filter(x=>x.scope==='weekly').length:null,
 reports:w?{expected:weeks.length,issued:reportRows.filter(r=>r.link_issued_at).length,completed:reportRows.filter(r=>r.completed_at).length}:null,adherence:a||null};
}
// Each check communicates what is observable. No auto-passing visual analysis, IRB, or observer-independent reliability.
export function buildIntegrity(state,evidence={},today=dateKey()){
 const cases=researchCases(state),items=[],caseReports=[],study=[];
 check(items,null,'approved-protocol','review','Confirm final protocol documentation','Working December specification: concurrent multiple-probe, 20 instructional days and three planned maintenance probes. Latest approval/amendment and committee design decision require verification.','overview','Governance');
 const teacherData=data(evidence,'teacherResponses');
 const teacherRows=teacherData?reconciliationRows(teacherData):[];
 if(!teacherData)check(items,null,'external-measures','review','Teacher response evidence unavailable','Coded response reconciliation could not be loaded. Unknown responses are not missing responses.','teacher-reconciliation','Data readiness');
 check(items,null,'qualitative-workflow','pending','Qualitative evidence reconciliation','Weekly open-ended responses and interview data remain in authorized external storage. Reconcile qualitative records and scoring decisions separately before final analysis.','teacher-reconciliation','Data readiness');
 if(!readAvailable(evidence,'reliability'))check(items,null,'delivery-reliability','review','Independent delivery reliability evidence unavailable','The required second-reviewer records could not be loaded. Unknown evidence is not zero.','delivery-reliability','Delivery fidelity');
 else if(cases.length&&!(data(evidence,'reliability')?.reviewers||[]).some(r=>r.authorized===true&&r.account_ready===true))check(items,null,'delivery-reviewer','action','Authorize a trained independent delivery reviewer','Confirm approved personnel status and training on this checklist before granting access. Classroom observation qualification is not enough.','delivery-reliability','Delivery fidelity');
 const entered=cases.filter(c=>phasePeriod(c,'baseline',today));
 const launched=cases.map(c=>({c,p:phasePeriod(c,'intervention',today)})).filter(x=>x.p);
 const firstLaunch=launched.map(x=>x.p.start).sort()[0];
 const tiers=new Map();
 for(const c of cases){const tier=Number(c.protocol?.stagger_position);if(tier>=1&&tier<=5)tiers.set(tier,(tiers.get(tier)||0)+1);}
 const duplicateTiers=[...tiers].filter(([,n])=>n>1).map(([tier])=>tier);
 if(duplicateTiers.length)check(items,null,'duplicate-staggers','review','Reconcile duplicated stagger assignments','More than one current real record has position '+duplicateTiers.join(', ')+'. Tier-level reliability totals cannot be safely attributed until the assignments are reconciled.','overview','Design');
 const outOfOrder=launched.some(a=>launched.some(b=>a.c.id!==b.c.id&&Number(a.c.protocol?.stagger_position)>Number(b.c.protocol?.stagger_position)&&a.p.start<=b.p.start));
 if(outOfOrder)check(items,null,'stagger-order','review','Review intervention introduction order','Actual intervention start dates do not show the planned sequential stagger order. Review documented exceptions, dates and temporal ordering; never adjust records to match the plan.','overview','Design');
 const common=entered.length?daysOf(phaseRows(entered[0],'baseline',today)).filter(d=>(!firstLaunch||d<firstLaunch)&&entered.every(c=>phaseRows(c,'baseline',today).some(r=>r.observation_date===d))):[];
 if(entered.length>=2&&firstLaunch&&common.length<P.initialProbes)check(items,null,'initial-overlap','review','Initial concurrent probe overlap',common.length+' shared baseline dates before first intervention; working target is three. Check participation timing and the actual measurement occasions.','observations','Design');
 if(launched.length&&entered.length<2)check(items,null,'concurrency','review','Concurrent enrollment evidence','Fewer than two records have a baseline start. Verify actual enrollment and design before interpreting concurrency.','overview','Design');
 study.push({label:'Initial shared baseline dates',value:entered.length>=2?common.length:null,target:P.initialProbes,note:entered.length+' records with baseline starts; dates alone do not prove temporal ordering.'});
 const measurementDates=daysOf(cases.flatMap(c=>finalizedRows(c).filter(r=>r.observation_date<=today)));
 const observerRows=state.observationData?.observers||[];
 const trained=observerRows.filter(o=>o.active===true&&o.observer_type==='trained_observer');
 study.push({label:'Cleared trained observers',value:trained.filter(o=>o.status==='qualified').length,target:trained.length,note:'Current clearance is distinct from the 85% training criterion.'});
 for(const o of trained){if(o.status==='recalibration_required')check(items,null,'observer-'+o.id,'review','Observer recalibration required','An active observer has a recalibration flag. Review Observer Team before independent collection.','observer-team','Observer readiness');}
 for(const c of cases){
  const rows=finalizedRows(c).filter(r=>r.observation_date<=today),phase=actualPhase(c,today);
  const bp=phasePeriod(c,'baseline',today),ip=phasePeriod(c,'intervention',today),mp=phasePeriod(c,'maintenance',today),min=Number(c.protocol?.planned_baseline_observations)||null;
  const pre=baselineReadiness(c),coverage=[],delivery=deliveryReview(c,evidence,today);
  let measurementAudit=null;
  const historyIssues=phaseHistoryIssues(c,today);
  if(historyIssues.length)check(items,c,'phase-history','review','Verify recorded phase history',historyIssues.join('; ')+'. Review original events and document any correction or deviation. No phase was changed.','history','Design');
  const tier=Number(c.protocol?.stagger_position)||null;
  if(!tier||!min)check(items,c,'assignment','action','Assign baseline position','Record the randomized stagger position and assigned baseline minimum.','setup','Enrollment');
  else if(P.baselineMinimums[tier-1]!==min)check(items,c,'assignment-mismatch','review','Baseline assignment mismatch','Assigned minimum differs from the working stagger plan. Verify the recorded assignment.','setup','Design');
  if(phase==='prebaseline'){
   if(!pre.ready)check(items,c,'prep','action','Preparation incomplete',pre.missing.join('; '),'setup','Enrollment');
  }else if(bp){
   const checkAt=lastBefore(c.checklist_history||c.checklist||[],bp.start,'item_key','status_date');
   const missing=CHECKLIST.slice(0,10).filter(([key])=>!completeStatus(checkAt[key],key)).map(([,label])=>label);
   const preTses=(c.measures||[]).some(m=>m.measure_key==='tses_pre'&&m.status==='complete'&&dateOk(m.completed_on)&&m.completed_on<=bp.start);
   const sameDay=[...CHECKLIST.slice(0,3).filter(([key])=>completeStatus(checkAt[key],key)&&checkAt[key].status_date===bp.start).map(([,label])=>label),...((c.measures||[]).some(m=>m.measure_key==='tses_pre'&&m.status==='complete'&&m.completed_on===bp.start)?['TSES Pre']:[])];
   if(sameDay.length)check(items,c,'prep-same-day','review','Verify same-day prerequisite ordering',sameDay.join('; ')+'. Dates alone cannot establish that these were completed before the first research observation.','setup','Enrollment');
   const late=CHECKLIST.slice(0,10).filter(([key])=>completeStatus(checkAt[key],key)&&checkAt[key].recorded_at&&dateKey(new Date(checkAt[key].recorded_at))>bp.start);
   if(late.length)check(items,c,'prep-late-documentation','review','Prerequisites documented after baseline date',late.length+' checklist record(s) have later recording timestamps. Verify original documentation rather than treating a backdated entry as contemporaneous evidence.','history','Enrollment');
   if(missing.length||!preTses)check(items,c,'prep-at-start','review','Verify prerequisites at baseline onset',[...missing,...(!preTses?['TSES Pre completion date']:[])].join('; ')+'. These are historical documentation checks, not permission to change records retroactively.','setup','Enrollment');
  }else if(phase!=='withdrawn')check(items,c,'missing-baseline-start','review','Baseline start not documented','Recorded phase history lacks a baseline onset.','history','Design');
  if(firstLaunch&&bp&&bp.start>firstLaunch)check(items,c,'late-enrollment','review','Late baseline enrollment','Baseline began after the first intervention introduction. Review how this tier contributes to the concurrent design.','history','Design');
  const baseline=phaseRows(c,'baseline',today),bDates=daysOf(baseline);
  if(bp&&min&&baseline.length<min)check(items,c,'baseline-min',ip?'review':'track','Baseline observation minimum',baseline.length+' of '+min+' finalized; a minimum is not a phase-change decision.','observations','Design');
  if(bp&&ip){
   const previousDates=measurementDates.filter(d=>d<ip.start).slice(-P.finalProbes);
   const observed=previousDates.filter(d=>bDates.includes(d)).length;
   if(previousDates.length<P.finalProbes||observed<P.finalProbes)check(items,c,'final-series','review','Final pre-intervention probe series',observed+' of '+P.finalProbes+' latest shared measurement dates have baseline points for this tier. Review timing and consecutive occasions.','observations','Design');
   check(items,c,'visual-analysis','review','Review baseline interpretation','Check recorded phase-decision rationale, level, trend, variability, and separation of conditions. Counts alone cannot establish experimental control.','overview','Design');
  }
  if(bp&&(tier||0)>1){
   const weeks=[...new Set(schoolDays(bp.start,bp.end).map(weekStart))].filter(w=>addDays(w,4)<=bp.end);
   const missingWeeks=weeks.filter(w=>!bDates.some(d=>weekStart(d)===w));
   if(missingWeeks.length)check(items,c,'weekly-probes','review','Intermittent probe weeks without finalized data',missingWeeks.map(w=>'week of '+w).join(', ')+'. Review absences, routine occurrence and documented decisions.','observations','Design');
  }
  for(const other of launched){
   if(other.c.id===c.id||!bp||other.p.start<bp.start||actualPhase(c,other.p.start)!=='baseline')continue;
   if(!bDates.includes(other.p.start))check(items,c,'cross-tier-'+other.p.start,'review','Cross-tier probe not recorded','Another tier entered intervention '+other.p.start+'; no finalized baseline point appears for this tier on that date. Review the actual sequence and timing.','observations','Design');
  }
  for(const p of phaseKeys){
   const n=phaseRows(c,p,today).length;
   const formal=data(evidence,'formal')?.find(x=>Number(x.tier)===tier&&x.phase===p);
   const consistent=!!formal&&!duplicateTiers.includes(tier)&&formal.finalized!=null&&formal.formal_ioa!=null&&Number.isInteger(Number(formal.finalized))&&Number.isInteger(Number(formal.formal_ioa))&&Number(formal.finalized)===n&&Number(formal.formal_ioa)>=0&&Number(formal.formal_ioa)<=n;
   const verified=consistent?Number(formal.formal_ioa):null;
   const summaryOnly=consistent?Number(formal.summary_only||0):null;
   const gap=verified===null?null:Math.max(0,Math.ceil(n*P.classroomIoaGoal)-verified);
   coverage.push({phase:p,n,verified,summaryOnly,gap,minimumGap:verified===null?null:Math.max(0,Math.ceil(n*P.classroomIoaMinimum)-verified)});
   if(n&&verified===null)check(items,c,'ioa-evidence-'+p,'review','Formal IOA evidence unavailable',p+': formal-comparison counts could not be reconciled with finalized observations.','observations','Reliability');
   if(n&&summaryOnly)check(items,c,'ioa-summary-'+p,'review','Summary-only IOA requires audit',p+': '+summaryOnly+' paired summary records lack verified formal independent comparisons.','observations','Reliability');
   if(gap>0)check(items,c,'ioa-gap-'+p,verified/n<P.classroomIoaMinimum?'action':'track','Classroom IOA coverage',p+': '+verified+'/'+n+' formal comparisons; '+gap+' additional paired comparisons relative to the 50% goal at the current denominator.','observations','Reliability');
  }
  const mismatches=rows.filter(r=>actualPhase(c,r.observation_date)!==r.phase||!validObservation(r));
  if(mismatches.length)check(items,c,'observation-mismatch','review','Observation phase or outcome mismatch',mismatches.length+' finalized summaries disagree with recorded phase or have invalid outcomes. Review original records.','observations','Measurement');
  const pending=(c.observation_data?.observations||[]).filter(r=>!r.summary_revision_id&&r.observation_date<=today);
  if(pending.length)check(items,c,'unfinished','action','Unfinalized classroom observations',pending.length+' observation record(s) without finalized summary.','observations','Measurement');
  if(readAvailable(evidence,'raw')&&readAvailable(evidence,'slots')){
   const slots=data(evidence,'slots').filter(s=>s.case_id===c.id),records=data(evidence,'raw').filter(r=>r.case_id===c.id);
   const missing=rows.filter(r=>!slots.some(s=>s.observation_id===r.id&&records.some(a=>a.slot_id===s.id&&a.observer_role==='primary'&&a.status==='submitted')));
   const submitted=records.filter(r=>r.status==='submitted');
   const malformed=submitted.filter(r=>Number(r.interval_count)!==P.studentIntervals||Number(r.interval_seconds)!==P.studentIntervalSeconds||Number(r.elapsed_seconds)!==P.observationMinutes*60||!Array.isArray(r.interval_scores)||r.interval_scores.length!==P.studentIntervals);
   const rawMismatch=submitted.filter(r=>actualPhase(c,r.observation_date)!==r.phase);
   measurementAudit=auditObservationEvidence(rows,slots,records,data(evidence,'comparisons'));
   const a=measurementAudit;
   if(a.multiplePrimary||a.invalidRaw||a.rawScoreMismatch||a.summaryMismatch||a.revisionReview||a.clockReview)check(items,c,'raw-recalculation','review','Recalculate classroom outcomes from original records',
    a.invalidRaw+' invalid raw payload(s); '+a.rawScoreMismatch+' raw score discrepancies; '+a.summaryMismatch+' original summary discrepancies; '+a.revisionReview+' revised summaries differing from original raw scores; '+a.multiplePrimary+' ambiguous links; '+a.clockReview+' collection clock discrepancies. Review source and correction history; do not overwrite automatically.','observations','Measurement');
   if(a.partialIntervals)check(items,c,'unobserved-intervals','review','Review partial student-behavior observation denominators',
    a.partialIntervals+' primary record(s) include '+a.notObservedIntervals+' not-observed intervals. Existing scoring excludes these from the denominator; verify and document this convention and whether the session remains interpretable. Never score not observed as behavior absent.','observations','Measurement');
   if(a.comparisonEvidenceAvailable&&(a.formalScoreMismatch||a.formalSummaryMismatch||a.formalIdentityMismatch||a.formalTimingReview||a.formalExcludedIntervals||a.formalMutualNoOpportunity||a.missingFormalComparison))check(items,c,'formal-recalculation','review','Review independently recalculated classroom IOA',
    a.formalRecomputed+'/'+a.formalRecorded+' linked recorded comparisons match original scores; '+a.formalIdentityMismatch+' identity/snapshot problems, '+a.formalScoreMismatch+' arithmetic discrepancies, '+a.formalSummaryMismatch+' summary discrepancies, '+a.formalTimingReview+' start/duration alignment reviews, '+a.formalExcludedIntervals+' excluded intervals and '+a.formalMutualNoOpportunity+' mutually no-opportunity items. Recorded formal designation is not proof of synchronization or methodological adequacy.','observations','Reliability');
   if(rows.length&&!a.comparisonEvidenceAvailable)check(items,c,'comparison-load','review','Original comparison evidence unavailable','Recorded formal counts alone cannot independently verify the underlying comparison arithmetic.','observations','Reliability');
   if(missing.length)check(items,c,'raw-link','review','Finalized summaries without linked raw primary record',missing.length+' record(s). Administrative fallback may be legitimate; document and reconcile before final export.','observations','Measurement');
   if(malformed.length||rawMismatch.length)check(items,c,'raw-quality','review','Raw observation review',malformed.length+' submitted record(s) with duration/interval-count discrepancies; '+rawMismatch.length+' with phase discrepancy.','observations','Measurement');
  }else if(rows.length)check(items,c,'raw-load','review','Raw-record audit unavailable','Raw session or slot evidence failed to load; do not interpret as complete.','observations','Measurement');
  const measures=currentByKey(c.measures,'measure_key');
  const due=['tses_pre',...(ip?.closed?['tses_post','urp_ir','teacher_interview']:[])];
  const missingMeasures=due.filter(k=>measures[k]?.status!=='complete');
  if(missingMeasures.length)check(items,c,'measures','action','Teacher measures needing follow-up',missingMeasures.map(k=>MEASURES.find(m=>m[0]===k)?.[1]||k).join('; ')+' (completion tracking, not response scoring).','measures','Teacher measures');
  if(teacherData){
   const tr=teacherRows.filter(x=>x.c.case_id===c.id&&!x.externalOnly);
   if(!teacherData.cases?.some(x=>x.case_id===c.id))check(items,c,'teacher-code-link','review','Coded measure record unavailable','Verify a unique non-QA participant code before response import.','teacher-reconciliation','Teacher measures');
   const absent=tr.filter(x=>x.admin==='complete'&&!x.response);
   const mismatches=tr.filter(x=>x.response&&(x.admin!=='complete'||!x.response.finished||x.warnings.length||(x.completedOn&&x.completedOn!==x.response.response_date)));
   if(absent.length)check(items,c,'measure-import','action','Reconcile completed teacher measures',absent.map(x=>x.occasion).join('; ')+' · administration is complete but no coded numeric response is imported.','teacher-reconciliation','Teacher measures');
   if(mismatches.length)check(items,c,'measure-mismatch','review','Review teacher response reconciliation',mismatches.map(x=>x.occasion).join('; ')+' · inspect timing, partial responses and administration status. Do not infer completion from the import.','teacher-reconciliation','Teacher measures');
   const incomplete=tr.filter(x=>x.response&&scoreResponse(x.response.measure,x.response.items).scores.some(f=>f.mean===null));
   if(incomplete.length)check(items,c,'measure-score-gaps','track','Partial subscale scores retained',incomplete.length+' response(s) have unanswered items. A skipped item is permitted, not a protocol violation; the proposed complete-item convention leaves affected factor means blank.','teacher-reconciliation','Teacher measures');
  }
  if(ip){
   const timing=interventionTiming(c,finalizedRows(c),today),days=timing.days,ir=periodObservationRows(finalizedRows(c),c,'intervention',today),threshold=timing.mastery;
   if(days>=P.instructionalDays||ip.closed)check(items,c,'intervention-decision',days<P.instructionalDays||!threshold?'review':'track','Intervention duration and fidelity review',days+' scheduled instructional days elapsed (calendar estimate); '+ir.length+' finalized observations; '+(threshold?'last three meet ≥90%':'three-observation ≥90% target not documented')+'. The three-point count does not establish stability or absence of downward trend. Verify actual eligibility, exposure and the committee decision for any extension.','intervention','Design');
   const fullWeeks=[...new Set(schoolDays(ip.start,ip.end).map(weekStart))].filter(w=>schoolDays(w,addDays(w,4)).every(d=>d>=ip.start&&d<=ip.end));
   const low=fullWeeks.filter(w=>ir.filter(r=>weekStart(r.observation_date)===w).length<P.interventionObservationsPerWeek);
   if(low.length)check(items,c,'intervention-frequency','track','Intervention observation frequency',low.length+' completed school week(s) below approximately three finalized observations. Review instructional disruptions; this is a planning target.','observations','Design');
   if(delivery?.missing?.length)check(items,c,'delivery-missing','action','Procedural fidelity reviews due',delivery.missing.length+' daily/weekly review period(s) lack a current checklist. Missing review is not a failed component.','intervention','Delivery fidelity');
   if(delivery&&delivery.independentVerified!==null&&delivery.independentRequired>delivery.independentVerified)check(items,c,'delivery-ioa-gap',delivery.period.closed?'review':'track','Independent delivery fidelity sampling',delivery.independentVerified+' completed current comparisons / '+delivery.independentRequired+' planned minimum for due records; '+delivery.independentPending+' assigned and pending. Minimum for recorded primary reviews: '+delivery.independentReviewedTarget+'. Spread checks across teachers and intervention periods.','delivery-reliability','Delivery fidelity');
   if(delivery&&delivery.independentVerified!==null&&delivery.independentVerified>0&&delivery.dueWeeks.length>1&&delivery.sampleWeeks.length===1)check(items,c,'delivery-ioa-distribution','track','Review delivery reliability distribution','Completed pairs are concentrated in one calendar week. Consider sampling additional periods rather than interpreting the count alone.','delivery-reliability','Delivery fidelity');
   if(delivery?.failures?.length)check(items,c,'delivery-failures','review','Intervention delivery exceptions',delivery.failures.length+' component(s) scored No across recorded reviews; inspect the underlying evidence.','intervention','Delivery fidelity');
   if(delivery?.reports&&delivery.reports.completed<delivery.reports.expected)check(items,c,'weekly-reports','action','Weekly teacher reports pending',delivery.reports.completed+' completed / '+delivery.reports.expected+' expected reporting weeks.','measures','Teacher measures');
   if(delivery&&delivery.reviewed===null)check(items,c,'delivery-load','review','Delivery review evidence unavailable','Procedural fidelity could not be loaded.','intervention','Delivery fidelity');
   if(delivery&&delivery.reports===null)check(items,c,'weekly-load','review','Weekly report evidence unavailable','Report administration evidence could not be loaded.','measures','Teacher measures');
   if(delivery&&delivery.days>0&&!delivery.adherence)check(items,c,'adherence-load','review','Mission adherence evidence unavailable','Expected and completed mission-day counts could not be loaded.','intervention','Exposure');
  }
  const gameOn=c.case_active===true||c.participant_active===true,reminders=c.prepared_content?.reminders_enabled===true;
  if(['prebaseline','baseline','maintenance','complete','withdrawn'].includes(phase)&&(gameOn||reminders))check(items,c,'condition-access','review','Check intervention condition separation','Game or reminders appear enabled outside intervention. Verify teacher access and actual delivery history.','intervention','Delivery fidelity');
  if(phase==='intervention'&&(!c.case_active||!c.participant_active||!reminders))check(items,c,'condition-delivery','action','Check intervention access','Recorded game or reminder settings are not all active during intervention.','intervention','Delivery fidelity');
  if(mp){
   const maint=periodObservationRows(finalizedRows(c),c,'maintenance',today),weeksDue=P.maintenanceWeeks.filter(w=>addDays(mp.start,w*7)<today).length;
   if(maint.length<weeksDue||phase==='complete'&&maint.length<3)check(items,c,'maintenance','review','Maintenance probe plan',maint.length+' of 3 planned probes; '+weeksDue+' target weeks elapsed since recorded maintenance start. Check actual withdrawal date and make-up windows.','maintenance','Design');
  }
  const events=(c.study_events||[]).filter(x=>!x.resolved_at);
  if(events.length)check(items,c,'context','review','Unresolved contextual events',events.length+' event(s), including '+events.filter(x=>x.affects_phase_interpretation).length+' flagged for phase interpretation.','history','Context');
  const tasks=(c.tasks||[]).filter(t=>t.status==='pending'&&t.due_date&&t.due_date<today);
  if(tasks.length)check(items,c,'tasks','action','Overdue research tasks',tasks.length+' participant task(s) past recorded due date.','history','Context');
  caseReports.push({c,phase,pre,coverage,delivery,measurementAudit,missingMeasures,coaching:(c.coaching_contacts||[]).length,events:events.length,observations:rows.length});
 }
 const sourceIssues=Object.entries(evidence).filter(([key,x])=>x?.ok===false).map(([key])=>key);
 if(sourceIssues.length)check(items,null,'sources','review','Evidence sources unavailable','Could not load: '+sourceIssues.join(', ')+'. Counts from those sources are unknown, not zero.','overview','Data readiness');
 const rank={action:0,review:1,pending:2,track:3};
 items.sort((a,b)=>(rank[a.level]??9)-(rank[b.level]??9)||a.category.localeCompare(b.category)||a.key.localeCompare(b.key));
 return {today,items,caseReports,study,cases:cases.length,sourceIssues,counts:Object.fromEntries(['action','review','pending','track'].map(k=>[k,items.filter(x=>x.level===k).length]))};
}
