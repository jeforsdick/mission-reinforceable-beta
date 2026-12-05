import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PAGES} from './research-workspace-model.mjs';
import {bindResearchWorkspace,renderResearchWorkspace,clearResearchWorkspace,applyResearchPage} from './research-workspace.mjs';

const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const admin=readFileSync(new URL('./admin.js',import.meta.url),'utf8');
const ops=readFileSync(new URL('./operations-ui.mjs',import.meta.url),'utf8');
const schedule=readFileSync(new URL('./schedule-dashboard.js',import.meta.url),'utf8');
const training=readFileSync(new URL('./training-dashboard.js',import.meta.url),'utf8');
const bootstrap=readFileSync(new URL('./spring-planner-bootstrap.mjs',import.meta.url),'utf8');
const source=readFileSync(new URL('./research-workspace.mjs',import.meta.url),'utf8');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(ids).size,ids.length);
assert.ok(html.indexOf('id="rw-mobile-bar"')<html.indexOf('id="home-view"'));
assert.ok(html.indexOf('id="archived-case-list"')<html.indexOf('data-rw-page="calendar"'));
assert.ok(html.indexOf('id="study-case-list"')>html.indexOf('data-rw-page="game-studio"'));
assert.ok(html.indexOf('id="rw-teacher-measures"')>html.indexOf('data-rw-page="teacher-measures"'));
assert.ok(html.indexOf('id="rw-teacher-measures"')<html.indexOf('data-rw-page="data-exports"'));
assert.match(ops,/data-rw-nav="teacher-measures" data-rw-measure-case=/);
assert.match(admin,/researchCases\(state,\{includeArchived:true\}\)\.filter\(item=>item\.archived_at!=null\)/);
assert.match(admin,/const qa=\(state\.testCases\|\|\[\]\)\.filter\(item=>item\.is_test===true\)/);
assert.match(admin,/clearResearchWorkspace\(\)/);
assert.match(schedule,/mr-research-page-activated/);
assert.match(training,/mr-research-admin-refresh/);
assert.match(bootstrap,/event\.detail\?\.page==='calendar'&&\(event\.detail\.first\|\|event\.detail\.changed\)/);
assert.doesNotMatch(source,/renderOverview\(state,cases\);renderParticipants\(state,cases\);renderData/);

