// Authenticated Research Admin only. Parse CSV locally; transmit only validated coded numeric fields.
import {INSTRUMENTS,SCORING_VERSION,scoreResponse,fieldsFor,parseCsv,suggestedMapping,previewImport,validateMapping,reconciliationRows,changeScores,numericExports,csvText} from './teacher-measures-model.mjs?v=20261204-measures-1';
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const option=(v,l,selected=false)=>'<option value="'+e(v)+'"'+(selected?' selected':'')+'>'+e(l)+'</option>';
const fmt=v=>v===null||v===undefined?'—':Number(v).toFixed(2);
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
async function rpc(client,name,args={}){const r=await client.rpc(name,args);if(r.error)throw Error(r.error.message||'Teacher measure evidence unavailable');return r.data;}
function download(name,rows){const url=URL.createObjectURL(new Blob([csvText(rows)],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);}
function table(headers,rows){return '<div class="rw-table-scroll"><table class="rw-table"><thead><tr>'+headers.map(h=>'<th>'+e(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
function responseState(r){return !r?'Not imported':r.finished?'Imported · finished':'Imported · partial';}
function responseDetails(r){
 if(!r)return '';
 const spec=INSTRUMENTS[r.measure],s=scoreResponse(r.measure,r.items);
 return '<details class="tm-response-details"><summary>Items &amp; provisional scores · '+s.answered+'/'+s.required+' answered</summary><p class="rw-note">Revision '+e(r.revision_number)+' · '+e(r.response_date)+' · '+e(r.source_kind)+' · '+e(r.source_ref)+'</p>'+
 (s.scores.length?table(['Factor','Answered','Mean'],s.scores.map(f=>[e(f.label),f.answered+'/'+f.required,fmt(f.mean)])):'<p class="rw-note">Weekly ratings remain separate descriptive items; no combined score is calculated.</p>')+
 table(['Original item','Original response','Scored response'],r.items.map((v,i)=>[e(spec.labels?.[i]||'Item '+(i+1)),e(v??'—'),e(s.corrected[i]??'—')]))+'</details>';
}
export function measuresMarkup(dashboard,{filter='all',includeArchived=false}={}){
 const cases=(dashboard.cases||[]).filter(c=>includeArchived||!c.archived);
 const shown=cases.filter(c=>filter==='all'||c.case_id===filter);
 const all=reconciliationRows(dashboard).filter(x=>shown.some(c=>c.case_id===x.c.case_id));
 const responses=(dashboard.responses||[]).filter(r=>r.is_current&&shown.some(c=>c.case_id===r.case_id));
 const missing=all.filter(x=>!x.externalOnly&&x.admin==='complete'&&!x.response).length;
 const mismatch=all.filter(x=>x.response&&(x.warnings.length||x.admin!=='complete'||!x.response.finished||x.completedOn&&x.completedOn!==x.response.response_date)).length;
 const history=(dashboard.responses||[]).filter(r=>shown.some(c=>c.case_id===r.case_id));
 return '<div class="tm-head"><div><h2>Teacher measures reconciliation</h2><p class="rw-note">Administration status, original numeric responses and descriptive scores remain separate. No automatic changes to consent, phases or measure completion.</p></div><button type="button" class="quiet" data-tm-refresh>Refresh</button></div>'+
 '<div class="tm-metrics">'+[['Coded current responses',responses.length],['Completion recorded, response missing',missing],['Responses needing reconciliation',mismatch]].map(([l,v])=>'<div><small>'+e(l)+'</small><strong>'+v+'</strong></div>').join('')+'</div>'+
 '<div class="tm-controls"><label>Participant <select data-tm-case>'+option('all','All records',filter==='all')+cases.map(c=>option(c.case_id,c.study_id+(c.archived?' · Archived':''),filter===c.case_id)).join('')+'</select></label><label class="tm-check"><input type="checkbox" data-tm-archived '+(includeArchived?'checked':'')+'> Include archived real study records</label></div>'+
 '<p class="tm-note">Scoring: TSES short-form factor means (1–9); URP-IR six factor means (1–6), reverse items 9 and 19. Lower system-support scores indicate greater independent implementation ability. No URP overall composite. Weekly ratings are seven separate items. Incomplete factor means are blank under the proposed complete-item convention; skipped items are preserved. Scoring version '+e(SCORING_VERSION)+'.</p>'+
 (all.length?table(['Study code','Measure / occasion','Administration','Coded response','Review'],all.map(x=>[
 e(x.c.study_id)+(x.c.archived?' <small>Archived</small>':''),e(x.occasion),e(x.due===false&&!x.response&&x.admin==='pending'&&x.measure!=='weekly_teacher_report'?'Not due':x.admin)+(x.completedOn?'<small>'+e(x.completedOn)+'</small>':''),
 x.externalOnly?'Qualitative record held separately':e(responseState(x.response))+responseDetails(x.response),
 x.externalOnly?'Review secure interview reference':(x.warnings||[]).map(w=>'<p class="tm-warning">'+e(w)+'</p>').join('')+(x.admin==='complete'&&!x.response?'<p class="tm-warning">Reconcile source response</p>':'')+(x.response&&x.admin!=='complete'?'<p class="tm-warning">Review administration record</p>':'')+(x.response&&!x.response.finished?'<p class="tm-warning">Partial response retained</p>':'')+(x.response&&x.completedOn&&x.completedOn!==x.response.response_date?'<p class="tm-warning">Completion date differs</p>':'')+(x.c.archived?'<p class="rw-note">Archived research record</p>':'<button type="button" class="quiet" data-rw-case="'+e(x.c.case_id)+'" data-rw-tab="operations" data-rw-stage="measures">Open record</button>')
 ])):'<p class="rw-empty">No eligible coded study records. Test cases are not included.</p>')+
 '<details class="tm-history"><summary>TSES descriptive pre/post change</summary><p class="rw-note">Difference = post minus pre. No causal or inferential conclusions are calculated.</p>'+
 (shown.some(c=>changeScores(c,dashboard).length)?table(['Study code','Subscale','Pre','Post','Change'],shown.flatMap(c=>changeScores(c,dashboard).map(s=>[e(c.study_id),e(s.label),fmt(s.pre),fmt(s.post),fmt(s.change)]))):'<p>No paired TSES responses yet.</p>')+'</details>'+
 '<details class="tm-history"><summary>Response revision and import history ('+history.length+')</summary><p class="rw-note">Original revisions are retained; current numeric export excludes superseded records.</p>'+
 (history.length?table(['Study code','Measure','Date','Revision','Status','Provenance'],history.map(r=>[e(r.study_id),e(INSTRUMENTS[r.measure]?.label||r.measure),e(r.response_date),e(r.revision_number),r.is_current?'Current':'Superseded','<details><summary>Import evidence</summary><p>'+e(r.source_kind)+' · '+e(r.source_ref)+'</p><p>'+e(r.recorded_at)+'</p><p>'+e(r.rationale)+'</p><p>Column indexes: '+e(JSON.stringify(r.mapping||{}))+'</p>'+responseDetails(r)+'</details>'])):'<p>No response import history.</p>')+'</details>'+
 '<div class="tm-controls"><button type="button" class="quiet" data-tm-export="items" '+(responses.length?'':'disabled')+'>Export current item responses</button><button type="button" class="quiet" data-tm-export="scores" '+(responses.length?'':'disabled')+'>Export provisional factor scores</button></div><p class="rw-note">Exports follow the participant/archive filter, contain coded numeric responses, and omit source response IDs and identities. Not the final dissertation package.</p>';
}
function importHeader(measure,source,metadataRows){
 return '<div class="tm-head"><div><h3>Import coded numeric responses</h3><p class="rw-note">One instrument per import. Export numeric response values, not labels. Remove names, emails, IP addresses, tokens, and open text before selecting a file. Keep original exports in approved storage.</p></div><button type="button" class="quiet" data-tm-template>Download coded template</button></div>'+
 '<div class="tm-import-controls"><label>Instrument<select data-tm-measure>'+Object.entries(INSTRUMENTS).map(([k,s])=>option(k,s.label,k===measure)).join('')+'</select></label><label>Source<select data-tm-source>'+option('qualtrics','Qualtrics CSV',source==='qualtrics')+option('paper','Coded paper transcription CSV',source==='paper')+'</select></label><label>Metadata rows after header<select data-tm-meta>'+[0,1,2].map(n=>option(n,n===0?'0 · single header':n===2?'2 · typical Qualtrics export':'1',n===metadataRows)).join('')+'</select></label><label>Local coded CSV<input data-tm-file type="file" accept=".csv,text/csv"></label></div><p class="rw-note">The CSV is read in your browser. Only validated mapped numeric responses and coded metadata are submitted. Verify the exported date is the study-local date.</p>';
}
function mappingMarkup(measure,headers,mapping){
 return '<div class="tm-head"><h4>Match source columns to original instrument items</h4><button class="quiet" type="button" data-tm-canonical>Match template columns</button></div><p class="rw-note">Metadata suggestions are only suggestions. Map each numbered item using the actual survey form and recode values, not guessed Qualtrics QIDs.</p><div class="tm-map">'+fieldsFor(measure).map(([key,label])=>'<label>'+e(label)+'<select data-tm-map="'+e(key)+'" required>'+option('','Choose column',mapping[key]===undefined)+headers.map((h,i)=>option(i,(i+1)+': '+h,mapping[key]===i)).join('')+'</select></label>').join('')+'</div><button type="button" class="primary" data-tm-preview>Validate and preview</button>';
}
function previewMarkup(preview,measure,excluded){
 if(!preview)return '';
 const valid=preview.filter(r=>r.valid),invalid=preview.length-valid.length,revisions=valid.filter(r=>r.kind==='revision').length,warnings=valid.filter(r=>r.warnings.length).length;
 return '<div class="tm-head"><h4>Review coded rows</h4><button type="button" class="quiet" data-tm-reset-exclusions>Restore excluded rows ('+excluded.size+')</button></div><p>'+valid.length+' valid · '+invalid+' invalid · '+revisions+' replacement revisions · '+warnings+' timing flags. '+excluded.size+' manually excluded.</p>'+
 (preview.length?table(['CSV row','Study code','Date','Items','Import decision','Review'],preview.map(x=>[String(x.index+1),e(x.study_id||'Unrecognized code'),e(x.row.response_date||'—'),x.answered+'/'+INSTRUMENTS[measure].count,x.valid?e(x.kind+(x.row.finished?'':' · partial')):'Invalid',x.errors.map(v=>'<p class="tm-warning">'+e(v)+'</p>').join('')+x.warnings.map(v=>'<p class="tm-warning">'+e(v)+'</p>').join('')+(x.prior&&x.kind==='revision'?'<details><summary>Compare prior and new item values</summary>'+table(['Item','Prior','New'],x.row.items.map((v,i)=>[String(i+1),e(x.prior.items[i]??'—'),e(v??'—')]))+'</details>':'')+'<button class="quiet" type="button" data-tm-exclude="'+x.index+'">Exclude row</button>'])):'<p>No response rows selected.</p>')+
 '<form class="tm-commit" data-tm-commit><label>Non-identifying import rationale<textarea name="rationale" maxlength="700" required placeholder="Document the verified source/form and review decision."></textarea></label>'+
 '<label class="tm-check"><input name="storage" type="checkbox" required> I verified that coded numeric responses may be stored in this authorized research environment.</label>'+
 '<label class="tm-check"><input name="mapping" type="checkbox" required> I verified the form, numeric recodes, participant IDs, dates, week mapping, response eligibility (no QA/test/preview responses), and the selected rows against the original source. I reviewed all timing and partial-response flags.</label>'+
 (revisions?'<label class="tm-check"><input type="checkbox" name="revision" required> I reviewed the existing and new responses and explicitly authorize the new revisions. Original records will be retained.</label>':'')+
 '<button class="primary" type="submit" '+(invalid||!valid.length||valid.length>500?'disabled':'')+'>Save '+valid.length+' reviewed coded responses</button><p class="rw-note">Incomplete answers stay blank. The proposed scoring convention is provisional until confirmed; saving does not mark a survey complete.</p></form>';
}
export function mountTeacherMeasures(root,state,{onUpdate=()=>{}}={}){
 if(!root)return;
 const token=Symbol();root._tmToken=token;let dashboard=null,busy=false,loadingFile=false,measure='tses_pre',source='qualtrics',metadataRows=2,rows=null,mapping={},preview=null,excluded=new Set(),filter='all',includeArchived=false,message='';
 const active=()=>root._tmToken===token&&window.__mrResearchAdminState===state;
 function applyRequestedCase(){
  const requested=root._tmRequestedCase;if(!requested||!dashboard)return;
  const c=dashboard.cases?.find(x=>x.case_id===requested);
  if(c){filter=c.case_id;if(c.archived)includeArchived=true;}
  root._tmRequestedCase=null;
 }
 root._tmFocusCase=caseId=>{
  if(!active())return;root._tmRequestedCase=caseId;applyRequestedCase();
  const el=root.querySelector('[data-tm-dashboard]');if(dashboard&&el)el.innerHTML=measuresMarkup(dashboard,{filter,includeArchived});
 };
 root._tmCanLeave=()=>{
  if(!active())return true;
  if(busy||loadingFile){window.alert('Finish loading or saving the current import before leaving Teacher Measures.');return false;}
  return !rows||window.confirm('Discard the unsaved CSV import and leave Teacher Measures?');
 };
 root._tmDiscardDraft=()=>{
  if(!active()||busy||loadingFile||!rows)return;
  rows=null;mapping={};preview=null;excluded=new Set();message='Unsaved CSV import discarded.';draw();
 };
 const status=()=>root.querySelector('[data-tm-status]');
 const setMessage=msg=>{message=msg;const el=status();if(el)el.textContent=msg;};
 function draw(){
  if(!active()||!dashboard)return;
  root.innerHTML='<div data-tm-dashboard>'+measuresMarkup(dashboard,{filter,includeArchived})+'</div><section class="tm-import"><div data-tm-status role="status">'+e(message)+'</div>'+importHeader(measure,source,metadataRows)+(rows?'<div data-tm-mapping>'+mappingMarkup(measure,rows[0],mapping)+'</div><div data-tm-preview-area>'+previewMarkup(preview,measure,excluded)+'</div>':'')+'</section>';
 }
 function invalidate(){preview=null;const el=root.querySelector('[data-tm-preview-area]');if(el)el.innerHTML='';}
 function runPreview(){
  try{if(!rows)throw Error('Choose a CSV first.');preview=previewImport({measure,source,rows,mapping,metadataRows,dashboard,today:today(),excluded});setMessage('Review the mapped coded records below.');root.querySelector('[data-tm-preview-area]').innerHTML=previewMarkup(preview,measure,excluded);}
  catch(err){invalidate();setMessage(err.message);}
 }
 async function refresh(){
  if(!active())return;
  root.innerHTML='<p class="rw-note">Loading coded teacher measure records…</p>';
  try{dashboard=await rpc(state.client,'research_admin_teacher_measures_dashboard');if(active()){applyRequestedCase();draw();}}
  catch{if(active())root.innerHTML='<p role="alert">Teacher measure evidence unavailable. No import or scoring determination made.</p><button type="button" class="quiet" data-tm-refresh>Retry</button>';}
 }
 root.onchange=async ev=>{
  if(!active()||busy||loadingFile)return;
  const t=ev.target;
  if(t.matches('[data-tm-case]')){filter=t.value;root.querySelector('[data-tm-dashboard]').innerHTML=measuresMarkup(dashboard,{filter,includeArchived});return;}
  if(t.matches('[data-tm-archived]')){includeArchived=t.checked;filter='all';root.querySelector('[data-tm-dashboard]').innerHTML=measuresMarkup(dashboard,{filter,includeArchived});return;}
  if(t.matches('[data-tm-measure]')){measure=t.value;mapping=rows?suggestedMapping(measure,rows[0]):{};preview=null;excluded=new Set();draw();return;}
  if(t.matches('[data-tm-source]')){source=t.value;invalidate();return;}
  if(t.matches('[data-tm-meta]')){metadataRows=Number(t.value);excluded=new Set();invalidate();return;}
  if(t.matches('[data-tm-map]')){if(t.value==='')delete mapping[t.dataset.tmMap];else mapping[t.dataset.tmMap]=Number(t.value);invalidate();return;}
  if(t.matches('[data-tm-file]')){
   const file=t.files?.[0];if(!file)return;loadingFile=true;
   try{if(file.size>3000000)throw Error('Choose a coded CSV under 3 MB.');const parsed=parseCsv(await file.text());if(!active())return;rows=parsed;mapping=suggestedMapping(measure,rows[0]);preview=null;excluded=new Set();message='CSV loaded locally. Review column mapping and metadata rows.';draw();}
   catch(err){if(active()){rows=null;mapping={};preview=null;excluded=new Set();message=err.message;draw();}}
   finally{loadingFile=false;}
  }
 };
 root.onclick=ev=>{
  if(!active()||busy||loadingFile)return;
  if(ev.target.closest('[data-tm-refresh]')){if(rows&&!window.confirm('Discard the unsaved CSV import and refresh saved responses?'))return;rows=null;mapping={};preview=null;excluded=new Set();void refresh();return;}
  if(ev.target.closest('[data-tm-template]')){
   const headers=fieldsFor(measure).map(([k])=>/^q\d+$/.test(k)?'item_'+k.slice(1):k);
   download('MR-'+measure+'-coded-template.csv',[headers]);return;
  }
  const exp=ev.target.closest('[data-tm-export]');if(exp&&dashboard){const filtered={...dashboard,cases:dashboard.cases.filter(c=>filter==='all'||c.case_id===filter)},data=numericExports(filtered,includeArchived);download('MR-'+exp.dataset.tmExport+'-provisional-'+today()+'.csv',data[exp.dataset.tmExport]);return;}
  if(ev.target.closest('[data-tm-canonical]')){
   for(const [key] of fieldsFor(measure)){const header=/^q\d+$/.test(key)?'item_'+key.slice(1):key;const matches=rows[0].map((h,i)=>h.trim()===header?i:null).filter(i=>i!==null);if(matches.length===1)mapping[key]=matches[0];}
   preview=null;draw();return;
  }
  if(ev.target.closest('[data-tm-preview]')){runPreview();return;}
  const x=ev.target.closest('[data-tm-exclude]');if(x){excluded.add(Number(x.dataset.tmExclude));runPreview();return;}
  if(ev.target.closest('[data-tm-reset-exclusions]')){excluded=new Set();runPreview();}
 };
 root.onsubmit=async ev=>{
  if(!ev.target.matches('[data-tm-commit]'))return;ev.preventDefault();
  if(!active()||busy||!preview?.length||preview.some(r=>!r.valid)||preview.length>500)return;
  const f=new FormData(ev.target);if(!f.has('storage')||!f.has('mapping')||preview.some(r=>r.kind==='revision')&&!f.has('revision'))return;
  if(!window.confirm('Save these reviewed coded responses? No survey completion or phase record will be changed.'))return;
  busy=true;const btn=ev.target.querySelector('[type=submit]');btn.disabled=true;
  try{
   const result=await rpc(state.client,'research_admin_import_teacher_measures',{target_measure:measure,target_source:source,target_mapping:validateMapping(measure,rows[0],mapping),target_rows:preview.map(x=>x.row),target_rationale:f.get('rationale'),storage_confirmed:true,mapping_confirmed:true,allow_revision:f.has('revision')});
   if(!active())return;
   rows=null;mapping={};preview=null;excluded=new Set();message='Saved '+result.inserted+' new, '+result.revised+' revised, '+result.unchanged+' unchanged records. Review administration separately.';await refresh();if(active())onUpdate();
  }catch(err){if(active()){setMessage(err.message);btn.disabled=false;}}finally{busy=false;}
 };
 void refresh();
}
