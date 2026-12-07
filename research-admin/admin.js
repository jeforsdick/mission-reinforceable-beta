import {researchCases,participantLabel} from './research-workspace-model.mjs?v=20261205-fourweeks1';
import {mountPreparationCase} from './preparation-ui.mjs?v=20261205-fourweeks1';
import { accountState, antecedentContext, readinessForCase } from './admin-model.mjs';
import { extractFidelityTargets, extractionSummary } from './fidelity-target-extractor.mjs?v=20261007-full-bsp-1';
import { COMPONENTS, STUDY_START, STUDY_END, isStudyDay, weekHasStudyDay, percentage } from './procedural-fidelity.mjs';
import { attentionForCase, COACHING_FOCUSES, partitionDashboardCases, visibleDashboardCases, observationSummary, nextAction } from './operations-model.mjs?v=20261205-fourweeks1';
import { renderOperations, renderStudyWideTasks } from './operations-ui.mjs?v=20261205-fourweeks1';
import {PARTICIPANT_STAGES,resolveParticipantStage,observationPhase,renderParticipantHeader} from './participant-workspace.mjs?v=20261205-fourweeks1';
import { bindResearchWorkspace, renderResearchWorkspace, clearResearchWorkspace } from './research-workspace.mjs?v=20261207-delivery-v3';
import { captureMission, captureResourceMap, captureResourceOpenSections, draftPreviewUrl, draftRevisionManifest, fullDraftPreviewUrl, latestDraft, missionFromDraft, normalizeMission, renderGameCreation, resetMissionAuthoringState, resourcesFromWorkspace, restoreResourceOpenSections, sameDraftRevisionManifest, setupFromWorkspace } from './game-creation-ui.mjs?v=20261017-unified-upload-1';
import { validateFullDraft } from './game-draft-validator.mjs?v=20261017-short-scene-1';
import { friendlyBaselineError, renderCaseReport } from './case-report.mjs';
import { renderObserverTeam, renderStudyIoaSummary, recordPayload } from './observations-ui.mjs?v=20261009-intervention-focus-1';
import { renderFullObservation } from './observation-full-view-ui.mjs?v=20261207-opportunity-v2';
import { intakeChanges, missingRequired } from './edit-intake.mjs';
import { renderParticipantReadiness } from './participant-readiness.mjs';




import { prepareMissionUpload, saveMissionUpload } from './mission-upload.mjs?v=20261017-unified-upload-1';

const SUPABASE_URL = 'https://vyiwwwmcoahwkgiictmc.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Mp2ASOgrx0Yx8Bp-Fz3AAg_V5Gl0I4W';
const state = { client: null, intakes: [], operations: { cases: [], study_wide_tasks: [] }, testCases: [], baselineProbeEvents: [], showArchivedCases: false, showTestCases: false, selected: null, accounts: {}, communications: { teacher_reminder_system_enabled: false, game_login_email_enabled: false }, qaGameAccess: {}, qaLink: '', authoringWorkspace: null, missionSelection: null, missionDraft: null, missionNav: { decision: 1, branch: 'supported' }, missionMessage: '', setupDraft: null, resourceDraft: null, setupMessage: '', resourceMessage: '', resourceOpenSections: [], fullDraftCheck: null, validatedRevisionManifest: null, publishResult: null, publishedSource: null };
const $ = selector => document.querySelector(selector);
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);
const formatDate = value => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value)) : '—';
function show(id) {
  ['loading-view', 'login-view', 'unauthorized-view', 'error-view', 'home-view', 'detail-view'].forEach(name => { $(`#${name}`).hidden = name !== id; });
  const authenticatedAdminView = ['home-view', 'detail-view'].includes(id);
  $('#sign-out').hidden = !authenticatedAdminView;
  $('#coaching-dashboard-link').hidden = !authenticatedAdminView;
  $('#observer-portal-link').hidden = !authenticatedAdminView;
  $('#rw-sidebar').hidden = !authenticatedAdminView;
  $('#rw-mobile-bar').hidden = !authenticatedAdminView;
  document.querySelector('.rw-shell').classList.toggle('rw-signed-in',authenticatedAdminView);
}

function intakeDate(row) { return row.submitted_at || row.created_at; }
function percentLabel(value) {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return '—';
  const number=Number(value);
  return `${number.toFixed(Number.isInteger(number)?0:1)}%`;
}
function currentRealCases() {
  return partitionDashboardCases(state.operations.cases||[]).current.filter(item=>item.is_test!==true);
}
function studyIoaSnapshot() {
  const cases=currentRealCases();
  const allowedStudyIds=new Set(cases.map(item=>item.study_id).filter(Boolean));
  const rows=(state.observationData?.by_dyad||[]).filter(row=>allowedStudyIds.has(row.study_id));
  const completed=rows.reduce((sum,row)=>sum+Number(row.completed||0),0);
  const ioa=rows.reduce((sum,row)=>sum+Number(row.ioa||0),0);
  return {completed,ioa,percent:completed?(ioa/completed)*100:0};
}
function attentionGroups() {
  const caseGroups=currentRealCases().map(item=>({
    label:participantLabel(item,state),
    kind:'Case',
    reasons:attentionForCase(item)
  })).filter(group=>group.reasons.length);
  const groups=[...caseGroups];

  const activeIntakes=state.intakes.filter(row=>['submitted','approved'].includes(row.status));
  activeIntakes.forEach(row=>groups.push({
    label:row.request_id||row.teacher_name||'Intake',
    kind:'Intake',
    reasons:[row.status==='submitted'?'New intake is ready for review.':'Approved intake still needs case preparation.']
  }));
  return groups;
}
function renderCounts() {
  const cases=currentRealCases();
  const ioa=studyIoaSnapshot();
  const groups=attentionGroups();
  const activeObservers=(state.observationData?.observers||[]).filter(observer=>observer.active!==false);
  const trainedObservers=activeObservers.filter(observer=>observer.observer_type==='trained_observer');
  const clearedObservers=trainedObservers.filter(observer=>observer.status==='qualified').length;
  const onlineReadyObservers=trainedObservers.filter(observer=>observer.online_training_ready===true&&observer.status!=='qualified').length;
  const cards=[
    ['Study cases',cases.length,'current dissertation dyads'],
    ['Needs attention',groups.length,groups.length?'items to review':'nothing blocking'],
    ['IOA coverage',percentLabel(ioa.percent),`${ioa.ioa} of ${ioa.completed} finalized`],
    ['Observers ready',`${clearedObservers}/${trainedObservers.length}`,onlineReadyObservers?`${onlineReadyObservers} more online-ready for supported calibration`:'trained observers cleared']
  ];
  $('#counts').innerHTML=cards.map(([label,value,detail])=>`<article class="home-kpi"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(detail)}</small></article>`).join('');
}
function renderTodayAttention() {
  const groups=attentionGroups();
  $('#study-attention').innerHTML=groups.length
    ? `<div class="attention-list">${groups.map(group=>{
        const visible=group.reasons.slice(0,2);
        const extra=Math.max(0,group.reasons.length-visible.length);
        return `<article class="attention-row">
          <div class="attention-row-label"><span>${escapeHtml(group.kind)}</span><strong>${escapeHtml(group.label)}</strong></div>
          <div class="attention-row-copy">${visible.map(reason=>`<p>${escapeHtml(reason)}</p>`).join('')}${extra?`<small>+${extra} more item${extra===1?'':'s'} inside the case</small>`:''}</div>
        </article>`;
      }).join('')}</div>`
    : '<div class="attention-clear"><strong>Nothing needs your attention right now.</strong><span>The study dashboard has no unresolved case or intake items.</span></div>';
}
function renderHome() {
  renderCounts();
  renderTodayAttention();
  renderStudyOverview();
  renderObserverControls();
  const activeIntakes=state.intakes.filter(row=>['submitted','approved'].includes(row.status));
  $('#intake-list').innerHTML=activeIntakes.length
    ? activeIntakes.map(row=>`<article class="intake-card compact-intake-card"><div class="card-top"><span class="pill">${escapeHtml(row.status)}</span><span class="id">${escapeHtml(row.request_id)}</span></div><h3>${escapeHtml(row.teacher_name)}</h3><div class="compact-intake-meta"><span>${escapeHtml(row.student_initials)} · ${escapeHtml(row.grade_level)}</span><span>Coach: ${escapeHtml(row.coach_name)}</span><span>Submitted ${escapeHtml(formatDate(intakeDate(row)))}</span></div><button class="primary review" data-id="${escapeHtml(row.request_id)}">Review intake</button></article>`).join('')
    : '<div class="attention-clear quiet-clear"><strong>No active intake requests.</strong><span>New or approved requests will appear here.</span></div>';
  document.querySelectorAll('.review').forEach(button=>button.addEventListener('click',()=>openDetail(button.dataset.id,'intake')));
  $('#study-wide-tasks').innerHTML=renderStudyWideTasks(state.operations.study_wide_tasks||[],escapeHtml);
  bindTaskControls(null,'#study-task-form');
  show('home-view');
  renderResearchWorkspace(state);
}

function renderStudyOverview() {
  const archived=researchCases(state,{includeArchived:true}).filter(item=>item.archived_at!=null);
  const qa=(state.testCases||[]).filter(item=>item.is_test===true);
  const toggle=$('#archived-cases-toggle');
  toggle.hidden=archived.length===0;
  toggle.textContent=state.showArchivedCases?'Hide archived cases':'Show archived cases';
  toggle.setAttribute('aria-pressed',String(state.showArchivedCases));
  toggle.onclick=()=>{state.showArchivedCases=!state.showArchivedCases;renderStudyOverview();};

  const testToggle=$('#test-cases-toggle');
  if (testToggle) {
    testToggle.hidden=qa.length===0;
    testToggle.textContent=state.showTestCases?'Hide QA cases':'Show QA cases';
    testToggle.setAttribute('aria-pressed',String(state.showTestCases));
    testToggle.onclick=()=>{state.showTestCases=!state.showTestCases;renderStudyOverview();};
  }

  const renderCards=items=>items.length
    ? items.map(item=>{
        const archivedCase=item.archived_at!=null;
        const isTest=item.is_test===true;
        const matchingIntake=state.intakes.some(row=>row.converted_case_id===item.id);
        const attention=archivedCase||isTest?[]:attentionForCase(item);
        const stats=observationSummary(item);
        const latest=stats.latest;
        const label=participantLabel(item,state);
        const phase=archivedCase?'Archived':String(item.current_phase||'prebaseline').replaceAll('_',' ');
        const next=archivedCase
          ? (item.archive_reason||'Historical case record.')
          : isTest
          ? 'QA case — excluded from dissertation outcomes.'
          : nextAction(item);
        const ioaCoverage=Number(item.observation_data?.coverage?.completed||0)>0?Number(item.observation_data?.coverage?.percent):null;
        const demoTools=!archivedCase&&/^CASE-DEMO-/.test(item.case_code||'')&&/^MR-DEMO-/.test(item.study_id||'')
          ? `<section class="demo-login-tools"><p class="eyebrow">DEMO LOGIN TOOLS</p><details><summary>SET TEST PASSWORD</summary><form class="legacy-test-password-form" data-case-id="${escapeHtml(item.id)}"><label>New test password<input name="password" type="password" minlength="12" maxlength="64" autocomplete="new-password" required></label><label>Confirm test password<input name="confirmation" type="password" minlength="12" maxlength="64" autocomplete="new-password" required></label><button class="primary" type="submit">Set Test Password</button><small>Demo account only. No email is sent.</small><p class="legacy-test-password-result" role="status"></p></form></details></section>`
          : '';
        return `<article class="study-health-card${archivedCase?' archived-case':''}${isTest?' test-case':''}${attention.length?' needs-attention':''}">
          <div class="study-health-head">
            <div><span class="phase-pill">${escapeHtml(phase)}</span><h3>${escapeHtml(label)}</h3><small>${escapeHtml(item.case_code||'')} · ${escapeHtml(item.student_alias||'Student')}</small></div>
            ${attention.length?`<span class="attention-count">${attention.length} attention</span>`:''}
          </div>
          ${isTest?'<p class="test-participant-badge">QA CASE · excluded from dissertation outcomes</p>':''}
          <div class="case-snapshot">
            <div><span>Latest fidelity</span><strong>${latest?percentLabel(latest.teacher_fidelity_percent):'—'}</strong></div>
            <div><span>Student behavior</span><strong>${latest?percentLabel(latest.student_target_behavior_percent):'—'}</strong></div>
            <div><span>Observations</span><strong>${stats.rows.length}</strong></div>
            <div><span>Paired summary coverage</span><strong>${percentLabel(ioaCoverage)}</strong></div>
          </div>
          <div class="case-next-action"><span>${archivedCase?'Status':'Next'}</span><strong>${escapeHtml(next)}</strong></div>
          ${!archivedCase&&matchingIntake?`<div class="actions"><button class="primary open-case" data-case="${escapeHtml(item.id)}">Research / QA record</button><button class="quiet" type="button" data-rw-case="${escapeHtml(item.id)}" data-rw-tab="game-creation">Open Game Studio</button></div>`:''}
          ${demoTools}
        </article>`;
      }).join('')
    : '<div class="attention-clear quiet-clear"><strong>No records in this view.</strong></div>';
  $('#archived-case-list').innerHTML=state.showArchivedCases?renderCards(archived):'<p class="rw-note">'+archived.length+' archived real research records. Show archived cases to review their summaries.</p>';
  $('#study-case-list').innerHTML=state.showTestCases?renderCards(qa):'<p class="rw-note">'+qa.length+' explicitly marked QA records. Show QA cases to review test accounts and authoring.</p>';
  document.querySelectorAll('.open-case').forEach(button=>button.addEventListener('click',()=>{
    const intake=state.intakes.find(row=>row.converted_case_id===button.dataset.case);
    if(intake) openDetail(intake.request_id,'operations');
  }));
  document.querySelectorAll('.legacy-test-password-form').forEach(form=>form.addEventListener('submit',setLegacyTestPassword));
}
function renderObserverControls(){
  $('#observer-team').innerHTML=renderObserverTeam(state.observationData||{observers:[]},escapeHtml);
  const realStudyIds=new Set(currentRealCases().map(item=>item.study_id).filter(Boolean));
  $('#study-ioa').innerHTML=renderStudyIoaSummary(state.observationData||{},escapeHtml,realStudyIds);
  if (state.observerMessage && $('#observer-message')) { $('#observer-message').textContent=state.observerMessage; state.observerMessage=''; }
  bindObserverTeam();
}

