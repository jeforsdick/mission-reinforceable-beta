import assert from 'node:assert/strict';
import {TABLES,EXPORT_VERSION,selectExportCases,readAll,captureResearchData} from './analysis-export-sources.mjs';
import {DATASETS,buildAnalysisPackage,packageZip,csvValue,csvRows} from './analysis-export-model.mjs';
import {crc32,makeZip} from './analysis-export-zip.mjs';
import {exportPackageMarkup} from './analysis-export-ui.mjs';

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const secret='PRIVATE-FIXTURE-NARRATIVE-DO-NOT-EXPORT';
const at='2027-02-12T16:00:00Z',start='2027-01-05T16:00:00Z',end='2027-01-05T16:30:00Z';
const phase=(n,p,d)=>({id:id(n),phase:p,effective_date:d,recorded_at:d+'T17:00:00Z',decision_note:secret});
const admin=(n,m,date)=>({id:id(n),measure_key:m,status:'complete',completed_on:date,recorded_at:date+'T20:00:00Z',external_reference:secret,brief_note:secret});
const c={id:id(1),case_code:'CASE-001',study_id:'MR-001',is_test:false,current_phase:'maintenance',case_active:false,participant_active:false,prepared_content:{reminders_enabled:false},protocol:{stagger_position:1,planned_baseline_observations:6},active_fidelity_target_count:3,phase_history:[phase(10,'baseline','2027-01-05'),phase(11,'intervention','2027-01-14'),phase(12,'maintenance','2027-02-12')],checklist_history:[{id:id(13),item_key:'teacher_consent',status:'complete',status_date:'2027-01-04',recorded_at:'2027-01-04T17:00:00Z',brief_note:secret}],measure_history:[admin(14,'tses_pre','2027-01-04'),admin(15,'tses_post','2027-02-12'),admin(16,'urp_ir','2027-02-12'),admin(17,'teacher_interview','2027-02-12')],coaching_contacts:[{id:id(18),contact_date:'2027-01-14',format:'in_person',provider_role:secret,focuses:['modeling','data_review'],approximate_duration_minutes:20,brief_note:secret,recorded_at:'2027-01-14T22:00:00Z'}],study_events:[{id:id(19),event_type:'teacher_absence',event_date:'2027-01-15',affects_observation:true,affects_mr_exposure:true,affects_phase_interpretation:false,brief_note:secret,action_taken:secret,created_at:'2027-01-15T18:00:00Z'}],student_alias:secret,teacher_name:secret};
const old={...c,id:id(2),case_code:'CASE-002',study_id:'MR-002',archived_at:'2027-02-04T20:00:00Z',current_phase:'withdrawn',protocol:{stagger_position:2,planned_baseline_observations:8},phase_history:[phase(20,'baseline','2027-01-05'),phase(21,'withdrawn','2027-02-03')],checklist_history:[],measure_history:[],coaching_contacts:[],study_events:[]};
const qa={...c,id:id(3),study_id:'MR-DEMO-001',case_code:'CASE-DEMO-001',is_test:true};
const ops={cases:[qa,old,c],study_wide_tasks:[{note:secret}]};
assert.deepEqual(selectExportCases(ops).map(x=>x.study_id),['MR-001','MR-002']);
assert.throws(()=>selectExportCases({cases:[c,{...old,study_id:'mr-001'}]}),/duplicated/);
assert.throws(()=>selectExportCases({cases:[{...c,is_test:null}]}),/Unclassified/);
assert.throws(()=>selectExportCases({cases:[{...c,id:'bad'}]}),/invalid/);
assert.equal(DATASETS.length,new Set(DATASETS.map(s=>s.name)).size);
for(const s of DATASETS){
 assert.equal(s.columns.length,new Set(s.columns.map(x=>x.field)).size,s.name);
 assert.ok(s.columns.every(x=>/^[a-z][a-z0-9_]*$/.test(x.field)&&typeof x.type==='string'&&x.description.length),s.name);
}
const participant=id(30),oldParticipant=id(31),obs=id(40),slot=id(41),targetA=id(42),targetB=id(43),targetC=id(44),aId=id(45),bId=id(46),observerA=id(47),observerB=id(48);
const targets=[targetA,targetB,targetC].map((id,j)=>({id,domain:'proactive',sort_order:j+1,description:secret,target_key:secret}));
const obsRow={id:obs,case_id:c.id,observation_date:'2027-01-05',phase:'baseline',session_number:1,baseline_measurement_role:'daily_baseline',primary_observer_id:observerA,secondary_observer_id:observerB,start_time:'09:00:00',end_time:'09:30:00',target_routine_snapshot:secret,target_behavior_definition_snapshot:secret};
const revisions=[{id:id(50),observation_id:obs,revision_number:1,teacher_fidelity_percent:50,student_target_behavior_percent:25.21,teacher_fidelity_ioa_percent:66.67,student_behavior_ioa_percent:99.16,recorded_at:'2027-01-05T18:00:00Z'}, {id:id(51),observation_id:obs,revision_number:2,teacher_fidelity_percent:60,student_target_behavior_percent:25.21,teacher_fidelity_ioa_percent:66.67,student_behavior_ioa_percent:99.16,recorded_at:'2027-01-06T18:00:00Z',correction_reason:secret}];
const primary={id:aId,case_id:c.id,slot_id:slot,observer_id:observerA,observer_role:'primary',status:'submitted',observation_date:obsRow.observation_date,phase:'baseline',target_routine_snapshot:secret,target_behavior_definition_snapshot:secret,fidelity_target_snapshot:targets,fidelity_scores:{[targetA]:'implemented',[targetB]:'not_implemented',[targetC]:'no_opportunity'},fidelity_outcomes:{[targetA]:'yes'},fidelity_opportunities:[{event_id:'primary-a',target_id:targetA,elapsed_seconds:30,implementation:'implemented',desired_outcome:'yes',note:secret},{event_id:'primary-b1',target_id:targetB,elapsed_seconds:80,implementation:'implemented',desired_outcome:'yes'},{event_id:'primary-b2',target_id:targetB,elapsed_seconds:120,implementation:'not_implemented',desired_outcome:null}],interval_seconds:15,interval_count:120,interval_scores:[...Array(30).fill('occurred'),...Array(89).fill('did_not_occur'),'not_observed'],elapsed_seconds:1800,teacher_fidelity_percent:50,student_target_behavior_percent:25.21,started_at:start,collection_ended_at:end,submitted_at:end,auth_user_id:secret};
const secondary={...primary,id:bId,observer_id:observerB,observer_role:'secondary',fidelity_scores:{[targetA]:'implemented',[targetB]:'implemented',[targetC]:'no_opportunity'},fidelity_opportunities:[{event_id:'secondary-a',target_id:targetA,elapsed_seconds:31,implementation:'implemented',desired_outcome:'yes'},{event_id:'secondary-b',target_id:targetB,elapsed_seconds:80,implementation:'implemented',desired_outcome:'yes'}],interval_scores:[...Array(29).fill('occurred'),...Array(90).fill('did_not_occur'),'not_observed'],teacher_fidelity_percent:100,student_target_behavior_percent:24.37};
const cmp={id:id(52),slot_id:slot,primary_record_id:aId,secondary_record_id:bId,secondary_role:'formal_ioa',counts_toward_ioa:true,teacher_fidelity_ioa_percent:66.67,student_behavior_ioa_percent:99.16,teacher_agreements:2,teacher_disagreements:1,student_agreements:118,student_disagreements:1,excluded_intervals:1,calculated_at:end};
const session=(n,day,extra={})=>({id:id(n),case_id:c.id,participant_id:participant,mode:'daily',mission_id:secret,mission_title:secret,game_content_version:1,started_at:day+'T15:00:00Z',ended_at:day+'T15:05:00Z',created_at:day+'T15:00:00Z',status:'completed',score:40,max_score:50,qa_mode:false,...extra});
const sessionA=session(60,'2027-01-14'),sessionB=session(61,'2027-01-15'),sessionC=session(62,'2027-01-19');
const decision={id:id(65),session_id:sessionA.id,case_id:c.id,participant_id:participant,mission_id:secret,step_id:secret,choice_id:secret,step_index:1,selected_score:10,alignment:'plan_aligned',fidelity_target_id:targetA,fidelity_domain:'proactive',game_content_version:1,created_at:sessionA.started_at,qa_mode:false,selected_answer_text:secret};
const delivery={id:id(70),case_id:c.id,participant_id:participant,review_scope:'daily',study_date:'2027-01-14',reviewed_at:'2027-01-14T22:00:00Z',is_current:true,components:{daily_prompt_delivered:{status:'yes',notes:secret},mission_available:{status:'yes'},functional_access_available:{status:'na'}},yes_count:2,applicable_count:2,fidelity_percent:100,system_evidence:{secret},overall_notes:secret};
const review={id:id(71),case_id:c.id,primary_review_id:delivery.id,observer_id:observerB,scope:'daily',date:'2027-01-14',assigned_at:'2027-01-14T22:00:00Z',submitted_at:'2027-01-15T22:00:00Z',current:true,eligible:true,reviewer_authorized:true,agreements:2,disagreements:1,both_na:1,agreement_percent:66.67,comparable_agreement_percent:50,primary_components:delivery.components,secondary_components:{daily_prompt_delivered:{status:'yes'},mission_available:{status:'no'},functional_access_available:{status:'na'}},reviewer:secret};
const response=(n,measure,items,date,extra={})=>({id:id(n),case_id:c.id,study_id:c.study_id,measure,items,response_date:date,finished:true,revision_number:1,is_current:true,source_kind:'qualtrics',source_ref:secret,batch_id:id(88),recorded_at:date+'T21:00:00Z',...extra});
const responses=[response(80,'tses_pre',Array(12).fill(5),'2027-01-04',{is_current:false}),response(81,'tses_pre',Array(12).fill(6),'2027-01-04',{revision_number:2,prior_revision_id:id(80)}),response(82,'tses_post',[null,...Array(11).fill(8)],'2027-02-12'),response(83,'urp_ir',Array(29).fill(6),'2027-02-12'),response(84,'weekly_teacher_report',[4,5,4,4,5,2,4],'2027-01-15',{week_start:'2027-01-11',week_number:1}),response(85,'weekly_teacher_report',[4,4,4,4,4,2,4],'2027-01-22',{week_start:'2027-01-18',week_number:2})];
const data=Object.fromEntries(TABLES.map(x=>[x.key,[]]));
Object.assign(data,{
 operations:ops,observations:[obsRow],revisions,slots:[{id:slot,case_id:c.id,observation_id:obs,observation_date:'2027-01-05',status:'completed',attendance_status:'student_present',primary_observer_id:observerA,secondary_observer_id:observerB,secondary_role:'formal_ioa'}],raw:[primary,secondary],comparisons:[cmp],targets:targets.map(t=>({...t,case_id:c.id,active:true})),setup_history:[{id:id(53),case_id:c.id,target_routine:secret,target_behavior_definition:secret,recorded_at:'2027-01-04T18:00:00Z'}],stagger_history:[{id:id(54),case_id:c.id,stagger_position:1,planned_baseline_observations:6,recorded_at:'2027-01-04T18:00:00Z'}],
 reminder_events:[{id:id(552),case_id:c.id,participant_id:participant,reminder_type:'daily_prompt',study_date:'2027-01-14',status:'sent',provider_message_id:secret,attempt_count:1,last_attempt_at:'2027-01-14T14:00:00Z',created_at:'2027-01-14T14:00:00Z',updated_at:'2027-01-14T14:01:00Z'},{id:id(553),case_id:c.id,participant_id:participant,reminder_type:'weekly_recap',study_date:'2027-01-15',status:'failed',provider_message_id:null,attempt_count:1,last_attempt_at:'2027-01-15T23:00:00Z',created_at:'2027-01-15T23:00:00Z',updated_at:'2027-01-15T23:01:00Z'}],
 availability:[{id:id(55),case_id:c.id,participant_id:participant,study_date:'2027-01-15',reason:'teacher_unavailable',source:'daily_email',recorded_at:'2027-01-15T15:00:00Z'},{id:id(550),case_id:c.id,participant_id:participant,study_date:'2027-01-20',reason:'teacher_absent',source:'research_admin',recorded_at:'2027-01-20T16:00:00Z'},{id:id(551),case_id:c.id,participant_id:participant,study_date:'2027-01-21',reason:'student_absent',source:'research_admin',recorded_at:'2027-01-21T16:00:00Z'}],
 sessions:[sessionA,sessionB,sessionC,session(63,'2027-01-19',{qa_mode:true}),session(64,'2027-01-19',{case_id:qa.id,qa_mode:false})],responses:[decision,{...decision,id:id(66),session_id:id(99)},{...decision,id:id(67),qa_mode:true}],resources:[{id:id(68),case_id:c.id,participant_id:participant,event_name:'resource_section_opened',section_key:'bip',game_content_version:1,occurred_at:sessionA.started_at,qa_mode:false}],
 weekly:[{id:id(69),case_id:c.id,participant_id:participant,week_start:'2027-01-11',week_end:'2027-01-15',created_at:'2027-01-15T20:00:00Z',link_issued_at:'2027-01-15T20:00:00Z',completed_at:'2027-01-15T21:00:00Z',qa_mode:false}],
 delivery:{[c.id]:{participant_id:participant,history:[delivery]},[old.id]:{participant_id:oldParticipant,history:[]}},
 reliability:{assignments:[review],reviewers:[{observer_id:observerB,authorized:true,account_ready:true,training_date:'2027-01-04',label:secret}]},
 measures:{cases:[{case_id:c.id,study_id:c.study_id,phase_history:c.phase_history,weeks:[{week_start:'2027-01-11',week_number:1},{week_start:'2027-01-18',week_number:2}]},{case_id:old.id,study_id:old.study_id,phase_history:old.phase_history,weeks:[]}],responses},
 training:[{id:id(90),observer_id:observerA,event_type:'training',event_date:'2027-01-04',teacher_fidelity_agreement:90,student_behavior_agreement:92,recorded_at:'2027-01-04T20:00:00Z',brief_note:secret}],clearance:[{observer_id:observerA,clearance_status:'cleared',cleared_at:'2027-01-04T20:00:00Z',updated_at:'2027-01-04T20:00:00Z'}]
});
const capture={ok:true,cases:[c,old],data,sources:[{key:'operations',source:'research_admin_operations_dashboard',status:'loaded',rows:2}],startedAt:at,capturedAt:at};
const pkg=buildAnalysisPackage(capture);
const objects=name=>pkg.tables[name].map(row=>Object.fromEntries(DATASETS.find(x=>x.name===name).columns.map((c,j)=>[c.field,row[j]])));
assert.equal(pkg.caseCount,2);
assert.equal(pkg.manifest.archived_count,1);
assert.equal(pkg.manifest.withdrawn_count,1);
assert.equal(pkg.manifest.export_version,EXPORT_VERSION);
assert.equal(pkg.manifest.analysis_status,'research_snapshot_not_final_dataset');
assert.equal(objects('participants').length,2);
assert.equal(objects('participants').find(r=>r.study_id==='MR-002').withdrawn,true);
assert.equal(objects('observation_outcomes')[0].teacher_fidelity_percent,60);
assert.equal(objects('observation_outcomes')[0].recomputed_teacher_percent,50);
assert.equal(objects('observation_outcomes')[0].raw_summary_match,false);
assert.equal(objects('observation_summary_revisions').length,2);
assert.deepEqual(objects('observation_summary_revisions').map(x=>x.is_current),[false,true]);
assert.equal(objects('observer_records').length,2);
assert.equal(objects('fidelity_item_scores').length,6);
assert.equal(objects('fidelity_opportunities').length,5);
assert.equal(objects('observation_outcomes')[0].opportunity_analysis_status,'derived');
assert.equal(objects('observation_outcomes')[0].recorded_correct_opportunities,2);
assert.equal(objects('observation_outcomes')[0].recorded_incorrect_opportunities,1);
assert.equal(objects('observation_outcomes')[0].recorded_scoreable_opportunities,3);
assert.ok(Math.abs(objects('observation_outcomes')[0].recorded_opportunity_fidelity_percent-200/3)<1e-8);
assert.equal(objects('recorded_opportunity_summary').length,2);
assert.equal(objects('recorded_opportunity_strategy_summary').length,6);
assert.equal(objects('recorded_opportunity_strategy_summary').filter(r=>r.recorded_opportunities===0&&r.recorded_opportunity_percent===null).length,2);
assert.equal(objects('recorded_opportunity_summary').find(r=>r.observer_role==='primary').original_item_percent,50);
assert.equal(objects('recorded_opportunity_summary').find(r=>r.observer_role==='secondary').recorded_opportunity_percent,100);
const missingPkg=buildAnalysisPackage({...capture,data:{...data,raw:[{...primary,fidelity_opportunities:[]},secondary]}});
const columns=DATASETS.find(x=>x.name==='observation_outcomes').columns.map(c=>c.field);
const missing=Object.fromEntries(columns.map((c,i)=>[c,missingPkg.tables.observation_outcomes[0][i]]));
assert.equal(missing.opportunity_analysis_status,'no_events');assert.equal(missing.recorded_opportunity_fidelity_percent,null);
assert.equal(missing.teacher_fidelity_percent,60);
assert.equal(objects('student_intervals').length,240);
assert.equal(objects('student_intervals').filter(r=>r.score==='not_observed').length,2);
assert.equal(objects('classroom_ioa')[0].arithmetic_matches,true);
assert.equal(objects('classroom_ioa')[0].formal_link_verified,true);
assert.equal(objects('classroom_ioa')[0].teacher_ioa_excluding_mutual_no_opportunity,50);
assert.equal(objects('classroom_ioa_coverage').find(x=>x.study_id==='MR-001'&&x.phase==='baseline').formal_linked_percent,100);
assert.equal(objects('classroom_ioa_coverage').find(x=>x.study_id==='MR-002'&&x.phase==='baseline').formal_linked_percent,null);
assert.equal(objects('mission_sessions').length,3);
assert.equal(objects('mission_decisions').length,2);
assert.equal(objects('mission_decisions').filter(x=>!x.session_link_verified).length,1);
assert.equal(objects('mission_decisions').find(x=>!x.session_link_verified).session_key,null);
assert.equal(objects('intervention_exposure_days').length,20);
assert.equal(objects('intervention_exposure_days').filter(r=>r.mission_expected).length,18);
assert.equal(objects('intervention_exposure_days').find(r=>r.study_date==='2027-01-20').mission_expected,false);
assert.equal(objects('intervention_exposure_days').find(r=>r.study_date==='2027-01-21').mission_expected,true);
assert.equal(objects('intervention_exposure_days').find(r=>r.study_date==='2027-01-14').prompt_delivery_status,'yes');
assert.equal(objects('intervention_exposure_days').find(r=>r.study_date==='2027-01-14').documented_functional_mission_access,null);
assert.equal(objects('intervention_exposure_days').find(r=>r.study_date==='2027-01-19').documented_delivery_disruption,null);
assert.equal(objects('expected_weekly_reports').filter(r=>r.friday_recap_expected).length,4);
assert.equal(objects('email_delivery_events').length,2);
assert.equal(objects('email_delivery_events').find(r=>r.status==='sent').provider_message_id_present,true);
assert.equal(objects('email_delivery_events').find(r=>r.status==='failed').provider_message_id_present,false);
assert.ok(!pkg.entries.find(e=>e.name==='email_delivery_events.csv').content.includes(secret));
assert.equal(objects('intervention_exposure_days').filter(r=>r.expected_mission_completed).length,2);
assert.equal(objects('expected_weekly_reports').length,5);
assert.equal(objects('expected_weekly_reports').filter(r=>r.report_due).length,5);
assert.equal(objects('delivery_reviews')[0].recomputed_percent,100);
assert.equal(objects('delivery_components').length,3);
assert.equal(objects('delivery_reliability')[0].arithmetic_matches,true);
assert.equal(objects('delivery_reliability_items').length,3);
assert.equal(objects('teacher_response_revisions').length,6);
assert.equal(objects('teacher_measure_items').length,79);
assert.equal(objects('teacher_measure_items').find(x=>x.measure==='urp_ir'&&x.item_number===9).scored_value,1);
assert.equal(objects('teacher_measure_items').find(x=>x.measure==='urp_ir'&&x.item_number===19).scored_value,1);
assert.equal(objects('teacher_measure_factors').find(x=>x.measure==='tses_post'&&x.factor==='management').mean,null);
assert.equal(objects('tses_change').find(x=>x.factor==='engagement').post_minus_pre,2);
assert.equal(objects('tses_change').find(x=>x.factor==='management').post_minus_pre,null);
assert.equal(objects('coaching_contacts')[0].provider_role_category,'unclassified');
assert.equal(objects('qualitative_index').filter(r=>r.occasion==='teacher_interview').length,1);
assert.ok(pkg.flags.some(f=>f.code==='raw_score'));
assert.ok(pkg.flags.some(f=>f.code==='response_link'));
assert.ok(pkg.flags.some(f=>f.code==='partial_interval'));
assert.ok(pkg.flags.some(f=>f.code==='qualitative'));
assert.ok(!pkg.flags.some(f=>f.code==='invalid_value'));
const allText=pkg.entries.map(f=>f.content).join('\n');
assert.ok(!allText.includes(secret));
assert.ok(!allText.includes('MR-DEMO'));
assert.ok(!allText.includes(participant));
assert.ok(!allText.includes('auth_user_id'));
assert.ok(!allText.includes('source_ref'));
assert.ok(!allText.includes('teacher_name'));
assert.ok(!allText.includes('case_id,'));
assert.equal(csvValue(0),'0');
assert.equal(csvValue(null),'""');
assert.equal(csvValue(-2),'-2');
assert.equal(csvValue('=1+1'),'"\'=1+1"');
assert.equal(csvValue(' @formula'),'"\' @formula"');
assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);
const zip=packageZip(pkg),view=new DataView(zip.buffer,zip.byteOffset,zip.byteLength);
let pos=0,files=0;
while(view.getUint32(pos,true)===0x04034b50){
 const crc=view.getUint32(pos+14,true),size=view.getUint32(pos+18,true),nameLen=view.getUint16(pos+26,true),extraLen=view.getUint16(pos+28,true);
 const name=new TextDecoder().decode(zip.slice(pos+30,pos+30+nameLen)),begin=pos+30+nameLen+extraLen,body=zip.slice(begin,begin+size);
 assert.equal(crc32(body),crc);
 assert.equal(new TextDecoder().decode(body),pkg.entries.find(e=>e.name===name).content);
 pos=begin+size;files++;
}
assert.equal(files,pkg.entries.length);
assert.equal(view.getUint32(pos,true),0x02014b50);
assert.equal(view.getUint32(zip.length-22,true),0x06054b50);
assert.equal(view.getUint16(zip.length-12,true),files);
assert.throws(()=>makeZip([{name:'../private.csv',content:'x'}]));
assert.throws(()=>makeZip([{name:'a.csv',content:'a'},{name:'a.csv',content:'b'}]));
assert.throws(()=>buildAnalysisPackage({...capture,ok:false}),/required sources/);
assert.match(exportPackageMarkup(pkg,capture.sources,{storage:true}),/Download coded ZIP/);
assert.match(exportPackageMarkup(null,[{source:'Source unavailable',status:'unavailable',rows:null}],{failed:true}),/Export blocked/);
assert.doesNotMatch(exportPackageMarkup(null,[],{failed:true}),/data-ax-download/);
assert.doesNotMatch(exportPackageMarkup(pkg,[],{storage:true}),new RegExp(secret));
const zeroData=Object.fromEntries(TABLES.map(s=>[s.key,[]]));
const empty=buildAnalysisPackage({...capture,cases:[],data:{...zeroData,operations:{cases:[]},delivery:{},reliability:{assignments:[],reviewers:[]},measures:{cases:[],responses:[]}}});
assert.equal(empty.manifest.analysis_status,'schema_only_no_real_records');
assert.equal(empty.tables.participants.length,0);
assert.ok(empty.flags.some(f=>f.code==='no_records'));
assert.match(exportPackageMarkup(empty,[],{storage:true}),/Template only/);

