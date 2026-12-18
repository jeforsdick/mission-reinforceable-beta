'use strict';
const {authorized}=require('../server/teacher-reminder-service');
const labels={started:'Training started',repeat:'Kai needs review',feedback:'Feedback submitted',questions:'Question form submitted',complete:'Online training passed'};
const score=(f,b)=>'Fidelity '+f+'%, student behavior '+b+'%';
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');
 const env=process.env;
 const interactive=req.method==='POST';
 if(interactive){
  if(!req.headers.authorization?.startsWith('Bearer '))return res.status(401).end();
  const check=await fetch(env.SUPABASE_URL+'/rest/v1/rpc/mr_training_mail_due',{method:'POST',headers:{apikey:'sb_publishable_Mp2ASOgrx0Yx8Bp-Fz3AAg_V5Gl0I4W',Authorization:req.headers.authorization,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(5000)});
  if(!check.ok||await check.json()!==true)return res.status(204).end();
 }else if(req.method!=='GET'||!authorized(req.headers.authorization,env.CRON_SECRET))return res.status(401).end();
 if(env.VERCEL_ENV!=='production'||!env.TEACHER_REMINDER_FROM_EMAIL||!env.RESEND_API_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return res.status(503).end();
 async function rpc(name,args={}){
  const key=env.SUPABASE_SERVICE_ROLE_KEY;
  const r=await fetch(env.SUPABASE_URL+'/rest/v1/rpc/mr_training_mail_'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw Error('training queue unavailable');
  if(name==='pending')return r.json();
 }
 let sent=0,failed=0;
 try{
  for(const e of await rpc('pending')){
   try{
    const body=[e.first_name+' ('+e.code+') • '+labels[e.stage]];
    if(e.stage==='complete')body.push('Nora: '+score(e.nf,e.nb),'Kai: '+score(e.f,e.b),'Review training and field calibration before manual clearance.');
    if(e.stage==='repeat')body.push('Kai: '+score(e.f,e.b),'Review the attempt with the observer before another try.');
    body.push('Open Observer Training Details in Research Admin','https://www.missionreinforceable.com/research-admin/#observer-team');
    const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'mr-training-'+e.event_key},body:JSON.stringify({from:env.TEACHER_REMINDER_FROM_EMAIL,to:['jess.olson@utah.edu'],subject:'Mission: Reinforceable | '+labels[e.stage],text:body.join('\n\n')}),signal:AbortSignal.timeout(5000)});
    if(!r.ok||!(await r.json()).id)throw Error('mail rejected');
    await rpc('ack',{k:e.event_key});sent++;
   }catch{failed++;}
  }
 }catch{failed++;}
 if(interactive)return res.status(204).end();
 return res.status(failed?503:200).json({sent,failed});
};