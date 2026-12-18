const BASE='https://vyiwwwmcoahwkgiictmc.supabase.co/rest/v1/rpc/';
// Public publishable key; never a secret or service-role key.
const KEY='sb_publishable_Mp2ASOgrx0Yx8Bp-Fz3AAg_V5Gl0I4W';
const $=id=>document.getElementById(id),form=$('interest'),submit=$('submit'),chosen=new Set();
let rows=[],opened=false,pending=false,key=null,lastPayload='';
const monthLabel=v=>new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(v+'-01T12:00:00Z'));
const timeLabel=v=>{const [h,m]=v.split(':').map(Number);return (h%12||12)+':'+String(m).padStart(2,'0')+' '+(h<12?'AM':'PM');};
const dayLabel=v=>new Intl.DateTimeFormat('en-US',{weekday:'long',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(v+'T12:00:00Z'));
const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
async function rpc(name,args={}){
 const r=await fetch(BASE+name,{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(args),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
 if(!r.ok){let msg='Unable to connect. Please try again or contact Jess.';try{const e=await r.json();if(e.code==='22023')msg='Please check the form and selected times.';if(e.code==='55000')msg=e.message;}catch{}throw new Error(msg);}
 return r.json();
}
const nav=el('div');
nav.setAttribute('role','group');
nav.setAttribute('aria-label','Observation months');
nav.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,84px),1fr));gap:6px;width:100%';
$('month').hidden=true;
document.querySelector('label[for="month"]').hidden=true;
$('month').before(nav);
function count(){
 for(const btn of nav.children){
  const m=btn.value, active=m===$('month').value;
  btn.setAttribute('aria-pressed',String(active));
  btn.style.background=active?'#442774':'white';
  btn.style.color=active?'white':'#442774';
  btn.disabled=pending;
  btn.lastChild.textContent=rows.filter(r=>r.date.startsWith(m)&&chosen.has(r.token)).length+' selected';
 }
 $('selected-count').textContent=chosen.size+' selected'; }
function render(){
 const root=$('calendar');root.replaceChildren();count();if(!opened)return;
 const m=$('month').value;if(!m)return;
 const relevant=rows.filter(r=>r.date.startsWith(m)),[year,month]=m.split('-').map(Number),start=(new Date(Date.UTC(year,month-1,1)).getUTCDay()+6)%7,days=new Date(Date.UTC(year,month,0)).getUTCDate(),grid=el('div','calendar-grid');
 for(const name of ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'])grid.append(el('div','weekday',name));
 for(let i=0;i<start;i++)grid.append(el('div','day empty'));
 for(let d=1;d<=days;d++){
   const date=m+'-'+String(d).padStart(2,'0'),windows=relevant.filter(r=>r.date===date),cell=el('div','day'+(!windows.length?' no-slots':''));
   cell.append(el('span','date',dayLabel(date)));
   for(const s of windows){const school=s.school||'School to be confirmed',lab=el('label','slot'),cb=document.createElement('input');cb.type='checkbox';cb.checked=chosen.has(s.token);cb.disabled=pending;cb.setAttribute('aria-label',dayLabel(date)+' '+timeLabel(s.start)+' to '+timeLabel(s.end)+' · '+school);cb.addEventListener('change',()=>{if(cb.checked)chosen.add(s.token);else chosen.delete(s.token);count();});const details=el('span','slot-details');details.append(el('strong','slot-school',school),el('span','slot-time',timeLabel(s.start)+' – '+timeLabel(s.end)));lab.append(cb,details);cell.append(lab);}
   grid.append(cell);
 }root.append(grid);
}
async function load(){
 opened=false;submit.disabled=true;
 try{const data=await rpc('research_volunteer_calendar');opened=data?.open===true;rows=Array.isArray(data?.slots)?data.slots:[];
 const current=new Set(rows.map(x=>x.token));for(const token of chosen)if(!current.has(token))chosen.delete(token);
 const months=[...new Set(rows.map(r=>r.date.slice(0,7)))].sort(),previous=$('month').value;$('month').replaceChildren();
 for(const m of months){const option=el('option','',monthLabel(m));option.value=m;$('month').append(option);}
 nav.replaceChildren();
 for(const m of months){
  const btn=el('button');
  btn.type='button';btn.value=m;
  btn.style.cssText='padding:12px 2px;border-radius:10px;border:2px solid #442774;font-size:14px';
  btn.append(el('strong','',monthLabel(m).split(' ')[0]),el('div'));
  btn.addEventListener('click',()=>{$('month').value=m;render();});
  nav.append(btn);
 }
 if(months.includes(previous))$('month').value=previous;
 $('calendar-controls').hidden=!opened||!months.length;$('calendar-message').textContent=opened?(rows.length?'We need observers '+(months.length>1?'from '+monthLabel(months[0])+' through '+monthLabel(months.at(-1)):'in '+monthLabel(months[0]))+'. Choose each month below to see dates. Your selections carry over as you switch months.':'No observation windows are currently available. You can still express interest.'):'Volunteer recruitment is not currently open. Contact Jess if you have questions.';
 render();submit.disabled=!opened;
 }catch(e){$('calendar-message').textContent='The calendar is temporarily unavailable. Please refresh or contact Jess.';$('calendar-controls').hidden=true;$('calendar').replaceChildren();}
}
$('month').addEventListener('change',render);$('clear').addEventListener('click',()=>{if(!pending){chosen.clear();render();}});
form.addEventListener('submit',async e=>{
 e.preventDefault();if(pending||!opened||!form.reportValidity())return;
 const fd=new FormData(form),payload={p_name:String(fd.get('full_name')).trim(),p_email:String(fd.get('email')).trim(),p_program:String(fd.get('program')),p_tokens:[...chosen].sort(),p_contact_consent:fd.get('consent')==='on',p_website:String(fd.get('website')||'')};
 const serial=JSON.stringify(payload);if(serial!==lastPayload){key=crypto.randomUUID();lastPayload=serial;}
 pending=true;submit.disabled=true;render();const status=$('form-status');status.hidden=false;status.textContent='Submitting…';
 try{const r=await rpc('research_volunteer_submit',{p_key:key,...payload});if(r?.accepted!==true)throw new Error('Could not confirm submission. Please retry.');
 form.reset();chosen.clear();lastPayload='';key=null;form.hidden=true;$('thanks').hidden=false;$('thanks').focus();}
 catch(e){status.textContent=e.message||'Unable to submit. Please try again.';if(/calendar changed/i.test(status.textContent))await load();}
 finally{pending=false;submit.disabled=!opened;if(!form.hidden)render();}
});
load();