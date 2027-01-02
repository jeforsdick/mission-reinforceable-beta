// Calendar dates and phase events are research evidence; draft planner dates never establish phase.
// December working targets are advisory until the investigator reconciles the current approved protocol.
import {isStudyDay} from './procedural-fidelity.mjs';
export const TIMING_TARGETS=Object.freeze({instructionalWeeks:4,masteryPercent:90,masteryConsecutive:3});
export const validStudyDate=d=>{
 if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d))return false;
 const t=new Date(d+'T12:00:00Z');return Number.isFinite(+t)&&t.toISOString().slice(0,10)===d;
};
export function shiftDate(d,n){
 if(!validStudyDate(d)||!Number.isInteger(n))throw Error('Valid study date and integer offset required');
 const t=new Date(d+'T12:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);
}
export function localStudyDate(now=new Date()){
 const v=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));return v.year+'-'+v.month+'-'+v.day;
}
const phases=new Set(['prebaseline','baseline','intervention','maintenance','complete','withdrawn']);
const byDate=(a,b)=>a.effective_date.localeCompare(b.effective_date)||String(a.recorded_at||'').localeCompare(String(b.recorded_at||''))||String(a.id||'').localeCompare(String(b.id||''));
export function canonicalPhases(c,asOf=null){
 return [...new Map([...(c?.phase_history||[])].filter(r=>validStudyDate(r.effective_date)&&phases.has(r.phase)&&(!asOf||r.effective_date<=asOf)).sort(byDate).map(r=>[r.effective_date,r])).values()];
}
export function phaseEpisodes(c,asOf=null){
 const events=canonicalPhases(c,asOf),episodes=[];
 for(const event of events){
  const last=episodes.at(-1);
  if(last?.phase===event.phase)continue;
  if(last)last.nextDate=event.effective_date;
  episodes.push({phase:event.phase,start:event.effective_date,nextDate:null,event});
 }
 return episodes;
}
export function phaseOnDate(c,date){
 if(!validStudyDate(date))return null;
 return canonicalPhases(c,date).at(-1)?.phase||'prebaseline';
}
export function recordedPhasePeriod(c,phase,today=localStudyDate()){
 if(!validStudyDate(today))return null;
 const periods=phaseEpisodes(c,today).filter(r=>r.phase===phase);
 const last=periods.at(-1);if(!last)return null;
 return {start:last.start,end:shiftDate(last.nextDate||today,-1),closed:!!last.nextDate,nextDate:last.nextDate};
}
export function eligibleStudyDates(start,end,eligible=isStudyDay){
 if(!validStudyDate(start)||!validStudyDate(end)||start>end||(Date.parse(end)-Date.parse(start))/86400000>3660)return [];
 const dates=[];for(let d=start;d<=end;d=shiftDate(d,1))if(eligible(d))dates.push(d);
 return dates;
}
// A rolling instructional week is a completed seven-day block anchored to the actual intervention start.
// Shortened school weeks count; entirely closed blocks do not. Mission days stay a separate exposure measure.
export function completedInstructionalWeeks(start,end,eligible=isStudyDay){
 if(!validStudyDate(start)||!validStudyDate(end)||start>end||(Date.parse(end)-Date.parse(start))/86400000>3660)return 0;
 let count=0;
 for(let w=start;shiftDate(w,6)<=end;w=shiftDate(w,7))if(eligibleStudyDates(w,shiftDate(w,6),eligible).length)count++;
 return count;
}
export function instructionalReviewDate(start,eligible=isStudyDay){
 if(!validStudyDate(start))return null;
 let count=0,w=start;
 // Bound projection to the supported academic-calendar horizon; never invent school days.
 for(let i=0;i<53;i++,w=shiftDate(w,7)){
  if(eligibleStudyDates(w,shiftDate(w,6),eligible).length&&++count===TIMING_TARGETS.instructionalWeeks)return shiftDate(w,7);
 }
 return null;
}
export const scorePercent=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100||typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=100;
export function periodObservationRows(rows,c,phase,today=localStudyDate()){
 const p=recordedPhasePeriod(c,phase,today);if(!p)return [];
 // Today's finalized measurement may inform visual review. Today is not yet an elapsed instructional date.
 const end=p.closed?p.end:today;
 return rows.filter(r=>r.summary_revision_id&&r.phase===phase&&validStudyDate(r.observation_date)&&r.observation_date>=p.start&&r.observation_date<=end&&phaseOnDate(c,r.observation_date)===phase)
  .sort((a,b)=>a.observation_date.localeCompare(b.observation_date)||Number(a.session_number||0)-Number(b.session_number||0)||String(a.id||'').localeCompare(String(b.id||'')));
}
export function interventionTiming(c,rows,today=localStudyDate()){
 const p=recordedPhasePeriod(c,'intervention',today);if(!p)return null;
 const episodes=phaseEpisodes(c,today),reopened=episodes.filter(x=>x.phase==='intervention').length>1;
 const matched=periodObservationRows(rows,c,'intervention',today),lastThree=matched.slice(-TIMING_TARGETS.masteryConsecutive);
 const mastery=lastThree.length===TIMING_TARGETS.masteryConsecutive&&lastThree.every(r=>scorePercent(r.teacher_fidelity_percent)&&Number(r.teacher_fidelity_percent)>=TIMING_TARGETS.masteryPercent);
 const days=eligibleStudyDates(p.start,p.end).length,instructionalWeeks=completedInstructionalWeeks(p.start,p.end),reviewDate=instructionalReviewDate(p.start);
 const durationMet=instructionalWeeks>=TIMING_TARGETS.instructionalWeeks;
 return {start:p.start,end:p.end,days,instructionalWeeks,reviewDate,durationMet,observations:matched.filter(r=>scorePercent(r.teacher_fidelity_percent)).length,mastery,reviewDue:!p.closed&&phaseOnDate(c,today)==='intervention'&&durationMet,reopened};
}
// Nonstandard transitions may be documented corrections or deviations. Flag; never edit history.
export function phaseHistoryIssues(c,today=localStudyDate()){
 const raw=c?.phase_history||[],events=canonicalPhases(c,today),episodes=phaseEpisodes(c,today);
 const order={prebaseline:0,baseline:1,intervention:2,maintenance:3,complete:4};
 const problems=[];
 if(raw.some(x=>!validStudyDate(x.effective_date)||!phases.has(x.phase)))problems.push('invalid phase/date event');
 if(raw.some(x=>validStudyDate(x.effective_date)&&x.effective_date>today))problems.push('future-dated phase event');
 for(let i=0;i<episodes.length;i++){
  const now=episodes[i].phase,prior=i?episodes[i-1].phase:'prebaseline';
  if(now==='withdrawn')continue;
  if(prior==='withdrawn'||prior==='complete'&&now!=='complete'||order[now]<order[prior]||order[now]>order[prior]+1)problems.push(prior+' → '+now);
 }
 if(c?.current_phase&&c.current_phase!==(events.at(-1)?.phase||'prebaseline'))problems.push('current phase differs from effective history');
 return [...new Set(problems)];
}

