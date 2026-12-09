import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=await import(process.env.MR_PLAYWRIGHT_MODULE||'playwright');
const root=resolve('.');
const server=http.createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 const file=path==='/volunteer/'?'volunteer/index.html':path.slice(1);
 if(!file.startsWith('volunteer/')&&!file.startsWith('assets/')&&file!=='favicon.png'&&!file.startsWith('research-admin/volunteer-recruitment')){res.writeHead(404);res.end();return;}
 try{const b=await readFile(resolve(root,file));res.setHeader('Content-Type',file.endsWith('.html')?'text/html':file.endsWith('.mjs')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'application/octet-stream');res.end(b);}catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.MR_CHROME_PATH||undefined,args:['--no-sandbox']});
try{
const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],submitted=[];
page.on('pageerror',e=>errors.push(e.message));
let opened=true,stale=false;
const slots=[{token:'a'.repeat(32),date:'2027-01-05',start:'09:30:00',end:'10:00:00',school:'Lincoln Elementary'},{token:'b'.repeat(32),date:'2027-02-02',start:'13:50:00',end:'14:20:00',school:'Vista Elementary'}];
await page.route('https://vyiwwwmcoahwkgiictmc.supabase.co/rest/v1/rpc/**',async route=>{
 const name=route.request().url().split('/').at(-1);
 if(name==='research_volunteer_calendar')return route.fulfill({json:{open:opened,slots:opened?(stale?slots.slice(1):slots):[]}});
 if(name==='research_volunteer_submit'){submitted.push(route.request().postDataJSON());if(stale&&submitted.at(-1).p_tokens.includes(slots[0].token))return route.fulfill({status:400,json:{code:'55000',message:'The calendar changed. Refresh and review your selections.'}});return route.fulfill({json:{accepted:true}});}
 throw Error('Unexpected RPC '+name);
});
await page.goto(url+'/volunteer/');await page.getByText('2 tentative observation windows',{exact:false}).waitFor();
await page.getByLabel('Full name').fill('Fictional student');await page.getByLabel('Email address').fill('student@example.invalid');await page.getByLabel('Current program').selectOption('masters');
await page.getByRole('checkbox',{name:/Tuesday, Jan 5.*Lincoln Elementary/}).check();
await page.getByLabel('Month',{exact:true}).selectOption('2027-02');await page.getByRole('checkbox',{name:/Tuesday, Feb 2.*Vista Elementary/}).check();
await page.getByText('2 selected',{exact:true}).waitFor();await page.locator('.slot-school').getByText('Vista Elementary',{exact:true}).waitFor();
await page.getByLabel(/I agree that the research team/).check();
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Mobile horizontal overflow');
await page.getByRole('button',{name:'Submit interest and availability'}).click();
await page.getByRole('heading',{name:'Thank you for your interest!'}).waitFor();
assert.equal(submitted.length,1);assert.deepEqual(submitted[0].p_tokens,[slots[0].token,slots[1].token]);assert.equal(submitted[0].p_contact_consent,true);
assert.equal(await page.locator('#interest').isVisible(),false);
opened=false;await page.reload();await page.getByText('Volunteer recruitment is not currently open.',{exact:false}).waitFor();assert.equal(await page.locator('#submit').isDisabled(),true);
opened=true;await page.reload();await page.getByText('2 tentative observation windows',{exact:false}).waitFor();
await page.getByLabel('Full name').fill('Fictional student');await page.getByLabel('Email address').fill('student@example.invalid');await page.getByLabel('Current program').selectOption('masters');
await page.getByRole('checkbox',{name:/Tuesday, Jan 5.*Lincoln Elementary/}).check();await page.getByLabel(/I agree that the research team/).check();stale=true;
await page.getByRole('button',{name:'Submit interest and availability'}).click();
await page.getByText('The calendar changed. Refresh and review your selections.').waitFor();await page.getByText('0 selected',{exact:true}).waitFor();
assert.equal(await page.getByLabel('Full name').inputValue(),'Fictional student');
await page.setViewportSize({width:1280,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Desktop horizontal overflow');
assert.deepEqual(errors,[]);console.log('Public calendar mobile/desktop, multi-month selection, submission, closed and stale-window recovery passed.');
}finally{await browser.close();server.close();}