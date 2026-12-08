// The test server injects this entry into the existing portal HTML only on loopback.
try{
 if(document.documentElement.dataset.measurementQa!=="fictional-only"||!["127.0.0.1","localhost"].includes(location.hostname))throw Error("Fictional QA server required");
 if(location.pathname.startsWith("/observer/")){const m=await import("/observer/measurement-v2-runtime.mjs");await m.mountMeasurementV2Observer();}
 else if(location.pathname.startsWith("/research-admin/")){const m=await import("/research-admin/measurement-v2-workspace.mjs");await m.mountMeasurementV2Admin();}
 else throw Error("Unknown QA portal");
}catch(e){const n=document.getElementById("loading-view");if(n){n.hidden=false;n.textContent="Fictional QA initialization failed: "+e.message;}console.error(e);}
