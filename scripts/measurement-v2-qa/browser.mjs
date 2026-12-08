// Actual browser, fictional data, allowlisted localhost files only.
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
const root=fileURLToPath(new URL("../..",import.meta.url));
const allowed=new Set(["/observer/measurement-qa/","/observer/measurement-qa/index.html","/observer/measurement-qa/collector.mjs","/observer/measurement-qa/fixtures.mjs","/observe/measurement-v2.mjs"]);
const server=createServer(async(req,res)=>{
  const p=new URL(req.url,"http://127.0.0.1").pathname;
  if(!allowed.has(p)){res.writeHead(p==="/favicon.ico"?204:404);res.end();return;}
  try{const file=p.endsWith("/")?p+"index.html":p;const body=await readFile(path.join(root,file));res.writeHead(200,{"Content-Type":file.endsWith(".mjs")?"text/javascript":"text/html","Cache-Control":"no-store"});res.end(body);}
  catch{res.writeHead(500);res.end();}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
let browser;
const captured=[];
try {
  const {chromium}=await import(pathToFileURL(process.env.MR_PLAYWRIGHT_MODULE).href);
  browser=await chromium.launch({headless:true,executablePath:process.env.MR_CHROME_PATH||undefined});
  const origin="http://127.0.0.1:"+server.address().port;
  const context=await browser.newContext({viewport:{width:1280,height:900}});
  const external=[],errors=[];
  await context.route("**/*",route=>{
    if(new URL(route.request().url()).origin===origin)return route.continue();
    external.push(route.request().url());return route.abort();
  });
  const page=await context.newPage();
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin+"/observer/measurement-qa/");
  await page.locator("#targets article").first().waitFor();
  const click=id=>page.locator("#"+id).click();
  const read=async()=>JSON.parse(await page.locator("#raw").textContent());
  const submit=async(name)=>{await click("submit");await page.locator("#submitted").waitFor({state:"visible"});const s=await read();assert.equal(s.status,"fictional_qa_only");captured.push({name,...s});return s;};
  const review=async()=>{for(let i=0;i<2;i++)await page.locator("#targets article").nth(i).locator('input[type=checkbox]').check();};
  const fillRemaining=async()=>{await page.locator("details").filter({has:page.getByText("Fictional replay shortcuts",{exact:true})}).locator("summary").click();await click("fill-absent");};
  const clock=async n=>{await page.locator("#replay-time").fill(String(n));await page.locator("#replay-time").press("Tab");};
  const target=i=>page.locator("#targets article").nth(i);
  await click("submit");
  assert.match(await page.locator("#error").textContent(),/explicit review/);
  assert.equal(await page.locator("#submitted").isVisible(),false);
  console.log("PASS browser: unresolved observations cannot submit");
  await click("mixed");let s=await submit("mixed");assert.equal(s.summary.fidelity.percent,200/3);assert.equal(s.summary.student.observed,119);assert.equal(await page.locator("#submit").isDisabled(),true);
  console.log("PASS browser: mixed scoring and locked submission");
  await click("zero-fidelity");s=await submit("zero-fidelity");assert.equal(s.summary.fidelity.percent,null);assert.equal(s.summary.student.percent,100/120);
  await click("zero-student");s=await submit("zero-student");assert.equal(s.summary.fidelity.percent,100);assert.equal(s.summary.student.percent,null);
  console.log("PASS browser: either outcome can be missing");
  await click("pair");assert.equal(await page.locator("#compare").isDisabled(),true);await submit("pair-A");
  assert.equal(await page.locator("#compare").isDisabled(),true);
  await page.locator("#observer").selectOption("B");await submit("pair-B");
  await click("compare");assert.match(await page.locator("#compare-error").textContent(),/Confirm shared start/);
  await page.locator("#common-start").check();await page.locator("#observability").check();await click("compare");
  await page.locator("#comparison").waitFor({state:"visible"});
  assert.match(await page.locator("#comparison-metrics").textContent(),/57\.1%/);assert.match(await page.locator("#comparison-metrics").textContent(),/87\.0%/);
  console.log("PASS browser: independent paired records and provisional IOA");
  await page.locator("#observer").selectOption("A");await click("blank");
  await clock(40);await target(0).getByRole("button",{name:"+ Record opportunity",exact:true}).click();
  await clock(42);await target(1).getByRole("button",{name:"+ Record opportunity",exact:true}).click();
  await click("submit");assert.match(await page.locator("#error").textContent(),/Resolve all open opportunities/);
  await clock(45);await target(0).getByRole("button",{name:"Implemented",exact:true}).click();
  await clock(48);await target(1).getByRole("button",{name:"Not implemented",exact:true}).click();
  await review();await click("submit");assert.match(await page.locator("#error").textContent(),/120 student intervals/);
  await fillRemaining();s=await submit("manual");
  assert.equal(s.record.events.length,2);assert.equal(s.record.events[0].anchor_seconds,40);assert.equal(s.record.events[0].scored_seconds,45);assert.equal(s.summary.fidelity.percent,50);
  console.log("PASS browser: separate trigger/scoring timestamps and overlapping targets");
  // Phone-sized viewport. Check that the page itself fits; no participant material is used.
  await page.setViewportSize({width:390,height:844});await click("mixed");
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await submit("mobile-mixed");
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  console.log("PASS browser: mobile viewport and submission");
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log("PASS browser: no JS errors or external requests");
  if(process.env.MR_QA_BROWSER_RECORDS)await writeFile(process.env.MR_QA_BROWSER_RECORDS,JSON.stringify(captured));
  await context.close();
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
