// Existing Sam page, local fixture-only read-only SDK. No production request.
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {fileURLToPath,pathToFileURL} from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
const root=fileURLToPath(new URL("../..",import.meta.url));
const targets=["sam-prevent","sam-teach","sam-reinforce","sam-respond"];
const event=(id,seconds,score)=>({event_id:id,target_id:targets[0],elapsed_seconds:seconds,implementation:score,desired_outcome:score==="implemented"?"yes":null});
const make=(side,events)=>({id:"source-"+side,observer_id:"private-"+side,observer_name:"Fictional "+side,attempt:1,submitted_at:"2026-12-08T12:00:00Z",interval_scores:Array(20).fill("did_not_occur"),fidelity_opportunities:events,fidelity_scores:Object.fromEntries(targets.map(t=>[t,t===targets[0]?"not_implemented":"no_opportunity"]))});
const attempts=[make("A",[event("source-a1",10,"implemented"),event("source-a2",20,"not_implemented")]),make("B",[event("source-b1",13,"implemented"),event("source-b2",22,"not_implemented")])];
const allowed=new Set(["/research-admin/sam-calibration-page.js","/research-admin/sam-calibration-v2.mjs","/research-admin/sam-calibration-v2-ui.mjs","/observe/opportunity-analysis.mjs","/observe/observation-model.mjs","/assets/site/site.css","/favicon.png"]);
const server=createServer(async(req,res)=>{
 const p=new URL(req.url,"http://127.0.0.1").pathname;
 try{
 if(p==="/research-admin/sam-calibration.html"){
  let html=await readFile(path.join(root,p),"utf8");
  html=html.replace(/<script src="https:[^>]*><\/script>/g,"").replace('<script type="module" src="/research-admin/sam-calibration-page.js','<script src="/mock-sdk.js"></script><script type="module" src="/research-admin/sam-calibration-page.js');
  res.writeHead(200,{"Content-Type":"text/html"});res.end(html);return;
 }
 if(p==="/mock-sdk.js"){
  res.writeHead(200,{"Content-Type":"text/javascript"});
  res.end("window.__qaCalls=[];window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'fictional-admin'}}}})},from:(table)=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{role:'research_admin',active:true},error:null})})})}),rpc:async(name)=>{window.__qaCalls.push(name);if(name!=='research_admin_sam_calibration_submissions')throw Error('Unexpected RPC');return {data:"+JSON.stringify(attempts)+",error:null}}})};");return;
 }
 if(!allowed.has(p)){res.writeHead(404);res.end();return;}
 const data=await readFile(path.join(root,p));res.writeHead(200,{"Content-Type":p.endsWith(".css")?"text/css":p.endsWith(".png")?"image/png":"text/javascript"});res.end(data);
 }catch{res.writeHead(500);res.end();}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));let browser;
try{
 const origin="http://127.0.0.1:"+server.address().port,{chromium}=await import(pathToFileURL(process.env.MR_PLAYWRIGHT_MODULE).href);
 browser=await chromium.launch({headless:true,executablePath:process.env.MR_CHROME_PATH||undefined});
 const context=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true}),errors=[],external=[];
 await context.route("**/*",r=>{if(new URL(r.request().url()).origin===origin)return r.continue();external.push(r.request().url());return r.abort();});
 const page=await context.newPage();page.on("pageerror",err=>errors.push(err.message));
 await page.goto(origin+"/research-admin/sam-calibration.html");await page.locator("#sam-v2-compare").waitFor({state:"visible"});
 assert.match(await page.locator("#intervals").textContent(),/04:45–04:52/);
 await page.locator("#sam-v2-compare").click();assert.match(await page.locator("#sam-v2-status").textContent(),/Confirm same/);
 for(const key of ["sameVideo","commonStart","independent"])await page.locator("#sam-v2-"+key).check();
 await page.locator("#sam-v2-compare").click();assert.match(await page.locator("#sam-v2-status").textContent(),/Fidelity matching not calculated/);
 await page.locator("#sam-v2-comparableFidelityVisibility").check();await page.locator("#sam-v2-compare").click();
 assert.match(await page.locator("#sam-v2-output").textContent(),/33\.3%/);assert.match(await page.locator("#sam-v2-output").textContent(),/100\.0%/);
 for(const [code,value] of Object.entries({A001:"R1",B001:"R1",A002:"R2",B002:"R3"}))await page.getByLabel("Reference event for "+code,{exact:true}).fill(value);
 await page.locator("#sam-v2-review-reference").click();assert.match(await page.locator("#sam-v2-reference-results").textContent(),/0 unresolved/);
 const dlPromise=page.waitForEvent("download");await page.locator("#sam-v2-download").click();const dl=await dlPromise;
 const raw=await readFile(await dl.path(),"utf8"),p=JSON.parse(raw);assert.equal(p.practice_only,true);assert.equal(p.reference_review.results[1].false_pairs,1);assert.doesNotMatch(raw,/private-|source-|Fictional A/);
 assert.deepEqual(await page.evaluate(()=>window.__qaCalls),["research_admin_sam_calibration_submissions"]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log("PASS Sam existing-page read-only integration: 20 intervals, original RPC, 2/5-second comparison, reference review, coded download, zero external requests");
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
