import test from 'node:test';
import assert from 'node:assert/strict';
import { createReviewService, projectSnapshot, digest, tokenHash, ReviewError } from './coach-review-core.mjs';

// Entire fixture is fictional and contains no study case data.
const caseId='11111111-1111-4111-8111-111111111111';
const revisions={caseId,missionRevisionId:'22222222-2222-4222-8222-222222222222',setupRevisionId:'33333333-3333-4333-8333-333333333333',resourceRevisionId:'44444444-4444-4444-8444-444444444444'};
const admin={id:'55555555-5555-4555-8555-555555555555',role:'research_admin',active:true};
const titles={bip:'BIP at a Glance',functionForest:'Function Forest',prevention:'Prevention Palace',replacement:'Replacement Reservoir',reinforcement:'Reinforcement Ridge',errorCorrection:'Error Correction Canyon',library:'BSP Library',coaching:'Coaching Cottage',fidelity:'Fidelity Fortress'};
const clone=v=>JSON.parse(JSON.stringify(v));
function fixture(){
 const ids=['d1_start',...[2,3,4,5].flatMap(n=>['supported','wobbly','escalated'].map(s=>`d${n}_${s}`))];
 const steps=Object.fromEntries(ids.map(id=>[id,{text:'Fictional classroom moment.',hint:'Fictional hint.',privateName:'DO_NOT_EXPORT',meta:{privateNote:'DO_NOT_EXPORT'},choices:Object.fromEntries(['A','B','C'].map((key,i)=>[key,{text:`Fictional teacher choice ${key}.`,score:[10,5,0][i],consequence:'Fictional visible result.',wizard:'Fictional reaction.',feedback:'Fictional score explanation.',meta:{privateNote:'DO_NOT_EXPORT'},next:Number(id[1])<5?`d${Number(id[1])+1}_${['supported','wobbly','escalated'][i]}`:null,...(Number(id[1])===5?{ending:['STRONG','MIXED','FRAGILE'][i]}:{})}]))}]));
 return {case:{id:caseId,student_alias:'Student',student_full_name:'DO_NOT_EXPORT'},mission:{case_id:caseId,revision_id:revisions.missionRevisionId,mission_type:'daily',slot_number:1,mission:{id:'CASE-777_DAILY_01',title:'Fictional review',routine:'Fictional routine',focus:'Fictional focus',start:'d1_start',expectedSteps:5,steps,endings:Object.fromEntries(['STRONG','MIXED','FRAGILE'].map(k=>[k,{summary:'Fictional summary.',text:'Fictional outcome.',wizard:'Fictional ending reaction.'}])),authoringMeta:{privateNote:'DO_NOT_EXPORT'}}},setup:{case_id:caseId,revision_id:revisions.setupRevisionId,setup:{classroomLabel:'DO_NOT_EXPORT',bipBriefing:'Fictional reminder.',teacher_email:'DO_NOT_EXPORT'}},resources:{case_id:caseId,revision_id:revisions.resourceRevisionId,resources:{schemaVersion:1,privateNote:'DO_NOT_EXPORT',sections:Object.fromEntries(Object.entries(titles).map(([k,title])=>[k,{title,blocks:[{type:'paragraph',text:'Fictional plan reminder.',privateNote:'DO_NOT_EXPORT'}]}]))}},raw_intake:{additional_context:'DO_NOT_EXPORT'},participant:{id:'DO_NOT_EXPORT'}};
}
function harness(){
 let source=fixture(),now=new Date('2026-12-12T18:00:00Z');let nextId=0;const rows=new Map(),audits=[];const calls=[];
 const repo={async readExactRevisions(s){calls.push('readExactRevisions');assert.deepEqual(s,revisions);return clone(source);},async insertShareAndAudit(row){calls.push('insertShareAndAudit');assert(![...rows.values()].some(x=>x.token_hash===row.token_hash));rows.set(row.id,clone(row));audits.push({type:'issued',id:row.id});},async findByTokenHash(hash){calls.push('findByTokenHash');return clone([...rows.values()].find(x=>x.token_hash===hash)||null);},async revokeShareAndAudit(id,at,actor){calls.push('revokeShareAndAudit');const r=rows.get(id);if(r)r.revoked_at=at;audits.push({type:'revoked',id,actor});}};
 const service=createReviewService({repository:repo,authorizeAdmin:async auth=>auth==='valid-admin'?admin:null,origin:'https://example.invalid',clock:()=>now,entropy:()=>Buffer.alloc(32,++nextId),makeId:()=>`${String(nextId).padStart(8,'0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`});
 return {service,rows,audits,calls,changeSource:fn=>fn(source),setNow:value=>{now=new Date(value);},async issue(extra={}){const prepared=await service.prepare('valid-admin',revisions);return service.issue('valid-admin',{scope:revisions,snapshotHash:prepared.snapshotHash,sharingConfirmed:true,...extra});}};
}
const raw=issued=>new URLSearchParams(new URL(issued.url).hash.slice(1)).get('token');
const denied=code=>error=>error instanceof ReviewError&&error.code===code;

