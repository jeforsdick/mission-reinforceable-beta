// Reconcile approved reservations using the existing server-side assignment guard.
 // No writes from observer/researcher-preview views. No implicit solo assignments.
export const isApprovedUnlinked=r=>Boolean(r?.status==='open'&&r.role_plan?.primary_id&&!r.live_slot_id&&!r.superseded_at&&!r.disruption);
const dateOk=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(Date.parse(d+'T12:00:00Z'))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d;
const safeReason=error=>{
 const s=String(error?.message||error||'');
 if(/already (has an official assignment|exists)/i.test(s))return 'Assignment already exists. Review the calendar.';
 if(/phase/i.test(s))return 'Waiting for the correct study phase.';
 if(/consent|eligibility|permission/i.test(s))return 'Complete required participant preparation.';
 if(/TSES/i.test(s))return 'Record TSES Pre.';
 if(/setup|checklist/i.test(s))return 'Finalize measurement setup and fidelity checklist.';
 if(/qualified|clearance|authorized|observer account/i.test(s))return 'Verify observer qualification and access.';
 if(/initials|stagger|identity|matching/i.test(s))return 'Review the dyad identity and assignment.';
 if(/travel|conflict/i.test(s))return 'Review scheduling or travel conflict.';
 if(/confirm.*time/i.test(s))return 'Confirm the observation time.';
 return 'Could not create assignment. Refresh to retry.';
};
export async function reconcileApprovedAssignments(client,rows,{today,active=()=>true}={}){
 const candidates=rows.filter(isApprovedUnlinked).sort((a,b)=>String(a.observation_date).localeCompare(String(b.observation_date))||String(a.planned_start).localeCompare(String(b.planned_start))||String(a.id).localeCompare(String(b.id)));
 const waiting=new Map(),created=[];let attempted=0;
 if(!active()||!candidates.length)return {waiting,created,attempted};
 const now=today;
 const eligible=[];
 for(const row of candidates){
  if(!dateOk(row.observation_date)||row.observation_date<now){waiting.set(row.id,'Past or invalid date. Review the reservation.');continue;}
  if(row.role_plan?.primary_eligible===false||row.role_plan?.secondary_eligible===false){waiting.set(row.id,'Review observer qualification and availability.');continue;}
  if(row.time_confirmed!==true){waiting.set(row.id,'Confirm the observation time.');continue;}
  eligible.push(row);
 }
 if(!eligible.length)return {waiting,created,attempted};
 let data;
 try{
  const result=await client.rpc('research_admin_preparation_dashboard');
  if(!active())return {waiting,created,attempted};
  if(result.error||!Array.isArray(result.data?.real_cases)||!Array.isArray(result.data?.plan_targets))throw Error('Readiness unavailable');
  data=result.data;
 }catch{
  for(const row of eligible)waiting.set(row.id,'Participant readiness unavailable. Refresh to retry.');
  return {waiting,created,attempted};
 }
 const serverToday=dateOk(data.today)?data.today:now;
 for(const row of eligible){
  if(!active())break;
  if(row.observation_date<serverToday){waiting.set(row.id,'Past date. Review the reservation.');continue;}
  const plans=data.plan_targets.filter(p=>Number(p.tier)===Number(row.tier));
  const refs=data.real_cases.filter(c=>Number(c.tier)===Number(row.tier)&&!['withdrawn','complete'].includes(c.current_phase));
  if(plans.length!==1||!row.teacher_initials||plans[0].teacher_initials!==row.teacher_initials||plans[0].school!==row.school){waiting.set(row.id,'Review the planned dyad identity.');continue;}
  if(refs.length===0){waiting.set(row.id,'Waiting for participant enrollment.');continue;}
  if(refs.length!==1||refs[0].teacher_initials!==row.teacher_initials||!refs[0].case_id){waiting.set(row.id,'Review the matching participant record.');continue;}
  const c=refs[0];
  if(c.current_phase!==row.phase){waiting.set(row.id,'Waiting for the '+row.phase+' phase.');continue;}
  if(!active())break;
  attempted++;
  try{
   const result=await client.rpc('research_admin_link_spring_slot',{target_slot_id:row.id,target_case_id:c.case_id,allow_priority_solo:row.role_plan.allow_priority_solo===true});
   if(result.error)throw result.error;
   if(typeof result.data!=='string'||!result.data)throw Error('Assignment was not confirmed');
   created.push({planId:row.id,liveId:result.data});
  }catch(error){waiting.set(row.id,safeReason(error));}
 }
 return {waiting,created,attempted};
}
