import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const script = readFileSync(new URL('./coach-review.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const engineSource = readFileSync(new URL('../game/js/engine.js', import.meta.url), 'utf8');
const marker = engineSource.lastIndexOf('\n})();');
const engine = engineSource.slice(0, marker) + '\nMR.__test = { selectChoice, revealWizardHint, current: () => current };' + engineSource.slice(marker);
const resourceScript = readFileSync(new URL('../game/js/resources.js', import.meta.url), 'utf8');
const token = 'a'.repeat(43);
const states = ['supported', 'wobbly', 'escalated'];
const endings = ['STRONG', 'MIXED', 'FRAGILE'];
const sectionTitles = {
  bip: 'BIP at a Glance', functionForest: 'Function Forest', prevention: 'Prevention Palace',
  replacement: 'Replacement Reservoir', reinforcement: 'Reinforcement Ridge', errorCorrection: 'Error Correction Canyon',
  library: 'BSP Library', coaching: 'Coaching Cottage', fidelity: 'Fidelity Fortress'
};

function fixture() {
  const sceneIds = ['d1_start', ...[2, 3, 4, 5].flatMap(n => states.map(s => `d${n}_${s}`))];
  const steps = Object.fromEntries(sceneIds.map(id => [id, {
    text: `${id}: the fictional classroom continues.`, hint: `Hint for ${id}.`,
    choices: Object.fromEntries(['A', 'B', 'C'].map((key, index) => [key, {
      text: `Fictional ${key} response.`, score: [10, 5, 0][index],
      consequence: `Consequence ${id} ${key}.`, wizard: `Wizard ${id} ${key}.`, feedback: `Explanation ${id} ${key}.`,
      next: Number(id[1]) < 5 ? `d${Number(id[1]) + 1}_${states[index]}` : null,
      ...(id[1] === '5' ? { ending: endings[index] } : {})
    }]))
  }]));
  return {
    reviewId: 'fixture-review', snapshotHash: 'f'.repeat(64), expiresAt: new Date(Date.now() + 86400000).toISOString(),
    snapshot: {
      schemaVersion: 1,
      config: { studentAlias: 'Fictional', bipBriefing: 'Remember the fictional plan steps.', defaultHearts: 5, missionSteps: 5, shuffleChoices: true },
      resources: { schemaVersion: 1, sections: Object.fromEntries(Object.entries(sectionTitles).map(([key, title]) => [key, { title, blocks: [{ type: 'paragraph', text: `Fictional ${key} content.` }] }])) },
      daily_missions: [{ id: 'COACH_REVIEW_DAILY_01', title: 'Fictional First Mission', focus: 'Review support timing.', start: 'd1_start', expectedSteps: 5, steps,
        endings: Object.fromEntries(endings.map(key => [key, { summary: `${key} summary.`, text: `${key} complete outcome.`, wizard: `${key} ending reaction.` }])) }],
      wildcard_missions: [], crisis_missions: [], version: null
    }
  };
}

function harness({ hash = `#token=${token}`, responses = [fixture()], withEngine = false } = {}) {
  const elements = new Map();
  const screens = [];
  const requests = [];
  const events = new Map();
  const replaceCalls = [];
  const created = [];
  const timers = [];
  function element(id = '') {
    const e = {
      id, dataset: {}, style: {}, textContent: '', innerHTML: '', children: [], hidden: false,
      scrollTop: 0, scrollHeight: 0, clientHeight: 0, className: '', attrs: {}, listeners: {},
      classList: { toggle() {}, add() {}, remove() {} },
      addEventListener(type, fn) { this.listeners[type] = fn; },
      setAttribute(k, value) { this.attrs[k] = value; },
      appendChild(child) { this.children.push(child); if (child.id) elements.set('#' + child.id, child); },
      before(child) { created.push(child); if (child.id) elements.set('#' + child.id, child); },
      replaceChildren() { this.children = []; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; }
    };
    return e;
  }
  const $ = selector => {
    if (selector === '#review-final-consequence' && !elements.has(selector)) return null;
    if (!elements.has(selector)) elements.set(selector, element(selector));
    return elements.get(selector);
  };
  const state = { starts: 0, leaves: 0 };
  const MR = {
    $, $$: () => [], escapeHTML: value => String(value || '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    shuffle: items => [...items].reverse(), todayKey: () => '2026-12-17',
    setScreen(name) { screens.push(name); },
    engine: { start: async () => { state.starts++; }, leaveMissionToMenu: () => { state.leaves++; }, continueAfterFeedback() {} },
    resources: { render() {} }
  };
  const blockedStorage = new Proxy({}, { get() { throw new Error('Persistent storage must not be accessed'); } });
  const context = {
    MR, URLSearchParams, Date, Math, Object, Array, Error,
    crypto: webcrypto,
    localStorage: blockedStorage, sessionStorage: blockedStorage,
    location: { hash, pathname: '/coach-review/', search: '?ignored=1' },
    history: { replaceState(...args) { replaceCalls.push(args); } },
    fetch: async (url, options) => {
      requests.push({ url, options, fragmentRemoved: replaceCalls.length > 0 });
      const next = responses[Math.min(requests.length - 1, responses.length - 1)];
      return next === false ? { ok: false } : { ok: true, json: async () => structuredClone(next) };
    },
    document: {
      hidden: false, body: { dataset: { screen: 'home' } },
      addEventListener(name, fn) { events.set(name, fn); },
      createElement: () => element(),
      querySelectorAll: () => [], querySelector: $
    },
    addEventListener() {},
    requestAnimationFrame(fn) { timers.push(fn); return timers.length; },
    console: { warn() { throw new Error('Unexpected warning'); }, error() { throw new Error('Unexpected error log'); } }
  };
  context.window = context;
  const sandbox = vm.createContext(context);
  if (withEngine) {
    vm.runInContext(engine, sandbox);
    vm.runInContext(resourceScript, sandbox);
  }
  vm.runInContext(script, sandbox);
  return { MR, $, state, screens, requests, replaceCalls, created, init: () => events.get('DOMContentLoaded')(), context };
}

export { harness };

test('dedicated entry loads shared presentation without participant, telemetry, persistent storage, or third-party scripts', () => {
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  assert.ok(scripts.some(src => src.startsWith('js/engine.js')));
  assert.ok(scripts.some(src => src.startsWith('js/resources.js')));
  assert.ok(scripts.some(src => src.startsWith('../coach-review/coach-review.js')));
  for (const src of scripts) assert.doesNotMatch(src, /(?:^https?:|auth\.js|app\.js|storage\.js|dashboard\.js|mission-resume|supabase|analytics|demo-feedback)/);
  assert.match(html, /name="referrer" content="no-referrer"/);
  assert.match(html, /name="robots" content="noindex, nofollow, noarchive"/);
  assert.doesNotMatch(script, /localStorage|sessionStorage|console\.|sendBeacon|recordResourceEvent/);
});

test('valid token is removed before a same-origin read with cookies omitted', async () => {
  const h = harness();
  await h.init();
  assert.deepEqual(h.replaceCalls[0], [null, '', '/coach-review/']);
  assert.equal(h.requests.length, 1);
  const { url, options, fragmentRemoved } = h.requests[0];
  assert.equal(url, '/api/coach-review');
  assert.equal(fragmentRemoved, true);
  assert.equal(options.method, 'POST');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.cache, 'no-store');
  assert.deepEqual(JSON.parse(options.body), { token });
  assert.equal(h.$('#review-mission-title').textContent, 'Fictional First Mission');
  assert.equal(h.screens.at(-1), 'home');
  assert.equal(h.MR.telemetryContext, null);
  assert.equal(h.MR.auth, undefined);
  assert.equal(h.MR.missionResume, undefined);
});

for (const hash of ['', '#token=short', `#token=${token}&case=CASE-001`, `#token=${token}&token=${token}`]) {
  test(`invalid or ambiguous fragment fails without fetching: ${hash.slice(0, 20)}`, async () => {
    const h = harness({ hash });
    await h.init();
    assert.equal(h.requests.length, 0);
    assert.equal(h.screens.at(-1), 'loading');
    assert.match(h.$('#loading-screen .loading-card').innerHTML, /This review is unavailable/);
    assert.equal(h.$('#review-navigation').hidden, true);
  });
}

test('each start and replay revalidates on the server; revoked links fail closed', async () => {
  const h = harness({ responses: [fixture(), fixture(), false] });
  await h.init();
  await h.$('#home-primary-btn').listeners.click();
  assert.equal(h.state.starts, 1);
  assert.equal(h.requests.length, 2);
  await h.$('#review-play-again').listeners.click();
  assert.equal(h.state.starts, 1);
  assert.equal(h.requests.length, 3);
  assert.equal(h.screens.at(-1), 'loading');
  assert.equal(h.MR.pool.daily.length, 0);
  assert.equal(h.MR.resourcesData, null);
});

test('a changed snapshot cannot silently replace the reviewed mission on replay', async () => {
  const changed = fixture();
  changed.snapshotHash = 'e'.repeat(64);
  const h = harness({ responses: [fixture(), changed] });
  await h.init();
  await h.$('#home-primary-btn').listeners.click();
  assert.equal(h.state.starts, 0);
  assert.equal(h.screens.at(-1), 'loading');
});

test('full shared engine plays all 243 authored routes without auth, browser storage, or study writes', async () => {
  const h = harness({ withEngine: true });
  await h.init();
  const outcomes = new Set();
  for (let number = 0; number < 243; number++) {
    const route = number.toString(3).padStart(5, '0').split('').map(n => ['A', 'B', 'C'][Number(n)]);
    await h.$('#home-primary-btn').listeners.click();
    assert.equal(h.$('#wizard-modal-text').textContent, 'Remember the fictional plan steps.');
    h.MR.engine.continueAfterFeedback();
    for (const [index, choice] of route.entries()) {
      const before = h.MR.__test.current();
      const sceneId = before.stepId;
      h.MR.__test.revealWizardHint();
      assert.equal(h.$('#wizard-hint').textContent, `Hint for ${sceneId}.`);
      h.MR.__test.selectChoice(choice);
      assert.equal(h.$('#wizard-modal-text').textContent, `Wizard ${sceneId} ${choice}.`);
      h.MR.engine.continueAfterFeedback();
      await Promise.resolve();
      if (index < 4) assert.match(h.$('#scenario-text').innerHTML, new RegExp(`Consequence ${sceneId} ${choice}\\.`));
    }
    await Promise.resolve();
    const run = h.MR.storage.getRuns()[0];
    assert.equal(run.history.length, 5);
    assert.equal(run.score, route.reduce((sum, key) => sum + { A: 10, B: 5, C: 0 }[key], 0));
    assert.equal(run.maxScore, 50);
    assert.equal(run.missionId, 'COACH_REVIEW_DAILY_01');
    assert.equal(run.teacherId, 'coach-review');
    assert.equal(run.history.every(item => item.feedback && item.consequence && item.wizard), true);
    outcomes.add(run.missionOutcome.key);
    assert.equal(h.screens.at(-1), 'results');
  }
  assert.deepEqual([...outcomes].sort(), [...endings].sort());
  assert.equal(h.requests.length, 244, 'only initial read and one capability check per attempt');
  assert.ok(h.requests.every(request => request.url === '/api/coach-review'));
});

test('all nine resource sections render text without recording events', async () => {
  const h = harness({ withEngine: true });
  await h.init();
  for (const [key, title] of Object.entries(sectionTitles)) {
    h.MR.resources.renderResourceSection(key);
    assert.equal(h.$('#resources-title').textContent, title);
    assert.equal(h.$('#resources-content').children[0].textContent, `Fictional ${key} content.`);
  }
  assert.equal(h.requests.length, 1);
});

test('the final choice consequence is included as escaped text before its ending', async () => {
  const f = fixture();
  f.snapshot.daily_missions[0].steps.d5_supported.choices.A.consequence = '<img src=x onerror=alert(1)> Fictional final consequence.';
  const h = harness({ withEngine: true, responses: [f] });
  await h.init();
  await h.$('#home-primary-btn').listeners.click();
  h.MR.engine.continueAfterFeedback();
  for (let step = 0; step < 5; step++) {
    h.MR.__test.selectChoice('A');
    h.MR.engine.continueAfterFeedback();
    await Promise.resolve();
  }
  await Promise.resolve();
  assert.equal(h.created.length, 1);
  assert.equal(h.created[0].children[1].textContent, '<img src=x onerror=alert(1)> Fictional final consequence.');
  assert.equal(h.created[0].children[1].innerHTML, '');
});

for (const [name, route, expected] of [
  ['all full credit', ['A', 'A', 'A', 'A', 'A'], '5 at 10 points, 0 at 5 points, and 0 at 0 points'],
  ['mixed scores', ['A', 'B', 'C', 'B', 'A'], '2 at 10 points, 2 at 5 points, and 1 at 0 points'],
  ['no full credit', ['C', 'C', 'C', 'C', 'C'], '0 at 10 points, 0 at 5 points, and 5 at 0 points']
]) {
  test(`coach summary reports selected scores without claiming plan components were practiced: ${name}`, async () => {
    const h = harness({ withEngine: true });
    await h.init();
    await h.$('#home-primary-btn').listeners.click();
    h.MR.engine.continueAfterFeedback();
    for (const choice of route) {
      h.MR.__test.selectChoice(choice);
      h.MR.engine.continueAfterFeedback();
      await Promise.resolve();
    }
    await Promise.resolve();
    const summary = h.$('.results-coaching-card p').textContent;
    assert.ok(summary.includes(expected));
    assert.match(summary, /The notes below explain each score/);
    assert.match(summary, /Check whether those explanations match the current plan/);
    assert.doesNotMatch(summary, /Excellent work|helpful responses|consistently matched|prevention|replacement behavior teaching|reinforcement|error correction/);
  });
}
