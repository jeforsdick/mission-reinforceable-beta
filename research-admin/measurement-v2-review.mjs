// Versioned fictional-only review/export model. Legacy outcome columns retain their meaning.
import {VERSION,summarizeObservation,compareObservations} from "../observe/measurement-v2.mjs";
export function equalMeasurement(a,b){
 if(typeof a==="number"&&typeof b==="number")return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-9;
 if(a===null||b===null||typeof a!=="object"||typeof b!=="object")return a===b;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>equalMeasurement(x,b[i]));
 const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equalMeasurement(a[k],b[k]));
}
export function validateQaSubmissions(rows){
 if(!Array.isArray(rows)||rows.length>100)throw Error("Fictional submission list required");
 const seen=new Set(),out=[];
 for(const x of rows){
  const r=x?.record;
  if(!r||!/^fictional-portal-[a-z0-9-]+$/.test(r.observation_key)||!["fictional-A","fictional-B"].includes(r.observer_key)||r.guide_version!=="fictional-guide-1")throw Error("Nonfictional or unsupported record refused");
  const key=r.observation_key+"|"+r.observer_key;if(seen.has(key))throw Error("Duplicate submission");seen.add(key);
  const computed=summarizeObservation(r);if(!equalMeasurement(computed,x.summary))throw Error("Server summary does not reconcile with raw record");
  out.push({record:r,summary:computed});
 }
 return out.sort((a,b)=>a.record.observation_key.localeCompare(b.record.observation_key)||a.record.observer_key.localeCompare(b.record.observer_key));
}
export function reviewQaPair(rows,key,options){
 const rs=validateQaSubmissions(rows).filter(x=>x.record.observation_key===key);
 const a=rs.find(x=>x.record.observer_key==="fictional-A"),b=rs.find(x=>x.record.observer_key==="fictional-B");
 if(!a||!b)throw Error("Two independent submitted observers required");
 return compareObservations(a.record,b.record,options);
}
export function buildDraftMeasurementPackage(rows,{csvRows,reviewedPairs=[]}={}){
 if(typeof csvRows!=="function")throw Error("Existing coded CSV writer required");
 const records=validateQaSubmissions(rows),sessions=[...new Set(records.map(x=>x.record.observation_key))],sessionCode=new Map(sessions.map((k,i)=>[k,"S"+String(i+1).padStart(2,"0")]));
 const tables={},inventory=[],entries=[];
 const add=(name,headers,body,definition)=>{
   tables[name]={headers,rows:body};inventory.push({file:name+".csv",rows:body.length,grain:definition});entries.push({name:name+".csv",content:csvRows(headers,body)});
 };
 const outcomes=[],observerRows=[],strategies=[],events=[],windows=[],intervals=[],reviews=[],pairs=[],pairEvents=[],flags=[];
 const lookup=new Map(),targetLookup=new Map();
 for(const x of records){
  const r=x.record,s=x.summary,sc=sessionCode.get(r.observation_key),role=r.observer_key==="fictional-A"?"primary":"secondary",rc=sc+"-"+(role==="primary"?"A":"B"),f=s.fidelity,st=s.student;
  const targets=new Map(r.targets.map((t,i)=>[t.id,"T"+String(i+1).padStart(2,"0")]));targetLookup.set(rc,targets);
  const row=[sc,rc,role,VERSION,f.correct,f.incorrect,f.scoreable,f.unobservable,f.percent,f.missing_reason,f.item_percent,f.recorded_correct_per_minute,f.recorded_incorrect_per_minute,st.occurred,st.did_not_occur,st.not_observed,st.observed,st.percent,st.missing_reason,"provisional_qa_only"];
  observerRows.push(row);if(role==="primary")outcomes.push(row);
  for(const t of f.by_target)strategies.push([rc,targets.get(t.target_id),t.correct,t.incorrect,t.unobservable,t.scoreable,t.percent,t.item_score,t.review,t.unobservable_window_count]);
  for(const [i,e] of r.events.entries()){
   const code=rc+"-E"+String(i+1).padStart(3,"0");lookup.set(rc+"|"+e.event_id,code);
   events.push([rc,code,targets.get(e.target_id),e.anchor_seconds,e.scored_seconds,e.implementation,e.desired_outcome,Boolean(e.reason)]);
  }
  for(const w of r.unobservable_windows)windows.push([rc,targets.get(w.target_id),w.start_seconds,w.end_seconds,Boolean(w.reason)]);
  r.interval_scores.forEach((v,i)=>intervals.push([rc,i+1,i*15,(i+1)*15,v]));
  for(const [id,v] of Object.entries(r.target_reviews))reviews.push([rc,targets.get(id),v]);
  if(f.missing_reason)flags.push([sc,rc,"fidelity_missing"]);
  if(st.missing_reason)flags.push([sc,rc,"student_missing"]);
  if(f.unobservable||r.unobservable_windows.length)flags.push([sc,rc,"fidelity_observability_review"]);
  if(st.not_observed)flags.push([sc,rc,"student_partial_observability"]);
 }
 const checked=new Set();
 for(const p of reviewedPairs){
  if(!sessionCode.has(p.key)||checked.has(p.key))throw Error("Invalid or duplicated pair review");checked.add(p.key);
  const q=reviewQaPair(records,p.key,p.options),sc=sessionCode.get(p.key),ac=sc+"-A",bc=sc+"-B";
  pairs.push([sc,ac,bc,q.tolerance_seconds,q.start_offset_seconds,q.fidelity.agreements,q.fidelity.disagreements,q.fidelity.excluded,q.fidelity.percent,q.fidelity.review_required,q.student.agreements,q.student.disagreements,q.student.excluded,q.student.percent,q.student.both_occurred,q.student.either_occurred,q.student.occurrence_percent,"provisional_not_formal"]);
  for(const e of q.fidelity.pairs)pairEvents.push([sc,targetLookup.get(ac).get(e.target_id),e.primary_event_id?lookup.get(ac+"|"+e.primary_event_id):null,e.secondary_event_id?lookup.get(bc+"|"+e.secondary_event_id):null,e.status,e.reason,e.offset_seconds]);
  if(q.fidelity.review_required)flags.push([sc,null,"ambiguous_pair_review"]);
 }
 const columns=["session_code","record_code","observer_role","measurement_version","correct","incorrect","scoreable","known_unobservable","opportunity_fidelity_percent","fidelity_missing_reason","supplemental_item_percent","recorded_correct_per_minute","recorded_incorrect_per_minute","occurred","did_not_occur","not_observed","observed","student_percent","student_missing_reason","analysis_status"];
 add("measurement_v2_primary_outcomes",columns,outcomes,"One primary observer per fictional observation; not research outcomes");
 add("measurement_v2_observer_records",columns,observerRows,"Both independent fictional observers");
 add("measurement_v2_strategy_summary",["record_code","target_code","correct","incorrect","known_unobservable","scoreable","percent","item_score","target_review","unobservable_window_count"],strategies,"One strategy per observer record");
 add("measurement_v2_opportunities",["record_code","event_code","target_code","anchor_seconds","scored_seconds","implementation","desired_outcome","reason_present"],events,"One known opportunity; no narrative");
 add("measurement_v2_unobservable_windows",["record_code","target_code","start_seconds","end_seconds","reason_present"],windows,"One occurrence-unobservable window");
 add("measurement_v2_student_intervals",["record_code","interval","start_seconds","end_seconds","score"],intervals,"120 scheduled 15-second intervals per record");
 add("measurement_v2_target_reviews",["record_code","target_code","review"],reviews,"Explicit target resolution");
 add("measurement_v2_provisional_ioa",["session_code","primary_record_code","secondary_record_code","tolerance_seconds","start_offset_seconds","agreements","disagreements","excluded","opportunity_ioa_percent","review_required","student_agreements","student_disagreements","student_excluded","student_interval_ioa_percent","both_occurred","either_occurred","occurrence_ioa_percent","status"],pairs,"One explicitly reviewed provisional comparison");
 add("measurement_v2_ioa_pairs",["session_code","target_code","primary_event_code","secondary_event_code","status","reason_code","offset_seconds"],pairEvents,"Pairing audit; reason codes only");
 add("measurement_v2_quality_flags",["session_code","record_code","flag"],flags,"Review flags, not automatic exclusions");
 const dictionary=Object.entries(tables).flatMap(([name,t])=>t.headers.map(c=>[name+".csv",c,"Blank = missing/not applicable; never impute zero. See README and grain."]));
 add("data_dictionary",["file","column","missing_rule"],dictionary,"Column inventory");
 const manifest={qa_only:true,measurement_version:VERSION,official_outcome:false,scope:"Fictional QA only; not dissertation data",records:records.length,sessions:sessions.length,primary_outcomes:outcomes.length,provisional_pairs:pairs.length,files:inventory};
 entries.push({name:"manifest.json",content:JSON.stringify(manifest,null,2)}, {name:"README.txt",content:"FICTIONAL QA ONLY. This is a versioned prototype; never merge these records into a research export. The existing coded research package and official item-level columns remain unchanged. Opportunity fidelity = correct / scoreable; no denominator is missing. Student behavior = occurred / observed intervals. Opportunity and interval IOA are provisional, not formal; a zero denominator is blank. All IDs are bundle-local. No target descriptions, reason text, names, school information, identifiers or original raw event IDs are exported. Review flags before interpretation."});
 return {entries,inventory,manifest,tables};
}
