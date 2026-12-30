/* Private semester calendar. Approved reservations reconcile into guarded official assignments. */
import {isApprovedUnlinked,reconcileApprovedAssignments} from './spring-assignment-sync.mjs?v=20261205-roles1';
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const e=escapeHtml;
const phases=['baseline','intervention','maintenance'];
const shortDate=d=>new Intl.DateTimeFormat('en-US',{weekday:'long',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));
const shortDay=d=>new Intl.DateTimeFormat('en-US',{weekday:'short',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));
const monthName=d=>new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));
export function monday(d){const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()-((x.getUTCDay()+6)%7));return x.toISOString().slice(0,10);}
export function dateAdd(d,n){const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);}
export const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
const labelTime=t=>{const n=mins(t),h=Math.floor(n/60);return (h%12||12)+':'+String(n%60).padStart(2,'0')+(h<12?' AM':' PM');};
const fmtPhase=p=>p.charAt(0).toUpperCase()+p.slice(1);
const grouped=rows=>Object.entries(rows.reduce((acc,r)=>{(acc[r.observation_date]??=[]).push(r);return acc;},{})).sort((a,b)=>a[0].localeCompare(b[0]));
const ordered=rows=>[...rows].sort((a,b)=>a.observation_date.localeCompare(b.observation_date)||a.planned_start.localeCompare(b.planned_start));
export function travelWarnings(rows){
 const warnings=[];
 for(const [day,group] of grouped(ordered(rows.filter(r=>activePlan(r)&&r.status!=='hold')))){
  for(let i=1;i<group.length;i++){
   const a=group[i-1],b=group[i],gap=mins(b.planned_start)-mins(a.planned_end),same=a.school.toLowerCase()===b.school.toLowerCase(),required=same?5:30;
   if(gap<required)warnings.push({day,first:a.id,second:b.id,gap,required,message:shortDate(day)+': '+a.school+' → '+b.school+' needs '+required+' min; only '+gap+' min available.'});
  }
  const nay=group.findIndex(r=>Number(r.tier)===2);
  if(nay>=0&&nay!==group.length-1)warnings.push({day,message:shortDate(day)+': the afternoon-only dyad must be the last observation.'});
  const vista=group.findIndex(r=>r.school.toLowerCase().includes('vista'));
  if(vista>=0&&group.slice(vista+1).some(r=>!r.school.toLowerCase().includes('vista')))warnings.push({day,message:shortDate(day)+': keep Vista as the final school.'});
 }
 return warnings;
}
export function coverage(rows){
 return [1,2,3,4,5].map(tier=>({tier,phases:phases.map(phase=>{
  const s=rows.filter(r=>Number(r.tier)===tier&&r.phase===phase&&activePlan(r));
  const count=s.length,target=Math.ceil(count/2),planned=s.filter(r=>r.ioa_target).length;
  const requested=s.filter(r=>r.availability?.length).length,approved=s.filter(r=>r.role_plan||r.live_slot_id).length;
  const primary=s.filter(r=>r.live?.primary_observer_id||(r.role_plan?.primary_id&&r.role_plan.primary_eligible!==false)).length;
  const paired=s.filter(r=>r.live?.secondary_observer_id&&['formal_ioa','calibration_and_ioa'].includes(r.live.secondary_role)||(r.role_plan?.secondary_id&&r.role_plan.primary_eligible!==false&&r.role_plan.secondary_eligible!==false)).length;
  return {phase,count,target,planned,requested,approved,primary,paired,primaryGap:Math.max(0,count-primary),missing:Math.max(0,target-paired)};
 })}));
}
const unavailableDates=new Set(['2027-01-18','2027-02-11','2027-02-15','2027-02-16','2027-03-11','2027-03-15','2027-03-29','2027-03-30','2027-03-31','2027-04-01','2027-04-05']);
export function fieldworkToday(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;
}
export function activePlan(r){return !r.superseded_at&&!r.disruption&&r.status!=='cancelled'&&!['needs_reschedule','cancelled'].includes(r.live?.status);}
export function replacementCandidates(r,all,today=fieldworkToday(),limit=5){
 const result=[],latest=all.filter(q=>q.tier===r.tier&&activePlan(q)&&q.observation_date>r.observation_date&&q.phase!==r.phase).map(q=>q.observation_date).sort()[0];
 for(let d=dateAdd(r.observation_date,1);d<='2027-05-25'&&(!latest||d<latest);d=dateAdd(d,1)){
  const day=new Date(d+'T12:00:00Z').getUTCDay();
  if(d<today||day<1||day>4||unavailableDates.has(d)||all.some(q=>q.tier===r.tier&&q.observation_date===d))continue;
  const group=all.filter(q=>activePlan(q)&&q.observation_date===d);
  const candidate={...r,id:'candidate',observation_date:d,status:'draft',disruption:null,live:null,live_slot_id:null};
  if(travelWarnings(group.concat(candidate).map(q=>({...q,status:'draft'}))).length)continue;
  result.push({date:d,sameSchool:sameSchoolPair(group,candidate).length>0});
  if(result.length>=limit)break;
 }
 return result;
}
export function ioaReview(rows,actual=[],today=fieldworkToday()){
 return coverage(rows.filter(activePlan)).map(t=>({tier:t.tier,phases:t.phases.map(p=>{
  const a=actual.find(x=>Number(x.tier)===t.tier&&x.phase===p.phase);
  const completed=Number(a?.finalized||0),formal=Number(a?.formal_ioa||0),summaryOnly=Number(a?.summary_only||0);
  const future=rows.filter(r=>Number(r.tier)===t.tier&&r.phase===p.phase&&activePlan(r)&&r.live?.status!=='completed'&&r.observation_date>=today);
  return {...p,completed,formal,summaryOnly,actualGap:Math.max(0,Math.ceil(completed/2)-formal),remainingPriority:future.filter(r=>r.ioa_target).length};
 })}));
}
export const disruptionReasons=[['student_absence','Student absent'],['teacher_absence','Teacher absent'],['school_schedule_disruption','School / routine disruption'],['observer_issue','Observer unavailable'],['technical_issue','Technical issue'],['missed_observation','Missed observation'],['other','Other']];
const humanState={available:'Available',requested:'Request sent',approved:'Reserved',filled:'Filled',draft:'Draft',hold:'On hold',cancelled:'Cancelled',open:'Open'};
function downloadICS(r){
 // Planning reservation, not a live observation record. Use fixed America/Denver wall time.
 const esc=v=>String(v).replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
 const d=r.observation_date.replaceAll('-',''), stamp=new Date().toISOString().replace(/[-:]/g,'').split('.')[0]+'Z';
 const tt=t=>t.slice(0,5).replace(':','')+'00';
 const content=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Mission Reinforceable//Research Planner//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','BEGIN:VEVENT','UID:'+r.id+'@missionreinforceable.com','DTSTAMP:'+stamp,'DTSTART;TZID=America/Denver:'+d+'T'+tt(r.planned_start),'DTEND;TZID=America/Denver:'+d+'T'+tt(r.planned_end),'SUMMARY:MR research observation reservation','LOCATION:'+esc(r.school),'DESCRIPTION:'+esc('Researcher-approved planning reservation. Confirm live assignment before collecting. Open your secure observer portal: https://www.missionreinforceable.com/observer/'),'URL:https://www.missionreinforceable.com/observer/','END:VEVENT','END:VCALENDAR',''].join('\r\n');
 const url=URL.createObjectURL(new Blob([content],{type:'text/calendar;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='MR-observation-'+r.observation_date+'.ics';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

/* Calendar-first signup. Private labels and dates are loaded from the server. */
export function monthStart(d){return d.slice(0,7)+'-01';}
export function shiftMonth(d,n){const x=new Date(monthStart(d)+'T12:00:00Z');x.setUTCMonth(x.getUTCMonth()+n);return x.toISOString().slice(0,10);}
export function monthGrid(d){
 const first=monthStart(d),end=shiftMonth(first,1),days=[];
 for(let w=monday(first);w<end;w=dateAdd(w,7)){
   const week=Array.from({length:5},(_,i)=>dateAdd(w,i));
   if(week.some(day=>monthStart(day)===first))days.push(...week);
 }
 return days;
}
const FIRST_MONTH='2027-01-01',LAST_MONTH='2027-05-01';
const months=Array.from({length:5},(_,i)=>shiftMonth(FIRST_MONTH,i));
const timeRange=r=>{
 const a=labelTime(r.planned_start),b=labelTime(r.planned_end);
 return (a.slice(-2)===b.slice(-2)?a.slice(0,-3):a)+'–'+b;
};
const initials=r=>['Dyad '+r.tier,r.teacher_initials].filter(Boolean).join(' · ');
const stateLabel={available:'Available',requested:'Availability submitted',approved:'Roles reviewed',filled:'Filled',draft:'Draft',hold:'On hold',cancelled:'Cancelled',awaiting_attendance:'Awaiting attendance',confirmed:'Confirmed for collection',completed:'Completed',needs_reschedule:'Needs reschedule',linked:'Official assignment',replaced:'Replacement planned',reviewed_skip:'Reviewed · no replacement'};
export function sameSchoolPair(rows,r){
 return rows.filter(x=>x.observation_date===r.observation_date&&x.school.toLowerCase()===r.school.toLowerCase()&&x.id!==r.id&&
 Math.max(mins(x.planned_start)-mins(r.planned_end),mins(r.planned_start)-mins(x.planned_end))>=5&&
 Math.max(mins(x.planned_start)-mins(r.planned_end),mins(r.planned_start)-mins(x.planned_end))<=30);
}
export async function mountSpringPlanner(root,client,{admin=false,researcherPreview=false,canSync=()=>true,onSnapshot=null}={}){
 if(!root||!client)return;
 if(root._mrPlannerAbort)root._mrPlannerAbort.abort();
 const controller=new AbortController(),token=Symbol('planner');root._mrPlanner=token;root._mrPlannerAbort=controller;
 let rows=[],allRows=[],disruptions=[],notices=[],formalProgress=[],members=[],roster=[],researcherIds=[],month=FIRST_MONTH,preview=researcherPreview,mine=false,priority=false,school='',mobileDay='',message='',busy=false,allowed=true,detailId='',loading=false,assignmentWaiting=new Map(),assignmentSummary='';
 const active=()=>root._mrPlanner===token&&!controller.signal.aborted;
 const adminView=()=>admin&&!preview;
 const state=r=>r.disruption?(r.disruption.resolution==='pending'?'needs_reschedule':r.disruption.resolution==='replacement_planned'?'replaced':'reviewed_skip'):r.live_slot_id?(r.live?.status==='needs_assignment'?'awaiting_attendance':(['confirmed','completed','needs_reschedule','cancelled'].includes(r.live?.status)?r.live.status:'linked')):adminView()?(r.status==='open'?(r.role_plan?'approved':r.availability?.length?'requested':'available'):r.status):preview?(r.status==='hold'?'hold':r.status==='cancelled'?'cancelled':'available'):r.state;
 const available=r=>state(r)==='available';
 const nameOf=id=>roster.find(o=>o.id===id)?.display_name||'Observer';
 const hasInterest=r=>Boolean(r.availability?.length||r.role_plan);
 const roleStatus=r=>r.role_plan?(r.role_plan.primary_eligible===false||r.role_plan.secondary_eligible===false?'Review observer eligibility':(researcherIds.includes(r.role_plan.primary_id)?'Researcher primary':r.role_plan.secondary_id?'IOA covered':'Primary covered')):r.availability?.length?r.availability.length+' available':'Unassigned';
 const displayStatus=r=>adminView()&&r.status==='open'&&!r.live_slot_id&&!r.disruption?roleStatus(r):!preview&&!adminView()&&r.planned_role?'Planned '+(r.planned_role==='primary'?'primary':'IOA'):(stateLabel[state(r)]||state(r));
 const visible=()=>ordered(rows.filter(r=>!r.superseded_at&&(!preview||(researcherPreview?r.status!=='cancelled':!['hold','cancelled'].includes(r.status)))&&(!mine||['requested','approved'].includes(state(r)))&&(!priority||r.ioa_target)&&(!school||r.school===school)));
 const monthRows=()=>visible().filter(r=>monthStart(r.observation_date)===month);
 const opt=(v,label,selected)=>'<option value="'+e(v)+'" '+(selected===v?'selected':'')+'>'+e(label)+'</option>';
 const btn=(label,act,attrs='',outline=false)=>'<button type="button" class="mrp-button '+(outline?'mrp-outline':'')+'" data-act="'+act+'" '+attrs+(busy?' disabled':'')+'>'+label+'</button>';
 function notify(text){message=text;render();}
 async function readCalendarRows(){
   if(researcherPreview){
    const permission=await client.rpc('is_research_admin');
    if(permission.error||permission.data!==true){allowed=false;rows=[];return;}
    const result=await client.from('research_spring_planner_slots')
      .select('id,tier,teacher_initials,observation_date,planned_start,planned_end,school,phase,purpose,ioa_target,status,claimed_by,time_confirmed,superseded_at,live_slot_id')
      .order('observation_date').order('planned_start');
    if(result.error)throw result.error;
    allowed=true;rows=ordered(result.data||[]);
   }else if(admin){
    const [s,m,o,a]=await Promise.all([
     client.from('research_spring_planner_slots').select('*').order('observation_date').order('planned_start'),
     client.from('research_spring_planner_members').select('*'),
     client.from('research_observers').select('id,display_name,active,observer_type').eq('active',true),
     client.from('research_observer_accounts').select('observer_id,active').eq('active',true).not('auth_user_id','is',null)
    ]);
    for(const x of [s,m,o,a])if(x.error)throw x.error;
    rows=ordered(s.data||[]);members=m.data||[];
    const linked=new Set((a.data||[]).map(x=>x.observer_id));roster=(o.data||[]).filter(x=>linked.has(x.id));
   }else{
    const res=await client.rpc('research_spring_signup_list');
    if(res.error)throw res.error;
    allowed=!!res.data?.allowed;rows=ordered(res.data?.slots||[]);
   }
   allRows=rows.slice();rows=rows.filter(r=>!r.superseded_at);
   if(admin||researcherPreview){
    const ids=rows.filter(r=>r.live_slot_id).map(r=>r.live_slot_id);
    if(ids.length){
      const live=await client.from('research_observation_schedule_slots').select('id,status,attendance_status,observation_id,primary_observer_id,secondary_observer_id,secondary_role').in('id',ids);
      if(live.error)throw live.error;
      const byId=new Map((live.data||[]).map(r=>[r.id,r]));
      rows=rows.map(r=>({...r,live:byId.get(r.live_slot_id)||null}));
    }
   }
   if(admin){
    const [history,d,n,f,a]=await Promise.all([client.from('research_schedule_overrides').select('slot_id,scheduled_date,start_time,school,reason,recorded_at').order('recorded_at',{ascending:false}),client.from('research_spring_disruptions').select('*'),client.from('research_spring_observer_notices').select('id,disruption_id,observer_id,acknowledged_at,created_at'),client.rpc('research_admin_spring_ioa_progress'),client.rpc('research_admin_spring_availability_review')]);
    for(const result of [d,n,f,a])if(result.error)throw result.error;
    disruptions=d.data||[];notices=n.data||[];formalProgress=f.data||[];
    const byPlan=new Map(disruptions.map(x=>[x.plan_slot_id,x]));
    if(!Array.isArray(a.data?.availability)||!Array.isArray(a.data?.plans)||!Array.isArray(a.data?.researcher_ids))throw Error('Availability review unavailable');
    researcherIds=a.data.researcher_ids;
    const rolePlans=new Map(a.data.plans.map(p=>[p.slot_id,p]));
    rows=rows.map(r=>({...r,override:(history.data||[]).find(h=>h.slot_id===r.id&&h.scheduled_date===r.observation_date&&h.start_time===r.planned_start&&h.school===r.school),disruption:byPlan.get(r.id)||null,provisional:(a.data.provisional||[]).filter(v=>v.slot_id===r.id),availability:a.data.availability.filter(v=>v.slot_id===r.id),role_plan:rolePlans.get(r.id)||null}));
    allRows=allRows.map(r=>rows.find(x=>x.id===r.id)||r);
   }
 }
 async function reload(){
  if(loading||!active())return;
  loading=true;let linked=0;
  try{
   await readCalendarRows();
   if(!active())return;
   if(adminView()&&canSync()&&rows.some(isApprovedUnlinked)){
    const result=await reconcileApprovedAssignments(client,rows,{today:fieldworkToday(),active:()=>active()&&adminView()&&canSync()});
    if(!active())return;
    assignmentWaiting=result.waiting;linked=result.created.length;
    // Reload both plan and live rows after an attempt; another tab may have linked a row.
    if(result.attempted)await readCalendarRows();
    if(!active())return;
    const pending=rows.filter(isApprovedUnlinked).length;
    const summary=(linked?linked+' assignment'+(linked===1?'':'s')+' created. ':'')+(pending?pending+' reviewed role plan'+(pending===1?'':'s')+' waiting.':'');
    assignmentSummary=summary;
   }else {assignmentWaiting=new Map();assignmentSummary='';}
   if(!active())return;
   if(!mobileDay||monthStart(mobileDay)!==month)mobileDay=monthRows()[0]?.observation_date||monthGrid(month).find(d=>monthStart(d)===month)||month;
   render();
   if(admin&&!researcherPreview&&canSync()&&typeof onSnapshot==='function'){try{onSnapshot({rows:rows.slice(),members:members.slice(),roster:roster.slice(),today:fieldworkToday()});}catch{}}
   if(linked&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('mr-live-schedule-updated'));
  }catch(err){
   if(active()&&admin&&!researcherPreview&&canSync()&&typeof onSnapshot==='function'){try{onSnapshot(null);}catch{}}
   if(active())root.innerHTML='<section class="mrp-shell"><h2>Observation calendar</h2><p role="alert">'+e(err.message||'Could not load calendar.')+'</p>'+btn('Try again','refresh')+'</section>';
  }finally{loading=false;}
 }
 function event(r){
  const s=state(r),phase=phases.includes(r.phase)?r.phase:'',phaseLabel=phase?fmtPhase(phase):'Phase not specified';
  const status=displayStatus(r);
  const meta=phaseLabel+' · '+status+(r.ioa_target?' · Priority IOA':'');
  const title=timeRange(r)+' · '+initials(r)+' · '+r.school+' · '+meta;
  return '<button type="button" class="mrp-event mrp-event-'+e(s)+(phase?' mrp-phase-'+phase:'')+(r.ioa_target?' mrp-priority':'')+'" data-act="event" data-id="'+e(r.id)+'" aria-label="'+e(title)+'" title="'+e(title)+'"'+(busy?' disabled':'')+'>'+
   '<span class="mrp-event-time">'+e(timeRange(r))+'</span>'+
   '<span class="mrp-event-name">'+e(initials(r))+'<span class="mrp-event-dot" aria-hidden="true"> · </span><span class="mrp-event-school">'+e(r.school)+'</span></span>'+
   '<span class="mrp-event-status">'+e(meta)+'</span></button>';
 }
 function dayCell(day,items){
  const outside=monthStart(day)!==month,friday=new Date(day+'T12:00:00Z').getUTCDay()===5,slots=outside?[]:items||[];
  return '<div class="mrp-day'+(outside?' mrp-outside':'')+(friday?' mrp-friday':'')+(mobileDay===day?' mrp-day-active':'')+'">'+
   '<button type="button" class="mrp-day-label" data-act="day" data-value="'+day+'" aria-label="'+e(shortDate(day)+(slots.length?', '+slots.length+' observations':''))+'" '+(outside?'disabled':'')+'><span>'+Number(day.slice(-2))+'</span><span class="mrp-day-count">'+(slots.length?slots.length+'<span class="mrp-count-word"> obs</span>':'')+'</span></button>'+
   '<div class="mrp-day-events">'+slots.map(event).join('')+(!outside&&friday?'<span class="mrp-no-obs">No observations</span>':'')+'</div></div>';
 }
 function coveragePanel(){
  if(!adminView())return '';
  const active=rows.filter(r=>activePlan(r)&&r.status!=='hold');
  const held=rows.filter(r=>activePlan(r)&&r.status==='hold').length;
  const primaryCount=active.filter(r=>r.live?.primary_observer_id||(r.role_plan?.primary_id&&r.role_plan.primary_eligible!==false)).length;
  const researcherPrimary=active.filter(r=>researcherIds.includes(r.live?.primary_observer_id||r.role_plan?.primary_id)).length;
  const paired=active.filter(r=>r.live?.secondary_observer_id&&['formal_ioa','calibration_and_ioa'].includes(r.live.secondary_role)||(r.role_plan?.secondary_id&&r.role_plan.primary_eligible!==false&&r.role_plan.secondary_eligible!==false)).length;
  return '<details class="mrp-management" open><summary>Primary and IOA coverage</summary><p>Availability is not an assignment. Planning goal: 50% paired coverage; monitor the 20% protocol minimum and the additional 30% researcher-primary planning safeguard. Actual IOA counts only finalized formal comparisons.</p><div class="mrp-admin-actions"><strong>'+primaryCount+' / '+active.length+' primary covered</strong><strong>'+paired+' planned IOA pairs</strong><strong>'+researcherPrimary+' researcher primary</strong><small>'+held+' held observations excluded from these planning totals</small></div><div class="mrp-cover-grid">'+ioaReview(active,formalProgress).map(t=>{
   const first=rows.find(r=>Number(r.tier)===t.tier);
   return '<article><h4>'+e(first?initials(first):'Dyad '+t.tier)+(t.tier===5?' · Conditional':'')+'</h4>'+t.phases.map(p=>'<div class="mrp-cover-row"><div><span>'+fmtPhase(p.phase)+'</span><strong>'+(p.completed?Math.round(100*p.formal/p.completed)+'% actual':'—')+'</strong></div><div class="mrp-meter"><i style="width:'+Math.min(100,p.completed?100*p.formal/p.completed:0)+'%"></i></div><small>Primary '+p.primary+' / '+p.count+' · '+p.primaryGap+' unfilled</small><small>Planned IOA '+p.paired+' / '+p.count+' · '+p.missing+' more for 50% · '+p.requested+' with availability</small><small>Actual: '+p.formal+' / '+p.completed+' finalized'+(p.summaryOnly?' · '+p.summaryOnly+' summary-only to review':'')+'</small></div>').join('')+'</article>';
  }).join('')+'</div></details>';
 }
 function fieldworkQueue(){
  if(!adminView())return '';
  const pending=disruptions.filter(d=>d.resolution==='pending'),outstanding=notices.filter(n=>!n.acknowledged_at),today=fieldworkToday();
  const unchecked=rows.filter(r=>r.observation_date===today&&r.live?.status==='needs_assignment'&&!r.disruption);
  const overdue=rows.filter(r=>r.observation_date<today&&activePlan(r)&&(r.status==='open'||r.live_slot_id)&&r.live?.status!=='completed');
  const approvedWaiting=rows.filter(r=>isApprovedUnlinked(r)&&r.observation_date>=today);
  const waitingToday=approvedWaiting.filter(r=>r.observation_date===today);
  const entries=[...unchecked.map(r=>({r,label:'Confirm attendance'})),...waitingToday.map(r=>({r,label:assignmentWaiting.get(r.id)||'Roles reviewed · waiting for assignment'})),...overdue.map(r=>({r,label:'Past session · check whether it occurred'})),...pending.map(d=>({r:rows.find(r=>r.id===d.plan_slot_id),label:'Review replacement'})),...outstanding.map(n=>{const d=disruptions.find(d=>d.id===n.disruption_id);return {r:rows.find(r=>r.id===d?.plan_slot_id),label:'Contact / acknowledgment pending: '+nameOf(n.observer_id)}})].filter(x=>x.r);
  return '<details class="mrp-review" '+(entries.length?'open':'')+'><summary>Scheduling tasks <small>'+unchecked.length+' attendance · '+approvedWaiting.length+' reviewed roles waiting · '+overdue.length+' past sessions to review · '+pending.length+' scheduling decisions · '+outstanding.length+' unacknowledged notices</small></summary>'+(entries.length?'<div class="mrp-review-list">'+entries.map(({r,label})=>'<button class="mrp-review-row" type="button" data-act="event" data-id="'+e(r.id)+'"><span>'+e(initials(r)+' · '+shortDate(r.observation_date))+'</span><small>'+e(label)+'</small><span aria-hidden="true">›</span></button>').join('')+'</div>':'<p>No pending scheduling tasks.</p>')+'</details>';
 }
 function management(){
  if(!adminView())return '';
  const warnings=travelWarnings(rows.filter(r=>monthStart(r.observation_date)===month));
  const drafts=rows.filter(r=>r.status==='draft'&&!r.live_slot_id).length;
  return '<details class="mrp-management"><summary>Manage sign-ups and access</summary><p>All open observations accept multiple availability sign-ups. Choose primary and optional IOA roles in the observation details after reviewing availability. Nothing assigns the researcher automatically.</p><div class="mrp-admin-actions">'+btn('Open '+drafts+' draft slots','open-all','',true) +'</div>'+
   '<h4>Authorized observers</h4><div class="mrp-team">'+(roster.length?roster.map(o=>'<label><input type="checkbox" data-member="'+e(o.id)+'" '+(members.some(m=>m.observer_id===o.id&&m.enabled)?'checked':'')+'> '+e(o.display_name)+'</label>').join(''):'No linked active observer accounts found.')+'</div>'+
   (warnings.length?'<div class="mrp-warning"><strong>Travel / timing warnings for '+e(monthName(month))+'</strong><ul>'+warnings.map(w=>'<li>'+e(w.message)+'</li>').join('')+'</ul></div>':'')+'</details>';
 }
 function render(){
  if(!active())return;
  if(!admin&&!allowed){root.innerHTML='<section class="mrp-shell"><h2>Observation calendar</h2><p>Your sign-up access is not enabled. Contact the researcher.</p></section>';return;}
  const slots=monthRows(),byDate=new Map(grouped(slots)),schoolNames=[...new Set(rows.map(r=>r.school))].sort();
  const count=slots.filter(r=>available(r)).length;
  const priorityCount=slots.filter(r=>r.ioa_target&&available(r)).length;
  const own=rows.filter(r=>['requested','approved'].includes(state(r))).length;
  const signupMonths=months.filter((m,i)=>i<3||m===month||rows.some(r=>r.status!=='cancelled'&&monthStart(r.observation_date)===m));
  const monthButtons='<p style="margin:12px 0 8px"><strong>Observers needed January through March 2027.</strong> Select each month to see dates.</p>'+
   '<div role="group" aria-label="Observation months" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,80px),1fr));gap:6px;margin-bottom:12px">'+
   signupMonths.map(m=>btn(e(monthName(m).split(' ')[0]),'signup-month','data-month="'+m+'" aria-pressed="'+(m===month)+'" style="min-width:0;padding:10px 2px;min-height:44px"',m!==month)).join('')+'</div>';
  const monthSelect=months.map(m=>opt(m,monthName(m),month)).join('');
  const dayRows=byDate.get(mobileDay)||[];
  root.innerHTML='<section class="mrp-shell mrp-calendar-shell" aria-label="Spring observation calendar">'+
   '<div class="mrp-heading"><div><p class="mrp-kicker">SPRING 2027 FIELDWORK</p><h2>Observation calendar</h2><p>'+ (adminView()?'Open reviewed observations, collect sign-up requests, then review IOA coverage.':preview?'Draft calendar. Reservations are disabled in preview.':'Sign up for any available observation, not just priority IOA. Indicate all times you could attend; roles are assigned later.')+'</p></div><div class="mrp-heading-actions">'+
   (researcherPreview?'<a class="mrp-button mrp-outline" href="/research-admin/#spring-planner-section">Manage calendar</a>':admin?btn(preview?'Back to admin':'Preview observer view','preview','',true):btn(mine?'Show all slots':'My sign-ups ('+own+')','mine','aria-pressed="'+mine+'"',true))+btn('Refresh','refresh','aria-label="Refresh calendar"',true)+'</div></div>'+
   (preview?'<div class="mrp-notice">Researcher preview: drafts and held slots included. Observers see published slots only.</div>':'')+
   fieldworkQueue()+
   (adminView()?'':monthButtons)+'<div class="mrp-calendar-toolbar">'+
   (adminView()?'<div class="mrp-month-control">'+btn('‹','prev','aria-label="Previous month" '+(month===FIRST_MONTH?'disabled':''),true)+'<select aria-label="Choose month" data-filter="month">'+monthSelect+'</select>'+btn('›','next','aria-label="Next month" '+(month===LAST_MONTH?'disabled':''),true)+'</div>':'')+
   '<div class="mrp-filter-group"><select aria-label="Filter by school" data-filter="school">'+opt('','All schools',school)+schoolNames.map(s=>opt(s,s,school)).join('')+'</select><label class="mrp-check"><input type="checkbox" data-filter="priority" '+(priority?'checked':'')+'> Priority IOA only</label></div></div>'+
   '<div class="mrp-calendar-sub"><div class="mrp-legend" aria-label="Study phase colors"><span><i class="mrp-legend-dot mrp-legend-baseline"></i>Baseline</span><span><i class="mrp-legend-dot mrp-legend-intervention"></i>Intervention</span><span><i class="mrp-legend-dot mrp-legend-maintenance"></i>Maintenance</span><span><i class="mrp-legend-dot mrp-legend-priority"></i>Priority IOA (label and outline)</span></div>'+
   '<span class="mrp-calendar-count">'+slots.length+' observations'+(!adminView()?' · '+count+' available · '+priorityCount+' priority IOA available':'')+'</span></div>'+
   '<div class="mrp-message" role="status" aria-live="polite">'+e([message,assignmentSummary].filter(Boolean).join(' '))+'</div>'+
   '<div class="mrp-calendar" aria-label="'+e(monthName(month))+' calendar"><div class="mrp-weekdays">'+['Mon','Tue','Wed','Thu','Fri'].map(d=>'<div>'+d+'</div>').join('')+'</div><div class="mrp-grid">'+monthGrid(month).map(d=>dayCell(d,byDate.get(d))).join('')+'</div></div>'+
   '<section class="mrp-mobile-agenda"><h3>'+e(shortDate(mobileDay))+'</h3><div>'+ (dayRows.length?dayRows.map(event).join(''):'<p>No observations scheduled.</p>')+'</div></section>'+
   '<p class="mrp-calendar-foot">'+(adminView()?'No Friday observations. Draft slots do not enable collection.':'Monday–Thursday. Approved assignments appear in My Day Schedule.')+'</p>'+
   coveragePanel()+management()+
   '<dialog class="mrp-dialog" aria-labelledby="mrp-dialog-title"><div class="mrp-dialog-content"></div></dialog></section>';
 }
 function showDetail(id){
  const r=rows.find(x=>x.id===id);if(!r)return;
  detailId=id;
  const s=state(r),dialog=root.querySelector('.mrp-dialog'),body=dialog.querySelector('.mrp-dialog-content');
  const attrs='data-id="'+e(id)+'"';
  let actions='';
  if(adminView()){
   if(r.disruption){
    const d=r.disruption,targets=notices.filter(n=>n.disruption_id===d.id),replacement=rows.find(q=>q.id===d.replacement_slot_id);
    actions='<div class="mrp-notice"><strong>'+e(disruptionReasons.find(x=>x[0]===d.reason)?.[1]||d.reason)+'</strong><p>'+e(d.brief_note)+'</p><p>Original session preserved. No outcome score recorded.'+(d.affects_phase_interpretation?' Review phase timing and critical probes.':'')+'</p></div>';
    if(targets.length)actions+='<div class="mrp-link-form"><strong>Observer notices</strong>'+targets.map(n=>'<p>'+e(nameOf(n.observer_id))+' · '+(n.acknowledged_at?'Acknowledged':'Awaiting acknowledgment')+'</p>').join('')+'<small>Portal notice only. Contact observers directly for urgent changes.</small>'+btn('Copy cancellation message','copy-cancellation',attrs,true)+'</div>';
    if(d.resolution==='pending'){
     const candidates=replacementCandidates(r,allRows);
     actions+='<form class="mrp-link-form" data-resolve-form><strong>Replacement decision</strong><input type="hidden" name="disruption_id" value="'+e(d.id)+'"><label>Decision<select name="resolution" required><option value="replacement_planned">Create replacement draft</option><option value="reviewed_skip">Reviewed · no replacement</option></select></label><label data-replacement-date>Replacement date<select name="replacement_date"><option value="">Choose a date</option>'+candidates.map(x=>'<option value="'+e(x.date)+'">'+e(shortDate(x.date))+(x.sameSchool?' · same-school visit':'')+'</option>').join('')+'</select></label><small>'+(candidates.length?'Suggested dates preserve the time and avoid conflicts and planned phase changes.':'No safe suggested dates in the current phase. Review the phase schedule before deciding.')+'</small><label>Decision / rationale<textarea name="note" maxlength="700" required placeholder="Brief non-identifying rationale; review critical probes and IOA."></textarea></label><button type="submit" class="mrp-button">Save reviewed decision</button></form>';
    }else actions+='<div class="mrp-notice"><strong>'+e(stateLabel[s])+'</strong><p>'+e(d.resolution_note||'')+'</p>'+(replacement?'<button class="mrp-button mrp-outline" type="button" data-act="event" data-id="'+e(replacement.id)+'">View replacement · '+e(shortDate(replacement.observation_date))+'</button>':'')+'</div>';
    if(d.study_event_id)actions+='<p>Review the study event separately in the participant record.</p>';
   }else if(r.live_slot_id){
    actions='<p class="mrp-notice">Official assignment · '+e(stateLabel[s]||s)+'. The original reservation is locked; the existing observer portal receives the live assignment.</p>';
    if(r.live)actions+='<p class="mrp-dialog-meta">Primary: '+e(nameOf(r.live.primary_observer_id))+(r.live.secondary_observer_id?' · IOA: '+e(nameOf(r.live.secondary_observer_id)):' · Solo observation')+'</p>';
    if(r.live&&['needs_assignment','scheduled','confirmed','needs_reschedule'].includes(r.live.status)){
      const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      if(r.observation_date===today){
       actions+=btn('Student present · enable collection','attendance-present',attrs)+btn('Student absent · needs reschedule','attendance-absent',attrs,true);
      }else actions+='<p>Confirm attendance on the observation day before collection.</p>';
    }
    if(r.live&&['needs_assignment','scheduled','confirmed','needs_reschedule','cancelled'].includes(r.live.status)&&!r.live.observation_id)actions+=btn('Record missed / disrupted observation','disrupt',attrs,true);
    if(s==='completed')actions+='<p>Review scores and IOA in the participant record.</p>';
    actions+='<a class="mrp-button mrp-outline" href="/research-admin/#weekly-schedule-section">Review live assignments</a>';
   }else{
    if(!hasInterest(r)&&r.status!=='cancelled')actions+=btn('Edit observation','edit',attrs,true);
    if(!hasInterest(r)&&['draft','hold'].includes(r.status))actions+=btn('Open for sign-up','open',attrs);
    if(!r.time_confirmed&&['draft','open'].includes(r.status))actions+=btn('Confirm time','confirm_time',attrs,true)+btn('Researcher override','override-time',attrs,true);
    if(!hasInterest(r)&&!['hold','cancelled'].includes(r.status))actions+=btn('Put on hold','hold',attrs,true);
    if(['draft','open'].includes(r.status))actions+=btn('Record missed / disrupted observation','disrupt',attrs,true);
    if(['draft','open','hold'].includes(r.status)&&r.observation_date>=fieldworkToday())actions+=btn(r.ioa_target?'Remove IOA priority':'Mark priority IOA','ioa-priority',attrs,true);
    if(r.status==='open'){
     const interested=r.availability||[],eligible=new Set(interested.filter(a=>a.eligible===true).map(a=>a.observer_id));
     const choices=roster.filter(o=>eligible.has(o.id)||researcherIds.includes(o.id)).sort((a,b)=>Number(researcherIds.includes(a.id))-Number(researcherIds.includes(b.id))||a.display_name.localeCompare(b.display_name));
     const plan=r.role_plan||{};
     const options=(selected,empty)=>'<option value="">'+e(empty)+'</option>'+choices.map(o=>opt(o.id,o.display_name+(researcherIds.includes(o.id)?' · researcher backup':''),selected)).join('');
     actions+='<div class="mrp-link-form"><strong>Collector availability ('+interested.length+')</strong>'+(interested.length?interested.map(a=>'<p>'+e(nameOf(a.observer_id))+' · '+(a.eligible?'Qualified':'Training / access pending')+'</p>').join(''):'<p>No availability submitted.</p>')+'<small>Several people can sign up; this does not assign a role.</small></div>';
     actions+='<form class="mrp-link-form" data-role-form><strong>Review and save roles</strong><input type="hidden" name="id" value="'+e(r.id)+'"><label>Primary observer<select name="primary_id" required>'+options(plan.primary_id,'Choose primary collector')+'</select></label><label>IOA observer<select name="secondary_id">'+options(plan.secondary_id,'No paired observer yet')+'</select></label>'+(r.ioa_target?'<label><input type="checkbox" name="allow_solo" '+(plan.allow_priority_solo?'checked':'')+'> Explicitly plan solo collection for this priority IOA slot.</label>':'')+'<small>Independent collectors first; researcher backup is an explicit choice. Saving roles does not change the study phase or start collection.</small><button class="mrp-button" type="submit">Save observer roles</button></form>';
     if(r.role_plan)actions+=btn('Clear planned roles','clear-roles',attrs,true);
     if(hasInterest(r))actions+=btn('Reset availability for rescheduling','reset-availability',attrs,true);
    }
    if(isApprovedUnlinked(r)){
     actions+='<p class="mrp-notice"><strong>Roles saved · waiting for official assignment</strong><br>'+e(assignmentWaiting.get(r.id)||'Refresh the calendar to check readiness.')+'</p>';
    }
    if(r.role_plan&&r.time_confirmed&&r.status==='open'){
     const cases=(window.__mrResearchAdminState?.operations?.cases||[]).filter(c=>c.is_test===false&&!c.archived_at&&Number(c.protocol?.stagger_position)===Number(r.tier));
     if(cases.length)actions+='<form class="mrp-link-form" data-link-form><p><strong>Create official assignment</strong></p><input type="hidden" name="id" value="'+e(r.id)+'"><label>Participant<select name="case_id" required><option value="">Choose matching study record</option>'+cases.map(c=>opt(c.id,c.study_id||c.case_code,'')).join('')+'</select></label><button class="mrp-button" type="submit">Create official assignment</button></form>';
     else actions+='<p class="mrp-notice">No participant record for this dyad. Complete participant setup first.</p>';
    }
   }
  }else if(preview){
   actions='<p class="mrp-notice">Researcher preview only. To publish or change a slot, open Manage calendar.</p>';
  }else if(s==='available'){
   const peers=sameSchoolPair(rows.filter(available),r);
   if(peers.length){const pair=[r,peers[0]].sort((a,b)=>a.planned_start.localeCompare(b.planned_start));actions='<div class="mrp-pair"><strong>Same-school double observation</strong><p>'+pair.map(x=>e(initials(x)+' · '+timeRange(x))).join('<br>')+'</p><small>60 minutes of observation, plus classroom transition.</small></div>'+btn('Sign up for both observations','request-pair','data-ids="'+e(pair.map(x=>x.id).join(','))+'"')+btn('Sign up for this observation only','request',attrs,true);}
   else actions=btn('Sign up for this observation','request',attrs);
  }else if(s==='requested')actions=btn('Withdraw request','release',attrs,true);
  else if(s==='approved')actions='<p>Planned '+e(r.planned_role==='primary'?'primary':'IOA')+' observer. This is not an official collection assignment yet. Contact the researcher to change your availability.</p><button type="button" class="mrp-button mrp-outline" data-act="my-schedule">My Day Schedule</button>';
  else actions='<p>This observation is already reserved.</p>';
  if(!preview&&s==='approved'&&r.time_confirmed&&!r.live_slot_id)actions+=btn('Add to my calendar','calendar',attrs,true);
  body.innerHTML='<div class="mrp-dialog-head"><div><p class="mrp-kicker">'+e(shortDate(r.observation_date))+'</p><h3 id="mrp-dialog-title">'+e(initials(r))+' · '+e(r.school)+'</h3></div><button type="button" class="mrp-close" data-act="close" aria-label="Close">×</button></div>'+
   '<p class="mrp-dialog-time">'+e(timeRange(r))+'</p><p class="mrp-dialog-meta">'+e(displayStatus(r))+' · '+e(phases.includes(r.phase)?fmtPhase(r.phase):'Phase not specified')+(r.ioa_target?' · Priority IOA':' · Standard observation')+' · '+(adminView()&&r.time_confirmed&&r.override?'Researcher scheduled · '+e(new Date(r.override.recorded_at).toLocaleString('en-US',{timeZone:'America/Denver'}))+' MT · '+e(r.override.reason):r.time_confirmed?'Time set':'Provisional time')+'</p>'+
   (adminView()?'<p class="mrp-dialog-meta">'+e(fmtPhase(r.phase))+' · '+e(r.purpose)+(r.researcher_required?' · Researcher present':'')+(r.claimed_by?' · '+e(nameOf(r.claimed_by)):'')+'</p>':'')+
   '<div class="mrp-dialog-actions">'+actions+'</div>';
  if(!dialog.open)dialog.showModal();
 }
 function openDisruption(r,reason=''){
  const dialog=root.querySelector('.mrp-dialog'),body=dialog.querySelector('.mrp-dialog-content');
  body.innerHTML='<div class="mrp-dialog-head"><h3 id="mrp-dialog-title">Record disruption</h3><button type="button" class="mrp-close" data-act="close" aria-label="Close">×</button></div><p>'+e(initials(r)+' · '+shortDate(r.observation_date)+' · '+timeRange(r))+'</p><p>Records the disruption without an observation score or phase change. Contact assigned observers before travel; portal notices are sent.</p><form class="mrp-link-form" data-disrupt-form><input type="hidden" name="id" value="'+e(r.id)+'"><label>Reason<select name="reason" required>'+disruptionReasons.map(([key,label])=>opt(key,label,reason||'missed_observation')).join('')+'</select></label><label>Brief non-identifying note<textarea name="note" maxlength="700" required></textarea></label><label><input type="checkbox" name="phase_review" checked '+(r.phase==='baseline'?'disabled':'')+'> Review effect on phase interpretation</label><button type="submit" class="mrp-button">Record disruption</button></form>';
  if(!dialog.open)dialog.showModal();
 }
 function openPriority(r){
  const dialog=root.querySelector('.mrp-dialog'),body=dialog.querySelector('.mrp-dialog-content');
  body.innerHTML='<div class="mrp-dialog-head"><h3 id="mrp-dialog-title">'+(r.ioa_target?'Remove':'Add')+' priority IOA</h3><button type="button" class="mrp-close" data-act="close" aria-label="Close">×</button></div><p>'+e(initials(r)+' · '+shortDate(r.observation_date))+'</p><p>Priority changes do not change actual IOA. Review both Vista slots if applicable.</p><form class="mrp-link-form" data-priority-form><input type="hidden" name="id" value="'+e(r.id)+'"><input type="hidden" name="priority" value="'+String(!r.ioa_target)+'"><label>Reason<textarea name="note" maxlength="500" required></textarea></label><button type="submit" class="mrp-button">Save priority change</button></form>';
  if(!dialog.open)dialog.showModal();
 }
 async function reviewChange(rpc,args,success){
  if(!adminView()||busy)return;busy=true;message='Saving review…';root.querySelector('.mrp-dialog')?.close();render();
  try{const res=await client.rpc(rpc,args);if(res.error)throw res.error;message=success;}
  catch(err){message=err.message||'Could not save review.';}
  finally{busy=false;if(active()){await reload();if(active()&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('mr-live-schedule-updated'));}}
 }
 function showEdit(r){
  const dialog=root.querySelector('.mrp-dialog'),body=dialog.querySelector('.mrp-dialog-content');
  body.innerHTML='<div class="mrp-dialog-head"><h3 id="mrp-dialog-title">Edit '+e(initials(r))+' · '+e(r.school)+'</h3><button type="button" class="mrp-close" data-act="close" aria-label="Close">×</button></div><p>Edits return the slot to draft. Review probe timing and travel.</p><form data-edit-form><input type="hidden" name="id" value="'+e(r.id)+'"><label>Date<input type="date" name="date" min="2027-01-05" max="2027-05-25" value="'+e(r.observation_date)+'" required></label><label>Start time<input type="time" name="start" value="'+e(r.planned_start.slice(0,5))+'" required></label><label>School<input name="school" maxlength="100" value="'+e(r.school)+'" required></label><button class="mrp-button" type="submit">Save draft</button></form>';
  if(!dialog.open)dialog.showModal();
 }
 async function change(ids,action,extra={}){
  if(busy||!ids.length||preview)return;
  if(adminView()&&['open','open-all','hold','cancel','clear','approve','approve-all','confirm_time'].includes(action)){
   const prompts={open:'Open this reviewed slot for authorized observers?', 'open-all':'Open all draft slots? Held enrollments remain hidden.',hold:'Put this slot on hold?',cancel:'Cancel this planning slot? Review probe requirements first.',clear:'Clear this reservation? Contact its observer first.',approve:'Approve this provisional reservation?','approve-all':'Approve all pending reservations?',confirm_time:'Confirm the classroom observation time?'};
   if(!window.confirm(prompts[action]))return;
  }
  root.querySelector('.mrp-dialog')?.close();busy=true;message='Saving…';render();
  try{
   const rpc=adminView()?'research_spring_planner_manage':'research_spring_signup_change';
   const a=action==='open-all'?'open':action==='approve-all'?'approve':action==='request-pair'?'request':action;
   const result=await client.rpc(rpc,{target_ids:ids,action:a,...extra});
   if(result.error)throw result.error;
   message=adminView()?(a==='approve'?'Reservations approved.':'Planning update saved.'):a==='release'?'Availability withdrawn.':'Availability saved. Roles will be assigned after review.';
  }catch(err){message=err.message||'Could not save. Please try again.';}
  finally{busy=false;if(active()){await reload();if(active()&&adminView()&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('mr-live-schedule-updated'));}}
 }
 async function officialChange(action,id,extra={}){
  if(!adminView()||busy||!id)return;
  const confirm=action==='link'?'Create an official observation assignment? This does not start data collection or change phase.':action==='student_present'?'Confirm the student is present today and enable the assigned observers to collect?':'Record student absence? The observation remains in the record as needing reschedule, not a zero.';
  if(!window.confirm(confirm))return;
  root.querySelector('.mrp-dialog')?.close();busy=true;message='Saving official assignment…';render();
  try{
   const res=action==='link'?await client.rpc('research_admin_link_spring_slot',{target_slot_id:id,...extra}):await client.rpc('research_admin_spring_attendance',{target_plan_id:id,attendance:action});
   if(res.error)throw res.error;
   message=action==='link'?'Official assignment created. Confirm attendance on the observation day.':action==='student_present'?'Attendance confirmed. The official observer session is enabled.':'Absence recorded. Review rescheduling and notify the observer.';
  }catch(err){message=err.message||'Could not update official assignment.';}
  finally{busy=false;if(active()){await reload();if(active()&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('mr-live-schedule-updated'));}}
 }
 function setMonth(next){
  if(next<FIRST_MONTH||next>LAST_MONTH)return;
  month=next;mobileDay=monthRows()[0]?.observation_date||monthGrid(month).find(d=>monthStart(d)===month)||month;render();
 }
 root.addEventListener('click',event=>{
  if(!active()||busy||loading)return;
  const b=event.target.closest('[data-act]');if(!b)return;
  const a=b.dataset.act,id=b.dataset.id;
  if(a==='signup-month'&&months.includes(b.dataset.month)){
   setMonth(b.dataset.month);
   root.querySelector('[data-act="signup-month"][aria-pressed="true"]')?.focus({preventScroll:true});
   return;
  }
  if(a==='prev'||a==='next'){setMonth(shiftMonth(month,a==='prev'?-1:1));return;}
  if(a==='day'){mobileDay=b.dataset.value;render();return;}
  if(a==='refresh'){message='';reload();return;}
  if(a==='mine'){mine=!mine;priority=false;school='';render();return;}
  if(a==='preview'&&admin&&!researcherPreview){preview=!preview;mine=false;priority=false;school='';render();if(!preview)void reload();return;}
  if(a==='event'){showDetail(id);return;}
  if(a==='close'){root.querySelector('.mrp-dialog')?.close();detailId='';return;}
  if(a==='my-schedule'&&!adminView()&&!preview){root.querySelector('.mrp-dialog')?.close();document.getElementById('my-schedule')?.scrollIntoView({block:'start'});return;}
  if(a==='attendance-present'&&adminView()){void officialChange('student_present',id);return;}
  if(a==='attendance-absent'&&adminView()){const r=rows.find(x=>x.id===id);if(r)openDisruption(r,'student_absence');return;}
  if(a==='disrupt'&&adminView()){const r=rows.find(x=>x.id===id);if(r)openDisruption(r);return;}
  if(a==='ioa-priority'&&adminView()){const r=rows.find(x=>x.id===id);if(r)openPriority(r);return;}
  if(a==='copy-cancellation'&&adminView()){const r=rows.find(x=>x.id===id);if(r){const text='Hi! The research observation scheduled for '+shortDate(r.observation_date)+' at '+timeRange(r)+' will not take place. Please do not travel for this session. Check your observer portal for updates. Thank you!';if(navigator.clipboard?.writeText)navigator.clipboard.writeText(text).then(()=>{b.textContent='Copied · contact observer';}).catch(()=>window.prompt('Copy cancellation message',text));else window.prompt('Copy cancellation message',text);}return;}
  if(a==='edit'&&adminView()){const r=rows.find(x=>x.id===id);if(r)showEdit(r);return;}
  if(a==='calendar'){const r=rows.find(x=>x.id===id);if(r&&!preview&&state(r)==='approved'&&r.time_confirmed)downloadICS(r);return;}
  if(a==='open-all'&&adminView()){change(rows.filter(r=>r.status==='draft'&&!r.live_slot_id).map(r=>r.id),a);return;}
  if(a==='override-time'&&adminView()){
   const r=rows.find(x=>x.id===id);
   if(!r||r.time_confirmed||r.live_slot_id||!['draft','open'].includes(r.status))return;
   const explanation=window.prompt('Researcher override · '+initials(r)+' · '+r.observation_date+' · '+timeRange(r)+' · '+r.school+'\nSet this time without teacher confirmation. Live collection requirements stay in place. Your account, time and reason will be recorded.\nReason (1–300 characters, no names or student details)');
   if(explanation===null)return;
   if(!explanation.trim()||explanation.trim().length>300){window.alert('Enter a reason of 1 to 300 characters. Nothing was saved.');return;}
   void reviewChange('research_admin_override_time',{target_slot_id:id,expected_update:r.updated_at,explanation:explanation.trim()},'Researcher time recorded. Live collection requirements still apply.');
   return;
  }
  if(a==='clear-roles'&&adminView()){if(window.confirm('Clear reviewed roles? Availability will be kept.'))void reviewChange('research_admin_spring_plan_roles',{target_slot_id:id,target_primary_id:null,target_secondary_id:null,target_allow_priority_solo:false},'Roles cleared. Availability retained.');return;}
  if(a==='reset-availability'&&adminView()){if(window.confirm('Contact interested collectors first. Reset all provisional availability and roles for this unlinked slot?'))void reviewChange('research_admin_spring_reset_availability',{target_slot_id:id},'Availability reset. Review the new date before reopening.');return;}
  if(a==='request-pair'&&!adminView()){change(b.dataset.ids.split(','),a);return;}
  if(['request','release','open','hold','cancel','clear','approve','confirm_time'].includes(a))change([id],a);
 },{signal:controller.signal});
 root.addEventListener('change',async event=>{
  if(!active()||busy||loading)return;const t=event.target;
  if(t.name==='resolution'&&t.closest('[data-resolve-form]')){const row=t.closest('form').querySelector('[data-replacement-date]');row.hidden=t.value==='reviewed_skip';return;}
  if(t.dataset.filter==='month'){setMonth(t.value);return;}
  if(t.dataset.filter==='school'){school=t.value;render();return;}
  if(t.dataset.filter==='priority'){priority=t.checked;render();return;}
  if(adminView()&&t.dataset.member){
   const enabled=t.checked;
   if(!window.confirm(enabled?'Enable planning access for this authorized research team member?':'Disable planning access? Existing reservations must be reviewed separately.')){t.checked=!enabled;return;}
   busy=true;
   try{const res=await client.from('research_spring_planner_members').upsert({observer_id:t.dataset.member,enabled,updated_at:new Date().toISOString()},{onConflict:'observer_id'});if(res.error)throw res.error;message='Observer access updated.';}catch(err){message=err.message||'Could not save access.';}finally{busy=false;if(active())await reload();}
  }
 },{signal:controller.signal});
 root.addEventListener('submit',event=>{
  if(!active()||!adminView()||busy||loading)return;
  if(event.target.matches('[data-disrupt-form]')){event.preventDefault();const f=new FormData(event.target);const r=rows.find(x=>x.id===f.get('id'));if(!r)return;void reviewChange('research_admin_spring_record_disruption',{target_plan_id:r.id,target_reason:f.get('reason'),target_note:f.get('note'),target_phase_review:r.phase==='baseline'||f.has('phase_review')},'Disruption recorded. Review replacement and contact any assigned observers.');return;}
  if(event.target.matches('[data-resolve-form]')){event.preventDefault();const f=new FormData(event.target),resolution=f.get('resolution'),date=resolution==='reviewed_skip'?null:f.get('replacement_date');if(resolution==='replacement_planned'&&!date){window.alert('Choose a replacement date or record a reviewed skip.');return;}void reviewChange('research_admin_spring_resolve_disruption',{target_disruption_id:f.get('disruption_id'),target_resolution:resolution,target_date:date,target_note:f.get('note')},'Decision saved. Confirm the replacement draft before publishing.');return;}
  if(event.target.matches('[data-priority-form]')){event.preventDefault();const f=new FormData(event.target);void reviewChange('research_admin_spring_set_ioa_priority',{target_plan_id:f.get('id'),target_priority:f.get('priority')==='true',target_note:f.get('note')},'Priority updated. Actual IOA is unchanged.');return;}
  if(event.target.matches('[data-role-form]')){event.preventDefault();const f=new FormData(event.target),primary=f.get('primary_id'),secondary=f.get('secondary_id')||null;if(!primary||primary===secondary){window.alert('Choose different primary and IOA observers.');return;}void reviewChange('research_admin_spring_plan_roles',{target_slot_id:f.get('id'),target_primary_id:primary,target_secondary_id:secondary,target_allow_priority_solo:f.has('allow_solo')},'Observer roles saved.');return;}
  if(event.target.matches('[data-link-form]')){event.preventDefault();const f=new FormData(event.target),row=rows.find(x=>x.id===f.get('id'));if(!row?.role_plan)return;void officialChange('link',f.get('id'),{target_case_id:f.get('case_id'),allow_priority_solo:row.role_plan.allow_priority_solo===true});return;}
  if(!event.target.matches('[data-edit-form]'))return;
  event.preventDefault();const f=new FormData(event.target);
  change([f.get('id')],'edit',{new_date:f.get('date'),new_start:f.get('start'),new_school:f.get('school')});
 },{signal:controller.signal});
 if(admin&&typeof window!=='undefined')window.addEventListener('mr-open-planner-slot',event=>{
  if(!active())return;const r=rows.find(x=>x.id===event.detail?.id);if(!r){message='Refresh the calendar to locate this assignment.';render();return;}
  preview=false;mine=false;school='';priority=false;month=monthStart(r.observation_date);mobileDay=r.observation_date;render();showDetail(r.id);
 },{signal:controller.signal});
 root.innerHTML='<section class="mrp-shell"><h2>Loading observation calendar…</h2></section>';await reload();
}