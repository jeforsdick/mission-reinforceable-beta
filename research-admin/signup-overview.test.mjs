import assert from 'node:assert/strict';
import {summarizeSignups,summarizeVolunteers} from './signup-overview.mjs';
const base={status:'open',observation_date:'2027-01-05',planned_start:'09:00',planned_end:'09:30',school:'Fictional school',availability:[],ioa_target:false};
const request=(id,eligible=true)=>({observer_id:id,eligible});
const row=(id,patch={})=>({...base,id,...patch});
const rows=[
 row('none'),row('single',{ioa_target:true,availability:[request('a')]}),
 row('pair',{ioa_target:true,availability:[request('a'),request('b'),request('a')]}),
 row('unqualified',{ioa_target:true,availability:[request('c',false),request('b',false)]}),
 row('reviewed',{ioa_target:true,role_plan:{primary_id:'a',secondary_id:'b',primary_eligible:true,secondary_eligible:true}}),
 row('ineligible-role',{role_plan:{primary_id:'c',primary_eligible:false}}),
 row('linked',{live_slot_id:'official',live:{status:'confirmed',primary_observer_id:'a',secondary_observer_id:'b'},availability:[request('a')]}),
 row('held',{status:'hold',availability:[request('a')]}),row('draft',{status:'draft'}),
 row('past',{observation_date:'2026-12-08',availability:[request('a')]}),
 row('superseded',{superseded_at:'2026-12-08'}),row('disrupted',{disruption:{resolution:'pending'}}),
 row('withdrawn',{availability:[{...request('a'),withdrawn_at:'2026-12-09'}]}),
 row('completed',{live_slot_id:'done',live:{status:'completed',primary_observer_id:'a'}})
];
const roster=['a','b','c','d'].map(id=>({id,display_name:'Collector '+id}));
const members=['a','b','c','d'].map(observer_id=>({observer_id,enabled:observer_id!=='c'}));
const s=summarizeSignups({rows,roster,members,today:'2026-12-09'});
assert.equal(s.open,7);
assert.equal(s.requested,3);
assert.equal(s.requests,5);
assert.equal(s.respondents,3);
assert.equal(s.enabled,3);
assert.equal(s.priority,4);
assert.equal(s.potentialPairs,2);
assert.equal(s.qualifiedPairs,1);
assert.equal(s.noInterest,3);
assert.equal(s.reviewed,1);
assert.equal(s.reviewedPairs,1);
assert.equal(s.official,1);
assert.equal(s.held,1);
assert.equal(s.drafts,1);
assert.deepEqual(s.gaps.map(x=>x.slot.id).sort(),['ineligible-role','none','single','unqualified','withdrawn']);
assert.equal(s.collectors.find(x=>x.id==='a').windows.length,2);
assert.equal(s.collectors.find(x=>x.id==='a').official,1);
assert.equal(s.collectors.find(x=>x.id==='c').qualified,0);
assert.equal(s.collectors.find(x=>x.id==='d').windows.length,0);
assert.equal(s.collectors.find(x=>x.id==='c').enabled,false);
assert.equal(summarizeSignups({today:'2026-12-09'}).open,0);
assert.equal(summarizeVolunteers(null),null);
assert.deepEqual(summarizeVolunteers({open:true,requests:[
 {status:'new',email:'A@example.invalid',selections:[{current:true},{current:false}]},
 {status:'contacted',email:' a@example.invalid ',selections:[{current:true}]},
 {status:'new',email:'b@example.invalid',selections:[]},
 {status:'imported',email:'c@example.invalid',selections:[{current:true}]},
 {status:'closed',email:'d@example.invalid',selections:[{current:true}]}
]}),{open:true,newRequests:2,pending:3,people:2,selections:2});
console.log('Sign-up overview counts, deduplication, qualification, coverage gaps, exclusions and volunteer separation passed.');
