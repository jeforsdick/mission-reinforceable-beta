import { summarizeOpportunities, compareOpportunities } from "./opportunity-analysis.mjs";
function runTests() {
  const event=(id,target,time,correct=true)=>({event_id:id,target_id:target,elapsed_seconds:time,implementation:correct?"implemented":"not_implemented"});
  const close=(actual,expected,label)=>{if(typeof expected==="number"?Math.abs(actual-expected)>1e-8:actual!==expected)throw new Error(label+": "+actual+" != "+expected);};
  const test=(name,fn)=>{fn();return name;};
  const checks=[];
  const options={toleranceSeconds:5,commonStartConfirmed:true,observabilityReviewed:true};
  checks.push(test("four of five opportunities vs all-or-none item",()=>{
    const e=[1,2,3,4,5].map((n)=>event(String(n),"a",10*n,n!==3));
    const x=summarizeOpportunities(e,{targetIds:["a","b"]});
    close(x.percent,80,"pooled");close(x.itemLevel.percent,0,"item");close(x.correctPerMinute,4/30,"rate");close(x.byTarget[1].percent,null,"no recorded opportunities");
  }));
  checks.push(test("pooled 20/23 and item-level 3/5",()=>{
    const counts=[[1,1],[3,3],[4,5],[8,10],[4,4]];
    const e=counts.flatMap(([correct,total],i)=>Array.from({length:total},(_,j)=>event(`${i}-${j}`,String(i),i*60+j,j<correct)));
    const x=summarizeOpportunities(e);
    close(x.percent,2000/23,"pooled");close(x.itemLevel.percent,60,"item");
  }));
  checks.push(test("empty records are missing percentage, never zero percent",()=>{
    const x=summarizeOpportunities([],{targetIds:["a"]});close(x.percent,null,"pooled");close(x.itemLevel.percent,null,"item");close(x.total,0,"total");
  }));
  checks.push(test("IOA matches same target, includes missed opportunities and differing scores",()=>{
    const a=[event("a1","x",10),event("a2","x",20,false),event("a3","y",30)];
    const b=[event("b1","x",12),event("b2","x",22,true),event("b3","z",30)];
    const x=compareOpportunities(a,b,options);close(x.agreements,1,"agree");close(x.disagreements,3,"disagree");close(x.percent,25,"IOA");
  }));
  checks.push(test("matching maximizes cardinality rather than greedily picking nearest",()=>{
    const a=[event("a1","x",10),event("a2","x",14)];
    const b=[event("b1","x",6),event("b2","x",11)];
    close(compareOpportunities(a,b,options).matched,2,"two matches");
  }));
  checks.push(test("timestamp matching ignores correctness",()=>{
    const a=[event("a1","x",10),event("a2","x",11,false)];
    const b=[event("b1","x",10,false),event("b2","x",11,true)];
    close(compareOpportunities(a,b,options).percent,0,"do not match by score");
  }));
  checks.push(test("no IOA denominator returns null",()=>close(compareOpportunities([],[],options).percent,null,"IOA")));
  checks.push(test("requires calibration prerequisites and rejects duplicate event IDs",()=>{
    let failed=false;try{compareOpportunities([],[],{toleranceSeconds:5})}catch{failed=true;}close(failed,true,"prerequisites");
    failed=false;try{summarizeOpportunities([event("1","x",10),event("1","x",11)])}catch{failed=true;}close(failed,true,"duplicate");
  }));
  return checks;
}
for(const result of runTests()) console.log("PASS", result);
