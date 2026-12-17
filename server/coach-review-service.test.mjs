import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createRepository, handlePublic, handleAdmin } from './coach-review-service.mjs';
import { ReviewError, digest } from './coach-review-core.mjs';

const require = createRequire(import.meta.url);
const coachReviewHandler = require('../api/coach-review.js');

const scope = {
  caseId: '11111111-1111-4111-8111-111111111111',
  missionRevisionId: '22222222-2222-4222-8222-222222222222',
  setupRevisionId: '33333333-3333-4333-8333-333333333333',
  resourceRevisionId: '44444444-4444-4444-8444-444444444444'
};
function response() {
  return { headers: {}, code: null, body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; }
  };
}
function fakeFetch(changes = {}) {
  const calls = [];
  const records = {
    cases: { id: scope.caseId, student_alias: 'Student' },
    case_game_mission_draft_revisions: { id: scope.missionRevisionId, case_id: scope.caseId, mission_type: 'daily', slot_number: 1, mission: {} },
    case_game_setup_draft_revisions: { id: scope.setupRevisionId, case_id: scope.caseId, setup: {} },
    case_game_resource_draft_revisions: { id: scope.resourceRevisionId, case_id: scope.caseId, resources: {} },
    ...changes
  };
  return { calls, fetch: async (path, options) => {
    calls.push({ path, options });
    const table = path.slice('/rest/v1/'.length).split('?')[0];
    const value = records[table];
    return { ok: true, json: async () => value === undefined ? null : [value] };
  } };
}

test('source adapter loads only one latest first mission and its matching foundation', async () => {
  const f = fakeFetch();
  const source = await createRepository(f.fetch).readExactRevisions(scope);
  assert.equal(f.calls.length, 4);
  assert.equal(source.mission.revision_id, scope.missionRevisionId);
  assert.equal(source.setup.revision_id, scope.setupRevisionId);
  assert.equal(source.resources.revision_id, scope.resourceRevisionId);
  assert(f.calls.some(c => c.path.includes('mission_type=eq.daily&slot_number=eq.1')));
  assert(f.calls.filter(c => c.path.includes('draft_revisions')).every(c => c.path.endsWith('order=created_at.desc,id.desc&limit=1')));
  assert(f.calls.every(c => !/intake|participants|profiles|auth\/v1/.test(c.path)));
});

test('an intervening mission, setup, or resource revision rejects the reviewed scope', async () => {
  for (const table of ['case_game_mission_draft_revisions', 'case_game_setup_draft_revisions', 'case_game_resource_draft_revisions']) {
    const f = fakeFetch({ [table]: { id: '66666666-6666-4666-8666-666666666666', case_id: scope.caseId } });
    await assert.rejects(createRepository(f.fetch).readExactRevisions(scope), e => e.code === 'review_changed');
  }
});

test('read adapter calls only hash lookup RPC and does not request case source rows', async () => {
  const f = fakeFetch();
  await createRepository(f.fetch).findByTokenHash('a'.repeat(64));
  assert.deepEqual(f.calls, [{ path: '/rest/v1/rpc/coach_review_read', options: { method: 'POST', body: JSON.stringify({ submitted_token_hash: 'a'.repeat(64) }) } }]);
});

test('source revision conflicts at atomic insertion remain a review-changed result', async () => {
  const repository = createRepository(async () => ({ ok: false, json: async () => ({ message: 'coach_review_source_changed', code: '40001' }) }));
  await assert.rejects(repository.insertShareAndAudit({}), e => e.status === 409 && e.code === 'review_changed');
});

test('HTTP public read has no cache/referrer/indexing and returns only approved service response', async () => {
  const res = response();
  const body = { reviewId: 'fictional-review', snapshot: { daily_missions: [] } };
  let input;
  await handlePublic({ method: 'POST', body: { token: 'x'.repeat(43) } }, res, { read: async value => { input = value; return { body }; } });
  assert.equal(res.code, 200);
  assert.deepEqual(input, { token: 'x'.repeat(43) });
  assert.equal(res.body, body);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.equal(res.headers['Referrer-Policy'], 'no-referrer');
  assert.equal(res.headers['X-Robots-Tag'], 'noindex, nofollow, noarchive');
  assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
});

test('HTTP public read rejects query overrides before consulting the repository', async () => {
  let read = false;
  for (const query of [{ token: 'x'.repeat(43) }, { caseId: scope.caseId }, { slot: '2' }]) {
    const res = response();
    await handlePublic({ method: 'POST', query, body: { token: 'x'.repeat(43) } }, res, { read: async () => { read = true; } });
    assert.equal(res.code, 404);
    assert.deepEqual(res.body, { error: 'review_unavailable' });
  }
  assert.equal(read, false);
});

test('HTTP public methods and failures do not echo secrets or internal diagnostics', async () => {
  for (const method of ['GET', 'PUT', 'DELETE', 'OPTIONS']) {
    const res = response();
    await handlePublic({ method }, res, { read: () => { throw Error('not reached'); } });
    assert.equal(res.code, 405);
    assert.equal(res.headers.Allow, 'POST');
  }
  for (const status of [400, 404, 500]) {
    const res = response();
    await handlePublic({ method: 'POST', body: { token: 'secret' } }, res, { read: () => { throw Object.assign(Error('secret SQL diagnostic'), { status }); } });
    assert.equal(res.code, status === 500 ? 503 : 404);
    assert(!JSON.stringify(res).includes('secret'));
  }
});

