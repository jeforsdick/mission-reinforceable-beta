// Integration contract for a future authorized runtime. Deliberately not imported by the hosted portal.
// Reuses the caller's existing Supabase client/auth session; never accepts an observer identity or summary.
export function createProtectedMeasurementDraftAdapter(client,{explicitLocalQa=false}={}){
 if(!explicitLocalQa)throw Error("Protected measurement draft not authorized for runtime use");
 if(typeof client?.rpc!=="function")throw Error("Existing authenticated Supabase client required");
 const request=async(name,args)=>{const r=await client.rpc(name,args);if(r.error)throw Error(r.error.message||"Draft request failed");return r.data;};
 return {prepare:slot=>request("research_observer_measurement_draft_prepare",{target_slot:slot}),
 submit:(slot,payload)=>request("research_observer_measurement_draft_submit",{target_slot:slot,payload}),
 review:slot=>request("research_admin_measurement_draft_read",{target_slot:slot})};
}
