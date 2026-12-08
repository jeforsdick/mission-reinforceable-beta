// Draft integration transport. Only the isolated QA server implements these routes.
export function createMeasurementQaClient(role){
 if(!["127.0.0.1","localhost"].includes(location.hostname)||location.protocol!=="http:"||document.documentElement.dataset.measurementQa!=="fictional-only")throw Error("Measurement v2 integration requires the isolated fictional QA server");
 if(!["A","B","admin"].includes(role))throw Error("Invalid fictional role");
 return async(path,body)=>{
  const r=await fetch("/__measurement_v2_qa/"+path,{method:body===undefined?"GET":"POST",headers:{"x-mr-qa-role":role,"content-type":"application/json"},cache:"no-store",credentials:"omit",...(body===undefined?{}:{body:JSON.stringify(body)})});
  const value=await r.json();
  if(!r.ok||value.qa_only!==true)throw Error(value.error||"Fictional QA request rejected");
  return value;
 };
}
