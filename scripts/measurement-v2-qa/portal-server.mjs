// Actual observer and Research Admin HTML, isolated PostgreSQL fixture records, explicit role boundaries.
// No production SDK, RPC calls, credentials, or participant data.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import { makeRecord } from "../../observer/measurement-qa/fixtures.mjs";
import { validateObservation } from "../../observe/measurement-v2.mjs";
const root=fileURLToPath(new URL("../..",import.meta.url));
const env={PATH:process.env.PATH,PGHOST:"127.0.0.1",PGPORT:"5432",PGDATABASE:"mr_measurement_qa",PGUSER:"postgres",PGPASSWORD:"fictional-qa-only"};
const sessions={pair:["A","B"],"zero-fidelity":["A"],"zero-student":["A"],manual:["A"]};
function sql(query,vars={}){
 const r=spawnSync("psql",["-X","-qAt","-v","ON_ERROR_STOP=1",...Object.entries(vars).flatMap(([k,v])=>["-v",k+"="+v]),"-f","-"],{env,input:query,encoding:"utf8",maxBuffer:4*1024*1024});
 if(r.error)throw r.error;if(r.status!==0)throw Error("Fictional database rejected request");return r.stdout.trim();
}
const key=s=>"fictional-portal-"+s;
const observer=r=>"fictional-"+r;
function assigned(session,role){return Object.hasOwn(sessions,session)&&sessions[session].includes(role);}
function template(session,role){return {...makeRecord(role),observation_key:key(session)};}
function readOwn(session,role){
 const x=sql("SELECT jsonb_build_object('record',raw_record,'summary',summary) FROM mr_measurement_qa.submissions WHERE observation_key=:'o' AND observer_key=:'u';",{o:key(session),u:observer(role)});
 return x?JSON.parse(x):null;
}
async function readBody(req){const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>300000)throw Error("Payload too large");chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString("utf8"));}
const send=(res,status,data)=>{res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify({qa_only:true,...data}));};
function htmlQa(source){return source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<html\b/,'<html data-measurement-qa="fictional-only"').replace("</head>",'<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data:; font-src \'self\'; connect-src \'self\'; object-src \'none\'; form-action \'none\'; base-uri \'none\'"><style>#v2-replay-controls{margin:0 0 12px}#v2-replay-controls button{margin:4px}#v2-replay-controls input{max-width:130px}#measurement-v2-banner{border:2px solid #9a702c}#v2-admin-records,#v2-admin-comparison{overflow-x:auto}#rw-analysis-package .ax-controls{display:flex;flex-wrap:wrap;gap:8px}#rw-analysis-package select{max-width:100%}.review-opportunity-row select{max-width:100%}.fidelity-response{min-width:0}#v2-status{min-height:1em}</style><script type="module" src="/scripts/measurement-v2-qa/portal-entry.mjs"></script></head>');}
function staticAllowed(p){
 if(p==="/scripts/measurement-v2-qa/portal-entry.mjs")return true;
 if(/^\/(?:observer|observe|research-admin|shared)\/[a-zA-Z0-9_.-]+\.(?:mjs|css)$/.test(p))return true;
 if(p==="/observer/measurement-qa/fixtures.mjs"||p==="/assets/site/site.css"||p==="/favicon.png"||p==="/assets/game/skin-v2/mission-reinforceable-title.png")return true;
 return false;
}
export async function startPortalQa(){
 assert.equal(sql("SELECT current_database();"),"mr_measurement_qa");
 for(const [session,roles] of Object.entries(sessions))for(const role of roles){const r=template(session,role);sql("INSERT INTO mr_measurement_qa.assignments VALUES (:'o',:'u',:'g',:'targets'::jsonb);",{o:r.observation_key,u:r.observer_key,g:r.guide_version,targets:JSON.stringify(r.targets)});}
 const requests=[];
 const server=createServer(async(req,res)=>{
  const u=new URL(req.url,"http://127.0.0.1"),p=u.pathname;
  try{
   if(p.startsWith("/__measurement_v2_qa/")){
    const role=req.headers["x-mr-qa-role"],op=p.split("/").at(-1);requests.push({role,op});
    if(!["A","B","admin"].includes(role))return send(res,403,{error:"Fictional role required"});
    if(op==="assignment"&&req.method==="GET"){
      const session=u.searchParams.get("session");if(!assigned(session,role))return send(res,403,{error:"Not assigned to this fictional session"});
      return send(res,200,{record:template(session,role),submitted:readOwn(session,role)});
    }
    if(op==="submit"&&req.method==="POST"){
      const b=await readBody(req),r=b.record;if(!assigned(b.session,role)||r?.observation_key!==key(b.session)||r?.observer_key!==observer(role))return send(res,403,{error:"Fictional assignment identity mismatch"});
      validateObservation(r);
      sql("INSERT INTO mr_measurement_qa.submissions(observation_key,observer_key,raw_record,summary) VALUES (:'o',:'u',:'r'::jsonb,'{}'::jsonb);",{o:r.observation_key,u:r.observer_key,r:JSON.stringify(r)});
      return send(res,200,{submission:readOwn(b.session,role)});
    }
    if(op==="admin"&&req.method==="GET"){
      if(role!=="admin")return send(res,403,{error:"Fictional research admin role required"});
      const raw=sql("SELECT coalesce(jsonb_agg(jsonb_build_object('record',raw_record,'summary',summary) ORDER BY observation_key,observer_key),'[]'::jsonb) FROM mr_measurement_qa.submissions WHERE observation_key LIKE 'fictional-portal-%';");
      return send(res,200,{submissions:JSON.parse(raw)});
    }
    return send(res,404,{error:"Unknown fictional QA route"});
   }
   if(req.method!=="GET"){res.writeHead(405);res.end();return;}
   if(p==="/observer/"||p==="/research-admin/"){
     const body=htmlQa(await readFile(path.join(root,p,"index.html"),"utf8"));
     res.writeHead(200,{"Content-Type":"text/html","Cache-Control":"no-store"});res.end(body);return;
   }
   if(!staticAllowed(p)){res.writeHead(404);res.end();return;}
   const body=await readFile(path.join(root,p));const type=p.endsWith(".mjs")?"text/javascript":p.endsWith(".css")?"text/css":"image/png";
   res.writeHead(200,{"Content-Type":type,"Cache-Control":"no-store"});res.end(body);
  }catch(e){if(p.startsWith("/__measurement_v2_qa/"))send(res,422,{error:e.message});else{res.writeHead(500);res.end();}}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 return {origin:"http://127.0.0.1:"+server.address().port,requests,close:()=>new Promise(resolve=>server.close(resolve)),readOwn};
}
