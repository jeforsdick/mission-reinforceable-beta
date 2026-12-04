// Generic Spring 2027 planning template. No participant identities or live phase writes.
// Dates are provisional; confirm the approved protocol and actual school calendar.
export const SPRING_FIRST_DAY = '2027-01-05';
export const SPRING_LAST_DAY = '2027-05-26';
const closures = new Set(['2027-01-18','2027-02-12','2027-02-15','2027-02-16','2027-03-12','2027-03-15','2027-03-29','2027-03-30','2027-03-31','2027-04-01','2027-04-02','2027-04-05']);
const initial = ['2027-01-05','2027-01-06','2027-01-07'];
const template = [
 {position:1, minimum:6, extra:[], final:['2027-01-11','2027-01-12','2027-01-13'], start:'2027-01-14'},
 {position:2, minimum:8, extra:['2027-01-14','2027-01-21'], final:['2027-01-25','2027-01-26','2027-01-27'], start:'2027-01-28'},
 {position:3, minimum:10, extra:['2027-01-14','2027-01-21','2027-01-28','2027-02-04'], final:['2027-02-08','2027-02-09','2027-02-10'], start:'2027-02-11'},
 {position:4, minimum:12, extra:['2027-01-14','2027-01-21','2027-01-28','2027-02-04','2027-02-11','2027-02-17'], final:['2027-02-22','2027-02-23','2027-02-24'], start:'2027-02-25'},
 {position:5, minimum:14, extra:['2027-01-14','2027-01-21','2027-01-28','2027-02-04','2027-02-11','2027-02-17','2027-02-23','2027-02-25'], final:['2027-03-01','2027-03-02','2027-03-03'], start:'2027-03-04'}
];
export const dayOf = date => new Date(date+'T00:00:00Z').getUTCDay();
export function addDays(date,n) {
 const d = new Date(date+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10);
}
export function schoolDay(date) {
 return date>=SPRING_FIRST_DAY && date<=SPRING_LAST_DAY && dayOf(date)>=1 && dayOf(date)<=5 && !closures.has(date);
}
export const observationDay = date => schoolDay(date) && dayOf(date)!==5;
const coreDay = date => observationDay(date) && dayOf(date)>=2;
function nextMatching(date, predicate) {
 while (date<=SPRING_LAST_DAY && !predicate(date)) date=addDays(date,1);
 return date<=SPRING_LAST_DAY ? date : null;
}
function interventionDates(start, count) {
 const dates=[];
 for (let d=start; d<=SPRING_LAST_DAY && dates.length<count; d=addDays(d,1)) {
   if (coreDay(d)) dates.push(d);
 }
 return dates;
}
function markIOA(rows) {
 // Aim for >=50% within each phase. Spread across baseline purposes and time.
 for (const phase of ['baseline','intervention','maintenance']) {
   const subset=rows.filter(r=>r.phase===phase);
   const goal=Math.ceil(subset.length/2);
   const selected=new Set();
   if(phase==='baseline' && subset.length) {
     const first=subset.find(r=>r.purpose==='initial');
     const last=[...subset].reverse().find(r=>r.purpose==='final');
     if(first) selected.add(first); if(last) selected.add(last);
     const middle=subset.find(r=>r.purpose==='cross_tier');
     if(middle && selected.size<goal) selected.add(middle);
   }
   // Prefer distributed alternate dates, then fill remaining opportunities.
   const order=[...subset.filter((_,i)=>i%2===0),...subset.filter((_,i)=>i%2===1)];
   for(const row of order) {if(selected.size>=goal)break; selected.add(row);}
   for(const row of selected) row.ioaTarget=true;
 }
}
export function makeSpringPlan({includeFifth=true, interventionCount=18}={}) {
 if(!Number.isInteger(interventionCount)||interventionCount<5||interventionCount>30)throw new Error('Choose 5–30 provisional intervention observations.');
 const rows=[];
 const tiers=template.slice(0,includeFifth?5:4);
 for(const t of tiers) {
   const tierRows=[];
   const add=(date,phase,purpose,extra={})=>tierRows.push({position:t.position,date,phase,purpose,ioaTarget:false,provisional:true,...extra});
   initial.forEach(d=>add(d,'baseline','initial',{researcherRequired:true}));
   t.extra.forEach(d=>add(d,'baseline',tiers.some(p=>p.position<t.position && p.start===d)?'cross_tier':'intermittent'));
   t.final.forEach(d=>add(d,'baseline','final'));
   const int=interventionDates(t.start,interventionCount);
   int.forEach((d,i)=>add(d,'intervention',i===0?'first_intervention':'intervention'));
   const last=int.at(-1);
   if(last) {
     for(const offset of [7,21,35]) {
       const d=nextMatching(addDays(last,offset),coreDay);
       if(d) add(d,'maintenance','follow_up');
     }
   }
   markIOA(tierRows);
   rows.push(...tierRows);
 }
 return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.position-b.position);
}
export function summarizePlan(rows) {
 return [...new Set(rows.map(r=>r.position))].map(position=>{
   const subset=rows.filter(r=>r.position===position);
   const count=phase=>subset.filter(r=>r.phase===phase).length;
   const dates=phase=>subset.filter(r=>r.phase===phase).map(r=>r.date);
   return {position,baseline:count('baseline'),intervention:count('intervention'),maintenance:count('maintenance'),ioa:subset.filter(r=>r.ioaTarget).length,firstIntervention:dates('intervention')[0],lastIntervention:dates('intervention').at(-1),maintenanceDates:dates('maintenance')};
 });
}
export function validateSpringPlan(rows) {
 const issues=[];
 const tiers=[...new Set(rows.map(r=>r.position))];
 const keys=new Set();
 for(const r of rows) {
   const key=r.position+'|'+r.date;
   if(keys.has(key))issues.push('Duplicate: '+key);keys.add(key);
   if(!observationDay(r.date))issues.push('Ineligible day: '+key);
 }
 for(const p of tiers) {
   const tier=rows.filter(r=>r.position===p);
   const base=tier.filter(r=>r.phase==='baseline').sort((a,b)=>a.date.localeCompare(b.date));
   const first=tier.find(r=>r.purpose==='first_intervention');
   if(base.length<4+2*p)issues.push('Baseline minimum: '+p);
   if(initial.some(d=>!base.some(r=>r.date===d&&r.purpose==='initial')))issues.push('Initial overlap: '+p);
   if(!first){issues.push('Missing intervention: '+p);continue;}
   const final=base.slice(-3);
   let d=first.date;
   const expected=[];
   while(expected.length<3) { d=addDays(d,-1);if(observationDay(d))expected.unshift(d); }
   if(final.map(r=>r.date).join()!==expected.join())issues.push('Final series: '+p);
   for(const other of tiers.filter(q=>q>p)) {
     if(!rows.some(r=>r.position===other&&r.date===first.date&&r.phase==='baseline'))issues.push('Cross-tier probe: '+p+' → '+other);
   }
   for(const phase of ['baseline','intervention','maintenance']) {
     const s=tier.filter(r=>r.phase===phase);
     if(s.filter(r=>r.ioaTarget).length<Math.ceil(s.length/2))issues.push('IOA target: '+p+' '+phase);
   }
 }
 return issues;
}
