// Real portal layout -> revised collector -> scoped local endpoint -> PostgreSQL -> Research Admin -> ZIP.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { startPortalQa } from "./portal-server.mjs";
import { equalMeasurement } from "../../research-admin/measurement-v2-review.mjs";
import { summarizeObservation } from "../../observe/measurement-v2.mjs";
const qa=await startPortalQa();let browser;
const errors=[],external=[];
try{
 const {chromium}=await import(pathToFileURL(process.env.MR_PLAYWRIGHT_MODULE).href);
 browser=await chromium.launch({headless:true,executablePath:process.env.MR_CHROME_PATH||undefined});
 const pages=[];
 async function pageFor(url,viewport={width:1280,height:900}){
  const c=await browser.newContext({viewport,acceptDownloads:true});
  await c.route("**/*",r=>{if(new URL(r.request().url()).origin===qa.origin)return r.continue();external.push(r.request().url());return r.abort();});
  const p=await c.newPage();p.on("pageerror",e=>errors.push(e.message));await p.goto(qa.origin+url);pages.push(p);return p;
 }
 const click=(p,id)=>p.locator("#"+id).click();
 const observerPage=async(session,role="A",viewport)=>{const p=await pageFor("/observer/?session="+session+"&role="+role,viewport);await p.locator("#session-preflight").waitFor({state:"visible"});await click(p,"start-live-observation");await p.locator("#collection-view").waitFor({state:"visible"});return p;};
 const own=async p=>JSON.parse(await p.locator("#v2-own-submission").textContent());
 const finish=async p=>{await click(p,"finish-collection");await p.locator("#review-view").waitFor({state:"visible"});await click(p,"submit-observation");await p.locator("#submitted-view").waitFor({state:"visible"});return own(p);};
 async function preset(session,kind,role="A",viewport){const p=await observerPage(session,role,viewport);await click(p,"v2-load-"+kind);const x=await finish(p);assert.ok(equalMeasurement(x.summary,summarizeObservation(x.record)));assert.ok(equalMeasurement(x,qa.readOwn(session,role)));return {p,x};}
 const a=await preset("pair","pair"),b=await preset("pair","pair","B");
 assert.equal(a.x.summary.fidelity.percent,200/3);assert.equal(b.x.summary.fidelity.percent,200/3);
 assert.notEqual(a.x.record.observer_key,b.x.record.observer_key);
 // A cannot use its assigned role to read the admin endpoint, change record identity, or submit again.
 const denied=await a.p.evaluate(async()=>{const r=await fetch("/__measurement_v2_qa/admin",{headers:{"x-mr-qa-role":"A"}});return r.status;});assert.equal(denied,403);
 const wrong=await a.p.evaluate(async r=>{const x=await fetch("/__measurement_v2_qa/submit",{method:"POST",headers:{"x-mr-qa-role":"A","content-type":"application/json"},body:JSON.stringify({session:"pair",record:r})});return x.status;},b.x.record);assert.equal(wrong,403);
 const duplicate=await a.p.evaluate(async r=>{const x=await fetch("/__measurement_v2_qa/submit",{method:"POST",headers:{"x-mr-qa-role":"A","content-type":"application/json"},body:JSON.stringify({session:"pair",record:r})});return x.status;},a.x.record);assert.equal(duplicate,422);
 await a.p.reload();await a.p.locator("#submitted-view").waitFor({state:"visible"});assert.ok(equalMeasurement(await own(a.p),a.x));
 console.log("PASS integrated: independent assigned observers, stored records, role boundary, duplicate rejection and reload");
 const z=await preset("zero-fidelity","zero-fidelity");assert.equal(z.x.summary.fidelity.percent,null);assert.equal(z.x.summary.student.percent,100/120);
 const zz=await preset("zero-student","zero-student","A",{width:390,height:844});assert.equal(zz.x.summary.fidelity.percent,100);assert.equal(zz.x.summary.student.percent,null);
 assert.equal(await zz.p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 console.log("PASS integrated: independent missing outcomes on existing observer layout, including phone-sized viewport");
 const m=await observerPage("manual");
 const target=i=>m.locator("#fidelity-list article").nth(i);
 const time=async n=>{await m.locator("#v2-replay-time").fill(String(n));await click(m,"v2-set-time");};
 await click(m,"target-occurred");await click(m,"not-observed-toggle");await click(m,"v2-advance");await click(m,"not-observed-toggle"); // interval 1 preserves occurrence; interval 2 may be partly unobservable.
 await target(0).getByRole("button",{name:"+ Record opportunity onset",exact:true}).click();
 await time(20);await target(1).getByRole("button",{name:"+ Record opportunity onset",exact:true}).click();
 await time(25);await target(0).getByRole("button",{name:"Implemented as written",exact:true}).click();
 await time(27);await target(1).getByRole("button",{name:"Not implemented as written",exact:true}).click();
 await time(30);await target(1).getByRole("button",{name:"Start unobservable period",exact:true}).click();
 await time(45);await target(1).getByRole("button",{name:"End unobservable period",exact:true}).click();
 await click(m,"v2-end-replay");await click(m,"finish-collection");await m.locator("#review-view").waitFor({state:"visible"});
 await click(m,"submit-observation");assert.match(await m.locator("#review-error").textContent(),/explicit review/);
 for(const c of await m.locator("#review-fidelity-list input[type=checkbox]").all())await c.check();
 await click(m,"submit-observation");await m.locator("#submitted-view").waitFor({state:"visible"});const mx=await own(m);
 assert.equal(mx.summary.fidelity.percent,50);assert.equal(mx.record.events[0].anchor_seconds,15);assert.equal(mx.record.events[0].scored_seconds,25);assert.equal(mx.record.events[1].anchor_seconds,20);
 assert.equal(mx.record.unobservable_windows.length,1);assert.equal(mx.record.interval_scores[0],"occurred");assert.equal(mx.record.interval_scores[1],"not_observed");
 assert.equal(mx.summary.student.observed,1);
 console.log("PASS integrated: real portal controls, separate anchors, explicit review, unobservable period, preserved observed occurrence");
 const admin=await pageFor("/research-admin/");
 await admin.locator("#v2-admin-records table").first().waitFor();
 assert.match(await admin.locator("#v2-admin-status").textContent(),/5 independently submitted/);
 assert.match(await admin.locator("#v2-admin-records").textContent(),/Not calculable/);
 await admin.locator("#v2-pair-session").selectOption("fictional-portal-pair");await click(admin,"v2-admin-compare");assert.match(await admin.locator("#v2-admin-status").textContent(),/Confirm shared start/);
 await admin.locator("#v2-pair-start").check();await admin.locator("#v2-pair-observability").check();await click(admin,"v2-admin-compare");
 assert.match(await admin.locator("#v2-admin-comparison").textContent(),/57\.1%/);assert.match(await admin.locator("#v2-admin-comparison").textContent(),/87\.0%/);
 console.log("PASS integrated: Research Admin reconciles stored independent records and computes provisional IOA");
 const dlPromise=admin.waitForEvent("download");await click(admin,"v2-admin-download");const dl=await dlPromise;
 assert.equal(dl.suggestedFilename(),"MR-measurement-v2-FICTIONAL-QA.zip");const bytes=await readFile(await dl.path());
 const files={};let at=0;while(bytes.readUInt32LE(at)===0x04034b50){const size=bytes.readUInt32LE(at+18),nameLen=bytes.readUInt16LE(at+26),extraLen=bytes.readUInt16LE(at+28),name=bytes.subarray(at+30,at+30+nameLen).toString(),start=at+30+nameLen+extraLen;files[name]=bytes.subarray(start,start+size).toString();at=start+size;}
 const manifest=JSON.parse(files["manifest.json"]);assert.equal(manifest.qa_only,true);assert.equal(manifest.official_outcome,false);assert.equal(manifest.records,5);assert.equal(manifest.primary_outcomes,4);assert.equal(manifest.provisional_pairs,1);
 assert.equal(files["measurement_v2_primary_outcomes.csv"].trimEnd().split("\r\n").length,5);
 assert.equal(files["measurement_v2_student_intervals.csv"].trimEnd().split("\r\n").length,601);
 assert.match(files["measurement_v2_primary_outcomes.csv"],/no_opportunities/);
 assert.match(files["measurement_v2_primary_outcomes.csv"],/no_observed_intervals/);
 assert.match(files["measurement_v2_provisional_ioa.csv"],/57\.142857/);
 assert.match(files["measurement_v2_provisional_ioa.csv"],/86\.956521/);
 assert.doesNotMatch(Object.values(files).join("\n"),/fictional-portal-|fictional-break|fictional-pre|Honor appropriate break requests|Fictional response unobservable|Fictional occurrence not observable/);
 console.log("PASS integrated: actual coded ZIP, primary-only outcomes, full intervals, audit pairings, blanks and no free-text or raw identifiers");
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log("PASS integrated: no page errors or external requests; normal live SDK never loaded");
}finally{if(browser)await browser.close();await qa.close();}
