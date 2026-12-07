// Proposed secondary analysis only. Do not replace approved study fields or phase rules.
// Inputs are the Observer portal's existing time-stamped fidelity_opportunities records.
function validateOpportunities(events, targetIds = null, elapsedSeconds = 1800) {
  if (!Array.isArray(events)) throw new TypeError("Opportunity records must be an array");
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0 || elapsedSeconds > 1800) throw new RangeError("Invalid observation duration");
  const allowed = targetIds === null ? null : new Set(targetIds);
  const ids = new Set();
  for (const event of events) {
    if (!event || typeof event.event_id !== "string" || !event.event_id || ids.has(event.event_id)) throw new Error("Missing or duplicate opportunity ID");
    if (typeof event.target_id !== "string" || !event.target_id || (allowed && !allowed.has(event.target_id))) throw new Error("Invalid fidelity target");
    if (!Number.isFinite(event.elapsed_seconds) || event.elapsed_seconds < 0 || event.elapsed_seconds > elapsedSeconds) throw new Error("Invalid opportunity timestamp");
    if (event.implementation !== "implemented" && event.implementation !== "not_implemented") throw new Error("Invalid implementation score");
    ids.add(event.event_id);
  }
}
function summarizeOpportunities(events, {targetIds = null, elapsedSeconds = 1800} = {}) {
  validateOpportunities(events, targetIds, elapsedSeconds);
  const targets = new Map();
  for (const id of targetIds || []) targets.set(id, {targetId:id, correct:0, incorrect:0});
  for (const event of events) {
    if (!targets.has(event.target_id)) targets.set(event.target_id, {targetId:event.target_id, correct:0, incorrect:0});
    const t = targets.get(event.target_id);
    t[event.implementation === "implemented" ? "correct" : "incorrect"]++;
  }
  const correct = events.filter(e => e.implementation === "implemented").length;
  const incorrect = events.length - correct;
  const byTarget = [...targets.values()].map(t => ({...t, total:t.correct+t.incorrect, percent:t.correct+t.incorrect ? 100*t.correct/(t.correct+t.incorrect) : null, itemScore:t.correct+t.incorrect === 0 ? "no_opportunity_recorded" : t.incorrect === 0 ? "implemented" : "not_implemented"}));
  const scoreableItems = byTarget.filter(t => t.total > 0).length;
  const correctItems = byTarget.filter(t => t.itemScore === "implemented").length;
  return {correct, incorrect, total:events.length, percent:events.length ? 100*correct/events.length : null, correctPerMinute:correct/(elapsedSeconds/60), incorrectPerMinute:incorrect/(elapsedSeconds/60), elapsedSeconds, byTarget, itemLevel:{correct:correctItems, scoreable:scoreableItems, percent:scoreableItems ? 100*correctItems/scoreableItems : null}};
}
function matchTarget(primary, secondary, toleranceSeconds) {
  // For sorted timestamps, a non-crossing maximum-cardinality, minimum-total-distance matching exists.
  // Score values play no part in choosing a match.
  const sort = (a,b) => a.elapsed_seconds-b.elapsed_seconds || a.event_id.localeCompare(b.event_id);
  const a = [...primary].sort(sort), b = [...secondary].sort(sort);
  const n=a.length,m=b.length;
  const dp=Array.from({length:n+1},()=>Array.from({length:m+1},()=>({count:0,distance:0,step:"end"})));
  const better=(x,y)=> x.count>y.count || (x.count===y.count && x.distance<y.distance);
  for(let i=n;i>=0;i--) for(let j=m;j>=0;j--) {
    if(i===n && j===m) continue;
    let best=null;
    if(i<n && j<m && Math.abs(a[i].elapsed_seconds-b[j].elapsed_seconds)<=toleranceSeconds) {
      const rest=dp[i+1][j+1]; best={count:rest.count+1,distance:rest.distance+Math.abs(a[i].elapsed_seconds-b[j].elapsed_seconds),step:"match"};
    }
    if(i<n){const rest=dp[i+1][j],candidate={count:rest.count,distance:rest.distance,step:"primary"}; if(!best||better(candidate,best))best=candidate;}
    if(j<m){const rest=dp[i][j+1],candidate={count:rest.count,distance:rest.distance,step:"secondary"}; if(!best||better(candidate,best))best=candidate;}
    dp[i][j]=best;
  }
  const matched=[],unmatchedPrimary=[],unmatchedSecondary=[];
  let i=0,j=0;
  while(i<n||j<m){
    switch(dp[i][j].step){
      case "match": matched.push({primary:a[i++],secondary:b[j++]}); break;
      case "primary": unmatchedPrimary.push(a[i++]); break;
      case "secondary": unmatchedSecondary.push(b[j++]); break;
      default: throw new Error("Unexpected matching state");
    }
  }
  return {matched,unmatchedPrimary,unmatchedSecondary};
}
function compareOpportunities(primary, secondary, {toleranceSeconds, targetIds = null, elapsedSeconds = 1800, commonStartConfirmed = false, observabilityReviewed = false} = {}) {
  if (!commonStartConfirmed || !observabilityReviewed) throw new Error("Confirm a common time origin and review observability exclusions before computing opportunity IOA");
  if (!Number.isFinite(toleranceSeconds) || toleranceSeconds < 0 || toleranceSeconds > elapsedSeconds) throw new Error("Prespecify a valid timestamp tolerance");
  validateOpportunities(primary, targetIds, elapsedSeconds);
  validateOpportunities(secondary, targetIds, elapsedSeconds);
  const matched=[], unmatchedPrimary=[], unmatchedSecondary=[];
  const targets = [...new Set([...primary,...secondary].map(e=>e.target_id))].sort();
  for(const target of targets) {
    const result=matchTarget(primary.filter(e=>e.target_id===target),secondary.filter(e=>e.target_id===target),toleranceSeconds);
    matched.push(...result.matched);
    unmatchedPrimary.push(...result.unmatchedPrimary);
    unmatchedSecondary.push(...result.unmatchedSecondary);
  }
  const agreements=matched.filter(pair=>pair.primary.implementation===pair.secondary.implementation).length;
  const scoreDisagreements=matched.length-agreements;
  const unmatched=unmatchedPrimary.length+unmatchedSecondary.length;
  const disagreements=scoreDisagreements+unmatched;
  const total=agreements+disagreements;
  return {agreements,disagreements,scoreDisagreements,unmatchedPrimary:unmatchedPrimary.length,unmatchedSecondary:unmatchedSecondary.length,matched:matched.length,total,percent:total?100*agreements/total:null,toleranceSeconds,pairedIds:matched.map(({primary,secondary})=>({primary:primary.event_id,secondary:secondary.event_id,agreement:primary.implementation===secondary.implementation})),unmatchedPrimaryIds:unmatchedPrimary.map(e=>e.event_id),unmatchedSecondaryIds:unmatchedSecondary.map(e=>e.event_id)};
}
function recordedFidelitySummary(record) {
  // This is an analysis of submitted recorded events, not a certification of observability or completeness.
  if (!record || record.status !== "submitted") return { status:"not_submitted" };
  if (!Array.isArray(record.fidelity_opportunities) || record.fidelity_opportunities.length===0) return { status:"no_events" };
  if (record.elapsed_seconds !== 1800 || !Array.isArray(record.fidelity_target_snapshot) || !record.fidelity_target_snapshot.length) return {status:"invalid"};
  const targets=record.fidelity_target_snapshot.map(t=>t?.id);
  if (targets.some(id=>typeof id!=="string"||!id)||new Set(targets).size!==targets.length) return {status:"invalid"};
  const original=record.fidelity_scores;
  if (!original||typeof original!=="object"||Array.isArray(original)||Object.keys(original).length!==targets.length||targets.some(id=>!["implemented","not_implemented","no_opportunity"].includes(original[id]))) return {status:"invalid"};
  try {
    const summary=summarizeOpportunities(record.fidelity_opportunities,{targetIds:targets,elapsedSeconds:record.elapsed_seconds});
    const rollupMatches=summary.byTarget.every(t=>(t.itemScore==="no_opportunity_recorded"?"no_opportunity":t.itemScore)===original[t.targetId]);
    return {status:rollupMatches?"derived":"rollup_mismatch",summary};
  } catch {
    return {status:"invalid"};
  }
}
export { summarizeOpportunities, compareOpportunities, recordedFidelitySummary };
