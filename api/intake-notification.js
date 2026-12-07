'use strict';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ADMIN_URL = 'https://www.missionreinforceable.com/research-admin/#intake-queue-section';

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

// Never include intake contents, identifying information, or a case-specific link in email.
function formatEmail() {
  const subject = 'New Mission: Reinforceable intake received';
  const text = 'Hi Jess,\n\nA new Mission: Reinforceable intake has been submitted and is ready for your review.\n\nSign in to Research Admin to review the intake:\n' + ADMIN_URL + '\n\nFor confidentiality, intake details are available only in the secure dashboard.';
  const html = '<!doctype html><html><body style="font-family:Arial,sans-serif;line-height:1.6;color:#222"><h1 style="font-size:22px">New intake received</h1><p>Hi Jess,</p><p>A new Mission: Reinforceable intake has been submitted and is ready for your review.</p><p><a href="' + ADMIN_URL + '">Review intake in Research Admin</a></p><p>For confidentiality, intake details are available only in the secure dashboard.</p></body></html>';
  return { subject, html, text };
}

function sendJson(response, status, body) {
  response.status(status).json(body);
}

async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed' });
  }
  const requestId = request.body && request.body.request_id;
  if (!UUID_PATTERN.test(requestId || '') || Object.keys(request.body || {}).some(key => key !== 'request_id')) {
    return sendJson(response, 400, { error: 'Invalid request' });
  }

  const requiredEnvironment = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'RESEND_API_KEY', 'INTAKE_NOTIFICATION_EMAIL', 'INTAKE_NOTIFICATION_FROM_EMAIL'];
  if (requiredEnvironment.some(name => !process.env[name])) {
    console.error('Intake notification configuration is incomplete.');
    return sendJson(response, 500, { error: 'Notification unavailable' });
  }

  try {
    const queryUrl = `${process.env.SUPABASE_URL}/rest/v1/intake_requests?request_id=eq.${encodeURIComponent(requestId)}&select=request_id&limit=1`;
    const intakeResponse = await fetch(queryUrl, { headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`
    } });
    if (!intakeResponse.ok) throw new Error(`Supabase lookup returned ${intakeResponse.status}`);
    const rows = await intakeResponse.json();
    if (!Array.isArray(rows) || rows.length !== 1) return sendJson(response, 404, { error: 'Request not found' });

    const email = formatEmail();
    const resendResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `intake-request/${requestId}`
      },
      body: JSON.stringify({
        from: process.env.INTAKE_NOTIFICATION_FROM_EMAIL,
        to: [process.env.INTAKE_NOTIFICATION_EMAIL],
        subject: email.subject,
        html: email.html,
        text: email.text
      })
    });
    if (!resendResponse.ok) throw new Error(`Resend returned ${resendResponse.status}`);
    return sendJson(response, 200, { delivered: true });
  } catch (error) {
    console.error('Intake notification delivery failed.', { requestId, error: error.message });
    return sendJson(response, 502, { error: 'Notification delivery failed' });
  }
}

module.exports = handler;
module.exports.escapeHtml = escapeHtml;
module.exports.formatEmail = formatEmail;