test('admin route passes the original authorization request to prepare, issue, revoke and list', async () => {
  for (const [body, method, expected] of [
    [{ action: 'prepare', scope }, 'prepare', scope],
    [{ action: 'issue', scope, snapshotHash: 'a'.repeat(64), sharingConfirmed: true }, 'issue', { scope, snapshotHash: 'a'.repeat(64), sharingConfirmed: true }],
    [{ action: 'revoke', id: scope.caseId }, 'revoke', scope.caseId],
    [{ action: 'list', caseId: scope.caseId }, 'list', scope.caseId]
  ]) {
    const request = { method: 'POST', body, headers: { authorization: 'Bearer fictional' } };
    const res = response();
    await handleAdmin(request, res, { [method]: async (auth, payload) => { assert.equal(auth, request); assert.deepEqual(payload, expected); return { ok: true }; } });
    assert.equal(res.code, 200);
  }
});

test('admin route refuses unexpected fields, unsupported actions and source overrides', async () => {
  for (const body of [[], null, { action: 'prepare', scope, snapshot: {} }, { action: 'list', caseId: scope.caseId, token: 'x' }, { action: 'revoke', id: scope.caseId, caseId: scope.caseId }, { action: 'exportAll' }]) {
    const res = response();
    await handleAdmin({ method: 'POST', body }, res, {});
    assert.equal(res.code, 400);
  }
});

test('admin auth failures do not disclose private diagnostic text', async () => {
  for (const status of [401, 403]) {
    const res = response();
    await handleAdmin({ method: 'POST', body: { action: 'prepare', scope } }, res, { prepare: () => { throw Object.assign(Error('private account details'), { status }); } });
    assert.equal(res.code, status);
    assert.deepEqual(res.body, { error: 'admin_required' });
  }
});

test('admin revision conflict is visible without disclosing case data', async () => {
  const res = response();
  await handleAdmin({ method: 'POST', body: { action: 'prepare', scope } }, res, { prepare: () => { throw new ReviewError('review_changed', 409); } });
  assert.equal(res.code, 409);
  assert.deepEqual(res.body, { error: 'review_changed' });
});

test('public entry has no participant authorization, teacher magic link or study event dependency', () => {
  const source = readFileSync(new URL('../api/coach-review.js', import.meta.url), 'utf8');
  assert(!/generate_link|teacher-game|study_event|telemetry|auth\/v1/.test(source));
  assert.match(source, /handlePublic/);
});

test('combined deployed handler serves token reads without a user session', async () => {
  const previousFetch = global.fetch;
  const keys = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
  const previousEnv = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  process.env.SUPABASE_URL = 'https://fictional-db.example';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fictional-service-key';
  const calls = [];
  const snapshot = { fixture: 'Fictional frozen review response' };
  const row = { id: scope.caseId, snapshot, snapshot_hash: digest(snapshot), created_at: new Date(Date.now() - 60000).toISOString(), expires_at: new Date(Date.now() + 86400000).toISOString(), revoked_at: null };
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => row };
  };
  try {
    const res = response();
    await coachReviewHandler({ method: 'POST', headers: {}, body: { token: 'x'.repeat(43) } }, res);
    assert.equal(res.code, 200);
    assert.deepEqual(res.body.snapshot, snapshot);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://fictional-db.example/rest/v1/rpc/coach_review_read');
    assert.deepEqual(Object.keys(JSON.parse(calls[0].options.body)), ['submitted_token_hash']);
  } finally {
    global.fetch = previousFetch;
    for (const key of keys) if (previousEnv[key] === undefined) delete process.env[key]; else process.env[key] = previousEnv[key];
  }
});

test('combined deployed handler still requires admin authorization for every management action', async () => {
  for (const body of [
    { action: 'prepare', scope },
    { action: 'issue', scope, snapshotHash: 'a'.repeat(64), sharingConfirmed: true },
    { action: 'revoke', id: scope.caseId },
    { action: 'list', caseId: scope.caseId }
  ]) {
    const res = response();
    await coachReviewHandler({ method: 'POST', headers: {}, body }, res);
    assert.equal(res.code, 401);
    assert.deepEqual(res.body, { error: 'admin_required' });
  }
});

test('combined deployed handler rejects teachers and permits an active admin list only after profile verification', async () => {
  const previousFetch = global.fetch;
  const keys = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
  const previousEnv = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  process.env.SUPABASE_URL = 'https://fictional-db.example';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fictional-service-key';
  try {
    for (const role of ['teacher', 'research_admin']) {
      const calls = [];
      global.fetch = async url => {
        calls.push(String(url));
        if (String(url).endsWith('/auth/v1/user')) return { ok: true, json: async () => ({ id: scope.caseId }) };
        if (String(url).includes('/profiles?')) return { ok: true, json: async () => [{ id: scope.caseId, active: true, role }] };
        return { ok: true, json: async () => [] };
      };
      const res = response();
      await coachReviewHandler({ method: 'POST', headers: { authorization: 'Bearer fictional' }, body: { action: 'list', caseId: scope.caseId } }, res);
      assert.equal(res.code, role === 'teacher' ? 403 : 200);
      assert.equal(calls.length, role === 'teacher' ? 2 : 3);
      if (role === 'research_admin') {
        assert.deepEqual(res.body, { reviews: [] });
        assert(calls[2].endsWith('/rest/v1/rpc/coach_review_list'));
      }
    }
  } finally {
    global.fetch = previousFetch;
    for (const key of keys) if (previousEnv[key] === undefined) delete process.env[key]; else process.env[key] = previousEnv[key];
  }
});

test('deployment keeps the database helper outside the twelve API handlers', () => {
  const helper = require('./research-admin-server.js');
  assert.equal(typeof helper.authorize, 'function');
  assert.equal(typeof helper.supabaseFetch, 'function');
  assert.throws(() => readFileSync(new URL('../api/research-admin-server.js', import.meta.url)), { code: 'ENOENT' });
  assert.throws(() => readFileSync(new URL('../api/research-admin-coach-review.js', import.meta.url)), { code: 'ENOENT' });
});