async function exactAccount(email, role) {
  const { data, error } = await state.client.rpc('research_admin_account_readiness', { target_email: email });
  if (error) throw error;
  return accountState(data, role);
}
const field = (label, value, wide = false) => value ? `<div class="${wide ? 'wide' : ''}"><dt>${label}</dt><dd><p>${escapeHtml(value)}</p></dd></div>` : '';
const section = (title, fields) => `<section class="panel"><h2>${title}</h2><dl class="fields">${fields.join('')}</dl></section>`;
const input = (name, label, row, { required = false, type = 'textarea', disabled = false } = {}) => {
  const value = escapeHtml(row[name] ?? '');
  const control = type === 'select'
    ? `<select name="${name}" ${required ? 'required' : ''}><option value="">Select…</option>${['Kindergarten','1st','2nd','3rd','Other'].map(option => `<option ${row[name] === option ? 'selected' : ''}>${option}</option>`).join('')}</select>`
    : type === 'function' ? `<select name="${name}" required>${[['','Select function…'],['escape_avoidance','Escape / Avoidance'],['attention','Attention'],['tangible_access','Tangible / Access'],['automatic_sensory','Automatic / Sensory'],['multiple','Multiple'],['unclear','Unclear / Still Being Assessed']].map(([key,text]) => `<option value="${key}" ${row[name] === key ? 'selected' : ''}>${text}</option>`).join('')}</select>`
    : type === 'text' || type === 'email' ? `<input name="${name}" type="${type}" value="${value}" ${required ? 'required' : ''} ${disabled ? 'disabled' : ''}>`
    : `<textarea name="${name}" ${required ? 'required' : ''}>${value}</textarea>`;
  return `<label>${label}${required ? ' *' : ''}${control}${disabled ? '<small>An account already exists for this email.</small>' : ''}</label>`;
};
function editIntakeForm(row, teacher, coach) {
  const differentAntecedents = String(row.common_triggers || '').trim() !== String(row.typical_antecedents || '').trim();
  const antecedent = differentAntecedents
    ? `<div class="historical-answers"><strong>This older intake has two different answers.</strong><p><b>Common triggers:</b> ${escapeHtml(row.common_triggers || '—')}</p><p><b>Typical antecedents:</b> ${escapeHtml(row.typical_antecedents || '—')}</p><label class="check-option"><input name="consolidate_antecedents" type="checkbox"> Replace both historical answers with one answer</label></div>${input('antecedent_answer','What commonly happens before the behavior?', { antecedent_answer: row.common_triggers || row.typical_antecedents }, { required: false })}`
    : input('antecedent_answer','What commonly happens before the behavior?', { antecedent_answer: row.common_triggers || row.typical_antecedents }, { required: true });
  return `<form id="edit-intake-form" class="edit-intake-form panel" novalidate><div class="edit-heading"><div><p class="eyebrow">Intake Information</p><h2>Edit Intake</h2><p>Correct the submitted information below. Fields marked * are required.</p></div></div>
    <fieldset><legend>Teacher, Coach &amp; Student</legend><div class="edit-grid">${input('teacher_name','Teacher Name',row,{required:true,type:'text'})}${input('teacher_email','Teacher Email',row,{required:true,type:'email',disabled:teacher.ready})}${input('coach_name','Coach Name',row,{required:true,type:'text'})}${input('coach_email','Coach Email',row,{required:true,type:'email',disabled:coach.ready})}${input('grade_level','Grade',row,{required:true,type:'select'})}${input('student_initials','Student Initials',row,{required:true,type:'text'})}</div>${input('student_strengths','Student Strengths & Interests',row)}${input('preferred_items_activities','Preferences & Known Reinforcers',row)}</fieldset>
    <fieldset><legend>Behavior &amp; Student Context</legend>${input('target_behavior','Behavior(s) of Interest',row,{required:true})}${input('behavior_topography','What does the behavior typically look and sound like?',row,{required:true})}${input('primary_function','Primary Function',row,{required:true,type:'function'})}${input('replacement_behavior','Replacement Behavior(s)',row,{required:true})}${input('desired_behavior','Desired Behavior(s)',row,{required:true})}</fieldset>
    <fieldset><legend>Behavior Plan Details</legend>${input('prevention_strategies','Prevention Details',row)}${input('teaching_strategies','Teaching Details',row)}${input('reinforcement_system','Reinforcement Details',row)}${input('response_strategy','Response Details',row)}<label>Does the plan include specific crisis or safety procedures?<select name="has_crisis_plan"><option value="false" ${!row.has_crisis_plan?'selected':''}>No</option><option value="true" ${row.has_crisis_plan?'selected':''}>Yes</option></select></label>${input('crisis_plan','Crisis / Safety Details',row)}</fieldset>
    <fieldset><legend>Contextual Information</legend>${input('typical_settings','Where does the behavior typically occur?',row,{required:true})}${antecedent}${input('typical_consequences','What typically happens after the behavior?',row,{required:true})}${input('current_staff_responses','How do staff usually respond right now?',row,{required:true})}${input('requested_scenarios','Situations you would like included in the game',row)}${input('additional_context','Anything else we should know?',row)}</fieldset>
    <p id="edit-intake-message" class="message" role="alert"></p><div class="actions"><button class="primary" type="submit">Save Changes</button><button id="cancel-edit-intake" class="quiet" type="button">Cancel</button></div></form>`;
}

