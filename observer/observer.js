import { mountDeliveryReviewer } from '/shared/delivery-reliability.mjs?v=20261205-copy2';
import { mountSpringPlanner } from "/shared/spring-planner.mjs?v=20261218-months";
import { REAL_SESSION, calculateFidelity, calculateStudentBehavior, formatClock } from "/observe/observation-model.mjs";
import { editReviewOpportunity } from "/observe/review-resolution.mjs";

const SUPABASE_URL = "https://vyiwwwmcoahwkgiictmc.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Mp2ASOgrx0Yx8Bp-Fz3AAg_V5Gl0I4W";
const DENVER_TODAY = () => new Intl.DateTimeFormat("en-CA",{timeZone:"America/Denver",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const SESSION_HANDOFF_KEY = "mr-observer-auth-handoff-v1";
const CANONICAL_ORIGIN = "https://www.missionreinforceable.com";

const $ = (id) => document.getElementById(id);
const views = ["loading-view","login-view","unauthorized-view","portal-view","session-view"].map($);
let client = null;
let observerId = null;
let clearanceStatus = "pending";
let observerType = null;
let onlineTrainingComplete = false;
let currentPacket = null;
let practiceMode = false;
/* SIMULATED calibration plan; NOT the actual filmed student's BIP. */
const PRACTICE_TARGETS = [
{id:"sam-prevent",domain:"Prevent",description:"When individual work begins or resumes, give Sam a short specific first-step cue and ensure materials are available."},
{id:"sam-teach",domain:"Teach",description:"When Sam is stuck or disengaged, prompt a specific help or short-break request rather than only repeating the demand."},
{id:"sam-reinforce",domain:"Reinforce",description:"After an appropriate request or first observable return to work, promptly acknowledge and support the response."},
{id:"sam-respond",domain:"Respond",description:"During disengagement, respond calmly and privately and offer a small achievable step back to work without public correction."}
];
const PRACTICE_SECONDS=292;
const PRACTICE_INTERVALS=20;
const SAM_BIP = {
  summary:"Simulated BIP designed for scoring practice with the 4:52 Sam classroom video. It is not the actual student's behavior plan.",
  hypothesis:"Training hypothesis only: work-start demands may be associated with disengagement. The student's behavioral function is not established by this video.",
  examples:"Examples: head resting on desk; sustained arms-folded posture with gaze away from work. Nonexamples: looking up to listen, changing activity on teacher direction, or a brief glance away.",
  prevent:"Provide a short task-start direction and accessible materials; offer one manageable first step.",
  teach:"Model a specific appropriate help or short-break request if Sam appears stuck.",
  reinforce:"Respond promptly to a request and acknowledge the first observable return to task.",
  respond:"Approach quietly, avoid a public lecture, and offer a small supported return or model an appropriate request."
};
function isPractice(){return practiceMode === true;}
function openPractice(){
 stopTimer();if(saveTimer)clearTimeout(saveTimer);collection=null;practiceMode=true;
 currentPacket={practice:true,phase:"practice",observer:{id:observerId,role:"primary"},slot:{id:"practice-session",case_code:"SAM PRACTICE",observation_date:DENVER_TODAY(),routine_label:"Independent writing",planned_start_time:"09:00",planned_end_time:"09:30",status:"scheduled"},setup:{target_routine:"Independent classroom work",target_behavior_definition:"During assigned independent work, record an occurrence when Sam rests his head on the desk or forearms, or sits with arms folded while looking away from the task materials for at least two consecutive seconds. Exclude looking up to listen, transitions directed by the teacher, page turning, and brief glances."},fidelity_targets:PRACTICE_TARGETS,record:null,ready_to_start:true};
 renderSession();show("session-view");
 $("session-status-help").textContent="Sam calibration practice only · never saved to dissertation data.";
  $("practice-bip-card").hidden=false;
  for(const key of ["summary","hypothesis","examples","prevent","teach","reinforce","respond"]) $("practice-bip-"+key).textContent=SAM_BIP[key];
 $("start-live-observation").textContent="Start Practice Observation";
}

let collection = null;
let timer = null;
let audioContext = null;
let cueAudio = null;
let saveTimer = null;
let draftSaveTail = Promise.resolve(true);

function show(viewId) {
  views.forEach((el) => { el.hidden = el.id !== viewId; });
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
}
function dateLabel(value) {
  const date = new Date(value + "T12:00:00");
  return new Intl.DateTimeFormat(undefined,{weekday:"long",month:"short",day:"numeric"}).format(date);
}
function timeLabel(value) {
  if (!value) return "—";
  const [h,m]=String(value).slice(0,5).split(":").map(Number);
  return `${h%12||12}:${String(m).padStart(2,"0")} ${h<12?"AM":"PM"}`;
}
function roleLabel(slot,id) {
  if (slot.secondary_observer_id === id) {
    if (slot.secondary_role === "formal_ioa") return "Formal IOA";
    if (slot.secondary_role === "supported_calibration") return "Supported calibration";
    if (slot.secondary_role === "calibration_and_ioa") return "Calibration + IOA";
    return "Secondary observer";
  }
  return "Primary observer";
}
function humanStatus(status) {
  return String(status||"").replaceAll("_"," ").replace(/\b\w/g,(x)=>x.toUpperCase());
}
function canOpenSlot(slot) {
  return ["scheduled","confirmed","completed"].includes(slot.status);
}
function canStartSlot(slot) {
  const activeToday=slot.observation_date===DENVER_TODAY()
    && ["scheduled","confirmed"].includes(slot.status);
  if(!activeToday) return false;
  if(clearanceStatus==="revoked") return false;
  if(observerType==="primary_researcher") return true;
  if(clearanceStatus==="cleared") return true;
  if(slot.secondary_role!=="supported_calibration") return false;
  if(slot.primary_observer_id===observerId) return onlineTrainingComplete;
  return slot.secondary_observer_id===observerId;
}
// Official assignments only; availability and provisional role plans stay in the sign-up calendar.
let plannedPractice=[],assignedSlots=[],selectedScheduleDate=null,nextAssignedDate=null;
function renderAssignments(slots) {
  if(Array.isArray(slots)){
    assignedSlots=slots.filter(slot=>slot.primary_observer_id===observerId||slot.secondary_observer_id===observerId)
      .sort((a,b)=>String(a.observation_date).localeCompare(String(b.observation_date))||String(a.planned_start_time).localeCompare(String(b.planned_start_time)));
  }
  const today=DENVER_TODAY(),day=selectedScheduleDate||today;
  const daily=assignedSlots.filter(slot=>slot.observation_date===day);
  $("schedule-date").value=day;
  $("schedule-day-label").textContent=(day===today?"Today · ":"")+dateLabel(day);
  $("schedule-day-count").textContent=daily.length+" assigned observation"+(daily.length===1?"":"s");
  nextAssignedDate=assignedSlots.find(slot=>slot.observation_date>day&&!["cancelled","needs_reschedule"].includes(slot.status))?.observation_date||null;
  const upcoming=plannedPractice.find(s=>s.observation_date>day)?.observation_date;
  if(upcoming&&(!nextAssignedDate||upcoming<nextAssignedDate))nextAssignedDate=upcoming;
  $("next-assignment-day").hidden=!nextAssignedDate;
  $("next-assignment-label").textContent=nextAssignedDate?"Next assigned day: "+dateLabel(nextAssignedDate):"";
  $("assignment-list").innerHTML=daily.length?daily.map(slot=>{
    const role=roleLabel(slot,observerId),open=canOpenSlot(slot),isToday=slot.observation_date===today;
    const action=slot.status==="completed"?"View completed":isToday&&canStartSlot(slot)?"Open briefing":"View session";
    const status=slot.status==="needs_assignment"&&slot.primary_observer_id?"Awaiting attendance confirmation":slot.status==="needs_reschedule"&&slot.attendance_status==="student_absent"?"Student absent · needs reschedule":humanStatus(slot.status);
    return `<article class="assignment-card ${escapeHtml(slot.status)}">
      <div class="assignment-main">
        <strong>${escapeHtml(timeLabel(slot.planned_start_time))}–${escapeHtml(timeLabel(slot.planned_end_time))} · ${escapeHtml(slot.case_code_snapshot||"Case")}</strong>
        <span>${escapeHtml(slot.routine_label_snapshot||"Routine")}</span>
        <small>${escapeHtml(status)}</small>
      </div>
      <div class="assignment-actions">
        <span class="assignment-role">${escapeHtml(role)}</span>
        ${open?`<button class="primary-button open-session" data-slot="${escapeHtml(slot.id)}" type="button">${escapeHtml(action)}</button>`:""}
      </div>
    </article>`;
  }).join(""):'<p class="empty-state">No observations assigned for '+(day===today?"today":"this day")+'. Use the calendar below to check availability.</p>';
  const plans=plannedPractice.filter(s=>s.observation_date===day&&!daily.some(d=>d.case_code_snapshot===s.case_code&&d.planned_start_time===s.start));
  const panel=$("planned-practice"),e=escapeHtml;
  panel.replaceChildren();
  if(plans.length){
    if(!daily.length)$("assignment-list").replaceChildren();
    $("schedule-day-count").textContent=daily.length+" live · "+plans.length+" planned";
    panel.innerHTML='<p><strong>Planned visits · Practice only</strong><br>These visits are not open for live collection. Practice scores are discarded.</p>';
    for(const s of plans){
      const card=document.createElement("article");
      card.className="assignment-card";
      card.innerHTML=`<div class="assignment-main"><strong>${e(timeLabel(s.start))}–${e(timeLabel(s.end))} · ${e(s.case_code)}</strong><span>${e(s.school)}</span><small>${s.confirmed?"Time set":"Time pending confirmation"}</small></div><div class="case-tools"><button type="button" class="secondary-button">Review</button><button type="button" class="primary-button">Practice</button></div>`;
      const [review,practice]=card.querySelectorAll("button");
      review.onclick=()=>openMyCase(s.case_code,false);
      practice.onclick=()=>openMyCase(s.case_code,true);
      panel.append(card);
    }
  }
  $("assignment-list").querySelectorAll(".open-session").forEach(button=>button.addEventListener("click",()=>openSession(button.dataset.slot)));
}

// Private, server-filtered notices. Acknowledgment is not a research observation or a confirmation of travel.
let noticeLoad=0;
let accessGeneration=0;
// Remove private data from the page as soon as access is lost. Invalidate pending loads.
function clearObserverAccess(){
  resetCaseList();
  $("behavior-examples-text").textContent="";
  $("target-occurred").textContent="TARGET BEHAVIOR OCCURRED";
 accessGeneration++;noticeLoad++;
 stopTimer();
 if(saveTimer){clearTimeout(saveTimer);saveTimer=null;}
 observerId=null;clearanceStatus="pending";observerType=null;onlineTrainingComplete=false;
 plannedPractice=[];$("planned-practice").replaceChildren();assignedSlots=[];selectedScheduleDate=null;nextAssignedDate=null;
 $("schedule-date").value="";$("schedule-day-label").textContent="";$("schedule-day-count").textContent="";$("next-assignment-label").textContent="";$("next-assignment-day").hidden=true;$("schedule-notices-wrap").hidden=true;
 $("observer-training").open=false;$("observer-additional-tools").open=false;
 currentPacket=null;collection=null;practiceMode=false;
 try{sessionStorage.removeItem(SESSION_HANDOFF_KEY);}catch{}
 const planner=$("spring-planner-observer");planner?._mrPlannerAbort?.abort();
 const reviewer=$("observer-delivery-reliability");if(reviewer){reviewer._drToken=null;reviewer.onclick=null;reviewer.onsubmit=null;}
 for(const id of ["spring-planner-observer","observer-delivery-reliability","schedule-notices","assignment-list","manual-case-select","preflight-targets","fidelity-list","review-fidelity-list"])if($(id))$(id).innerHTML="";
 for(const id of ["observer-name","training-status-label","training-status-help","readiness-status","readiness-help","manual-message","session-title","session-meta","session-role","session-status","session-status-help","session-routine","session-behavior","collector-case","collector-behavior-definition","autosave-status","review-fidelity-percent","review-opportunity-percent","review-opportunity-count","review-behavior-percent","review-error","start-error","submitted-title","submitted-help"])if($(id))$(id).textContent="";
 for(const id of ["manual-reason","observation-note"])if($(id))$(id).value="";
 $("manual-controls").hidden=true;$("research-admin-return").hidden=true;
 show("login-view");
}
async function loadScheduleNotices(){
 const root=$("schedule-notices");
 if(!root)return;
 const token=++noticeLoad;
 $("schedule-notices-wrap").hidden=true;
 root.innerHTML='<p class="empty-state">Checking schedule notices…</p>';
 try{
  const result=await client.rpc("research_observer_spring_notices");
  if(result.error)throw result.error;
  if(token!==noticeLoad||$("portal-view").hidden)return;
  const rows=Array.isArray(result.data)?result.data:[];
  $("schedule-notices-wrap").hidden=rows.length===0;
  root.innerHTML=rows.length?rows.map(n=>'<article class="mrp-observer-notice"><div><strong>Observation will not take place</strong><p>'+escapeHtml(dateLabel(n.observation_date))+' · '+escapeHtml(timeLabel(n.planned_start))+'–'+escapeHtml(timeLabel(n.planned_end))+'</p><small>Do not travel. Check updated assignments.</small></div>'+(n.acknowledged_at?'<span class="mrp-notice-ack">Acknowledged</span>':'<button type="button" class="mrp-button" data-ack-notice="'+escapeHtml(n.id)+'">Acknowledge</button>')+'</article>').join(''):'<p class="empty-state">No recent schedule notices.</p>';
  root.querySelectorAll('[data-ack-notice]').forEach(button=>button.addEventListener('click',async()=>{
   button.disabled=true;
   try{const response=await client.rpc("research_observer_ack_spring_notice",{target_notice_id:button.dataset.ackNotice});if(response.error)throw response.error;await loadScheduleNotices();}
   catch(err){button.disabled=false;window.alert(err.message||'Could not acknowledge notice.');}
  }));
 }catch(err){if(token===noticeLoad){$("schedule-notices-wrap").hidden=false;root.innerHTML='<p class="empty-state">Schedule notices could not load. Refresh and contact the researcher before traveling.</p>';}}
}
async function loadPortal() {
  practiceMode=false;
  stopTimer();
  show("loading-view");
  const generation=++accessGeneration;
  const session=(await client.auth.getSession()).data.session;
  if(generation!==accessGeneration)return;
  if (!session) { clearObserverAccess(); return; }

  const account=await client.from("research_observer_accounts")
    .select("observer_id,active")
    .eq("auth_user_id",session.user.id)
    .eq("active",true)
    .maybeSingle();
  if(generation!==accessGeneration)return;
  if (account.error || !account.data) { clearObserverAccess();show("unauthorized-view"); return; }

  observerId=account.data.observer_id;
  const [observer,clearance,slots,attempts,feedback,questions]=await Promise.all([
    client.from("research_observers").select("display_name,observer_code,observer_type").eq("id",observerId).maybeSingle(),
    client.from("research_observer_clearance").select("clearance_status,clearance_note").eq("observer_id",observerId).maybeSingle(),
    client.from("research_observation_schedule_slots")
      .select("*")
      .gte("observation_date",new Date(Date.now()-7*86400000).toISOString().slice(0,10))
      .order("observation_date",{ascending:true}),
    client.from("observer_training_attempts").select("case_id,qualified,submitted_at").order("submitted_at",{ascending:false}),
    client.from("observer_training_feedback").select("id,submitted_at").order("submitted_at",{ascending:false}).limit(1),
    client.from("observer_training_questions").select("id,submitted_at").order("submitted_at",{ascending:false}).limit(1)
  ]);
  if(generation!==accessGeneration)return;
  if (observer.error || clearance.error || slots.error || attempts.error || feedback.error || questions.error) {
    clearObserverAccess();show("unauthorized-view");
    return;
  }

  $("observer-name").textContent=observer.data?.display_name||"Observer";
  observerType=observer.data?.observer_type||null;
  $("research-admin-return").hidden=observerType!=="primary_researcher";
  clearanceStatus=clearance.data?.clearance_status||"pending";

  const latestByCase={};
  for(const row of attempts.data||[]) if(!latestByCase[row.case_id]) latestByCase[row.case_id]=row;
  const nora=latestByCase.nora, kai=latestByCase.kai;
  const onlineComplete=Boolean(nora?.qualified===true&&kai?.qualified===true&&(feedback.data||[]).length&&(questions.data||[]).length);
  onlineTrainingComplete=onlineComplete;
  const anyTraining=Boolean((attempts.data||[]).length||(feedback.data||[]).length||(questions.data||[]).length);
  if(observerType==="primary_researcher"){
    $("training-status-label").textContent="Researcher access";
    $("training-status-help").textContent="Training not required for primary researcher.";
  }else if(clearanceStatus==="cleared"){
    $("training-status-label").textContent="Training complete";
    $("training-status-help").textContent="You are cleared for independent observations.";
  }else if(kai&&kai.qualified===false){
    $("training-status-label").textContent="Qualification needs review";
    $("training-status-help").textContent="Contact Jess to review your attempt.";
  }else if(onlineComplete){
    $("training-status-label").textContent="Online qualification complete";
    $("training-status-help").textContent="Field calibration is still required before independent collection.";
  }else if(anyTraining){
    $("training-status-label").textContent="Training in progress";
    $("training-status-help").textContent="Continue your asynchronous observer training.";
  }else{
    $("training-status-label").textContent="Training not started";
    $("training-status-help").textContent="Complete the asynchronous training before live data collection.";
  }

  const calibrationAssignment=(slots.data||[]).some((slot)=>
    slot.secondary_role==="supported_calibration"
    && ["scheduled","confirmed"].includes(slot.status)
    && (slot.primary_observer_id===observerId||slot.secondary_observer_id===observerId)
  );
  if (observerType==="primary_researcher" && clearanceStatus!=="revoked") {
    $("readiness-status").textContent="Researcher collection access ready";
    $("readiness-help").textContent="Eligible for primary or paired observations.";
  } else if (clearanceStatus==="cleared") {
    $("readiness-status").textContent="Cleared for independent observations";
    $("readiness-help").textContent="Open an assigned session on its scheduled date to collect data.";
  } else if (clearanceStatus==="revoked") {
    $("readiness-status").textContent="Recalibration required";
    $("readiness-help").textContent="Do not collect independently until Jess clears you again.";
  } else if (calibrationAssignment && (onlineComplete || (slots.data||[]).some((slot)=>slot.secondary_role==="supported_calibration"&&slot.secondary_observer_id===observerId))) {
    $("readiness-status").textContent="Field calibration ready";
    $("readiness-help").textContent="Your supported calibration session can be collected before independent clearance.";
  } else {
    $("readiness-status").textContent="Live collection locked";
    $("readiness-help").textContent=onlineComplete
      ?"Complete supported field calibration."
      :"Complete training and calibration before independent collection.";
  }

  const requestedDay=new URLSearchParams(location.search).get("date");
  if(!selectedScheduleDate&&/^\d{4}-\d\d-\d\d$/.test(requestedDay))selectedScheduleDate=requestedDay;
  renderAssignments(slots.data||[]);
  void loadRehearsals();
  show("portal-view");
  void loadScheduleNotices();
  mountDeliveryReviewer($("observer-delivery-reliability"),client);
  mountSpringPlanner($("spring-planner-observer"),client,{researcherPreview:observerType==="primary_researcher"&&clearanceStatus!=="revoked"});

  const next=new URL(window.location.href).searchParams.get("next");
  if(next==="/observe/"||next==="/observe") window.location.replace(CANONICAL_ORIGIN+"/observe/");
}

function isRehearsal(){return currentPacket?.rehearsal===true;}
function leaveRehearsal(){
  if(!isRehearsal())return;
  stopTimer();clearTimeout(saveTimer);collection=null;currentPacket=null;
}
let rehearsalLoad=0;
function resetCaseList(message=""){
  $("rehearsal-links").replaceChildren();
  $("case-guide").replaceChildren();
  $("case-guide").hidden=true;
  $("case-list-status").textContent=message;
}
async function assignedPackets(){
  const result=await client.rpc("research_observer_rehearsal_packets");
  if(result.error||!Array.isArray(result.data))throw Error("Could not load cases");
  return result.data;
}
const caseSummary=item=>{
  const start=item.fidelity_targets.filter(t=>/^start given/i.test(t.domain)).length;
  return (start?"Start Given + ":"")+(item.fidelity_targets.length-start)+" fidelity targets";
};
function showCaseGuide(item){
  const guide=$("case-guide"),first=item.fidelity_targets[0],e=escapeHtml;
  guide.innerHTML=`
    <div class="case-tools"><button class="text-button" type="button" data-close>‹ All cases</button>
      <button type="button" class="primary-button" data-try>Practice Observation</button></div>
    <p class="eyebrow">${e(item.case_code)} · 30 minutes</p>
    <h3 tabindex="-1">${e(item.setup.target_routine)}</h3>
    <div class="case-behavior"><p class="eyebrow">Student behavior · 15-second intervals</p>
      <h4>${e(first.behavior_label)}</h4><p>${e(item.setup.target_behavior_definition)}</p>
      <strong>Examples and nonexamples</strong><p>${e(first.behavior_examples)}</p>
      <p>Mark the interval once if any target occurs. Use Not observable when you cannot observe the student.</p></div>
    <h3>Teacher fidelity</h3>
    <p>Score each opportunity independently. If the opportunity occurs and the teacher misses it, select <strong>Not Implemented as Written</strong>. If no opportunity occurs, leave the item unscored and check it at review.</p>
    ${item.fidelity_targets.map(t=>`<article class="case-step"><h4>${e(t.domain)}</h4><strong>${e(t.description)}</strong><p>${e(t.guide)}</p></article>`).join("")}
    <div class="case-talk"><strong>Before you go in</strong><p>Score one continuing interaction once per applicable strategy. A teacher action may meet two different targets. A new episode follows reengagement. Student compliance is not required. Leave uncertain events unscored and describe them at review.</p></div>
    <div class="case-tools"><button type="button" class="secondary-button" data-close>Back to cases</button>
    <button type="button" class="primary-button" data-try>Practice Observation</button></div>`;
  guide.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>{
    guide.hidden=true;guide.replaceChildren();
    $("my-cases").scrollIntoView();
    Array.from($("rehearsal-links").querySelectorAll("[data-review]")).find(x=>x.dataset.review===item.case_code)?.focus({preventScroll:true});
  });
  guide.querySelectorAll("[data-try]").forEach(b=>b.onclick=()=>openMyCase(item.case_code,true));
  guide.hidden=false;guide.querySelector("h3").focus({preventScroll:true});guide.scrollIntoView();
}
async function openMyCase(code,practice){
  const generation=accessGeneration,request=++rehearsalLoad;
  const valid=()=>generation===accessGeneration&&request===rehearsalLoad&&!$("portal-view").hidden;
  try{
    const item=(await assignedPackets()).find(x=>x.case_code===code);
    if(!valid())return;
    if(!item){await loadRehearsals();$("my-cases").scrollIntoView();return;}
    if(practice)openRehearsal(item);else showCaseGuide(item);
  }catch{if(valid())resetCaseList("Can’t verify your assignment. Refresh My Cases and try again.");}
}
async function loadRehearsals(){
  const generation=accessGeneration,request=++rehearsalLoad;
  resetCaseList("Checking assigned cases…");
  try{
    const data=await assignedPackets();
    if(generation!==accessGeneration||request!==rehearsalLoad)return;
    const plans=await client.rpc("research_observer_planned_practice").then(r=>r.data,()=>null);
    if(generation!==accessGeneration||request!==rehearsalLoad)return;
    plannedPractice=Array.isArray(plans)?plans.filter(s=>data.some(item=>item.case_code===s.case_code)):[];
    renderAssignments();
    if(!Array.isArray(plans))$("planned-practice").textContent="Planned visits unavailable. Refresh My Cases to retry.";
    $("case-list-status").textContent=data.length?"Practice is separate from live data. Start a real observation from My Day Schedule.": "No cases to review yet. Cases appear after clearance and assignment by Jess. Signing up for a date only indicates availability.";
    for(const item of data){
      const card=document.createElement("article"),e=escapeHtml;
      card.className="my-case-card";
      card.innerHTML=`<p class="eyebrow">${e(item.case_code)}</p>
        <h3>${e(item.fidelity_targets[0].behavior_label)}</h3>
        <p>${e(caseSummary(item))} · 30 min</p>
        <div class="case-tools"><button type="button" class="secondary-button" data-review>Review Case</button>
        <button type="button" class="primary-button" data-try>Practice Observation</button></div>`;
      const review=card.querySelector("[data-review]"),practice=card.querySelector("[data-try]");
      review.dataset.review=item.case_code;
      review.setAttribute("aria-label","Review Case · "+item.case_code);
      practice.setAttribute("aria-label","Practice Observation · "+item.case_code);
      review.onclick=()=>openMyCase(item.case_code,false);
      practice.onclick=()=>openMyCase(item.case_code,true);
      $("rehearsal-links").append(card);
    }
    if(location.hash==="#my-cases"&&!$("portal-view").hidden)$("my-cases").scrollIntoView();
  }catch{if(generation===accessGeneration&&request===rehearsalLoad)resetCaseList("Can’t load cases. Refresh My Cases to try again.");}
}
$("refresh-my-cases").onclick=()=>loadRehearsals();
async function backToCases(){
  leaveRehearsal();
  await loadPortal();
  if(!$("portal-view").hidden)$("my-cases").scrollIntoView();
}
$("restart-rehearsal").onclick=async()=>{
  if(!isRehearsal())return;
  const code=currentPacket.caseCode;
  leaveRehearsal();show("portal-view");await openMyCase(code,true);
};
function openRehearsal(item){
      stopTimer();clearTimeout(saveTimer);collection=null;practiceMode=false;
      currentPacket={rehearsal:true,caseCode:item.case_code,phase:"practice",observer:{role:"primary"},ready_to_start:true,record:null,
        setup:item.setup,fidelity_targets:item.fidelity_targets,
        slot:{case_code:"PRACTICE · "+item.case_code,status:"scheduled",observation_date:DENVER_TODAY(),routine_label:item.setup.target_routine,planned_start_time:"00:00",planned_end_time:"00:30"}};
      $("practice-bip-card").hidden=true;$("start-error").textContent="";
      renderSession();show("session-view");
      $("session-meta").textContent=item.setup.target_routine+" · 30-minute rehearsal";
      $("session-status").textContent="Practice only";
      $("session-status-help").textContent="Use simulated observations. Nothing is saved. Skip to review at any time.";
      $("start-live-observation").textContent="Start practice";
      window.scrollTo(0,0);
}
$("rehearsal-review").addEventListener("click",()=>{
  if(!isRehearsal()||!collection||collection.reviewComplete)return;
  for(let i=currentIntervalIndex();i<collection.intervals.length;i++)collection.intervals[i]??="not_observed";
  collection.savedElapsed=REAL_SESSION.durationSeconds;
  finishCollection();window.scrollTo(0,0);
});
async function openSession(slotId) {
  practiceMode=false;
  $("practice-bip-card").hidden=true;
  $("start-error").textContent="";
  show("loading-view");
  const generation=accessGeneration;
  const result=await client.rpc("research_observer_observation_packet",{target_slot_id:slotId});
  if(generation!==accessGeneration)return;
  if (result.error) {
    show("portal-view");
    window.alert(result.error.message);
    return;
  }
  collection=null;currentPacket=result.data;
  renderSession();
  show("session-view");
  window.scrollTo(0,0);
}

function usesOpportunityChecklist(packet=currentPacket) {
  return packet?.fidelity_targets?.[0]?.observation_version==="opportunities_v1";
}
function guideFor(target) {
  return target.guide ? '<details class="observer-guide"><summary>Scoring guide</summary>'+escapeHtml(target.guide)+'</details>' : '';
}
function renderSession() {
  $("restart-rehearsal").hidden=!isRehearsal();
  $("back-to-schedule").textContent=isRehearsal()?"← Back to My Cases":"← Back to my schedule";
  $("submitted-back").textContent=isRehearsal()?"Back to My Cases":"Back to My Schedule";
  const first=currentPacket.fidelity_targets?.[0];
  const custom=usesOpportunityChecklist();
  $("rehearsal-review").hidden=!isRehearsal();
  $("submit-observation").textContent=isRehearsal()?"Finish practice":"Submit Observation";
  $("autosave-status").textContent=isRehearsal()?"Practice only · Nothing saved":"Autosave ready";
  $("target-occurred").classList.remove("marked");
  for(const id of ["continuing-toggle","not-observed-toggle"])$(id).setAttribute("aria-pressed","false");
  $("outcome-help").hidden=custom;
  $("episode-help").hidden=!custom;
  $("opportunity-label").textContent=first?.scoring_revision==="2027-01-01"?"Primary · Opportunity fidelity":"Opportunity fidelity · recorded opportunities";
  $("behavior-examples").hidden=!first?.behavior_examples;
  $("behavior-examples-text").textContent=first?.behavior_examples||"";
  $("target-occurred").innerHTML=custom?'<span id="occurrence-cue">Tap if any occurred</span><span>'+escapeHtml(first.behavior_label)+'</span>':'TARGET BEHAVIOR OCCURRED';
  const packet=currentPacket;
  const slot=packet.slot;
  $("session-title").textContent=`${slot.case_code||"Case"} · ${dateLabel(slot.observation_date)}`;
  $("session-meta").textContent=`${slot.routine_label||"Routine"} · ${timeLabel(slot.planned_start_time)}–${timeLabel(slot.planned_end_time)} · ${humanStatus(packet.phase)}`;
  $("session-role").textContent=packet.observer.role==="primary"
    ?(slot.secondary_role==="supported_calibration"?"Primary observer · Supported calibration":"Primary observer")
    :roleLabel({
    secondary_observer_id:packet.observer.id,
    secondary_role:slot.secondary_role
  },packet.observer.id);
  $("session-routine").textContent=packet.setup?.target_routine||slot.routine_label||"Routine";
  $("session-behavior").textContent=packet.setup?.target_behavior_definition||"Target behavior definition unavailable.";
  $("collector-case").textContent=slot.case_code||"Case";
  $("collector-behavior-definition").textContent=packet.setup?.target_behavior_definition||"";
  $("collector-behavior-name").textContent="Student target behavior";
  $("preflight-targets").innerHTML=(packet.fidelity_targets||[]).map((target)=>`
    <article><span>${escapeHtml(target.domain||"Fidelity")}</span><strong>${escapeHtml(target.description)}</strong>${guideFor(target)}</article>
  `).join("")||'<p class="message">No active fidelity targets are available.</p>';

  ["session-preflight","collection-view","review-view","submitted-view"].forEach((id)=>$(id).hidden=true);
  const record=packet.record;

  if (slot.status==="completed" || slot.observation_id) {
    $("session-status").textContent="Completed";
    $("session-status-help").textContent="Observation finalized.";
    $("submitted-title").textContent="Observation completed";
    $("submitted-help").textContent="The session has been finalized and linked automatically.";
    $("submitted-view").hidden=false;
    return;
  }
  if (record?.status==="submitted") {
    $("session-status").textContent="Submitted";
    $("session-status-help").textContent=slot.secondary_role
      ?"Your record is locked. Await paired submission."
      :"Your record has been submitted.";
    $("submitted-title").textContent="Your observation is submitted";
    $("submitted-help").textContent=slot.secondary_role
      ?"Comparison follows both submissions."
      :"The observation is waiting for finalization.";
    $("submitted-view").hidden=false;
    return;
  }

  $("session-status").textContent=packet.ready_to_start?"Ready for collection":"Not ready";
  $("session-status-help").textContent=packet.ready_to_start
    ?"Review the case information, test the audible cue, then start."
    :"Check clearance, date, phase, setup and checklist.";
  $("session-preflight").hidden=false;
  $("start-live-observation").disabled=!packet.ready_to_start;
  if (record?.status==="draft") {
    $("start-live-observation").textContent="Resume Observation";
  } else {
    $("start-live-observation").textContent="Start Observation";
  }
}

async function ensureAudio() {
  if (!cueAudio) {
    cueAudio=new Audio("/assets/game/audio/magic-click.mp3");
    cueAudio.preload="auto";
    cueAudio.volume=1;
  }
  if (!audioContext) {
    const AudioCtx=window.AudioContext||window.webkitAudioContext;
    if (AudioCtx) audioContext=new AudioCtx();
  }
  if (audioContext?.state!=="running") {
    try { await audioContext.resume(); } catch {}
  }
  return cueAudio;
}
async function beep() {
  const audio=await ensureAudio();

  if (audio) {
    try {
      audio.pause();
      audio.currentTime=0;
      audio.volume=1;
      await audio.play();
      return true;
    } catch {}
  }

  // Fallback if media playback is unavailable.
  const ctx=audioContext;
  if (!ctx || ctx.state!=="running") return false;
  const now=ctx.currentTime;
  const gain=ctx.createGain();
  gain.gain.setValueAtTime(.0001,now);
  gain.gain.exponentialRampToValueAtTime(.18,now+.01);
  gain.gain.exponentialRampToValueAtTime(.0001,now+.35);
  gain.connect(ctx.destination);
  for (const [offset,freq] of [[0,660],[.09,880],[.18,1175]]) {
    const osc=ctx.createOscillator();
    osc.type="triangle";
    osc.frequency.setValueAtTime(freq,now+offset);
    osc.connect(gain);
    osc.start(now+offset);
    osc.stop(now+offset+.16);
  }
  return true;
}

function blankIntervals() { return Array(REAL_SESSION.intervalCount).fill(null); }
function normalizeIntervals(values=[]) {
  const result=blankIntervals();
  values.slice(0,REAL_SESSION.intervalCount).forEach((value,index)=>{ result[index]=value||null; });
  return result;
}
function markAwayIntervals(intervals,fromElapsed,toElapsed) {
  const from=Math.max(0,Math.min(REAL_SESSION.durationSeconds,Number(fromElapsed)||0));
  const to=Math.max(from,Math.min(REAL_SESSION.durationSeconds,Number(toElapsed)||0));
  const startIndex=Math.min(REAL_SESSION.intervalCount-1,Math.floor(from/REAL_SESSION.intervalSeconds));
  const activeIndex=Math.min(REAL_SESSION.intervalCount-1,Math.floor(to/REAL_SESSION.intervalSeconds));
  const endIndex=to>=REAL_SESSION.durationSeconds ? REAL_SESSION.intervalCount-1 : activeIndex-1;
  let marked=0;
  for (let index=startIndex;index<=endIndex;index++) {
    if (!intervals[index]) {
      intervals[index]="not_observed";
      marked+=1;
    }
  }
  return marked;
}
function startCollectionState(record,fidelityOutcomes={},fidelityOpportunities=[]) {
  const savedElapsed=Math.min(isPractice()?PRACTICE_SECONDS:REAL_SESSION.durationSeconds,Math.max(0,Number(record?.elapsed_seconds||0)));
  const parsedStart=Date.parse(record?.started_at||"");
  const startedAtMs=Number.isFinite(parsedStart) ? parsedStart : Date.now()-(savedElapsed*1000);
  const wallElapsed=Math.min(
    isPractice()?PRACTICE_SECONDS:REAL_SESSION.durationSeconds,
    Math.max(savedElapsed,Math.max(0,Math.floor((Date.now()-startedAtMs)/1000)))
  );
  const intervals=normalizeIntervals(record?.interval_scores||[]);
  const awayMarked=markAwayIntervals(intervals,savedElapsed,wallElapsed);
  const activeIndex=Math.min((isPractice()?PRACTICE_INTERVALS:REAL_SESSION.intervalCount)-1,Math.floor(wallElapsed/REAL_SESSION.intervalSeconds));
  return {
    savedElapsed,
    startedAtMs,
    endedAt:new Date(startedAtMs+((isPractice()?PRACTICE_SECONDS:REAL_SESSION.durationSeconds)*1000)).toISOString(),
    fidelityScores:{...(record?.fidelity_scores||{})},
    fidelityOutcomes:{...(fidelityOutcomes||{})},
    fidelityOpportunities:[...(fidelityOpportunities||record?.fidelity_opportunities||[])],
    pendingOpportunityTarget:null,
    reviewComplete:false,
    submitting:false,
    intervals,
    continuing:false,
    notObserved:false,
    lastInterval:activeIndex,
    hiddenAtElapsed:null,
    awayMarked
  };
}
async function beginCollection(){
 const p=currentPacket,btn=$("start-live-observation");
 if(btn.disabled||!p)return;
 btn.disabled=true;
 try{await startVerifiedCollection()}
 catch{if(currentPacket===p)$("start-error").textContent="Connection interrupted. Reconnect and reopen this visit to resume the saved draft."}
 finally{if(currentPacket===p&&!$("session-preflight").hidden)btn.disabled=false}
}
async function startVerifiedCollection() {
  $("start-error").textContent="";
  const generation=accessGeneration,packet=currentPacket;
  if(!packet)return;
  await ensureAudio();
  if(generation!==accessGeneration||currentPacket!==packet)return;
  if(isRehearsal()){
    $("start-live-observation").disabled=true;
    try{
      const latest=(await assignedPackets()).find(x=>x.case_code===packet.caseCode);
      if(generation!==accessGeneration||currentPacket!==packet)return;
      if(!latest)return void backToCases();
      if(JSON.stringify([latest.setup,latest.fidelity_targets])!==JSON.stringify([packet.setup,packet.fidelity_targets])){
        openRehearsal(latest);
        $("start-error").textContent="The checklist changed. Review the updated form before starting.";
        return;
      }
    }catch{
      if(currentPacket===packet){
        $("start-error").textContent="Can’t verify this assignment. Please reconnect and try again.";
        $("start-live-observation").disabled=false;
      }
      return;
    }
  }
  let record=currentPacket.record;
  if (!record && (isPractice()||isRehearsal())) {
    record={id:"practice-local",status:"draft",started_at:new Date().toISOString(),elapsed_seconds:0,fidelity_scores:{},interval_scores:[]};
    currentPacket.record=record;
  }
  if (!record) {
    const result=await client.rpc("research_observer_start_observation",{target_slot_id:currentPacket.slot.id});
    if(generation!==accessGeneration||currentPacket!==packet)return;
    if (result.error) { $("start-error").textContent=result.error.message; return; }
    record=result.data;
    currentPacket.record=record;
  }
  const [outcomeResult,opportunityResult]=isPractice()||isRehearsal()
    ? [{data:{},error:null},{data:[],error:null}]
    : await Promise.all([
    client.rpc("research_observer_get_fidelity_outcomes",{target_slot_id:currentPacket.slot.id}),
    client.rpc("research_observer_get_fidelity_opportunities",{target_slot_id:currentPacket.slot.id})
  ]);
  if(generation!==accessGeneration||currentPacket!==packet)return;
  if (outcomeResult.error || opportunityResult.error) { $("start-error").textContent="Could not load saved fidelity data. Please try again."; return; }
  if(record.status==="submitted"){renderSession();return;}
  collection=startCollectionState(record,outcomeResult.data||{},opportunityResult.data||[]);
  $("observation-note").value=record.observation_note||"";
  $("review-error").textContent="";
  $("review-save-status").textContent="";
  $("session-preflight").hidden=true;
  $("review-view").hidden=true;
  $("submitted-view").hidden=true;
  $("collection-view").hidden=false;
  $("finish-collection").disabled=true;
  renderFidelity();
  tick();
  if (collection.awayMarked>0) queueSave();
  if (elapsedSeconds()<(isPractice()?PRACTICE_SECONDS:REAL_SESSION.durationSeconds)) timer=setInterval(tick,250);
}

function elapsedSeconds() {
  if (!collection) return 0;
  const wallElapsed=Math.max(0,Math.floor((Date.now()-collection.startedAtMs)/1000));
  return Math.min(isPractice()?PRACTICE_SECONDS:REAL_SESSION.durationSeconds,Math.max(collection.savedElapsed,wallElapsed));
}
function currentIntervalIndex() {
  return Math.min((isPractice()?PRACTICE_INTERVALS:REAL_SESSION.intervalCount)-1,Math.floor(elapsedSeconds()/REAL_SESSION.intervalSeconds));
}
function finalizeBoundaryThrough(activeIndex) {
  if (collection.lastInterval<0) collection.lastInterval=activeIndex;
  while (collection.lastInterval<activeIndex) {
    const index=collection.lastInterval;
    if (!collection.intervals[index]) {
      collection.intervals[index]=collection.notObserved?"not_observed":collection.continuing?"occurred":"did_not_occur";
    }
    collection.lastInterval+=1;
    if (collection.notObserved) collection.intervals[collection.lastInterval]="not_observed";
    else if (collection.continuing) collection.intervals[collection.lastInterval]="occurred";
    beep();
    queueSave();
  }
}
function tick() {
  if (!collection || document.hidden || collection.reviewComplete) return;
  const elapsed=elapsedSeconds();
  const index=currentIntervalIndex();
  const previous=collection.lastInterval;
  finalizeBoundaryThrough(index);
  if(blockAt(previous*15)!==blockAt(index*15)&&currentPacket.fidelity_targets.some(t=>t.block_seconds===600))renderFidelity();
  $("elapsed-clock").textContent=formatClock(elapsed);
  $("interval-number").textContent=String(index+1);
  $("interval-total").textContent=String(isPractice()?PRACTICE_INTERVALS:REAL_SESSION.intervalCount);
  if(usesOpportunityChecklist()) $("occurrence-cue").textContent=collection.intervals[index]==="occurred"?"✓ Recorded this interval":"Tap if any occurred";
  $("target-occurred").classList.toggle("marked",collection.intervals[index]==="occurred");
  const within=elapsed%REAL_SESSION.intervalSeconds;
  $("interval-clock").textContent=elapsed>=(isPractice()?PRACTICE_SECONDS:REAL_SESSION.durationSeconds)?"00:00":formatClock(within===0?REAL_SESSION.intervalSeconds:REAL_SESSION.intervalSeconds-within);
  $("finish-collection").disabled=elapsed<(isPractice()?PRACTICE_SECONDS:REAL_SESSION.durationSeconds);
  $("finish-collection").textContent=elapsed<REAL_SESSION.durationSeconds
    ? (isPractice() ? "End & Review Practice" : `End & Review at 30:00 (${formatClock(REAL_SESSION.durationSeconds-elapsed)} left)`)
    : "End & Review Observation";
  if (elapsed>=(isPractice()?PRACTICE_SECONDS:REAL_SESSION.durationSeconds)) finishCollection();
}
function stopTimer() {
  if (timer) clearInterval(timer);
  timer=null;
}
function opportunityId() {
  return crypto.randomUUID ? crypto.randomUUID() : "opp-"+Date.now()+"-"+Math.random().toString(36).slice(2);
}
function opportunitiesFor(targetId) {
  return (collection?.fidelityOpportunities||[]).filter((event)=>event.target_id===targetId).sort((a,b)=>a.elapsed_seconds-b.elapsed_seconds);
}
function syncFidelityRollups(resolveNoOpportunity=false) {
  if (!collection) return;
  for (const target of currentPacket.fidelity_targets||[]) {
    const events=opportunitiesFor(target.id);
    if (!events.length) {
      if (resolveNoOpportunity) collection.fidelityScores[target.id]="no_opportunity";
      else delete collection.fidelityScores[target.id];
      delete collection.fidelityOutcomes[target.id];
      continue;
    }
    const allImplemented=events.every((event)=>event.implementation==="implemented");
    collection.fidelityScores[target.id]=allImplemented?"implemented":"not_implemented";
    if (!usesOpportunityChecklist() && allImplemented && events.every((event)=>event.desired_outcome)) {
      collection.fidelityOutcomes[target.id]=events.some((event)=>event.desired_outcome==="no")
        ?"no":events.some((event)=>event.desired_outcome==="unclear")?"unclear":"yes";
    } else delete collection.fidelityOutcomes[target.id];
  }
}
function opportunityFidelity() {
  const events=collection?.fidelityOpportunities||[];
  const implemented=events.filter((event)=>event.implementation==="implemented").length;
  const pendingOutcome=usesOpportunityChecklist()?0:events.filter((event)=>event.implementation==="implemented"&&!event.desired_outcome).length;
  return {total:events.length,implemented,pendingOutcome,percent:events.length?(implemented/events.length)*100:null};
}
function blockAt(sec){return Math.max(0,Math.min(2,Math.floor(sec/600)))}
function lockedForNow(t,events){
 return ((t.session_once||/^start given/i.test(t.domain||""))&&events.length>0)||(t.block_seconds===600&&events.some(e=>blockAt(e.elapsed_seconds)===blockAt(elapsedSeconds())));
}
function addFidelityOpportunity(targetId,implementation) {
  const target=currentPacket.fidelity_targets.find(t=>t.id===targetId);
  if(!target||collection.reviewComplete||lockedForNow(target,opportunitiesFor(targetId)))return;
  if((target.session_once||target.block_seconds===600)&&implementation==="not_implemented")return;
  collection.fidelityOpportunities.push({event_id:opportunityId(),target_id:targetId,elapsed_seconds:elapsedSeconds(),implementation,desired_outcome:null});
  collection.pendingOpportunityTarget=null;
  syncFidelityRollups(false);
  renderFidelity();
  queueSave();
}
function setFidelityOpportunityOutcome(eventId,outcome) {
  const event=(collection.fidelityOpportunities||[]).find((item)=>item.event_id===eventId);
  if (!event) return;
  if(event.implementation!=="implemented")return;
  event.desired_outcome=outcome;
  syncFidelityRollups(false);
  renderFidelity();
  queueSave();
}
function removeFidelityOpportunity(eventId) {
  collection.fidelityOpportunities=(collection.fidelityOpportunities||[]).filter((item)=>item.event_id!==eventId);
  syncFidelityRollups(false);
  renderFidelity();
  queueSave();
}
function renderFidelity() {
  const targets=currentPacket.fidelity_targets||[];
  const totals=opportunityFidelity();
  $("fidelity-progress").textContent=totals.total
    ? totals.implemented+"/"+totals.total+" opportunities implemented as written"+(totals.pendingOutcome?" · "+totals.pendingOutcome+" outcome rating(s) needed":"")
    : "No opportunities recorded yet";
  $("fidelity-list").innerHTML=targets.map((target)=> {
    const events=opportunitiesFor(target.id);
    const implemented=events.filter((event)=>event.implementation==="implemented").length;
    const rows=events.map((event)=>
      '<div class="opportunity-event">' +
      '<span class="opportunity-time">+'+formatClock(event.elapsed_seconds)+'</span>' +
      '<strong>'+(event.implementation==="implemented"?"Implemented as Written":"Not Implemented as Written")+'</strong>' +
      (usesOpportunityChecklist()?'':(event.implementation==="implemented"?'<div class="fidelity-outcome-actions">' : '<div class="fidelity-outcome-actions"><small>Desired outcome: Not applicable</small>') +
      (event.implementation==="implemented"?'<button type="button" data-opportunity-outcome="'+event.event_id+'" data-outcome="yes" class="'+(event.desired_outcome==="yes"?"selected":"")+'">Desired Outcome: Yes</button>' +
      '<button type="button" data-opportunity-outcome="'+event.event_id+'" data-outcome="no" class="'+(event.desired_outcome==="no"?"selected":"")+'">No</button>' +
      '<button type="button" data-opportunity-outcome="'+event.event_id+'" data-outcome="unclear" class="'+(event.desired_outcome==="unclear"?"selected":"")+'">Not clear</button>'
      : '') + '</div>') +
      '<button type="button" class="opportunity-remove" data-opportunity-remove="'+event.event_id+'" aria-label="Remove this opportunity">×</button>' +
      '</div>'
    ).join("");
    const locked=lockedForNow(target,events), timed=target.block_seconds===600;
    const showScoring=!locked&&(timed||!events.length||collection.pendingOpportunityTarget===target.id);
    const scoring=showScoring
      ? '<div class="opportunity-entry"><small>'+(target.session_once?"Once per observation":events.length?"New opportunity · timestamp will be added when scored":"Opportunity 1")+'</small><div class="fidelity-buttons">' +
        '<button type="button" data-opportunity-target="'+target.id+'" data-implementation="implemented">Implemented as Written</button>' +
        (target.session_once?'<small>Record once. Review any missing score at the end.</small>':timed?'<small>Score missed blocks at review after observing all 10 minutes.</small>':'<button type="button" data-opportunity-target="'+target.id+'" data-implementation="not_implemented">Not Implemented as Written</button>') +
        '</div></div>'
      : '';
    return '<article class="fidelity-item opportunity-fidelity-item">' +
      '<div><span>'+escapeHtml(target.domain||"Fidelity")+'</span><strong>'+escapeHtml(target.description)+'</strong>'+guideFor(target)+'<small>'+
      (events.length?implemented+"/"+events.length+" opportunities implemented as written":"No opportunity recorded yet")+'</small></div>' +
      '<div class="fidelity-response">'+rows+scoring +
      (locked?'<small>'+(target.session_once?"Session score recorded":timed?"Block recorded":"Start recorded")+'</small>':events.length&&!showScoring?'<button type="button" class="add-opportunity" data-add-opportunity="'+target.id+'">+ Add another opportunity</button>':'') +
      '</div></article>';
  }).join("");
  document.querySelectorAll("[data-opportunity-target]").forEach((button)=>button.addEventListener("click",()=>addFidelityOpportunity(button.dataset.opportunityTarget,button.dataset.implementation)));
  document.querySelectorAll("[data-add-opportunity]").forEach((button)=>button.addEventListener("click",()=>{
    collection.pendingOpportunityTarget=button.dataset.addOpportunity;
    renderFidelity();
  }));
  document.querySelectorAll("[data-opportunity-outcome]").forEach((button)=>button.addEventListener("click",()=>setFidelityOpportunityOutcome(button.dataset.opportunityOutcome,button.dataset.outcome)));
  document.querySelectorAll("[data-opportunity-remove]").forEach((button)=>button.addEventListener("click",()=>removeFidelityOpportunity(button.dataset.opportunityRemove)));
}
function setMode(which) {
  if (which==="continuing") {
    collection.continuing=!collection.continuing;
    if (collection.continuing) collection.notObserved=false;
  } else {
    collection.notObserved=!collection.notObserved;
    if (collection.notObserved) collection.continuing=false;
  }
  $("continuing-toggle").setAttribute("aria-pressed",String(collection.continuing));
  $("not-observed-toggle").setAttribute("aria-pressed",String(collection.notObserved));
  const index=currentIntervalIndex();
  if (collection.notObserved) collection.intervals[index]="not_observed";
  else if (collection.continuing) collection.intervals[index]="occurred";
  queueSave();
}
function markOccurred() {
  const index=currentIntervalIndex();
  collection.intervals[index]="occurred";
  collection.notObserved=false;
  $("not-observed-toggle").setAttribute("aria-pressed","false");
  if(usesOpportunityChecklist()) $("occurrence-cue").textContent="✓ Recorded this interval";
  $("target-occurred").classList.add("marked");
  queueSave();
}
function compactDraftIntervals() {
  const last=collection.intervals.reduce((idx,value,i)=>value?i:idx,-1);
  return last<0?[]:collection.intervals.slice(0,last+1);
}
function queueSave() {
  if(isRehearsal())return;
  if(!collection || collection.submitting) return;
  collection.unsaved=true;collection.editVersion=(collection.editVersion||0)+1;
  if(collection.reviewComplete&&!isPractice())$("review-save-status").textContent="Saving…";
  $("autosave-status").textContent="Saving…";
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer=setTimeout(saveDraft,450);
}
function saveDraft() {
  if(isRehearsal())return Promise.resolve(true);
  if(isPractice()) { $("autosave-status").textContent="Practice only · not saved to research data"; return Promise.resolve(true); }
  if (!collection || !currentPacket || currentPacket.record?.status==="submitted") return Promise.resolve(true);
  const generation=accessGeneration,packet=currentPacket,record=collection;
  const run=async()=>{
    if(generation!==accessGeneration||currentPacket!==packet||collection!==record||packet.record?.status==="submitted")return false;
    // Final review must keep no-opportunity scores. Drafts during collection may remain unresolved.
    syncFidelityRollups(record.reviewComplete===true);
    const scores={...record.fidelityScores},outcomes={...record.fidelityOutcomes};
    const opportunities=record.fidelityOpportunities.map(event=>({...event}));
    const intervals=compactDraftIntervals(),elapsed=elapsedSeconds();
    try{
      record.unsaved=true;
      const version=record.editVersion||0;
      const result=await client.rpc("research_observer_save_complete_draft",{
        target_slot_id:packet.slot.id,target_fidelity_scores:scores,target_interval_scores:intervals,
        target_elapsed_seconds:elapsed,target_fidelity_outcomes:outcomes,target_fidelity_opportunities:opportunities,
        target_note:record.reviewComplete?$("observation-note").value:null
      });
      if(generation!==accessGeneration||currentPacket!==packet||collection!==record)return false;
      if(result.error||!result.data?.id)throw Error("Draft not saved");
      record.savedElapsed=Math.max(record.savedElapsed,elapsed);
      if((record.editVersion||0)!==version)return false;
      record.unsaved=false;
      if(record.reviewComplete)$("review-save-status").textContent="Draft saved";
      const awayNote=record.awayMarked>0
        ? ` · ${record.awayMarked} interval${record.awayMarked===1?"":"s"} marked Not observed while away` : "";
      $("autosave-status").textContent=`Saved${awayNote}`;
      record.awayMarked=0;
      return true;
    }catch{
      if(generation===accessGeneration&&currentPacket===packet&&collection===record){
        record.unsaved=true;
        const msg="Draft not saved. Keep this tab open and reconnect to retry.";
        $("autosave-status").textContent=msg;
        if(record.reviewComplete)$("review-save-status").textContent=msg;
      }
      return false;
    }
  };
  // Serialize batches so an earlier autosave cannot overwrite a later reviewed record.
  const pending=draftSaveTail.then(run,run);
  draftSaveTail=pending.catch(()=>false);
  return pending;
}
function finalizeCompletedIntervals() {
  for (let i=0;i<(isPractice()?PRACTICE_INTERVALS:REAL_SESSION.intervalCount);i++) {
    if (!collection.intervals[i]) collection.intervals[i]=collection.notObserved?"not_observed":collection.continuing?"occurred":"did_not_occur";
  }
}
function finishCollection() {
  if (!collection || collection.reviewComplete || elapsedSeconds()<(isPractice()?PRACTICE_SECONDS:REAL_SESSION.durationSeconds)) return;
  collection.reviewComplete=true;
  stopTimer();
  collection.savedElapsed=isPractice()?PRACTICE_SECONDS:REAL_SESSION.durationSeconds;
  collection.endedAt=new Date(collection.startedAtMs+((isPractice()?PRACTICE_SECONDS:REAL_SESSION.durationSeconds)*1000)).toISOString();
  finalizeCompletedIntervals();
  syncFidelityRollups(true);
  if(saveTimer)clearTimeout(saveTimer);
  saveDraft();
  $("collection-view").hidden=true;
  $("review-view").hidden=false;
  $("resume-collection").hidden=true;
  renderReview();
}
function appendSessionReview(list,targets,note){
  targets.forEach((t,i)=>{
    if(!t.session_once || opportunitiesFor(t.id).length)return;
    const item=list.querySelectorAll(".opportunity-review-item")[i];
    const box=item.querySelector(".review-opportunity-list");
    const label="[Session "+t.target_key+"] ";
    const exclusions=["No opportunity","Unable to observe"];
    const existing=exclusions.find(x=>note.split("\n").includes(label+x));
    box.textContent=existing||"Review once for the entire observation. Mark a miss only if the full opportunity was observable and expected.";
    if(!existing)box.dataset.unresolved="true";
    const options=existing?[["undo","Change decision"]]:[["implemented","Implemented"],["not_implemented","Not implemented"],["exclude",exclusions[0]],["exclude",exclusions[1]]];
    for(const [value,title] of options){
      const b=document.createElement("button");
      b.type="button";b.className="secondary-button";b.textContent=title;b.dataset.sessionReview=value;
      b.onclick=()=>{
        if(collection.submitting||opportunitiesFor(t.id).length)return;
        const noteEl=$("observation-note");
        let next=noteEl.value.split("\n").filter(line=>!exclusions.some(x=>line===label+x)).join("\n");
        if(value==="exclude")next=[next,label+title].filter(Boolean).join("\n");
        if(next.length>noteEl.maxLength){$("review-error").textContent="Shorten the observation note to save this exclusion.";return;}
        if(value==="implemented"||value==="not_implemented"){
          collection.fidelityOpportunities.push({event_id:opportunityId(),target_id:t.id,elapsed_seconds:1799,implementation:value,desired_outcome:null});
        }
        $("review-error").textContent="";
        renderReview(next);queueSave();
      };
      box.appendChild(b);
    }
  });
}
function appendBlockReview(list,targets) {
  const target=targets.find(t=>t.block_seconds===600);
  if(!target)return;
  const box=document.createElement("div");
  box.className="observer-blocks";
  box.textContent="Positive attention • Add a missing score only for a complete block you observed.";
  for(let i=0;i<3;i++){
    const end=(i+1)*600;
    if(opportunitiesFor(target.id).some(e=>blockAt(e.elapsed_seconds)===i))continue;
    if(collection.intervals.slice(i*40,(i+1)*40).includes("not_observed"))continue;
    for(const implementation of ["implemented","not_implemented"]){
      const b=document.createElement("button");
      b.type="button";b.className="secondary-button";
      b.textContent=i*10+"–"+(i+1)*10+" min · "+(implementation==="implemented"?"Implemented":"Not implemented");
      b.onclick=()=>{
        if(collection.submitting)return;
        collection.fidelityOpportunities.push({event_id:opportunityId(),target_id:target.id,elapsed_seconds:end-1,implementation});
        syncFidelityRollups(true);
        renderReview($("observation-note").value);
        queueSave();
      };
      box.appendChild(b);
    }
  }
  if(box.children.length)list.appendChild(box);
}
function renderReview(noteOverride) {
  syncFidelityRollups(true);
  const targets=currentPacket.fidelity_targets||[];
  const noteValue=noteOverride===undefined ? (currentPacket.record?.observation_note||"") : noteOverride;
  $("review-fidelity-list").innerHTML=targets.map((target)=>{
    const events=opportunitiesFor(target.id);
    const implemented=events.filter(e=>e.implementation==="implemented").length;
    const rows=events.map(event=>{
      const outcome=event.implementation==="implemented"?event.desired_outcome:null;
      const buttons=[["yes","Yes"],["no","No"],["unclear","Not clear"]].map(([value,label])=>
        '<button type="button" class="review-outcome-button '+(outcome===value?'selected':'')+'" data-review-outcome="'+escapeHtml(event.event_id)+'" data-review-value="'+value+'" aria-pressed="'+String(outcome===value)+'">'+label+'</button>'
      ).join("");
      const scoreButtons=[["implemented","Implemented as Written"],["not_implemented","Not Implemented as Written"]].map(([value,label])=>
        '<button type="button" class="review-outcome-button '+(event.implementation===value?'selected':'')+'" data-review-implementation="'+escapeHtml(event.event_id)+'" data-review-value="'+value+'" aria-pressed="'+String(event.implementation===value)+'">'+label+'</button>'
      ).join("");
      return '<div class="review-opportunity-row"><span class="review-time">+'+formatClock(event.elapsed_seconds)+'</span>'+
        '<div class="review-outcome-field"><span class="review-outcome-label">Teacher implementation</span><div class="review-outcome-buttons">'+scoreButtons+'</div></div>'+
        (usesOpportunityChecklist()?'':event.implementation==="implemented"?'<div class="review-outcome-field"><span class="review-outcome-label">Desired outcome'+(!outcome?' · Please rate':'')+'</span><div class="review-outcome-buttons">'+buttons+'</div></div>':'<div class="review-outcome-label">Desired outcome: Not applicable</div>')+
        '<button type="button" class="review-outcome-button" data-review-remove="'+escapeHtml(event.event_id)+'">Remove accidental opportunity</button></div>';
    }).join("");
    return '<article class="review-item opportunity-review-item"><div class="review-target-heading"><strong>'+escapeHtml(target.description)+'</strong><small>'+(events.length?implemented+"/"+events.length+" opportunities implemented as written":"No opportunity recorded")+'</small></div>'+
      '<div class="review-opportunity-list">'+(rows||'<span class="review-none">No Opportunity</span>')+'</div></article>';
  }).join("");
  function applyEdit(eventId,action,value){
    if(!collection||collection.submitting)return;
    const note=$("observation-note").value;
    if(!editReviewOpportunity(collection,eventId,action,value))return;
    syncFidelityRollups(true);
    renderReview(note);
    $("review-error").textContent="";
    queueSave();
  }
  const reviewList=$("review-fidelity-list");
  if(usesOpportunityChecklist()){
    appendSessionReview(reviewList,targets,noteValue);
    appendBlockReview(reviewList,targets);
    targets.forEach((t,i)=>{
      if(t.session_once&&!opportunitiesFor(t.id).length)return;
      const tag="[Unable to observe "+t.target_key+"]";
      const item=reviewList.querySelectorAll(".opportunity-review-item")[i];
      const control=document.createElement("details");
      const caption=document.createElement("summary");
      const flagged=noteValue.split("\n").includes(tag);
      caption.textContent=flagged?"Unobservable event flagged":"Couldn’t observe an opportunity?";
      if(flagged&&!opportunitiesFor(t.id).length)item.querySelector(".review-none").textContent="Unable to observe · excluded";
      const btn=document.createElement("button");
      btn.type="button";btn.className="secondary-button";
      btn.textContent=flagged?"Remove flag":"Flag in notes · no score added";
      btn.onclick=()=>{
        if(collection.submitting)return;
        const raw=$("observation-note").value;
        const next=flagged?raw.split("\n").filter(x=>x!==tag).join("\n"):[raw,tag].filter(Boolean).join("\n");
        if(next.length>1000){$("review-error").textContent="Shorten the note before adding a flag.";return;}
        renderReview(next);queueSave();
      };
      control.append(caption,document.createTextNode("For an unscored event only. Remove accidental scores separately. "),btn);
      item.appendChild(control);
    });
  }
  reviewList.querySelectorAll("[data-review-outcome]").forEach(button=>button.addEventListener("click",()=>applyEdit(button.dataset.reviewOutcome,"outcome",button.dataset.reviewValue)));
  reviewList.querySelectorAll("[data-review-implementation]").forEach(button=>button.addEventListener("click",()=>applyEdit(button.dataset.reviewImplementation,"implementation",button.dataset.reviewValue)));
  reviewList.querySelectorAll("[data-review-remove]").forEach(button=>button.addEventListener("click",()=>applyEdit(button.dataset.reviewRemove,"remove")));
  $("observation-note").value=noteValue;
  updateReviewSummary();
}
function updateReviewSummary() {
  const fidelity=calculateFidelity(collection.fidelityScores);
  const behavior=calculateStudentBehavior(collection.intervals);
  $("review-fidelity-percent").textContent=fidelity.percent==null?"—":fidelity.percent.toFixed(1)+"%";
  const opp=opportunityFidelity();
  $("review-opportunity-percent").textContent=opp.percent==null?"—":opp.percent.toFixed(1)+"%";
  $("review-opportunity-count").textContent=opp.total?`${opp.implemented} of ${opp.total} recorded opportunities`:"No recorded opportunities";
  $("review-behavior-percent").textContent=behavior.percent==null?"—":behavior.percent.toFixed(1)+"%";
}
async function submitObservation() {
  const generation=accessGeneration,packet=currentPacket;
  if(!packet||!collection||collection.submitting)return;
  $("review-error").textContent="";
  syncFidelityRollups(true);
  for(const t of currentPacket.fidelity_targets||[]){
    if(!t.session_once||opportunitiesFor(t.id).length)continue;
    const tag="[Session "+t.target_key+"] ";
    if(!["No opportunity","Unable to observe"].some(x=>$("observation-note").value.split("\n").includes(tag+x))){
      $("review-error").textContent="Review the once-per-observation score before submitting.";
      renderReview($("observation-note").value);return;
    }
  }
  const allowEmpty=packet.fidelity_targets?.[0]?.scoring_revision==="2027-01-01";
  if(allowEmpty && opportunityFidelity().total===0 && !window.confirm("No scoreable teacher opportunities? Check for missed strategies first. Student behavior will still be scored. Teacher fidelity will be blank and this session will not count toward the teacher minimum. Continue?"))return;
  if(isRehearsal()){
    $("review-view").hidden=true;$("submitted-view").hidden=false;
    $("submitted-title").textContent="Practice complete";
    $("submitted-help").textContent="No study data were saved or submitted.";
    return;
  }
  const opportunitySummary=opportunityFidelity();
  if (!allowEmpty && opportunitySummary.total===0) { $("review-error").textContent="Record at least one fidelity opportunity before submitting."; return; }
  if (opportunitySummary.pendingOutcome>0) { $("review-error").textContent="Rate the desired outcome for every opportunity marked Implemented as Written before submitting."; return; }
  const targets=currentPacket.fidelity_targets||[];
  const missing=targets.filter((target)=>!collection.fidelityScores[target.id]);
  if (missing.length) {
    $("review-error").textContent=`Resolve all fidelity items before submitting (${missing.length} remaining).`;
    return;
  }
  const missingOutcomes=targets.filter((target)=>
    collection.fidelityScores[target.id]==="implemented" && !collection.fidelityOutcomes[target.id]
  );
  if (!usesOpportunityChecklist() && missingOutcomes.length) {
    $("review-error").textContent=`Rate the desired outcome for every item marked Implemented (${missingOutcomes.length} remaining).`;
    return;
  }
  const fidelity=calculateFidelity(collection.fidelityScores);
  const behavior=calculateStudentBehavior(collection.intervals);
  if (!allowEmpty && fidelity.scoreable===0) { $("review-error").textContent="At least one fidelity item must have an observable opportunity."; return; }
  if (behavior.observed===0) { $("review-error").textContent="At least one student-behavior interval must be observable."; return; }

  const submittingRecord=collection;
  submittingRecord.submitting=true;
  $("submit-observation").disabled=true;
  $("submit-observation").textContent="Submitting…";
  $("observation-note").disabled=true;
  $("review-fidelity-list").querySelectorAll("button").forEach(button=>button.disabled=true);
  try {
  if (isPractice()) {
    const result=await client.rpc("observer_submit_sam_calibration",{
      p_intervals:collection.intervals.slice(0,PRACTICE_INTERVALS),
      p_opportunities:collection.fidelityOpportunities,
      p_fidelity:collection.fidelityScores,
      p_outcomes:collection.fidelityOutcomes,
      p_note:$("observation-note").value.trim()||null
    });
    if(generation!==accessGeneration||currentPacket!==packet)return;
    $("submit-observation").disabled=false;
    if(result.error){$("review-error").textContent="Could not save practice: "+result.error.message;return;}
    $("review-view").hidden=true;$("submitted-view").hidden=false;
    $("submitted-title").textContent="Practice completed";
    $("submitted-help").textContent="Sam practice attempt "+result.data.attempt+" saved in the separate calibration area for Research Admin comparison. It is not dissertation observation data.";
    return;
  }
  if (saveTimer) clearTimeout(saveTimer);
  const saved=await saveDraft();
  if(generation!==accessGeneration||currentPacket!==packet||collection!==submittingRecord)return;
  if (!saved) {
    $("review-error").textContent="The latest scores could not be saved. Please try again before submitting.";
    return;
  }

  $("submit-observation").disabled=true;
  $("submit-observation").textContent="Submitting…";
  const result=await client.rpc("research_observer_submit_observation",{
    target_slot_id:currentPacket.slot.id,
    target_fidelity_scores:collection.fidelityScores,
    target_interval_scores:collection.intervals,
    target_elapsed_seconds:REAL_SESSION.durationSeconds,
    target_collection_ended_at:collection.endedAt||new Date().toISOString(),
    target_observation_note:$("observation-note").value.trim()||null
  });
  if(generation!==accessGeneration||currentPacket!==packet)return;
  $("submit-observation").disabled=false;
  $("submit-observation").textContent="Submit Observation";
  if (result.error) { $("review-error").textContent=result.error.message; return; }

  packet.record.status="submitted";
  collection.unsaved=false;
  $("review-view").hidden=true;
  $("submitted-view").hidden=false;
  $("submitted-title").textContent=result.data.completed?"Observation completed":"Your observation is submitted";
  $("submitted-help").textContent=result.data.waiting_for_partner
    ?"Record locked. Await independent paired submission and IOA."
    :"Observation finalized.";
  }catch{
    if(generation===accessGeneration&&currentPacket===packet&&collection===submittingRecord)$("review-error").textContent="Submission interrupted. Your scores remain available. Please try again.";
  }finally{
    submittingRecord.submitting=false;
    if(generation===accessGeneration&&currentPacket===packet&&collection===submittingRecord){
      $("submit-observation").disabled=false;
      $("submit-observation").textContent="Submit Observation";
      $("observation-note").disabled=false;
      $("review-fidelity-list").querySelectorAll("button").forEach(button=>button.disabled=false);
    }
  }
}
async function openTraining(event){
  event?.preventDefault();
  const {data:{session}}=await client.auth.getSession();
  if(!session){
    show("login-view");
    return;
  }
  sessionStorage.setItem(SESSION_HANDOFF_KEY,JSON.stringify({
    access_token:session.access_token,
    refresh_token:session.refresh_token
  }));
  window.location.assign(CANONICAL_ORIGIN+"/observe/");
}

async function requestPasswordSetup(event){
  event.preventDefault();
  const form=event.currentTarget;
  const email=String(new FormData(form).get("email")||"").trim().toLowerCase();
  const status=$("password-setup-status");
  status.textContent="";
  if(!email)return;
  const button=form.querySelector('button[type="submit"]');
  button.disabled=true;
  const redirectTo=CANONICAL_ORIGIN+"/set-password/";
  const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo});
  button.disabled=false;
  status.textContent=error
    ?"We couldn’t send the setup email. Check the address and try again."
    :"If that email is connected to an observer account, a secure password setup link is on the way.";
}

