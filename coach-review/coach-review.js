(function () {
  'use strict';

  const MR = window.MR = window.MR || {};
  const embedded = window.parent!==window && location.hash==='#assigned-preview';
  let assigned;
  const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  let token = fragment.get('token');
  // The capability stays only in this closure. It is never a query parameter,
  // stored preference, analytics property, login credential, or run field.
  window.history.replaceState(null, '', window.location.pathname);
  if ([...fragment.keys()].some(key => key !== 'token') || fragment.getAll('token').length !== 1 || !TOKEN_PATTERN.test(token || '')) token = null;

  const ASSETS = Object.freeze({
    title: '../assets/game/skin-v2/mission-reinforceable-title.png',
    landingClassroom: '../assets/game/skin-v2/landing-page-classroom.png',
    dailyIcon: '../assets/game/skin-v2/daily-mission-icon.png',
    wizardGuide: '../assets/game/skin-v2/wizard-guide.png',
    wizardThink: '../assets/game/skin-v2/wizard-think.png',
    wizardMeh: '../assets/game/skin-v2/wizard-meh.png',
    wizardSuccess: '../assets/game/skin-v2/wizard-success.png',
    wizardDead: '../assets/game/skin-v2/wizard-dead.png',
    wizardStart: '../assets/game/skin-v2/wizard-start.png',
    heart: '../assets/game/skin-v2/heart-icon.png',
    startOverIcon: '../assets/game/skin-v2/bottom-bar-start-over-icon.png',
    resourcesIcon: '../assets/game/skin-v2/bottom-bar-resources-icon.png'
  });
  let lastRun = null;
  let starting = false;
  let initialHash = null;

  // The shared engine normally saves unauthenticated runs in browser storage.
  // This adapter is intentionally memory-only and never loads stored runs.
  MR.storage = Object.freeze({
    saveRun(run) { lastRun = run; },
    getRuns() { return lastRun ? [lastRun] : []; }
  });
  MR.telemetryContext = null;
  MR.auth = undefined;
  MR.missionResume = undefined;
  // One fixed mission, with no study calendar or day-boundary behavior.
  MR.studyDate = Object.freeze({ dailySeed: () => 0 });
  MR.asset = name => ASSETS[name] || '';

  const originalSetScreen = MR.setScreen;
  MR.setScreen = function setReviewScreen(name) {
    if (name === 'results' && lastRun) {
      addFinalConsequence(lastRun);
      showReviewScoreSummary(lastRun);
    }
    originalSetScreen(name);
  };

  function showReviewScoreSummary(run) {
    const paragraph = MR.$('.results-coaching-card p');
    if (!paragraph) return;
    const answers = Array.isArray(run.history) ? run.history : [];
    const count = score => answers.filter(answer => answer.score === score).length;
    paragraph.textContent = `Scores for your ${answers.length} choices: ${count(10)} at 10 points, ${count(5)} at 5 points, and ${count(0)} at 0 points. The notes below explain each score. Check whether those explanations match the current plan.`;
  }

  function addFinalConsequence(run) {
    const last = run.history && run.history[run.history.length - 1];
    const outcome = MR.$('.results-outcome-card');
    if (!last || !last.consequence || !outcome || MR.$('#review-final-consequence')) return;
    const section = document.createElement('section');
    section.id = 'review-final-consequence';
    section.className = 'results-card';
    const heading = document.createElement('h2');
    heading.textContent = 'After Your Final Choice';
    const text = document.createElement('p');
    text.textContent = last.consequence;
    section.appendChild(heading);
    section.appendChild(text);
    outcome.before(section);
  }

  function unavailable() {
    MR.engine.leaveMissionToMenu();
    MR.$('#wizard-modal').hidden = true;
    MR.$('#review-navigation').hidden = true;
    MR.$('#loading-screen .loading-card').innerHTML = '<h1>This review is unavailable</h1><p>Please reopen the full review link from Jess. If it still does not open, ask Jess for a new link.</p>';
    for (const selector of ['#scenario-text', '#choice-list', '#results-content', '#resources-content', '#wizard-modal-text', '#review-mission-title', '#review-mission-focus']) MR.$(selector).textContent = '';
    MR.pool = { daily: [], wild: [], crisis: [] };
    MR.resourcesData = null;
    MR.teacherConfig = {};
    lastRun = null;
    MR.setScreen('loading');
  }

  async function fetchReview() {
    if(embedded && assigned)return {snapshot:{config:assigned.config,resources:assigned.resources,daily_missions:[assigned.mission]}};
    if (!token) throw new Error('unavailable');
    const response = await fetch('/api/coach-review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer'
    });
    if (!response.ok) throw new Error('unavailable');
    const review = await response.json();
    const snapshot = review && review.snapshot;
    if (!snapshot || snapshot.schemaVersion !== 1 || !snapshot.config || !snapshot.resources
        || !Array.isArray(snapshot.daily_missions) || snapshot.daily_missions.length !== 1
        || snapshot.daily_missions[0].expectedSteps !== 5
        || Object.keys(snapshot.daily_missions[0].steps || {}).length !== 13
        || !/^[a-f0-9]{64}$/.test(review.snapshotHash || '')
        || !Number.isFinite(Date.parse(review.expiresAt)) || Date.parse(review.expiresAt) <= Date.now()
        || (initialHash && review.snapshotHash !== initialHash)) throw new Error('unavailable');
    initialHash = review.snapshotHash;
    return review;
  }

  function loadSnapshot(review) {
    const snapshot = review.snapshot;
    MR.teacherConfig = Object.assign({}, snapshot.config, {
      teacherId: 'coach-review', displayName: 'Coach Review', classroomLabel: 'Coach Review',
      shuffleChoices: true, resultEndpoint: '', assets: ASSETS, feedback: {}, xpMax: 1000, xpMultiplier: 5
    });
    MR.pool = { daily: [], wild: [], crisis: [] };
    MR.pool[assigned?.kind || 'daily']=snapshot.daily_missions;
    MR.resourcesData = snapshot.resources;
    window.GAME_CONFIG = { resultEndpoint: '', defaultStudent: snapshot.config.studentAlias };
    const mission = snapshot.daily_missions[0];
    MR.$('#review-mission-title').textContent = mission.title;
    MR.$('#review-mission-focus').textContent = mission.focus || 'Daily Mission 1';
    MR.$('#review-expiry').textContent = 'Review link available through ' + new Date(review.expiresAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) + '.';
    MR.$$('[data-asset]').forEach(el => {
      const src = MR.asset(el.dataset.asset);
      if (src) el.setAttribute('src', src);
    });
    MR.$('#home-classroom-img').src = ASSETS.landingClassroom;
    if(embedded){
      const kind={daily:'Daily',wild:'Mystery',crisis:'Crisis'}[assigned.kind];
      MR.$('#review-expiry').textContent='';
      MR.$('#home-primary-btn').textContent='Play '+kind+' '+assigned.number;
      MR.$('.coach-review-guide .menu-title').textContent=kind+' Mission '+assigned.number;
      MR.$('.coach-review-guide p').textContent='Explore the briefing and Resource Map. Use Give feedback above to share a note with Jess.';
    }
    MR.$('#review-navigation').hidden = false;
  }

  async function startReview() {
    if (starting) return;
    starting = true;
    const startButtons = [MR.$('#home-primary-btn'), MR.$('#review-play-again')];
    startButtons.forEach(button => { button.disabled = true; });
    try {
      // Each new attempt checks the server again, including expiry/revocation.
      const review = await fetchReview();
      loadSnapshot(review);
      lastRun = null;
      await MR.engine.start(assigned?.kind || 'daily');
    } catch (_) {
      unavailable();
    } finally {
      starting = false;
      startButtons.forEach(button => { button.disabled = false; });
    }
  }

  function showMenu() {
    MR.engine.leaveMissionToMenu();
    MR.setScreen('home');
  }

  function showResources() {
    MR.engine.leaveMissionToMenu();
    MR.setScreen('resources');
    MR.resources.render();
  }

  async function init() {
    MR.$('#home-primary-btn').addEventListener('click', startReview);
    MR.$('#review-play-again').addEventListener('click', startReview);
    MR.$('#nav-home').addEventListener('click', showMenu);
    MR.$('#nav-resources').addEventListener('click', showResources);
    MR.$('#review-results-resources').addEventListener('click', showResources);
    MR.$('#wizard-modal-continue').addEventListener('click', () => MR.engine.continueAfterFeedback());
    MR.$('#wizard-modal-exit').addEventListener('click', showMenu);
    try {
      if(embedded){
        assigned=await new Promise((resolve,reject)=>{
          const stop=setTimeout(()=>{window.removeEventListener('message',receive);reject(Error('timeout'))},15000);
          function receive(e){
            if(e.source!==parent||e.origin!==location.origin||e.data?.type!=='assigned-mission')return;
            clearTimeout(stop);window.removeEventListener('message',receive);resolve(e.data.game);
          }
          window.addEventListener('message',receive);
          parent.postMessage({type:'preview-ready'},location.origin);
        });
      }
      loadSnapshot(await fetchReview());
      MR.resources.render();
      MR.setScreen('home');
      if(embedded){
        if(assigned.map)showResources();else await startReview();
      }
    } catch (_) {
      unavailable();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
