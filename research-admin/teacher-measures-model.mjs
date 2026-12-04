// Teacher measures: source-instrument keys, conservative descriptive scoring and reviewed CSV preparation.
// TSES: Tschannen-Moran & Woolfolk Hoy short form. URP-IR: Chafouleas, Briesch, Neugebauer & Riley-Tillman (2011).
// See investigator's June 18, 2026 instruments and scoring plan. No item text or personally identifying responses.
export const SCORING_VERSION='mr-measures-2026-12-04-v1';
const TSES=[['engagement','Student engagement',[2,3,4,11]],['instruction','Instructional strategies',[5,9,10,12]],['management','Classroom management',[1,6,7,8]]];
const URP=[['acceptability','Acceptability',[1,7,9,11,12,18,21,22,23]],['understanding','Understanding',[4,6,25]],['home_school','Home-school collaboration',[5,15,28]],['feasibility','Feasibility',[3,8,13,17,19,27]],['system_climate','System climate',[10,14,16,20,26]],['system_support','System support',[2,24,29]]];
const WEEKLY=['Ease of access','Manageable within routine','BSP relevance','Help thinking through implementation','Feedback usefulness','Target behavior level (higher = more interfering behavior)','Replacement/desired behavior (higher = more consistent)'];
export const INSTRUMENTS={
 tses_pre:{label:'TSES Pre',count:12,max:9,factors:TSES,reverse:[]},
 tses_post:{label:'TSES Post',count:12,max:9,factors:TSES,reverse:[]},
 urp_ir:{label:'URP-IR',count:29,max:6,factors:URP,reverse:[9,19]},
 weekly_teacher_report:{label:'Weekly teacher report',count:7,max:5,factors:[],reverse:[],labels:WEEKLY}
};
export function scoreResponse(measure,items){
 const s=INSTRUMENTS[measure];
 if(!s||!Array.isArray(items)||items.length!==s.count||items.some(v=>v!==null&&(!Number.isInteger(v)||v<1||v>s.max)))throw Error('Invalid canonical response');
 const corrected=items.map((v,i)=>v===null?null:s.reverse.includes(i+1)?s.max+1-v:v);
 const answered=items.filter(v=>v!==null).length;
 const scores=s.factors.map(([key,label,numbers])=>{
  const vs=numbers.map(n=>corrected[n-1]),count=vs.filter(v=>v!==null).length;
  return {key,label,answered:count,required:vs.length,mean:count===vs.length?vs.reduce((a,b)=>a+b,0)/vs.length:null};
 });
 return {answered,required:s.count,scores,corrected,version:SCORING_VERSION};
}
export function fieldsFor(measure){
 const spec=INSTRUMENTS[measure];if(!spec)throw Error('Unknown measure');
 return [['participant_code','Coded participant ID'],['source_ref','Opaque response ID'],['response_date','Response date / EndDate'],['finished','Finished (true/false or 1/0)'],...(measure==='weekly_teacher_report'?[['week_number','Intervention week number']]:[]),...Array.from({length:spec.count},(_,i)=>['q'+(i+1),spec.labels?.[i]||('Instrument item '+(i+1)+(spec.reverse.includes(i+1)?' · reverse at scoring, import original value':''))])];
}
// Strict RFC-4180 style parser, including embedded quoted line breaks and escaped quotes.
export function parseCsv(input){
 let str=String(input||'').replace(/^\uFEFF/,'');if(str.length>2500000)throw Error('File exceeds 2.5 million characters; export coded columns in smaller batches.');
 const rows=[];let row=[],field='',state='start';
 const push=()=>{row.push(field);field='';state='start';};
 const line=()=>{push();rows.push(row);row=[];if(rows.length>1500)throw Error('Too many rows; use a smaller coded export.');};
 for(let i=0;i<str.length;i++){
  const ch=str[i];
  if(state==='quoted'){if(ch==='"'){if(str[i+1]==='"'){field+='"';i++;}else state='closed';}else field+=ch;continue;}
  if(state==='closed'&&ch!==','&&ch!=='\r'&&ch!=='\n')throw Error('Invalid character after closing CSV quote.');
  if(ch===','){push();continue;}
  if(ch==='\r'||ch==='\n'){if(ch==='\r'&&str[i+1]==='\n')i++;line();continue;}
  if(ch==='"'){if(state!=='start')throw Error('Unexpected CSV quote.');state='quoted';continue;}
  field+=ch;state='unquoted';
 }
 if(state==='quoted')throw Error('Unclosed CSV quote.');
 if(field!==''||row.length||state!=='start')line();
 while(rows.length&&rows.at(-1).every(x=>x.trim()===''))rows.pop();
 if(rows.length<2||rows[0].length<2||rows[0].length>1000)throw Error('Choose a CSV containing a header and response records.');
 if(rows.some(r=>r.length!==rows[0].length))throw Error('CSV rows have different column counts.');
 return rows;
}
const canon=s=>String(s||'').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
export function suggestedMapping(measure,headers){
 const alias={participant_code:['participantcode','studyid'],source_ref:['responseid','sourceref'],response_date:['enddate','responsedate'],finished:['finished'],week_number:['weeknumber']};
 const proposed={};
 for(const [key] of fieldsFor(measure)){
  // Suggest metadata only; QIDs/order cannot prove original instrument numbering.
  const matches=headers.map((h,i)=>[canon(h),i]).filter(([h])=>(alias[key]||[]).includes(h));
  if(matches.length===1)proposed[key]=matches[0][1];
 }
 return proposed;
}
export function validateMapping(measure,headers,mapping){
 const keys=fieldsFor(measure).map(x=>x[0]);
 if(keys.some(k=>!Number.isInteger(mapping[k])||mapping[k]<0||mapping[k]>=headers.length))throw Error('Map every field and original instrument item explicitly.');
 if(new Set(keys.map(k=>mapping[k])).size!==keys.length)throw Error('Each field requires a different source column.');
 return Object.fromEntries(keys.map(k=>[k,mapping[k]]));
}
export function dateOnly(v){
 const s=String(v??'').trim(),m=s.match(/^(\d{4}-\d{2}-\d{2})(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
 if(!m)return null;const d=new Date(m[1]+'T12:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===m[1]?m[1]:null;
}
export function actualDates(c){
 const p=[...(c?.phase_history||[])].sort((a,b)=>String(a.effective_date).localeCompare(String(b.effective_date))||String(a.recorded_at||'').localeCompare(String(b.recorded_at||''))||String(a.id||'').localeCompare(String(b.id||'')));
 const h=[...new Map(p.map(x=>[x.effective_date,x])).values()];
 const baseline=h.find(x=>x.phase==='baseline')?.effective_date||null,iv=h.find(x=>x.phase==='intervention')?.effective_date||null;
 const end=iv?h.find(x=>x.effective_date>iv&&x.phase!=='intervention')?.effective_date||null:null;
 return {baseline,iv,end};
}
export function timingWarnings(row,c){
 const d=actualDates(c),warnings=[];
 if(row.measure==='tses_pre'){
  if(!d.baseline)warnings.push('Baseline onset not yet documented');
  else if(row.response_date>=d.baseline)warnings.push(row.response_date===d.baseline?'Same-day TSES Pre: verify administration preceded baseline':'TSES Pre date is after baseline onset');
 }else if(['tses_post','urp_ir'].includes(row.measure)){
  if(!d.end||row.response_date<d.end)warnings.push('Post-intervention measure date precedes documented withdrawal/end');
 }else if(row.measure==='weekly_teacher_report'){
  const wk=(c?.weeks||[]).find(w=>w.week_number===row.week_number);
  if(!wk||wk.week_start!==row.week_start)warnings.push('Reporting week no longer matches recorded phase history');
 }
 return warnings;
}
const asFinished=s=>/^(true|1)$/i.test(s)?true:/^(false|0)$/i.test(s)?false:null;
export function previewImport({measure,source,rows,mapping,metadataRows=0,dashboard,today,excluded=new Set()}){
 const spec=INSTRUMENTS[measure],headers=rows[0];if(!spec||!['qualtrics','paper'].includes(source))throw Error('Unknown instrument/source');
 const map=validateMapping(measure,headers,mapping);
 if(![0,1,2].includes(metadataRows))throw Error('Choose the number of metadata rows after the column header.');
 const cases=new Map((dashboard.cases||[]).map(c=>[c.study_id,c])),current=(dashboard.responses||[]).filter(r=>r.is_current);
 const output=[],seen=new Set(),refs=new Set();
 for(let i=1+metadataRows;i<rows.length;i++){
  if(excluded.has(i)||rows[i].every(v=>!v.trim()))continue;
  const read=k=>String(rows[i][map[k]]??'').trim(),errors=[],code=read('participant_code'),c=cases.get(code),ref=read('source_ref'),date=dateOnly(read('response_date')),finished=asFinished(read('finished'));
  if(!c)errors.push('Unrecognized or excluded study code');
  if(!(source==='qualtrics'?/^R_[A-Za-z0-9_-]{3,100}$/:/^PAPER_[A-Za-z0-9_-]{3,100}$/).test(ref))errors.push('Invalid coded response reference');
  if(!date||date<'2026-01-01'||date>today)errors.push('Invalid or future response date');
  if(finished===null)errors.push('Explicit Finished value required');
  const number=measure==='weekly_teacher_report'&&/^[1-9][0-9]?$/.test(read('week_number'))?Number(read('week_number')):null;
  const week=measure==='weekly_teacher_report'?c?.weeks?.find(w=>w.week_number===number):null;
  if(measure==='weekly_teacher_report'&&(!week||!date||date<week.week_start))errors.push('Intervention week does not match actual phase history');
  const items=Array.from({length:spec.count},(_,j)=>{
   const raw=read('q'+(j+1));if(raw==='')return null;
   if(!/^[1-9]$/.test(raw)||Number(raw)>spec.max){errors.push('Item '+(j+1)+' must be 1–'+spec.max+' or blank');return null;}
   return Number(raw);
  });
  const key=c?c.case_id+'|'+(week?.week_start||'single'):null;
  if(key&&seen.has(key))errors.push('Multiple rows for same measure occasion; exclude duplicates or review the intended response');
  if(key)seen.add(key);
  if(ref&&refs.has(ref))errors.push('Duplicate source reference in this batch');if(ref)refs.add(ref);
  const prior=c?current.find(r=>r.case_id===c.case_id&&r.measure===measure&&(r.week_start||null)===(week?.week_start||null)):null;
  const same=prior&&prior.source_kind===source&&prior.source_ref===ref&&prior.response_date===date&&prior.finished===finished&&JSON.stringify(prior.items)===JSON.stringify(items)&&(prior.week_number||null)===number;
  const row={participant_code:code,source_ref:ref,response_date:date,finished,week_number:number,items,expected_prior_id:prior?.id||null};
  output.push({index:i,row,valid:errors.length===0,errors,study_id:c?.study_id||null,answered:items.filter(v=>v!==null).length,prior,kind:prior?same?'unchanged':'revision':'new',warnings:c&&date?timingWarnings({...row,measure,week_start:week?.week_start||null},c):[]});
 }
 return output;
}
export function reconciliationRows(dashboard){
 const responses=(dashboard.responses||[]).filter(r=>r.is_current);
 return (dashboard.cases||[]).flatMap(c=>{
  const dates=actualDates(c),measureRows=['tses_pre','tses_post','urp_ir','teacher_interview'].map(measure=>{
   const admin=(c.measures||[]).find(m=>m.measure_key===measure);
   const response=responses.find(r=>r.case_id===c.case_id&&r.measure===measure);
   const due=measure==='tses_pre'||!!dates.end;
   return {c,measure,occasion:INSTRUMENTS[measure]?.label||'Teacher interview',admin:admin?.status||'pending',completedOn:admin?.completed_on||null,response,due,externalOnly:measure==='teacher_interview',warnings:response?timingWarnings(response,c):[]};
  });
  const weekly=(c.weeks||[]).map(w=>{
   const response=responses.find(r=>r.case_id===c.case_id&&r.measure==='weekly_teacher_report'&&r.week_start===w.week_start);
   return {c,measure:'weekly_teacher_report',occasion:'Weekly report '+w.week_number+' · '+w.week_start,admin:w.completed_at?'complete':w.link_issued_at?'link issued':'pending',response,due:!!w.completed_at,externalOnly:false,warnings:response?timingWarnings(response,c):[]};
  });
  // Keep current responses whose stored reporting week no longer resolves after a phase correction.
  const orphaned=responses.filter(r=>r.case_id===c.case_id&&r.measure==='weekly_teacher_report'&&!(c.weeks||[]).some(w=>w.week_start===r.week_start));
  return [...measureRows,...weekly,...orphaned.map(r=>({c,measure:r.measure,occasion:'Stored weekly report · '+r.week_start,admin:'week needs review',response:r,due:true,warnings:timingWarnings(r,c)}))];
 });
}
export function changeScores(c,dashboard){
 const rows=(dashboard.responses||[]).filter(r=>r.case_id===c.case_id&&r.is_current);
 const pre=rows.find(r=>r.measure==='tses_pre'),post=rows.find(r=>r.measure==='tses_post');
 if(!pre||!post)return [];
 const p=scoreResponse(pre.measure,pre.items),q=scoreResponse(post.measure,post.items);
 return p.scores.map((s,i)=>({label:s.label,pre:s.mean,post:q.scores[i].mean,change:s.mean!==null&&q.scores[i].mean!==null?q.scores[i].mean-s.mean:null}));
}
export function numericExports(dashboard,includeArchived=true){
 const cases=new Map((dashboard.cases||[]).filter(c=>includeArchived||!c.archived).map(c=>[c.case_id,c]));
 const responses=(dashboard.responses||[]).filter(r=>r.is_current&&cases.has(r.case_id));
 const items=[['study_id','measure','response_date','week_number','week_start','finished','revision_number','item_number','original_value','scored_value','scoring_version','archived']];
 const scores=[['study_id','measure','response_date','week_number','week_start','finished','revision_number','factor','answered','required','mean','scoring_version','archived']];
 for(const r of responses){
  const s=scoreResponse(r.measure,r.items),base=[cases.get(r.case_id).study_id,r.measure,r.response_date,r.week_number??'',r.week_start??'',r.finished,r.revision_number];
  r.items.forEach((v,i)=>items.push([...base,i+1,v??'',s.corrected[i]??'',s.version,cases.get(r.case_id).archived]));
  s.scores.forEach(f=>scores.push([...base,f.key,f.answered,f.required,f.mean??'',s.version,cases.get(r.case_id).archived]));
 }
 return {items,scores};
}
export const csvText=rows=>rows.map(row=>row.map(v=>{let s=String(v??'');if(/^[\s\uFEFF]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}).join(',')).join('\r\n')+'\r\n';
