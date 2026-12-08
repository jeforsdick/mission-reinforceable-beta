// Mounts revised scoring on the existing Observer page's actual collection and review controls.
// QA entry is served only by the disposable local server. No production auth or Supabase access.
import {summarizeObservation,validateObservation} from "../observe/measurement-v2.mjs";
import {formatClock} from "../observe/observation-model.mjs";
import {loadExample,expectedReview} from "./measurement-qa/fixtures.mjs";
import {createMeasurementQaClient} from "../shared/measurement-v2-qa-client.mjs";
const $=id=>document.getElementById(id);
const labels={implemented:"Implemented as written",not_implemented:"Not implemented as written",unobservable:"Known opportunity unobservable",events_reviewed:"All recorded opportunities reviewed",no_opportunity:"No opportunity occurred",limited_observability:"Observability limitations reviewed"};
const pct=x=>x==null?"Not calculable":x.toFixed(1)+"%";
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function btn(text,fn,cls="secondary-button"){const b=el("button",text,cls);b.type="button";b.addEventListener("click",fn);return b;}
function label(text,control){const l=el("label",text);l.append(control);return l;}
function guide(t){const d=el("details");d.append(el("summary","Scoring definition"));for(const [k,name] of [["opportunity","Opportunity"],["correct","Correct"],["incorrect","Incorrect"],["repeat_rule","Repeat rule"],["exclusions","Exclusions"],["time_anchor","Time anchor"]]){const p=el("p");p.append(el("strong",name+": "),document.createTextNode(t[k]));d.append(p);}return d;}
export async function mountMeasurementV2Observer(){
 const params=new URLSearchParams(location.search),role=params.get("role")||"A",session=params.get("session")||"pair";
 const api=createMeasurementQaClient(role),packet=await api("assignment?session="+encodeURIComponent(session));
 let record=packet.record,elapsed=0,active=false,reviewing=false,locked=!!packet.submitted,submitting=false,counter=0,pending=new Map(),windows=new Map(),continuing=false,notObserved=false,clock=null,lastWall=0;
 const error=x=>{$("review-error").textContent=x;status.textContent=x;};
 const status=el("p","","message");status.id="v2-status";
 const banner=el("section",undefined,"observer-card");banner.id="measurement-v2-banner";
 banner.append(el("h2","Measurement v2 · fictional development QA"),el("p","Use fabricated examples only. This is the existing observer layout connected to a disposable local database, not the authorized research collector."));
 const selector=el("div");selector.append(el("p","Assigned fictional observer "+role+" · "+session),status);
 banner.append(selector);$("session-view").prepend(banner);
 for(const id of ["loading-view","login-view","unauthorized-view","portal-view"])$(id).hidden=true;
 $("session-view").hidden=false;$("session-title").textContent="Fictional measurement session";
 $("session-meta").textContent="30-minute observation · draft opportunity measurement";
 $("session-role").textContent=role==="A"?"Primary":"Secondary";
 $("session-status").textContent=locked?"Submitted":"Ready";
 $("session-status-help").textContent="Independent fictional submissions; no live research records";
 $("session-routine").textContent="Independent classroom work (fictional)";
 $("session-behavior").textContent="Fictional task refusal; practice example only";
 $("collector-behavior-definition").textContent="Record occurrence during the current 15-second interval. Preserve observed occurrence even if later visibility is lost.";
 $("collector-case").textContent="FICTIONAL QA";
 $("observation-note").closest("label").hidden=true;
 $("test-live-cue").hidden=true; // Audio cue and naturalistic timing remain calibration tasks.
 $("back-to-schedule").textContent="Return to fictional briefing";
 $("submitted-back").textContent="View own submitted record";
 $("preflight-targets").replaceChildren(...record.targets.map(t=>{const a=el("article",undefined,"preflight-target");a.append(el("strong",t.description),guide(t));return a;}));
 const replay=el("div",undefined,"observer-card");replay.id="v2-replay-controls";
 replay.append(el("strong","Fictional replay controls"),el("p","Advance the replay clock or load a fabricated scenario. These shortcuts are not live observation controls."));
 const time=el("input");time.type="number";time.min=0;time.max=1800;time.step=1;time.value="0";time.id="v2-replay-time";
 const advance=btn("Advance 15 seconds",()=>advanceTo(Math.min(1800,elapsed+15),true));advance.id="v2-advance";
 const jump=btn("Set replay time",()=>{if(time.value.trim()===""){error("Enter a replay time");return;}advanceTo(Number(time.value),false);});jump.id="v2-set-time";
 const end=btn("End fictional replay · mark remaining unobserved",()=>advanceTo(1800,false));end.id="v2-end-replay";
 const startTimed=btn("Run timed simulation",()=>{if(clock||!active)return;lastWall=performance.now();clock=setInterval(()=>{const now=performance.now(),delta=Math.floor((now-lastWall)/1000);if(delta>0){lastWall+=delta*1000;advanceTo(Math.min(1800,elapsed+delta),delta<=2&&!document.hidden);}},200);});startTimed.id="v2-timed";
 replay.append(label("Elapsed seconds",time),jump,advance,end,startTimed);
 for(const [kind,caption] of [["mixed","Load mixed fictional example"],["zero-fidelity","Load no-opportunity example"],["zero-student","Load unobservable-student example"],["pair","Load independent paired example"]]){
   const b=btn(caption,()=>{if(!active||locked)return;const f=loadExample(kind,role);record={...f,observation_key:packet.record.observation_key};pending.clear();windows.clear();counter=record.events.length;elapsed=1800;continuing=false;notObserved=false;stopClock();renderCollector();});b.id="v2-load-"+kind;replay.append(b);
 }
 $("collection-view").prepend(replay);
 const ownRaw=el("pre","");ownRaw.id="v2-own-submission";ownRaw.style.whiteSpace="pre-wrap";ownRaw.style.overflowWrap="anywhere";
 const details=el("details");details.append(el("summary","Own fictional stored record"),ownRaw);$("submitted-view").append(details);
 function stopClock(){if(clock){clearInterval(clock);clock=null;}}
 function indexAt(s){return Math.min(119,Math.floor(s/15));}
 function currentCode(){return record.interval_scores[indexAt(elapsed)];}
 function assignInterval(i,code){const old=record.interval_scores[i];if(old==="occurred")return;record.interval_scores[i]=code;}
 function closeInterval(i,observed){if(["occurred","not_observed"].includes(record.interval_scores[i]))return;assignInterval(i,observed?(notObserved?"not_observed":continuing?"occurred":"did_not_occur"):"not_observed");}
 function advanceTo(next,observed){
  if(!active||locked||!Number.isInteger(next)||next<elapsed||next>1800){error("Replay time must advance monotonically within the 30-minute session.");return;}
  if(next===elapsed)return;
  const first=indexAt(elapsed),last=next===1800?120:Math.floor(next/15);
  // A skipped span cannot silently become absence. At most one interval is resolved as observed by a manual 15s step.
  for(let i=first;i<last;i++)closeInterval(i,observed&&next-elapsed<=15&&i===first);
  if(!observed&&next<1800&&next-elapsed>0&&next%15!==0)assignInterval(indexAt(next),"not_observed");
  elapsed=next;time.value=String(elapsed);if(elapsed===1800)stopClock();else if(continuing&&!notObserved&&observed)assignInterval(indexAt(elapsed),"occurred");
  updateTimer();
 }
 function updateTimer(){
  $("elapsed-clock").textContent=formatClock(elapsed);
  $("interval-number").textContent=String(indexAt(elapsed)+1);$("interval-total").textContent="120";
  $("interval-clock").textContent=formatClock(elapsed===1800?0:15-elapsed%15);
  $("target-occurred").classList.toggle("marked",currentCode()==="occurred");
  $("continuing-toggle").setAttribute("aria-pressed",String(continuing));
  $("not-observed-toggle").setAttribute("aria-pressed",String(notObserved));
  $("finish-collection").disabled=elapsed!==1800||locked;
  for(const id of ["target-occurred","continuing-toggle","not-observed-toggle","v2-advance","v2-set-time","v2-end-replay","v2-timed"])$(id).disabled=elapsed===1800||locked;
  $("autosave-status").textContent="Local fictional draft · database save at submission";
 }
 function dirty(id){delete record.target_reviews[id];}
 function renderTargets(root,review=false){
  root.replaceChildren();
  for(const t of record.targets){
   const box=el("article",undefined,review?"review-item opportunity-review-item":"fidelity-item opportunity-fidelity-item");box.dataset.target=t.id;
   const head=el("div");head.append(el("strong",t.description),guide(t));box.append(head);
   const actions=el("div",undefined,"fidelity-response");
   const es=record.events.filter(e=>e.target_id===t.id),ws=record.unobservable_windows.filter(w=>w.target_id===t.id);
   actions.append(el("small",es.filter(e=>e.implementation==="implemented").length+" correct · "+es.filter(e=>e.implementation==="not_implemented").length+" incorrect · "+es.filter(e=>e.implementation==="unobservable").length+" unobservable"));
   for(const e of es){
    const row=el("div",undefined,"review-opportunity-row");row.append(el("span",formatClock(e.anchor_seconds)+" onset · "+formatClock(e.scored_seconds)+" score · "+labels[e.implementation]));
    if(review){
     const score=el("select");score.setAttribute("aria-label","Implementation score "+e.event_id);for(const v of ["implemented","not_implemented","unobservable"]){const o=el("option",labels[v]);o.value=v;score.append(o);}score.value=e.implementation;
     score.addEventListener("change",()=>{e.implementation=score.value;e.desired_outcome=score.value==="implemented"?"unclear":null;if(score.value==="unobservable")e.reason="Fictional review: response could not be judged";else delete e.reason;dirty(t.id);renderReview();});
     row.append(score);
     if(e.implementation==="implemented"){const out=el("select");out.setAttribute("aria-label","Desired outcome "+e.event_id);for(const v of ["unclear","yes","no"]){const o=el("option",v);o.value=v;out.append(o);}out.value=e.desired_outcome;out.addEventListener("change",()=>{e.desired_outcome=out.value;dirty(t.id);renderReview();});row.append(out);}
     row.append(btn("Remove accidental opportunity",()=>{record.events=record.events.filter(x=>x.event_id!==e.event_id);dirty(t.id);renderReview();}));
    }
    actions.append(row);
   }
   for(const w of ws){const row=el("div",formatClock(w.start_seconds)+"–"+formatClock(w.end_seconds)+" occurrence unobservable","review-opportunity-row");if(review)row.append(btn("Remove accidental period",()=>{record.unobservable_windows=record.unobservable_windows.filter(x=>x!==w);dirty(t.id);renderReview();}));actions.append(row);}
   if(!review){
    const open=btn("+ Record opportunity onset",()=>{if(!active||elapsed===1800||windows.has(t.id))return;const p={id:"portal-"+role+"-"+(++counter),target:t.id,anchor:elapsed};pending.set(p.id,p);dirty(t.id);renderCollector();},"add-opportunity");open.disabled=elapsed===1800||windows.has(t.id);actions.append(open);
    for(const p of pending.values())if(p.target===t.id){
     const row=el("div",undefined,"opportunity-entry");row.append(el("small","Opened "+formatClock(p.anchor)));
     for(const v of ["implemented","not_implemented","unobservable"])row.append(btn(labels[v],()=>{record.events.push({event_id:p.id,target_id:t.id,anchor_seconds:p.anchor,scored_seconds:elapsed,implementation:v,desired_outcome:v==="implemented"?"unclear":null,...(v==="unobservable"?{reason:"Fictional response unobservable"}:{})});pending.delete(p.id);dirty(t.id);renderCollector();}));
     row.append(btn("Cancel accidental onset",()=>{pending.delete(p.id);renderCollector();}));actions.append(row);
    }
    const windowButton=btn(windows.has(t.id)?"End unobservable period":"Start unobservable period",()=>{
     if(windows.has(t.id)){const start=windows.get(t.id);if(elapsed<=start){error("Advance the clock before ending the period");return;}record.unobservable_windows.push({target_id:t.id,start_seconds:start,end_seconds:elapsed,reason:"Fictional occurrence not observable"});windows.delete(t.id);}else{if(elapsed===1800)return;windows.set(t.id,elapsed);}dirty(t.id);renderCollector();
    });windowButton.disabled=elapsed===1800&&!windows.has(t.id);actions.append(windowButton);
   }else{
    const expected=expectedReview(record,t.id),check=el("input");check.type="checkbox";check.checked=record.target_reviews[t.id]===expected;check.setAttribute("aria-label",labels[expected]);check.addEventListener("change",()=>{if(check.checked)record.target_reviews[t.id]=expected;else dirty(t.id);});
    actions.append(label(labels[expected],check));
   }
   box.append(actions);root.append(box);
  }
 }
 function renderCollector(){renderTargets($("fidelity-list"));const c=record.events.filter(e=>e.implementation==="implemented").length,n=record.events.filter(e=>e.implementation==="not_implemented").length;$("fidelity-progress").textContent=c+"/"+(c+n)+" scoreable opportunities";time.value=String(elapsed);updateTimer();}
 function renderReview(){renderTargets($("review-fidelity-list"),true);const c=record.events.filter(e=>e.implementation==="implemented").length,n=record.events.filter(e=>e.implementation==="not_implemented").length;const a=record.interval_scores.filter(x=>x==="occurred").length,b=record.interval_scores.filter(x=>x==="did_not_occur").length;const targetCounts=record.targets.map(t=>record.events.filter(e=>e.target_id===t.id&&e.implementation!=="unobservable")).filter(es=>es.length);$("review-fidelity-percent").textContent=pct(targetCounts.length?100*targetCounts.filter(es=>es.every(e=>e.implementation==="implemented")).length/targetCounts.length:null);$("review-opportunity-percent").textContent=pct(c+n?100*c/(c+n):null);$("review-opportunity-count").textContent=c+" of "+(c+n)+" scoreable";$("review-behavior-percent").textContent=pct(a+b?100*a/(a+b):null);}
 function showStage(stage){$("session-preflight").hidden=stage!=="brief";$("collection-view").hidden=stage!=="collect";$("review-view").hidden=stage!=="review";$("submitted-view").hidden=stage!=="submitted";}
 function showStored(x){locked=true;active=false;reviewing=false;stopClock();showStage("submitted");$("session-status").textContent="Submitted and locked";$("submitted-title").textContent="Fictional observation stored";$("submitted-help").textContent="Database recalculated the two outcomes independently. No study record was created.";ownRaw.textContent=JSON.stringify(x,null,2);}
 $("start-live-observation").addEventListener("click",()=>{if(locked)return;active=true;showStage("collect");renderCollector();});
 $("target-occurred").addEventListener("click",()=>{if(!active||elapsed===1800)return;record.interval_scores[indexAt(elapsed)]="occurred";updateTimer();});
 $("continuing-toggle").addEventListener("click",()=>{if(!active||elapsed===1800)return;continuing=!continuing;if(continuing){notObserved=false;record.interval_scores[indexAt(elapsed)]="occurred";}updateTimer();});
 $("not-observed-toggle").addEventListener("click",()=>{if(!active||elapsed===1800)return;notObserved=!notObserved;if(notObserved){continuing=false;assignInterval(indexAt(elapsed),"not_observed");}updateTimer();});
 $("finish-collection").addEventListener("click",()=>{if(elapsed!==1800||!active)return;if(pending.size||windows.size){error("Resolve open opportunities and unobservable periods before review.");return;}active=false;reviewing=true;stopClock();showStage("review");renderReview();error("");});
 $("resume-collection").hidden=true; // Replay ended; correction controls are in review.
 $("submit-observation").addEventListener("click",async()=>{
  if(locked||submitting||!reviewing)return;error("");
  try{validateObservation(record);}catch(e){error(e.message);return;}
  submitting=true;$("submit-observation").disabled=true;
  try{const x=await api("submit",{session,record});showStored(x.submission);}
  catch(e){error(e.message);}finally{submitting=false;$("submit-observation").disabled=locked;}
 });
 $("back-to-schedule").addEventListener("click",()=>{if(locked){showStage("submitted");return;}if(active||reviewing){error("Finish or reload this fictional session before returning.");return;}showStage("brief");});
 $("submitted-back").addEventListener("click",()=>showStage("submitted"));
 document.addEventListener("visibilitychange",()=>{if(document.hidden){continuing=false;notObserved=true;if(active&&elapsed<1800)assignInterval(indexAt(elapsed),"not_observed");}else if(active){notObserved=false;updateTimer();}});
 window.addEventListener("pagehide",stopClock,{once:true});
 if(packet.submitted)showStored(packet.submitted);else showStage("brief");
}