test('allowlist retains full 13-scene mission and all resources, drops private fields and raw IDs',()=>{
 const v=projectSnapshot(fixture(),revisions),serialized=JSON.stringify(v);
 assert.equal(Object.keys(v.daily_missions[0].steps).length,13);assert.equal(Object.keys(v.resources.sections).length,9);
 assert.equal(v.daily_missions[0].id,'COACH_REVIEW_DAILY_01');assert.equal(v.config.classroomLabel,'Coach Review');
 assert(!serialized.includes('DO_NOT_EXPORT'));assert(!serialized.includes('CASE-777'));assert(!serialized.includes(caseId));assert(!serialized.includes('authoringMeta'));assert(!serialized.includes('raw_intake'));
});
test('each revision must belong to the selected case and exact selected revision',()=>{
 for(const key of ['mission','setup','resources']){const s=fixture();s[key].case_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';assert.throws(()=>projectSnapshot(s,revisions),denied('scope_mismatch'));}
 const s=fixture();s.mission.revision_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';assert.throws(()=>projectSnapshot(s,revisions),denied('scope_mismatch'));
});
test('only Daily 1 is shareable by this service',()=>{for(const change of [s=>s.mission.slot_number=2,s=>s.mission.mission_type='crisis']){const s=fixture();change(s);assert.throws(()=>projectSnapshot(s,revisions),denied('scope_mismatch'));}});
test('invalid structure, missing endings, and malformed resource blocks fail closed',()=>{
 for(const change of [s=>delete s.mission.mission.steps.d3_supported,s=>s.mission.mission.steps.d1_start.choices.A.next='d5_supported',s=>s.mission.mission.steps.d5_escalated.choices.C.ending='BOGUS',s=>s.mission.mission.steps.d2_wobbly.choices.B.score=10,s=>s.resources.resources.sections.bip.blocks[0].type='html']){const s=fixture();change(s);assert.throws(()=>projectSnapshot(s,revisions),ReviewError);}
});
test('all thirteen authored scenes must be reachable, not merely present',()=>{
 const s=fixture();for(const choice of Object.values(s.mission.mission.steps.d1_start.choices))choice.next='d2_supported';
 assert.throws(()=>projectSnapshot(s,revisions),denied('invalid_mission'));
});
test('prepare, issue and revoke require an active research admin',async()=>{const h=harness();await assert.rejects(h.service.prepare('teacher',revisions),denied('admin_required'));await assert.rejects(h.service.issue(null,{}),denied('admin_required'));await assert.rejects(h.service.revoke(null,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),denied('admin_required'));assert.equal(h.calls.length,0);});
test('prepare previews the exact minimized content without creating a share',async()=>{const h=harness();const p=await h.service.prepare('valid-admin',revisions);assert.equal(p.snapshotHash,digest(p.snapshot));assert.equal(h.rows.size,0);assert.equal(h.audits.length,0);});
test('issue requires explicit reviewed digest confirmation and bounded expiration',async()=>{
 const h=harness(),p=await h.service.prepare('valid-admin',revisions);
 for(const bad of [{sharingConfirmed:false},{snapshotHash:'0'.repeat(64)},{ttlDays:0},{ttlDays:31},{ttlDays:1.5},{caseId:'extra-client-scope'}])await assert.rejects(h.service.issue('valid-admin',{scope:revisions,snapshotHash:p.snapshotHash,sharingConfirmed:true,...bad}),ReviewError);
 assert.equal(h.rows.size,0);
});
test('changed display content between review and issue requires a fresh review',async()=>{const h=harness(),p=await h.service.prepare('valid-admin',revisions);h.changeSource(s=>s.setup.setup.bipBriefing='A changed fictional reminder.');await assert.rejects(h.service.issue('valid-admin',{scope:revisions,snapshotHash:p.snapshotHash,sharingConfirmed:true}),denied('review_changed'));assert.equal(h.rows.size,0);});
test('token is 256 bits, held in a fragment, and only a hash is stored',async()=>{const h=harness(),issued=await h.issue(),url=new URL(issued.url),token=raw(issued),row=[...h.rows.values()][0];assert.equal(url.search,'');assert.equal(url.pathname,'/coach-review/');assert.match(token,/^[A-Za-z0-9_-]{43}$/);assert.equal(Buffer.from(token,'base64url').length,32);assert.equal(row.token_hash,tokenHash(token));assert(!JSON.stringify(row).includes(token));assert.equal(h.audits.length,1);});
test('read returns only the frozen snapshot and no identity, auth or actor metadata',async()=>{const h=harness(),issued=await h.issue();const old=[...h.rows.values()][0].snapshot;h.changeSource(s=>s.mission.mission.title='Later authoring title');const r=await h.service.read({token:raw(issued)});assert.deepEqual(r.body.snapshot,old);assert.deepEqual(Object.keys(r.body).sort(),['expiresAt','notice','reviewId','snapshot','snapshotHash']);assert(!JSON.stringify(r.body).includes(admin.id));assert(!JSON.stringify(r.body).includes(caseId));assert.equal(r.headers['Cache-Control'],'no-store');assert.equal(r.headers['Referrer-Policy'],'no-referrer');assert.equal(h.calls.filter(x=>x==='readExactRevisions').length,2);});
test('case/revision/slot overrides cannot be supplied by a reviewer',async()=>{const h=harness(),issued=await h.issue();for(const extra of [{caseId},{slot:2},{missionRevisionId:revisions.missionRevisionId},{returnAll:true}])await assert.rejects(h.service.read({token:raw(issued),...extra}),denied('review_unavailable'));});
test('unknown and malformed tokens fail without revealing case existence',async()=>{const h=harness();for(const token of ['CASE-777','a'.repeat(43),'','a'.repeat(500)])await assert.rejects(h.service.read({token}),denied('review_unavailable'));});
test('expiration boundary and revocation both block subsequent fetches',async()=>{const h=harness(),issued=await h.issue({ttlDays:1});await h.service.read({token:raw(issued)});h.setNow(issued.expiresAt);await assert.rejects(h.service.read({token:raw(issued)}),denied('review_unavailable'));const other=harness(),issued2=await other.issue();await other.service.revoke('valid-admin',issued2.id);await assert.rejects(other.service.read({token:raw(issued2)}),denied('review_unavailable'));});
test('mutated or invalid stored snapshots fail closed',async()=>{for(const mutate of [r=>r.snapshot.daily_missions[0].title='tampered',r=>r.expires_at='invalid',r=>r.created_at='2099-01-01T00:00:00Z',r=>r.snapshot_hash='invalid']){const h=harness(),issued=await h.issue();mutate([...h.rows.values()][0]);await assert.rejects(h.service.read({token:raw(issued)}),denied('review_unavailable'));}});
test('two links are distinct and revoking one does not revoke another',async()=>{const h=harness(),one=await h.issue(),two=await h.issue();assert.notEqual(raw(one),raw(two));await h.service.revoke('valid-admin',one.id);await assert.rejects(h.service.read({token:raw(one)}),denied('review_unavailable'));assert.equal((await h.service.read({token:raw(two)})).body.reviewId,two.id);});
test('review reads are read-only and do not call study data or auth-session methods',async()=>{const h=harness(),issued=await h.issue();const before=h.calls.length;await h.service.read({token:raw(issued)});assert.deepEqual(h.calls.slice(before),['findByTokenHash']);});
test('returned data cannot mutate stored snapshot content',async()=>{const h=harness(),issued=await h.issue();const a=await h.service.read({token:raw(issued)});a.body.snapshot.daily_missions[0].title='local edit';const b=await h.service.read({token:raw(issued)});assert.equal(b.body.snapshot.daily_missions[0].title,'Fictional review');});
test('insecure or non-origin URLs are refused',()=>{for(const origin of ['http://example.invalid','https://name:password@example.invalid','https://example.invalid/path','https://example.invalid?token=x'])assert.throws(()=>createReviewService({repository:{},authorizeAdmin:()=>admin,origin}));});
