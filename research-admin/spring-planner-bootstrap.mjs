import {mountSpringPlanner} from '/shared/spring-planner.mjs?v=20261205-roles1';
import {mountVolunteerRecruitment} from '/research-admin/volunteer-recruitment.mjs?v=20261209-1';
const root=document.getElementById('spring-planner-admin');
function load(){
 const state=window.__mrResearchAdminState;
 if(root&&window.__mrResearchAdminClient&&state){
 const canSync=()=>window.__mrResearchAdminState===state&&!document.getElementById('home-view')?.hidden&&!document.getElementById('rw-calendar')?.hidden;
 const mountPlan=()=>mountSpringPlanner(root,window.__mrResearchAdminClient,{admin:true,canSync});
 mountPlan();
 let volunteer=document.getElementById('volunteer-recruitment-admin');
 if(!volunteer){volunteer=document.createElement('section');volunteer.id='volunteer-recruitment-admin';volunteer.className='rw-panel';root.parentElement.after(volunteer);}
 mountVolunteerRecruitment(volunteer,window.__mrResearchAdminClient,canSync,mountPlan);
 }
}
window.addEventListener('mr-research-page-activated',event=>{if(event.detail?.page==='calendar'&&(event.detail.first||event.detail.changed))load();});
if(window.__mrResearchAdminState&&!document.getElementById('home-view')?.hidden&&!document.getElementById('rw-calendar')?.hidden)load();