import { VERSION } from "../../observe/measurement-v2.mjs";

export const TARGETS = [
  {id:"fictional-pre",description:"Precorrect before independent work",opportunity:"Each observable start of independent work",correct:"State the task expectation and available help/break option before work starts",incorrect:"Omit either required component by work start",repeat_rule:"New occasion only at a distinct independent-work start",exclusions:"No new independent-work start, or insufficient visibility/audibility",time_anchor:"Start of required assessment occasion"},
  {id:"fictional-break",description:"Honor appropriate break requests",opportunity:"Each distinct appropriate request in this fictional plan",correct:"Acknowledge and honor within five seconds",incorrect:"Omit the response or miss the five-second deadline",repeat_rule:"New request after the preceding request episode has ended",exclusions:"No distinct request, or unable to observe request/response",time_anchor:"Request onset"}
];
export function makeRecord(observer="A"){
  if(!["A","B"].includes(observer))throw new Error("Fictional observer A or B required");
  return {measurement_version:VERSION,observation_key:"fictional-qa-session",observer_key:"fictional-"+observer,guide_version:"fictional-guide-1",started_at:"2027-01-05T17:00:00Z",duration_seconds:1800,interval_seconds:15,targets:JSON.parse(JSON.stringify(TARGETS)),events:[],unobservable_windows:[],target_reviews:{},interval_scores:Array(120).fill(null)};
}
export function expectedReview(record,target){
  const events=record.events.filter(e=>e.target_id===target);
  return record.unobservable_windows.some(w=>w.target_id===target)||events.some(e=>e.implementation==="unobservable")?"limited_observability":events.length?"events_reviewed":"no_opportunity";
}
export function exampleEvent(id,target,time,implementation,reason=""){
  return {event_id:id,target_id:target,anchor_seconds:time,scored_seconds:Math.min(time+3,1800),implementation,desired_outcome:implementation==="implemented"?"unclear":null,...(reason?{reason}:{})};
}
// All fixtures are fabricated. Explicit review is simulated only for these prefabricated examples.
export function loadExample(kind,observer="A"){
  const record=makeRecord(observer);
  record.interval_scores=Array(120).fill("did_not_occur");
  if(kind==="mixed"){
    record.events=[exampleEvent("p1","fictional-pre",0,"implemented"),exampleEvent("b1","fictional-break",60,"implemented"),exampleEvent("b2","fictional-break",180,"not_implemented"),exampleEvent("b3","fictional-break",300,"unobservable","Fictional observer could not hear response")];
    record.unobservable_windows=[{target_id:"fictional-break",start_seconds:400,end_seconds:430,reason:"Fictional obstruction"}];
    record.interval_scores[2]="occurred";record.interval_scores[3]="occurred";record.interval_scores[4]="not_observed";
  }else if(kind==="zero-fidelity"){
    record.interval_scores[4]="occurred";
  }else if(kind==="zero-student"){
    record.events=[exampleEvent("p1","fictional-pre",0,"implemented")];
    record.interval_scores.fill("not_observed");
  }else if(kind==="pair"){
    const target="fictional-break";
    record.events=observer==="A"?[
      exampleEvent("a1",target,120,"implemented"),exampleEvent("a2",target,195,"implemented"),exampleEvent("a3",target,270,"implemented"),exampleEvent("a4",target,345,"not_implemented"),exampleEvent("a5",target,420,"not_implemented"),exampleEvent("a6",target,480,"implemented")
    ]:[
      exampleEvent("b1",target,122,"implemented"),exampleEvent("b2",target,196,"implemented"),exampleEvent("b3",target,272,"implemented"),exampleEvent("b4",target,346,"not_implemented"),exampleEvent("b5",target,421,"implemented"),exampleEvent("b6",target,600,"not_implemented")
    ];
    if(observer==="B"){for(let i=100;i<115;i++)record.interval_scores[i]="occurred";for(let i=115;i<120;i++)record.interval_scores[i]="not_observed";}
  }else throw new Error("Unknown fictional example");
  for(const t of record.targets)record.target_reviews[t.id]=expectedReview(record,t.id);
  return record;
}