// Real workspace renderer in a lightweight DOM fixture. All data are fictional; no live RPCs.
class MockNode {
 constructor(id,tagName='DIV'){this.id=id;this.tagName=tagName;this.innerHTML='';this.textContent='';this.hidden=false;this.open=false;this.dataset={};this.attributes={};this.listeners={};this.scrolled=0;this.focused=0;}
 setAttribute(k,v){this.attributes[k]=v;}
 removeAttribute(k){delete this.attributes[k];}
 addEventListener(k,fn){this.listeners[k]=fn;}
 querySelector(){return null;}
 scrollIntoView(){this.scrolled++;}
 focus(){this.focused++;}
}
const nodes=new Map(ids.map(id=>[id,new MockNode(id)]));
const node=id=>{if(!nodes.has(id))nodes.set(id,new MockNode(id));return nodes.get(id);};
const pageNodes=PAGES.map(p=>{const x=new MockNode('page-'+p.id,'SECTION');x.dataset.rwPage=p.id;return x;});
const navNodes=PAGES.map(p=>{const x=new MockNode('nav-'+p.id,'A');x.dataset.rwNav=p.id;return x;});
const headings=new Map(PAGES.map(p=>[p.id,new MockNode('heading-'+p.id,'H1')]));
const weeklyDisclosure=new MockNode('weekly-disclosure','DETAILS');node('weekly-schedule-section').parentElement=weeklyDisclosure;
node('archived-records-section').tagName='DETAILS';
const docEvents={},winEvents={},calls=[],pageEvents=[],alerts=[];
const doc={title:'',getElementById:id=>node(id),querySelectorAll:q=>q==='[data-rw-page]'?pageNodes:q==='#rw-sidebar [data-rw-nav]'?navNodes:[],querySelector:q=>{const m=q.match(/data-rw-page="([^"]+)"/);return m?headings.get(m[1]):null;},addEventListener:(k,fn)=>{docEvents[k]=fn;}};
const loc={hash:'#overview'};
let confirmLeave=false;
const win={location:loc,history:{pushState:(_a,_b,h)=>{loc.hash=h;},replaceState:(_a,_b,h)=>{loc.hash=h;}},addEventListener:(k,fn)=>{(winEvents[k]??=[]).push(fn);},dispatchEvent:ev=>{if(ev.type==='mr-research-page-activated')pageEvents.push(ev.detail);for(const fn of winEvents[ev.type]||[])fn(ev);},scrollTo:()=>{},confirm:()=>confirmLeave,alert:message=>alerts.push(message)};
const fixtureCase={case_id:'fictional-measure-case',study_id:'MR-FICTIONAL',archived:false,phase_history:[],measures:[],weeks:[]};
const state={operations:{cases:[],study_wide_tasks:[]},intakes:[],testCases:[],observationData:{observers:[]},client:{rpc:async(name)=>{calls.push(name);if(name==='research_admin_preparation_dashboard')return {data:{today:'2026-12-05',plan_targets:[],real_cases:[],events:[]}};if(name==='research_admin_teacher_measures_dashboard')return {data:{cases:[fixtureCase],responses:[]}};if(name==='research_admin_delivery_reliability_dashboard')return {data:{reviewers:[],assignments:[],candidates:[]}};throw Error('Unexpected fixture RPC '+name);}}};
win.__mrResearchAdminState=state;
globalThis.document=doc;globalThis.window=win;globalThis.requestAnimationFrame=fn=>{fn();return 1;};globalThis.CustomEvent=class{constructor(type,options={}){this.type=type;this.detail=options.detail;}};
let homeCalls=0,caseCalls=[];
bindResearchWorkspace({getState:()=>state,goHome:()=>{homeCalls++;node('home-view').hidden=false;renderResearchWorkspace(state);},openCase:(...args)=>caseCalls.push(args)});
const flush=async()=>{for(let i=0;i<35;i++)await Promise.resolve();};
function nav(page,extra={}){const el={dataset:{rwNav:page,...extra}};docEvents.click({target:{closest:q=>q==='[data-rw-nav]'?el:null},preventDefault:()=>{},button:0});}
function openCase(caseId){const el={dataset:{rwCase:caseId,rwTab:'operations',rwStage:'measures'}};docEvents.click({target:{closest:q=>q==='[data-rw-case]'?el:null},preventDefault:()=>{},button:0});}
renderResearchWorkspace(state);await flush();
assert.deepEqual(calls,['research_admin_preparation_dashboard']);
assert.equal(pageNodes.filter(p=>!p.hidden).length,1);
assert.match(node('rw-preparation-glance').innerHTML,/No dyads recorded/);
assert.match(node('rw-integrity-glance').innerHTML,/Open Study Integrity to check protocol and data quality/);
nav('participants');await flush();
assert.equal(calls.length,1);
assert.equal(node('rw-mobile-nav').value,'participants');
nav('archived-records-section');
assert.equal(node('archived-records-section').open,true);
assert.ok(node('archived-records-section').scrolled>0);
nav('weekly-schedule-section');
assert.equal(loc.hash,'#weekly-schedule-section');
assert.equal(weeklyDisclosure.open,true);
assert.ok(node('weekly-schedule-section').scrolled>0);
assert.equal(pageEvents.filter(p=>p.page==='calendar').length,1);
nav('spring-planner-section');
assert.equal(pageEvents.filter(p=>p.page==='calendar').length,1);
nav('teacher-measures',{rwMeasureCase:fixtureCase.case_id});await flush();
assert.equal(calls.filter(n=>n==='research_admin_teacher_measures_dashboard').length,1);
assert.match(node('rw-teacher-measures').innerHTML,/value="fictional-measure-case" selected/);
const measures=node('rw-teacher-measures');
const fileEvent={target:{matches:q=>q==='[data-tm-file]',files:[{size:40,text:async()=>'participant_code,source_ref\nMR-FICTIONAL,R_fixture'}]}};
await measures.onchange(fileEvent);
assert.match(measures.innerHTML,/Match source columns/);
nav('overview');
assert.equal(loc.hash,'#teacher-measures');
openCase('fictional-measure-case');
assert.equal(caseCalls.length,0);
confirmLeave=true;
nav('overview');await flush();
assert.equal(loc.hash,'#overview');
assert.doesNotMatch(measures.innerHTML,/Match source columns/);
nav('teacher-measures');await flush();
assert.equal(calls.filter(n=>n==='research_admin_teacher_measures_dashboard').length,1);
openCase('fictional-measure-case');
assert.deepEqual(caseCalls,[['fictional-measure-case','operations','measures']]);
node('home-view').hidden=true;
node('rw-mobile-nav').listeners.change({target:{value:'calendar'}});
await flush();
assert.equal(homeCalls,1);
assert.equal(loc.hash,'#calendar');
assert.equal(node('home-view').hidden,false);
nav('study-integrity');await flush();
assert.ok(calls.includes('research_admin_delivery_reliability_dashboard'));
assert.match(node('rw-integrity').innerHTML,/Formal classroom IOA/);
const beforeExportCalls=calls.length;
nav('data-exports');await flush();
assert.equal(calls.length,beforeExportCalls,'Export workspace does not eagerly fetch research data');
const exportRoot=node('rw-analysis-package');
assert.match(exportRoot.innerHTML,/Dissertation data package/);
assert.match(exportRoot.innerHTML,/data-ax-capture disabled/);
assert.doesNotMatch(exportRoot.innerHTML,/data-ax-download/);
exportRoot.onchange({target:{matches:q=>q==='[data-ax-storage]',checked:true}});
assert.match(exportRoot.innerHTML,/data-ax-storage checked/);
assert.doesNotMatch(exportRoot.innerHTML,/data-ax-capture disabled/);
const priorToken=measures._tmToken;
clearResearchWorkspace();
assert.equal(exportRoot._axToken,null);
assert.equal(exportRoot._axDiscard,null);
assert.equal(exportRoot.innerHTML,'');
assert.equal(measures._tmToken,null);
assert.equal(measures.innerHTML,'');
assert.equal(node('rw-preparation-board').innerHTML,'');
assert.equal(node('detail').innerHTML,'');
assert.equal(node('weekly-schedule-dashboard').innerHTML,'');
assert.equal(node('rw-preparation-glance').innerHTML,'');
assert.equal(pageNodes.length,9);
console.log('Workspace navigation, lazy loading, deep links, import guard and sign-out cleanup passed.');
