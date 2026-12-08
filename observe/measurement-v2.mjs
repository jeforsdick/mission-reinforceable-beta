// Draft v2 measurement model. Not wired to live observation, RPCs, formal IOA, or mastery.
// Fictional QA and eventual versioned integration only. No network or persistence.
const VERSION="mr-observation-v2-draft-1";
const VALID_INTERVALS=["occurred","did_not_occur","not_observed"];
const VALID_IMPLEMENTATION=["implemented","not_implemented","unobservable"];
function requireRule(ok,message){if(!ok)throw new Error(message);}

function ratio(a,b){return b?100*a/b:null;}

function containsTime(window,time,duration){return time>=window.start_seconds&&(time<window.end_seconds||(time===duration&&window.end_seconds===duration));}

function validateObservation(record){
  requireRule(record&&record.measurement_version===VERSION,"Measurement version required");
  const {duration_seconds:duration,interval_seconds:step,targets,events,unobservable_windows:windows,target_reviews:reviews,interval_scores:intervals}=record;
  requireRule(duration===1800&&step===15,"Research observation must be 30 minutes / 15-second intervals");
  requireRule(typeof record.observation_key==="string"&&record.observation_key.length>0&&typeof record.observer_key==="string"&&record.observer_key.length>0,"Observation and observer keys required");
  requireRule(typeof record.guide_version==="string"&&record.guide_version.length>0,"Guide version required");
  requireRule(typeof record.started_at==="string"&&Number.isFinite(Date.parse(record.started_at)),"Common clock start required");
  requireRule(Array.isArray(targets)&&targets.length>0,"Individualized guide required");
  const ids=new Set();
  for(const t of targets){
    requireRule(t&&typeof t.id==="string"&&t.id&&!ids.has(t.id),"Invalid or duplicate target key");
    for(const k of ["description","opportunity","correct","incorrect","repeat_rule","exclusions","time_anchor"])requireRule(typeof t[k]==="string"&&t[k].trim(),"Target "+t.id+" needs "+k);
    ids.add(t.id);
  }
  requireRule(Array.isArray(events)&&Array.isArray(windows),"Event and observability records required");
  const eventIds=new Set();
  for(const e of events){
    requireRule(e&&typeof e.event_id==="string"&&e.event_id&&!eventIds.has(e.event_id),"Invalid or duplicate event ID");
    eventIds.add(e.event_id);
    requireRule(ids.has(e.target_id),"Unknown event target");
    requireRule(Number.isFinite(e.anchor_seconds)&&e.anchor_seconds>=0&&e.anchor_seconds<=duration,"Invalid opportunity anchor");
    requireRule(Number.isFinite(e.scored_seconds)&&e.scored_seconds>=e.anchor_seconds&&e.scored_seconds<=duration,"Invalid scoring timestamp");
    requireRule(VALID_IMPLEMENTATION.includes(e.implementation),"Invalid implementation classification");
    if(e.implementation==="unobservable"){
      requireRule(typeof e.reason==="string"&&e.reason.trim(),"Known unobservable event needs a reason");
    }
    if(e.implementation==="implemented")requireRule(["yes","no","unclear"].includes(e.desired_outcome),"Correct event requires desired-outcome rating (Unclear allowed)");
    else requireRule(e.desired_outcome==null,"Desired outcome only applies to correct implementation");
  }
  for(const w of windows){
    requireRule(w&&ids.has(w.target_id),"Unknown observability target");
    requireRule(Number.isFinite(w.start_seconds)&&Number.isFinite(w.end_seconds)&&w.start_seconds>=0&&w.end_seconds<=duration&&w.end_seconds>w.start_seconds,"Invalid unobservable period");
    requireRule(typeof w.reason==="string"&&w.reason.trim(),"Unobservable period needs a reason");
  }
  // These windows mean occurrence itself could not be observed. A known event inside one is
  // contradictory: use the known-event classification rather than inventing occurrence counts.
  for(const e of events)requireRule(!windows.some(w=>w.target_id===e.target_id&&containsTime(w,e.anchor_seconds,duration)),"Event overlaps own occurrence-unobservable period; reconcile before submission");
  requireRule(reviews&&typeof reviews==="object"&&!Array.isArray(reviews)&&Object.keys(reviews).length===ids.size,"Every target requires explicit review");
  for(const id of ids){
    const es=events.filter(e=>e.target_id===id),ws=windows.filter(w=>w.target_id===id);
    const expected=ws.length||es.some(e=>e.implementation==="unobservable")?"limited_observability":es.length?"events_reviewed":"no_opportunity";
    requireRule(Object.hasOwn(reviews,id)&&reviews[id]===expected,"Explicit review missing or inconsistent for "+id+"; expected "+expected);
  }
  requireRule(Object.keys(reviews).every(id=>ids.has(id)),"Review contains unknown target");
  requireRule(Array.isArray(intervals)&&intervals.length===duration/step&&intervals.every(i=>VALID_INTERVALS.includes(i)),"Resolve all 120 student intervals explicitly");
  return true;
}

