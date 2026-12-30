// Server-side projection and capability service for one frozen first-mission review.
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const HASH = /^[0-9a-f]{64}$/;
const TITLES = Object.freeze({bip:'BIP at a Glance',functionForest:'Function Forest',prevention:'Prevention Palace',replacement:'Replacement Reservoir',reinforcement:'Reinforcement Ridge',errorCorrection:'Error Correction Canyon',library:'BSP Library',coaching:'Coaching Cottage',fidelity:'Fidelity Fortress'});
const SCENES = ['d1_start', ...[2,3,4,5].flatMap(n => ['supported','wobbly','escalated'].map(s=>`d${n}_${s}`))];
const ENDINGS = ['STRONG','MIXED','FRAGILE'];
export const RESPONSE_HEADERS = Object.freeze({'Cache-Control':'no-store','Pragma':'no-cache','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff'});
export class ReviewError extends Error { constructor(code,status=400){super(code);this.code=code;this.status=status;} }
const fail = (code,status) => {throw new ReviewError(code,status);};
const obj = v => v && typeof v==='object' && !Array.isArray(v);
const copy = v => JSON.parse(JSON.stringify(v));
const str = (v,max=6000) => {if(typeof v!=='string'||!v.trim()||v.length>max)fail('invalid_snapshot');return v;};
const uuid = v => {if(typeof v!=='string'||!UUID.test(v))fail('invalid_scope');return v;};
const strictKeys = (value,keys) => {if(!obj(value)||Object.keys(value).some(k=>!keys.includes(k)))fail('invalid_request');};
function stable(value){return JSON.stringify(value,(key,v)=>obj(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);}
export const digest = value => createHash('sha256').update(stable(value),'utf8').digest('hex');
export const tokenHash = raw => createHash('sha256').update(raw,'utf8').digest('hex');

function scope(input){
 strictKeys(input,['caseId','missionRevisionId','setupRevisionId','resourceRevisionId']);
 return {caseId:uuid(input.caseId),missionRevisionId:uuid(input.missionRevisionId),setupRevisionId:uuid(input.setupRevisionId),resourceRevisionId:uuid(input.resourceRevisionId)};
}
function resourceBlock(b){
 if(!obj(b))fail('invalid_snapshot');
 if(['paragraph','heading'].includes(b.type))return {type:b.type,text:str(b.text)};
 if(b.type==='list'&&Array.isArray(b.items)&&b.items.length>0&&b.items.length<=50)return {type:b.type,items:b.items.map(x=>str(x))};
 if(b.type==='definitionList'&&Array.isArray(b.items)&&b.items.length>0&&b.items.length<=50)return {type:b.type,items:b.items.map(x=>({term:str(x.term,250),definition:str(x.definition)}))};
 if(b.type==='callout')return {type:b.type,label:str(b.label,250),text:str(b.text)};
 fail('invalid_snapshot');
}
function missionView(m){
 if(!obj(m)||m.start!=='d1_start'||m.expectedSteps!==5||!obj(m.steps)||Object.keys(m.steps).length!==13||!SCENES.every(s=>obj(m.steps[s])))fail('invalid_mission');
 const steps={};
 for(const sid of SCENES){
  const scene=m.steps[sid],depth=Number(sid[1]);
  if(!obj(scene.choices)||Object.keys(scene.choices).sort().join('')!=='ABC')fail('invalid_mission');
  const choices={};
  for(const [letter,points] of [['A',10],['B',5],['C',0]]){
   const c=scene.choices[letter];if(!obj(c)||c.score!==points)fail('invalid_mission');
   choices[letter]={text:str(c.text,2000),score:points,consequence:str(c.consequence,3000),wizard:str(c.wizard,1200),feedback:str(c.feedback,4000)};
   if(depth<5){if(!SCENES.includes(c.next)||Number(c.next[1])!==depth+1||Object.hasOwn(c,'ending'))fail('invalid_mission');choices[letter].next=c.next;}
   else {if(c.next!==null||!ENDINGS.includes(c.ending))fail('invalid_mission');choices[letter].next=null;choices[letter].ending=c.ending;}
  }
  steps[sid]={text:str(scene.text),hint:str(scene.hint,2000),choices};
  if(scene.title!==undefined)steps[sid].title=str(scene.title,250);
 }
 if(!obj(m.endings)||Object.keys(m.endings).sort().join(',')!==[...ENDINGS].sort().join(','))fail('invalid_mission');
 const endings=Object.fromEntries(ENDINGS.map(k=>[k,{summary:str(m.endings[k].summary,2000),text:str(m.endings[k].text),wizard:str(m.endings[k].wizard,1200)}]));
 const reached=new Set(),reachedScenes=new Set();let routes=0;const walk=sid=>{reachedScenes.add(sid);for(const c of Object.values(steps[sid].choices)){if(c.next)walk(c.next);else {reached.add(c.ending);routes++;}}};walk('d1_start');
 if(routes!==243||reached.size!==3||reachedScenes.size!==13)fail('invalid_mission');
 return {id:'COACH_REVIEW_DAILY_01',title:str(m.title,250),routine:str(m.routine,1000),focus:str(m.focus,1500),start:'d1_start',expectedSteps:5,steps,endings};
}

// Takes server-loaded exact immutable revisions, never a client-supplied mission.
// Allowlisting removes known metadata/identity fields; free text still needs a
// separate researcher privacy review. This is pseudonymization, not anonymity.
export function projectSnapshot(source,requested){
 const s=scope(requested);
 if(!obj(source)||source.case?.id!==s.caseId)fail('scope_mismatch',409);
 for(const [key,revision] of [['mission',s.missionRevisionId],['setup',s.setupRevisionId],['resources',s.resourceRevisionId]]){
  if(source[key]?.case_id!==s.caseId||source[key]?.revision_id!==revision)fail('scope_mismatch',409);
 }
 if(source.mission.mission_type!=='daily'||source.mission.slot_number!==1)fail('scope_mismatch',409);
 return projectPlayable(source.resources.resources,source.setup.setup?.bipBriefing,source.case.student_alias,source.mission.mission);
}

// Shared allowlist for a single coach-only play session. Callers authorize revisions first.
export function projectPlayable(r,briefing,alias,mission){
 if(r?.schemaVersion!==1||!obj(r.sections))fail('invalid_snapshot');
 const sections=Object.fromEntries(Object.entries(TITLES).map(([key,title])=>{
  const section=r.sections[key];if(section?.title!==title||!Array.isArray(section.blocks)||!section.blocks.length||section.blocks.length>30)fail('invalid_snapshot');
  return [key,{title,blocks:section.blocks.map(resourceBlock)}];
 }));
 return {
  schemaVersion:1,
  config:{displayName:'Mission: Reinforceable',classroomLabel:'Coach Review',studentAlias:str(alias,50),bipBriefing:str(briefing,6000),defaultHearts:5,missionSteps:5,shuffleChoices:true},
  resources:{schemaVersion:1,sections},
  daily_missions:[missionView(mission)],wildcard_missions:[],crisis_missions:[],version:null
 };
}

// The repository checks exact latest source revisions at preparation and issue.
// Its atomic insert also rechecks source revisions before creating the share.
// Review reads use only the immutable projection, never live case records.
export function createReviewService({repository,authorizeAdmin,origin,clock=()=>new Date(),entropy=n=>randomBytes(n),makeId=()=>randomUUID()}){
 if(!repository||typeof authorizeAdmin!=='function')throw new Error('Server-only dependencies required');
 const site=new URL(origin);if(site.protocol!=='https:'||site.username||site.password||site.pathname!=='/'||site.search||site.hash)throw new Error('HTTPS origin required');
 async function admin(auth){const a=await authorizeAdmin(auth);if(!a||!UUID.test(a.id)||a.active!==true||a.role!=='research_admin')fail('admin_required',403);return a;}
 async function prepareInternal(requested){const selected=scope(requested);const source=await repository.readExactRevisions(selected);const snapshot=projectSnapshot(source,selected);return {selected,snapshot,snapshotHash:digest(snapshot)};}
 return Object.freeze({
  async prepare(authorization,requested){await admin(authorization);const p=await prepareInternal(requested);return {snapshot:p.snapshot,snapshotHash:p.snapshotHash,scope:p.selected,notice:'Review exactly this reduced snapshot. Free text may still identify a student. This action does not share it.'};},
  async issue(authorization,input){
   const actor=await admin(authorization);strictKeys(input,['scope','snapshotHash','ttlDays','sharingConfirmed']);
   if(input.sharingConfirmed!==true||!HASH.test(input.snapshotHash||''))fail('review_confirmation_required',409);
   const days=input.ttlDays??14;if(!Number.isInteger(days)||days<1||days>30)fail('invalid_expiration');
   const prepared=await prepareInternal(input.scope);if(prepared.snapshotHash!==input.snapshotHash)fail('review_changed',409);
   const now=clock();if(!(now instanceof Date)||!Number.isFinite(now.getTime()))throw new Error('Invalid clock');
   const bytes=entropy(32);if(!Buffer.isBuffer(bytes)||bytes.length!==32)throw new Error('Invalid entropy');
   const raw=bytes.toString('base64url');const id=uuid(makeId());
   const row={id,token_hash:tokenHash(raw),scope:prepared.selected,snapshot_hash:prepared.snapshotHash,snapshot:copy(prepared.snapshot),created_at:now.toISOString(),expires_at:new Date(now.getTime()+days*86400000).toISOString(),revoked_at:null,created_by:actor.id};
   // The repository must atomically insert the row and its audit record. It
   // must enforce unique token_hash and immutable snapshot/scope columns.
   await repository.insertShareAndAudit(row);
   return {id,url:`${site.origin}/coach-review/#token=${raw}`,expiresAt:row.expires_at,snapshotHash:row.snapshot_hash,notice:'Anyone holding this link can view this review snapshot until it expires or is revoked. It does not identify the viewer.'};
  },
  async read(input){
   if(!obj(input)||Object.keys(input).length!==1||!Object.hasOwn(input,'token')||typeof input.token!=='string'||!TOKEN.test(input.token))fail('review_unavailable',404);
   const row=await repository.findByTokenHash(tokenHash(input.token));
   const now=clock().getTime();const expires=Date.parse(row?.expires_at);const created=Date.parse(row?.created_at);
   if(!row||row.revoked_at||!Number.isFinite(now)||!Number.isFinite(expires)||!Number.isFinite(created)||created>now||expires<=now||expires<=created||expires-created>30*86400000)fail('review_unavailable',404);
   if(!HASH.test(row.snapshot_hash||'')||digest(row.snapshot)!==row.snapshot_hash)fail('review_unavailable',404);
   // No latest-workspace query, case parameter, participant session or study
   // event is accepted. Only the already frozen minimal snapshot is returned.
   return {headers:RESPONSE_HEADERS,body:{reviewId:row.id,expiresAt:row.expires_at,snapshotHash:row.snapshot_hash,notice:'Coach review only. Your play does not count as teacher participation or study data.',snapshot:copy(row.snapshot)}};
  },
  async revoke(authorization,id){const actor=await admin(authorization);uuid(id);await repository.revokeShareAndAudit(id,clock().toISOString(),actor.id);return {revoked:true};},
  async list(authorization,caseId){await admin(authorization);uuid(caseId);return {reviews:await repository.listShares(caseId)};}
 });
}
