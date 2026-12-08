import {compareSamAttempts,summarizeReferenceReview} from "./sam-calibration-v2.mjs";
import {formatClock} from "../observe/observation-model.mjs";
const e=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
function table(headers,rows){const wrap=e("div");wrap.className="scroll-grid";const t=e("table");t.className="compare";const h=e("thead"),tr=e("tr");headers.forEach(x=>tr.append(e("th",x)));h.append(tr);t.append(h);const b=e("tbody");for(const values of rows){const r=e("tr");values.forEach(v=>r.append(e("td",v==null?"—":String(v))));b.append(r);}t.append(b);wrap.append(t);return wrap;}
const pct=x=>x==null?"Not calculable":x.toFixed(1)+"%",time=x=>x==null?"—":formatClock(x);
export function mountSamCalibrationV2(root,records){
 if(!root)return;root.replaceChildren(e("h2","Opportunity matching · practice review"),e("p","Existing Sam submissions only. No new observer controls. These diagnostics compare score-click times, not opportunity onset. They do not change training scores, clearance, or formal research IOA."));
 if(records.length<2){root.append(e("p","Two distinct saved observer attempts are required."));return;}
 const pair=e("select");pair.setAttribute("aria-label","Independent observer pair");
 for(let a=0;a<records.length;a++)for(let b=a+1;b<records.length;b++){const o=e("option",(records[a].observer_name||"Observer")+" · attempt "+records[a].attempt+" vs "+(records[b].observer_name||"Observer")+" · attempt "+records[b].attempt);o.value=a+"|"+b;pair.append(o);}root.append(pair);
 const checks={};for(const [k,t] of [["sameVideo","Both used the same 4:52 Sam video"],["commonStart","Common start confirmed"],["independent","Independent scoring and submission before discussion"],["comparableFidelityVisibility","Fidelity visibility comparable throughout; no unresolved unobservable periods"]]){const l=e("label"),c=e("input");c.type="checkbox";c.id="sam-v2-"+k;checks[k]=c;l.append(c,document.createTextNode(" "+t));l.style.display="block";root.append(l);}
 const compare=e("button","Compare selected practice attempts");compare.type="button";compare.id="sam-v2-compare";root.append(compare);
 const status=e("p","");status.id="sam-v2-status";status.setAttribute("role","status");root.append(status);const out=e("div");out.id="sam-v2-output";root.append(out);
 const reset=()=>{out.replaceChildren();status.textContent="Review confirmations before comparing.";};pair.addEventListener("change",()=>{Object.values(checks).forEach(c=>c.checked=false);reset();});Object.values(checks).forEach(c=>c.addEventListener("change",reset));
 compare.addEventListener("click",()=>{out.replaceChildren();status.textContent="";try{
 const [a,b]=pair.value.split("|").map(Number),p=compareSamAttempts(records[a],records[b],Object.fromEntries(Object.entries(checks).map(([k,c])=>[k,c.checked])));
 out.append(e("h3","Student intervals"),e("p","Exact agreement: "+pct(p.student.percent)+" ("+p.student.agreements+"/"+p.student.compared+"). Occurrence-only: "+pct(p.student.occurrence_percent)+". Excluded: "+p.student.excluded+". Final interval: 04:45–04:52."));
 out.append(table(["Interval","Video time","A","B","Comparison"],p.student.intervals.map(i=>[i.interval,time(i.start_seconds)+"–"+time(i.end_seconds),i.a,i.b,i.status])));
 if(!p.fidelity_visibility_confirmed){status.textContent="Fidelity matching not calculated. Legacy records cannot establish target-level observability; review visibility first.";return;}
 out.append(e("h3","Candidate timestamp tolerances"),e("p","Diagnostic agreement is not formal IOA. A wider window can incorrectly match distinct opportunities."));
 out.append(table(["Window","Matched","Same score","Different score","Unmatched A","Unmatched B","Diagnostic agreement","Ambiguous"],p.candidates.map(c=>["±"+c.tolerance_seconds+" s",c.matched,c.agreements,c.score_disagreements,c.unmatched_a,c.unmatched_b,pct(c.diagnostic_percent),c.ambiguous_pairs])));
 for(const c of p.candidates){const d=e("details");d.append(e("summary","Review ±"+c.tolerance_seconds+" s candidate pairs"),table(["Target","A","A click","B","B click","Offset (s)","Same score","Ambiguous","Status"],c.rows.map(r=>[r.target,r.a,time(r.a_seconds),r.b,time(r.b_seconds),r.offset,r.same_score==null?null:r.same_score?"Yes":"No",r.ambiguous?"Yes":"No",r.status])));out.append(d);}
 out.append(e("h3","Check actual video-event identity"),e("p","After independent submission, review the video. Assign the same reference code (R1, R2, etc.) only to records of the same actual opportunity for the same target. Distinct events get different codes. Leave ? if uncertain. Do not use score agreement to choose event identity."));
 const entries=e("div");entries.className="selects";const fields={};
 for(const row of p.events){const l=e("label",row.code+" · "+row.target+" · score click "+time(row.seconds)),f=e("input");f.value="?";f.maxLength=4;f.setAttribute("aria-label","Reference event for "+row.code);fields[row.code]=f;l.append(f);entries.append(l);}out.append(entries);
 const assessment=e("div");assessment.id="sam-v2-reference-results";out.append(assessment);
 const validate=e("button","Review reference matches");validate.type="button";validate.id="sam-v2-review-reference";out.append(validate);
 const download=e("button","Download coded practice comparison");download.type="button";download.id="sam-v2-download";download.disabled=true;out.append(download);let report=null;
 const labels=()=>Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f.value.trim().toUpperCase()||"?"]));
 Object.values(fields).forEach(f=>f.addEventListener("input",()=>{report=null;download.disabled=true;assessment.replaceChildren(e("p","Mapping changed. Review again."));}));
 validate.addEventListener("click",()=>{report=null;download.disabled=true;assessment.replaceChildren();try{report=summarizeReferenceReview(p,labels());assessment.append(e("p",report.uncertain_events+" unresolved recorded events; "+report.reference_pairs+" known same-event pairs."),table(["Window","True pairs","False pairs","Unverified pairs","Missed reference pairs"],report.results.map(r=>["±"+r.tolerance_seconds+" s",r.true_pairs,r.false_pairs,r.unverified_pairs,r.missed_reference_pairs])),e("p",report.interpretation));download.disabled=false;}catch(err){assessment.append(e("p",err.message));}});
 download.addEventListener("click",()=>{if(!report)return;const body={...p,reference_review:report,reference_event_codes:labels(),provisional_only:true};const url=URL.createObjectURL(new Blob([JSON.stringify(body,null,2)],{type:"application/json"}));const a=e("a");a.href=url;a.download="MR-Sam-coded-practice-comparison.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
 status.textContent="Practice comparison calculated. Saved attempts and clearance are unchanged.";
 }catch(err){status.textContent=err.message;}});
}
