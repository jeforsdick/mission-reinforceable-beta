// Coach links are managed inside the existing authenticated researcher workspace.
// Raw links exist only in this page's memory and are never stored in the browser.
export function firstMissionScope(workspace) {
  const mission = (workspace?.missions || workspace?.mission_drafts || []).find(row => row.mission_type === 'daily' && Number(row.slot_number) === 1);
  const scope = {caseId: workspace?.case?.id, missionRevisionId: mission?.revision_id || mission?.id,
    setupRevisionId: workspace?.setup_draft?.revision_id, resourceRevisionId: workspace?.resource_draft?.revision_id};
  if (Object.values(scope).some(value => typeof value !== 'string' || !value)) throw new Error('Save the first daily mission, briefing, and Resource Map before creating a coach link.');
  return scope;
}

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const date = value => new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
const paragraph = value => `<p class="coach-preserve">${escape(value)}</p>`;

export function renderReviewContent(snapshot) {
  const mission = snapshot.daily_missions[0];
  const scenes = Object.entries(mission.steps).map(([id,scene]) => `<details><summary>${escape(id.replaceAll('_',' '))}</summary>${paragraph(scene.text)}<p><strong>Hint:</strong> ${escape(scene.hint)}</p>${Object.values(scene.choices).map(choice=>`<section class="coach-response"><h5>${escape(choice.score)} points: ${escape(choice.text)}</h5>${paragraph(choice.consequence)}<p><strong>Wizard:</strong> ${escape(choice.wizard)}</p>${paragraph(choice.feedback)}</section>`).join('')}</details>`).join('');
  const endings = Object.entries(mission.endings).map(([key,ending])=>`<details><summary>${escape(key)} ending</summary>${paragraph(ending.summary)}${paragraph(ending.text)}<p><strong>Wizard:</strong> ${escape(ending.wizard)}</p></details>`).join('');
  const blocks = block => block.type === 'list' ? `<ul>${block.items.map(item=>`<li>${escape(item)}</li>`).join('')}</ul>`
    : block.type === 'definitionList' ? `<dl>${block.items.map(item=>`<dt>${escape(item.term)}</dt><dd>${escape(item.definition)}</dd>`).join('')}</dl>`
    : block.type === 'heading' ? `<h5>${escape(block.text)}</h5>`
    : block.type === 'callout' ? `<p><strong>${escape(block.label)}</strong> ${escape(block.text)}</p>` : paragraph(block.text);
  const resources = Object.values(snapshot.resources.sections).map(section=>`<details><summary>${escape(section.title)}</summary>${section.blocks.map(blocks).join('')}</details>`).join('');
  return `<h3>${escape(mission.title)}</h3><p>Student alias: ${escape(snapshot.config.studentAlias)} · Daily Mission 1 · 13 scenes · 39 choices</p><h4>BIP reminder</h4>${paragraph(snapshot.config.bipBriefing)}<details><summary>Review all scenes and endings</summary>${scenes}${endings}</details><details><summary>Review all nine Resource Map sections</summary>${resources}</details>`;
}

