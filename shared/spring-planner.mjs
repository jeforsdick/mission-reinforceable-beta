/* Private provisional schedule UI. Never opens cases, starts observations, or changes study phases. */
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
 for(const [day,group] of grouped(ordered(rows.filter(r=>r.status!=='cancelled'&&r.status!=='hold')))){
  for(let i=1;i<group.length;i++){
   const a=group[i-1],b=group[i],gap=mins(b.planned_start)-mins(a.planned_end),same=a.school.toLowerCase()===b.school.toLowerCase(),required=same?5:30;
   if(gap<required)warnings.push({day,first:a.id,second:b.id,gap,required,message:shortDate(day)+': '+a.school+' → '+b.school+' needs '+required+' min; only '+gap+' min available.'});
  }
  const nay=group.findIndex(r=>Number(r.tier)===2);
  if(nay>=0&&nay!==group.length-1)warnings.push({day,message:shortDate(day)+': the afternoon-only tier must be the last observation.'});
  const vista=group.findIndex(r=>r.school.toLowerCase().includes('vista'));
  if(vista>=0&&group.slice(vista+1).some(r=>!r.school.toLowerCase().includes('vista')))warnings.push({day,message:shortDate(day)+': keep Vista as the final school.'});
 }
 return warnings;
}
export function coverage(rows){
 return [1,2,3,4,5].map(tier=>({tier,phases:phases.map(phase=>{
  const s=rows.filter(r=>Number(r.tier)===tier&&r.phase===phase&&r.status!=='cancelled');
  const count=s.length,target=Math.ceil(count/2),planned=s.filter(r=>r.ioa_target).length;
  const requested=s.filter(r=>r.claim_status==='requested').length,approved=s.filter(r=>r.claim_status==='approved').length;
  return {phase,count,target,planned,requested,approved,missing:Math.max(0,target-requested-approved)};
 })}));
}
const humanState={available:'Available',requested:'Request sent',approved:'Reserved',filled:'Filled',draft:'Draft',hold:'On hold',cancelled:'Cancelled',open:'Open'};
function downloadICS(r){
 // Planning reservation, not a live observation record. Use fixed America/Denver wall time.
 const esc=v=>String(v).replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
 const d=r.observation_date.replaceAll('-',''), stamp=new Date().toISOString().replace(/[-:]/g,'').split('.')[0]+'Z';
 const tt=t=>t.slice(0,5).replace(':','')+'00';
 const content=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Mission Reinforceable//Research Planner//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','BEGIN:VEVENT','UID:'+r.id+'@missionreinforceable.com','DTSTAMP:'+stamp,'DTSTART;TZID=America/Denver:'+d+'T'+tt(r.planned_start),'DTEND;TZID=America/Denver:'+d+'T'+tt(r.planned_end),'SUMMARY:MR research observation reservation','LOCATION:'+esc(r.school),'DESCRIPTION:'+esc('Researcher-approved planning reservation. Confirm live assignment before collecting. Open your secure observer portal: https://www.missionreinforceable.com/observer/'),'URL:https://www.missionreinforceable.com/observer/','END:VEVENT','END:VCALENDAR',''].join('\r\n');
 const url=URL.createObjectURL(new Blob([content],{type:'text/calendar;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='MR-observation-'+r.observation_date+'.ics';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export async function mountSpringPlanner(root,client,{admin=false}={}){
 if(!root||!client)return;
 const token=Symbol('planner');root._mrPlanner=token;
 let rows=[],members=[],roster=[],selected=new Set(),week='',mode='week',priority=!admin,school='',period='',status='',message='',busy=false,allowed=true;
 const active=()=>root._mrPlanner===token;
 function notify(msg){message=msg;render();}
 function deriveState(r){return admin?(r.status==='open'?(r.claim_status||'available'):r.status):r.state;}
 const nameOf=id=>roster.find(o=>o.id===id)?.display_name||'Observer';
 function selectable(r){return admin?r.status!=='cancelled':r.state==='available';}
 function filtered(){
  return rows.filter(r=>(!priority||r.ioa_target)&&(!school||school===r.school)&&(!period||(period==='morning'?mins(r.planned_start)<720:mins(r.planned_start)>=720))&&(!status||deriveState(r)===status)&&
  (mode!=='mine'||['requested','approved'].includes(deriveState(r)))&&
  (mode!=='week'||monday(r.observation_date)===week));
 }
 async function reload(){
  try{
   if(admin){
    const [s,m,o,a]=await Promise.all([
     client.from('research_spring_planner_slots').select('*').order('observation_date').order('planned_start'),
     client.from('research_spring_planner_members').select('*'),
     client.from('research_observers').select('id,display_name,active,observer_type').eq('active',true),
     client.from('research_observer_accounts').select('observer_id,active').eq('active',true).not('auth_user_id','is',null)
    ]);
    for(const x of [s,m,o,a])if(x.error)throw x.error;
    rows=ordered(s.data||[]);members=m.data||[];const linked=new Set((a.data||[]).map(a=>a.observer_id));roster=(o.data||[]).filter(o=>linked.has(o.id));
   }else{
    const res=await client.rpc('research_spring_signup_list');if(res.error)throw res.error;
    allowed=!!res.data?.allowed;rows=ordered(res.data?.slots||[]);
   }
   if(!active())return;
   if(!week)week=rows.length?monday(rows[0].observation_date):'2027-01-04';
   selected=new Set([...selected].filter(id=>rows.some(r=>r.id===id&&selectable(r))));
   render();
  }catch(err){if(active())root.innerHTML='<div class="mrp-shell"><h2>Semester sign-up</h2><p role="alert">'+e(err.message||'Could not load planning data.')+'</p><button class="mrp-button" data-retry>Retry</button></div>';root.querySelector('[data-retry]')?.addEventListener('click',reload);}
 }
 function button(label,action,extra='',secondary=false){return '<button type="button" class="mrp-button '+(secondary?'mrp-outline':'')+'" data-act="'+action+'" '+extra+(busy?' disabled':'')+'>'+label+'</button>';}
 function renderSlot(r){
  const state=deriveState(r),sel=selected.has(r.id),available=selectable(r);
  const badge=state==='available'?(r.ioa_target?'Priority IOA':'Optional IOA'):(humanState[state]||state);
  const canExport=state==='approved'&&r.time_confirmed;
  return '<article class="mrp-slot '+(sel?'mrp-selected ':'')+(state==='hold'||state==='cancelled'?'mrp-muted':'')+'">'+
   '<div class="mrp-slot-top"><span class="mrp-pill mrp-state-'+e(state)+(state==='available'&&r.ioa_target?' mrp-priority':'')+'">'+e(badge)+'</span><span class="mrp-mini">'+(r.time_confirmed?'Time confirmed':'Draft time')+'</span></div>'+
   '<div class="mrp-time">'+e(labelTime(r.planned_start))+' <span>– '+e(labelTime(r.planned_end))+'</span></div>'+
   '<h4>'+e(r.school)+'</h4><p class="mrp-meta">Tier '+e(r.tier)+' · '+e(fmtPhase(r.phase))+' · 30 min</p>'+
   (admin?'<p class="mrp-purpose">'+e(r.purpose)+(r.researcher_required?' · Researcher present':'')+'</p>':'')+
   (admin&&r.claimed_by?'<p class="mrp-assigned">'+e(nameOf(r.claimed_by))+' · '+e(humanState[r.claim_status])+'</p>':'')+
   '<div class="mrp-slot-actions">'+
   (admin?
    (available?'<label class="mrp-check"><input type="checkbox" data-select="'+e(r.id)+'" '+(sel?'checked':'')+'> Select</label>':'')+
    (!r.claimed_by&&r.status!=='cancelled'?button('Edit','edit','data-id="'+e(r.id)+'"',true):'')+
    (state==='requested'?button('Approve','approve','data-id="'+e(r.id)+'"'): '')+
    (r.claimed_by?button('Clear','clear','data-id="'+e(r.id)+'"',true):'')
    :state==='available'?button(sel?'✓ Selected':'Select slot','select','data-id="'+e(r.id)+'"',sel):
      state==='requested'?button('Release request','release','data-id="'+e(r.id)+'"',true):
      state==='approved'?'<small>Contact the researcher to change this reservation.</small>':'<small>Already reserved</small>')+
    (canExport?button('Calendar ↓','calendar','data-id="'+e(r.id)+'"',true):'')+
   '</div></article>';
 }
 function render(){
  if(!active())return;
  if(!allowed&&!admin){root.innerHTML='<section class="mrp-shell"><div class="mrp-hero"><div><p class="mrp-kicker">SPRING FIELDWORK</p><h2>Observation sign-up</h2><p>Your planning access has not been enabled. Contact the research coordinator.</p></div></div></section>';return;}
  const visible=filtered(),days=grouped(visible);
  const allWeek=rows.filter(r=>monday(r.observation_date)===week);
  const open=rows.filter(r=>deriveState(r)==='available'&&r.ioa_target).length;
  const pending=rows.filter(r=>deriveState(r)==='requested').length;
  const approved=rows.filter(r=>deriveState(r)==='approved').length;
  const weeks=[...new Set(rows.map(r=>monday(r.observation_date)))];
  const schools=[...new Set(rows.map(r=>r.school))].sort();
  const kpi=(n,l,s)=>'<div class="mrp-kpi"><strong>'+e(n)+'</strong><span>'+e(l)+'</span><small>'+e(s)+'</small></div>';
  const tabs=[['week','Calendar'],['all','All dates'],...(!admin?[['mine','My sign-ups']]:[])].map(([v,l])=>'<button type="button" data-act="mode" data-value="'+v+'" class="'+(mode===v?'active':'')+'" aria-pressed="'+(mode===v)+'">'+l+'</button>').join('');
  const option=(value,label,current)=>'<option value="'+e(value)+'" '+(value===current?'selected':'')+'>'+e(label)+'</option>';
  const dayCards=days.map(([day,slots])=>{
   const morning=slots.filter(r=>mins(r.planned_start)<720),afternoon=slots.filter(r=>mins(r.planned_start)>=720);
   const block=(list,title)=>{if(!list.length)return '';const ids=list.filter(selectable).map(r=>r.id);return '<div class="mrp-block"><div class="mrp-block-head"><span>'+title+'</span><span>'+list.length+' slots · '+(list.length*30)+' min observing</span>'+(ids.length?button('Select block','block','data-ids="'+e(ids.join(','))+'"',true):'')+'</div><div class="mrp-slot-grid">'+list.map(renderSlot).join('')+'</div></div>';};
   return '<section class="mrp-day"><div class="mrp-day-head"><div class="mrp-day-number"><small>'+e(shortDay(day))+'</small><b>'+Number(day.slice(-2))+'</b></div><div><h3>'+e(shortDate(day))+'</h3><p>'+slots.length+' visible · '+slots.filter(r=>r.ioa_target).length+' priority IOA</p></div></div>'+block(morning,'Morning route')+block(afternoon,'Afternoon route')+'</section>';
  }).join('');
  const cov=admin?'<details class="mrp-details" open><summary>IOA reservation coverage · by tier and phase</summary><p class="mrp-small">Planning only. Requested and approved reservations do not count as completed formal IOA.</p><div class="mrp-cover-grid">'+coverage(rows).map(t=>'<article><h4>Tier '+t.tier+(t.tier===5?' · conditional':'')+'</h4>'+t.phases.map(p=>'<div class="mrp-cover-row"><div><span>'+fmtPhase(p.phase)+'</span><strong>'+p.approved+'/'+p.target+'</strong></div><div class="mrp-meter"><i style="width:'+Math.min(100,p.target?p.approved/p.target*100:0)+'%"></i></div><small>'+p.requested+' requested · '+p.missing+' more needed · '+p.planned+' priority / '+p.count+' planned</small></div>').join('')+'</article>').join('')+'</div></details>':'';
  const team=admin?'<details class="mrp-details"><summary>Authorize observer planning access</summary><p>Enable only research-team members authorized to see provisional scheduling information. This does not change training clearance or access to live observation forms.</p><div class="mrp-team">'+(roster.length?roster.map(o=>'<label><input type="checkbox" data-member="'+e(o.id)+'" '+(members.some(m=>m.observer_id===o.id&&m.enabled)?'checked':'')+'> '+e(o.display_name)+'</label>').join(''):'No linked active observer accounts found.')+'</div></details>':'';
  const warns=admin?travelWarnings(allWeek):[];
  const warning=warns.length?'<div class="mrp-warning"><strong>Check travel / ordering</strong><ul>'+warns.map(w=>'<li>'+e(w.message)+'</li>').join('')+'</ul></div>':'';
  const adminTools=admin?'<div class="mrp-admin-actions">'+button('Open all draft slots','open-all','',true)+button('Open selected','open','',true)+button('Hold selected','hold','',true)+button('Approve selected requests','approve')+button('Confirm selected times','confirm_time','',true)+button('Cancel selected','cancel','',true)+'</div><p class="mrp-small">Held slots are not visible to observers. Opening a held tier means you have reviewed enrollment and authorization. Dates and time confirmation are separate from actual study phase changes.</p>':'';
  root.innerHTML='<section class="mrp-shell"><div class="mrp-hero"><div><p class="mrp-kicker">MISSION: REINFORCEABLE · FIELDWORK</p><h2>'+ (admin?'Spring 2027 semester planner':'Find your observation slots')+'</h2><p>'+ (admin?'Organize provisional reservations, travel windows and IOA without changing live study records.':'Choose one 30-minute observation or a short block that works for you. The research coordinator confirms reservations.')+'</p></div><div class="mrp-hero-mark" aria-hidden="true">↗</div></div>'+
   '<div class="mrp-kpis">'+kpi(rows.length,admin?'Planned sessions':'Visible sessions','Provisional calendar')+kpi(open,'Open priority IOA','Ready for sign-up')+kpi(pending,admin?'Pending requests':'Your requests','Awaiting approval')+kpi(approved,admin?'Approved reservations':'Your reservations','Not completed IOA')+'</div>'+
   (admin?'<div class="mrp-note">January 5–May 25 · no Fridays · school closures and shortened days excluded. The fifth tier and pending enrollment remain on hold. All initial three sessions require researcher attendance.</div>':'<div class="mrp-note">Times are provisional until confirmed. You do not need to commit to a whole day. A reservation does not grant access to live student information.</div>')+
   team+cov+
   '<div class="mrp-toolbar"><div class="mrp-tabs" role="group" aria-label="Calendar view">'+tabs+'</div>'+button('Refresh','refresh','',true)+'</div>'+
   (mode==='week'?'<div class="mrp-weeknav">'+button('‹','prev','aria-label="Previous week"',true)+'<div><small>'+e(monthName(week))+'</small><strong>'+e(shortDate(week))+' – '+e(shortDate(dateAdd(week,3)))+'</strong></div>'+button('›','next','aria-label="Next week"',true)+'<label class="mrp-week-select">Jump to week<select data-filter="week">'+weeks.map(w=>option(w,shortDate(w),week)).join('')+'</select></label></div>':'')+
   '<div class="mrp-filters"><label>School<select data-filter="school">'+option('','All schools',school)+schools.map(s=>option(s,s,school)).join('')+'</select></label><label>Time of day<select data-filter="period">'+option('','Any time',period)+option('morning','Morning',period)+option('afternoon','Afternoon',period)+'</select></label><label>Status<select data-filter="status">'+option('','All statuses',status)+(admin?['draft','hold','available','requested','approved','cancelled']:['available','requested','approved','filled']).map(s=>option(s,humanState[s],status)).join('')+'</select></label><label class="mrp-check mrp-prio-check"><input type="checkbox" data-filter="priority" '+(priority?'checked':'')+'> Priority IOA only</label></div>'+
   warning+
   '<div class="mrp-selection"><div><strong>'+selected.size+' selected</strong><small>'+selected.size*30+' minutes of observation, plus transitions</small></div>'+button('Clear selection','reset','',true)+(admin?'':button('Request selected slots','request'))+'</div>'+adminTools+
   '<div class="mrp-message" aria-live="polite">'+e(message)+'</div>'+
   '<div class="mrp-days">'+(dayCards||'<div class="mrp-empty"><h3>No matching slots</h3><p>Try a different week or clear your filters.</p>'+button('Clear filters','clear-filters','',true)+'</div>')+'</div>'+
   '<dialog class="mrp-dialog"><form data-edit-form><h3>Edit provisional slot</h3><p>Changing a slot puts it back into draft (or preserves a hold). Review baseline and travel rules before reopening.</p><input type="hidden" name="id"><label>Date<input type="date" name="date" min="2027-01-05" max="2027-05-25" required></label><label>Start time<input type="time" name="start" required></label><label>School<input name="school" maxlength="100" required></label><div class="mrp-slot-actions"><button type="button" data-act="close-edit" class="mrp-button mrp-outline">Cancel</button><button type="submit" class="mrp-button">Save draft</button></div></form></dialog></section>';
 }
 async function change(ids,action,extra={}){
  if(busy||!ids.length)return notify('Select at least one session first.');
  if(!admin&&ids.length>20)return notify('Choose up to 20 sessions per request.');
  if(admin&&['open','open-all','hold','cancel','clear','approve','confirm_time'].includes(action)){
   const prompt={open:'Open selected slots for authorized observers? Review enrollment and times first.', 'open-all':'Open every draft slot? Held enrollments remain hidden.',hold:'Place these slots on hold?',cancel:'Cancel these planning slots? Review probe requirements before cancelling.',clear:'Clear the reservation? Contact the observer first.',approve:'Approve these provisional reservations? This does not grant live data collection access.',confirm_time:'Confirm the classroom times for these sessions?'}[action];
   if(!window.confirm(prompt))return;
  }
  busy=true;message='Saving…';render();
  try{
   const res=await client.rpc(admin?'research_spring_planner_manage':'research_spring_signup_change',{target_ids:ids,action:action==='open-all'?'open':action,...extra});
   if(res.error)throw res.error;
   selected.clear();message=admin?'Planning update saved.':'Your sign-up has been updated. Requests are subject to researcher approval.';
  }catch(err){message=err.message||'Could not save. Please refresh and try again.';}
  finally{busy=false;await reload();}
 }
 root.addEventListener('click',event=>{
  if(!active())return;const b=event.target.closest('[data-act]');if(!b||busy)return;
  const a=b.dataset.act,id=b.dataset.id,ids=id?[id]:[...selected];
  if(a==='mode'){mode=b.dataset.value;if(mode==='mine'){priority=false;school='';period='';status='';}render();return;}
  if(a==='prev'||a==='next'){week=dateAdd(week,a==='prev'?-7:7);render();return;}
  if(a==='refresh'){reload();return;}
  if(a==='clear-filters'){school='';period='';status='';priority=false;render();return;}
  if(a==='reset'){selected.clear();render();return;}
  if(a==='select'){selected.has(id)?selected.delete(id):selected.add(id);render();return;}
  if(a==='block'){for(const x of b.dataset.ids.split(','))selected.add(x);render();return;}
  if(a==='calendar'){const r=rows.find(r=>r.id===id);if(r&&deriveState(r)==='approved'&&r.time_confirmed)downloadICS(r);return;}
  if(a==='close-edit'){root.querySelector('dialog')?.close();return;}
  if(a==='edit'&&admin){const r=rows.find(r=>r.id===id);if(!r)return;const d=root.querySelector('dialog'),f=d.querySelector('form');f.elements.id.value=r.id;f.elements.date.value=r.observation_date;f.elements.start.value=r.planned_start.slice(0,5);f.elements.school.value=r.school;d.showModal();return;}
  if(a==='open-all'&&admin){change(rows.filter(r=>r.status==='draft').map(r=>r.id),a);return;}
  if(['request','release','open','hold','cancel','clear','approve','confirm_time'].includes(a))change(ids,a);
 });
 root.addEventListener('change',async event=>{
  if(!active()||busy)return;const t=event.target;
  if(t.dataset.select){t.checked?selected.add(t.dataset.select):selected.delete(t.dataset.select);render();return;}
  if(t.dataset.filter){
   if(t.dataset.filter==='school')school=t.value;
   if(t.dataset.filter==='period')period=t.value;
   if(t.dataset.filter==='status')status=t.value;
   if(t.dataset.filter==='priority')priority=t.checked;
   if(t.dataset.filter==='week')week=t.value;
   render();return;
  }
  if(admin&&t.dataset.member){
   const enabled=t.checked;if(!window.confirm(enabled?'Enable this observer’s provisional planning access? Verify they are an authorized research team member.':'Disable this observer’s planning access? Existing reservations must be reviewed separately.')){t.checked=!enabled;return;}
   const res=await client.from('research_spring_planner_members').upsert({observer_id:t.dataset.member,enabled,updated_at:new Date().toISOString()},{onConflict:'observer_id'});
   message=res.error?res.error.message:'Planning access updated.';await reload();
  }
 });
 root.addEventListener('submit',event=>{
  if(!active()||!admin||!event.target.matches('[data-edit-form]'))return;event.preventDefault();const f=new FormData(event.target);
  change([f.get('id')],'edit',{new_date:f.get('date'),new_start:f.get('start'),new_school:f.get('school')});
 });
 root.innerHTML='<section class="mrp-shell"><h2>Loading semester planner…</h2></section>';await reload();
}
