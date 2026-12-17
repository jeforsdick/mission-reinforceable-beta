import server from '../api/research-admin-server.js';
import { createReviewService, ReviewError, RESPONSE_HEADERS } from './coach-review-core.mjs';

export { RESPONSE_HEADERS };
const DEFAULT_ORIGIN = 'https://www.missionreinforceable.com';

function origin() {
  // A request Host header must never choose where the capability is sent.
  return new URL(process.env.PUBLIC_SITE_URL || process.env.TEACHER_GAME_URL || DEFAULT_ORIGIN).origin;
}

export function createRepository(fetchImpl = server.supabaseFetch) {
  async function request(path, options) {
    const response = await fetchImpl(`/rest/v1/${path}`, options);
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      if (body?.message === 'coach_review_source_changed') throw new ReviewError('review_changed', 409);
      throw new ReviewError('review_service_unavailable', 503);
    }
    return body;
  }
  async function one(path) {
    const rows = await request(path);
    if (!Array.isArray(rows) || rows.length !== 1) throw new ReviewError('source_unavailable', 409);
    return rows[0];
  }
  const rpc = (name, body) => request(`rpc/${name}`, { method: 'POST', body: JSON.stringify(body) });
  return {
    async readExactRevisions(scope) {
      // Fetch the latest complete saved rows, then require exact reviewed IDs.
      // This prevents preparing or issuing an older revision accidentally.
      const caseFilter = `case_id=eq.${encodeURIComponent(scope.caseId)}`;
      const order = 'order=created_at.desc,id.desc&limit=1';
      const [caseRow, mission, setup, resources] = await Promise.all([
        one(`cases?id=eq.${encodeURIComponent(scope.caseId)}&select=id,student_alias&limit=1`),
        one(`case_game_mission_draft_revisions?${caseFilter}&mission_type=eq.daily&slot_number=eq.1&select=id,case_id,mission_type,slot_number,mission&${order}`),
        one(`case_game_setup_draft_revisions?${caseFilter}&select=id,case_id,setup&${order}`),
        one(`case_game_resource_draft_revisions?${caseFilter}&select=id,case_id,resources&${order}`)
      ]);
      if (mission.id !== scope.missionRevisionId || setup.id !== scope.setupRevisionId || resources.id !== scope.resourceRevisionId) {
        throw new ReviewError('review_changed', 409);
      }
      return {
        case: caseRow,
        mission: { ...mission, revision_id: mission.id },
        setup: { ...setup, revision_id: setup.id },
        resources: { ...resources, revision_id: resources.id }
      };
    },
    insertShareAndAudit: row => rpc('coach_review_issue', { share: row }),
    findByTokenHash: hash => rpc('coach_review_read', { submitted_token_hash: hash }),
    revokeShareAndAudit: (id, at, actor) => rpc('coach_review_revoke', { review_id: id, actor_id: actor }),
    listShares: caseId => rpc('coach_review_list', { selected_case_id: caseId })
  };
}

export function makeService(dependencies = {}) {
  return createReviewService({
    repository: dependencies.repository || createRepository(),
    authorizeAdmin: dependencies.authorizeAdmin || (async request => {
      const user = await server.authorize(request);
      return { id: user.id, active: true, role: 'research_admin' };
    }),
    origin: dependencies.origin || origin(),
    ...(dependencies.clock ? { clock: dependencies.clock } : {})
  });
}

export function setHeaders(response) {
  for (const [key, value] of Object.entries(RESPONSE_HEADERS)) response.setHeader(key, value);
}

export async function handlePublic(request, response, service = makeService()) {
  setHeaders(response);
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'method_not_allowed' });
  }
  // The capability only belongs in the POST body. Query overrides are refused.
  if (Object.keys(request.query || {}).length) return response.status(404).json({ error: 'review_unavailable' });
  try {
    const result = await service.read(request.body);
    return response.status(200).json(result.body);
  } catch (error) {
    // Do not echo tokens, database diagnostics, source identifiers or stack traces.
    return response.status(error.status === 404 || error.status === 400 ? 404 : 503)
      .json({ error: error.status === 404 || error.status === 400 ? 'review_unavailable' : 'review_service_unavailable' });
  }
}

export async function handleAdmin(request, response, service = makeService()) {
  setHeaders(response);
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'method_not_allowed' });
  }
  if (Object.keys(request.query || {}).length) return response.status(400).json({ error: 'invalid_request' });
  const input = request.body;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return response.status(400).json({ error: 'invalid_request' });
  try {
    const { action, ...fields } = input;
    if (action === 'prepare' && Object.keys(fields).length === 1 && Object.hasOwn(fields, 'scope')) {
      return response.status(200).json(await service.prepare(request, fields.scope));
    }
    if (action === 'issue') return response.status(200).json(await service.issue(request, fields));
    if (action === 'list' && Object.keys(fields).length === 1 && Object.hasOwn(fields, 'caseId')) {
      return response.status(200).json(await service.list(request, fields.caseId));
    }
    if (action === 'revoke' && Object.keys(fields).length === 1 && Object.hasOwn(fields, 'id')) {
      return response.status(200).json(await service.revoke(request, fields.id));
    }
    return response.status(400).json({ error: 'invalid_request' });
  } catch (error) {
    const status = [400, 401, 403, 404, 409, 503].includes(error.status) ? error.status : 503;
    const message = error instanceof ReviewError ? error.code : status === 401 || status === 403 ? 'admin_required' : 'review_service_unavailable';
    return response.status(status).json({ error: message });
  }
}
