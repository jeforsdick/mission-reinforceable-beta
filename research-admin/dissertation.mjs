// Authenticated planning view. Only manual state and notes use the checklist write RPC.
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nav=(key,text)=>'<a class="rw-link" href="#'+key+'" data-rw-nav="'+key+'">'+esc(text)+'</a>';
const phases=['baseline','intervention','maintenance'],states=['Open','Doing','Waiting','Done','N/A'];
const opt=(arr,v)=>arr.map(k=>'<option '+(v===k?'selected':'')+'>'+esc(k)+'</option>').join('');
const pack=(ok,text,link='rw-preparation-section')=>({ok,text,link});
export function model(b,day){
 const byName=new Map(b.cases.map(c=>[c.initials,c]));
 const result={},summary=[],progress=[];
 for(const c of b.cases){
  const ops=c.ops, key=(k,m=false)=>(ops[m?'measures':'checklist']||[]).find(x=>x[m?'measure_key':'item_key']===k);
  const met=(k,m=false)=>{const x=key(k,m),d=m?x?.completed_on:x?.status_date;return !!(d&&d<=b.today&&(x.status==='complete'||(k==='student_assent'&&x.status==='not_applicable')))};
  const six=['teacher_consent','parent_permission','student_assent','bsp_technical_review','safety_screen','baseline_orientation'].filter(k=>met(k)).length;
  const info={0:pack(six===6,six+' of 6 recorded')};
  for(const [i,k] of Object.entries({1:'tses_pre',3:'target_routine_finalized',4:'target_behavior_definition',5:'fidelity_checklist_finalized',6:'fidelity_checklist_second_review',18:'tses_post',19:'urp_ir',20:'teacher_interview'})){
   const m=+i===1||+i>=18,row=key(k,m);
   info[i]=pack(met(k,m),met(k,m)?(m?row.completed_on:row.status_date):'Awaiting study record');
  }
  const visits=b.visits.filter(v=>v.tier===c.tier);
  const baseline=(ops.history||[]).some(x=>x.phase==='baseline'&&x.effective_date<=b.today)||ops.phase==='baseline';
  const linked=visits.some(v=>v.live&&v.prim&&v.phase==='baseline'&&['scheduled','confirmed','completed','needs_assignment'].includes(v.status));
  info[8]=pack(baseline&&linked,baseline?(linked?'Baseline linked':'No live baseline assignment'):'No recorded baseline start','calendar');
  for(const phase of phases){
   const z=b.coverage.find(x=>x.tier===c.tier&&x.phase===phase);
   const rows=visits.filter(v=>v.phase===phase&&!['hold','needs_reschedule'].includes(v.status));
   const n=z?.finalized??0,p=z?.formal_ioa??0;
   const scheduled=rows.filter(v=>v.paired&&v.status!=='completed').length;
   const total=n+rows.filter(v=>v.status!=='completed').length;
   summary.push({name:c.initials,phase,total,n,scoreable:z?.scoreable??n,p,scheduled,need:Math.ceil(total/5),short:Math.max(0,Math.ceil(total/5)-p-scheduled),valid:!!z});
  }
  const counts=summary.filter(x=>x.name===c.initials);
  progress.push({name:c.initials,phase:ops.phase,counts,minimum:c.minimum,orientation:met('intervention_orientation'),map:ops.prepared?.resource_map_ready===true});
  result[c.initials]=info;
 }
 const records=(nums,indices)=>{const ar=nums.flatMap(i=>indices.map(k=>result[i]?.[k]?.ok===true));return pack(ar.every(Boolean),ar.filter(Boolean).length+' of '+ar.length+' recorded')};
 const names=[...new Set(b.plan.Cases.map(x=>x[0]))];
 const first=b.visits.filter(v=>v.d==='2027-01-05'&&v.confirmed&&v.prim&&v.status!=='needs_reschedule');
 const auto={0:pack(new Set(first.map(v=>v.tier)).size===4,'January 5 · '+first.length+' times set','calendar'),1:records(names,[0]),28:records(names.slice(0,2),[1]),29:records(names.slice(2),[1]),31:records(names,[8])};
 const make=(id,group,sub,title,detail,state,proof,owner='')=>{
  const saved=b.updates[id];return {id,group,sub,title,detail,owner,proof,note:saved?.note||'',rev:saved?.revision||0,state:proof?(proof.ok?'Done':state==='Waiting'?'Waiting':'Open'):saved?.state||state};
 };
 const tasks=b.plan.Master.map(([when,area,status,title,detail,owner],i)=>make('m'+i,when,area,title,detail,status,auto[i],owner));
 const cases=b.plan.Cases.map(([name,stage,status,title,detail],i)=>{
  const j=i%23,c=byName.get(name),info=result[name],p=progress.find(x=>x.name===name);
  if(j===9&&p)detail=p.counts[0].scoreable+' scored of '+p.minimum+' planned minimum. '+detail;
  if(j===21&&p)detail=p.counts[2].scoreable+' maintenance probes scored. '+detail;
  if(j===14&&p)detail='Orientation '+(p.orientation?'recorded':'pending')+' · Resource map '+(p.map?'ready':'unverified')+'. '+detail;
  if(j===8)detail='Phase and primary assignment only. Verify attendance and live eligibility on the day.';
  return make('c'+i,name,stage,title,detail,status,!c?pack(false,'Case link unavailable'):info[j]);
 });
 const routine=b.plan.Routine.map(([stage,title],i)=>make('r'+i+'_'+day,stage,'Daily log',title,'Use official forms for research data.','Open'));

 const reviews=cases.filter((x,i)=>[2,3,4,5,6].includes(i%23));
 tasks[11].proof=pack(reviews.every(t=>t.state==='Done'),reviews.filter(t=>t.state==='Done').length+' of 20 checks','rw-preparation-section');
 tasks[11].state=tasks[11].proof.ok?'Done':'Open';
 return {tasks,cases,routine,summary,progress};
}
const sum=(a)=>a.filter(t=>t.state==='Done').length+' / '+a.filter(t=>t.state!=='N/A').length;
function table(h,rows){return '<div class="dm-scroll"><table><thead><tr>'+h.map(t=>'<th>'+esc(t)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(t=>'<td>'+esc(t)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'}
function item(t){
 const proof=t.proof;
 return '<article class="dm-task '+(t.state==='Done'?'isdone':'')+'" data-key="'+t.id+'"><div>'+
 '<small>'+esc([t.group,t.sub,t.owner].filter(Boolean).join(' · '))+'</small><strong>'+esc(t.title)+'</strong>'+
 '<details><summary>Details'+(t.note?' & note':'')+'</summary><p>'+esc(t.detail)+'</p>'+(t.note?'<p class="dm-note">'+esc(t.note)+'</p>':'')+'</details></div><div class="dm-actions">'+
 (proof?'<b>'+(proof.ok?'✓ Done':'Pending')+' · Auto</b>'+nav(proof.link,proof.text):'<select aria-label="Status for '+esc(t.title)+'" data-save>'+opt(states,t.state)+'</select>')+
 '<button type="button" data-note>'+(t.note?'Edit note':'Add note')+'</button></div></article>';
}
export function mountDissertation(root,state){
 const token=root._dmToken=Symbol(),alive=()=>root._dmToken===token&&window.__mrResearchAdminState===state;
 let b,m,busy=false,tab=root._dmView?.tab||'Master',filter=root._dmView?.filter||'All',status=root._dmView?.status||'All',search='',day='';
 const tabs=['Master','Cases','Visits','Coverage','Routine','Timeline','Sources'];
 function body(){
  const out=root.querySelector('[data-body]');
  const arr=({Master:m.tasks,Cases:m.cases,Routine:m.routine})[tab];
  if(arr){
   const shown=arr.filter(t=>(filter==='All'||t.group===filter)&&(status==='All'||(status==='Remaining'?!['Done','N/A'].includes(t.state):t.state===status))&&[t.group,t.sub,t.title,t.detail,t.note].join(' ').toLowerCase().includes(search.toLowerCase()));
   out.innerHTML='<p>'+shown.length+' shown · '+sum(arr)+' complete</p>'+shown.map(item).join('')+(shown.length?'':'<p>No matching tasks. Try another filter.</p>');
  }else if(tab==='Visits'){
   const rows=b.visits.filter(v=>filter==='All'||b.cases.some(c=>c.tier===v.tier&&c.initials===filter));
   out.innerHTML=nav('calendar','Manage assignments')+'<p>Time set does not authorize collection. Check the live briefing before starting.</p>'+table(['Date','Time','Dyad','Site','Phase','Visit','Primary','Second'],rows.map(v=>[v.d,v.st?.slice(0,5),b.cases.find(c=>c.tier===v.tier)?.initials,v.school,v.phase,v.live?'Live record · '+v.status:v.confirmed?'Time set':v.status==='hold'?'Hold':'Planned',v.prim?'Assigned':'Open',v.paired?'Assigned':'Open']));
  }else if(tab==='Coverage'){
   out.innerHTML=nav('study-integrity','Review study integrity')+'<p>20% per dyad and phase, rounded up. Plan includes finalized and outstanding visits. Assigned second observers are provisional until formal agreement is verified.</p>'+
   table(['Dyad','Phase','Plan','Target pairs','Assigned ahead','Finalized','Formal pairs','Actual','Still to book'],m.summary.map(z=>[z.name,z.phase,z.total,z.need,z.scheduled,z.n,z.p,z.n?Math.round(100*z.p/z.n)+'%':'—',z.valid?z.short:'Verify']))+
   '<h3>Independent delivery checks</h3>'+table(['Dyad','Eligible records','Double scored','More for 20%'],b.cases.map(c=>{const a=b.delivery.find(x=>x.tier===c.tier)||{total:0,paired:0};return [c.initials,a.total,a.paired,Math.max(0,Math.ceil(a.total/5)-a.paired)]}));
  }else if(tab==='Timeline')out.innerHTML='<p>Original planning targets from December 30. Use Visits for current dates. Confirm university deadlines before booking.</p>'+table(['Window','Focus','Type','Next step'],b.plan.Start.slice(4).map((a,i)=>i===1?[a[0],a[1],'See Visits','Use the current schedule and check live status for each dyad.']:a));
  else out.innerHTML=b.plan.Sources.map(([title,detail,url])=>'<article class="dm-source"><strong>'+esc(title)+'</strong><p>'+esc(detail)+'</p>'+(/^https:\/\//.test(url)?'<a class="rw-link" target="_blank" rel="noopener" href="'+esc(url)+'">Open source ↗</a>':esc(url))+'</article>').join('');
 }
 function draw(msg=''){
  root._dmView={tab,filter,status};m=model(b,day);
  const arr=({Master:m.tasks,Cases:m.cases,Routine:m.routine})[tab];
  const groups=arr?[...new Set(arr.map(t=>t.group))]:tab==='Visits'?m.progress.map(p=>p.name):[];
  root.innerHTML='<div class="dm-top"><div><small>Master tasks</small><strong>'+sum(m.tasks)+'</strong></div><div><small>Case milestones</small><strong>'+sum(m.cases)+'</strong></div><div><small>Finalized visits</small><strong>'+m.summary.reduce((a,z)=>a+z.n,0)+'</strong></div><div><small>IOA pairs to book</small><strong>'+m.summary.reduce((a,z)=>a+z.short,0)+'</strong></div></div>'+
  '<div class="dm-bars">'+tabs.map(t=>'<button type="button" data-tab="'+t+'" aria-pressed="'+(t===tab)+'">'+t+'</button>').join('')+'<button type="button" data-reload>Refresh</button></div>'+
  '<p role="status">'+esc(msg)+'</p>'+
  (tab==='Cases'?'<p>'+nav('rw-preparation-section','Update official dyad checklists')+' · '+nav('teacher-measures','Teacher measures')+'</p>'+table(['Case','Current phase','Baseline / minimum','Intervention','Maintenance'],m.progress.map(p=>[p.name,p.phase,p.counts[0].scoreable+' / '+p.minimum,p.counts[1].scoreable,p.counts[2].scoreable])):'')+
  (tab==='Master'||tab==='Cases'?'<p>Auto items follow study records. Use the linked page to update them. Other statuses and notes save here only.</p>':'')+
  (tab==='Routine'?'<p>Reusable daily checklist. Change the date to see earlier checks. Keep session scores in the observer portal.</p>':'')+
  '<div class="dm-bars">'+(tab==='Routine'?'<input type="date" aria-label="Routine date" data-day max="'+b.today+'" value="'+day+'">':'')+
  (groups.length?'<select data-filter aria-label="Group">'+opt(['All',...groups],filter)+'</select>':'')+
  (arr?'<select aria-label="Task status" data-status>'+opt(['All','Remaining',...states],status)+'</select><input aria-label="Search tasks" data-find placeholder="Search tasks or notes" value="'+esc(search)+'">':'')+'</div><div data-body></div>';
  body();
 }
 async function load(){
  if(busy||!alive())return;
  busy=true;root.innerHTML='<p role="status">Checking current records…</p>';
  try{
   const res=await state.client.rpc('research_admin_dissertation_board');if(!alive())return;
   if(res.error||res.data?.cases?.length!==4)throw Error();
   b=res.data;day=day||b.today;draw('Updated '+new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}));
  }catch{if(alive())root.innerHTML='<p role="alert">Could not verify all four case links. No changes saved.</p><button type="button" data-reload>Retry</button>'}
  finally{busy=false}
 }
 async function save(el,edit){
  const key=el.closest('[data-key]').dataset.key,t=[...m.tasks,...m.cases,...m.routine].find(t=>t.id===key);
  if(!t||busy||!alive())return;
  const note=edit?window.prompt('Planning note only. Do not include identifying or sensitive information.',t.note):t.note;
  if(note===null)return;
  if(note.length>1000){window.alert('Keep the note under 1,001 characters.');return}
  busy=true;root.setAttribute('inert','');root.querySelector('[role=status]').textContent='Saving…';
  try{
   const res=await state.client.rpc('research_admin_dissertation_save',{task_key:key,new_state:t.proof?'Open':edit?t.state:el.value,new_note:note,expected_revision:t.rev});
   if(!alive())return;
   if(res.error||res.data?.item!==key)throw Error();
   b.updates[key]=res.data;draw('Saved');
  }catch{if(alive()){draw('Save not confirmed. Refresh before retrying.');window.alert('Could not confirm this save. Refresh to check for another edit.')}}finally{busy=false;if(alive())root.removeAttribute('inert')}
 }
 root.removeAttribute('inert');
 root.onclick=e=>{
  if(!alive()||busy)return;
  const el=e.target.closest('button');if(!el)return;
  if(el.dataset.tab){tab=el.dataset.tab;filter=status='All';search='';draw()}
  else if(el.hasAttribute('data-reload'))void load();
  else if(el.hasAttribute('data-note'))void save(el,true);
 };
 root.oninput=e=>{if(alive()&&e.target.hasAttribute('data-find')){search=e.target.value;body()}};
 root.onchange=e=>{
  if(!alive()||busy)return;const el=e.target;
  if(el.hasAttribute('data-save'))return void save(el,false);
  if(el.hasAttribute('data-day')){if(el.value&&el.value<=b.today)day=el.value;draw();return}
  if(el.hasAttribute('data-filter'))filter=el.value;
  if(el.hasAttribute('data-status'))status=el.value;
  root._dmView={tab,filter,status};body();
 };
 void load();
}