async function openDetail(id, preferredTab = null) {
  const row = state.intakes.find(item => item.request_id === id); if (!row) return;
  if (state.selected?.request_id !== id) { resetMissionAuthoringState(state); state.editingIntake=false; state.selectedTab='operations'; }
  show('loading-view'); state.selected = row;
  if (preferredTab) state.selectedTab = preferredTab;
  $('#print-intake').hidden = false;
  try {
    const [teacher, coach, converted] = await Promise.all([
      exactAccount(row.teacher_email, 'teacher'), exactAccount(row.coach_email, 'coach'),
      row.status === 'converted' && row.converted_case_id ? loadReadiness(row.request_id) : Promise.resolve(null)
    ]);
    state.accounts = { teacher, coach };
    const targets = extractFidelityTargets(row);
    const targetSummary = extractionSummary(targets);
    const canEditIntake = !converted && ['submitted', 'approved'].includes(row.status);
    const normalIntakeContent = `<section class="intake-edit-actions panel no-print"><div><p id="intake-update-message" class="success-message" role="status">${escapeHtml(state.intakeMessage || '')}</p>${converted ? '<p>Intake is locked after study case setup.</p>' : '<p>Correct submitted intake information before study case setup.</p>'}</div>${canEditIntake ? '<button id="edit-intake" class="primary" type="button">Edit Intake</button>' : ''}</section>${section('Contact Information', [field('Teacher', row.teacher_name), field('Teacher email', row.teacher_email), field('Coach', row.coach_name), field('Coach email', row.coach_email)])}
      ${section('Student &amp; Behavior', [field('Student initials', row.student_initials), field('Grade', row.grade_level), field('Behavior description', row.target_behavior, true), field('Topography', row.behavior_topography, true), field('Student strengths & interests', row.student_strengths, true), field('Preferences & known reinforcers', row.preferred_items_activities, true), field('Preference information', row.preference_assessment_notes, true), field('Function', row.primary_function), field('Replacement behavior', row.replacement_behavior, true), field('Desired behavior', row.desired_behavior, true)])}
      ${section('BIP/BSP Strategies', [field('Prevention details', row.prevention_strategies, true), field('Teaching details', row.teaching_strategies, true), field('Reinforcement details', row.reinforcement_system, true), field('Response details', row.response_strategy, true)])}
      ${row.has_crisis_plan ? section('Crisis / Safety Plan', [field('Crisis / Safety Plan', row.crisis_plan, true)]) : ''}
      ${section('Contextual Information', [field('Where the behavior typically occurs', row.typical_settings, true), ...antecedentContext(row).map(item => field(item.label, item.value, true)), field('What typically happens after the behavior', row.typical_consequences, true), field('How staff usually respond right now', row.current_staff_responses, true), field('Situations requested for the game', row.requested_scenarios, true), field('Anything else we should know', row.additional_context, true)])}
      <section class='panel notice'><p class='eyebrow'>Draft Fidelity Targets</p><strong>Review the suggested targets against the BSP.</strong><p>Each target must describe one observable teacher action. Verify against the original BSP.</p><p class='target-extraction-summary'><strong>${targetSummary.total} draft target${targetSummary.total === 1 ? '' : 's'}.</strong>${targetSummary.needs_review ? ` ${targetSummary.needs_review} flagged for closer review.` : ' No vague targets detected.'}</p><div id='targets'>${targets.map(target => `<label class='target-row${target.needs_review ? ' target-needs-review' : ''}'><span>${escapeHtml(target.target_key)}</span><input data-domain='${target.domain}' data-order='${target.sort_order}' value='${escapeHtml(target.description)}' aria-label='${target.target_key}'><span class='print-target'>${escapeHtml(target.description)}</span>${target.needs_review ? `<small class='target-review-note'>Review: ${escapeHtml(target.review_note || 'Clarify this target before approval.')}</small>` : ''}</label>`).join('')}</div></section>
      <section id="intake-accounts" class="panel no-print"><p class="eyebrow">Launch Accounts</p><p>Create these only after the game is published. Creating an account links it to this case and sends that person a secure password-setup email.</p>${accountBox('Teacher Account', row.teacher_email, teacher, 'teacher', converted)}${accountBox('Coach Account', row.coach_email, coach, 'coach', converted)}</section>
      ${converted ? '' : provisionPanel(row, teacher, coach)}${reviewActions(row)}`;
    const intakeContent = state.editingIntake && canEditIntake ? editIntakeForm(row, teacher, coach) : normalIntakeContent;
    state.intakeMessage = '';
    state.intakeDecisionMessage = '';
    const preparedHeader = converted ? renderParticipantHeader(row,state.caseOperations,converted,escapeHtml)
      : `<div class="hero"><div><p class="eyebrow">Submitted Intake</p><h1>${escapeHtml(row.teacher_name)} · ${escapeHtml(row.student_initials)}</h1><p>Request ${escapeHtml(row.request_id)} · Submitted ${formatDate(intakeDate(row))} · <span class="pill">${escapeHtml(row.status)}</span></p></div><div class="safeguard"><strong>Review, not approved BIP content</strong><span>Use the original BSP to verify content and targets.</span></div></div>`;
    const tabs = converted ? `<div class="case-tabs no-print" role="tablist" aria-label="Case detail sections"><button id="intake-tab" class="case-tab" type="button" role="tab" aria-selected="false" aria-controls="intake-panel" tabindex="-1" data-tab="intake">Case Information</button><button id="operations-tab" class="case-tab" type="button" role="tab" aria-selected="false" aria-controls="operations-panel" tabindex="-1" data-tab="operations">Research Record</button><button id="game-creation-tab" class="case-tab" type="button" role="tab" aria-selected="false" aria-controls="game-creation-panel" tabindex="-1" data-tab="game-creation">Game Studio</button></div>` : '';
    $('#detail').innerHTML = `<div class="print-heading"><strong>Mission: Reinforceable</strong><h1>Submitted Intake</h1><p>Request ${escapeHtml(row.request_id)} · Submitted ${formatDate(intakeDate(row))}</p></div>${preparedHeader}${tabs}
      <div id="intake-panel" class="tab-panel intake-workspace" role="tabpanel" aria-labelledby="intake-tab">${intakeContent}</div>
      ${converted ? `<div id="operations-panel" class="tab-panel operations-workspace" role="tabpanel" aria-labelledby="operations-tab">${readinessPanel(converted)}</div><div id="game-creation-panel" class="tab-panel game-creation-workspace" role="tabpanel" aria-labelledby="game-creation-tab">${gameCreationPanel(converted)}</div>` : ''}`;
    bindDetail();
    if (converted) selectCaseTab(preferredTab || state.selectedTab || 'operations');
    show('detail-view');
    if(converted)mountPreparationCase(document.getElementById('participant-preparation-followups'),state,converted.case.id);
    window.scrollTo(0, 0);
  } catch (error) { $('#error-message').textContent = error.message || 'Readiness checks failed.'; show('error-view'); }
}
function selectCaseTab(name, focus = false) {
  const caseTabs = ['intake', 'operations', 'game-creation'];
  if (!caseTabs.includes(name)) return;
  const selected = name;
  state.selectedTab = selected;
  document.querySelectorAll('.case-tab').forEach(tab => {
    const active = tab.dataset.tab === selected;
    tab.setAttribute('aria-selected', String(active)); tab.tabIndex = active ? 0 : -1;
    if (active && focus) tab.focus();
  });
  caseTabs.forEach(tab => { const panel = $(`#${tab}-panel`); if (panel) panel.hidden = tab !== selected; });
  $('#print-intake').hidden = selected !== 'intake';
}
function bindCaseTabs() {
  const tabs = [...document.querySelectorAll('.case-tab')];
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectCaseTab(tab.dataset.tab));
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      selectCaseTab(tabs[next].dataset.tab, true);
    });
  });
}
function testPasswordEligible(converted, email) {
  const caseCode = converted?.case?.case_code || '', participantCode = converted?.participant?.participant_code || '';
  const eligiblePair = (/^CASE-DEMO-/.test(caseCode) && /^MR-DEMO-/.test(participantCode)) || (caseCode === 'CASE-998' && participantCode === 'MR-998');
  return eligiblePair && /@testemail\.com$/i.test(email || '');
}
function accountBox(label, email, result, type, converted) {
  const profileId=result.profileId||null;
  const linked=type==='teacher'
    ? Boolean(profileId&&converted?.participant?.auth_user_id===profileId)
    : Boolean(profileId&&converted?.coach?.coach_user_id===profileId);
  const gamePublished=converted?.protected_content?.present===true;
  const passwordControl = linked && type === 'teacher' && testPasswordEligible(converted, email) ? `<details class="test-password-control"><summary>SET TEST PASSWORD</summary><form id="test-password-form"><label>New test password<input name="password" type="password" minlength="12" maxlength="64" autocomplete="new-password" required></label><label>Confirm test password<input name="confirmation" type="password" minlength="12" maxlength="64" autocomplete="new-password" required></label><button class="primary" type="submit">Set Test Password</button><small>Demo account only. No email is sent.</small><p id="test-password-result" role="status"></p></form></details>` : '';
  let action='';
  let statusLabel='No account yet';
  let statusClass='needs';
  if(linked){
    statusLabel='Ready & linked';
    statusClass='ready';
    if(type==='teacher') action='<button class="primary qa-link" type="button">Create Test Login Link</button><small>QA only. No email is sent.</small>';
  }else if(!converted){
    action='<small>Approve the intake, prepare the case, and publish the game before creating this account.</small>';
  }else if(!gamePublished){
    statusLabel=result.ready?'Account exists · not linked':'No account yet';
    action='<button class="primary create-account" type="button" disabled>Create '+(type==='teacher'?'Teacher':'Coach')+' Account</button><small>Available after the game is published.</small>';
  }else{
    statusLabel=result.ready?'Account exists · ready to link':'No account yet';
    action=`<button class="primary create-account" data-type="${type}" type="button">${result.ready?'Link':'Create'} ${type === 'teacher' ? 'Teacher' : 'Coach'} Account & Send Setup Email</button>`;
  }
  return `<div class="account"><strong>${label}</strong><br><small>${escapeHtml(email)}</small><br><span class="${statusClass}">${escapeHtml(statusLabel)}</span>${action}${type === 'teacher' ? `<div id="qa-result"></div>${passwordControl}` : ''}</div>`;
}
function reviewActions(row) { return row.status === 'submitted' ? `<section class="panel no-print"><h2>Intake decision</h2><p>Approval does not provision a case, activate gameplay, enable reminders, or send email.</p><div class="actions"><button id="approve" class="primary">Approve intake</button><button id="decline" class="primary decline">Decline intake</button></div><p id="action-message" class="message" aria-live="polite"></p></section>` : `<section class="panel no-print"><h2>Intake decision</h2><p id="action-message" class="success-message" role="status">${escapeHtml(state.intakeDecisionMessage || '')}</p><p>Current status: <strong>${escapeHtml(row.status)}</strong></p></section>`; }
function bindDetail() {
  bindCaseTabs();
  bindOperations();
  $('#open-game-creation')?.addEventListener('click', () => {
    selectCaseTab('game-creation');
    $('#game-creation-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#back-to-game-ready')?.addEventListener('click', () => {
    selectCaseTab('operations');
    document.querySelector('[data-operations-stage="setup"]')?.click();
    const preparation=$('#operations-game-ready');if(preparation)preparation.open=true;
    preparation?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  document.querySelectorAll('.go-teacher-account').forEach(button=>button.addEventListener('click', () => {
    selectCaseTab('intake');
    $('#intake-accounts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  document.querySelectorAll('.go-case-information').forEach(button => button.addEventListener('click', () => {
    selectCaseTab('intake');
    $('#intake-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  document.querySelectorAll('.copy-command').forEach(button => button.addEventListener('click', async () => {
    const feedback = button.parentElement.querySelector('.copy-feedback');
    const command = button.parentElement.querySelector('code')?.textContent || '';
    if (!navigator.clipboard?.writeText) {
      feedback.textContent = 'Copy is not available in this browser.';
      return;
    }
    await navigator.clipboard.writeText(command);
    feedback.textContent = 'Copied ✓';
    window.setTimeout(() => { feedback.textContent = ''; }, 2000);
  }));
  document.querySelectorAll('.create-account').forEach(button => button.addEventListener('click', () => createAccount(button.dataset.type, button)));
  $('.qa-link')?.addEventListener('click', generateQaLink);
  $('#test-password-form')?.addEventListener('submit', setTestPassword);
  $('.generate-weekly-checkin')?.addEventListener('click', generateWeeklyCheckin);
  $('#fidelity-scope')?.addEventListener('change', renderFidelityForm);
  $('#fidelity-date')?.addEventListener('change', loadFidelityEvidence);
  $('#fidelity-form')?.addEventListener('submit', submitFidelityReview);
  $('#approve')?.addEventListener('click', () => setStatus('approved'));
  $('#edit-intake')?.addEventListener('click', () => { state.editingIntake = true; openDetail(state.selected.request_id, 'intake'); });
  $('#cancel-edit-intake')?.addEventListener('click', () => { state.editingIntake = false; openDetail(state.selected.request_id, 'intake'); });
  $('#edit-intake-form')?.addEventListener('submit', saveIntakeChanges);
  $('#decline')?.addEventListener('click', () => { if (window.confirm('Decline this intake? This does not delete the submitted context.')) setStatus('declined'); });
  $('#study-id')?.addEventListener('input', event => {
    const match = event.target.value.trim().match(/^MR-(\d{3})$/);
    if (match && !$('#case-code').value) $('#case-code').value = `CASE-${match[1]}`;
  });
  $('#provision-form')?.addEventListener('submit', provisionCase);
  $('#download-case-pdf')?.addEventListener('click', openCaseReport);
  bindMissionBuilder();
  bindSetupAndResources();
  bindPublishedReview();
  if ($('#fidelity-form-wrap')) renderFidelityForm();
}

async function generateWeeklyCheckin(event) {
  const button=event.currentTarget; button.disabled=true;
  try { const result=await adminApi('/api/research-admin-study-day-status',{action:'generate_weekly_qa',case_id:state.readiness.case.id,week_start:button.dataset.weekStart}); const target=$('#weekly-checkin-qa-result'); target.innerHTML=`<strong>No email sent.</strong><br>${result.qualtrics_configured?`<a href="${escapeHtml(result.qualtrics_url)}" target="_blank" rel="noopener">Open QA Qualtrics link</a><br>`:'Qualtrics URL not configured<br>'}<a href="${escapeHtml(result.completion_test_url)}" target="_blank" rel="noopener">Test completion return</a>`; }
  catch(error){ $('#weekly-checkin-qa-result').textContent=error.message; button.disabled=false; }
}

async function saveIntakeChanges(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  // Disabled account emails are intentionally retained rather than reassigned.
  if (!form.has('teacher_email')) form.set('teacher_email', state.selected.teacher_email);
  if (!form.has('coach_email')) form.set('coach_email', state.selected.coach_email);
  const changes = intakeChanges(form, state.selected);
  const missing = missingRequired(changes);
  const message = $('#edit-intake-message');
  if (missing.length) { message.textContent = 'Please complete all required fields.'; return; }
  const wasApproved = state.selected.status === 'approved';
  const { error } = await state.client.rpc('research_admin_update_intake', { target_request_id: state.selected.request_id, intake_changes: changes });
  if (error) { message.textContent = error.message; return; }
  const requestId = state.selected.request_id;
  state.editingIntake = false;
  state.intakeMessage = wasApproved ? 'Intake updated. Review and approve it again.' : 'Intake updated.';
  await loadIntakes();
  await openDetail(requestId, 'intake');
}

function openCaseReport() {
  if (!state.caseOperations || !state.readiness) return;
  const reportWindow = window.open('', '_blank');
  if (!reportWindow) { window.alert('Allow pop-ups to open the Case PDF print window.'); return; }
  reportWindow.opener = null;
  const item = { ...state.caseOperations, case_code: state.readiness.case.case_code, student_alias: state.readiness.case.student_alias, is_test: state.participantReadiness?.is_test === true };
  reportWindow.document.open();
  reportWindow.document.write(renderCaseReport(item, state.readiness, state.fidelity, escapeHtml));
  reportWindow.document.close();
  reportWindow.addEventListener('load', () => reportWindow.print(), { once: true });
}

async function operationRpc(name,args,reload='case',successMessage=''){const {error}=await state.client.rpc(name,args);if(error){window.alert(friendlyBaselineError(error.message));return false;}if(successMessage)state.observerMessage=successMessage;await loadIntakes();if(reload==='home')renderHome();else await openDetail(state.selected.request_id, state.selectedTab);return true;}
function taskArgs(form,caseId){const f=new FormData(form);return {target_case_id:caseId,target_title:f.get('title'),target_category:f.get('category'),target_due_date:f.get('due_date')||null,target_required:f.has('required'),target_note:f.get('note')||null};}
function bindTaskControls(caseId,formSelector='#task-form'){
 const reload=caseId===null?'home':'case';
 $(formSelector)?.addEventListener('submit',event=>{event.preventDefault();operationRpc('research_admin_create_task',taskArgs(event.currentTarget,caseId),reload);});
 const scope=caseId===null?$('#study-wide-tasks'):$('#detail');
 scope?.querySelectorAll('.task-action').forEach(button=>button.addEventListener('click',()=>operationRpc('research_admin_set_task_status',{target_task_id:button.dataset.id,target_status:button.dataset.status},reload)));
}
function bindObserverTeam(){
 $('#observer-form')?.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(event.currentTarget);operationRpc('research_admin_save_observer',{target_observer_id:null,target_observer_code:f.get('code'),target_display_name:f.get('name'),target_observer_type:f.get('type'),target_active:true},'home','Observer saved.');});
 document.querySelectorAll('.observer-edit-form').forEach(form=>form.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(form);operationRpc('research_admin_save_observer',{target_observer_id:form.dataset.id,target_observer_code:f.get('code'),target_display_name:f.get('name'),target_observer_type:f.get('type'),target_active:f.has('active')},'home','Observer saved.');}));
 document.querySelectorAll('.observer-login-form').forEach(form=>form.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(form);operationRpc('research_admin_set_observer_login_email',{target_observer_id:form.dataset.id,target_login_email:String(f.get('email')||'').trim()},'home','Observer login email saved.');}));
 document.querySelectorAll('.provision-observer-account').forEach(button=>button.addEventListener('click',async()=>{button.disabled=true;try{const result=await adminApi('/api/research-admin-create-account',{account_type:'observer',observer_id:button.dataset.id});state.observerMessage=result.created?'Secure observer account created.':'Secure observer account linked and ready.';await loadIntakes();renderHome();}catch(error){window.alert(error.message);button.disabled=false;}}));
 $('#training-form')?.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(event.currentTarget);operationRpc('research_admin_record_observer_training',{target_observer_id:f.get('observer_id'),target_event_type:f.get('event_type'),target_event_date:f.get('event_date'),target_teacher_fidelity_agreement:Number(f.get('teacher')),target_student_behavior_agreement:Number(f.get('student')),target_brief_note:f.get('note')||null},'home');});
}
function bindObservationControls(caseId){
 document.querySelectorAll('.od-view-button').forEach(button=>button.addEventListener('click',async()=>{
   const id=button.dataset.observation;
   const panel=button.parentElement.querySelector('.od-container[data-observation="'+id+'"]');
   if(!panel)return;
   if(!panel.hidden){
     panel.hidden=true;
     button.setAttribute('aria-expanded','false');
     button.textContent='View full observation';
     return;
   }
   panel.id='od-detail-'+id;
   button.setAttribute('aria-controls',panel.id);
   button.setAttribute('aria-expanded','true');
   button.textContent='Hide full observation';
   panel.hidden=false;
   if(panel.dataset.loaded==='true')return;
   panel.classList.add('od-loading');
   panel.textContent='Loading full observation, including fidelity and interval records…';
   button.disabled=true;
   try{
     const {data,error}=await state.client.rpc('research_admin_observation_details',{target_observation_id:id});
     if(error)throw error;
     panel.classList.remove('od-loading');
     panel.innerHTML=renderFullObservation(data)+'<button type="button" class="quiet od-close">Close full observation</button>';
     panel.querySelector('.od-close')?.addEventListener('click',()=>{
       button.click();
       button.scrollIntoView({behavior:'smooth',block:'center'});
     });
     panel.dataset.loaded='true';
   }catch(error){
     panel.classList.remove('od-loading');
     panel.innerHTML='';
     const message=document.createElement('p');
     message.className='od-error';
     message.textContent='Could not load the full observation: '+(error?.message||'Please try again.');
     panel.appendChild(message);
   }finally{
     button.disabled=false;
   }
 }));

 $('#observation-setup-form')?.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(event.currentTarget);operationRpc('research_admin_save_observation_setup',{target_case_id:caseId,target_routine:f.get('routine'),target_behavior_definition:f.get('definition'),target_change_note:f.get('change_note')||null});});
 $('#edit-observation-setup')?.addEventListener('click',()=>{$('#observation-setup-form').hidden=false;$('#observation-setup-form').scrollIntoView({behavior:'smooth',block:'center'});});
 document.querySelectorAll('.record-observation-form').forEach(form=>{const fields=form.querySelector('.ioa-fields'),required=[...fields.querySelectorAll('select,input[type="number"]')];form.querySelectorAll('[name="ioa_collected"]').forEach(input=>input.addEventListener('change',()=>{const selected=form.querySelector('[name="ioa_collected"]:checked').value==='yes';fields.hidden=!selected;required.forEach(field=>{field.required=selected;if(!selected)field.value='';});}));form.querySelector('[name="date"]').addEventListener('change',event=>{const date=event.target.value,phase=(state.caseOperations?.phase_history||[]).filter(x=>x.effective_date<=date).sort((a,b)=>b.effective_date.localeCompare(a.effective_date)||b.recorded_at.localeCompare(a.recorded_at))[0]?.phase;form.querySelector('.phase-helper strong').textContent=phase?phase[0].toUpperCase()+phase.slice(1):'Not determinable';});form.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(form),payload=recordPayload(form);operationRpc('research_admin_record_classroom_observation_summary',{target_case_id:caseId,target_observation_date:f.get('date'),target_primary_observer_id:f.get('primary'),target_secondary_observer_id:f.get('secondary')||null,target_start_time:f.get('start')||null,target_end_time:f.get('end')||null,target_observation_note:f.get('note')||null,target_ioa_note:f.get('ioa_note')||null,target_teacher_fidelity_percent:payload.teacher_fidelity_percent,target_student_target_behavior_percent:payload.student_target_behavior_percent,target_teacher_fidelity_ioa_percent:payload.teacher_fidelity_ioa_percent,target_student_behavior_ioa_percent:payload.student_behavior_ioa_percent});});});
 document.querySelectorAll('.edit-summary-toggle').forEach(button=>button.addEventListener('click',()=>{const form=document.querySelector(`.edit-summary-form[data-observation="${button.dataset.observation}"]`);form.hidden=!form.hidden;if(!form.hidden)form.querySelector('input')?.focus();}));
 document.querySelectorAll('.edit-summary-form').forEach(form=>form.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(form),payload=recordPayload(form);operationRpc('research_admin_revise_classroom_observation_summary',{target_observation_id:form.dataset.observation,target_observation_note:f.get('observation_note')||null,target_ioa_note:f.get('ioa_note')||null,target_correction_reason:f.get('correction_reason'),target_teacher_fidelity_percent:payload.teacher_fidelity_percent,target_student_target_behavior_percent:payload.student_target_behavior_percent,target_teacher_fidelity_ioa_percent:payload.teacher_fidelity_ioa_percent,target_student_behavior_ioa_percent:payload.student_behavior_ioa_percent});}));
}
function bindOperationsStageNavigation(caseId){
 const storageKey=`mr-research-operations-stage:${caseId}`;
 const observationKey=`mr-research-observation-phase:${caseId}`;
 const phaseKeys=['baseline','intervention','maintenance'];
 let selected=resolveParticipantStage(sessionStorage.getItem(storageKey));
 let selectedObservation=phaseKeys.includes(sessionStorage.getItem(observationKey))?sessionStorage.getItem(observationKey):observationPhase(state.caseOperations?.current_phase);
 const renderObservationPhase=()=>{
  document.querySelectorAll('[data-pw-observation-panel]').forEach(panel=>{panel.hidden=selected!=='observations'||panel.dataset.pwObservationPanel!==selectedObservation;});
  document.querySelectorAll('[data-pw-observation-phase]').forEach(button=>{const active=button.dataset.pwObservationPhase===selectedObservation;button.setAttribute('aria-pressed',String(active));button.classList.toggle('active',active);});
 };
 const showStage=(stage,focus=false)=>{
  if(stage==='baseline')selectedObservation='baseline';
  selected=resolveParticipantStage(stage);
  document.querySelectorAll('[data-operations-stage-panel]').forEach(panel=>{panel.hidden=panel.dataset.operationsStagePanel!==selected;});
  document.querySelectorAll('[data-operations-stage]').forEach(button=>{
    const active=button.dataset.operationsStage===selected;
    button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;
    button.classList.toggle('active',active);if(active&&focus)button.focus();
  });
  renderObservationPhase();
  sessionStorage.setItem(storageKey,selected);sessionStorage.setItem(observationKey,selectedObservation);
  const workspace=document.querySelector('.operations-workspace');
  if(workspace)workspace.dataset.activeOperationsStage=selected;
 };
 const tabs=[...document.querySelectorAll('[data-operations-stage]')];
 tabs.forEach((button,index)=>{
  button.addEventListener('click',()=>showStage(button.dataset.operationsStage));
  button.addEventListener('keydown',event=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
   event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
   showStage(tabs[next].dataset.operationsStage,true);
  });
 });
 document.querySelectorAll('[data-pw-observation-phase]').forEach(button=>button.addEventListener('click',()=>{selectedObservation=button.dataset.pwObservationPhase;showStage('observations');}));
 document.querySelectorAll('[data-operations-stage-target]').forEach(button=>button.addEventListener('click',()=>{
  const target=button.dataset.operationsStageTarget;
  if(target==='observations'&&button.dataset.pwPhase)selectedObservation=button.dataset.pwPhase;
  else if(target==='observations')selectedObservation=observationPhase(state.caseOperations?.current_phase);
  showStage(target);
  document.querySelector('.operations-subnav')?.scrollIntoView({behavior:'smooth',block:'start'});
 }));
 document.querySelectorAll('[data-setup-detail-target]').forEach(button=>button.addEventListener('click',()=>{
  const target=document.getElementById(button.dataset.setupDetailTarget);
  if(!target)return;
  showStage(target.dataset.operationsStagePanel||'setup');
  if(target.tagName==='DETAILS')target.open=true;
  target.scrollIntoView({behavior:'smooth',block:'start'});
 }));
 showStage(sessionStorage.getItem(storageKey)||'overview');
}
function bindHistoryFilters(){
 const buttons=[...document.querySelectorAll('[data-history-filter]')];
 const rows=[...document.querySelectorAll('[data-history-category]')];
 if(!buttons.length)return;
 const apply=filter=>{
   let visible=0;
   rows.forEach(row=>{
     const show=filter==='all'||row.dataset.historyCategory===filter;
     row.hidden=!show;
     if(show)visible++;
   });
   buttons.forEach(button=>{
     const active=button.dataset.historyFilter===filter;
     button.classList.toggle('active',active);
     button.setAttribute('aria-pressed',String(active));
   });
   const empty=document.querySelector('.history-filter-empty');
   if(empty) empty.hidden=visible>0;
 };
 buttons.forEach(button=>button.addEventListener('click',()=>apply(button.dataset.historyFilter)));
 apply('all');
}
function bindOperations(){const caseId=state.readiness?.case?.id;if(!caseId)return;bindOperationsStageNavigation(caseId);bindHistoryFilters();
 document.querySelectorAll('.copy-qualtrics-link').forEach(button=>button.addEventListener('click',async()=>{const feedback=button.parentElement.querySelector('.copy-qualtrics-feedback');try{if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable');await navigator.clipboard.writeText(button.dataset.url);feedback.textContent='Teacher link copied.';}catch{feedback.textContent='Clipboard access failed. Copy the link from the field shown.';window.prompt('Copy teacher link:',button.dataset.url);}}));
 bindObservationControls(caseId);
 $('#protocol-form')?.addEventListener('submit',event=>{event.preventDefault();operationRpc('research_admin_set_case_protocol',{target_case_id:caseId,target_stagger_position:Number(new FormData(event.currentTarget).get('position'))});});
 document.querySelectorAll('.checklist-form').forEach(form=>form.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(form);operationRpc('research_admin_record_checklist_status',{target_case_id:caseId,target_item_key:form.dataset.key,target_status:f.get('status'),target_status_date:f.get('status_date'),target_brief_note:f.get('note')||null});}));
 document.querySelectorAll('.measure-form').forEach(form=>form.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(form),status=f.get('status');if(status==='complete'&&!f.get('completed_on')){window.alert('Completion date is required when status is Complete.');return;}operationRpc('research_admin_record_measure',{target_case_id:caseId,target_measure_key:form.dataset.key,target_status:status,target_completed_on:f.get('completed_on')||null,target_external_reference:f.get('external_reference')||null,target_brief_note:f.get('note')||null});}));
 $('#begin-preintervention-series-form')?.addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.currentTarget,fd=new FormData(form);
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  if(!window.confirm('Begin the final 3-session pre-intervention series now?\n\nFuture finalized Baseline observations will be documented as the pre-intervention series. This does not start Intervention.'))return;
  await operationRpc('research_admin_start_preintervention_probe_series',{
    target_case_id:caseId,
    target_effective_date:today,
    target_brief_note:fd.get('note')||null
  });
 });
 $('#start-intervention-form')?.addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.currentTarget,f=new FormData(form),button=form.querySelector('button[type="submit"]');
  if(!window.confirm('Start Intervention now?\n\nThis will record the Intervention phase, activate Mission: Reinforceable game access, and enable daily reminders together. This cannot be backdated.'))return;
  button.disabled=true;
  try{
    await adminApi('/api/research-admin-communication-readiness',{action:'start_intervention',
      case_id:caseId,
      effective_date:f.get('effective_date'),
      baseline_pattern_reviewed:f.has('baseline_pattern_reviewed'),
      recent_series_reviewed:f.get('recent_series_reviewed')==='true'||f.has('recent_series_reviewed'),
      orientation_completed:f.has('orientation_completed'),
      decision_note:f.get('note')
    });
    await openDetail(state.selected.request_id,state.selectedTab);
  }catch(error){
    window.alert(error.message);
    button.disabled=false;
  }
 });
 $('#phase-form')?.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(event.currentTarget);operationRpc('research_admin_record_phase',{target_case_id:caseId,target_phase:f.get('phase'),target_effective_date:f.get('effective_date'),target_decision_note:f.get('note')||null});});
 $('#activate-game-access')?.addEventListener('click',()=>{if(window.confirm('Activate Mission: Reinforceable game access for this teacher?\n\nThis will activate the participant and case for normal teacher gameplay. It will not send email or enable reminders.'))operationRpc('research_admin_set_intervention_game_access',{target_case_id:caseId,target_enabled:true});});
 $('#deactivate-game-access')?.addEventListener('click',()=>{if(window.confirm('Deactivate Mission: Reinforceable game access for this teacher?\n\nThis will deactivate the participant and case and turn off daily reminders. It will not delete study records.'))operationRpc('research_admin_set_intervention_game_access',{target_case_id:caseId,target_enabled:false});});
 $('#withdraw-mr-maintenance')?.addEventListener('click',()=>{if(window.confirm('Withdraw Mission: Reinforceable for Maintenance?\n\nThis turns off teacher game access and daily reminders. It does not delete study records or stop coaching-as-usual.'))operationRpc('research_admin_set_intervention_game_access',{target_case_id:caseId,target_enabled:false});});
 $('#send-account-setup')?.addEventListener('click',async event=>{if(!window.confirm(`${event.currentTarget.textContent}?\n\nThis lets the teacher create a password before Intervention. Mission access stays locked.`))return;const button=event.currentTarget;button.disabled=true;try{await adminApi('/api/research-admin-communication-readiness',{action:'send_account_setup',case_id:caseId,request_id:crypto.randomUUID()});await openDetail(state.selected.request_id,state.selectedTab);}catch(error){window.alert(error.message);await openDetail(state.selected.request_id,state.selectedTab);}});
 $('#send-game-login')?.addEventListener('click',async event=>{if(!window.confirm(`${event.currentTarget.textContent}?\n\nThis sends a private password-setup link. It does not change Game Access or Daily Reminders.`))return;const button=event.currentTarget;button.disabled=true;try{await adminApi('/api/research-admin-communication-readiness',{action:'send_game_login',case_id:caseId,request_id:crypto.randomUUID()});await openDetail(state.selected.request_id,state.selectedTab);}catch(error){window.alert(error.message);await openDetail(state.selected.request_id,state.selectedTab);}});
 document.querySelectorAll('#enable-daily-reminders, #disable-daily-reminders, .reminder-setting-action').forEach(button=>button.addEventListener('click',()=>{const enabled=button.dataset.enabled?button.dataset.enabled==='true':button.id==='enable-daily-reminders';const prompt=enabled?'Enable daily Mission: Reinforceable reminders for this teacher?\n\nThis changes reminder eligibility but does not send an email now.':'Disable daily Mission: Reinforceable reminders for this teacher?\n\nThis changes reminder eligibility but does not send an email now.';if(window.confirm(prompt))setTeacherReminders(caseId,enabled);}));
 $('#toggle-test-participant')?.addEventListener('click',async event=>{const currentlyTest=event.currentTarget.dataset.isTest==='true',next=!currentlyTest,label=next?'mark this participant as TEST':'return this participant to REAL study status';if(!window.confirm(`Confirm: ${label}?\n\nTest participants are excluded from production reminders and dissertation outcomes. Real participants follow normal reminder eligibility.`))return;await operationRpc('research_admin_set_test_participant',{target_case_id:caseId,target_is_test:next});});
 $('#open-weekly-observation-schedule')?.addEventListener('click',()=>{window.history.pushState(null,'','#weekly-schedule-section');renderHome();});
 $('#simulate-test-reminder')?.addEventListener('click',async()=>{const {data,error}=await state.client.rpc('research_admin_simulate_test_reminder',{target_case_id:caseId});const output=$('#simulate-test-reminder-result');if(output)output.textContent=error?error.message:`Result: ${String(data?.outcome||'unknown').replaceAll('_',' ')}${data?.reason?` — ${data.reason}`:''}`;});
 $('#preview-weekly-email')?.addEventListener('click',async()=>{const output=$('#weekly-email-result');try{const result=await adminApi('/api/research-admin-communication-readiness',{action:'preview_weekly_email',case_id:caseId});const preview=window.open('','_blank');if(!preview)throw new Error('Allow pop-ups to preview the email.');preview.opener=null;preview.document.write(result.html);preview.document.close();}catch(error){output.textContent=error.message;}});
 $('#send-weekly-test')?.addEventListener('click',async event=>{if(!window.confirm('Send this weekly recap to your signed-in Research Admin email?'))return;event.currentTarget.disabled=true;const output=$('#weekly-email-result');try{const result=await adminApi('/api/research-admin-communication-readiness',{action:'send_weekly_test',case_id:caseId});output.textContent=`Test sent to ${result.recipient}.`; }catch(error){output.textContent=error.message;event.currentTarget.disabled=false;}});
 document.querySelectorAll('.study-status-correction').forEach(form=>form.addEventListener('submit',async event=>{event.preventDefault();const reason=new FormData(form).get('reason');const {data:{user}}=await state.client.auth.getUser();const {error}=await state.client.rpc('research_admin_correct_study_day_status',{target_event_id:form.dataset.eventId,target_reason:reason==='clear'?null:reason,target_actor_id:user.id});if(error)window.alert(error.message);else await openDetail(state.selected.request_id,state.selectedTab);}));
 $('#generate-study-status-qa')?.addEventListener('click',async()=>{const output=$('#study-status-qa-result');try{const result=await adminApi('/api/research-admin-study-day-status',{action:'generate_qa',case_id:caseId});output.innerHTML=`No email sent. <a href="${escapeHtml(result.urls.teacher_unavailable_url)}" target="_blank" rel="noopener">Excuse me from today</a>`;}catch(error){output.textContent=error.message;}});
 bindTaskControls(caseId);
 document.querySelectorAll('.coaching-form').forEach(form=>form.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(event.currentTarget),focuses=f.getAll('focus').filter(x=>COACHING_FOCUSES.includes(x));if(!focuses.length){window.alert('Select at least one coaching focus.');return;}operationRpc('research_admin_record_coaching_contact',{target_case_id:caseId,target_contact_date:f.get('date'),target_format:f.get('format'),target_provider_role:f.get('provider'),target_focuses:focuses,target_approximate_duration_minutes:f.get('duration')?Number(f.get('duration')):null,target_brief_note:f.get('note')||null});}));
 $('#event-form')?.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(event.currentTarget);operationRpc('research_admin_record_study_event',{target_case_id:caseId,target_event_date:f.get('date'),target_event_type:f.get('type'),target_brief_note:f.get('note'),target_affects_observation:f.has('affects_observation'),target_affects_mr_exposure:f.has('affects_mr_exposure'),target_affects_phase_interpretation:f.has('affects_phase_interpretation'),target_action_taken:f.get('action_taken')||null});});
 document.querySelectorAll('.resolve-event').forEach(button=>button.addEventListener('click',()=>{const action=window.prompt('Action taken (optional). Existing action is retained if left blank.','');if(action!==null)operationRpc('research_admin_resolve_study_event',{target_event_id:button.dataset.id,target_action_taken:action||null});}));
}