if (typeof document !== 'undefined') {
  const root = document.getElementById('coach-review-links');
  let generation = 0;
  let mountedState;
  let prepared = null;
  let selectedCase = '';
  let shares = [];
  let issued = null;
  let busy = false;

  function currentState() { return window.__mrResearchAdminState; }
  async function api(body) {
    const state = currentState();
    if (!state || state !== mountedState) throw new Error('Sign in to Research Admin to manage coach links.');
    const {data:{session},error} = await state.client.auth.getSession();
    if (error || !session) throw new Error('Sign in to Research Admin to manage coach links.');
    const response = await fetch('/api/coach-review', {method:'POST',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session.access_token}`},body:JSON.stringify(body)});
    const result = await response.json();
    if (!response.ok) throw new Error(({review_changed:'The saved game changed. Review the latest version before creating a link.',admin_required:'Sign in to Research Admin to manage coach links.',source_unavailable:'Save the first mission, briefing, and Resource Map before creating a link.'})[result.error] || 'Coach links could not be updated. Please try again.');
    return result;
  }
  function setMessage(message) { const output=root?.querySelector('[data-coach-status]'); if(output)output.textContent=message; }
  function safeError(error) { return error?.message || 'Coach links could not be updated. Please try again.'; }
  function render() {
    if (!root || !mountedState || mountedState !== currentState()) return;
    const cases = (mountedState.operations?.cases || []).filter(item=>!item.archived_at && item.is_test === false);
    const teacher = item => (mountedState.intakes || []).find(row=>row.converted_case_id===item.id)?.teacher_name || item.case_code;
    root.innerHTML = `<p>Create a link a coach can open without an account. Each link shows one saved first mission, its BIP reminder, and Resource Map. Coach play does not count as teacher participation.</p>
      <div class="coach-link-controls"><label>Teacher<select data-coach-case ${busy?'disabled':''}><option value="">Choose a teacher</option>${cases.map(item=>`<option value="${escape(item.id)}" ${item.id===selectedCase?'selected':''}>${escape(teacher(item))}</option>`).join('')}</select></label><button type="button" class="primary" data-coach-prepare ${!selectedCase||busy?'disabled':''}>Review saved first game</button></div>
      <p data-coach-status role="status" aria-live="polite"></p>
      ${prepared?`<div class="coach-review-content">${renderReviewContent(prepared.snapshot)}</div><div class="coach-link-controls"><label>Link works for<select data-coach-days><option value="14">14 days</option><option value="7">7 days</option><option value="30">30 days</option></select></label><button type="button" class="primary" data-coach-issue ${busy?'disabled':''}>Create no-login coach link</button></div><p class="rw-note">Anyone with the link can view this review copy until it expires or you turn it off. Future mission edits do not change this copy.</p>`:''}
      ${issued?`<section class="coach-issued"><h3>Coach link ready</h3><label>Copy this link<input data-coach-url readonly value="${escape(issued.url)}"></label><button type="button" class="quiet" data-coach-copy>Copy link</button> <a class="rw-link" href="${escape(issued.url)}" rel="noreferrer noopener" target="_blank">Open coach review</a><p>Works until ${escape(date(issued.expiresAt))}. Save this link now; it is shown only when created.</p></section>`:''}
      ${shares.length?`<h3>Review links for this teacher</h3><ul class="coach-share-list">${shares.map(row=>{const off=Boolean(row.revoked_at)||Date.parse(row.expires_at)<=Date.now();return `<li><span>${escape(row.title||row.mission_title||'Daily Mission 1')} · ${row.revoked_at?'Turned off':off?'Expired':`Works until ${escape(date(row.expires_at))}`}</span>${off?'':`<button type="button" class="quiet" data-coach-revoke="${escape(row.id)}" ${busy?'disabled':''}>Turn off link</button>`}</li>`;}).join('')}</ul>`:''}`;
    root.querySelector('[data-coach-case]')?.addEventListener('change',async event=>{
      selectedCase=event.target.value;prepared=null;issued=null;shares=[];generation++;render();
      if(selectedCase)await refreshShares(generation);
    });
    root.querySelector('[data-coach-prepare]')?.addEventListener('click',prepare);
    root.querySelector('[data-coach-issue]')?.addEventListener('click',issue);
    root.querySelector('[data-coach-copy]')?.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(issued.url);setMessage('Link copied.');}catch{root.querySelector('[data-coach-url]')?.select();setMessage('Select and copy the link above.');}});
    root.querySelectorAll('[data-coach-revoke]').forEach(button=>button.addEventListener('click',()=>revoke(button.dataset.coachRevoke)));
  }
  async function refreshShares(run) {
    try {const result=await api({action:'list',caseId:selectedCase});if(run===generation&&mountedState===currentState()){shares=Array.isArray(result)?result:result.reviews||[];render();}}
    catch(error){if(run===generation)setMessage(safeError(error));}
  }
  async function prepare() {
    const run=++generation;busy=true;prepared=null;issued=null;render();setMessage('Loading the latest saved first game…');
    try{
      const {data,error}=await mountedState.client.rpc('research_admin_game_authoring_workspace',{target_case_id:selectedCase});
      if(error)throw new Error('The saved game could not be loaded.');
      const result=await api({action:'prepare',scope:firstMissionScope(data)});
      if(run!==generation||mountedState!==currentState())return;
      prepared=result;busy=false;render();setMessage('Review the saved content, then create the coach link.');
    }catch(error){if(run===generation){busy=false;render();setMessage(safeError(error));}}
  }
  async function issue() {
    if(!prepared||busy)return;
    const ttlDays=Number(root.querySelector('[data-coach-days]').value);
    const run=++generation;busy=true;render();setMessage('Creating the coach link…');
    try{
      const result=await api({action:'issue',scope:prepared.scope,snapshotHash:prepared.snapshotHash,sharingConfirmed:true,ttlDays});
      if(run!==generation||mountedState!==currentState())return;
      issued=result;prepared=null;busy=false;render();await refreshShares(run);
    }catch(error){if(run===generation){busy=false;render();setMessage(safeError(error));}}
  }
  async function revoke(id) {
    if(busy)return;const run=++generation;busy=true;render();
    try{await api({action:'revoke',id});if(run!==generation||mountedState!==currentState())return;if(issued?.id===id)issued=null;busy=false;await refreshShares(run);setMessage('This coach link has been turned off.');}
    catch(error){if(run===generation){busy=false;render();setMessage(safeError(error));}}
  }
  function mount(){if(!root||!currentState())return;generation++;mountedState=currentState();prepared=null;issued=null;selectedCase='';shares=[];busy=false;render();}
  function clear(){generation++;prepared=null;issued=null;shares=[];selectedCase='';busy=false;mountedState=null;if(root)root.replaceChildren();}
  window.addEventListener('mr-research-admin-ready',mount);
  window.addEventListener('mr-research-workspace-cleared',clear);
  document.getElementById('sign-out')?.addEventListener('click',clear);
  if(currentState())mount();
}
