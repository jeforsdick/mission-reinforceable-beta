// Real headless Chromium, actual checked-out application pages, fictional transport.
// No remote app, no production account, no database or email credentials.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {TABLES} from '../research-admin/analysis-export-sources.mjs';
const {chromium}=await import(pathToFileURL(process.env.MR_PLAYWRIGHT_MODULE).href);
const root=process.cwd(),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2','.mp3':'audio/mpeg'};
const server=http.createServer(async(req,res)=>{
 try{
  let p=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
  if(!p.startsWith(root+sep)&&p!==root)throw Error('path');
  if((await stat(p)).isDirectory())p=resolve(p,'index.html');
  res.writeHead(200,{'Content-Type':types[extname(p)]||'application/octet-stream','Cache-Control':'no-store'});res.end(await readFile(p));
 }catch{res.writeHead(404);res.end('Not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.MR_CHROME_PATH,args:['--no-sandbox']});
const u=n=>'5f1c8000-0000-4000-8000-'+String(n).padStart(12,'0');
const caseId=u(1),participantId=u(2),observerId=u(3),userId=u(4);
const marker='FICTIONAL-PRIVATE-BROWSER-MARKER-NOT-FOR-EXPORT';
const caseRow={id:caseId,study_id:'MR-FICTIONAL-BROWSER',case_code:'CASE-FICTIONAL-BROWSER',student_alias:marker,is_test:false,archived_at:null,current_phase:'baseline',protocol:{stagger_position:1,planned_baseline_observations:6},phase_history:[{id:u(5),phase:'baseline',effective_date:'2026-11-16',recorded_at:'2026-11-16T15:00:00Z'}],checklist:[{item_key:'teacher_consent',status:'complete',status_date:'2026-11-10'}],measures:[],tasks:[],study_events:[],prepared_content:{},active_fidelity_target_count:1};
const observations=[
 {id:u(6),case_id:caseId,phase:'baseline',observation_date:'2026-11-17',session_number:1,summary_revision_id:u(7),summary_revision_number:1,teacher_fidelity_percent:60,student_target_behavior_percent:0},
 {id:u(8),case_id:caseId,phase:'intervention',observation_date:'2026-11-18',session_number:1,summary_revision_id:u(9),summary_revision_number:1,teacher_fidelity_percent:90,student_target_behavior_percent:10}
];
const slots=[
 {id:u(10),tier:1,teacher_initials:'AA',observation_date:'2027-01-05',planned_start:'13:15',planned_end:'13:45',school:'Fictional Academy',phase:'baseline',purpose:'initial probe',ioa_target:true,status:'open',state:'available',claimed_by:null,time_confirmed:true,superseded_at:null,live_slot_id:null},
 {id:u(11),tier:2,teacher_initials:'BB',observation_date:'2027-01-05',planned_start:'14:00',planned_end:'14:30',school:'Fictional Academy',phase:'intervention',purpose:'intervention observation',ioa_target:false,status:'open',state:'available',claimed_by:null,time_confirmed:true,superseded_at:null,live_slot_id:null},
 {id:u(12),tier:3,teacher_initials:'CC',observation_date:'2027-01-06',planned_start:'09:30',planned_end:'10:00',school:'Fictional Academy',phase:'baseline',purpose:'held',ioa_target:true,status:'hold',state:'held',claimed_by:null,time_confirmed:false,superseded_at:null,live_slot_id:null},
 {id:u(90),tier:4,teacher_initials:'DD',observation_date:'2027-01-07',planned_start:'09:30',planned_end:'10:00',school:'Fictional Academy',phase:'maintenance',purpose:'maintenance probe',ioa_target:false,status:'open',state:'available',claimed_by:null,time_confirmed:true,superseded_at:null,live_slot_id:null}
];
const data={
 tables:{...Object.fromEntries(TABLES.map(t=>[t.table,[]])),
  profiles:[{id:userId,role:'research_admin',active:true}],
  research_observers:[{id:observerId,display_name:'Fictional Observer',observer_code:'OBS-FICTIONAL',observer_type:'primary_researcher',active:true,status:'qualified'}],
  research_observer_accounts:[{observer_id:observerId,auth_user_id:userId,active:true}],
  research_observer_clearance:[{observer_id:observerId,clearance_status:'cleared'}],
  research_classroom_observations:observations.map(o=>({...o,target_routine_snapshot:marker})),
  research_classroom_observation_summary_revisions:observations.map(o=>({id:o.summary_revision_id,observation_id:o.id,revision_number:1,teacher_fidelity_percent:o.teacher_fidelity_percent,student_target_behavior_percent:o.student_target_behavior_percent,recorded_at:o.observation_date+'T19:00:00Z'})),
  research_spring_planner_slots:slots,
  research_spring_planner_members:[],research_spring_disruptions:[],research_spring_observer_notices:[],
  research_case_observation_schedule:[],observer_training_attempts:[],observer_training_feedback:[],observer_training_questions:[]
 },
 cases:[caseRow],observations,slots,caseId,participantId,observerId,userId
};
function installFixture({mode,data}){
 const fixture=structuredClone(data);window.__mrFixtureCalls=[];
 let signedIn=mode!=='signedout',callbacks=[],prepEvents=[],studyTasks=[],nextTask=1;
 if(mode==='volunteer'||mode==='collector'||mode==='denied'){
  fixture.tables.profiles[0].role='observer';
  fixture.tables.research_observers[0].observer_type='trained_observer';
 }
 const liveId='5f1c8000-0000-4000-8000-000000000020',otherObserver='5f1c8000-0000-4000-8000-000000000021';
 let participantReady=false,availability=[],rolePlans=[];
 const liveSlots=fixture.tables.research_observation_schedule_slots;
 if(mode==='scheduler'){
  for(const row of fixture.tables.research_spring_planner_slots.slice(0,2))availability.push({slot_id:row.id,observer_id:otherObserver,eligible:true});
  const secondCollector='5f1c8000-0000-4000-8000-000000000022';
  fixture.tables.research_observers.push({id:secondCollector,display_name:'Second independent collector',observer_code:'SECOND-FIXTURE',observer_type:'trained_observer',active:true});
  fixture.tables.research_observer_accounts.push({observer_id:secondCollector,auth_user_id:'fixture-second-user',active:true});
  fixture.tables.research_spring_planner_members.push({observer_id:secondCollector,enabled:true});
  availability.push({slot_id:fixture.tables.research_spring_planner_slots[0].id,observer_id:secondCollector,eligible:true});
  fixture.tables.research_observers.push({id:otherObserver,display_name:'Fictional IOA observer',observer_code:'IOA-FIXTURE',observer_type:'trained_observer',active:true});
  fixture.tables.research_observer_accounts.push({observer_id:otherObserver,auth_user_id:'fixture-other-user',active:true});
  fixture.tables.research_spring_planner_members.push({observer_id:otherObserver,enabled:true});
  window.__mrFixtureReady=()=>{participantReady=true;};
 }
 if(mode==='collector'){
  const slot=fixture.tables.research_spring_planner_slots[0];
  slot.live_slot_id=liveId;
  slot.claim_status='approved';
  liveSlots.push({id:liveId,case_id:fixture.caseId,observation_date:'2027-01-05',planned_start_time:'13:15',planned_end_time:'13:45',status:'needs_assignment',attendance_status:'unchecked',primary_observer_id:otherObserver,secondary_observer_id:fixture.observerId,secondary_role:'formal_ioa',case_code_snapshot:'CASE-FICTIONAL-BROWSER',routine_label_snapshot:'Fictional work routine'});
  liveSlots.push({...liveSlots[0],id:'fixture-future',observation_date:'2027-01-07',case_code_snapshot:'CASE-FUTURE-FIXTURE',status:'confirmed',attendance_status:'student_present'});
  liveSlots.push({...liveSlots[0],id:'fixture-other',primary_observer_id:otherObserver,secondary_observer_id:null,case_code_snapshot:'CASE-NOT-MINE'});
  window.__mrFixtureAttendance=()=>{liveSlots[0].status='confirmed';liveSlots[0].attendance_status='student_present';};
 }
 const record=(name,args)=>window.__mrFixtureCalls.push({name,args:structuredClone(args||{})});
 const ok=data=>({data:structuredClone(data),error:null});
 const bad=message=>({data:null,error:{message}});
 const query=table=>{
  let filters=[],orders=[],limit=null,range=null,columns='*';
  const q={
   select(c){columns=c||'*';return q;},eq(k,v){filters.push(r=>r[k]===v);return q;},
   in(k,v){filters.push(r=>v.includes(r[k]));return q;},
   gte(k,v){filters.push(r=>r[k]>=v);return q;},lte(k,v){filters.push(r=>r[k]<=v);return q;},
   not(k,op,v){if(op!=='is')throw Error('Unexpected fixture filter '+op);filters.push(r=>r[k]!==v&&r[k]!==undefined);return q;},
   order(k,opts={}){orders.push([k,opts.ascending!==false]);return q;},limit(n){limit=n;return q;},
   range(a,b){range=[a,b];return q;},maybeSingle(){return run(true);},single(){return run(true);},
   then(a,b){return run(false).then(a,b);}
  };
  async function run(single){
   if(!signedIn)return bad('Signed out');
   if(!Object.hasOwn(fixture.tables,table)){record('UNEXPECTED TABLE '+table);return bad('Unknown fixture table');}
   let rows=fixture.tables[table].filter(r=>filters.every(f=>f(r)));
   rows.sort((a,b)=>{for(const [k,asc] of orders){const cmp=String(a[k]??'').localeCompare(String(b[k]??''));if(cmp)return asc?cmp:-cmp;}return 0;});
   const count=rows.length;if(range)rows=rows.slice(range[0],range[1]+1);if(limit!==null)rows=rows.slice(0,limit);
   // Preserve private fixture markers deliberately: the export code must still exclude them.
   if(columns!=='*')rows=rows.map(r=>Object.fromEntries(columns.split(',').map(k=>[k,r[k]])));
   return {...ok(single?rows[0]||null:rows),count};
  }
  return q;
 };
 const session=()=>signedIn?{user:{id:fixture.userId,email:'fixture@example.invalid'}}:null;
 const client={
  auth:{getSession:async()=>ok({session:session()}),onAuthStateChange(cb){callbacks.push(cb);return {data:{subscription:{unsubscribe(){}}}};},signOut:async()=>{signedIn=false;for(const cb of callbacks)cb('SIGNED_OUT',null);return {error:null};}},
  from:query,
  rpc:async(name,args={})=>{
   record(name,args);
   if(!signedIn)return bad('Signed out');
   switch(name){
    case 'is_research_admin':return ok(mode==='admin'||mode==='researcher'||mode==='scheduler');
    case 'research_admin_intakes':return ok([]);
    case 'research_admin_ensure_weekly_qualtrics_study_task':return ok(true);
    case 'research_admin_operations_dashboard':return ok({cases:fixture.cases,study_wide_tasks:studyTasks});
    case 'research_admin_observation_dashboard':return ok({observations:fixture.observations,setups:[],observers:fixture.tables.research_observers,by_dyad:[],coverage:[],training_events:[]});
    case 'research_admin_test_case_ids':return ok([]);
    case 'research_admin_preparation_dashboard':return ok({today:'2027-01-05',plan_targets:[1,2,3,4,5].map(tier=>({scope_key:'plan:'+tier+':fixture',tier,teacher_initials:['AA','BB','CC','DD','EE'][tier-1],school:'Fictional Academy',first_baseline:'2027-01-05',baseline_slots:4+2*tier,confirmed_baseline:0,held_slots:tier===5?20:0,total_slots:20})),real_cases:[{case_id:fixture.caseId,study_id:fixture.cases[0].study_id,tier:1,teacher_initials:'AA',current_phase:'baseline'}],events:prepEvents});
    case 'research_admin_create_task':{
     if(mode!=='admin'||args.target_case_id!==null||args.target_required!==false||args.target_due_date!==null||args.target_category!=='research_admin'||!/^MR_DYAD_CHECKLIST_V1\|plan:[1-5]:fixture\|[a-z_]+$/.test(args.target_note))return bad('Unexpected checklist creation');
     const row={id:'fixture-check-'+nextTask++,case_id:null,title:args.target_title,category:args.target_category,required:false,due_date:null,note:args.target_note,status:'pending',created_at:'2027-01-05T16:00:00Z'};
     studyTasks.push(row);return ok(row);
    }
    case 'research_admin_set_task_status':{
     const row=studyTasks.find(t=>t.id===args.target_task_id);
     if(mode!=='admin'||!row||!['complete','pending'].includes(args.target_status))return bad('Unexpected checklist update');
     row.status=args.target_status;return ok(row);
    }
    case 'research_admin_observer_training_dashboard':return ok([]);
    case 'research_admin_spring_ioa_progress':return ok([]);
    case 'research_admin_spring_availability_review':return ok({availability,plans:rolePlans,researcher_ids:[fixture.observerId]});
    case 'research_admin_volunteer_list':return ok({open:false,requests:[{id:'fictional-volunteer-request',name:'Fictional interested volunteer',email:'volunteer@example.invalid',program:'masters',status:'new',submitted_at:'2026-12-09T16:00:00Z',matches:[],selections:[{date:'2027-01-05',start:'09:30:00',end:'10:00:00',current:true}]}]});
    case 'research_admin_delivery_reliability_dashboard':return ok({reviewers:[],assignments:[],candidates:[]});
    case 'research_admin_teacher_measures_dashboard':return ok({cases:fixture.cases.map(c=>({case_id:c.id,study_id:c.study_id,archived:false,phase_history:c.phase_history,measures:[],weeks:[]})),responses:[]});
    case 'research_admin_procedural_fidelity_dashboard':return ok({participant_id:fixture.participantId,case_id:fixture.caseId,history:[],components:[]});
    case 'research_admin_weekly_checkins':return ok([]);
    case 'research_observer_spring_notices':return ok([]);
    case 'research_observer_delivery_tasks':return ok({authorized:false,tasks:[]});
    case 'research_admin_spring_plan_roles':{
     const row=fixture.tables.research_spring_planner_slots.find(r=>r.id===args.target_slot_id);
     if(mode!=='scheduler'||!row||args.target_primary_id!==otherObserver||args.target_primary_id===args.target_secondary_id)return bad('Unexpected planned role selection');
     rolePlans=rolePlans.filter(x=>x.slot_id!==row.id);
     rolePlans.push({slot_id:row.id,primary_id:args.target_primary_id,secondary_id:args.target_secondary_id,allow_priority_solo:args.target_allow_priority_solo,primary_eligible:true,secondary_eligible:true});return ok(true);
    }
    case 'research_admin_link_spring_slot':{
     const row=fixture.tables.research_spring_planner_slots.find(r=>r.id===args.target_slot_id);
     if(mode!=='scheduler'||!row||row.tier!==1||!rolePlans.some(x=>x.slot_id===row.id&&x.primary_id===otherObserver)||row.live_slot_id||args.target_case_id!==fixture.caseId||args.allow_priority_solo!==false)return bad('Unexpected assignment attempt');
     if(!participantReady)return bad('Required consent, eligibility, and measurement preparation must be documented before assignment');
     row.live_slot_id=liveId;
     liveSlots.push({id:liveId,case_id:fixture.caseId,observation_date:row.observation_date,planned_start_time:row.planned_start,planned_end_time:row.planned_end,status:'needs_assignment',attendance_status:'unchecked',primary_observer_id:otherObserver,secondary_observer_id:rolePlans.find(x=>x.slot_id===row.id).secondary_id,secondary_role:'formal_ioa',case_code_snapshot:'CASE-FICTIONAL-BROWSER',routine_label_snapshot:'Fictional work routine'});
     return ok(liveId);
    }
    case 'research_admin_spring_attendance':{
     const row=fixture.tables.research_spring_planner_slots.find(r=>r.id===args.target_plan_id);
     if(mode!=='scheduler'||!row?.live_slot_id||args.attendance!=='student_present'||liveSlots.length!==1)return bad('Unexpected attendance action');
     liveSlots[0].status='confirmed';liveSlots[0].attendance_status='student_present';return ok(true);
    }
    case 'research_observer_observation_packet':{
     const row=liveSlots.find(r=>r.id===args.target_slot_id);
     if(mode!=='collector'||!row||row.status!=='confirmed'||row.attendance_status!=='student_present')return bad('Attendance not confirmed');
     return ok({slot:{...row,case_code:row.case_code_snapshot,routine_label:row.routine_label_snapshot},observer:{id:fixture.observerId,role:'secondary'},phase:'baseline',setup:{target_routine:'Fictional work routine',target_behavior_definition:'Fictional target behavior definition'},fidelity_targets:[{id:'fixture-target',domain:'Prevent',description:'Fictional fidelity target'}],ready_to_start:true,record:null});
    }
    case 'research_observer_start_observation':{
     if(mode!=='collector'||args.target_slot_id!==liveId||liveSlots[0]?.status!=='confirmed')return bad('Collection is locked');
     return ok({id:'fixture-observation-draft',status:'draft',started_at:new Date().toISOString(),elapsed_seconds:0,fidelity_scores:{},interval_scores:[]});
    }
    case 'research_observer_get_fidelity_outcomes':return mode==='collector'?ok({}):bad('Unexpected collection request');
    case 'research_observer_get_fidelity_opportunities':return mode==='collector'?ok([]):bad('Unexpected collection request');
    case 'research_spring_signup_list':return ok({allowed:mode==='volunteer'||mode==='collector',slots:['volunteer','collector'].includes(mode)?fixture.tables.research_spring_planner_slots.filter(s=>s.status==='open'&&!s.live_slot_id):[]});
    case 'research_spring_signup_change':
     if(mode!=='volunteer'||args.action!=='request'||args.target_ids?.length!==2)return bad('Unexpected reservation request');
     for(const s of fixture.tables.research_spring_planner_slots)if(args.target_ids.includes(s.id)){s.state='requested';}
     return ok(true);
    default:record('UNEXPECTED RPC '+name);return bad('Unknown fixture RPC '+name);
   }
  }
 };
 window.supabase={createClient(){return client;}};
 window.__mrFixtureExpire=()=>{signedIn=false;for(const cb of callbacks)cb('SIGNED_OUT',null);};
}
const errors=[];
async function pageFor(mode,viewport={width:1440,height:1000}){
 const ctx=await browser.newContext({viewport,acceptDownloads:true,timezoneId:'America/Denver',serviceWorkers:'block'});
 await ctx.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin===origin)return route.continue();
  if(/(^|\.)jsdelivr\.net$|(^|\.)unpkg\.com$/.test(url.hostname)&&url.pathname.includes('supabase-js'))return route.fulfill({contentType:'text/javascript',body:'/* Supabase fixture injected before startup. */'});
  return route.abort();
 });
 await ctx.addInitScript(installFixture,{mode,data});
 const page=await ctx.newPage();await page.clock.setFixedTime(new Date('2027-01-05T16:00:00Z'));
 page.on('pageerror',err=>errors.push(mode+': '+err.message));
 page.on('dialog',dialog=>dialog.accept());
 return {ctx,page};
}
const visible=async(p,s)=>p.locator(s).waitFor({state:'visible',timeout:12000});
const textHas=async(p,s,value)=>p.waitForFunction(({s,value})=>document.querySelector(s)?.textContent.includes(value),{s,value},{timeout:12000});
const nav=async(p,id)=>{await p.locator('#rw-nav [data-rw-nav="'+id+'"]').click();await visible(p,'[data-rw-page="'+id+'"]');assert.equal(await p.locator('[data-rw-page]:visible').count(),1);};
const unknown=async p=>assert.deepEqual(await p.evaluate(()=>window.__mrFixtureCalls.filter(x=>x.name.startsWith('UNEXPECTED'))),[]);
try{
 const {ctx,page:p}=await pageFor('admin');
 await p.goto(origin+'/research-admin/');await visible(p,'#home-view');await visible(p,'#rw-sidebar');
 assert.equal(await p.locator('#rw-nav a[data-rw-nav]').count(),9);
 // Brand regression: exact website palette, no generic teal dashboard.
 assert.equal(await p.locator('#rw-sidebar').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(75, 47, 131)');
 assert.equal(await p.locator('.rw-shell').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(251, 247, 237)');
 assert.equal(await p.locator('#rw-nav a[aria-current=page] svg').evaluate(el=>getComputedStyle(el).color),'rgb(240, 201, 90)');
 assert.equal(await p.locator('.rw-kpi').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
 console.log('Mission: Reinforceable purple, cream and white dashboard branding verified.');

 await nav(p,'participants');await textHas(p,'#rw-participant-list','Dyad 1');await textHas(p,'#rw-participant-list','MR-FICTIONAL-BROWSER');
 await textHas(p,'#rw-preparation-board','Dyad 5');
 assert.equal(await p.locator('.dc-card').count(),5,'one checklist per dyad');
 assert.equal(await p.locator('.dc-card[open]').count(),1);
 const first=p.locator('.dc-card').first(),second=p.locator('.dc-card').nth(1);
 assert.equal(await first.locator('[data-dc-key="teacher_consent"]').isChecked(),true);
 assert.equal(await first.locator('[data-dc-key="teacher_interview"]').count(),1);
 await second.locator('summary').first().click();
 const box=second.locator('[data-dc-key="parent_permission"]');
 assert.equal(await box.isChecked(),false);
 await box.check();
 await p.waitForFunction(()=>document.querySelector('.pr-message')?.textContent==='Saved'&&document.querySelectorAll('.dc-card')[1]?.querySelector('[data-dc-key="parent_permission"]')?.checked===true);
 assert.equal(await box.isChecked(),true);
 assert.equal(await p.locator('[data-prep-dialog][open]').count(),0);
 assert.equal(await p.evaluate(()=>window.__mrFixtureCalls.filter(x=>x.name==='research_admin_create_task').length),1);
 await p.locator('#rw-preparation-board [data-prep-refresh]').click();
 await p.waitForFunction(()=>document.querySelectorAll('.dc-card')[1]?.querySelector('[data-dc-key="parent_permission"]')?.checked===true);
 assert.equal(await box.isChecked(),true);
 await box.uncheck();
 await p.waitForFunction(()=>document.querySelector('.pr-message')?.textContent==='Saved'&&document.querySelectorAll('.dc-card')[1]?.querySelector('[data-dc-key="parent_permission"]')?.checked===false);
 assert.equal(await box.isChecked(),false);
 assert.equal(await first.locator('[data-dc-key="teacher_consent"]').isChecked(),true);
 assert.equal(await p.evaluate(()=>window.__mrFixtureCalls.filter(x=>x.name==='research_admin_create_task').length),1);
 assert.equal(await p.evaluate(()=>window.__mrFixtureCalls.filter(x=>x.name==='research_admin_set_task_status').length),2);
 assert.equal(await p.evaluate(()=>window.__mrFixtureCalls.filter(x=>/record_preparation_event|record_checklist_status|record_measure|record_phase|start_intervention/.test(x.name)).length),0);
 console.log('Five dyad checklists: one-click check, uncheck, refresh persistence, and no official record mutations passed.');
 await nav(p,'calendar');await textHas(p,'#spring-planner-admin','Dyad 1');await textHas(p,'#spring-planner-admin','Fictional Academy');
 await textHas(p,'#signup-overview-admin','Sign-up overview');
 await textHas(p,'#signup-overview-admin','New volunteer requests');
 await textHas(p,'#signup-overview-admin','Observations needing coverage (3)');
 assert.equal(await p.locator('#signup-overview-admin .so-metric').filter({hasText:'Windows with availability'}).locator('.so-value').textContent(),'0 / 3');
 await p.locator('#signup-overview-admin .so-gaps>summary').click();
 await p.locator('#signup-overview-admin select').selectOption('ioa');
 assert.equal(await p.locator('#signup-overview-admin .so-gap-row').count(),1);
 await p.locator('#signup-overview-admin .so-gap-row').first().click();
 await visible(p,'#spring-planner-admin dialog[open]');
 await p.locator('#spring-planner-admin dialog [data-act="close"]').click();
 await p.getByRole('button',{name:'Refresh sign-ups',exact:true}).click();
 await textHas(p,'#signup-overview-admin','Availability by collector');
 await textHas(p,'#volunteer-recruitment-admin','Fictional interested volunteer');
 await p.locator('#volunteer-recruitment-admin details summary').click();
 await textHas(p,'#volunteer-recruitment-admin','volunteer@example.invalid');
 assert.equal(await p.locator('#volunteer-recruitment-admin').getByRole('button',{name:'Transfer availability'}).isDisabled(),true);
 assert.equal(await p.locator('#volunteer-recruitment-admin').getByRole('link',{name:'Open public volunteer page'}).getAttribute('href'),'/volunteer/');
 await p.locator('#volunteer-recruitment-admin details summary').click();
 for(const [phase,color] of [['baseline','rgb(238, 231, 246)'],['intervention','rgb(224, 242, 230)'],['maintenance','rgb(226, 237, 251)']]){
  assert.equal(await p.locator('#spring-planner-admin .mrp-day-events .mrp-phase-'+phase).first().evaluate(el=>getComputedStyle(el).backgroundColor),color);
 }
 await textHas(p,'#spring-planner-admin .mrp-legend','Maintenance');

 await p.locator('#spring-planner-admin .mrp-day-events [data-id="'+slots[0].id+'"]').click();
 await visible(p,'#spring-planner-admin dialog[open]');await p.locator('#spring-planner-admin dialog [data-act="close"]').click();
 await nav(p,'research-data');await textHas(p,'#rw-outcome-view','record needs review before plotting');
 assert.equal(await p.locator('#signup-overview-admin').textContent(),'');
 assert.equal(await p.locator('#rw-outcome-view svg circle').count(),1);
 await p.locator('[data-rw-outcome="student"]').click();await textHas(p,'#rw-outcome-view','Student target behavior');
 assert.equal(await p.locator('#rw-outcome-view svg circle').count(),1);
 await nav(p,'teacher-measures');await visible(p,'#rw-teacher-measures');
 await nav(p,'study-integrity');await textHas(p,'#rw-integrity','Formal classroom IOA');
 await nav(p,'observer-team');await nav(p,'game-studio');await nav(p,'data-exports');
 assert.equal(await p.locator('[data-ax-capture]').isDisabled(),true);
 await p.locator('[data-ax-storage]').check();await p.locator('[data-ax-capture]').click();await visible(p,'[data-ax-download]');
 const downloadP=p.waitForEvent('download');await p.locator('[data-ax-download]').click();const download=await downloadP;
 const bytes=await readFile(await download.path());
 assert.equal(bytes.subarray(0,2).toString(),'PK');assert.ok(bytes.includes(Buffer.from('observation_outcomes.csv')));assert.ok(bytes.includes(Buffer.from('MR-FICTIONAL-BROWSER')));assert.ok(!bytes.includes(Buffer.from(marker)));
 await unknown(p);
 await p.locator('#sign-out').click();await visible(p,'#login-view');assert.equal(await p.locator('#rw-analysis-package').textContent(),'');await ctx.close();
 console.log('Desktop admin: nine routes, phase-aware graphs, real ZIP download, sign-out cleanup passed.');

 const mobile=await pageFor('admin',{width:390,height:844});await mobile.page.goto(origin+'/research-admin/');await visible(mobile.page,'#rw-mobile-nav');await mobile.page.locator('#rw-mobile-nav').selectOption('participants');await textHas(mobile.page,'#rw-preparation-board','Dyad 5');await visible(mobile.page,'.dc-card[open] [data-dc-key="teacher_consent"]');await mobile.page.locator('#rw-mobile-nav').selectOption('calendar');await textHas(mobile.page,'#spring-planner-admin','Fictional Academy');await visible(mobile.page,'#spring-planner-admin .mrp-mobile-agenda');await textHas(mobile.page,'#signup-overview-admin','Sign-up overview');assert.equal(await mobile.page.locator('#signup-overview-admin').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);await unknown(mobile.page);await mobile.ctx.close();
 console.log('Mobile admin: page selector and calendar agenda passed.');

 const researcher=await pageFor('researcher');await researcher.page.goto(origin+'/observer/');await visible(researcher.page,'#portal-view');await textHas(researcher.page,'#spring-planner-observer','Reservations are disabled in preview.');
 await researcher.page.locator('#spring-planner-observer .mrp-day-events [data-id="'+slots[0].id+'"]').click();await visible(researcher.page,'#spring-planner-observer dialog[open]');
 assert.equal(await researcher.page.locator('#spring-planner-observer dialog [data-act^="request"]').count(),0);await researcher.page.locator('#spring-planner-observer dialog [data-act="close"]').click();
 await researcher.page.evaluate(()=>window.__mrFixtureExpire());await visible(researcher.page,'#login-view');assert.equal(await researcher.page.locator('#spring-planner-observer').textContent(),'');assert.equal(await researcher.page.locator('#observer-name').textContent(),'');await unknown(researcher.page);await researcher.ctx.close();
 console.log('Researcher observer portal: read-only calendar preview and expired-session cleanup passed.');

 const volunteer=await pageFor('volunteer',{width:390,height:844});await volunteer.page.goto(origin+'/observer/');await visible(volunteer.page,'#portal-view');await textHas(volunteer.page,'#spring-planner-observer','Fictional Academy');
 const mobileAssigned=await volunteer.page.locator('#my-schedule').boundingBox(),mobileCalendar=await volunteer.page.locator('#spring-signup').boundingBox();
 assert.ok(mobileAssigned && mobileCalendar && mobileAssigned.y < mobileCalendar.y, 'Assigned sessions display above sign-up calendar on mobile');
 await volunteer.page.locator('#spring-planner-observer .mrp-mobile-agenda [data-id="'+slots[0].id+'"]').click();await visible(volunteer.page,'#spring-planner-observer dialog[open]');
 await volunteer.page.locator('#spring-planner-observer dialog [data-act="request-pair"]').click();await textHas(volunteer.page,'#spring-planner-observer','Availability saved');
 assert.equal(await volunteer.page.locator('#spring-planner-observer .mrp-mobile-agenda .mrp-phase-intervention').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(224, 242, 230)');
 const calls=await volunteer.page.evaluate(()=>window.__mrFixtureCalls.filter(x=>x.name==='research_spring_signup_change'));assert.equal(calls.length,1);assert.deepEqual([...calls[0].args.target_ids].sort(),[slots[0].id,slots[1].id].sort());
 assert.equal(await volunteer.page.locator('#spring-planner-observer [data-id="'+slots[2].id+'"]').count(),0);
 await volunteer.page.locator('#sign-out').click();await visible(volunteer.page,'#login-view');assert.equal(await volunteer.page.locator('#spring-planner-observer').textContent(),'');await unknown(volunteer.page);await volunteer.ctx.close();
 console.log('Mobile volunteer: paired sign-up, held-slot exclusion and sign-out cleanup passed.');

 // Exercise explicit independent primary and IOA choices, then readiness and attendance gates.
 const scheduler=await pageFor('scheduler');const sp=scheduler.page;
 await sp.goto(origin+'/research-admin/#spring-planner-section');await visible(sp,'#home-view');
 await textHas(sp,'#spring-planner-admin','Fictional Academy');
 await textHas(sp,'#signup-overview-admin','Fictional IOA observer');
 assert.equal(await sp.locator('#signup-overview-admin .so-metric').filter({hasText:'Windows with availability'}).locator('.so-value').textContent(),'2 / 3');
 assert.equal(await sp.locator('#signup-overview-admin .so-metric').filter({hasText:'Potential priority IOA'}).locator('.so-value').textContent(),'1 / 1');
 assert.equal(await sp.locator('#signup-overview-admin .so-metric').filter({hasText:'Potential priority IOA'}).locator('.so-caption').textContent(),'1 with two qualified requesters');
 const firstEvent='#spring-planner-admin .mrp-day-events [data-id="'+slots[0].id+'"]';
 const secondEvent='#spring-planner-admin .mrp-day-events [data-id="'+slots[1].id+'"]';
 assert.equal(await sp.evaluate(()=>window.__mrFixtureCalls.filter(x=>x.name==='research_admin_link_spring_slot').length),0,'Availability must not create assignments');
 await sp.locator(firstEvent).click();await textHas(sp,'#spring-planner-admin dialog','Collector availability (2)');
 assert.equal(await sp.locator('#spring-planner-admin dialog select[name="primary_id"]').inputValue(),'');
 await sp.locator('#spring-planner-admin dialog select[name="primary_id"]').selectOption('5f1c8000-0000-4000-8000-000000000021');
 await sp.locator('#spring-planner-admin dialog select[name="secondary_id"]').selectOption('5f1c8000-0000-4000-8000-000000000022');
 await sp.locator('#spring-planner-admin dialog [data-role-form] button[type="submit"]').click();
 await textHas(sp,'#spring-planner-admin','1 reviewed role plan waiting.');
 await sp.locator(firstEvent).click();await textHas(sp,'#spring-planner-admin dialog','Complete required participant preparation.');
 await sp.locator('#spring-planner-admin dialog [data-act="close"]').click();
 await sp.locator(secondEvent).click();await textHas(sp,'#spring-planner-admin dialog','Collector availability (1)');
 await sp.locator('#spring-planner-admin dialog select[name="primary_id"]').selectOption('5f1c8000-0000-4000-8000-000000000021');
 await sp.locator('#spring-planner-admin dialog [data-role-form] button[type="submit"]').click();
 await textHas(sp,'#spring-planner-admin','2 reviewed role plans waiting.');
 await sp.locator(secondEvent).click();await textHas(sp,'#spring-planner-admin dialog','Waiting for participant enrollment.');
 await sp.locator('#spring-planner-admin dialog [data-act="close"]').click();
 const before=await sp.evaluate(()=>window.__mrFixtureCalls.filter(x=>x.name==='research_admin_link_spring_slot').length);
 assert.ok(before>=1);
 await sp.evaluate(()=>window.__mrFixtureReady());
 await sp.locator('#spring-planner-admin [data-act="refresh"]').click();
 await textHas(sp,'#spring-planner-admin','1 assignment created.');
 await sp.locator(firstEvent).click();await visible(sp,'#spring-planner-admin dialog [data-act="attendance-present"]');
 await textHas(sp,'#spring-planner-admin dialog','Second independent collector');
 await sp.locator('#spring-planner-admin dialog [data-act="attendance-present"]').click();
 await textHas(sp,'#spring-planner-admin','Attendance confirmed.');
 assert.equal(await sp.evaluate(()=>window.__mrFixtureCalls.filter(x=>x.name==='research_admin_link_spring_slot').length),before+1,'Already linked roles must not be linked again');
 assert.equal(await sp.evaluate(()=>window.__mrFixtureCalls.filter(x=>x.name==='research_admin_spring_attendance').length),1);
 await unknown(sp);await scheduler.ctx.close();
 console.log('Explicit independent primary + IOA roles, readiness, assignment creation and attendance passed.');

 const collector=await pageFor('collector');const cp=collector.page;
 await cp.goto(origin+'/observer/');await visible(cp,'#portal-view');
 await textHas(cp,'#assignment-list','Awaiting attendance confirmation');
 await textHas(cp,'#my-schedule','My Day Schedule');
 assert.equal(await cp.locator('#assignment-list .assignment-card').count(),1);
 assert.ok(!(await cp.locator('#assignment-list').textContent()).includes('CASE-NOT-MINE'));
 assert.ok(!(await cp.locator('#assignment-list').textContent()).includes('CASE-FUTURE-FIXTURE'));
 assert.equal(await cp.locator('#observer-training').evaluate(el=>el.open),false);
 assert.equal(await cp.locator('#observer-additional-tools').evaluate(el=>el.open),false);
 await cp.locator('#next-assignment-button').click();await textHas(cp,'#assignment-list','CASE-FUTURE-FIXTURE');
 assert.equal(await cp.locator('#schedule-date').inputValue(),'2027-01-07');
 await cp.locator('#schedule-today').click();await textHas(cp,'#assignment-list','Awaiting attendance confirmation');
 assert.equal(await cp.locator('#schedule-date').inputValue(),'2027-01-05');
 // Assigned observations must appear above the semester sign-up calendar on the observer dashboard.
 assert.ok(await cp.evaluate(()=>Boolean(document.getElementById('my-schedule').compareDocumentPosition(document.getElementById('spring-signup')) & Node.DOCUMENT_POSITION_FOLLOWING)), 'Assigned sessions precede sign-up calendar');
 const assignedBox=await cp.locator('#my-schedule').boundingBox(),calendarBox=await cp.locator('#spring-signup').boundingBox();
 assert.ok(assignedBox && calendarBox && assignedBox.y < calendarBox.y, 'Assigned sessions display above sign-up calendar on desktop');
 assert.equal(await cp.locator('#assignment-list .open-session').count(),0);
 await cp.evaluate(()=>window.__mrFixtureAttendance());
 await cp.locator('#refresh-assigned-sessions').click();
 await visible(cp,'#assignment-list .open-session');
 await cp.locator('#assignment-list .open-session').click();
 await visible(cp,'#session-preflight');await textHas(cp,'#preflight-targets','Fictional fidelity target');
 await textHas(cp,'#session-preflight','Observation briefing');
 assert.equal(await cp.locator('#start-live-observation').isEnabled(),true);
 assert.equal(await cp.evaluate(()=>window.__mrFixtureCalls.filter(x=>x.name==='research_observer_start_observation').length),0,'Opening briefing must not start collection');
 assert.equal(await cp.locator('#start-live-observation').isEnabled(),true);
 await cp.locator('#start-live-observation').click();await visible(cp,'#collection-view');
 assert.equal(await cp.locator('#interval-total').textContent(),'120');
 await textHas(cp,'#fidelity-list','Fictional fidelity target');
 assert.equal(await cp.evaluate(()=>window.__mrFixtureCalls.filter(x=>x.name==='research_observer_start_observation').length),1);
 await unknown(cp);await collector.ctx.close();
 console.log('Observer assignment: attendance lock, refreshed session, correct packet, and actual 120-interval collection form passed.');

 const denied=await pageFor('denied');await denied.page.goto(origin+'/research-admin/');await visible(denied.page,'#unauthorized-view');assert.equal(await denied.page.locator('#home-view').isVisible(),false);await unknown(denied.page);await denied.ctx.close();
 assert.deepEqual(errors,[]);
 console.log('Unauthorized admin rejected. No uncaught application errors.');
}finally{await browser.close();await new Promise(r=>server.close(r));}