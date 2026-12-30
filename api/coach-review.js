'use strict';
module.exports = async function handler(request, response) {
  if (request.method === 'POST' && request.body?.scope === 'observer-checklist') {
    return require('../server/fidelity-review')(request, response);
  }
  const { handlePublic, handleAdmin } = await import('../server/coach-review-service.mjs');
  // Administrative actions retain their research-admin authorization checks.
  // A public token read can never select a write operation.
  const administrative = request.body && typeof request.body === 'object'
    && Object.hasOwn(request.body, 'action');
  return administrative ? handleAdmin(request, response) : handlePublic(request, response);
};
