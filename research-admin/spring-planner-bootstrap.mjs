import {mountSpringPlanner} from '/shared/spring-planner.mjs?v=20261205-batch1';
const root=document.getElementById('spring-planner-admin');
function load(){if(root&&window.__mrResearchAdminClient&&window.__mrResearchAdminState)mountSpringPlanner(root,window.__mrResearchAdminClient,{admin:true});}
window.addEventListener('mr-research-page-activated',event=>{if(event.detail?.page==='calendar'&&event.detail.first)load();});
if(window.__mrResearchAdminState&&!document.getElementById('home-view')?.hidden&&!document.getElementById('rw-calendar')?.hidden)load();