async function recordSignoff(event) {
  const button = event.currentTarget;
  const version = Number(button.dataset.contentVersion);
  if (!Number.isInteger(version) || version < 1) { $('#signoff-message').textContent = 'The protected version is missing. Reload before reviewing.'; return; }
  if (!window.confirm(`Mark this review complete for protected content version v${version}?`)) return;
  button.disabled = true;
  const { error } = await state.client.rpc('research_admin_record_case_signoff', {
    target_case_id: state.readiness.case.id,
    target_protected_content_version: version,
    target_review_type: button.dataset.reviewType
  });
  if (error) { $('#signoff-message').textContent = error.message; button.disabled = false; return; }
  await openDetail(state.selected.request_id, state.selectedTab);
}

async function adminApi(path, body) {
  const { data: { session } } = await state.client.auth.getSession();
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed');
  return result;
}
async function communicationReadiness(caseId){
  const {data:{session}}=await state.client.auth.getSession();
  const response=await fetch(`/api/research-admin-communication-readiness${caseId?`?case_id=${encodeURIComponent(caseId)}`:''}`,{headers:{Authorization:`Bearer ${session?.access_token||''}`}});
  const result=await response.json();if(!response.ok)throw new Error(result.error||'Communication readiness unavailable');return result;
}
async function setTeacherReminders(caseId,enabled){
  try{await adminApi('/api/research-admin-set-teacher-reminders',{case_id:caseId,enabled});await loadIntakes();await openDetail(state.selected.request_id,state.selectedTab);}
  catch(error){window.alert(error.message);}
}
async function createAccount(type, button) {
  button.disabled = true;
  try { await adminApi('/api/research-admin-create-account', { request_id: state.selected.request_id, account_type: type }); await openDetail(state.selected.request_id, state.selectedTab); }
  catch (error) { button.insertAdjacentHTML('afterend', `<p class="message">${escapeHtml(error.message)}</p>`); button.disabled = false; }
}
async function generateQaLink(event) {
  event.currentTarget.disabled = true;
  try {
    const result = await adminApi('/api/research-admin-qa-link', { request_id: state.selected.request_id });
    state.qaLink = result.action_link;
    $('#qa-result').innerHTML = `<label>Temporary test link<input value="${escapeHtml(state.qaLink)}" readonly></label><button id="copy-qa-link" class="quiet" type="button">Copy Link</button>`;
    $('#copy-qa-link').addEventListener('click', () => navigator.clipboard.writeText(state.qaLink));
  } catch (error) { $('#qa-result').textContent = error.message; event.currentTarget.disabled = false; }
}
async function setTestPassword(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const password = form.elements.password.value;
  const message = $('#test-password-result');
  if (password !== form.elements.confirmation.value) { message.textContent = 'Passwords do not match.'; return; }
  const button = form.querySelector('button'); button.disabled = true;
  try {
    const result = await adminApi('/api/research-admin-set-test-password', { request_id: state.selected.request_id, password });
    form.reset();
    message.textContent = result.warning || 'Test password set. You can now use the normal Teacher Login.';
  } catch (error) { message.textContent = error.message; button.disabled = false; }
}
async function setLegacyTestPassword(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const password = form.elements.password.value;
  const message = form.querySelector('.legacy-test-password-result');
  if (password !== form.elements.confirmation.value) { message.textContent = 'Passwords do not match.'; return; }
  const button = form.querySelector('button'); button.disabled = true;
  try {
    const result = await adminApi('/api/research-admin-set-test-password', { case_id: form.dataset.caseId, password });
    form.reset();
    message.textContent = result.warning || 'Test password set. You can now use the normal Teacher Login.';
  } catch (error) { message.textContent = error.message; button.disabled = false; }
}

