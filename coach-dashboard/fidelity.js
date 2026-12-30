const $=s=>document.querySelector(s), app=$('#app'), error=$('#error');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=s=>new Date(s).toLocaleString('en-US',{timeZone:'America/Denver',dateStyle:'medium',timeStyle:'short'})+' MT';
let email='',token='',rows=[],dirty=false;
const admin=location.pathname.startsWith('/research-admin/');
const fail=msg=>{error.textContent=msg;error.scrollIntoView({block:'center'})};
function show(html){error.textContent='';app.innerHTML=html;window.scrollTo(0,0)}
async function call(action,extra={}){
 const r=await fetch('/api/coach-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope:'observer-checklist',action,token,...extra})});
 if(r.status===401)throw Error(action==='verify'?'Check your code or request a new one.':'Your session expired. Sign in again to continue.');
 if(r.status===409)throw Error('Check your answers. If the checklist changed, reopen it before submitting.');
 if(!r.ok)throw Error('Review unavailable. Please try again or contact Jess.');
 return r.json();
}
function bind(fn){
 const f=$('form');
 f.onsubmit=async e=>{
  e.preventDefault();const b=f.querySelector('[type=submit]');if(b.disabled)return;
  b.disabled=true;error.textContent='';
  try{await fn(new FormData(f))}catch(err){fail(err.message)}finally{b.disabled=false}
 };
}
function login(code=false){
 show('<section><h2>'+(code?'Check your email':'Open your assigned checklists')+'</h2><form>'+
 (code?'<p>If the address matches a coach intake, an eight-digit code will arrive shortly. It expires in 10 minutes.</p><label>Review code<input name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" required></label>':
 '<p>Use the district email you entered on the coach intake. No dashboard password needed.</p><label>District email<input type="email" name="email" autocomplete="email" required></label>')+
 '<button class="primary" type="submit">'+(code?'Open reviews':'Email me a code')+'</button>'+(code?'<button type="button" id="again">Change email or resend</button>':'')+'</form></section>');
 if(code)$('#again').onclick=()=>login();
 bind(async f=>{
  if(!code){email=f.get('email').trim();await call('issue',{email});login(true);return}
  const r=await call('verify',{email,code:f.get('code')});token=r.token;rows=r.rows;$('#exit').hidden=false;home();
 });
}
function fields(p){
 return [...p.items.map(i=>[i.domain,i.description,i.guide]),[p.items[0].behavior_label,p.behavior,p.items[0].behavior_examples]];
}
function title(p){return esc(p.teacher)+' · '+esc(p.code)}
function home(msg=''){
 dirty=false;
 show((msg?'<p class="note" role="status">'+esc(msg)+'</p>':'')+'<p>Thanks for checking how we described the classroom routine. Your feedback goes to Jess for review.</p>'+
 rows.map(({packet:p,submitted},i)=>'<section><small>'+(submitted?'Submitted · '+date(submitted):'Ready for review')+'</small><h2>'+title(p)+'</h2><p>'+esc(p.routine)+'</p><button class="primary" data-case="'+i+'">'+(submitted?'View response':'Review checklist')+'</button></section>').join(''));
 app.querySelectorAll('[data-case]').forEach(b=>b.onclick=()=>openCase(rows[b.dataset.case]));
}
function report(p,a){
 return '<p><b>'+(a.source==='plan'?'Compared with current plan':'Plan unavailable or still changing')+'</b></p>'+fields(p).map(([label,desc,guide],i)=>{
 const r=a.ratings[i];return '<h3>'+esc(label)+'</h3><details><summary>Reviewed wording</summary><p>'+esc(desc)+'</p><p>'+esc(guide)+'</p></details><p class="note '+(r.choice==='edit'?'edit':'')+'">'+(r.choice==='edit'?'Change suggested':'Looks good')+(r.note?' · '+esc(r.note):'')+'</p>'
 }).join('')+p.questions.map((q,i)=>'<b>'+esc(q)+'</b><p class="note">'+esc(a.answers[i])+'</p>').join('')+(a.extra?'<b>Additional notes</b><p>'+esc(a.extra)+'</p>':'');
}
function leave(){return !dirty||confirm('Leave without submitting? Your answers will be lost.')}
function openCase({packet:p,revision,submitted,response}){
 const items=fields(p);
 show('<button id="backlist">‹ All reviews</button><section><small>'+title(p)+' · Version '+esc(revision.slice(0,8))+'</small><h2>'+esc(p.routine)+'</h2>'+
 (submitted?'<p>Submitted '+date(submitted)+'</p>'+report(p,response)+'</section>':
 '<p>Compare these items with the current plan. Are they accurate, observable and clear enough for two observers to score the same way?</p><p>Use “Suggest a change” for anything missing or unclear. Please leave out student names and identifying details.</p></section>'+
 '<form><h2>Teacher fidelity</h2>'+items.map(([label,desc,guide],i)=>{
 const student=i===items.length-1;
 return (student?'<h2>Student behavior</h2>':'')+'<article role="group" aria-labelledby="item'+i+'"><h3 id="item'+i+'">'+esc(label)+'</h3><p>'+esc(desc)+'</p>'+
 (student?'<p><b>Examples and nonexamples</b><br>'+esc(guide)+'</p>':'<details><summary>Observer scoring guide</summary><p>'+esc(guide)+'</p></details>')+
 '<label class="choice"><input type="radio" required name="r'+i+'" value="ok">Looks good</label><label class="choice"><input type="radio" name="r'+i+'" value="edit">Suggest a change</label>'+
 '<label hidden id="wrap'+i+'">What would you change?<textarea name="n'+i+'" rows="2" maxlength="800"></textarea></label></article>'
 }).join('')+'<h2>A few questions for this classroom</h2><p>Short answers are fine. If something is still being decided, say so.</p>'+
 p.questions.map((q,i)=>'<article><label>'+esc(q)+'<textarea name="q'+i+'" required maxlength="1200" rows="3"></textarea></label></article>').join('')+
 '<section><label>What did you compare this checklist with?<select name="source" required><option value="">Choose one</option><option value="plan">I checked the current written plan</option><option value="partial">Plan unavailable or still changing</option></select></label><label>Anything else? (optional)<textarea maxlength="1000" name="extra"></textarea></label><label><input type="checkbox" required> I’m the assigned coach and have reviewed these items.</label><p class="muted">Jess will receive your feedback with your verified email, checklist version and submission time. After submission, contact Jess for corrections. This does not change the plan or activate data collection.</p><button type="submit" class="primary">Submit review</button></section></form>'));
 $('#backlist').onclick=()=>{if(leave())home()};
 if(submitted)return;
 $('form').oninput=()=>{dirty=true};
 $('form').onchange=()=>items.forEach((_,i)=>{
 const edit=$('input[name="r'+i+'"]:checked')?.value==='edit';
 $('#wrap'+i).hidden=!edit;$('#wrap'+i+' textarea').required=edit;
 });
 bind(async f=>{
 const ratings=items.map((_,i)=>({choice:f.get('r'+i),note:f.get('r'+i)==='edit'?f.get('n'+i).trim():''}));
 const answers=p.questions.map((_,i)=>f.get('q'+i).trim());
 if(answers.includes('')||ratings.some(r=>r.choice==='edit'&&!r.note))throw Error('Please add a short response to each required question and change request.');
 const answer={code:p.code,revision,ratings,answers,extra:f.get('extra').trim(),source:f.get('source'),confirmed:true};
 const r=await call('submit',{answer});rows=r.rows;
 home('Review saved for '+p.teacher+'. Thank you!'+(rows.some(x=>!x.submitted)?' You have another checklist below.':''));
 });
}
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=''}};
window.addEventListener('pagehide',()=>{app.replaceChildren();token='';rows=[]});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
$('#exit').onclick=async()=>{if(!leave())return;dirty=false;try{await call('logout')}finally{location.reload()}};
if(admin){
 $('#back').href='/research-admin/';$('#back').textContent='‹ Research Admin';
 try{
 const client=window.supabase.createClient('https://vyiwwwmcoahwkgiictmc.supabase.co','eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ5aXd3d21jb2Fod2tnaWljdG1jIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYzMDE0NzMsImV4cCI6MjEwMTg3NzQ3M30.Ut7eLLdmNJfE3MFQ7q1osS3WOGJ9fPSf9Hm7e-_3ckQ');
 const {data,error:err}=await client.rpc('fidelity_review_inbox');
 if(err||!data)throw Error();
 client.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT')location.replace('/research-admin/')});
 show('<p>Coach feedback only. Confirm reviewer eligibility and resolve edits separately before recording a second review.</p><button onclick="location.reload()">Refresh</button>'+
 data.map(({packet:p,revision,coach,history})=>{
 const latest=history.find(h=>h.revision===revision);
 return '<section><small>'+title(p)+' · '+esc(revision.slice(0,8))+'</small><h2>'+esc(coach)+'</h2><p class="note">'+(!latest?'Awaiting review':latest.response.source==='partial'?'Plan needs confirmation':latest.response.ratings.some(r=>r.choice==='edit')?'Changes suggested':'Reviewed · read clarifications')+'</p>'+
 '<details><summary>Current checklist and questions</summary>'+fields(p).map(([l,d,g])=>'<b>'+esc(l)+'</b><p>'+esc(d)+'</p><p>'+esc(g)+'</p>').join('')+p.questions.map(q=>'<p>'+esc(q)+'</p>').join('')+'</details>'+
 history.map(h=>'<details><summary>'+date(h.submitted)+' · '+esc(h.revision.slice(0,8))+(h.revision===revision?' · Current':' · Earlier version')+'</summary><p>'+esc(h.coach)+' · '+esc(h.mailbox)+'</p>'+report(h.packet,h.response)+'</details>').join('')+'</section>'
 }).join(''));
 }catch{show('<p>Sign in through Research Admin to view coach feedback.</p>')}
}else login();
