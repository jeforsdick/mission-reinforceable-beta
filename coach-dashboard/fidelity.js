const $=s=>document.querySelector(s), app=$('#app'), error=$('#error');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=s=>new Date(s).toLocaleString('en-US',{timeZone:'America/Denver',dateStyle:'medium',timeStyle:'short'})+' MT';
let email='',token='',rows=[],dirty=false;
const admin=location.pathname.startsWith('/research-admin/');
const preview=admin && new URLSearchParams(location.search).get('preview');
const link=!admin && location.hash.slice(1);
if(link)history.replaceState(null,'',location.pathname);
const fail=msg=>{error.textContent=msg;error.scrollIntoView({block:'center'})};
function show(html){error.textContent='';app.innerHTML=html;window.scrollTo(0,0)}
async function call(action,extra={}){
 if(admin)throw Error('Practice only');
 const r=await fetch('/api/coach-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope:'observer-checklist',action,token,...extra})});
 if(r.status===401)throw Error(action==='invite'?'Check the code and your personal link. After five attempts, wait 10 minutes.':action==='verify'?'Check your code or request a new one.':'Your session expired. Sign in again to continue.');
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
function invite(){
 show('<section class="access"><h2>Welcome back!</h2><p>Enter the code Jess sent to open your assigned checklists.</p><form><label>Review code<input type="password" required autocomplete="off" autocapitalize="none" maxlength="64" name="code"></label><button class="primary" type="submit">Open my reviews</button></form></section>');
 bind(async f=>{
  const r=await call('invite',{link,code:f.get('code')});token=r.token;rows=r.rows;$('#exit').hidden=false;home();
 });
}
function login(code=false){
 show('<section class="access"><h2>'+(code?'Check your email':'Open your assigned checklists')+'</h2><form>'+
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
let researchClient;
const types={daily:'Daily',wild:'Mystery',crisis:'Crisis'};
const missionLabel=m=>types[m.kind]+' '+m.number+' · '+m.title;
async function gameRequest(operation,input={}){
 const headers={'Content-Type':'application/json'};
 if(admin){
  if(operation==='feedback')throw Error('Practice only');
  const {data:{session}}=await researchClient.auth.getSession();
  headers.Authorization='Bearer '+session?.access_token;
 }
 const r=await fetch('/api/coach-review',{method:'POST',cache:'no-store',headers,
  body:JSON.stringify({scope:'observer-checklist',action:'game',operation,practice:admin,token,input})});
 if(r.status===409)throw Error('This draft changed. Reopen the mission list for the latest version.');
 if(r.status===401)throw Error('Session expired. Please sign in again.');
 if(!r.ok)throw Error('Could not load or save this review. Please try again.');
 return r.json();
}
async function openLibrary(index,notes=false){
 const p=rows[index].packet;
 show('<p role="status">Opening '+esc(p.teacher)+'’s missions…</p>');
 try{
  const catalog=await gameRequest('catalog',{code:p.code});
  const available=catalog.missions;
  const ref=m=>({code:p.code,revision:m?.revision||null,setup:catalog.setup,resources:catalog.resources});
  function list(message=''){
   dirty=false;
   show('<button id="reviews">‹ All reviews</button><button id="refreshDrafts">Refresh drafts</button><section><small>'+title(p)+' · Optional preview</small><h2>Choose a mission</h2>'+
    (message?'<p class="note" role="status">'+esc(message)+'</p>':'')+
    '<p>Try any saved draft, as often as you like. Your choices and scores stay out of the study. Only feedback you submit goes to Jess.</p>'+
    '<button id="map" class="primary">Resource Map</button><button id="note">Give game feedback</button></section>'+
    Object.entries(types).map(([kind,name])=>{
     const ms=available.filter(x=>x.kind===kind);
     return '<section><h2>'+name+' missions <small>'+ms.length+' of '+(kind==='daily'?10:5)+' available</small></h2>'+
      (ms.length?ms.map(m=>'<button class="missionRow" data-mission="'+available.indexOf(m)+'"><span>'+m.number+'</span>'+esc(m.title)+'<b aria-hidden="true">▶</b></button>').join(''):'<p class="muted">No saved missions yet.</p>')+'</section>';
    }).join(''));
   $('#reviews').onclick=()=>home();
   $('#refreshDrafts').onclick=()=>openLibrary(index);
   $('#map').disabled=!available.length;
   $('#map').onclick=e=>play(available[0],true,e.currentTarget);
   $('#note').onclick=()=>feedback();
   app.querySelectorAll('[data-mission]').forEach(b=>b.onclick=()=>play(available[b.dataset.mission],false,b));
  }
  function feedback(m){
   show('<button id="list">‹ Mission list</button><section><small>'+title(p)+' · Optional</small><h2>Game feedback</h2><p>What felt realistic? Is there something you’d change? A sentence or two is plenty. Please leave out names and identifying details.</p>'+
    '<form><label>What are you reviewing?<select name="mission"><option value="">Whole game, briefing or Resource Map</option>'+
    available.map((x,i)=>'<option value="'+i+'" '+(m===x?'selected':'')+'>'+esc(missionLabel(x))+'</option>').join('')+
    '</select></label><label>Topic<select name="topic"><option>Plan alignment</option><option>Classroom realism</option><option>Clarity</option><option>Other</option></select></label>'+
    '<label>Note for Jess<textarea required maxlength="2500" name="body" rows="5"></textarea></label><button type="submit" class="primary">'+(preview?'Try sending feedback':'Send feedback')+'</button></form></section>');
   $('#list').onclick=()=>{if(leave())list()};
   $('form').oninput=()=>{dirty=true};
   const noteId=crypto.randomUUID();
   bind(async f=>{
    const body=f.get('body').trim();
    if(!body)throw Error('Write a note before sending.');
    if(!preview)await gameRequest('feedback',{...ref(available[f.get('mission')]),noteId,body,topic:f.get('topic')});
    list(preview?'Practice complete. Nothing was sent or saved.':'Thanks! Your note was sent to Jess.');
   });
  }
  async function play(m,map,button){
   button.disabled=true;
   try{
    const game=await gameRequest('play',ref(m));
    if(!button.isConnected)return;
    const dialog=document.createElement('dialog');
    dialog.className='missionPlayer';
    dialog.innerHTML='<div><button>‹ Mission list</button><strong>'+esc(map?'Resource Map':missionLabel(m))+'</strong><button>Give feedback</button></div><iframe title="Mission preview" referrerpolicy="no-referrer"></iframe>';
    document.body.append(dialog);
    const frame=dialog.querySelector('iframe');
    const ready=e=>{
     if(e.origin!==location.origin||e.source!==frame.contentWindow||e.data?.type!=='preview-ready')return;
     window.removeEventListener('message',ready);
     frame.contentWindow.postMessage({type:'assigned-mission',game:{...game,map}},location.origin);
    };
    window.addEventListener('message',ready);
    dialog.onclose=()=>{window.removeEventListener('message',ready);dialog.remove()};
    dialog.querySelector('button').onclick=()=>dialog.close();
    dialog.querySelector('button:last-child').onclick=()=>{dialog.close();feedback(map?null:m)};
    dialog.showModal();frame.src='/coach-review/#assigned-preview';
   }catch(e){fail(e.message)}finally{button.disabled=false}
  }
  if(notes)feedback();else list();
 }catch(e){home();fail(e.message)}
}
async function showCounts(){
 for(const el of app.querySelectorAll('[data-draft-count]')){
  try{
   const {missions}=await gameRequest('catalog',{code:el.dataset.draftCount});
   el.textContent='Saved drafts · '+missions.length+'/20 · '+Object.entries(types).map(([kind,label])=>label+' '+missions.filter(m=>m.kind===kind).length).join(' · ');
  }catch{el.textContent='Open the preview to check mission availability.'}
 }
}
async function loadNotes(){
 const node=$('#gameNotes');
 try{
  const notes=await gameRequest('inbox');
  node.innerHTML='<h2>Game feedback · '+notes.length+'</h2>'+(notes.length?notes.map(n=>'<details><summary>'+esc(n.code)+' · '+esc(n.title?missionLabel(n):'General feedback')+' · '+esc(n.topic)+'</summary><p>'+esc(n.coach)+' · '+date(n.sent)+' · '+esc(n.method)+'</p><p class="note">'+esc(n.body)+'</p><p class="muted">'+(n.revision?'Mission '+esc(n.revision)+'<br>':'')+'Briefing '+esc(n.setup)+'<br>Map '+esc(n.resources)+'</p></details>').join(''):'<p>No game notes yet.</p>');
 }catch{node.textContent='Game feedback could not load. Refresh to try again.'}
}

function home(msg=''){
 dirty=false;
 show((msg?'<p class="note" role="status">'+esc(msg)+'</p>':'')+'<p>Please review the checklist first. If you have time, you can also try the game and share a note.</p>'+
 rows.map(({packet:p,submitted},i)=>'<section><small>'+(submitted?'Submitted · '+date(submitted):'Ready for review')+'</small><h2>'+title(p)+'</h2><p>'+esc(p.routine)+'</p><button class="primary" data-case="'+i+'">'+(submitted?'View response':'Review checklist')+'</button><button data-game="'+i+'">Preview game</button><button data-note="'+i+'">Give game feedback</button></section>').join(''));
 app.querySelectorAll('[data-game]').forEach(b=>b.onclick=()=>openLibrary(b.dataset.game));
 app.querySelectorAll('[data-note]').forEach(b=>b.onclick=()=>openLibrary(b.dataset.note,true));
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
 '<section><label>What did you compare this checklist with?<select name="source" required><option value="">Choose one</option><option value="plan">I checked the current written plan</option><option value="partial">Plan unavailable or still changing</option></select></label><label>Anything else? (optional)<textarea maxlength="1000" name="extra"></textarea></label><label><input type="checkbox" required> I’m the assigned coach and have reviewed these items.</label><p class="muted">Jess will receive your feedback with your assigned coach details, checklist version and submission time. After submission, contact Jess for corrections. This does not change the plan or activate data collection.</p><button type="submit" class="primary">Submit review</button></section></form>'));
 $('#backlist').onclick=()=>{if(leave())home()};
 if(submitted)return;
 if(preview){
 $('button[type=submit]').textContent='Try submission';
 const check=$('input[type=checkbox]');
 check.parentNode.lastChild.textContent=' I’ve finished this practice review.';
 $('form .muted').textContent='Practice only. Your answers disappear when you reset or close this page.';
 }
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
 if(preview){
  const entry=rows.find(x=>x.revision===revision);
  entry.response=answer;entry.submitted=new Date().toISOString();
  home('Practice complete. Nothing was sent or saved.');return;
 }
 const r=await call('submit',{answer});rows=r.rows;
 home('Review saved for '+p.teacher+'. Thank you!'+(rows.some(x=>!x.submitted)?' You have another checklist below.':''));
 });
}
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=''}};
window.addEventListener('pagehide',()=>{document.querySelector('.missionPlayer')?.remove();app.replaceChildren();token='';rows=[]});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
$('#exit').onclick=async()=>{if(!leave())return;dirty=false;try{await call('logout')}finally{location.reload()}};
if(admin){
 $('#back').href='/research-admin/';$('#back').textContent='‹ Research Admin';
 try{
 const client=window.supabase.createClient('https://vyiwwwmcoahwkgiictmc.supabase.co','eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ5aXd3d21jb2Fod2tnaWljdG1jIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYzMDE0NzMsImV4cCI6MjEwMTg3NzQ3M30.Ut7eLLdmNJfE3MFQ7q1osS3WOGJ9fPSf9Hm7e-_3ckQ');
 researchClient=client;
 const {data,error:err}=await client.rpc('fidelity_review_inbox');
 if(err||!data)throw Error();
 client.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT')location.replace('/research-admin/')});
 const groups=[...new Set(data.map(x=>x.recipient))].map(email=>data.filter(x=>x.recipient===email));
 if(preview){
  const group=groups.find(g=>g.some(x=>x.packet.code===preview));
  if(!group)throw Error();
  const bar=$('#practice');bar.hidden=false;bar.className='preview';
  bar.innerHTML='<b>Practice as '+esc(group[0].coach)+'</b> · Nothing is saved. <a href="?preview='+encodeURIComponent(preview)+'">Reset</a><a href="fidelity.html">All coaches</a>';
  rows=group.map(({packet,revision})=>({packet,revision}));home();
 }else{
 show('<section><small>Coach invitations</small><h2>Preview or share a review</h2><p>Send each coach their own private link and the shared code. Links expire in 14 days. A new link replaces the previous one for that coach.</p>'+
 groups.map(([first,...others],i)=>'<article><h3>'+esc(first.coach)+' · '+[first,...others].map(x=>esc(x.packet.teacher)).join(' + ')+'</h3><p class="muted">'+esc(first.recipient)+(first.expires?' · Link expires '+date(first.expires):'')+'</p><div class="invite"><a href="?preview='+encodeURIComponent(first.packet.code)+'">Try preview</a><button class="primary" data-link="'+i+'">'+(first.expires?'Replace link':'Create link')+'</button><button data-stop="'+i+'" '+(first.expires?'':'hidden')+'>Revoke</button></div><div class="result"></div></article>').join('')+'</section><p>Coach feedback only. Confirm reviewer eligibility and resolve edits separately before recording a second review.</p><button onclick="location.reload()">Refresh</button><section id="gameNotes">Loading game feedback…</section>'+
 data.map(({packet:p,revision,coach,history})=>{
 const latest=history.find(h=>h.revision===revision);
 return '<section><small>'+title(p)+' · '+esc(revision.slice(0,8))+'</small><h2>'+esc(coach)+'</h2><p class="note">'+(!latest?'Awaiting review':latest.response.source==='partial'?'Plan needs confirmation':latest.response.ratings.some(r=>r.choice==='edit')?'Changes suggested':'Reviewed · read clarifications')+'</p>'+
 '<p class="muted" data-draft-count="'+esc(p.code)+'">Checking saved drafts…</p><details><summary>Current checklist and questions</summary>'+fields(p).map(([l,d,g])=>'<b>'+esc(l)+'</b><p>'+esc(d)+'</p><p>'+esc(g)+'</p>').join('')+p.questions.map(q=>'<p>'+esc(q)+'</p>').join('')+'</details>'+
 history.map(h=>'<details><summary>'+date(h.submitted)+' · '+esc(h.revision.slice(0,8))+(h.revision===revision?' · Current':' · Earlier version')+'</summary><p>'+esc(h.coach)+' · '+esc(h.mailbox)+' · '+esc(h.method)+'</p>'+report(h.packet,h.response)+'</details>').join('')+'</section>'
 }).join(''));
 loadNotes();showCounts();
 app.querySelectorAll('[data-link],[data-stop]').forEach(b=>b.onclick=async()=>{
  const revoke=b.hasAttribute('data-stop'),i=b.dataset.stop??b.dataset.link,first=groups[i][0];
  if((revoke||first.expires)&&!confirm((revoke?'Revoke':'Replace')+' the existing link for '+first.coach+'?'))return;
  const box=b.closest('article'),out=box.querySelector('.result');
  box.querySelectorAll('button').forEach(x=>x.disabled=true);
  try{
   const result=await client.rpc('fidelity_coach_link',{selected:first.packet.code,cancel_link:revoke});
   if(result.error||(!revoke&&!result.data))throw Error();
   first.expires=!revoke;box.querySelector('[data-stop]').hidden=revoke;
   box.querySelector('[data-link]').textContent=revoke?'Create link':'Replace link';
   box.querySelector('.muted').textContent=first.recipient+(revoke?' · Link revoked':' · Link active for 14 days');
   if(revoke){out.replaceChildren();return}
   out.innerHTML='<label>Copy this private link before leaving<input readonly></label><button>Copy link</button>';
   const field=out.querySelector('input');field.value=location.origin+'/coach-dashboard/fidelity.html#'+result.data;
   out.querySelector('button').onclick=async e=>{field.select();const button=e.currentTarget;try{await navigator.clipboard.writeText(field.value);button.textContent='Copied'}catch{button.textContent='Select and copy manually'}};
  }catch{fail('Could not update link. Refresh and try again.')}finally{box.querySelectorAll('button').forEach(x=>x.disabled=false)}
 });
 }
 }catch{show('<p>Sign in through Research Admin to view coach feedback.</p>')}
}else if(link)invite();else login();