function reviewedTargets() {
  return Array.from(document.querySelectorAll('#targets input')).map(input => ({ domain: input.dataset.domain, description: input.value.trim() })).filter(item => item.description);
}
function provisionPanel(row) {
  if (row.status !== 'approved') return '<section class="panel no-print"><h2>Prepare Case & Game</h2><p class="needs">Approve this intake before preparing the case.</p></section>';
  return `<section class="panel notice no-print"><h2>Prepare Case & Game</h2><p>Create the study ID, student alias, and final fidelity targets first. Teacher and coach accounts come later, after the game is published.</p><form id="provision-form"><label>Study ID <small>— Example: MR-001</small><input id="study-id" name="study_id" required pattern="MR-[0-9]{3}" autocomplete="off"></label><label>Case code <small>— filled from Study ID</small><input id="case-code" name="case_code" required pattern="CASE-[0-9]{3}" autocomplete="off"></label><label>Student game alias <small>— Example: Kai</small><input id="student-alias" name="student_alias" required autocomplete="off"></label><small>Use a pseudonym. Do not enter the student's full name.</small><label class="check-option"><input name="is_test" type="checkbox"> QA / test case — exclude from dissertation outcomes</label><button class="primary">Prepare Case</button><p id="provision-message" class="message" aria-live="polite"></p></form><p class="off">Preparing the case does not create accounts, send email, activate the game, or enable reminders.</p></section>`;
}
async function provisionCase(event) {
  event.preventDefault();
  if (!window.confirm('Prepare this case? No accounts or emails will be created yet, and game access/reminders will stay off.')) return;
  const form = new FormData(event.currentTarget); const button = event.currentTarget.querySelector('button'); button.disabled = true;
  const args = { target_request_id: state.selected.request_id, study_id: String(form.get('study_id')).trim(), new_case_code: String(form.get('case_code')).trim(), student_game_alias: String(form.get('student_alias')).trim(), reviewed_targets: reviewedTargets(), target_is_test: form.has('is_test') };
  const { data, error } = await state.client.rpc('provision_intake_case_v2', args);
  if (error) { $('#provision-message').textContent = error.message; button.disabled = false; return; }
  const caseId = data?.[0]?.case_id;
  state.selected.status = 'converted'; state.selected.converted_case_id = caseId;
  await ensureWeeklyQualtricsTasks(caseId);
  await openDetail(state.selected.request_id, state.selectedTab);
}
async function ensureWeeklyQualtricsTasks(caseId) {
  const results = await Promise.allSettled([
    state.client.rpc('research_admin_ensure_weekly_qualtrics_study_task'),
    state.client.rpc('research_admin_ensure_weekly_qualtrics_case_task', { target_case_id: caseId })
  ]);
  const failures = results.filter(result => result.status === 'rejected' || result.value?.error);
  if (failures.length) console.warn('Weekly Qualtrics operational tasks will be retried on the next Research Operations load.');
  return failures.length === 0;
}
async function ensureWeeklyQualtricsStudyTask() {
  const result = await Promise.allSettled([state.client.rpc('research_admin_ensure_weekly_qualtrics_study_task')]);
  const ready = result[0].status === 'fulfilled' && !result[0].value?.error;
  if (!ready) console.warn('Weekly Qualtrics study task will be retried on the next Research Operations load.');
  return ready;
}
async function loadReadiness(requestId) {
  const { data, error } = await state.client.rpc('research_admin_case_readiness', { target_request_id: requestId });
  if (error) throw error;
  await ensureWeeklyQualtricsTasks(data.case.id);
  const { data: fidelity, error: fidelityError } = await state.client.rpc('research_admin_procedural_fidelity_dashboard', { target_case_id: data.case.id });
  if (fidelityError) throw fidelityError; state.fidelity = fidelity; state.readiness = data;
  const {data:operations,error:operationsError}=await state.client.rpc('research_admin_operations_dashboard',{target_case_id:data.case.id}); if(operationsError) throw operationsError;
  const [{data:observationData,error:observationError},{data:observationSchedule,error:observationScheduleError},{data:observationSlots,error:observationSlotsError}]=await Promise.all([
    state.client.rpc('research_admin_observation_dashboard',{target_case_id:data.case.id}),
    state.client.from('research_case_observation_schedule').select('*').eq('case_id',data.case.id).maybeSingle(),
    state.client.from('research_observation_schedule_slots').select('*').eq('case_id',data.case.id).order('observation_date',{ascending:true})
  ]);
  if(observationError)throw observationError;
  if(observationScheduleError)throw observationScheduleError;
  if(observationSlotsError)throw observationSlotsError;
  observationData.schedule=observationSchedule||null;
  observationData.schedule_slots=observationSlots||[];
  const {data:participantReadiness,error:participantReadinessError}=await state.client.rpc('research_admin_participant_readiness',{target_case_id:data.case.id});if(participantReadinessError)throw participantReadinessError;state.participantReadiness=participantReadiness;
  state.qaGameAccess = {};
  if (participantReadiness?.is_test === true) {
    const { data: qaGameAccess, error: qaGameAccessError } = await state.client.rpc('research_admin_qa_game_access_status', { target_case_id:data.case.id });
    if (qaGameAccessError) throw qaGameAccessError;
    state.qaGameAccess = qaGameAccess || {};
  }
  const participantId=fidelity.participant_id; const {data:weeklyCheckins,error:weeklyError}=await state.client.rpc('research_admin_weekly_checkins',{target_participant_id:participantId,target_case_id:data.case.id}); if(weeklyError)throw weeklyError;
  const { data: authoring, error: authoringError } = await state.client.rpc('research_admin_game_authoring_workspace', { target_case_id: data.case.id });
  state.authoringWorkspace = authoringError ? null : authoring;
  state.setupDraft = state.authoringWorkspace ? setupFromWorkspace(state.authoringWorkspace) : null;
  state.resourceDraft = state.authoringWorkspace ? resourcesFromWorkspace(state.authoringWorkspace) : null;
  state.authoringLoadError = authoringError?.message || '';
  const { data: publishedVersion, error: versionError } = await state.client.rpc('research_admin_game_publish_status', { target_case_id: data.case.id });
  if (versionError) throw versionError;
  state.publishedSource = publishedVersion || null;
  try { state.communications = await communicationReadiness(data.case.id); } catch { state.communications = { teacher_reminder_system_enabled: false, game_login_email_enabled: false, weekly_qualtrics_configured: false, weekly_recap_system_enabled: false }; }
  let studyDayStatus={history:[],current:[]};try{studyDayStatus=await adminApi('/api/research-admin-study-day-status',{action:'history',case_id:data.case.id});}catch{}
  state.caseOperations=operations.cases?.[0];state.caseOperations.weekly_checkins=weeklyCheckins||[];state.caseOperations.weekly_qualtrics_configured=state.communications.weekly_qualtrics_configured===true;state.caseOperations.fidelity_targets=state.authoringWorkspace?.fidelity_targets||[];state.caseOperations.observation_data=observationData;state.caseOperations.study_day_status=studyDayStatus; return data;
}
function readinessPanel(data) {
  const manifest=state.authoringWorkspace&&draftRevisionManifest(state.authoringWorkspace),source=state.publishedSource;
  const publishedManifest=source&&{setup_revision_id:source.source_setup_revision_id,resource_revision_id:source.source_resource_revision_id,missions:source.source_mission_revision_manifest};
  const draftChanged=Boolean(source&&manifest&&!sameDraftRevisionManifest(manifest,publishedManifest));
  const participantSetupInner=renderParticipantReadiness(state.participantReadiness,escapeHtml,{productionEmailDelivery:state.communications.teacher_reminder_system_enabled===true,weeklyEmail:state.communications.weekly_email}).replace('class="panel operations-section"','class="operations-section participant-readiness-inner"');
  const participantSetup=`<details id="participant-setup-details" class="panel setup-detail-panel"><summary><span>Teacher Account &amp; Communications</span><small>Account linkage, game access readiness, daily reminders, and weekly teacher email</small></summary><div class="setup-detail-body"><button type="button" class="quiet go-teacher-account">Open Teacher Account Controls</button><p class="neutral-note">Create teacher accounts in Intake Information → Accounts.</p>${participantSetupInner}</div></details>`;
  return renderOperations({...state.caseOperations,case_code:data.case.case_code},{...data,teacher_account_ready:state.accounts.teacher?.ready===true},escapeHtml,{teacherReminderSystemEnabled:state.communications.teacher_reminder_system_enabled===true,gameLoginEmailEnabled:state.communications.game_login_email_enabled===true,accountSetupEmailStatus:state.communications.account_setup_email_status,gameLoginEmailStatus:state.communications.game_login_email_status,weeklyRecapSystemEnabled:state.communications.weekly_recap_system_enabled===true,unpublishedDraftChanges:draftChanged,qualtricsMeasures:state.communications.qualtrics_measures})
    .replace('<!-- PARTICIPANT_READINESS -->',participantSetup)
    .replace('<!-- INTERVENTION_FIDELITY -->',fidelityPanel());
}
function gameCreationPanel(data) {
  const manifest = state.authoringWorkspace && draftRevisionManifest(state.authoringWorkspace);
  const source = state.publishedSource;
  const publishedManifest=source&&{setup_revision_id:source.source_setup_revision_id,resource_revision_id:source.source_resource_revision_id,missions:source.source_mission_revision_manifest};
  const draftChanged = Boolean(source&&manifest&&!sameDraftRevisionManifest(manifest,publishedManifest));
  const published = { protected_content: data.protected_content, resource_map: data.resource_map, checklist: state.caseOperations?.checklist, case_code: state.authoringWorkspace?.case?.case_code || data.case?.case_code || '', draft_changed: draftChanged, teacher_email: state.selected?.teacher_email || '', teacher_account_linked: Boolean(state.accounts.teacher?.profileId && data.participant?.auth_user_id === state.accounts.teacher.profileId), participant_is_test: data.participant?.is_test === true || state.participantReadiness?.is_test === true, email_enabled: state.communications?.game_login_email_enabled === true, phase: state.caseOperations?.current_phase || 'prebaseline', qa_game_access_enabled: state.qaGameAccess?.qa_access_enabled === true, qa_email_enabled: state.qaGameAccess?.qa_email_enabled === true, qa_email_start_date: state.qaGameAccess?.qa_email_start_date || null };
  return renderGameCreation(state.authoringWorkspace, state.missionSelection, state.missionDraft, state.missionNav, state.missionMessage, published, state.authoringLoadError, state.setupDraft, state.resourceDraft, state.setupMessage, state.resourceMessage, state.fullDraftCheck, state.publishResult);
}