function summarizeObservation(record){
  validateObservation(record);
  const {events,targets,interval_scores:intervals,duration_seconds:duration}=record;
  const byTarget=targets.map(t=>{
    const es=events.filter(e=>e.target_id===t.id);
    const correct=es.filter(e=>e.implementation==="implemented").length,incorrect=es.filter(e=>e.implementation==="not_implemented").length,unobservable=es.filter(e=>e.implementation==="unobservable").length;
    const scoreable=correct+incorrect;
    return {target_id:t.id,correct,incorrect,unobservable,scoreable,percent:ratio(correct,scoreable),review:record.target_reviews[t.id],unobservable_window_count:record.unobservable_windows.filter(w=>w.target_id===t.id).length,item_score:scoreable?incorrect?"not_implemented":"implemented":null};
  });
  const total=key=>byTarget.reduce((sum,t)=>sum+t[key],0);
  const correct=total("correct"),incorrect=total("incorrect"),scoreable=correct+incorrect;
  const itemCorrect=byTarget.filter(t=>t.item_score==="implemented").length,itemScoreable=byTarget.filter(t=>t.item_score!==null).length;
  const occurred=intervals.filter(i=>i==="occurred").length,absent=intervals.filter(i=>i==="did_not_occur").length,notObserved=intervals.filter(i=>i==="not_observed").length;
  return {measurement_version:VERSION,fidelity:{correct,incorrect,scoreable,unobservable:total("unobservable"),percent:ratio(correct,scoreable),recorded_correct_per_minute:correct/(duration/60),recorded_incorrect_per_minute:incorrect/(duration/60),missing_reason:scoreable?null:byTarget.every(t=>t.review==="no_opportunity")?"no_opportunities":"no_scoreable_opportunities",item_correct:itemCorrect,item_scoreable:itemScoreable,item_percent:ratio(itemCorrect,itemScoreable),by_target:byTarget},student:{occurred,did_not_occur:absent,not_observed:notObserved,observed:occurred+absent,percent:ratio(occurred,occurred+absent),missing_reason:occurred+absent?null:"no_observed_intervals"}};
}

function matchEvents(a,b,tolerance){
  const ordered=es=>[...es].sort((x,y)=>x.anchor_seconds-y.anchor_seconds||x.event_id.localeCompare(y.event_id));
  a=ordered(a);b=ordered(b);
  const n=a.length,m=b.length;
  const dp=Array.from({length:n+1},()=>Array.from({length:m+1},()=>({count:0,distance:0,step:"end"})));
  const better=(x,y)=>!y||x.count>y.count||(x.count===y.count&&x.distance<y.distance);
  for(let i=n;i>=0;i--)for(let j=m;j>=0;j--){
    if(i===n&&j===m)continue;
    let best;
    if(i<n&&j<m&&Math.abs(a[i].anchor_seconds-b[j].anchor_seconds)<=tolerance){const r=dp[i+1][j+1];best={count:r.count+1,distance:r.distance+Math.abs(a[i].anchor_seconds-b[j].anchor_seconds),step:"match"};}
    if(i<n){const r=dp[i+1][j],candidate={count:r.count,distance:r.distance,step:"a"};if(better(candidate,best))best=candidate;}
    if(j<m){const r=dp[i][j+1],candidate={count:r.count,distance:r.distance,step:"b"};if(better(candidate,best))best=candidate;}
    dp[i][j]=best;
  }
  const result=[];let i=0,j=0;
  while(i<n||j<m){switch(dp[i][j].step){case "match":result.push([a[i++],b[j++]]);break;case "a":result.push([a[i++],null]);break;case "b":result.push([null,b[j++]]);break;default:throw new Error("Unexpected matching state");}}
  return result;
}

