'use strict';
module.exports = async function handler(request, response) {
  const { handlePublic } = await import('../server/coach-review-service.mjs');
  return handlePublic(request, response);
};