function redrawGameCreation(scrollToMissionBuilder = false) {
  const panel = $('#game-creation-panel');
  if (!panel) return;

  const resourceBuilderWasOpen = Boolean(panel.querySelector('.resource-map-builder')?.open);
  const focusedResourceSection = document.activeElement?.closest?.('.resource-section') || null;
  const resourceAnchorKey = focusedResourceSection?.dataset.sectionKey || null;
  const resourceAnchorTop = focusedResourceSection?.getBoundingClientRect().top ?? null;

  state.resourceOpenSections = captureResourceOpenSections(panel);
  panel.innerHTML = gameCreationPanel(state.readiness);
  bindMissionBuilder();
  bindSetupAndResources();
  bindPublishedReview();

  const refreshedResourceBuilder = panel.querySelector('.resource-map-builder');
  if (refreshedResourceBuilder && resourceBuilderWasOpen) refreshedResourceBuilder.open = true;
  restoreResourceOpenSections(panel, state.resourceOpenSections);

  if (resourceAnchorKey && Number.isFinite(resourceAnchorTop)) {
    window.requestAnimationFrame(() => {
      const refreshedAnchor = panel.querySelector(`.resource-section[data-section-key="${resourceAnchorKey}"]`);
      if (!refreshedAnchor) return;
      window.scrollBy(0, refreshedAnchor.getBoundingClientRect().top - resourceAnchorTop);
    });
  }

  if (scrollToMissionBuilder) document.querySelector('.mission-builder')?.scrollIntoView({
    behavior: 'smooth',
    block: 'start'
  });
}
function captureSetupAndResourceForms() {
  const root = $('#game-creation-panel');
  if (!root) return;
  if (state.setupDraft) {
    if ($('#classroom-label')) state.setupDraft.classroomLabel = $('#classroom-label').value.trim();
    if ($('#bip-briefing')) state.setupDraft.bipBriefing = $('#bip-briefing').value;
  }
  if (state.resourceDraft) captureResourceMap(root, state.resourceDraft);
}
function preserveAllAuthoringForms() {
  const root = $('#game-creation-panel');
  if (root && state.missionDraft) captureMission(root, state.missionDraft, state.missionNav);
  captureSetupAndResourceForms();
}
function bindSetupAndResources() {
  $('#save-game-setup')?.addEventListener('click', saveGameSetup);
  $('#save-case-fidelity-targets')?.addEventListener('click', saveCaseFidelityTargets);
  $('#add-case-fidelity-target')?.addEventListener('click', addCaseFidelityTargetRow);
  document.querySelectorAll('.remove-case-fidelity-target:not(:disabled)').forEach(button=>button.addEventListener('click',()=>button.closest('.case-fidelity-target-row')?.remove()));
  $('#save-resource-map')?.addEventListener('click', saveResourceMap);
  $('#check-full-draft')?.addEventListener('click', checkFullDraft);
  $('#publish-protected-version')?.addEventListener('click', publishProtectedVersion);
  $('#preview-full-draft')?.addEventListener('click', event => window.open(fullDraftPreviewUrl(event.currentTarget.dataset.caseCode), '_blank', 'noopener'));
  document.querySelectorAll('[data-check-nav="setup"]').forEach(button => button.addEventListener('click', () => $('.game-setup')?.scrollIntoView({ behavior: 'smooth', block: 'start' })));
  document.querySelectorAll('[data-check-mission-type]').forEach(button => button.addEventListener('click', () => document.querySelector(`.mission-slot[data-mission-type="${button.dataset.checkMissionType}"][data-slot-number="${button.dataset.checkSlot}"]`)?.click()));
  document.querySelectorAll('[data-check-resource]').forEach(button => button.addEventListener('click', () => { const section = document.querySelector(`.resource-section[data-section-key="${button.dataset.checkResource}"]`); if (section) { section.open = true; section.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }));
  document.querySelectorAll('[data-add-block]').forEach(select => select.addEventListener('change', () => {
    if (!select.value) return; preserveAllAuthoringForms();
    const blocks = state.resourceDraft.sections[select.closest('.resource-section').dataset.sectionKey].blocks;
    blocks.push(select.value === 'paragraph' || select.value === 'heading' ? { type: select.value, text: '' } : select.value === 'callout' ? { type: 'callout', label: '', text: '' } : select.value === 'list' ? { type: 'list', items: [''] } : { type: 'definitionList', items: [{ term: '', definition: '' }] });
    redrawGameCreation();
  }));
  document.querySelectorAll('[data-block-action]').forEach(button => button.addEventListener('click', () => {
    preserveAllAuthoringForms(); const card = button.closest('.resource-block'), blocks = state.resourceDraft.sections[button.closest('.resource-section').dataset.sectionKey].blocks, index = Number(card.dataset.blockIndex), action = button.dataset.blockAction;
    if (action === 'remove') blocks.splice(index, 1); else if (action === 'up' && index > 0) [blocks[index - 1], blocks[index]] = [blocks[index], blocks[index - 1]]; else if (action === 'down' && index < blocks.length - 1) [blocks[index + 1], blocks[index]] = [blocks[index], blocks[index + 1]]; redrawGameCreation();
  }));
  document.querySelectorAll('[data-item-add]').forEach(button => button.addEventListener('click', () => { preserveAllAuthoringForms(); const card = button.closest('.resource-block'), block = state.resourceDraft.sections[button.closest('.resource-section').dataset.sectionKey].blocks[Number(card.dataset.blockIndex)]; block.items.push(block.type === 'list' ? '' : { term: '', definition: '' }); redrawGameCreation(); }));
  document.querySelectorAll('[data-item-remove]').forEach(button => button.addEventListener('click', () => { preserveAllAuthoringForms(); const card = button.closest('.resource-block'), block = state.resourceDraft.sections[button.closest('.resource-section').dataset.sectionKey].blocks[Number(card.dataset.blockIndex)]; block.items.splice(Number(button.closest('.resource-item').dataset.itemIndex), 1); redrawGameCreation(); }));
}
function bindMissionBuilder() {
  // One safe uploader for full existing drafts, single new missions and
  // case-scoped reviewer patches. A dropdown is an explicit destination
  // confirmation, never permission to silently change case/slot IDs.
  let pendingReview = null;
  const invalidateReview = () => {
    pendingReview = null;
    const save = $('#save-mission-upload');
    if (save) save.disabled = true;
    const report = $('#mission-upload-report');
    if (report) report.textContent = 'Selection changed. Review the mission before saving.';
  };
  $('#mission-upload-file')?.addEventListener('change', invalidateReview);
  $('#mission-upload-slot')?.addEventListener('change', invalidateReview);
  $('#review-mission-upload')?.addEventListener('click', async event => {
    const button = event.currentTarget, report = $('#mission-upload-report');
    const save = $('#save-mission-upload');
    pendingReview = null;
    if (save) save.disabled = true;
    button.disabled = true;
    try {
      const file = $('#mission-upload-file')?.files?.[0];
      if (!file || file.size > 5 * 1024 * 1024) {
        throw new Error('Choose one complete mission JSON (.json) file smaller than 5 MB.');
      }
      const slotValue = $('#mission-upload-slot')?.value || '';
      const match = /^(daily|wild|crisis):(\d{1,2})$/.exec(slotValue);
      if (!match) throw new Error('Choose the target Daily, Mystery or Crisis mission slot.');
      const caseId = state.authoringWorkspace?.case?.id;
      if (!caseId) throw new Error('Select a Research Admin case first.');
      const payload = JSON.parse(await file.text());
      const { data: workspace, error } = await state.client.rpc('research_admin_game_authoring_workspace', { target_case_id: caseId });
      if (error) throw error;
      const reviewed = prepareMissionUpload(payload, workspace, {
        mission_type: match[1], slot_number: Number(match[2])
      });
      pendingReview = reviewed;
      report.textContent = reviewed.report;
      if (save) save.disabled = false;
    } catch (error) {
      report.textContent = 'Review failed. NOTHING WAS SAVED.\n' + (error?.message || error);
    } finally {
      button.disabled = false;
    }
  });
  $('#save-mission-upload')?.addEventListener('click', async event => {
    const button = event.currentTarget, report = $('#mission-upload-report');
    const reviewed = pendingReview;
    if (!reviewed) { report.textContent = 'Choose a file, select its slot, and review it first.'; return; }
    const routeChanges = reviewed.prepared?.routeChanges || [];
    const changes = reviewed.prepared?.changes?.length || (reviewed.kind === 'new' ? 'Complete new mission' : '—');
    const approved = window.confirm(
      'Save this PRIVATE researcher QA draft?\n\n'
      + reviewed.case_code + ' — ' + reviewed.mission_type.toUpperCase() + ' ' + reviewed.slot_number
      + '\n' + reviewed.title
      + '\nSource revision: ' + (reviewed.expected_revision_id || 'new slot')
      + '\nChanged fields: ' + changes
      + (routeChanges.length ? '\nATTENTION: Route changes:\n' + routeChanges.join('\n') : '\nNo routing changes noted.')
      + '\n\nThis does NOT approve clinical content, publish the game, enable access, or send emails.'
    );
    if (!approved) { report.textContent = 'Save canceled. No mission changed.\n\n' + reviewed.report; return; }
    button.disabled = true;
    pendingReview = null;
    try {
      const readWorkspace = async () => {
        const { data, error } = await state.client.rpc('research_admin_game_authoring_workspace', { target_case_id: reviewed.case_id });
        if (error) throw error;
        return data;
      };
      const result = await saveMissionUpload(reviewed, readWorkspace, async revision => {
        const { data, error } = await state.client.rpc('research_admin_save_mission_draft', {
          target_case_id: reviewed.case_id,
          target_mission_type: revision.mission_type,
          target_slot_number: revision.slot_number,
          target_mission: revision.mission
        });
        if (error) throw error;
        return data;
      });
      state.authoringWorkspace = await readWorkspace();
      state.missionSelection = { mission_type: reviewed.mission_type, slot_number: reviewed.slot_number };
      state.missionDraft = normalizeMission(
        missionFromDraft(latestDraft(state.authoringWorkspace, reviewed.mission_type, reviewed.slot_number)),
        reviewed.case_code, reviewed.mission_type, reviewed.slot_number
      );
      state.missionNav = { decision: 1, branch: 'supported' };
      state.missionMessage = 'QA draft saved and verified. Select Play Saved Mission.';
      state.fullDraftCheck = null;
      state.validatedRevisionManifest = null;
      state.publishResult = null;
      state.selectedTab = 'game-creation';
      redrawGameCreation();
      const newReport = $('#mission-upload-report');
      if (newReport) newReport.textContent = 'SAVED AND VERIFIED — ' + reviewed.mission_type.toUpperCase() + ' '
        + reviewed.slot_number + '\nNew QA revision: ' + result.revision_id
        + '\nSelect Play Saved Mission to test it. Nothing has been published or released.';
    } catch (error) {
      report.textContent = 'SAVE NOT VERIFIED. Reload Research Admin and inspect the latest mission revision before retrying.\n'
        + (error?.message || error);
    }
  });
  $('#back-to-game-ready')?.addEventListener('click', () => { selectCaseTab('operations'); $('#operations-game-ready')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  document.querySelectorAll('.mission-slot').forEach(button => button.addEventListener('click', () => {
    preserveAllAuthoringForms();
    const mission_type = button.dataset.missionType, slot_number = Number(button.dataset.slotNumber);
    state.missionSelection = { mission_type, slot_number };
    const row = latestDraft(state.authoringWorkspace, mission_type, slot_number);
    state.missionDraft = normalizeMission(missionFromDraft(row), state.authoringWorkspace.case.case_code, mission_type, slot_number);
    state.missionNav = { decision: 1, branch: 'supported' }; state.missionMessage = ''; redrawGameCreation(true);
  }));
  document.querySelectorAll('[data-decision]').forEach(button => button.addEventListener('click', () => { preserveAllAuthoringForms(); state.missionNav.decision = Number(button.dataset.decision); state.missionNav.branch = 'supported'; redrawGameCreation(); }));
  document.querySelectorAll('[data-branch]').forEach(button => button.addEventListener('click', () => { preserveAllAuthoringForms(); state.missionNav.branch = button.dataset.branch; redrawGameCreation(); }));

  const sceneOrder = [
    { decision:1, branch:'supported' },
    ...[2,3,4,5].flatMap(decision => ['supported','wobbly','escalated'].map(branch => ({ decision, branch })))
  ];
  const moveSimpleScene = direction => {
    preserveAllAuthoringForms();
    const currentIndex = sceneOrder.findIndex(item => item.decision===state.missionNav.decision && item.branch===state.missionNav.branch);
    const nextIndex = Math.max(0,Math.min(sceneOrder.length-1,currentIndex+direction));
    state.missionNav = { ...sceneOrder[nextIndex] };
    redrawGameCreation();
    document.querySelector('.simple-decision-editor')?.scrollIntoView({ behavior:'smooth', block:'start' });
  };
  document.querySelector('[data-simple-prev]')?.addEventListener('click',()=>moveSimpleScene(-1));
  document.querySelector('[data-simple-next]')?.addEventListener('click',()=>moveSimpleScene(1));

  $('#save-mission-draft')?.addEventListener('click', saveMissionDraft);
}
function bindPublishedReview() {

  $('#launch-go-publish')?.addEventListener('click', event => {
    const target = event.currentTarget.dataset.target === 'reviews' ? document.querySelector('.published-game-review') : (document.querySelector('.full-draft-check') || document.querySelector('.published-game-review'));
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#launch-toggle-qa-access')?.addEventListener('click', async event => {
    const enabling=event.currentTarget.dataset.enabled!=='true';
    if(!window.confirm((enabling?'Enable':'Disable')+' independent QA gameplay for this test teacher?\n\nThis does not change Intervention phase, dissertation data, or production reminders.')) return;
    await operationRpc('research_admin_set_qa_game_access',{
      target_case_id:state.readiness.case.id,target_enabled:enabling
    },'case',enabling?'QA game access enabled.':'QA game access disabled.');
  });
  $('#launch-toggle-qa-email')?.addEventListener('click', async event => {
    const enabling=event.currentTarget.dataset.enabled!=='true';
    if(!window.confirm((enabling?'Enable':'Disable')+' QA-only daily prompt and Friday recap emails for this teacher?\n\nQA emails use the existing daily and Friday cron schedules, but are isolated from dissertation recipients. Automatic sending starts next Monday by default; send-now tests are separate. No study phase changes.')) return;
    await operationRpc('research_admin_set_qa_email_delivery',{
      target_case_id:state.readiness.case.id,target_enabled:enabling
    },'case',enabling?'QA email delivery enabled.':'QA email delivery disabled.');
  });
  async function sendQaEmail(button,type) {
    const email=state.selected?.teacher_email||'this QA teacher';
    if(!window.confirm('Send the '+(type==='daily'?'daily mission prompt':'weekly quest recap with its survey link')+
      ' to '+email+' now?\n\nThis is QA only; it cannot count as a dissertation reminder or weekly report.'))return;
    const message=$('#teacher-launch-message');
    button.disabled=true;
    message.textContent='Sending QA '+type+' email...';
    try{
      const result=await adminApi('/api/research-admin-communication-readiness',{
        action:type==='daily'?'send_qa_daily':'send_qa_weekly',case_id:state.readiness.case.id
      });
      message.textContent=result.sent===1
        ?'QA '+type+' email accepted and recorded by Resend.'
        :result.skipped>0?'This QA '+type+' email was already sent for the current study date/week.'
        :'QA email could not be sent. See the delivery check.';
    }catch(error){
      message.textContent='QA email not sent: '+error.message;
    }finally{button.disabled=false;}
  }
  $('#launch-send-qa-daily')?.addEventListener('click',event=>sendQaEmail(event.currentTarget,'daily'));
  $('#launch-send-qa-weekly')?.addEventListener('click',event=>sendQaEmail(event.currentTarget,'weekly'));
  $('#launch-go-access')?.addEventListener('click', () => {
    selectCaseTab('operations');
    const details = $('#participant-setup-details');
    if (details) details.open = true;
    ($('#activate-game-access') || details || $('#operations-game-ready'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#launch-create-account')?.addEventListener('click', event => {
    const email = state.selected?.teacher_email || 'the linked teacher';
    if (!window.confirm('Create or link the teacher account and email a secure password-setup link to ' + email + '?\n\nThis will not activate the game or reminders.')) return;
    createAccount('teacher', event.currentTarget);
  });
  $('#launch-resend-setup')?.addEventListener('click', async event => {
    const email = state.selected?.teacher_email || 'the linked teacher';
    if (!window.confirm('Resend the password-setup email to ' + email + '?\n\nThis sends another secure link. It will not activate gameplay.')) return;
    const button = event.currentTarget, message = $('#teacher-launch-message');
    button.disabled = true; message.textContent = 'Sending password-setup email…';
    try {
      await adminApi('/api/research-admin-communication-readiness', { action: 'send_account_setup', case_id: state.readiness.case.id, request_id: crypto.randomUUID() });
      message.textContent = 'Password-setup email accepted for delivery through Resend.';
    } catch (error) {
      message.textContent = 'Account email not sent: ' + error.message;
    } finally { button.disabled = false; }
  });
  $('#launch-send-orientation')?.addEventListener('click', async event => {
    const email = state.selected?.teacher_email || 'the linked teacher';
    if (!window.confirm('Send the optional Mission: Reinforceable orientation email to ' + email + '?\n\nThis does not activate game access or daily reminders.')) return;
    const button = event.currentTarget, message = $('#teacher-launch-message');
    button.disabled = true; message.textContent = 'Sending orientation email…';
    try {
      await adminApi('/api/research-admin-communication-readiness', { action: 'send_orientation', case_id: state.readiness.case.id, request_id: crypto.randomUUID() });
      message.textContent = 'Orientation email accepted for delivery through Resend. No game access was changed.';
    } catch (error) {
      message.textContent = 'Orientation email not sent: ' + error.message;
      button.disabled = false;
    }
  });
  $('#preview-protected-game')?.addEventListener('click', event => window.open(`../game/?qa_case=${encodeURIComponent(event.currentTarget.dataset.caseCode)}`, '_blank', 'noopener'));
  $('#preview-saved-draft')?.addEventListener('click', event => {
    const button = event.currentTarget;
    window.open(draftPreviewUrl(button.dataset.caseCode, button.dataset.missionType, button.dataset.slotNumber), '_blank', 'noopener');
  });
  document.querySelectorAll('.signoff-action:not(:disabled)').forEach(button => button.addEventListener('click', recordSignoff));
  $('.orientation-form')?.addEventListener('submit', event => { event.preventDefault(); const form = new FormData(event.currentTarget); operationRpc('research_admin_record_checklist_status', { target_case_id: state.readiness.case.id, target_item_key: 'intervention_orientation', target_status: form.get('status'), target_status_date: form.get('status_date'), target_brief_note: form.get('note') || null }); });
}
async function saveMissionDraft() {
  preserveAllAuthoringForms(); const button = $('#save-mission-draft'), message = $('#mission-save-message');
  if (!state.missionSelection || !state.missionDraft || !/^[A-Za-z0-9_-]+$/.test(state.missionDraft.id)) { message.textContent = 'Use a mission ID containing only letters, numbers, underscores, or hyphens.'; return; }
  button.disabled = true; message.textContent = 'Saving…';
  const selection = { ...state.missionSelection };
  const { error } = await state.client.rpc('research_admin_save_mission_draft', { target_case_id: state.authoringWorkspace.case.id, target_mission_type: selection.mission_type, target_slot_number: selection.slot_number, target_mission: state.missionDraft });
  if (error) { button.disabled = false; message.textContent = `Draft was not saved: ${error.message}`; return; }
  const { data, error: reloadError } = await state.client.rpc('research_admin_game_authoring_workspace', { target_case_id: state.authoringWorkspace.case.id });
  if (reloadError) { button.disabled = false; message.textContent = `Draft saved, but the workspace could not reload: ${reloadError.message}`; return; }
  state.authoringWorkspace = data; state.fullDraftCheck = null;
  state.missionSelection = selection; state.missionDraft = normalizeMission(missionFromDraft(latestDraft(state.authoringWorkspace, selection.mission_type, selection.slot_number)), state.authoringWorkspace.case.case_code, selection.mission_type, selection.slot_number); state.missionMessage = 'Draft saved.'; state.selectedTab = 'game-creation'; redrawGameCreation();
}
async function reloadAuthoringWorkspace() {
  const { data, error } = await state.client.rpc('research_admin_game_authoring_workspace', { target_case_id: state.authoringWorkspace.case.id });
  if (error) return error;
  state.authoringWorkspace = data;
  return null;
}
async function saveGameSetup() {
  preserveAllAuthoringForms(); const button = $('#save-game-setup'), message = $('#setup-save-message'); button.disabled = true; message.textContent = 'Saving…';
  const { error } = await state.client.rpc('research_admin_save_game_setup_draft', { target_case_id: state.authoringWorkspace.case.id, target_setup: state.setupDraft });
  if (error) { button.disabled = false; message.textContent = `Game setup was not saved: ${error.message}`; return; }
  const reloadError = await reloadAuthoringWorkspace(); if (reloadError) { message.textContent = `Game setup saved, but the workspace could not reload: ${reloadError.message}`; return; }
  state.setupDraft = setupFromWorkspace(state.authoringWorkspace); state.setupMessage = 'Game setup saved.'; state.fullDraftCheck = null; redrawGameCreation();
}
function fidelityTargetRowsPayload() {
  return [...document.querySelectorAll('.case-fidelity-target-row')].map(row => ({
    target_key: row.dataset.targetKey || null,
    domain: row.querySelector('[name="domain"]')?.value || '',
    description: row.querySelector('[name="description"]')?.value?.trim() || ''
  }));
}
function addCaseFidelityTargetRow() {
  const domain = $('#new-case-fidelity-domain')?.value || 'proactive';
  const label = ({proactive:'Prevent',teaching:'Teach',reinforcement:'Reinforce',response:'Respond',crisis:'Crisis'})[domain] || domain;
  const row = document.createElement('div');
  row.className = 'case-fidelity-target-row';
  row.dataset.targetKey = '';
  row.innerHTML = `
    <div class="case-fidelity-target-meta">
      <code>NEW</code>
      <select name="domain" aria-label="Fidelity target domain">
        ${['proactive','teaching','reinforcement','response','crisis'].map(value=>`<option value="${value}"${value===domain?' selected':''}>${({proactive:'Prevent',teaching:'Teach',reinforcement:'Reinforce',response:'Respond',crisis:'Crisis'})[value]}</option>`).join('')}
      </select>
    </div>
    <textarea name="description" rows="2" aria-label="Fidelity target description" placeholder="One observable teacher action"></textarea>
    <button type="button" class="quiet remove-case-fidelity-target">Remove</button>
  `;
  row.querySelector('.remove-case-fidelity-target')?.addEventListener('click',()=>row.remove());
  $('#case-fidelity-target-list')?.appendChild(row);
  row.querySelector('textarea')?.focus();
  $('#fidelity-target-save-message').textContent = `New ${label} target added. Write the observable action, then save.`;
}
async function saveCaseFidelityTargets() {
  preserveAllAuthoringForms();
  const button = $('#save-case-fidelity-targets');
  const message = $('#fidelity-target-save-message');
  const targets = fidelityTargetRowsPayload();
  if (!targets.length) { message.textContent = 'Keep at least one target in each required domain.'; return; }
  const blank = targets.find(item=>!item.description);
  if (blank) { message.textContent = 'Every target needs an observable teacher action before saving.'; return; }

  button.disabled = true;
  message.textContent = 'Saving final targets…';
  const { data, error } = await state.client.rpc('research_admin_save_case_fidelity_targets', {
    target_case_id: state.authoringWorkspace.case.id,
    target_targets: targets
  });
  if (error) {
    button.disabled = false;
    message.textContent = error.message;
    return;
  }

  const reloadError = await reloadAuthoringWorkspace();
  if (reloadError) {
    button.disabled = false;
    message.textContent = `Targets saved, but the workspace could not reload: ${reloadError.message}`;
    return;
  }
  state.fullDraftCheck = null;
  redrawGameCreation();
  const refreshed = $('#fidelity-target-save-message');
  if (refreshed) refreshed.textContent = `Final targets saved (${Array.isArray(data) ? data.length : targets.length} active).`;
}

async function saveResourceMap() {
  preserveAllAuthoringForms(); const button = $('#save-resource-map'), message = $('#resource-save-message'); button.disabled = true; message.textContent = 'Saving…';
  const { error } = await state.client.rpc('research_admin_save_resource_map_draft', { target_case_id: state.authoringWorkspace.case.id, target_resources: state.resourceDraft });
  if (error) { button.disabled = false; message.textContent = `Resource Map draft was not saved: ${error.message}`; return; }
  const reloadError = await reloadAuthoringWorkspace(); if (reloadError) { message.textContent = `Resource Map draft saved, but the workspace could not reload: ${reloadError.message}`; return; }
  state.resourceDraft = resourcesFromWorkspace(state.authoringWorkspace); state.resourceMessage = 'Resource Map draft saved.'; state.fullDraftCheck = null; redrawGameCreation();
}

async function checkFullDraft() {
  preserveAllAuthoringForms();
  const button = $('#check-full-draft'), message = $('#full-draft-message'); button.disabled = true; message.textContent = 'Checking latest saved revisions…';
  const { data, error } = await state.client.rpc('research_admin_game_authoring_workspace', { target_case_id: state.authoringWorkspace.case.id });
  if (error) { button.disabled = false; message.textContent = `Full Draft could not be checked: ${error.message}`; return; }
  // Deliberately validate the temporary reload without replacing any unsaved editor state.
  const report = validateFullDraft(data);
  state.fullDraftCheck = report;
  state.validatedRevisionManifest = null;
  if (report.ready) {
    const expected = draftRevisionManifest(data);
    const { data: manifest, error: manifestError } = await state.client.rpc('research_admin_game_draft_manifest', { target_case_id: state.authoringWorkspace.case.id });
    if (manifestError || !sameDraftRevisionManifest(manifest, expected)) {
      state.fullDraftCheck = null;
      message.textContent = manifestError ? `Full Draft manifest could not be secured: ${manifestError.message}` : 'Saved drafts changed during Full Draft Check. Run the check again.';
      return;
    }
    state.validatedRevisionManifest = manifest;
  }
  redrawGameCreation();
}

async function publishProtectedVersion() {
  if (!state.fullDraftCheck?.ready || !state.validatedRevisionManifest) return;
  const confirmed = window.confirm('Publish this saved draft as the next protected version?\n\nThis creates an immutable protected game version for this case.\nIt does not activate teacher access, send email, enable reminders, or change study phase.');
  if (!confirmed) return;
  const button = $('#publish-protected-version'), message = $('#publish-message');
  button.disabled = true; message.textContent = 'Publishing protected version…';
  const { data, error } = await state.client.rpc('research_admin_publish_game_draft', { target_case_id: state.authoringWorkspace.case.id, validated_revision_manifest: state.validatedRevisionManifest });
  if (error) { button.disabled = false; message.textContent = `Protected version was not published: ${error.message}`; return; }
  state.publishResult = data;
  await openDetail(state.selected.request_id, 'game-creation');
}

function fidelityPanel() {
  const f=state.fidelity, s=f.summary || {}, enabled=f.case_active && f.participant_active;
  const stat=(label,yes,applicable)=>`<div><span>${label}</span><strong>${percentage(yes,applicable)}</strong><small>${yes} / ${applicable} applicable components</small></div>`;
  const history=(f.history||[]).map(r=>`<li><strong>${r.review_scope==='daily'?'Daily':'Weekly'} · ${escapeHtml(r.study_date||`${r.week_start}–${r.week_end}`)}</strong> · ${r.fidelity_percent===null?'Not applicable':`${r.fidelity_percent}%`} · ${r.yes_count} / ${r.applicable_count} · ${escapeHtml(r.reviewer)} · ${formatDate(r.reviewed_at)} · <span class="${r.is_current?'ready':'off'}">${r.is_current?'Current':'Superseded'}</span></li>`).join('');
  return `<section class="panel procedural-fidelity no-print"><p id="operations-fidelity" class="eyebrow">Intervention Delivery Fidelity</p><h2>MR Delivery Fidelity</h2><p>Score intervention delivery separately from teacher mission completion and BSP fidelity.</p><div class="fidelity-summary">${stat('Daily Fidelity',s.daily_yes||0,s.daily_applicable||0)}${stat('Weekly Fidelity',s.weekly_yes||0,s.weekly_applicable||0)}${stat('Overall Fidelity',s.overall_yes||0,s.overall_applicable||0)}</div><p><strong>Reviews completed:</strong> ${s.daily_dates||0} daily dates · ${s.study_weeks||0} study weeks. Missing periods are not scored.</p><p class="neutral-note">Mission completion is participation data, not a delivery-fidelity failure. Weekly reports use Qualtrics.</p>${enabled?`<label>Review<select id="fidelity-scope"><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label><div id="fidelity-form-wrap"></div>`:'<p class="off">Procedural fidelity logging begins when the participant enters the intervention phase.</p>'}<details class="review-history"><summary>Review history (${(f.history||[]).length})</summary>${history?`<ol>${history}</ol>`:'<p>No procedural-fidelity reviews recorded.</p>'}</details></section>`;
}
function renderFidelityForm(){
 const scope=$('#fidelity-scope')?.value||'daily', monday=scope==='weekly';
 const rows=COMPONENTS[scope].map(([key,title,help])=>`
   <tr class="fidelity-review-row" data-component="${key}">
     <td class="fidelity-review-component"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(help)}</small></td>
     <td><div data-evidence="${key}" class="fidelity-evidence-compact"><span class="off">Waiting for system evidence</span></div></td>
     <td>
       <div class="fidelity-score-options">
         ${[['yes','Yes'],['no','No'],['na','N/A']].map(([v,l])=>`<label><input type="radio" name="fidelity-${key}" value="${v}" required> ${l}</label>`).join('')}
       </div>
     </td>
     <td><input class="fidelity-note-compact" name="fidelity-note-${key}" maxlength="1000" placeholder="Required for No / N/A"></td>
   </tr>`).join('');
 state.fidelityEvidence=null;
 $('#fidelity-form-wrap').innerHTML=`
   <form id="fidelity-form" class="compact-fidelity-review">
     <div class="fidelity-review-top">
       <label>${monday?'Week beginning Monday':'Study date'}<input id="fidelity-date" type="date" min="${STUDY_START}" max="${STUDY_END}" required></label>
       <div id="fidelity-evidence" class="system-evidence compact-fidelity-evidence">Choose a date to load the system record.</div>
     </div>
     <div class="fidelity-review-table-wrap">
       <table class="fidelity-review-table">
         <thead><tr><th>Component</th><th>System evidence</th><th>Score</th><th>Note</th></tr></thead>
         <tbody>${rows}</tbody>
       </table>
     </div>
     <label class="fidelity-overall-note">Optional overall note<input id="fidelity-overall" maxlength="2000" placeholder="Only if something about this delivery period needs context"></label>
     <button class="primary" id="fidelity-submit" disabled>Confirm ${monday?'Weekly':'Daily'} Delivery Fidelity</button>
     <p id="fidelity-message" class="message" aria-live="polite"></p>
   </form>`;
 $('#fidelity-date').addEventListener('change',loadFidelityEvidence);
 $('#fidelity-form').addEventListener('submit',submitFidelityReview);
}
async function loadFidelityEvidence(){
 const scope=$('#fidelity-scope').value,date=$('#fidelity-date').value,form=$('#fidelity-form'),caseId=state.readiness.case.id;
 const evidenceRequest=Symbol('delivery-evidence');state.fidelityEvidenceRequest=evidenceRequest;state.fidelityEvidence=null;
 $('#fidelity-submit').disabled=true;
 form.querySelectorAll('input[type=radio]').forEach(el=>el.checked=false);
 form.querySelectorAll('[data-evidence]').forEach(el=>el.textContent='Waiting for system evidence');
 if (!date || (scope==='daily'?!isStudyDay(date):(new Date(`${date}T00:00:00Z`).getUTCDay()!==1 || !weekHasStudyDay(date)))) {
   $('#fidelity-evidence').textContent=scope==='daily'?'Choose a scheduled Granite study day.':'Choose a Monday whose week contains a Granite study day.';
   return;
 }
 const args={target_participant_id:state.fidelity.participant_id,target_case_id:state.readiness.case.id,target_scope:scope,target_study_date:scope==='daily'?date:null,target_week_start:scope==='weekly'?date:null};
 const {data,error}=await state.client.rpc('research_admin_procedural_fidelity_evidence',args);
 if(state.fidelityEvidenceRequest!==evidenceRequest||state.readiness?.case?.id!==caseId||$('#fidelity-form')!==form||$('#fidelity-scope').value!==scope||$('#fidelity-date').value!==date)return;
 if(error){$('#fidelity-evidence').textContent=error.message;return;}
 state.fidelityEvidence={data,scope,date,caseId};
 $('#fidelity-evidence').innerHTML='<strong>System evidence loaded.</strong> Review each component and select a rating. Sent status indicates provider acceptance, not confirmed receipt. A generated link does not prove distribution, and present-day access settings do not prove historical access. Leave the review unresolved if evidence is insufficient.';
 $('#fidelity-submit').disabled=false;
 const evidenceFor=scope==='daily'?[data.daily_prompt,data.mission_availability,data.functional_access]:[data.weekly_usage_summary,data.qualtrics_weekly_report];
 COMPONENTS[scope].forEach(([key],i)=>{
   const evidence=evidenceFor[i]||{};
   const suggested=evidence.suggested_status||null;
   const basis=evidence.suggestion_basis||evidence.message||evidence.interpretation||'System evidence is incomplete.';
   const evidenceBox=document.querySelector(`[data-evidence="${key}"]`);
   if(evidenceBox){
     const statusLabel=suggested==='yes'?'✓ Supports Yes':suggested==='no'?'! Exception':'? Review needed';
     const statusClass=suggested==='yes'?'ready':suggested==='no'?'needs':'off';
     evidenceBox.innerHTML=`<span class="${statusClass}">${statusLabel}</span><small>${escapeHtml(basis)}</small>`;
   }
   // Evidence is advisory, not an automatically recorded fidelity score.
 });
}
async function submitFidelityReview(event){
 event.preventDefault(); const scope=$('#fidelity-scope').value,date=$('#fidelity-date').value;
 if(state.fidelityEvidence?.scope!==scope||state.fidelityEvidence?.date!==date||state.fidelityEvidence?.caseId!==state.readiness.case.id){$('#fidelity-message').textContent='Load evidence for the selected date before scoring.';return;}
 const components=Object.fromEntries(COMPONENTS[scope].map(([key])=>[key,{status:document.querySelector(`[name="fidelity-${key}"]:checked`)?.value,note:document.querySelector(`[name="fidelity-note-${key}"]`).value.trim()||null}]));
 const unscored=Object.entries(components).find(([,v])=>!v.status); if(unscored){$('#fidelity-message').textContent='Confirm each component before saving.';return;}
 const missing=Object.entries(components).find(([,v])=>['no','na'].includes(v.status)&&!v.note); if(missing){$('#fidelity-message').textContent='A brief note is required for every No and N/A.';return;}
 const {error}=await state.client.rpc('research_admin_submit_procedural_fidelity_review',{target_participant_id:state.fidelity.participant_id,target_case_id:state.readiness.case.id,target_review_scope:scope,target_study_date:scope==='daily'?date:null,target_week_start:scope==='weekly'?date:null,submitted_components:components,submitted_overall_notes:$('#fidelity-overall').value.trim()||null});
 if(error){$('#fidelity-message').textContent=error.message;return;} await openDetail(state.selected.request_id, state.selectedTab);
}

async function setStatus(status) {
  const requestId = state.selected.request_id;
  const { error } = await state.client.rpc('research_admin_set_intake_status', { target_request_id: requestId, target_status: status });
  if (error) { $('#action-message').textContent = error.message; return; }
  if (status === 'approved') {
    await loadIntakes();
    state.intakeDecisionMessage = 'Intake approved.';
    await openDetail(requestId, 'intake');
    return;
  }
  state.selected.status = status;
  renderHome();
}
function attachCaseObservations(item,observations,probeEvents=state.baselineProbeEvents||[]){const rows=(observations.observations||[]).filter(x=>x.case_id===item.id),completed=rows.filter(x=>x.summary_revision_id).length,paired=rows.filter(x=>x.summary_revision_id&&x.ioa).length,required=Math.ceil(completed*.20),probeEvent=[...probeEvents].filter(x=>x.case_id===item.id&&x.event_type==='preintervention_series_started').sort((a,b)=>String(b.effective_date).localeCompare(String(a.effective_date))||String(b.recorded_at).localeCompare(String(a.recorded_at)))[0]||null;item.observation_data={...observations,observations:rows,setups:(observations.setups||[]).filter(x=>x.case_id===item.id),probe_state:probeEvent?{preintervention_series_started_on:probeEvent.effective_date,event_id:probeEvent.id}:null,coverage:{completed,ioa:paired,percent:completed?Math.round(1000*paired/completed)/10:0,required_minimum:required,additional_needed:Math.max(required-paired,0)}};return item;}
async function loadTestCases(){
  const {data:caseIds,error}=await state.client.rpc('research_admin_test_case_ids');if(error)throw error;
  const cases=await Promise.all((caseIds||[]).map(async({case_id})=>{const [{data:operations,error:operationsError},{data:observations,error:observationsError}]=await Promise.all([state.client.rpc('research_admin_operations_dashboard',{target_case_id:case_id}),state.client.rpc('research_admin_observation_dashboard',{target_case_id:case_id})]);if(operationsError)throw operationsError;if(observationsError)throw observationsError;return attachCaseObservations(operations.cases[0],observations,state.baselineProbeEvents);}));
  state.testCases=cases.filter(item=>item?.is_test===true);
}
async function loadIntakes() {
 const { data, error } = await state.client.rpc('research_admin_intakes'); if (error) throw error;
 state.intakes = data || [];
 await ensureWeeklyQualtricsStudyTask();
 const [{data:operations,error:operationsError},{data:observations,error:observationError},{data:probeEvents,error:probeError}]=await Promise.all([
   state.client.rpc('research_admin_operations_dashboard',{}),
   state.client.rpc('research_admin_observation_dashboard',{}),
   state.client.from('research_baseline_probe_events').select('*')
 ]);
 if(operationsError)throw operationsError;if(observationError)throw observationError;if(probeError)throw probeError;
 state.baselineProbeEvents=probeEvents||[];
 state.observationData=observations;
 (operations.cases||[]).forEach(item=>attachCaseObservations(item,observations,state.baselineProbeEvents));
 state.operations=operations;
 await loadTestCases();
}
async function waitForSupabase(ms=10000) {
  const started=Date.now();
  while(!window.supabase && Date.now()-started<ms) {
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  if(!window.supabase) throw new Error('Secure sign-in service could not load on this device. Check Safari content blockers or try again.');
  return window.supabase;
}
function withTimeout(promise, ms, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))
  ]);
}
async function start() {
  show('loading-view');
  try {
    const supabaseLibrary = await waitForSupabase();
    state.client ||= supabaseLibrary.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
    window.__mrResearchAdminClient = state.client;
    const { data: { session }, error } = await withTimeout(state.client.auth.getSession(), 10000, 'Secure sign-in check timed out. Please refresh the page.'); if (error) throw error;
    if (!session) { show('login-view'); return; }
    const { data: profile, error: profileError } = await state.client.from('profiles').select('role,active').eq('id', session.user.id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile || profile.role !== 'research_admin' || profile.active !== true) { show('unauthorized-view'); return; }
    await loadIntakes();
    window.__mrResearchAdminState = state;
    renderHome();
    window.dispatchEvent(new CustomEvent("mr-research-admin-ready"));
  } catch (error) { $('#error-message').textContent = error.message || 'Please try again.'; show('error-view'); }
}
$('#login-form').addEventListener('submit', async event => { event.preventDefault(); const form = new FormData(event.currentTarget); const { error } = await state.client.auth.signInWithPassword({ email: String(form.get('email')).trim(), password: String(form.get('password')) }); if (error) $('#login-error').textContent = 'Sign-in failed. Check your email and password.'; else start(); });
async function signOut() { await state.client?.auth.signOut(); clearResearchWorkspace(); state.selected=null;state.caseOperations=null;state.readiness=null;state.participantReadiness=null;state.fidelity=null;state.accounts={};state.communications={teacher_reminder_system_enabled:false,game_login_email_enabled:false};state.qaGameAccess={};state.qaLink='';state.baselineProbeEvents=[];resetMissionAuthoringState(state);state.authoringWorkspace=null; state.intakes = []; state.operations={cases:[],study_wide_tasks:[]}; state.testCases=[]; state.observationData=null; delete window.__mrResearchAdminState; for(const id of ['rw-preparation-board','rw-preparation-glance','participant-preparation-followups']){const el=document.getElementById(id);if(el){el._prepToken=null;el.innerHTML='';el.onclick=null;el.onchange=null;el.onsubmit=null;}} const measures=document.getElementById('rw-teacher-measures');if(measures){measures._tmToken=null;measures.innerHTML='';measures.onclick=null;measures.onchange=null;measures.onsubmit=null;} show('login-view'); }
$('#sign-out').addEventListener('click', signOut); $('.sign-out-action').addEventListener('click', signOut); $('#retry').addEventListener('click', start); $('#back-home').addEventListener('click', ()=>{renderHome();if(!window.location.hash||!window.location.hash.includes('-section'))window.scrollTo({top:0,behavior:'instant'});}); $('#print-intake').addEventListener('click', () => window.print());
bindResearchWorkspace({getState:()=>state,goHome:renderHome,openCase:(caseId,tab,stage,focus)=>{
 const row=state.intakes.find(item=>item.converted_case_id===caseId);
 if(!row){window.alert('No linked intake. Check the intake queue.');return;}
 if(tab==='operations'){sessionStorage.setItem(`mr-research-operations-stage:${caseId}`,resolveParticipantStage(stage||'overview'));if(stage==='baseline')sessionStorage.setItem(`mr-research-observation-phase:${caseId}`,'baseline');else if(stage==='observations')sessionStorage.removeItem(`mr-research-observation-phase:${caseId}`);}
 void openDetail(row.request_id,['operations','intake','game-creation'].includes(tab)?tab:'operations').then(()=>{
  if(!focus||state.selected?.converted_case_id!==caseId||$('#detail-view').hidden)return;
  const safeIds=['operations-enrollment','operations-prebaseline','operations-game-ready','participant-setup-details','operations-phase-decision','protocol-form'];
  let target=safeIds.includes(focus)?document.getElementById(focus):Array.from(document.querySelectorAll('.checklist-form,.measure-form')).find(el=>el.dataset.key===focus);
  if(!target)return;
  if(focus==='operations-phase-decision')target.querySelector('details')?.setAttribute('open','');
  if(target.tagName==='DETAILS')target.open=true;
  for(let parent=target.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
  target.scrollIntoView({behavior:'instant',block:'start'});
 });
}});
window.addEventListener('mr-research-admin-refresh',async()=>{
 if(window.__mrResearchAdminState!==state)return;
 try{await loadIntakes();if(window.__mrResearchAdminState===state&&!$('#home-view').hidden)renderHome();}
 catch(error){window.alert(error.message||'Could not refresh research records. Refresh before relying on readiness.');}
});
start();

