'use strict';
const crypto = require('node:crypto');
const { isEligibleStudyDay } = require('./granite-study-calendar');
const TOKEN_PARAMETER = 'mr_weekly_token';
const EMAIL_SUBJECT = 'Quick Mission: Reinforceable weekly check-in';
const DEFAULT_WEEKLY_QUALTRICS_URL = 'https://educationutah.co1.qualtrics.com/jfe/form/SV_9MsIT9TZXCdeIWa';
function createRawToken() { return crypto.randomBytes(32).toString('base64url'); }
function hashToken(token) { return crypto.createHash('sha256').update(String(token), 'utf8').digest('hex'); }
function qualtricsConfiguration(configuredUrl = process.env.WEEKLY_TEACHER_CHECKIN_QUALTRICS_URL || DEFAULT_WEEKLY_QUALTRICS_URL) {
  try {
    const url = new URL(configuredUrl);
    const surveyPath = /^\/jfe\/form\/SV_[A-Za-z0-9_-]+\/?$/i.test(url.pathname);
    const qualtricsHost = /(^|\.)qualtrics\.com$/i.test(url.hostname);
    return { configured: url.protocol === 'https:' && !url.username && !url.password && qualtricsHost && surveyPath, url };
  } catch { return { configured: false, url: null }; }
}
function buildQualtricsUrl(rawToken, participantCode, weekNumber, configuredUrl = process.env.WEEKLY_TEACHER_CHECKIN_QUALTRICS_URL || DEFAULT_WEEKLY_QUALTRICS_URL) {
  const config = qualtricsConfiguration(configuredUrl);
  if (!config.configured) return null;
  const url = new URL(config.url);
  url.search = '';
  url.hash = '';
  url.searchParams.set(TOKEN_PARAMETER, rawToken);
  url.searchParams.set('participant_code', participantCode);
  url.searchParams.set('week_number', String(weekNumber));
  return url.toString();
}
function completionUrl(rawToken, origin) {
  const url = new URL('/weekly-checkin-complete/', origin);
  url.searchParams.set('token', rawToken);
  return url.toString();
}
function weeklyEmail({ teacherFirstName, checkinUrl }) {
  return { subject: EMAIL_SUBJECT, text: `Hi ${teacherFirstName},\n\nBefore you wrap up the week, please complete this quick check-in about how things went this week. It should take about 1–2 minutes.\n\nComplete Weekly Check-In: ${checkinUrl}\n\nThank you!\n\nJess` };
}
function interventionWeeks(start, end) {
  const parse = value => { const [y,m,d]=value.split('-').map(Number); return new Date(Date.UTC(y,m-1,d)); };
  const iso = date => date.toISOString().slice(0,10);
  const first=parse(start), last=parse(end); if(first>last)return [];
  const monday=new Date(first); const day=monday.getUTCDay()||7; monday.setUTCDate(monday.getUTCDate()-(day-1));
  const weeks=[];
  for(const cursor=new Date(monday);cursor<=last;cursor.setUTCDate(cursor.getUTCDate()+7)){
    const friday=new Date(cursor);friday.setUTCDate(friday.getUTCDate()+4);
    if(friday>=first) weeks.push({week_start:iso(cursor),week_end:iso(friday)});
  }
  return weeks;
}
function resolvedInterventionPeriod(history = [], today) {
  const corrected = new Map([...history].sort((a,b) => String(a.effective_date).localeCompare(String(b.effective_date)) || String(a.recorded_at).localeCompare(String(b.recorded_at)) || String(a.id).localeCompare(String(b.id))).map(row => [row.effective_date, row]));
  const phases = [...corrected.values()].sort((a,b) => a.effective_date.localeCompare(b.effective_date));
  const intervention = phases.find(row => row.phase === 'intervention');
  if (!intervention) return null;
  const next = phases.find(row => row.effective_date > intervention.effective_date && row.phase !== 'intervention');
  return { start: intervention.effective_date, end: next ? previousDate(next.effective_date) : today };
}
function previousDate(dateKey) { const date=new Date(`${dateKey}T12:00:00Z`);date.setUTCDate(date.getUTCDate()-1);return date.toISOString().slice(0,10); }
function eligibleInterventionWeeks(start, end) {
  return interventionWeeks(start,end).filter(week => {
    for(let date=week.week_start;date<=week.week_end;){ if(date>=start&&date<=end&&isEligibleStudyDay(date))return true; const next=new Date(`${date}T12:00:00Z`);next.setUTCDate(next.getUTCDate()+1);date=next.toISOString().slice(0,10); }
    return false;
  });
}
function interventionWeekContext(history, today) {
  const period=resolvedInterventionPeriod(history,today);
  if(!period || today<period.start || today>period.end)return null;
  const weeks=eligibleInterventionWeeks(period.start,period.end);
  const date=new Date(`${today}T12:00:00Z`),weekday=date.getUTCDay();date.setUTCDate(date.getUTCDate()-(weekday===0?6:weekday-1));
  const currentMonday=date.toISOString().slice(0,10);
  const index=weeks.findIndex(week=>week.week_start===currentMonday);
  return index<0?null:{...weeks[index],week_number:index+1};
}
function interventionWeekNumber(weeklyRows, weekStart) {
  const index=(weeklyRows||[]).findIndex(row=>row.week_start===weekStart);
  return index<0?null:index+1;
}
module.exports={TOKEN_PARAMETER,EMAIL_SUBJECT,DEFAULT_WEEKLY_QUALTRICS_URL,createRawToken,hashToken,qualtricsConfiguration,buildQualtricsUrl,completionUrl,weeklyEmail,interventionWeeks,resolvedInterventionPeriod,eligibleInterventionWeeks,interventionWeekContext,interventionWeekNumber};
