// Isolated PostgreSQL contract test: never connects to a hosted project.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { loadExample, makeRecord } from "../../observer/measurement-qa/fixtures.mjs";
import { summarizeObservation, compareObservations } from "../../observe/measurement-v2.mjs";
const env={PATH:process.env.PATH,PGHOST:"127.0.0.1",PGPORT:"5432",PGDATABASE:"mr_measurement_qa",PGUSER:"postgres",PGPASSWORD:"fictional-qa-only"};
function run(sql,vars={},fail=false){
  const args=["-X","-qAt","-v","ON_ERROR_STOP=1",...Object.entries(vars).flatMap(([k,v])=>["-v",k+"="+v]),"-f","-"];
  const p=spawnSync("psql",args,{env,input:sql,encoding:"utf8",maxBuffer:4*1024*1024});
  if(p.error)throw p.error;
  if(fail){assert.notEqual(p.status,0,"Expected database to reject record");return p.stderr;}
  if(p.status!==0)throw Error(p.stderr);
  return p.stdout.trim();
}
const json=JSON.stringify;
const schema=readFileSync(new URL("./schema.sql",import.meta.url),"utf8");
assert.equal(run("SELECT current_database();"),"mr_measurement_qa");
run(schema);
const eq=(a,b)=>{
  if(typeof a==="number"&&typeof b==="number"){assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);return;}
  if(a===null||b===null||typeof a!=="object"||typeof b!=="object"){assert.equal(a,b);return;}
  if(Array.isArray(a)){assert.ok(Array.isArray(b));assert.equal(a.length,b.length);a.forEach((v,i)=>eq(v,b[i]));return;}
  assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort());for(const k of Object.keys(a))eq(a[k],b[k]);
};
const seed=(r,targets=r.targets)=>run("INSERT INTO mr_measurement_qa.assignments VALUES (:'o',:'u',:'g',:'targets'::jsonb);",{o:r.observation_key,u:r.observer_key,g:r.guide_version,targets:json(targets)});
const insert=(r,fail=false)=>run("INSERT INTO mr_measurement_qa.submissions(observation_key,observer_key,raw_record,summary) VALUES (:'o',:'u',:'r'::jsonb,'{\"untrusted_percent\":999}'::jsonb) RETURNING summary;",{o:r.observation_key,u:r.observer_key,r:json(r)},fail);
const reload=r=>JSON.parse(run("SELECT raw_record FROM mr_measurement_qa.submissions WHERE observation_key=:'o' AND observer_key=:'u';",{o:r.observation_key,u:r.observer_key}));
const stored=(r,name)=>{r={...r,observation_key:"fictional-"+name};seed(r);const out=JSON.parse(insert(r));eq(out,summarizeObservation(r));eq(reload(r),r);return {r:reload(r),out};};
const captured=process.env.MR_QA_BROWSER_RECORDS?JSON.parse(readFileSync(process.env.MR_QA_BROWSER_RECORDS,"utf8")):null;
assert.ok(captured?.length>=7,"Actual browser QA output required");
const outputs={};
for(const x of captured){const name=x.name.startsWith("pair-")?"paired":x.name;outputs[x.name]=stored(x.record,name);console.log("PASS PostgreSQL round trip from browser:",x.name);}
assert.equal(outputs["zero-fidelity"].out.fidelity.percent,null);assert.equal(outputs["zero-student"].out.student.percent,null);
const comparison=compareObservations(outputs["pair-A"].r,outputs["pair-B"].r,{tolerance_seconds:5,common_start_confirmed:true,observability_reviewed:true});
assert.equal(comparison.fidelity.percent,400/7);assert.equal(comparison.student.percent,10000/115);
console.log("PASS stored pair recomputes opportunity and interval IOA");
const testReject=(name,mutate,{trusted}={})=>{let r=loadExample("mixed");r={...r,observation_key:"fictional-reject-"+name};seed(r,trusted||r.targets);mutate(r);insert(r,true);assert.equal(run("SELECT count(*) FROM mr_measurement_qa.submissions WHERE observation_key=:'o';",{o:r.observation_key}),"0");console.log("PASS rejected atomically:",name);};
testReject("duplicate-id",r=>r.events.push({...r.events[0]}));
testReject("unknown-target",r=>r.events[0].target_id="invalid");
testReject("wrong-guide",r=>r.guide_version="fictional-other");
testReject("wrong-snapshot",r=>r.targets[0].correct="different rule");
testReject("timestamp-order",r=>r.events[1].scored_seconds=0);
testReject("no-review",r=>delete r.target_reviews["fictional-pre"]);
testReject("missing-interval",r=>r.interval_scores.pop());
testReject("null-interval",r=>r.interval_scores[0]=null);
testReject("window-overlap",r=>r.unobservable_windows.push({target_id:"fictional-pre",start_seconds:0,end_seconds:5,reason:"fictional"}));
testReject("missing-reason",r=>delete r.events.find(e=>e.implementation==="unobservable").reason);
testReject("invalid-implementation",r=>delete r.events[0].implementation);
testReject("wrong-outcome",r=>r.events.find(e=>e.implementation==="not_implemented").desired_outcome="yes");
const r=outputs.mixed.r;
insert(r,true);
run("UPDATE mr_measurement_qa.submissions SET summary='{}'::jsonb WHERE observation_key=:'o';",{o:r.observation_key},true);
run("DELETE FROM mr_measurement_qa.submissions WHERE observation_key=:'o';",{o:r.observation_key},true);
eq(reload(r),r);
console.log("PASS duplicate, update, and deletion attempts cannot replace submitted record");
const both=loadExample("zero-fidelity");both.interval_scores.fill("not_observed");const x=stored(both,"both-missing");assert.equal(x.out.fidelity.percent,null);assert.equal(x.out.student.percent,null);
const noObs=loadExample("zero-fidelity");noObs.unobservable_windows=[{target_id:"fictional-break",start_seconds:0,end_seconds:1800,reason:"fictional obstruction"}];noObs.target_reviews["fictional-break"]="limited_observability";const z=stored(noObs,"no-scoreable");assert.equal(z.out.fidelity.missing_reason,"no_scoreable_opportunities");
console.log("PASS independent missingness and explicit absence vs unobservable");
run("CREATE ROLE mr_measurement_qa_outsider NOLOGIN;");
assert.equal(run("SELECT has_schema_privilege('mr_measurement_qa_outsider','mr_measurement_qa','USAGE');"),"f");
run("SET ROLE mr_measurement_qa_outsider; SELECT * FROM mr_measurement_qa.submissions;",{},true);
console.log("PASS no public access to fictional QA schema");
console.log("ALL POSTGRESQL QA CHECKS PASSED");
