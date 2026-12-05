// Browser-only, explicitly requested capture and download. No network upload of the package.
import {captureResearchData} from './analysis-export-sources.mjs?v=20261205-batch3';
import {buildAnalysisPackage,packageZip,DATASETS} from './analysis-export-model.mjs?v=20261205-batch3';
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const count=n=>Number.isInteger(n)?String(n):'—';
const link=(label,destination)=>'<a href="#'+e(destination)+'" class="rw-link" data-rw-nav="'+e(destination)+'">'+e(label)+' ›</a>';
const intro='<div class="ax-head"><div><p class="ax-kicker">CODED RESEARCH SNAPSHOT</p><h2>Dissertation data package</h2><p>Build one ZIP of related CSV tables, all recorded revisions, a manifest, a data dictionary and review flags. Capture fresh records rather than exporting the dashboard cache.</p></div></div><div class="ax-security"><strong>Confidential coded research data</strong><p>Includes all current and archived real study records, including withdrawals. Excludes QA, practice cases, provisional roster-only positions, names, school labels, contact details, authentication information, survey links and free-text source content. The ZIP is not encrypted. Save only to university-approved password-protected research storage.</p></div>';
const sourceTable=sources=>'<div class="rw-table-scroll"><table class="rw-table"><thead><tr><th>Source</th><th>Capture</th><th>Rows</th></tr></thead><tbody>'+sources.map(s=>'<tr><td>'+e(s.source)+'</td><td>'+e(s.status==='loaded'?'Loaded':'Unavailable / inconsistent')+'</td><td>'+e(count(s.rows))+'</td></tr>').join('')+'</tbody></table></div>';
export function exportPackageMarkup(pkg,sources=[],{storage=false,busy=false,message='',failed=false}={}){
 const controls='<div class="ax-controls"><label class="ax-check"><input type="checkbox" data-ax-storage '+(storage?'checked':'')+(busy?' disabled':'')+'> I will save this coded package only in authorized research storage.</label><button type="button" class="primary" data-ax-capture '+(busy||!storage?'disabled':'')+'>'+(busy?'Capturing research records…':pkg?'Capture fresh records':'Review and prepare export')+'</button>'+(busy?'<button type="button" class="quiet" data-ax-cancel>Cancel capture</button>':'')+'</div>';
 const inventory=pkg?'<div class="ax-summary"><div><small>Included real records</small><strong>'+pkg.caseCount+'</strong></div><div><small>CSV files</small><strong>'+pkg.inventory.filter(x=>x.file.endsWith('.csv')).length+'</strong></div><div><small>Review flags</small><strong>'+pkg.flags.length+'</strong></div></div><p class="ax-notice">'+e(pkg.caseCount?'Research snapshot · investigator review required before analysis.':'Schema-only package · no real research records in scope.')+'</p><div class="ax-download"><button type="button" class="primary" data-ax-download '+(!storage||busy?'disabled':'')+'>Download coded ZIP</button><button type="button" class="quiet" data-ax-discard>Clear prepared package</button></div><details open><summary>Data inventory ('+pkg.inventory.length+' tables)</summary><div class="rw-table-scroll"><table class="rw-table"><thead><tr><th>File</th><th>Rows</th><th>Contents</th></tr></thead><tbody>'+pkg.inventory.map(f=>'<tr><td>'+e(f.file)+'</td><td>'+e(count(f.rows))+'</td><td>'+e(f.grain)+'</td></tr>').join('')+'</tbody></table></div></details><details><summary>Review flags ('+pkg.flags.length+')</summary><div class="rw-table-scroll"><table class="rw-table"><thead><tr><th>Coded record</th><th>Review</th><th>Dataset</th></tr></thead><tbody>'+pkg.flags.map(f=>'<tr><td>'+e(f.study_id||'Study-wide')+'</td><td>'+e(f.detail)+'</td><td>'+e(f.dataset||'—')+'</td></tr>').join('')+'</tbody></table></div></details>':'<details><summary>Included dataset structure ('+DATASETS.length+' research tables)</summary><div class="rw-table-scroll"><table class="rw-table"><thead><tr><th>File</th><th>Contents</th></tr></thead><tbody>'+DATASETS.map(s=>'<tr><td>'+e(s.name)+'.csv</td><td>'+e(s.grain)+'</td></tr>').join('')+'</tbody></table></div></details>';
 return intro+controls+'<p class="ax-status" role="status" aria-live="polite">'+e(message)+'</p>'+(failed?'<p class="ax-notice" role="alert">Export blocked: at least one source was unavailable, inconsistent or incomplete. No partial package was prepared. Retry during a quiet data-entry period.</p>':'')+inventory+(sources.length?'<details '+(failed?'open':'')+'><summary>Source capture checks ('+sources.length+')</summary>'+sourceTable(sources)+'</details>':'')+'<div class="ax-external"><h3>Protected originals stay separate</h3><p>The package includes a qualitative occasion index, not interview transcripts, weekly open-ended responses, consent documents, identifying keys, BSP definitions or narrative notes. Check external sources and final inclusion/scoring decisions before dissertation analysis.</p>'+link('Teacher Measures','teacher-measures')+' · '+link('Study Integrity','study-integrity')+'</div>';
}
export function mountAnalysisExport(root,state,{capture=captureResearchData,build=buildAnalysisPackage,zip=packageZip}={}){
 if(!root)return;
 const token=Symbol();root._axToken=token;
 let pkg=null,sources=[],storage=false,busy=false,message='',failed=false,request=0;
 const active=()=>root._axToken===token&&window.__mrResearchAdminState===state;
 const draw=()=>{if(active())root.innerHTML=exportPackageMarkup(pkg,sources,{storage,busy,message,failed});};
 root._axDiscard=()=>{request++;pkg=null;sources=[];storage=false;busy=false;message='';failed=false;};
 root.onchange=ev=>{
  if(!active()||busy||!ev.target.matches('[data-ax-storage]'))return;
  storage=ev.target.checked===true;
  if(!storage){pkg=null;message='Prepared data cleared.';}
  draw();
 };
 root.onclick=async ev=>{
  if(!active())return;
  if(ev.target.closest('[data-ax-cancel]')){request++;pkg=null;busy=false;failed=false;message='Capture canceled. Nothing was saved.';draw();return;}
  if(ev.target.closest('[data-ax-discard]')){root._axDiscard();draw();return;}
  if(ev.target.closest('[data-ax-capture]')){
   if(!storage||busy)return;const current=++request;pkg=null;sources=[];busy=true;failed=false;message='Reading fresh coded records and verifying source counts…';draw();
   const still=()=>active()&&request===current;
   try{
    const result=await capture(state.client,{active:still,onProgress:x=>{if(still()){sources=x;message='Checked '+x.length+' sources…';draw();}}});
    if(!still())return;sources=result.sources||[];
    if(!result.ok){failed=true;message='Required source checks did not pass.';}
    else{pkg=build(result);message=pkg.caseCount?'Capture prepared. Review counts and flags before saving.':'Header-only template prepared; no real study records in scope.';}
   }catch{if(still()){pkg=null;failed=true;message='The capture or package validation failed. No data were downloaded.';}}
   finally{if(still()){busy=false;draw();}}return;
  }
  if(ev.target.closest('[data-ax-download]')){
   if(!storage||busy||!pkg)return;
   if(!window.confirm('Download this confidential coded research snapshot? Save only to authorized password-protected research storage.'))return;
   // Reconfirm active admin permission just before delivering the prepared data.
   const current=++request;busy=true;message='Checking current authorization…';draw();
   const still=()=>active()&&request===current;
   try{
    const permission=await state.client.rpc('is_research_admin');if(!still())return;
    if(permission.error||permission.data!==true){pkg=null;failed=true;message='Current research admin authorization could not be verified.';return;}
    const bytes=zip(pkg);if(!still())return;
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/zip'})),a=document.createElement('a');
    a.href=url;a.download='MR-coded-research-'+pkg.manifest.capture_finished_at.slice(0,10)+'.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
    message='Download requested. Verify the file in your authorized research storage.';
   }catch{if(still())message='Could not create the ZIP. The prepared capture is retained for retry.';}
   finally{if(still()){busy=false;draw();}}
  }
 };
 draw();
}