// Independent mocked PostgREST paging: exact count, no silent truncation, no unauthorized or QA query.
const specs=new Map(TABLES.map(s=>[s.table,s])),calls=[];
function fakeClient({deny=false,truncated=false,changed=false,fixture=data}={}){
 let opCount=0;
 return {async rpc(name,args){
  calls.push({rpc:name,args});
  if(name==='is_research_admin')return {data:!deny,error:null};
  if(name==='research_admin_operations_dashboard'){opCount++;return {data:changed&&opCount>1?{cases:[{...c,current_phase:'withdrawn'}]}:fixture.operations,error:null};}
  if(name==='research_admin_procedural_fidelity_dashboard')return {data:fixture.delivery[args.target_case_id],error:null};
  if(name==='research_admin_delivery_reliability_dashboard')return {data:fixture.reliability,error:null};
  if(name==='research_admin_teacher_measures_dashboard')return {data:fixture.measures,error:null};
  throw Error('Unexpected RPC');
 },from(table){
  const spec=specs.get(table);if(!spec)throw Error('Unexpected table');
  let result=fixture[spec.key]||[];
  const q={select(columns,options){assert.equal(columns,spec.fields);assert.equal(options.count,'exact');calls.push({table,columns});return q;},in(field,ids){assert.equal(field,spec.foreign);assert.ok(!ids.includes(qa.id));result=result.filter(r=>ids.includes(r[field]));return q;},eq(field,value){assert.equal(field,'qa_mode');assert.equal(value,false);result=result.filter(r=>r[field]===value);return q;},order(field){assert.equal(field,spec.order);result=[...result].sort((a,b)=>a[field].localeCompare(b[field]));return q;},async range(a,b){return {data:result.slice(a,b+1),count:result.length+(truncated&&table==='research_classroom_observations'?1:0),error:null};}};return q;
 }};
}
const spec=TABLES.find(s=>s.key==='sessions');
const many=Array.from({length:260},(_,j)=>session(1000+j,'2027-01-14'));
const paged=await readAll(fakeClient({fixture:{...data,sessions:many}}),spec,[c.id]);
assert.equal(paged.length,260);
const loaded=await captureResearchData(fakeClient());
assert.equal(loaded.ok,true);
assert.equal(loaded.cases.length,2);
assert.equal(loaded.data.sessions.length,3);
assert.ok(loaded.sources.every(x=>x.status==='loaded'));
assert.ok(loaded.sources.some(x=>x.key==='authorization_recheck'));
const denied=await captureResearchData(fakeClient({deny:true}));
assert.equal(denied.ok,false);
assert.equal(denied.sources.length,1);
assert.equal(Object.keys(denied.data).length,0);
const failed=await captureResearchData(fakeClient({truncated:true}));
assert.equal(failed.ok,false);
assert.equal(Object.keys(failed.data).length,0);
assert.equal(failed.sources.find(s=>s.key==='observations').status,'unavailable');
const drifted=await captureResearchData(fakeClient({changed:true}));
assert.equal(drifted.ok,false);
assert.equal(drifted.sources.find(s=>s.key==='roster_recheck').status,'unavailable');
const mismatched=await captureResearchData(fakeClient({fixture:{...data,sessions:[{...sessionA,participant_id:oldParticipant}]}}));
assert.equal(mismatched.ok,false);
assert.equal(mismatched.sources.find(s=>s.key==='binding_check').status,'unavailable');
console.log('Coded package, source completeness, ZIP integrity, archived/QA separation and confidentiality checks passed.');
