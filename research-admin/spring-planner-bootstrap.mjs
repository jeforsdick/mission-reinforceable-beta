import {mountSpringPlanner} from '/shared/spring-planner.mjs?v=20261205-phase1';
const root=document.getElementById('spring-planner-admin');
function load(){
 const state=window.__mrResearchAdminState;
 if(root&&window.__mrResearchAdminClient&&state)mountSpringPlanner(root,window.__mrResearchAdminClient,{admin:true,canSync:()=>window.__mrResearchAdminState===state&&!document.getElementById('home-view')?.hidden&&!document.getElementById('rw-calendar')?.hidden});
}
window.addEventListener('mr-research-page-activated',event=>{if(event.detail?.page==='calendar'&&(event.detail.first||event.detail.changed))load();});
if(window.__mrResearchAdminState&&!document.getElementById('home-view')?.hidden&&!document.getElementById('rw-calendar')?.hidden)load();
