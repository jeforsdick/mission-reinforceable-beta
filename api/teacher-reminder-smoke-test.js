'use strict';

const { createSmokeTestHandler } = require('../server/teacher-reminder-service');

const smokeTest = createSmokeTestHandler();
const alerts = require('../server/observer-training-alerts');
module.exports = (req,res) => {
  if ((req.method==='POST' && req.query?.action==='observer-training-alerts') ||
      (req.method==='GET' && req.headers['user-agent']?.startsWith('vercel-cron/'))) return alerts(req,res);
  return smokeTest(req,res);
};
