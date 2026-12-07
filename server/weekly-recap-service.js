'use strict';

const { isEligibleStudyDay } = require('./granite-study-calendar');

const TIMEZONE = 'America/Denver';
const QUALTRICS_HOST = 'educationutah.co1.qualtrics.com';

function validateWeeklyQualtricsUrl(value) {
  if (value == null || String(value).trim() === '') return { valid: true, configured: false, url: null };
  try {
    const original = String(value).trim();
    const url = new URL(original);
    const valid = url.protocol === 'https:' && url.hostname === QUALTRICS_HOST && !url.username && !url.password;
    return { valid, configured: valid, url: valid ? original : null };
  } catch { return { valid: false, configured: false, url: null }; }
}

function denverDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function shiftDate(dateKey, days) {
  const value = new Date(`${dateKey}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function currentStudyWeek(now = new Date()) {
  const today = denverDate(now);
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const monday = shiftDate(today, -(weekday === 0 ? 6 : weekday - 1));
  return { week_start: monday, week_end: shiftDate(monday, 4), timezone: TIMEZONE };
}

function eligibleStudyDays(window) {
  let date = window.week_start;
  let count = 0;
  while (date <= window.week_end) {
    if (isEligibleStudyDay(date)) count++;
    date = shiftDate(date, 1);
  }
  return count;
}

function summarizeSessions(sessions, content, window) {
  const pools = {
    daily: new Set((content.daily_missions || []).map(item => item.id)),
    mystery: new Set((content.wildcard_missions || []).map(item => item.id)),
    crisis: new Set((content.crisis_missions || []).map(item => item.id))
  };
  const valid = sessions.filter(row => row.participant_id === content.participant_id && row.case_id === content.case_id && row.status === 'completed' && row.qa_mode === false && pools[row.mode]?.has(row.mission_id) && row.game_content_version === content.version && row.study_date >= window.week_start && row.study_date <= window.week_end && isEligibleStudyDay(row.study_date));
  const mix = { daily: 0, mystery: 0, crisis: 0 };
  valid.forEach(row => { mix[row.mode]++; });
  return {
    week_start: window.week_start,
    week_end: window.week_end,
    timezone: TIMEZONE,
    missions_completed: valid.length,
    days_practiced: new Set(valid.map(row => row.study_date)).size,
    eligible_study_days: eligibleStudyDays(window),
    mission_mix: mix,
    behavior_plan_xp: null,
    xp_available: false
  };
}

async function loadWeeklySummary(caseId, supabaseFetch, now = new Date()) {
  const period = currentStudyWeek(now);
  const response = await supabaseFetch('/rest/v1/rpc/research_admin_weekly_game_summary', { method: 'POST', body: JSON.stringify({ target_case_id: caseId, target_week_start: period.week_start }) });
  if (!response.ok) throw new Error('Weekly summary could not be calculated');
  const summary = await response.json();
  return { ...summary, eligible_study_days: eligibleStudyDays(period) };
}


const RECAP_COUNT_VERSION = 'participant-workdays-v1';
const EXCUSED_REASONS = new Set(['teacher_unavailable','teacher_absent']);
const RECAP_MODES = Object.freeze({ daily:'daily', wild:'mystery', wildcard:'mystery', mystery:'mystery', crisis:'crisis' });
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T12:00:00Z')) && new Date(value + 'T12:00:00Z').toISOString().slice(0,10) === value;
const dateOrder = (a,b) => String(a.recorded_at || '').localeCompare(String(b.recorded_at || '')) || String(a.id || '').localeCompare(String(b.id || ''));

function participantWeeklySummary({participantId,caseId,history,availability,sessions,window,throughDate}) {
  if(!participantId || !caseId || !Array.isArray(history) || !Array.isArray(availability) || !Array.isArray(sessions) ||
    !validDate(window?.week_start) || !validDate(window?.week_end) || !validDate(throughDate) ||
    new Date(window.week_start+'T12:00:00Z').getUTCDay()!==1 || window.week_end!==shiftDate(window.week_start,4))
    throw new Error('Incomplete weekly participation evidence');
  const phaseByDate=new Map();
  for(const row of [...history].sort(dateOrder)){
    if(!validDate(row.effective_date)||!row.phase)throw new Error('Invalid phase history');
    phaseByDate.set(row.effective_date,row.phase);
  }
  const phases=[...phaseByDate].sort((a,b)=>a[0].localeCompare(b[0]));
  const phaseOn=date=>phases.filter(([d])=>d<=date).at(-1)?.[1]||null;
  const latest=new Map();
  for(const row of [...availability].sort(dateOrder)){
    if(row.participant_id!==participantId || row.case_id!==caseId || !validDate(row.study_date) ||
       ![null,'teacher_unavailable','teacher_absent','student_absent','schedule_disruption'].includes(row.reason))
      throw new Error('Invalid availability evidence');
    latest.set(row.study_date,row.reason);
  }
  const interventionDates=[];
  for(let d=window.week_start;d<=window.week_end&&d<=throughDate;d=shiftDate(d,1))
    if(isEligibleStudyDay(d)&&phaseOn(d)==='intervention')interventionDates.push(d);
  const inWeek=new Set(interventionDates),expectedDates=interventionDates.filter(d=>!EXCUSED_REASONS.has(latest.get(d))),expected=new Set(expectedDates);
  const mix={daily:0,mystery:0,crisis:0},completedDates=new Set(),completedExpectedDates=new Set(),seen=new Set();
  for(const row of sessions){
    if(row.participant_id!==participantId||row.case_id!==caseId)throw new Error('Weekly session scope mismatch');
    if(row.qa_mode!==false||row.status!=='completed')continue;
    if(!row.id||seen.has(row.id))throw new Error('Invalid or duplicated session record');
    seen.add(row.id);
    if(typeof row.ended_at!=='string'||!Number.isFinite(Date.parse(row.ended_at)))throw new Error('Completed session missing completion timestamp');
    const day=denverDate(new Date(row.ended_at));
    if(!inWeek.has(day))continue;
    const mode=RECAP_MODES[row.mode];
    if(!mode||!Object.hasOwn(mix,mode)||typeof row.mission_id!=='string'||!row.mission_id.trim()||!Number.isSafeInteger(row.game_content_version)||row.game_content_version<1)
      throw new Error('Completed session needs research review');
    // Preserve recorded completions across released content versions. Do not relabel historical gameplay by the latest published version.
    mix[mode]++;completedDates.add(day);
    if(expected.has(day))completedExpectedDates.add(day);
  }
  return {
    week_start:window.week_start,week_end:window.week_end,timezone:TIMEZONE,count_version:RECAP_COUNT_VERSION,
    missions_completed:mix.daily+mix.mystery+mix.crisis,
    days_practiced:completedExpectedDates.size,
    recorded_days_practiced:completedDates.size,
    eligible_study_days:expectedDates.length,
    expected_participation_days:expectedDates.length,
    excused_days:interventionDates.length-expectedDates.length,
    intervention_school_days:interventionDates.length,
    excused_days_with_practice:[...completedDates].filter(d=>!expected.has(d)).length,
    mission_mix:mix,behavior_plan_xp:null,xp_available:false
  };
}

async function readCompleteRows(supabaseFetch,path){
  const all=[],pageSize=100;
  // Exact count checks prevent a truncated week from silently becoming zero engagement.
  let expected=null;
  for(let offset=0;offset<=10000;offset+=pageSize){
    const response=await supabaseFetch(path,{headers:{Prefer:'count=exact',Range:`${offset}-${offset+pageSize-1}`,'Range-Unit':'items'}});
    if(!response.ok)throw new Error('Weekly participation evidence could not be loaded');
    const rows=await response.json(),range=response.headers.get('content-range')||'',match=/\/(\d+)$/.exec(range),count=match?Number(match[1]):null;
    if(!Array.isArray(rows)||count===null||!Number.isSafeInteger(count)||count>10000||expected!==null&&count!==expected)
      throw new Error('Weekly participation source count is unavailable or changed');
    expected=count;all.push(...rows);
    if(all.length===expected)return all;
    if(all.length>expected||rows.length!==pageSize)throw new Error('Weekly participation source was truncated');
  }
  throw new Error('Weekly participation source exceeds review limit');
}

async function loadParticipationEvidence(candidate,supabaseFetch,start,end){
  if(!candidate?.participant_id||!candidate?.case_id||!validDate(start)||!validDate(end)||end<start)throw new Error('Weekly participant assignment or period missing');
  const scope='participant_id=eq.'+encodeURIComponent(candidate.participant_id)+'&case_id=eq.'+encodeURIComponent(candidate.case_id);
  const a='/rest/v1/participant_study_day_status_events?'+scope+'&study_date=gte.'+start+'&study_date=lte.'+end+'&select=id,participant_id,case_id,study_date,reason,recorded_at&order=id.asc';
  const s='/rest/v1/game_sessions?'+scope+'&qa_mode=eq.false&status=eq.completed&ended_at=gte.'+shiftDate(start,-1)+'T00:00:00Z&ended_at=lt.'+shiftDate(end,2)+'T00:00:00Z&select=id,participant_id,case_id,mode,mission_id,game_content_version,status,qa_mode,ended_at&order=id.asc';
  const [availability,sessions]=await Promise.all([readCompleteRows(supabaseFetch,a),readCompleteRows(supabaseFetch,s)]);
  return {availability,sessions};
}
async function loadParticipantWeeklySummary(candidate,history,supabaseFetch,now=new Date()){
  const window=currentStudyWeek(now),throughDate=denverDate(now);
  const evidence=await loadParticipationEvidence(candidate,supabaseFetch,window.week_start,window.week_end);
  return participantWeeklySummary({participantId:candidate.participant_id,caseId:candidate.case_id,history,...evidence,window,throughDate});
}
async function loadParticipantPeriodSummary(candidate,history,supabaseFetch,start,end){
  if(!validDate(start)||!validDate(end)||end<start)throw new Error('Invalid intervention period');
  const evidence=await loadParticipationEvidence(candidate,supabaseFetch,start,end);
  const total={scheduledStudyDays:0,excusedStudyDays:0,expectedMissionDays:0,completedExpectedMissionDays:0,periodStart:start,periodEnd:end,authoritativeTimezone:TIMEZONE,count_version:RECAP_COUNT_VERSION};
  let monday=currentStudyWeek(new Date(start+'T18:00:00Z')).week_start;
  while(monday<=end){
    const window={week_start:monday,week_end:shiftDate(monday,4)};
    const summary=participantWeeklySummary({participantId:candidate.participant_id,caseId:candidate.case_id,history,...evidence,window,throughDate:end});
    total.scheduledStudyDays+=summary.intervention_school_days;total.excusedStudyDays+=summary.excused_days;
    total.expectedMissionDays+=summary.expected_participation_days;total.completedExpectedMissionDays+=summary.days_practiced;
    monday=shiftDate(monday,7);
  }
  return total;
}

module.exports = { TIMEZONE, QUALTRICS_HOST, validateWeeklyQualtricsUrl, denverDate, currentStudyWeek, eligibleStudyDays, summarizeSessions, loadWeeklySummary, RECAP_COUNT_VERSION, participantWeeklySummary, loadParticipantWeeklySummary, loadParticipantPeriodSummary };
