'use strict';
module.exports = async function handler(request, response) {
  const { handleAdmin } = await import('../server/coach-review-service.mjs');
  return handleAdmin(request, response);
};