async function signOut() {
  clearObserverAccess();
  try{
    const {error}=await client.auth.signOut();
    if(error)throw error;
    $("login-error").textContent="";
  }catch{
    $("login-error").textContent="Sign-out could not be confirmed. Close this tab and retry sign-out before leaving a shared device.";
  }
}

$("login-form").addEventListener("submit",async(event)=>{
  event.preventDefault();
  $("login-error").textContent="";
  const form=new FormData(event.currentTarget);
  const result=await client.auth.signInWithPassword({
    email:String(form.get("email")||"").trim(),
    password:String(form.get("password")||"")
  });
  if (result.error) { $("login-error").textContent="Sign-in failed. Check your email and password."; return; }
  loadPortal();
});
$("password-setup-request-form").addEventListener("submit",requestPasswordSetup);
document.querySelectorAll(".open-training-link").forEach((link)=>link.addEventListener("click",openTraining));
$("sign-out").addEventListener("click",signOut);
$("unauthorized-signout").addEventListener("click",signOut);
function activeDraft(){
 return !!collection&&!isPractice()&&!isRehearsal()&&!$("session-view").hidden&&currentPacket?.record?.status==="draft";
}
$("observation-note").addEventListener("input",()=>{if(activeDraft())queueSave()});
window.addEventListener("online",()=>{if(activeDraft()&&collection.unsaved&&!collection.submitting)queueSave()});
window.addEventListener("beforeunload",e=>{if(activeDraft()&&(collection.unsaved||collection.submitting)){e.preventDefault();e.returnValue=""}});
$("back-to-schedule").addEventListener("click",async()=>{
 if(isRehearsal())return void backToCases();
 if(activeDraft()){
   if(collection.submitting)return;
   if(!collection.reviewComplete&&!window.confirm("Leave this observation? The clock keeps running. Elapsed unscored intervals while away will be marked Not observed."))return;
   if(saveTimer)clearTimeout(saveTimer);
   if(!await saveDraft()||!activeDraft())return;
 }
 window.scrollTo(0,0);void loadPortal();
});
$("schedule-date").addEventListener("change",()=>{selectedScheduleDate=$("schedule-date").value||DENVER_TODAY();renderAssignments();});
$("schedule-today").addEventListener("click",()=>{selectedScheduleDate=DENVER_TODAY();renderAssignments();});
$("next-assignment-button").addEventListener("click",()=>{if(nextAssignedDate){selectedScheduleDate=nextAssignedDate;renderAssignments();}});
$("refresh-assigned-sessions").addEventListener("click",()=>{if(!$("portal-view").hidden)void loadPortal();});
$("submitted-back").addEventListener("click",()=>{if(isRehearsal())return void backToCases();selectedScheduleDate=DENVER_TODAY();window.scrollTo(0,0);void loadPortal();});
$("test-live-cue").addEventListener("click",beep);
$("start-live-observation").addEventListener("click",beginCollection);
$("start-practice-observation").addEventListener("click",openPractice);
$("manual-options-button").addEventListener("click",async()=>{
  $("manual-message").textContent="Checking your authorized cases…";
  const generation=accessGeneration;
  const result=await client.rpc("research_observer_manual_options");
  if(generation!==accessGeneration)return;
  if(result.error){$("manual-message").textContent=result.error.message;return;}
  const options=Array.isArray(result.data)?result.data:[];
  $("manual-controls").hidden=!options.length;
  $("manual-case-select").innerHTML=options.map(c=>'<option value="'+escapeHtml(c.case_id)+'">'+escapeHtml(c.case_code)+' · '+escapeHtml(c.routine||"Observation")+(c.today_slot_id?" · already scheduled today":" · create same-day session")+'</option>').join("");
  $("manual-message").textContent=options.length?"Select an assigned case to open the 30-minute form.":"No eligible cases today. Contact Research Admin.";
});
$("manual-start-button").addEventListener("click",async()=>{
  const caseId=$("manual-case-select").value,reason=$("manual-reason").value.trim();
  if(reason.length<10){$("manual-message").textContent="Please explain the scheduling problem in at least 10 characters.";return;}
  const button=$("manual-start-button");button.disabled=true;
  $("manual-message").textContent="Verifying and preparing observation…";
  const generation=accessGeneration;
  const result=await client.rpc("research_observer_manual_start",{p_case_id:caseId,p_reason:reason});
  if(generation!==accessGeneration)return;
  button.disabled=false;
  if(result.error){$("manual-message").textContent=result.error.message;return;}
  await openSession(result.data);
});

