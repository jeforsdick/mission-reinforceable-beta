// Practice-only analysis of unchanged legacy Sam submissions.
import {summarizeOpportunities,compareOpportunities} from "../observe/opportunity-analysis.mjs";
import {calculateIntervalIOA,calculateStudentBehavior,calculateFidelityIOA} from "../observe/observation-model.mjs";
export const SAM_PRACTICE=Object.freeze({durationSeconds:292,intervalSeconds:15,intervalCount:20});
export const SAM_TARGETS=Object.freeze(["sam-prevent","sam-teach","sam-reinforce","sam-respond"]);
const need=(ok,msg)=>{if(!ok)throw Error(msg);};
const pct=(n,d)=>d?100*n/d:null;
export function validateSamAttempt(row){
 need(row&&typeof row.id==="string"&&row.id&&typeof row.observer_id==="string"&&row.observer_id&&Number.isInteger(row.attempt)&&row.attempt>0,"Saved Sam attempt required");
 need(Array.isArray(row.interval_scores)&&row.interval_scores.length===20&&row.interval_scores.every(x=>["occurred","did_not_occur","not_observed"].includes(x)),"All 20 Sam interval codes required");
 const es=row.fidelity_opportunities;
 need(Array.isArray(es)&&es.length<=300,"Valid bounded opportunity log required");
 const summary=summarizeOpportunities(es,{targetIds:SAM_TARGETS,elapsedSeconds:292});
 for(const x of es){need(Number.isInteger(x.elapsed_seconds),"Whole-second scoring timestamp required");need(x.implementation==="implemented"?["yes","no","unclear"].includes(x.desired_outcome):x.desired_outcome==null,"Invalid desired-outcome rating");}
 const scores=row.fidelity_scores;
 need(scores&&typeof scores==="object"&&!Array.isArray(scores)&&Object.keys(scores).length===4&&SAM_TARGETS.every(id=>["implemented","not_implemented","no_opportunity"].includes(scores[id])),"Original Sam item rollup required");
 need(summary.byTarget.every(t=>scores[t.targetId]===(t.itemScore==="no_opportunity_recorded"?"no_opportunity":t.itemScore)),"Saved item rollup and event log disagree; review original record");
 return {summary,student:calculateStudentBehavior(row.interval_scores)};
}
function eventRows(events,side){return [...events].sort((a,b)=>a.elapsed_seconds-b.elapsed_seconds||a.event_id.localeCompare(b.event_id)).map((e,i)=>({code:side+String(i+1).padStart(3,"0"),source:e.event_id,target:e.target_id,seconds:e.elapsed_seconds,implementation:e.implementation}));}
export function compareSamAttempts(primary,secondary,{sameVideo=false,commonStart=false,independent=false,comparableFidelityVisibility=false}={}){
 const pa=validateSamAttempt(primary),pb=validateSamAttempt(secondary);
 need(primary.id!==secondary.id&&primary.observer_id!==secondary.observer_id,"Select two distinct observers");
 need(sameVideo&&commonStart&&independent,"Confirm same 4:52 video, common start, and independent submission");
 const a=eventRows(primary.fidelity_opportunities,"A"),b=eventRows(secondary.fidelity_opportunities,"B");
 const ia=calculateIntervalIOA(primary.interval_scores,secondary.interval_scores);
 let bothOccurred=0,eitherOccurred=0,bothAbsent=0,eitherAbsent=0;
 const intervals=primary.interval_scores.map((x,i)=>{const y=secondary.interval_scores[i],excluded=x==="not_observed"||y==="not_observed";if(!excluded){if(x==="occurred"||y==="occurred")eitherOccurred++;if(x==="occurred"&&y==="occurred")bothOccurred++;if(x==="did_not_occur"||y==="did_not_occur")eitherAbsent++;if(x==="did_not_occur"&&y==="did_not_occur")bothAbsent++;}return {interval:i+1,start_seconds:i*15,end_seconds:Math.min(292,(i+1)*15),a:x,b:y,status:excluded?"excluded":x===y?"agreement":"disagreement"};});
 const candidates=[];
 if(comparableFidelityVisibility)for(const tolerance of [2,5]){
  const q=compareOpportunities(primary.fidelity_opportunities,secondary.fidelity_opportunities,{targetIds:SAM_TARGETS,elapsedSeconds:292,toleranceSeconds:tolerance,commonStartConfirmed:true,observabilityReviewed:true});
  const aa=new Map(a.map(e=>[e.source,e])),bb=new Map(b.map(e=>[e.source,e])),rows=[];
  for(const p of q.pairedIds){const x=aa.get(p.primary),y=bb.get(p.secondary);rows.push({target:x.target,a:x.code,b:y.code,a_seconds:x.seconds,b_seconds:y.seconds,offset:Math.abs(x.seconds-y.seconds),same_score:p.agreement,ambiguous:b.filter(z=>z.target===x.target&&Math.abs(z.seconds-x.seconds)<=tolerance).length>1||a.filter(z=>z.target===y.target&&Math.abs(z.seconds-y.seconds)<=tolerance).length>1,status:"candidate_pair"});}
  for(const id of q.unmatchedPrimaryIds){const x=aa.get(id);rows.push({target:x.target,a:x.code,b:null,a_seconds:x.seconds,b_seconds:null,offset:null,same_score:null,ambiguous:false,status:"unmatched_a"});}
  for(const id of q.unmatchedSecondaryIds){const y=bb.get(id);rows.push({target:y.target,a:null,b:y.code,a_seconds:null,b_seconds:y.seconds,offset:null,same_score:null,ambiguous:false,status:"unmatched_b"});}
  rows.sort((x,y)=>Math.min(x.a_seconds??Infinity,x.b_seconds??Infinity)-Math.min(y.a_seconds??Infinity,y.b_seconds??Infinity)||x.target.localeCompare(y.target));
  candidates.push({tolerance_seconds:tolerance,matched:q.matched,agreements:q.agreements,score_disagreements:q.scoreDisagreements,unmatched_a:q.unmatchedPrimary,unmatched_b:q.unmatchedSecondary,comparisons:q.total,diagnostic_percent:q.percent,ambiguous_pairs:rows.filter(r=>r.ambiguous).length,rows});
 }
 return {version:"sam-score-click-calibration-draft-1",practice_only:true,timestamp_semantics:"score_click_not_opportunity_onset",formal_ioa:false,
 attempts:{a:{attempt:primary.attempt,opportunity_percent:pa.summary.percent,opportunity_count:pa.summary.total,item_percent:pa.summary.itemLevel.percent,student_percent:pa.student.percent},b:{attempt:secondary.attempt,opportunity_percent:pb.summary.percent,opportunity_count:pb.summary.total,item_percent:pb.summary.itemLevel.percent,student_percent:pb.student.percent}},
 student:{...ia,occurrence_percent:pct(bothOccurred,eitherOccurred),nonoccurrence_percent:pct(bothAbsent,eitherAbsent),bothOccurred,eitherOccurred,bothAbsent,eitherAbsent,intervals},
 legacy_item_agreement:calculateFidelityIOA(primary.fidelity_scores,secondary.fidelity_scores),
 fidelity_visibility_confirmed:comparableFidelityVisibility,candidates,events:[...a,...b].map(({source,...e})=>e),reference_review_required:true};
}
export function summarizeReferenceReview(comparison,labels){
 need(comparison?.practice_only===true&&comparison.candidates.length===2,"Candidate comparison required");
 const events=comparison.events,known=new Map(),used=new Set();let uncertain=0;
 for(const e of events){const v=labels[e.code]??"?";if(v==="?"){uncertain++;continue;}need(typeof v==="string"&&/^R[1-9][0-9]{0,2}$/.test(v),"Use R1–R999 or ?");const k=e.code[0]+"|"+v;need(!used.has(k),"Reference code repeated within one observer");used.add(k);known.set(e.code,v);}
 const referencePairs=[];
 for(const a of events.filter(e=>e.code.startsWith("A")&&known.has(e.code))){const b=events.find(e=>e.code.startsWith("B")&&known.get(e.code)===known.get(a.code));if(b){need(a.target===b.target,"Reference code cannot link different fidelity targets");referencePairs.push(a.code+"|"+b.code);}}
 const results=comparison.candidates.map(c=>{const matched=c.rows.filter(r=>r.a&&r.b);let truePairs=0,falsePairs=0,unverifiedPairs=0;for(const m of matched){if(!known.has(m.a)||!known.has(m.b))unverifiedPairs++;else if(known.get(m.a)===known.get(m.b))truePairs++;else falsePairs++;}const keys=new Set(matched.map(m=>m.a+"|"+m.b));return {tolerance_seconds:c.tolerance_seconds,true_pairs:truePairs,false_pairs:falsePairs,unverified_pairs:unverifiedPairs,missed_reference_pairs:referencePairs.filter(k=>!keys.has(k)).length,known_reference_pairs:referencePairs.length};});
 return {uncertain_events:uncertain,complete:uncertain===0,reference_pairs:referencePairs.length,results,interpretation:"Review actual event identity, false matches, missed reference pairs, and observer burden across practice pairs. No tolerance is selected automatically; a reference review cannot detect events missed by both observers."};
}
