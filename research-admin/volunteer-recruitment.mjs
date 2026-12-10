// Reuse the authenticated Research Admin client; all RPCs recheck authorization.
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const time=v=>{const [h,m]=String(v).split(':').map(Number);return (h%12||12)+':'+String(m).padStart(2,'0')+' '+(h<12?'AM':'PM');};
const date=v=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',weekday:'short',timeZone:'UTC'}).format(new Date(v+'T12:00:00Z'));
export function mountVolunteerRecruitment(root,client,canSync=()=>true,onImport=()=>{},onSnapshot=()=>{}){
 let busy=false,version=0,notice='';
 const call=async(name,args={})=>{const r=await client.rpc(name,args);if(r.error)throw new Error(r.error.message);return r.data;};
 const btn=(label,action)=>{const b=node('button',label,'quiet');b.type='button';b.addEventListener('click',action);return b;};
 async function act(name,args,confirmation){
 if(busy||!canSync()||(confirmation&&!window.confirm(confirmation)))return;
 busy=true;try{const r=await call(name,args);notice=name.endsWith('_review')&&args.p_action==='import'?('Availability transferred: '+r.imported+' selected windows available; '+r.skipped+' skipped. No roles assigned.'):'Saved.';if(args.p_action==='import'&&canSync())onImport();}
 catch(e){notice=e.message||'Unable to save.';}finally{busy=false;await load();}
 }
 async function load(){
 const seq=++version;if(!canSync())return;root.replaceChildren(node('p','Loading volunteer recruitment…'));
 let data;try{data=await call('research_admin_volunteer_list');}catch(e){if(canSync()&&seq===version){root.replaceChildren(node('p','Volunteer recruitment unavailable. Refresh the calendar.'));onSnapshot(null);}return;}
 if(!canSync()||seq!==version)return;
 onSnapshot(data);
 const head=node('div',undefined,'section-heading'),title=node('div');title.append(node('p','Volunteer recruitment','eyebrow'),node('h2','Public interest & availability'));head.append(title);
 const actions=node('div');actions.append(btn('Refresh',load),btn(data.open?'Close public recruitment':'Open public recruitment',()=>act('research_admin_volunteer_set_open',{p_open:!data.open},data.open?'Close the public form? Existing requests are retained.':'Open the public calendar with school names and tentative date/time windows and accept volunteer contact information?')));head.append(actions);
 const link=node('a','Open public volunteer page','dashboard-link');link.href='/volunteer/';link.target='_blank';link.rel='noopener noreferrer';
 root.replaceChildren(head,node('p',data.open?'Public recruitment is open.':'Public recruitment is closed.'),link,node('p','Review interest privately. Contact and authorize volunteers, provision their matching observer account, and enable planning access before transferring their availability. Transfer never assigns a role or grants collection clearance.'));
 if(notice){const status=node('p',notice,'message');status.setAttribute('role','status');root.append(status);}
 const requests=Array.isArray(data.requests)?data.requests:[];root.append(node('p',requests.filter(r=>r.status==='new').length+' new · '+requests.length+' total requests'));
 if(!requests.length){root.append(node('p','No volunteer requests yet.'));return;}
 for(const r of requests){
 const box=node('details',undefined,'rw-advanced'),total=r.selections?.length||0,current=r.selections?.filter(s=>s.current).length||0;
 box.append(node('summary',r.name+' · '+r.program+' · '+total+' windows · '+r.status));
 const info=node('div'),email=node('a',r.email);email.href='mailto:'+encodeURIComponent(r.email);info.append(email,node('p','Submitted '+new Date(r.submitted_at).toLocaleString()+' · '+current+' unchanged windows.'));
 const ls=node('ul');for(const s of r.selections||[])ls.append(node('li',date(s.date)+' · '+time(s.start)+'–'+time(s.end)+(s.current?'':' · changed/unavailable')));if(total)info.append(ls);
 if(r.status==='imported')info.append(node('p','Imported '+r.imported_count+'; skipped '+r.skipped_count+'.'));
 if(!['closed','imported'].includes(r.status)){
 const match=r.matches?.length===1?r.matches[0]:null;
 info.append(node('p',match?(match.display_name+(match.planning_enabled?' · planning enabled':' · enable planning access first')):'No unique confirmed matching observer login yet.'));
 if(r.status==='new')info.append(btn('Mark contacted',()=>act('research_admin_volunteer_review',{p_request:r.id,p_action:'contacted'})));
 const transfer=btn('Transfer availability',()=>act('research_admin_volunteer_review',{p_request:r.id,p_action:'import',p_observer:match?.observer_id},'Confirm that you verified this volunteer’s identity and research-team authorization. Transfer only current, unchanged availability to their existing account?'));
 transfer.disabled=!(match?.planning_enabled&&current>0);info.append(transfer,btn('Close request',()=>act('research_admin_volunteer_review',{p_request:r.id,p_action:'closed'},'Close this request without transferring availability?')));
 }box.append(info);root.append(box);
 }
 }load();return {refresh:load};
}