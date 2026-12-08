import {createMeasurementQaClient} from "../shared/measurement-v2-qa-client.mjs";
import {buildMeasurementV2QaPackage,packageZip} from "./analysis-export-model.mjs";
import {validateQaSubmissions,reviewQaPair} from "./measurement-v2-review.mjs";
const $=id=>document.getElementById(id),pct=x=>x==null?"Not calculable":x.toFixed(1)+"%";
const e=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const button=(text,id,fn)=>{const n=e("button",text);n.type="button";n.id=id;n.className="primary";n.addEventListener("click",fn);return n;};
function table(headers,rows){const t=e("table");t.className="rw-table";const tr=e("tr");headers.forEach(x=>tr.append(e("th",x)));const head=e("thead");head.append(tr);t.append(head);const body=e("tbody");for(const r of rows){const row=e("tr");r.forEach(v=>row.append(e("td",v==null?"Not calculable":String(v))));body.append(row);}t.append(body);return t;}
export async function mountMeasurementV2Admin(){
 const api=createMeasurementQaClient("admin"),root=$("rw-analysis-package"),home=$("home-view"),page=root.closest("[data-rw-page]");
 for(const id of ["loading-view","login-view","unauthorized-view","error-view","detail-view"])$(id).hidden=true;
 home.hidden=false;for(const p of home.querySelectorAll("[data-rw-page]"))p.hidden=p!==page;
 document.querySelector(".rw-shell").classList.add("rw-signed-in");
 const top=e("div");top.className="ax-security";top.append(e("h2","Measurement v2 · fictional research review"),e("p","Isolated local QA records only. The normal research export, live observer records and official scores are unchanged."));
 root.replaceChildren(top);
 const message=e("p","Loading fictional stored records…");message.id="v2-admin-status";message.setAttribute("role","status");root.append(message);
 const results=e("div");results.id="v2-admin-records";root.append(results);
 const controls=e("div");controls.className="ax-controls";root.append(controls);
 const comparison=e("div");comparison.id="v2-admin-comparison";root.append(comparison);
 let records=[],reviews=[];
 const selected=e("select");selected.id="v2-pair-session";
 const tolerance=e("select");tolerance.id="v2-pair-tolerance";for(const t of [2,5]){const o=e("option","±"+t+" seconds");o.value=String(t);tolerance.append(o);}tolerance.value="5";
 const start=e("input");start.type="checkbox";start.id="v2-pair-start";const obs=e("input");obs.type="checkbox";obs.id="v2-pair-observability";
 const label=(text,c)=>{const l=e("label",text+" ");l.append(c);return l;};
 controls.append(label("Paired fictional session",selected),label("Provisional tolerance",tolerance),label("Shared start confirmed",start),label("Observability reviewed",obs));
 const compare=button("Review provisional IOA","v2-admin-compare",()=>{try{
  const options={tolerance_seconds:Number(tolerance.value),common_start_confirmed:start.checked,observability_reviewed:obs.checked};
  const key=selected.value,x=reviewQaPair(records,key,options);reviews=reviews.filter(p=>p.key!==key);reviews.push({key,options});
  comparison.replaceChildren(e("h3","Provisional IOA · not formal research IOA"),table(["Outcome","Agreement","Comparisons","Excluded"],[["Opportunity",pct(x.fidelity.percent),x.fidelity.comparisons,x.fidelity.excluded],["Student intervals",pct(x.student.percent),x.student.compared,x.student.excluded],["Occurrence-only",pct(x.student.occurrence_percent),x.student.either_occurred,x.student.excluded]]));
  if(x.fidelity.review_required)comparison.append(e("p","Ambiguous matches or observability boundaries require review."));
  const pairs=e("details");pairs.append(e("summary","Pairing audit"),table(["Target","Primary","Secondary","Status","Reason"],x.fidelity.pairs.map(p=>[p.target_id,p.primary_event_id,p.secondary_event_id,p.status,p.reason])));comparison.append(pairs);message.textContent="Provisional comparison calculated from independent stored submissions.";
 }catch(err){message.textContent=err.message;}});
 controls.append(compare);
 const download=button("Download fictional coded ZIP","v2-admin-download",()=>{try{const pkg=buildMeasurementV2QaPackage(records,{reviewedPairs:reviews});const url=URL.createObjectURL(new Blob([packageZip(pkg)],{type:"application/zip"}));const a=e("a");a.href=url;a.download="MR-measurement-v2-FICTIONAL-QA.zip";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);message.textContent="Fictional QA ZIP prepared; not dissertation data.";}catch(err){message.textContent=err.message;}});
 controls.append(download);
 const refresh=button("Refresh fictional records","v2-admin-refresh",load);controls.append(refresh);
 async function load(){
  reviews=[];comparison.replaceChildren();start.checked=false;obs.checked=false;download.disabled=true;compare.disabled=true;
  try{
   const x=await api("admin");records=validateQaSubmissions(x.submissions);results.replaceChildren(table(["Session","Observer role","Opportunity fidelity","Scoreable opportunities","Item fidelity (supplemental)","Student behavior","Observed intervals"],records.map(({record:r,summary:s})=>[r.observation_key,r.observer_key==="fictional-A"?"Primary":"Secondary",pct(s.fidelity.percent),s.fidelity.scoreable,pct(s.fidelity.item_percent),pct(s.student.percent),s.student.observed])));
   for(const {record:r,summary:s} of records){const d=e("details");d.append(e("summary",r.observation_key+" · "+r.observer_key+" · raw record review"),table(["Target","Correct","Incorrect","Known unobservable","Review"],s.fidelity.by_target.map(t=>[t.target_id,t.correct,t.incorrect,t.unobservable,t.review])),table(["Target","Onset","Scored","Implementation"],r.events.map(t=>[t.target_id,t.anchor_seconds,t.scored_seconds,t.implementation])));results.append(d);}
   selected.replaceChildren();for(const key of [...new Set(records.map(r=>r.record.observation_key))].filter(k=>records.filter(r=>r.record.observation_key===k).length===2)){const o=e("option",key);o.value=key;selected.append(o);}
   compare.disabled=!selected.options.length;download.disabled=false;message.textContent=records.length+" independently submitted fictional records reconciled.";
  }catch(err){message.textContent=err.message;}
 }
 await load();
}
