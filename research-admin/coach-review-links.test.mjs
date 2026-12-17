import test from 'node:test';
import assert from 'node:assert/strict';
import {firstMissionScope,renderReviewContent} from './coach-review-links.mjs';

test('coach preparation selects only saved Daily 1 and its foundation revisions',()=>{
  const workspace={case:{id:'case'},setup_draft:{revision_id:'setup'},resource_draft:{revision_id:'resources'},missions:[{mission_type:'daily',slot_number:2,revision_id:'second'},{mission_type:'daily',slot_number:1,revision_id:'first'},{mission_type:'crisis',slot_number:1,revision_id:'crisis'}]};
  assert.deepEqual(firstMissionScope(workspace),{caseId:'case',missionRevisionId:'first',setupRevisionId:'setup',resourceRevisionId:'resources'});
  assert.throws(()=>firstMissionScope({...workspace,setup_draft:null}),/Save the first daily/);
});
test('review content escapes all authored text rather than executing markup',()=>{
  const attack='<img src=x onerror=alert(1)>';
  const snapshot={config:{studentAlias:attack,bipBriefing:attack},daily_missions:[{title:attack,steps:{start:{text:attack,hint:attack,choices:{A:{score:10,text:attack,consequence:attack,wizard:attack,feedback:attack}}}},endings:{STRONG:{summary:attack,text:attack,wizard:attack}}}],resources:{sections:{bip:{title:attack,blocks:[{type:'paragraph',text:attack},{type:'list',items:[attack]},{type:'definitionList',items:[{term:attack,definition:attack}]},{type:'callout',label:attack,text:attack}]}}}};
  const html=renderReviewContent(snapshot);assert.ok(html.includes('&lt;img'));assert.ok(!html.includes('<img'));assert.ok(!html.includes(attack));
});
