// Manual administrative checklist. Uses the existing research_tasks RPCs.
 // These optional, study-wide tasks never establish consent, change phase, or grant access.
const prefix='MR_DYAD_CHECKLIST_V1|';
const scopePattern=/^(?:plan:[1-5]:[A-Za-z0-9_-]{1,80}|case:[A-Za-z0-9_-]{1,80})$/;
const itemPattern=/^[a-z][a-z0-9_]{0,60}$/;
export function trackerMarker(scope,item){
 if(!scopePattern.test(scope)||!itemPattern.test(item))throw Error('Invalid checklist item.');
 return prefix+scope+'|'+item;
}
export function isDyadTrackerTask(t){
 if(!t||t.case_id!=null||t.category!=='research_admin'||t.required!==false||t.due_date!=null||typeof t.note!=='string'||!t.note.startsWith(prefix))return false;
 const parts=t.note.slice(prefix.length).split('|');
 return parts.length===2&&scopePattern.test(parts[0])&&itemPattern.test(parts[1]);
}
export function ordinaryResearchTasks(tasks=[]){return tasks.filter(t=>!isDyadTrackerTask(t));}
export function trackerScope(card){return card.prospect?.plan?.scope_key||(card.record?.c?.id?'case:'+card.record.c.id:'');}
export function trackerRows(tasks,scope,key){
 const marker=trackerMarker(scope,key);
 return (tasks||[]).filter(t=>isDyadTrackerTask(t)&&t.note===marker)
 .sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))||String(b.id).localeCompare(String(a.id)));
}
export function savedTrackerCheck(tasks,scope,key){
 const t=trackerRows(tasks,scope,key)[0];
 return t?t.status==='complete':null;
}
async function rpc(client,name,args={}){
 const result=await client.rpc(name,args);
 if(result.error)throw Error(result.error.message||'Unable to save checklist.');
 return result.data;
}
const merge=(rows,row)=>[...rows.filter(t=>t.id!==row.id),row];
export async function saveTrackerCheck(client,{scope,key,title,checked}){
 const marker=trackerMarker(scope,key);
 if(typeof checked!=='boolean')throw Error('Invalid checkbox state.');
 // Validate current plan identity (or current real case) before saving a manual task.
 const prep=await rpc(client,'research_admin_preparation_dashboard');
 if(scope.startsWith('plan:')?!prep?.plan_targets?.some(p=>p.scope_key===scope):!prep?.real_cases?.some(c=>'case:'+c.case_id===scope))throw Error('Dyad changed. Refresh the checklist.');
 const ops=await rpc(client,'research_admin_operations_dashboard');
 if(!Array.isArray(ops?.study_wide_tasks))throw Error('Unable to load saved checkboxes.');
 let tasks=ops.study_wide_tasks,rows=trackerRows(tasks,scope,key);
 if(!rows.length){
  const row=await rpc(client,'research_admin_create_task',{target_case_id:null,target_title:String(title).slice(0,160),target_category:'research_admin',target_due_date:null,target_required:false,target_note:marker});
  if(!row?.id||!isDyadTrackerTask(row)||row.note!==marker)throw Error('Could not confirm checklist save.');
  tasks=merge(tasks,row);rows=[row];
 }
 const status=checked?'complete':'pending';
 // Existing duplicate rows, if any, are reconciled on a subsequent deliberate click.
 for(const row of rows){
  if(row.status===status)continue;
  const updated=await rpc(client,'research_admin_set_task_status',{target_task_id:row.id,target_status:status});
  if(updated?.id!==row.id||updated.status!==status||updated.note!==marker)throw Error('Could not confirm checklist save.');
  tasks=merge(tasks,updated);
 }
 return tasks;
}
