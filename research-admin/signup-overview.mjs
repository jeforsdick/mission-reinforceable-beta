// Admin-only, read-only planning summary. Availability is never an assignment or observed IOA.
const byTime=(a,b)=>String(a.observation_date).localeCompare(String(b.observation_date))||String(a.planned_start).localeCompare(String(b.planned_start));
const usable=r=>!r.superseded_at&&!r.disruption&&!['cancelled','hold','draft'].includes(r.status)&&!['needs_reschedule','cancelled','completed'].includes(r.live?.status);
const uniqueRequests=r=>{
 const m=new Map();
 for(const v of r.availability||[])if(v.observer_id&&!v.withdrawn_at)m.set(v.observer_id,Boolean(m.get(v.observer_id)||v.eligible===true));
 return m;
};
const primaryReviewed=r=>Boolean(r.role_plan?.primary_id&&r.role_plan.primary_eligible!==false);
const pairReviewed=r=>Boolean(primaryReviewed(r)&&r.role_plan.secondary_id&&r.role_plan.secondary_id!==r.role_plan.primary_id&&r.role_plan.secondary_eligible!==false);
export function summarizeSignups({rows=[],members=[],roster=[],today}={}){
 const future=rows.filter(r=>r.observation_date>=today&&!r.superseded_at&&!r.disruption&&!['cancelled','needs_reschedule','completed'].includes(r.live?.status));
 const open=future.filter(r=>usable(r)&&r.status==='open'&&!r.live_slot_id).sort(byTime);
 const linked=future.filter(r=>usable(r)&&r.live_slot_id&&r.live?.primary_observer_id);
 const held=future.filter(r=>r.status==='hold').length,drafts=future.filter(r=>r.status==='draft').length;
 const enabled=new Set(members.filter(m=>m.enabled===true).map(m=>m.observer_id));
 const people=new Map(roster.map(o=>[o.id,{id:o.id,name:o.display_name||'Observer',enabled:enabled.has(o.id),windows:[],qualified:0,priority:0,reviewed:0,official:0}]));
 const get=id=>{if(!people.has(id))people.set(id,{id,name:'Unavailable observer account',enabled:false,windows:[],qualified:0,priority:0,reviewed:0,official:0});return people.get(id);};
 const items=open.map(r=>{
  const requests=uniqueRequests(r),qualified=[...requests.values()].filter(Boolean).length;
  const pending=new Set();
  for(const {observer_id:id} of r.provisional||[]){
   if(enabled.has(id)&&people.has(id)&&!requests.has(id)&&!(r.availability||[]).some(v=>v.observer_id===id)){
    pending.add(id);requests.set(id,false);
   }
  }
  const n=requests.size,reviewed=primaryReviewed(r),paired=pairReviewed(r);
  for(const [id,eligible] of requests){
   const p=get(id);p.windows.push({slot:r,eligible,provisional:pending.has(id)});if(eligible)p.qualified++;if(r.ioa_target)p.priority++;
  }
  if(reviewed)get(r.role_plan.primary_id).reviewed++;
  if(paired)get(r.role_plan.secondary_id).reviewed++;
  const noInterest=n===0&&!reviewed;
  const priorityGap=Boolean(r.ioa_target&&!paired&&n<2);
  const qualificationGap=Boolean((n>0&&qualified===0&&!reviewed)||(r.ioa_target&&!paired&&n>=2&&qualified<2));
  return {slot:r,requestCount:n,qualified,reviewed,paired,noInterest,priorityGap,qualificationGap};
 });
 for(const r of linked){
  get(r.live.primary_observer_id).official++;
  if(r.live.secondary_observer_id&&r.live.secondary_observer_id!==r.live.primary_observer_id)get(r.live.secondary_observer_id).official++;
 }
 const priority=items.filter(i=>i.slot.ioa_target),collectors=[...people.values()].filter(p=>p.enabled||p.windows.length||p.reviewed||p.official).sort((a,b)=>b.windows.length-a.windows.length||a.name.localeCompare(b.name));
 return {open:items.length,requested:items.filter(i=>i.requestCount>0).length,requests:items.reduce((n,i)=>n+i.requestCount,0),
  respondents:collectors.filter(p=>p.windows.length>0).length,enabled:roster.filter(o=>enabled.has(o.id)).length,
  priority:priority.length,potentialPairs:priority.filter(i=>i.requestCount>=2).length,qualifiedPairs:priority.filter(i=>i.qualified>=2).length,
  noInterest:items.filter(i=>i.noInterest).length,reviewed:items.filter(i=>i.reviewed).length,reviewedPairs:items.filter(i=>i.paired).length,
  official:linked.length,held,drafts,collectors,gaps:items.filter(i=>i.noInterest||i.priorityGap||i.qualificationGap)};
}
export function summarizeVolunteers(data){
 if(!data||!Array.isArray(data.requests))return null;
 const pending=data.requests.filter(r=>['new','contacted'].includes(r.status));
 return {open:data.open===true,newRequests:pending.filter(r=>r.status==='new').length,pending:pending.length,
 people:new Set(pending.map(r=>String(r.email||'').trim().toLowerCase()).filter(Boolean)).size,
 selections:pending.reduce((n,r)=>n+(r.selections||[]).filter(s=>s.current===true).length,0)};
}
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
const day=v=>new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(v+'T12:00:00Z'));
const time=v=>{const [h,m]=String(v).slice(0,5).split(':').map(Number);return (h%12||12)+':'+String(m).padStart(2,'0')+' '+(h<12?'AM':'PM');};
function windowLabel(r){return day(r.observation_date)+' · '+time(r.planned_start)+'–'+time(r.planned_end)+' · '+r.school;}
function button(label,action,cls='so-button'){const b=el('button',cls,label);b.type='button';b.addEventListener('click',action);return b;}
function metric(label,value,caption){const c=el('article','so-metric');c.append(el('span','so-label',label),el('strong','so-value',value),el('small','so-caption',caption));return c;}
function fraction(n,d){return n+' / '+d;}
export function renderSignupOverview(root,{plan,volunteers,refresh,openSlot,openVolunteers}){
 const heading=el('div','so-heading'),title=el('div');title.append(el('p','so-kicker','FIELDWORK STAFFING'),el('h2','','Sign-up overview'),el('p','so-note','Upcoming open, unlinked observations across the semester. Availability is not an assignment.'));heading.append(title,button('Refresh sign-ups',refresh));
 root.replaceChildren(heading);
 const metrics=el('div','so-metrics');
 if(plan){
 metrics.append(metric('Open observation windows',String(plan.open),plan.held+' held · '+plan.drafts+' draft, excluded'),
 metric('Windows with potential availability',fraction(plan.requested,plan.open),plan.requests+' selections · '+plan.respondents+' collectors responded'),
 metric('Potential priority IOA',fraction(plan.potentialPairs,plan.priority),plan.qualifiedPairs+' with two qualified requesters'),
 metric('No requests or primary plan',String(plan.noInterest),'Open windows needing an initial collector'));
 }else metrics.append(metric('Regular collectors','—',plan===null?'Availability could not be loaded. Refresh to retry.':'Loading calendar…'));
 if(volunteers){
 metrics.append(metric('New volunteer requests',String(volunteers.newRequests),volunteers.people+' people awaiting review · '+volunteers.selections+' current selections'));
 }else metrics.append(metric('New volunteer requests','—',volunteers===null?'Volunteer requests could not be loaded.':'Loading volunteer requests…'));
 root.append(metrics);
 const volunteerLine=el('div','so-status');
 volunteerLine.append(el('span','',volunteers?(volunteers.open?'Public recruitment open':'Public recruitment closed')+' · Matching volunteer selections count toward potential coverage only. Verify email and transfer selections before assigning roles.':'Volunteer status is separate from regular availability.'),button('Review volunteers',openVolunteers));
 root.append(volunteerLine);
 if(!plan)return;
 root.append(el('p','so-note',plan.enabled+' active linked accounts with planning access · '+plan.reviewed+' reviewed primary plans ('+plan.reviewedPairs+' reviewed IOA pairs) · '+plan.official+' upcoming official primary assignments. Potential IOA counts distinct people interested in the same priority slot. Provisional selections are excluded from qualified totals and assignments.'));
 const team=el('section','so-section');team.append(el('h3','','Availability by collector'));
 if(!plan.collectors.length)team.append(el('p','so-note','No collectors with access, availability, or upcoming roles.'));
 else{
  for(const p of plan.collectors){
   const row=el('details','so-person'),summary=el('summary','so-person-head'),who=el('span','so-person-name');
   who.append(el('strong','',p.name),el('small','',p.enabled?'Planning access enabled':'Planning access disabled / unavailable'));
   const counts=el('span','so-person-counts');counts.append(el('strong','',p.windows.length+' selected'+(p.windows.some(w=>w.provisional)?' · '+p.windows.filter(w=>w.provisional).length+' provisional':'')),el('small','',p.qualified+' qualified · '+p.priority+' priority IOA'),el('small','',p.reviewed+' reviewed roles · '+p.official+' official roles'));
   summary.append(who,counts);row.append(summary);
   if(p.windows.length){const list=el('div','so-person-windows');for(const w of p.windows){const b=button(windowLabel(w.slot)+(w.provisional?' · Provisional':w.eligible?' · Qualified':' · Training/access pending'),()=>openSlot(w.slot.id),'so-window');list.append(b);}row.append(list);}
   else row.append(el('p','so-note so-empty','No availability submitted for upcoming open windows.'));
   team.append(row);
  }
 }
 root.append(team);
 const gaps=el('details','so-section so-gaps'),sum=el('summary','', 'Observations needing coverage ('+plan.gaps.length+')');gaps.append(sum);
 const controls=el('div','so-gap-controls'),label=el('label','','Filter observations'),select=el('select');select.setAttribute('aria-label','Filter coverage gaps');
 for(const [v,l] of [['all','All coverage gaps'],['no','No requests or primary plan'],['ioa','Priority IOA: fewer than two requests'],['qual','Training/access gaps']]){const o=el('option','',l);o.value=v;select.append(o);}
 label.append(select);controls.append(label);gaps.append(controls);
 const list=el('div','so-gap-list');gaps.append(list);
 function renderGaps(){
 const selected=plan.gaps.filter(i=>select.value==='all'||(select.value==='no'&&i.noInterest)||(select.value==='ioa'&&i.priorityGap)||(select.value==='qual'&&i.qualificationGap));
 list.replaceChildren(el('p','so-note',selected.length+' observations'));
 for(const i of selected){
  const b=button('',()=>openSlot(i.slot.id),'so-window so-gap-row'),left=el('span','so-window-info');
  left.append(el('strong','',windowLabel(i.slot)),el('small','',(i.slot.ioa_target?'Priority IOA · ':'')+i.requestCount+' available · '+i.qualified+' qualified'+(i.reviewed?' · Primary reviewed':'')));
  const flags=[i.noInterest?'No requests':null,i.priorityGap?'Needs more availability':null,i.qualificationGap?'Qualification pending':null].filter(Boolean);
  b.append(left,el('small','so-gap-flag',flags.join(' · ')));list.append(b);
 }
 if(!selected.length)list.append(el('p','so-note','No observations match this filter.'));
 }
 select.addEventListener('change',renderGaps);renderGaps();root.append(gaps);
}
