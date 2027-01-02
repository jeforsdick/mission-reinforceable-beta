import {model} from '../research-admin/dissertation.mjs'
import {summaryCsv,summaryExport,outcomeSeries} from '../research-admin/research-workspace-model.mjs'
import assert from 'node:assert/strict'
const date='2027-01-05',names=['KN','KC','RP','DT'],cases=[],ops=[],visits=[],coverage=[],plan={Cases:[],Master:Array(131).fill(['Today','Test','Open','Test','Test','Test']),Routine:[]};
for(let i=0;i<4;i++){
const tier=i+1,id='case'+tier,phase='baseline',row={case_id:id,observation_date:date,phase,id:'o'+tier,session_number:1,summary_revision_id:'rev',teacher_fidelity_percent:75,student_target_behavior_percent:25,ioa:{teacher_fidelity_ioa_percent:80,student_behavior_ioa_percent:99.13}};
const c={id,case_code:'CASE-00'+tier,is_test:false,study_id:'MR-00'+tier,protocol:{stagger_position:tier},phase_history:[{effective_date:date,phase}],current_phase:phase,observation_data:{observations:[row,{...row,summary_revision_id:null}]}};
ops.push(c);
for(const key of ['teacher_fidelity_percent','student_target_behavior_percent'])assert.deepEqual(outcomeSeries(c,key,date).rows,[row]);
cases.push({tier,initials:names[i],minimum:6,ops:{phase,history:c.phase_history,checklist:[],measures:[]}})
visits.push({tier,phase,d:date,confirmed:true,prim:true,live:true,status:'completed',paired:true})
coverage.push({tier,phase,finalized:1,formal_ioa:1})
plan.Cases.push(...Array(23).fill([names[i],'Test','Open','Test','Test']))
}
const state={operations:{cases:[...ops,{...ops[0],is_test:true}]}};
const out=summaryExport(state);assert.equal(out.rows.length,4);for(const row of out.rows)assert.deepEqual(row.slice(7,11),[75,25,80,99.13])
assert.equal(summaryCsv(state).trim().split('\n').length,5)
const m=model({cases,visits,coverage,plan,today:date,updates:{}},date);
assert.equal(m.tasks[31].state,'Done');assert.equal(m.summary.reduce((n,x)=>n+x.p,0),4);assert.equal(m.summary.reduce((n,x)=>n+x.n,0),4)
console.log('PASS 4 cases plot inputs, CSV, QA exclusion, linked baseline and IOA totals')
import {interventionTiming} from '../research-admin/research-timing.mjs'
for(const c of ops){
 const row=c.observation_data.observations[0];row.teacher_fidelity_percent=null;row.ioa=null
 assert.equal(outcomeSeries(c,'teacher_fidelity_percent',date).rows.length,0)
 assert.equal(outcomeSeries(c,'student_target_behavior_percent',date).rows.length,1)
 const ic={...c,current_phase:'intervention',phase_history:[{effective_date:date,phase:'intervention'}]}
 const run=xs=>interventionTiming(ic,xs.map((x,i)=>({...row,phase:'intervention',session_number:i+1,teacher_fidelity_percent:x})),date)
 assert.equal(run([90,90,90]).mastery,true)
 assert.equal(run([90,90,null,90]).mastery,false)
 assert.equal(run([90,90,null,90]).observations,3)
}
for(const r of summaryExport(state).rows)assert.deepEqual(r.slice(7,9),['',25])
console.log('PASS empty scores, student plots, export, mastery and counts')