$("target-occurred").addEventListener("click",markOccurred);
$("continuing-toggle").addEventListener("click",()=>setMode("continuing"));
$("not-observed-toggle").addEventListener("click",()=>setMode("notObserved"));
$("finish-collection").addEventListener("click",finishCollection);
$("resume-collection").addEventListener("click",()=>{
  if(!collection||collection.reviewComplete||collection.submitting)return;
  $("review-view").hidden=true;
  $("collection-view").hidden=false;
  tick();
});
$("submit-observation").addEventListener("click",submitObservation);

function handleCollectorVisibilityChange() {
  if (!collection || $("session-view").hidden || $("collection-view").hidden || currentPacket?.record?.status==="submitted") return;

  if (document.hidden) {
    collection.hiddenAtElapsed=elapsedSeconds();
    if (saveTimer) clearTimeout(saveTimer);
    saveDraft();
    return;
  }

  const fromElapsed=collection.hiddenAtElapsed ?? collection.savedElapsed;
  const toElapsed=elapsedSeconds();
  const marked=markAwayIntervals(collection.intervals,fromElapsed,toElapsed);
  collection.hiddenAtElapsed=null;
  collection.awayMarked+=marked;
  collection.lastInterval=currentIntervalIndex();

  if (marked>0) {
    collection.continuing=false;
    collection.notObserved=false;
    $("continuing-toggle").setAttribute("aria-pressed","false");
    $("not-observed-toggle").setAttribute("aria-pressed","false");
    queueSave();
  }

  tick();
  if (elapsedSeconds()<(isPractice()?PRACTICE_SECONDS:REAL_SESSION.durationSeconds) && !timer) timer=setInterval(tick,250);
}
document.addEventListener("visibilitychange",handleCollectorVisibilityChange);
window.addEventListener("pageshow",e=>{if(e.persisted&&!$("portal-view").hidden)void loadRehearsals();});
window.addEventListener("pagehide",()=>{
  if(!activeDraft()||collection.submitting)return;
  if (saveTimer) clearTimeout(saveTimer);
  saveDraft();
});

function start() {
  if (!window.supabase) {
    $("loading-view").innerHTML="<h1>Sign-in service did not load.</h1>";
    return;
  }
  client=window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);
  client.auth.onAuthStateChange((event,session)=>{ if (!session&&event==="SIGNED_OUT") clearObserverAccess(); });
  loadPortal();
}
if (document.readyState==="loading") document.addEventListener("DOMContentLoaded",start,{once:true});
else start();


