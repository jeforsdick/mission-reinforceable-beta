import assert from 'node:assert/strict';
import {validStudyDate,shiftDate,localStudyDate,canonicalPhases,phaseEpisodes,phaseOnDate,recordedPhasePeriod,eligibleStudyDates,periodObservationRows,interventionTiming,phaseHistoryIssues,scorePercent,completedInstructionalWeeks,instructionalReviewDate} from './research-timing.mjs';
import {interventionEstimate,countInstructionalDays} from './research-workspace-model.mjs';
import {phasePeriod,schoolDays,actualPhase,deriveAdherence} from './study-integrity-model.mjs';
import {actualDates,timingWarnings,scoreResponse} from './teacher-measures-model.mjs';

const events=[
 {id:'b',phase:'baseline',effective_date:'2027-01-05',recorded_at:'2027-01-05T17:00:00Z'},
 {id:'i',phase:'intervention',effective_date:'2027-01-14',recorded_at:'2027-01-14T16:00:00Z'},
 {id:'repeat',phase:'intervention',effective_date:'2027-01-21',recorded_at:'2027-01-21T17:00:00Z'},
 {id:'future',phase:'maintenance',effective_date:'2027-02-12',recorded_at:'2027-02-11T19:00:00Z'}
];
const c={id:'fictional',current_phase:'intervention',phase_history:events};
assert.equal(validStudyDate('2027-02-29'),false);
assert.equal(validStudyDate('2028-02-29'),true);
assert.equal(validStudyDate('2027-02-30'),false);
assert.equal(validStudyDate('2027-1-05'),false);
assert.equal(validStudyDate(null),false);
assert.equal(shiftDate('2027-01-31',1),'2027-02-01');
assert.throws(()=>shiftDate('2027-02-30',1));
assert.equal(localStudyDate(new Date('2027-01-21T04:05:00Z')),'2027-01-20');
assert.equal(localStudyDate(new Date('2027-06-01T05:59:00Z')),'2027-05-31');
assert.equal(eligibleStudyDates('2027-01-14','2027-02-11').length,20);
assert.deepEqual(eligibleStudyDates('2027-01-14','2027-01-20'),['2027-01-14','2027-01-15','2027-01-19','2027-01-20']);
assert.deepEqual(eligibleStudyDates('2027-03-29','2027-04-05'),[]);
assert.deepEqual(eligibleStudyDates('2027-02-30','2027-03-05'),[]);
assert.equal(countInstructionalDays('2027-01-14','2027-02-11'),20);
assert.deepEqual(schoolDays('2027-01-14','2027-01-20'),eligibleStudyDates('2027-01-14','2027-01-20'));
assert.equal(phaseOnDate(c,'2027-01-04'),'prebaseline');
assert.equal(phaseOnDate(c,'2027-01-05'),'baseline');
assert.equal(phaseOnDate(c,'2027-02-11'),'intervention');
assert.equal(phaseOnDate(c,'2027-02-12'),'maintenance');
assert.equal(actualPhase(c,'2027-02-11'),'intervention');
assert.equal(phaseOnDate(c,'2027-02-30'),null);
assert.equal(canonicalPhases(c,'2027-02-11').length,3);
assert.equal(phaseEpisodes(c,'2027-02-11').length,2);
assert.deepEqual(recordedPhasePeriod(c,'intervention','2027-02-11'),{start:'2027-01-14',end:'2027-02-10',closed:false,nextDate:null});
assert.deepEqual(phasePeriod(c,'intervention','2027-02-12'),{start:'2027-01-14',end:'2027-02-11',closed:true,nextDate:'2027-02-12'});
assert.equal(recordedPhasePeriod(c,'intervention','2027-01-13'),null);
assert.deepEqual(recordedPhasePeriod(c,'intervention','2027-01-14'),{start:'2027-01-14',end:'2027-01-13',closed:false,nextDate:null});
const row=(d,n,pct,phase='intervention')=>({id:'obs-'+n,case_id:c.id,observation_date:d,session_number:n,summary_revision_id:'rev-'+n,teacher_fidelity_percent:pct,student_target_behavior_percent:0,phase});
const rows=[row('2027-01-13',1,100),row('2027-02-05',2,90),row('2027-02-08',3,95),row('2027-02-11',4,92),row('2027-02-16',5,100),row('2027-02-17',6,100),row('2027-02-18',7,100)];
const active={...c,phase_history:events.slice(0,3),observation_data:{observations:rows}};
assert.equal(periodObservationRows(rows,c,'intervention','2027-02-12').length,3);
assert.equal(periodObservationRows([...rows,{...row('2027-02-10',99,100),summary_revision_id:null}],c,'intervention','2027-02-12').length,3);
const t=interventionTiming(active,rows,'2027-02-12');
assert.equal(t.days,20);assert.equal(t.observations,3);assert.equal(t.mastery,true);assert.equal(t.reviewDue,true);
assert.deepEqual(interventionEstimate(active,'2027-02-12'),t);
assert.equal(interventionTiming(active,rows,'2027-02-11').days,19);
assert.equal(interventionTiming(active,rows,'2027-02-10').reviewDue,false);
assert.equal(interventionTiming(active,rows,'2027-02-11').reviewDue,true);
assert.equal(interventionTiming(active,rows,'2027-02-11').instructionalWeeks,4);
assert.equal(interventionTiming(active,rows,'2027-02-11').reviewDate,'2027-02-11');
assert.equal(interventionTiming(active,rows,'2027-02-11').durationMet,true);
assert.equal(interventionTiming(active,rows,'2027-01-14').instructionalWeeks,0);
// The five proposed intervention starts have different numbers of instructional dates, but the same four rolling weeks.
for(const [start,review,days] of [['2027-01-14','2027-02-11',19],['2027-01-25','2027-02-22',17],['2027-01-28','2027-02-25',17],['2027-02-03','2027-03-03',17],['2027-02-09','2027-03-09',17]]){
 const planned={current_phase:'intervention',phase_history:[{phase:'intervention',effective_date:start}]};
 const at=interventionTiming(planned,[],review);
 assert.equal(at.reviewDate,review);assert.equal(at.days,days);assert.equal(at.instructionalWeeks,4);assert.equal(at.reviewDue,true);assert.equal(at.mastery,false);
 assert.equal(interventionTiming(planned,[],shiftDate(review,-1)).reviewDue,false);
 assert.equal(interventionTiming(planned,[],start).instructionalWeeks,0);
 const closed={...planned,current_phase:'maintenance',phase_history:[...planned.phase_history,{phase:'maintenance',effective_date:review}]};
 assert.equal(interventionTiming(closed,[],review).reviewDue,false);assert.equal(interventionTiming(closed,[],review).durationMet,true);
}
// Spring break is a full seven-day closure for a Monday-anchored period; partial weeks remain eligible.
assert.equal(completedInstructionalWeeks('2027-03-22','2027-04-18'),3);
assert.equal(completedInstructionalWeeks('2027-03-22','2027-04-25'),4);
assert.equal(instructionalReviewDate('2027-03-22'),'2027-04-26');
assert.equal(instructionalReviewDate('2027-05-25'),null);
assert.equal(completedInstructionalWeeks('2027-01-14','2027-01-13'),0);
assert.equal(instructionalReviewDate('2027-02-30'),null);
assert.equal(interventionTiming(c,rows,'2027-02-12').reviewDue,false);
assert.equal(interventionTiming(active,[...rows,row('2027-02-11',9,89)],'2027-02-12').mastery,false);
assert.equal(interventionTiming(active,rows,'2027-01-14').observations,0);
const correction={...c,phase_history:[events[0],events[1],{id:'z',phase:'baseline',effective_date:'2027-01-14',recorded_at:'2027-01-14T18:00:00Z'}]};
assert.equal(phaseOnDate(correction,'2027-01-15'),'baseline');
assert.equal(interventionTiming(correction,rows,'2027-01-15'),null);
const reopened={...c,current_phase:'intervention',phase_history:[...events,{id:'again',phase:'intervention',effective_date:'2027-02-17'}]};
assert.equal(interventionTiming(reopened,rows,'2027-02-18').start,'2027-02-17');
assert.equal(interventionTiming(reopened,rows,'2027-02-18').reopened,true);
assert.ok(phaseHistoryIssues(reopened,'2027-02-18').includes('maintenance → intervention'));
assert.ok(phaseHistoryIssues(c,'2027-02-11').includes('future-dated phase event'));
assert.ok(!phaseHistoryIssues(active,'2027-02-12').length);
assert.ok(phaseHistoryIssues({...active,current_phase:'maintenance'},'2027-02-12').includes('current phase differs from effective history'));
assert.deepEqual(actualDates(c),{baseline:'2027-01-05',iv:'2027-01-14',end:'2027-02-12'});
assert.match(timingWarnings({measure:'tses_pre',response_date:'2027-01-05'},c)[0],/Same-day/);
assert.match(timingWarnings({measure:'urp_ir',response_date:'2027-02-11'},c)[0],/precedes/);
assert.ok(timingWarnings({measure:'tses_post',response_date:'2027-02-18'},reopened).some(w=>w.includes('Multiple intervention periods')));
assert.equal(scorePercent(0),true);assert.equal(scorePercent('0'),true);assert.equal(scorePercent(false),false);assert.equal(scorePercent(null),false);assert.equal(scorePercent(' '),false);
const ev={sessions:{ok:true,data:[
 {case_id:c.id,status:'completed',qa_mode:false,ended_at:'2027-01-14T17:00:00Z'},
 {case_id:c.id,status:'completed',qa_mode:false,ended_at:'2027-01-14T18:00:00Z'},
 {case_id:c.id,status:'completed',qa_mode:true,ended_at:'2027-01-19T18:00:00Z'},
 {case_id:c.id,status:'completed',qa_mode:false,ended_at:'2027-01-21T04:05:00Z'},
 {case_id:c.id,status:'completed',qa_mode:false,ended_at:'2027-01-18T18:00:00Z'}
]},availability:{ok:true,data:[
 {case_id:c.id,study_date:'2027-01-15',reason:'teacher_unavailable',recorded_at:'2027-01-15T14:00:00Z',id:'a'},
 {case_id:c.id,study_date:'2027-01-19',reason:'student_absent',recorded_at:'2027-01-19T14:00:00Z',id:'b'},
 {case_id:c.id,study_date:'2027-01-20',reason:'teacher_unavailable',recorded_at:'2027-01-20T14:00:00Z',id:'c'},
 {case_id:c.id,study_date:'2027-01-20',reason:null,recorded_at:'2027-01-20T19:00:00Z',id:'d'}
]}};
assert.deepEqual(deriveAdherence(c.id,eligibleStudyDates('2027-01-14','2027-01-20'),ev),{scheduledStudyDays:4,excusedStudyDays:1,expectedMissionDays:3,completedExpectedMissionDays:2});
assert.equal(deriveAdherence(c.id,['2027-01-14'],{...ev,availability:{ok:false}}),null);
const partial=Array(12).fill(7);partial[0]=null;
assert.equal(scoreResponse('tses_pre',partial).scores.find(x=>x.key==='management').mean,null);
assert.equal(scoreResponse('tses_pre',partial).scores.find(x=>x.key==='engagement').mean,7);
console.log('Research timing, phase history, exposure and approved-instrument timing checks passed.');
