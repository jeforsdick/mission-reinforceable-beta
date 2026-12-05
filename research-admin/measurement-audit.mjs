// Read-only independent recalculation of the existing digital observation scoring contract.
// Source: dissertation Methods (September 23 draft): item-level fidelity, 15-second partial-interval
// recording and item-/interval-level agreement. No opportunity excluded from fidelity outcome.
// Existing software convention: exact three-state checklist IOA; either not_observed excludes an interval.
// The missing-interval and mutual-no-opportunity IOA conventions require investigator review.
import {scorePercent} from './research-timing.mjs?v=20261205-batch2';
export const RAW_AUDIT_VERSION='mr-observation-audit-2026-12-05-v1';
const choices=new Set(['implemented','not_implemented','no_opportunity']);
const intervals=new Set(['occurred','did_not_occur','not_observed']);
const ratio=(a,b)=>b?Math.round(a/b*10000)/100:null;
export const samePercent=(actual,expected)=>expected===null?actual===null||actual===undefined:scorePercent(actual)&&Math.abs(Number(actual)-expected)<0.00500001;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
export function recomputeObservation(r){
 const targetIds=Array.isArray(r?.fidelity_target_snapshot)?r.fidelity_target_snapshot.map(x=>String(x?.id||'')):[];
 const f=r?.fidelity_scores,a=r?.interval_scores;
 const checklistValid=targetIds.length>0&&targetIds.every(Boolean)&&new Set(targetIds).size===targetIds.length&&obj(f)&&Object.keys(f).length===targetIds.length&&targetIds.every(id=>Object.hasOwn(f,id)&&choices.has(f[id]));
 const intervalsValid=Array.isArray(a)&&a.length===120&&a.every(x=>intervals.has(x));
 const count=x=>targetIds.filter(id=>f?.[id]===x).length;
 const yes=checklistValid?count('implemented'):null,no=checklistValid?count('not_implemented'):null,noOpportunity=checklistValid?count('no_opportunity'):null;
 const countInterval=x=>a.filter(v=>v===x).length;
 const occurred=intervalsValid?countInterval('occurred'):null,absent=intervalsValid?countInterval('did_not_occur'):null,notObserved=intervalsValid?countInterval('not_observed'):null;
 const scoreable=checklistValid?yes+no:null,observed=intervalsValid?occurred+absent:null;
 const teacher=checklistValid?ratio(yes,scoreable):null,student=intervalsValid?ratio(occurred,observed):null;
 const valid=checklistValid&&intervalsValid&&scoreable>0&&observed>0;
 const durationOk=Number(r?.elapsed_seconds)===1800&&Number(r?.interval_count)===120&&Number(r?.interval_seconds)===15;
 const start=Date.parse(r?.started_at||''),end=Date.parse(r?.collection_ended_at||'');
 const recordedDurationOk=Number.isFinite(start)&&Number.isFinite(end)&&end-start===1800000;
 return {valid,checklistValid,intervalsValid,durationOk,recordedDurationOk,targetIds,yes,no,noOpportunity,scoreable,occurred,absent,notObserved,observed,teacher,student,
  storedScoresMatch:valid&&samePercent(r.teacher_fidelity_percent,teacher)&&samePercent(r.student_target_behavior_percent,student)};
}
const stableSnapshot=r=>Array.isArray(r?.fidelity_target_snapshot)?JSON.stringify(r.fidelity_target_snapshot.map(t=>[t.id,t.target_key,t.domain,t.description,t.sort_order]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))):null;
export function recomputeComparison(primary,secondary){
 if(!primary||!secondary)return null;
 const a=recomputeObservation(primary),b=recomputeObservation(secondary);
 const independent=primary.id!==secondary.id&&!!primary.observer_id&&!!secondary.observer_id&&primary.observer_id!==secondary.observer_id&&primary.observer_role==='primary'&&secondary.observer_role==='secondary'&&primary.status==='submitted'&&secondary.status==='submitted';
 const linked=primary.slot_id===secondary.slot_id&&primary.case_id===secondary.case_id&&primary.observation_date===secondary.observation_date&&primary.phase===secondary.phase;
 const snapshotMatch=a.checklistValid&&b.checklistValid&&stableSnapshot(primary)===stableSnapshot(secondary)&&primary.target_routine_snapshot===secondary.target_routine_snapshot&&primary.target_behavior_definition_snapshot===secondary.target_behavior_definition_snapshot;
 if(!a.valid||!b.valid||!independent||!linked||!snapshotMatch)return {valid:false,independent,linked,snapshotMatch};
 let ta=0,td=0,bothNoOpportunity=0,sa=0,sd=0,excluded=0;
 for(const id of a.targetIds){
  const x=primary.fidelity_scores[id],y=secondary.fidelity_scores[id];
  if(x===y){ta++;if(x==='no_opportunity')bothNoOpportunity++;}else td++;
 }
 for(let i=0;i<120;i++){
  const x=primary.interval_scores[i],y=secondary.interval_scores[i];
  if(x==='not_observed'||y==='not_observed'){excluded++;continue;}
  if(x===y)sa++;else sd++;
 }
 const startA=Date.parse(primary.started_at||''),startB=Date.parse(secondary.started_at||'');
 const startOffsetSeconds=Number.isFinite(startA)&&Number.isFinite(startB)?Math.abs(startA-startB)/1000:null;
 return {valid:ta+td>0&&sa+sd>0,independent,linked,snapshotMatch,teacherAgreements:ta,teacherDisagreements:td,studentAgreements:sa,studentDisagreements:sd,excludedIntervals:excluded,bothNoOpportunity,
  teacher:ratio(ta,ta+td),student:ratio(sa,sa+sd),teacherApplicable:ratio(ta-bothNoOpportunity,ta+td-bothNoOpportunity),startOffsetSeconds,
  timingReview:startOffsetSeconds===null||startOffsetSeconds>0||!a.durationOk||!b.durationOk||!a.recordedDurationOk||!b.recordedDurationOk};
}
export function comparisonMatches(cmp,a){
 return !!a?.valid&&samePercent(cmp?.teacher_fidelity_ioa_percent,a.teacher)&&samePercent(cmp?.student_behavior_ioa_percent,a.student)&&
 [['teacher_agreements','teacherAgreements'],['teacher_disagreements','teacherDisagreements'],['student_agreements','studentAgreements'],['student_disagreements','studentDisagreements'],['excluded_intervals','excludedIntervals']].every(([db,calc])=>cmp[db]!=null&&Number(cmp[db])===a[calc]);
}
export function auditObservationEvidence(rows,slots,records,comparisons=null){
 const result={summaries:rows.length,missingPrimary:0,multiplePrimary:0,invalidRaw:0,rawScoreMismatch:0,summaryMismatch:0,revisionReview:0,partialIntervals:0,notObservedIntervals:0,clockReview:0,linkedPrimary:0,comparisonEvidenceAvailable:Array.isArray(comparisons),formalRecorded:0,formalRecomputed:0,formalScoreMismatch:0,formalSummaryMismatch:0,formalIdentityMismatch:0,formalTimingReview:0,formalExcludedIntervals:0,formalMutualNoOpportunity:0,missingFormalComparison:0};
 const bySlot=new Map();for(const r of records){if(r.status!=='submitted')continue;const a=bySlot.get(r.slot_id)||[];a.push(r);bySlot.set(r.slot_id,a);}
 for(const r of rows){
  const linked=slots.filter(s=>s.observation_id===r.id&&s.case_id===r.case_id&&s.status==='completed');
  const candidates=linked.flatMap(s=>(bySlot.get(s.id)||[]).filter(p=>p.observer_role==='primary'&&p.case_id===r.case_id&&p.phase===r.phase&&p.observation_date===r.observation_date).map(p=>({s,p})));
  if(!candidates.length){result.missingPrimary++;continue;}
  if(candidates.length!==1){result.multiplePrimary++;continue;}
  const {s,p}=candidates[0],a=recomputeObservation(p);result.linkedPrimary++;
  if(!a.valid||!a.durationOk)result.invalidRaw++;
  if(!a.recordedDurationOk)result.clockReview++;
  if(a.valid&&!a.storedScoresMatch)result.rawScoreMismatch++;
  if(a.intervalsValid&&a.notObserved>0){result.partialIntervals++;result.notObservedIntervals+=a.notObserved;}
  if(a.valid&&(!samePercent(r.teacher_fidelity_percent,a.teacher)||!samePercent(r.student_target_behavior_percent,a.student))){
   if(Number(r.summary_revision_number||1)>1)result.revisionReview++;else result.summaryMismatch++;
  }
  if(!result.comparisonEvidenceAvailable)continue;
  const paired=(comparisons||[]).filter(x=>x.slot_id===s.id&&x.counts_toward_ioa===true);
  if(!paired.length){
   if(scorePercent(r.ioa?.teacher_fidelity_ioa_percent)&&scorePercent(r.ioa?.student_behavior_ioa_percent))result.missingFormalComparison++;
   continue;
  }
  result.formalRecorded++;
  if(paired.length!==1){result.formalIdentityMismatch++;continue;}
  const cmp=paired[0],secondary=(bySlot.get(s.id)||[]).find(x=>x.id===cmp.secondary_record_id);
  const b=cmp.primary_record_id===p.id&&['formal_ioa','calibration_and_ioa'].includes(cmp.secondary_role)?recomputeComparison(p,secondary):null;
  if(!b?.valid){result.formalIdentityMismatch++;continue;}
  result.formalExcludedIntervals+=b.excludedIntervals;result.formalMutualNoOpportunity+=b.bothNoOpportunity;
  if(b.timingReview)result.formalTimingReview++;
  if(!comparisonMatches(cmp,b))result.formalScoreMismatch++;
  else result.formalRecomputed++;
  if(!samePercent(r.ioa?.teacher_fidelity_ioa_percent,b.teacher)||!samePercent(r.ioa?.student_behavior_ioa_percent,b.student))result.formalSummaryMismatch++;
 }
 return result;
}
