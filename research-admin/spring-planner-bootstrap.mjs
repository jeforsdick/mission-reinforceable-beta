import {mountSpringPlanner} from '/shared/spring-planner.mjs?v=20261218-provisional1';
import {mountVolunteerRecruitment} from '/research-admin/volunteer-recruitment.mjs?v=20261209-signups1';
import {summarizeSignups,summarizeVolunteers,renderSignupOverview} from '/research-admin/signup-overview.mjs?v=20261218-provisional1';
const root=document.getElementById('spring-planner-admin');
let generation=0;
function load(){
 const state=window.__mrResearchAdminState;
 if(!root||!window.__mrResearchAdminClient||!state)return;
 const run=++generation,client=window.__mrResearchAdminClient;
 const canSync=()=>generation===run&&window.__mrResearchAdminState===state&&!document.getElementById('home-view')?.hidden&&!document.getElementById('rw-calendar')?.hidden;
 let overview=document.getElementById('signup-overview-admin');
 if(!overview){overview=document.createElement('section');overview.id='signup-overview-admin';overview.className='rw-panel';overview.setAttribute('aria-label','Sign-up overview');root.parentElement.before(overview);}
 let volunteer=document.getElementById('volunteer-recruitment-admin');
 if(!volunteer){volunteer=document.createElement('section');volunteer.id='volunteer-recruitment-admin';volunteer.className='rw-panel';root.parentElement.after(volunteer);}
 let plan,volunteers,recruitment;
 const paint=()=>{if(canSync())renderSignupOverview(overview,{
 plan,volunteers,
 refresh:()=>{if(!canSync())return;root.querySelector('[data-act="refresh"]')?.click();recruitment?.refresh();},
 openSlot:id=>{if(canSync())window.dispatchEvent(new CustomEvent('mr-open-planner-slot',{detail:{id}}));},
 openVolunteers:()=>{if(canSync())volunteer.scrollIntoView({block:'start',behavior:'smooth'});}
 });};
 const mountPlan=()=>mountSpringPlanner(root,client,{admin:true,canSync,onSnapshot:snapshot=>{if(!canSync())return;plan=snapshot?summarizeSignups(snapshot):null;paint();}});
 paint();mountPlan();
 recruitment=mountVolunteerRecruitment(volunteer,client,canSync,mountPlan,data=>{if(!canSync())return;volunteers=summarizeVolunteers(data);paint();});
}
window.addEventListener('mr-research-page-activated',event=>{if(event.detail?.page==='calendar'&&(event.detail.first||event.detail.changed))load();});
if(window.__mrResearchAdminState&&!document.getElementById('home-view')?.hidden&&!document.getElementById('rw-calendar')?.hidden)load();
// Never retain the admin-only summary or recruitment contact details after leaving the calendar.
const clearPrivate=()=>{if(document.getElementById('home-view')?.hidden||document.getElementById('rw-calendar')?.hidden){generation++;document.getElementById('signup-overview-admin')?.replaceChildren();document.getElementById('volunteer-recruitment-admin')?.replaceChildren();}};
const privacyObserver=new MutationObserver(clearPrivate);
for(const id of ['home-view','rw-calendar']){const node=document.getElementById(id);if(node)privacyObserver.observe(node,{attributes:true,attributeFilter:['hidden']});}
