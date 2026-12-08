import { summarizeObservation, finalizeFictionalObservation, compareObservations } from "../../observe/measurement-v2.mjs";
import { makeRecord, expectedReview, loadExample } from "./fixtures.mjs";
const $=id=>document.getElementById(id);
const state={observer:"A",records:{A:makeRecord("A"),B:makeRecord("B")},submitted:{A:null,B:null},clock:{A:0,B:0},interval:{A:0,B:0},pending:{A:{},B:{}},counter:0};
const current=()=>state.records[state.observer], locked=()=>!!state.submitted[state.observer];
const reviews={events_reviewed:"Recorded events reviewed",no_opportunity:"No opportunity confirmed",limited_observability:"Limited observability reviewed"};
const scoreLabels={implemented:"Implemented as written",not_implemented:"Not implemented as written",unobservable:"Known opportunity unobservable",occurred:"Occurred",did_not_occur:"Did not occur",not_observed:"Not observed"};
const fmt=s=>String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0");
const pct=v=>v==null?"Not calculable":v.toFixed(1)+"%";
function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function button(text,fn,{disabled=false,cls=""}={}){const b=node("button",text,cls);b.type="button";b.disabled=disabled;b.addEventListener("click",fn);return b;}
function field(label,control){const w=node("label",undefined,"field");w.append(node("span",label),control);return w;}
function input(type,value){const n=node("input");n.type=type;n.value=value;return n;}
function metric(title,value,caption){const c=node("div",undefined,"result-card");c.append(node("div",title),node("div",value,"metric"),node("small",caption));return c;}
function getClock(){if(!$("replay-time").value.trim())throw Error("Enter a replay time");const x=Number($("replay-time").value);if(!Number.isInteger(x)||x<0||x>1800)throw Error("Replay time must be a whole second from 0 to 1800");return x;}
function setClock(value){state.clock[state.observer]=value;$("replay-time").value=value;$("clock").textContent=fmt(value);}
function markEdited(target){delete current().target_reviews[target];state.submitted[state.observer]=null;clearComparison();}
function clearComparison(){$("comparison").hidden=true;$("compare-error").textContent="";$("common-start").checked=false;$("observability").checked=false;}
function error(message){$("error").textContent=message;}
function handle(fn){try{error("");fn();}catch(e){error(e.message);}}
function changeTarget(target,fn){if(locked())return;handle(()=>{fn();markEdited(target);render();});}
function resetSelected(){state.records[state.observer]=makeRecord(state.observer);state.submitted[state.observer]=null;state.clock[state.observer]=0;state.interval[state.observer]=0;state.pending[state.observer]={};clearComparison();render();}
function load(kind){state.records[state.observer]=loadExample(kind,state.observer);state.submitted[state.observer]=null;state.pending[state.observer]={};state.clock[state.observer]=1800;state.interval[state.observer]=0;clearComparison();render();}
function renderTargets(){
  const root=$("targets");root.replaceChildren();
  for(const t of current().targets){
    const group=node("article",undefined,"target");group.append(node("h3",t.description));
    const guide=node("details");guide.append(node("summary","Observer scoring guide"));const dl=node("dl");
    for(const [label,key] of [["Opportunity","opportunity"],["Correct","correct"],["Incorrect","incorrect"],["Repeat rule","repeat_rule"],["Exclusions","exclusions"],["Time anchor","time_anchor"]])dl.append(node("dt",label),node("dd",t[key]));
    guide.append(dl);group.append(guide);
    const es=current().events.filter(e=>e.target_id===t.id),ws=current().unobservable_windows.filter(w=>w.target_id===t.id);
    const c=es.filter(e=>e.implementation==="implemented").length,i=es.filter(e=>e.implementation==="not_implemented").length;
    group.append(node("p",c+" correct · "+i+" incorrect · "+(es.length-c-i)+" known unobservable · "+ws.length+" unobservable periods","muted"));
    for(const e of es){
      const row=node("div",undefined,"event-row");const desc=node("div",fmt(e.anchor_seconds)+" trigger / "+fmt(e.scored_seconds)+" score · "+scoreLabels[e.implementation]);
      if(e.reason)desc.append(node("div",e.reason,"muted"));if(e.implementation==="implemented")desc.append(node("div","Desired outcome: "+e.desired_outcome,"muted"));
      row.append(desc,button("Remove",()=>changeTarget(t.id,()=>{current().events=current().events.filter(x=>x.event_id!==e.event_id);}),{disabled:locked()}));group.append(row);
    }
    for(const w of ws){
      const row=node("div",undefined,"event-row");
      row.append(node("span",fmt(w.start_seconds)+"–"+fmt(w.end_seconds)+" · occurrence unobservable · "+w.reason),button("Remove",()=>changeTarget(t.id,()=>{current().unobservable_windows=current().unobservable_windows.filter(x=>x!==w);}),{disabled:locked()}));group.append(row);
    }
    const pending=state.pending[state.observer][t.id];
    if(pending){
      const entry=node("div",undefined,"entry");entry.append(node("strong","Opportunity opened at "+fmt(pending.anchor)));
      const outcome=node("select");for(const [v,l] of [["unclear","Unclear / not yet determinable"],["yes","Yes"],["no","No"]]){const o=node("option",l);o.value=v;outcome.append(o);}outcome.value="unclear";
      const reason=input("text","");reason.placeholder="Fictional reason only";
      const controls=node("div",undefined,"controls");
      const add=implementation=>changeTarget(t.id,()=>{
        const scored=getClock();if(scored<pending.anchor)throw Error("Score time cannot precede the opportunity anchor");
        if(implementation==="unobservable"&&!reason.value.trim())throw Error("Enter a fictional reason for an unobservable opportunity");
        current().events.push({event_id:"qa-"+state.observer+"-"+(++state.counter),target_id:t.id,anchor_seconds:pending.anchor,scored_seconds:scored,implementation,desired_outcome:implementation==="implemented"?outcome.value:null,...(implementation==="unobservable"?{reason:reason.value.trim()}: {})});
        delete state.pending[state.observer][t.id];
      });
      controls.append(button("Implemented",()=>add("implemented"),{cls:"score-good",disabled:locked()}),button("Not implemented",()=>add("not_implemented"),{cls:"score-error",disabled:locked()}),button("Unobservable",()=>add("unobservable"),{disabled:locked()}),button("Cancel",()=>{delete state.pending[state.observer][t.id];render();},{disabled:locked()}));
      entry.append(field("Desired outcome (correct only)",outcome),field("Reason (unobservable only)",reason),controls);group.append(entry);
    }else group.append(button("+ Record opportunity",()=>handle(()=>{state.pending[state.observer][t.id]={target:t.id,anchor:getClock()};render();}),{disabled:locked(),cls:"primary"}));
    const period=node("details");period.append(node("summary","Record a period when opportunities could not be observed"));
    const a=input("number",state.clock[state.observer]);a.min=0;a.max=1800;a.step=1;const b=input("number",Math.min(state.clock[state.observer]+15,1800));b.min=0;b.max=1800;b.step=1;
    const reason=input("text","");reason.placeholder="Fictional reason";
    const fields=node("div",undefined,"grid");fields.append(field("Start (seconds)",a),field("End (seconds)",b),field("Reason",reason));
    period.append(fields,button("Add unobservable period",()=>changeTarget(t.id,()=>{const start=Number(a.value),end=Number(b.value);if(!a.value||!b.value||!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>1800||end<=start||!reason.value.trim())throw Error("Provide a valid unobservable period and fictional reason");current().unobservable_windows.push({target_id:t.id,start_seconds:start,end_seconds:end,reason:reason.value.trim()});}),{disabled:locked()}));group.append(period);
    const expected=expectedReview(current(),t.id),reviewed=current().target_reviews[t.id]===expected;
    const review=node("div",undefined,"entry");
    const confirm=input("checkbox","");confirm.checked=reviewed;confirm.disabled=locked();
    confirm.addEventListener("change",()=>{if(confirm.checked)current().target_reviews[t.id]=expected;else delete current().target_reviews[t.id];clearComparison();render();});
    const label=node("label");label.append(confirm,document.createTextNode(" "+reviews[expected]));
    review.append(label,node("p",expected==="no_opportunity"?"Confirm the applicable conditions did not occur during the observable period. If visibility was insufficient, mark an unobservable period instead.":expected==="limited_observability"?"Confirm recorded events and all known limitations.": "Confirm all recorded opportunities for this target have been reviewed.","muted"));
    group.append(review);root.append(group);
  }
}
function renderIntervals(){
  const r=current(),active=state.interval[state.observer];$("active-interval").textContent="Interval "+(active+1)+" · "+fmt(active*15)+"–"+fmt((active+1)*15);
  const grid=$("intervals");grid.replaceChildren();
  r.interval_scores.forEach((v,i)=>{const b=button(String(i+1),()=>{state.interval[state.observer]=i;renderIntervals();},{cls:i===active?"selected":""});b.dataset.score=v||"unresolved";b.setAttribute("aria-label","Interval "+(i+1)+": "+(scoreLabels[v]||"Unresolved"));b.setAttribute("aria-pressed",String(i===active));grid.append(b);});
  $("previous").disabled=active===0;$("next").disabled=active===119;
  document.querySelectorAll("[data-student]").forEach(b=>{b.disabled=locked();b.setAttribute("aria-pressed",String(b.dataset.student===r.interval_scores[active]));});
  for(const id of ["fill-absent","fill-unobserved"])$(id).disabled=locked();
  const n=x=>r.interval_scores.filter(v=>v===x).length;
  $("interval-summary").textContent=n("occurred")+" occurred · "+n("did_not_occur")+" did not occur · "+n("not_observed")+" not observed · "+n(null)+" unresolved";
  renderReview();
}
function renderReview(){
  const r=current(),review=$("review");review.replaceChildren();
  const c=r.events.filter(e=>e.implementation==="implemented").length,n=r.events.filter(e=>e.implementation==="not_implemented").length;
  review.append(metric("Recorded opportunity fidelity",pct(c+n?100*c/(c+n):null),c+" correct / "+(c+n)+" scoreable · draft"));
  const a=r.interval_scores.filter(v=>v==="occurred").length,b=r.interval_scores.filter(v=>v==="did_not_occur").length;
  review.append(metric("Student behavior",pct(a+b?100*a/(a+b):null),a+" occurred / "+(a+b)+" observed · draft"));
  $("submit").disabled=locked();
}
function render(){
  $("observer").value=state.observer;setClock(state.clock[state.observer]);$("lock-status").textContent=locked()?"Submitted / locked":"Not submitted";
  $("replay-time").disabled=locked();$("advance").disabled=locked();renderTargets();renderIntervals();
  const submission=state.submitted[state.observer];$("submitted").hidden=!submission;
  if(submission){const s=submission.summary;$("summary").replaceChildren(metric("Opportunity fidelity",pct(s.fidelity.percent),s.fidelity.correct+" / "+s.fidelity.scoreable+" scoreable"),metric("Student behavior",pct(s.student.percent),s.student.occurred+" / "+s.student.observed+" observed"),metric("Supplemental item fidelity",pct(s.fidelity.item_percent),s.fidelity.item_correct+" / "+s.fidelity.item_scoreable+" items"));$("raw").textContent=JSON.stringify(submission,null,2);}else{$("summary").replaceChildren();$("raw").textContent="";}
  $("compare").disabled=!(state.submitted.A&&state.submitted.B);
}
$("blank").addEventListener("click",resetSelected);
$("reset-record").addEventListener("click",resetSelected);
for(const k of ["mixed","zero-fidelity","zero-student"])$(k).addEventListener("click",()=>load(k));
$("pair").addEventListener("click",()=>{for(const k of ["A","B"]){state.records[k]=loadExample("pair",k);state.submitted[k]=null;state.pending[k]={};state.clock[k]=1800;state.interval[k]=0;}clearComparison();state.observer="A";render();});
$("observer").addEventListener("change",()=>{state.observer=$("observer").value;error("");render();});
$("replay-time").addEventListener("change",()=>handle(()=>setClock(getClock())));
$("advance").addEventListener("click",()=>handle(()=>setClock(Math.min(1800,getClock()+15))));
$("previous").addEventListener("click",()=>{state.interval[state.observer]=Math.max(0,state.interval[state.observer]-1);renderIntervals();});
$("next").addEventListener("click",()=>{state.interval[state.observer]=Math.min(119,state.interval[state.observer]+1);renderIntervals();});
document.querySelectorAll("[data-student]").forEach(b=>b.addEventListener("click",()=>{if(locked())return;current().interval_scores[state.interval[state.observer]]=b.dataset.student;state.interval[state.observer]=Math.min(119,state.interval[state.observer]+1);clearComparison();renderIntervals();}));
for(const [id,v] of [["fill-absent","did_not_occur"],["fill-unobserved","not_observed"]])$(id).addEventListener("click",()=>{if(locked())return;current().interval_scores=current().interval_scores.map(x=>x??v);clearComparison();renderIntervals();});
$("submit").addEventListener("click",()=>handle(()=>{if(locked())return;if(Object.keys(state.pending[state.observer]).length)throw Error("Resolve all open opportunities before submitting");state.submitted[state.observer]=finalizeFictionalObservation(current());clearComparison();render();}));
$("compare").addEventListener("click",()=>{
  $("compare-error").textContent="";$("comparison").hidden=true;
  try{
    if(!state.submitted.A||!state.submitted.B)throw Error("Submit both independent fictional records first");
    const x=compareObservations(state.submitted.A.record,state.submitted.B.record,{tolerance_seconds:Number($("tolerance").value),common_start_confirmed:$("common-start").checked,observability_reviewed:$("observability").checked});
    $("comparison-metrics").replaceChildren(metric("Opportunity IOA (provisional)",pct(x.fidelity.percent),x.fidelity.agreements+" agreements / "+x.fidelity.comparisons+" comparisons; "+x.fidelity.excluded+" excluded"),metric("Student interval IOA",pct(x.student.percent),x.student.agreements+" agreements / "+x.student.compared+" comparable"),metric("Occurrence-only IOA",pct(x.student.occurrence_percent),x.student.both_occurred+" jointly occurred / "+x.student.either_occurred+" either occurred"));
    $("flags").hidden=!x.fidelity.review_required;$("flags").textContent=x.fidelity.review_required?"Review required: "+x.fidelity.review_flags.length+" ambiguous match or observability-boundary flags. Do not use this provisional result as formal IOA.":"";
    const table=node("table"),head=node("thead"),hr=node("tr");for(const h of ["Target","Primary","Secondary","Status","Reason"])hr.append(node("th",h));head.append(hr);table.append(head);const body=node("tbody");
    for(const r of x.fidelity.pairs){const tr=node("tr");for(const v of [r.target_id,r.primary_event_id??"—",r.secondary_event_id??"—",r.status,r.reason])tr.append(node("td",v));body.append(tr);}table.append(body);$("pair-table").replaceChildren(table);$("comparison").hidden=false;
  }catch(e){$("compare-error").textContent=e.message;}
});
for(const id of ["tolerance","common-start","observability"])$(id).addEventListener("change",()=>{$("comparison").hidden=true;$("compare-error").textContent="";});
render();
