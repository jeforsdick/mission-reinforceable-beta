'use strict';
const { randomInt, randomBytes, createHash } = require('node:crypto');
const { supabaseFetch, authorize } = require('./research-admin-server');
const hash = value => createHash('sha256').update(value).digest('hex');
module.exports = async (req,res) => {
  res.setHeader('Cache-Control','private, no-store');
  const send = (status,body) => res.status(status).json(body);
  if(req.method!=='POST' || !/^application\/json\b/i.test(req.headers['content-type']||'')) return send(405,{});
  const {action,email,code,token,answer}=req.body||{};
  const box=String(email||'').trim().toLowerCase();
  async function rpc(op,proof,fresh=null) {
    const r=await supabaseFetch('/rest/v1/rpc/fidelity_review_exchange',{method:'POST',
      body:JSON.stringify({op,box,proof,fresh,answer:op==='submit'?answer:null})});
    if(!r.ok) throw Error('Review unavailable');
    return r.json();
  }
  try {
    if(action==='game'){
      const {operation,input,practice}=req.body;
      if(!['catalog','play','feedback','inbox'].includes(operation))return send(400,{});
      const actor=practice===true ? (await authorize(req)).id : null;
      if(actor ? operation==='feedback' : (operation==='inbox'||typeof token!=='string'||token.length!==64))return send(401,{});
      const r=await supabaseFetch('/rest/v1/rpc/fidelity_game_review',{method:'POST',
        body:JSON.stringify({operation,actor,proof:actor?null:hash(token),input:input||{}})});
      if(!r.ok)return send(503,{});
      const data=await r.json();
      if(!data)return send(401,{});
      if(data.stale)return send(409,{});
      if(operation!=='play')return send(200,data);
      const {projectPlayable}=await import('./coach-review-core.mjs');
      const snapshot=projectPlayable(data.resources,data.briefing,data.alias,data.mission);
      const mission=snapshot.daily_missions[0];
      mission.id='PREVIEW_'+data.kind+'_'+data.number;
      return send(200,{config:snapshot.config,resources:snapshot.resources,mission,kind:data.kind,number:data.number});
    }
    if(action==='invite'){
      const link=req.body.link;
      if(typeof link!=='string'||!/^[a-f0-9]{64}$/.test(link)||typeof code!=='string'||code.length>64) return send(401,{});
      const key=randomBytes(32).toString('hex');
      const r=await supabaseFetch('/rest/v1/rpc/fidelity_open_link',{method:'POST',
        body:JSON.stringify({link_digest:hash(link),code_digest:hash(code.trim()),new_session:hash(key)})});
      if(!r.ok)return send(503,{});
      const rows=await r.json();
      return rows?.length ? send(200,{token:key,rows}) : send(401,{});
    }
    if(action==='issue'){
      const pin=String(randomInt(10000000,100000000));
      const start=Date.now();
      if(!process.env.RESEND_API_KEY || !process.env.TEACHER_REMINDER_FROM_EMAIL) return send(503,{});
      if(/^[a-z0-9._+-]+@graniteschools\.org$/.test(box) && await rpc('issue',hash(box+':'+pin))){
        const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{
          Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},
          body:JSON.stringify({from:process.env.TEACHER_REMINDER_FROM_EMAIL,to:[box],
            subject:'Your checklist review code',text:'Your Mission: Reinforceable review code is '+pin+'. It expires in 10 minutes. Do not share this code. If you did not request it, ignore this email.'})});
        if(!r.ok) return send(503,{});
      }
      await new Promise(resolve=>setTimeout(resolve,Math.max(0,1100-(Date.now()-start))));
      return send(200,{ok:true});
    }
    if(action==='verify'){
      const key=randomBytes(32).toString('hex');
      if(!/^\d{8}$/.test(String(code))) return send(401,{});
      const rows=await rpc('verify',hash(box+':'+code),hash(key));
      return rows?.length ? send(200,{token:key,rows}) : send(401,{});
    }
    if(!['submit','logout','list'].includes(action)||typeof token!=='string'||token.length!==64) return send(401,{});
    const rows=await rpc(action,hash(token));
    if(!rows) return send(401,{});
    if(rows.stale||rows.invalid) return send(409,rows);
    return send(200,{rows});
  }catch{return send(503,{});}
};