function compareObservations(primary,secondary,{tolerance_seconds,common_start_confirmed=false,observability_reviewed=false,maximum_start_offset_seconds=1}={}){
  validateObservation(primary);validateObservation(secondary);
  requireRule(primary.observation_key===secondary.observation_key&&primary.observer_key!==secondary.observer_key,"Independent records from the same observation required");
  requireRule(primary.guide_version===secondary.guide_version&&JSON.stringify([...primary.targets].sort((a,b)=>a.id.localeCompare(b.id)))===JSON.stringify([...secondary.targets].sort((a,b)=>a.id.localeCompare(b.id))),"Matching individualized guide snapshots required");
  requireRule(common_start_confirmed&&observability_reviewed,"Confirm shared start and review observability before comparing");
  requireRule(Number.isFinite(tolerance_seconds)&&tolerance_seconds>=0&&tolerance_seconds<=15,"Explicit provisional tolerance required (0–15 seconds)");
  requireRule(Number.isFinite(maximum_start_offset_seconds)&&maximum_start_offset_seconds>=0&&maximum_start_offset_seconds<=5,"Explicit clock-offset review limit required");
  const offset=Math.abs(Date.parse(primary.started_at)-Date.parse(secondary.started_at))/1000;
  requireRule(offset<=maximum_start_offset_seconds,"Observer clock starts differ; review synchronization");
  const duration=primary.duration_seconds;
  const pairRows=[],reviewFlags=[];
  for(const t of primary.targets){
    const a=primary.events.filter(e=>e.target_id===t.id),b=secondary.events.filter(e=>e.target_id===t.id);
    const windows=[...primary.unobservable_windows,...secondary.unobservable_windows].filter(w=>w.target_id===t.id);
    const excluded=e=>windows.some(w=>containsTime(w,e.anchor_seconds,duration));
    // Flag boundary uncertainty; never quietly alter the match or inflate agreement.
    for(const e of [...a,...b]){
      if(windows.some(w=>Math.abs(e.anchor_seconds-w.start_seconds)<=tolerance_seconds||Math.abs(e.anchor_seconds-w.end_seconds)<=tolerance_seconds))reviewFlags.push({target_id:t.id,event_id:e.event_id,reason:"near_unobservable_boundary"});
    }
    for(const [es,side] of [[a,"primary"],[b,"secondary"]])for(const e of es.filter(excluded))pairRows.push({target_id:t.id,primary_event_id:side==="primary"?e.event_id:null,secondary_event_id:side==="secondary"?e.event_id:null,status:"excluded",reason:"unobservable_period",offset_seconds:null});
    const aa=a.filter(e=>!excluded(e)),bb=b.filter(e=>!excluded(e));
    for(const [es,other] of [[aa,bb],[bb,aa]])for(const e of es)if(other.filter(x=>Math.abs(e.anchor_seconds-x.anchor_seconds)<=tolerance_seconds).length>1)reviewFlags.push({target_id:t.id,event_id:e.event_id,reason:"multiple_eligible_matches"});
    for(const [x,y] of matchEvents(aa,bb,tolerance_seconds)){
      const unscoreable=x?.implementation==="unobservable"||y?.implementation==="unobservable";
      const status=unscoreable?"excluded":!x||!y?"disagreement":x.implementation===y.implementation?"agreement":"disagreement";
      const reason=unscoreable?"known_unobservable":!x||!y?"unmatched_scoreable":status==="agreement"?"same_score":"different_score";
      pairRows.push({target_id:t.id,primary_event_id:x?.event_id??null,secondary_event_id:y?.event_id??null,status,reason,offset_seconds:x&&y?Math.abs(x.anchor_seconds-y.anchor_seconds):null});
    }
  }
  const a=pairRows.filter(x=>x.status==="agreement").length,d=pairRows.filter(x=>x.status==="disagreement").length,excluded=pairRows.filter(x=>x.status==="excluded").length;
  let ia=0,id=0,ix=0,bothOccurred=0,eitherOccurred=0,bothAbsent=0,eitherAbsent=0;
  for(let i=0;i<primary.interval_scores.length;i++){
    const x=primary.interval_scores[i],y=secondary.interval_scores[i];
    if(x==="not_observed"||y==="not_observed"){ix++;continue;}
    if(x===y)ia++;else id++;
    if(x==="occurred"||y==="occurred")eitherOccurred++;
    if(x==="occurred"&&y==="occurred")bothOccurred++;
    if(x==="did_not_occur"||y==="did_not_occur")eitherAbsent++;
    if(x==="did_not_occur"&&y==="did_not_occur")bothAbsent++;
  }
  return {measurement_version:VERSION,provisional:true,tolerance_seconds,maximum_start_offset_seconds,start_offset_seconds:offset,fidelity:{agreements:a,disagreements:d,excluded,comparisons:a+d,percent:ratio(a,a+d),pairs:pairRows,review_required:reviewFlags.length>0,review_flags:reviewFlags},student:{agreements:ia,disagreements:id,excluded:ix,compared:ia+id,percent:ratio(ia,ia+id),both_occurred:bothOccurred,either_occurred:eitherOccurred,occurrence_percent:ratio(bothOccurred,eitherOccurred),both_absent:bothAbsent,either_absent:eitherAbsent,nonoccurrence_percent:ratio(bothAbsent,eitherAbsent)}};
}

function finalizeFictionalObservation(record){
  // A QA submission is a local immutable snapshot, never a live RPC.
  const copy=JSON.parse(JSON.stringify(record));const summary=summarizeObservation(copy);
  return {status:"fictional_qa_only",record:copy,summary};
}
export { VERSION, validateObservation, summarizeObservation, compareObservations, finalizeFictionalObservation };
