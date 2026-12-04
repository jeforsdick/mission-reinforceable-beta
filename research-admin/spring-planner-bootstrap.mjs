import {mountSpringPlanner} from '/shared/spring-planner.mjs?v=20261204-calendar-5';
const root=document.getElementById('spring-planner-admin');
function load(){if(root&&window.__mrResearchAdminClient&&window.__mrResearchAdminState)mountSpringPlanner(root,window.__mrResearchAdminClient,{admin:true});}
window.addEventListener('mr-research-admin-ready',load);
if(window.__mrResearchAdminClient&&window.__mrResearchAdminState)load();
