import {createServer} from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const root=new URL('../',import.meta.url);
const files=new Set(['index.html','app.js','config.js','access.css','access-view.js','help.js','releases.js','server-panel.js','server-panel.css','office.js','session-panel.js','session-panel.css','favicon.svg']);
const server=createServer((req,res)=>{
 const file=req.url==='/'?'index.html':req.url.slice(1).split('?')[0];
 if(!files.has(file)){res.writeHead(404);return res.end();}
 res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');
 res.end(readFileSync(new URL(file,root)));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
const ts='2026-12-18T20:00:00Z';
const sample={
 session_id:'s1',user_id:'a',username:'equipe.01',device_id:'d1',application:'mobile',device_name:'Samsung A15',device_status:'active',
 branch_id:'b1',state:'valid',presence:'online',started_at:'2026-12-18T11:20:00Z',last_heartbeat_at:'2026-12-18T19:59:59Z',
 last_activity_at:'2026-12-18T19:32:47Z',last_activity_kind:'point_saved',offline_valid_until:'2026-12-20T11:20:00Z',
 app_version:'1.9.160',can_terminate:true,can_terminate_all:true,can_revoke:true
};
const sessions=[
 sample,
 {...sample,session_id:'s2',device_id:'d2',application:'desktop',device_name:'NOTEBOOK-01',last_heartbeat_at:'2026-12-18T19:59:32Z',last_activity_kind:'project_opened',app_version:'1.27.128'},
 {...sample,session_id:'s3',user_id:'b',username:'equipe.02',device_id:'d3',device_name:'Samsung A22',presence:'offline_reported',last_heartbeat_at:'2026-12-18T19:37:45Z',last_activity_at:'2026-12-18T19:27:03Z'},
 {...sample,session_id:'s4',user_id:'c',username:'equipe.03',device_id:'d4',device_name:'Samsung A12',presence:'no_contact',branch_id:'b2',last_heartbeat_at:'2026-12-18T19:08:04Z',last_activity_at:null},
 {...sample,session_id:'s5',user_id:'d',username:'equipe.04',device_id:'d5',device_name:'Samsung A05',state:'expired',presence:'unconfirmed',last_heartbeat_at:'2026-12-17T19:08:04Z',last_activity_at:'2026-12-17T18:57:07Z',can_terminate:false},
 {session_id:'s6',user_id:'e',username:'equipe.05',state:'valid',presence:'unconfirmed',last_activity:ts}
];
const fingerprint='01ab'.repeat(16);
const key={key_id:'k1',fingerprint,device_id:'d6',device_name:'PC-02',username:'equipe.06',branch_id:'b1',kind:'desktop',requested_at:ts};
mkdirSync(new URL('review/',root),{recursive:true});
const errors=[];
try{
 for(const mode of ['disabled','moduleMissing','master','preview','delegated','officeFirst']){
  const role=mode==='delegated'?'client_admin':'master', readOnlyPreview=mode==='preview';
  const page=await browser.newPage({viewport:{width:1440,height:960},timezoneId:'America/Cuiaba'});
  page.setDefaultTimeout(5000);
  page.on('pageerror',err=>errors.push(err.message));
  const calls=[];
  const snapshot={ok:true,presence_version:1,server_time:ts,sessions:structuredClone(sessions),pending_keys:[key]};
  let status=200;
  await page.route('**/*',async route=>{
   const req=route.request(),url=req.url();
   if(url===origin+'/config.js')return route.fulfill({contentType:'text/javascript',body:'window.GEOREDE_CONFIG='+JSON.stringify({supabaseUrl:'https://session.test.invalid',publishableKey:'test',readOnlyPreview,sessionPresence:mode==='disabled'?undefined:true})});
   if(mode==='moduleMissing' && url.startsWith(origin+'/session-panel.js'))return route.abort();
   if(url.startsWith(origin+'/'))return route.continue();
   assert.ok(url.startsWith('https://session.test.invalid/'));
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
   if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
   const body=req.postDataJSON(),action=body.action;
   const respond=(json,code=200)=>route.fulfill({status:code,headers,json});
   if(url.endsWith('/georede-access-login'))return respond({access_token:'test',expires_at:Math.floor(Date.now()/1000)+3600});
   const pilot=['list_sessions','session_history','approve_session_key','reject_session_key'].includes(action);
   if(!url.endsWith(pilot?'/georede-access-session-admin':'/georede-access-v2'))errors.push('wrong route for '+action);
   if(!pilot&&!['clients','dashboard'].includes(action))errors.push('forbidden action '+action);
   calls.push(body);
   if(action==='clients')return respond({ok:true,role,clients:[{id:'org',legal_name:'Cliente de teste'},{id:'other',legal_name:'Outro cliente'}],plans:[]});
   if(action==='dashboard')return respond({ok:true,organization:{id:body.organization_id},users:[{user_id:'a',username:'equipe.01',full_name:'Ana Silva',role:'member',active:true,profile_active:true}],branches:[{id:'b1',name:'Confresa',used:1,mobile_limit:10},{id:'b2',name:'Vila Rica',used:1,mobile_limit:10}],rules:{},devices:[],permissions:{users:{view:true}},sessions:[{id:'old',username:'antigo',state:'valid',last_activity:ts}]});
   if(action==='session_history')return respond({ok:true,events:[{event_type:'point_saved',offline:true,reason:'<img src=x>',occurred_at:ts,received_at:ts,actor_login:null}]});
   if(action==='list_sessions'){
    if(status!==200)return respond({error:'Consulta indisponível'},status);
    if(body.organization_id==='other')return respond({...snapshot,sessions:[],pending_keys:[]});
    return respond(snapshot);
   }
   return respond({ok:true});
  });
  const el=selector=>page.locator(selector);
  const tab=()=>el('[data-tab=sessions]').click();
  const details=()=>el('[data-session=s1]').click();
  const trigger=async(selector,action)=>{
    const done=page.waitForRequest(r=>r.method()==='POST'&&r.postDataJSON().action===action);
    await el(selector).click();
    const event=(await done).postDataJSON();
    await el('#sessionDetails').waitFor({state:'hidden'});
    await el('[data-session=s1]').waitFor();
    return event;
  };
  await page.goto(origin);
  await el('#loginForm [name=login]').fill('teste');
  await el('#login-password').fill('teste');
  await el('#loginForm button[type=submit]').click();
  await el('#app').waitFor();
  assert.equal(calls.some(c=>c.action==='list_sessions'),false);
  if(role!=='master'){assert.equal(await el('[data-tab=sessions]').isVisible(),false);await page.close();continue;}
  if(mode==='disabled'||mode==='moduleMissing'){
   await tab();
   if(mode==='moduleMissing')await el('#notice').getByText(/Presença indisponível/).waitFor();
   assert.equal(await el('#sessionPilot').isVisible(),false);
   assert.equal(await el('#sessionLegacy').isVisible(),true);
   assert.match(await el('#sessionRows').innerText(),/antigo/);
   assert.equal(calls.some(c=>c.action==='list_sessions'),false);
   await el('[data-product=office]').click();
   if(mode==='disabled')assert.equal(await el('#officeSessions').isVisible(),false);
   await page.close();continue;
  }
  if(mode==='officeFirst'){
   await el('[data-product=office]').click();await el('#officeSessions').click();
   await el('[data-session=s2]').waitFor();assert.equal(await el('#presenceRows tr').count(),1);
   assert.equal(await el('#sessionApp').inputValue(),'desktop');
   await page.close();continue;
  }
  await tab();await el('[data-session=s1]').waitFor();
  assert.equal(await el('#sessionLegacy').isVisible(),false);
  await el('#allAccess').click();
  assert.match(await el('#sessionRows').innerText(),/antigo/);
  await el('#allAccess').click();
  assert.equal(await el('#sessionLegacy').isVisible(),false);
  assert.equal(await el('[data-counter=online] b').innerText(),'2');
  assert.equal(await el('[data-counter=valid] b').innerText(),'5');
  assert.match(await el('#sessionTotal').innerText(),/1 usuário online/);
  assert.match(await el('#presenceRows').innerText(),/Offline informado/);
  assert.match(await el('#presenceRows').innerText(),/Registro da sessão/);
  assert.equal(await el('#presenceRows tr').count(),6);
  if(readOnlyPreview){
   await details();
   assert.equal(await el('[data-op]').count(),0);
   await el('[data-history]').click();await el('#sessionHistory li').waitFor();
   await el('#sessionClose').click();
   await el('[data-key]').click();assert.equal(await el('#sessionBody form').count(),0);
   assert.ok(calls.every(c=>['clients','dashboard','list_sessions','session_history'].includes(c.action)));
   await page.close();continue;
  }
  const screenshot=name=>page.screenshot({path:new URL('review/'+name+'.png',root).pathname,fullPage:true});
  await screenshot('sessoes-desktop');
  await el('[data-counter=valid]').click();assert.equal(await el('#presenceRows tr').count(),5);
  await el('[data-counter=online]').click();assert.equal(await el('#presenceRows tr').count(),2);
  await el('#sessionSearch').fill('ana');assert.equal(await el('#presenceRows tr').count(),2);
  await el('#sessionApp').selectOption('desktop');assert.equal(await el('#presenceRows tr').count(),1);
  await el('#sessionReset').click();
  await el('#sessionBranch').selectOption('b2');assert.match(await el('#presenceRows').innerText(),/equipe.03/);
  await el('#sessionReset').click();
  await el('[data-sort=username]').click();
  assert.equal(await el('[aria-sort=ascending]').innerText(),'Usuário');
  await details();await el('[data-history]').click();await el('#sessionHistory li').waitFor();
  assert.equal(await el('#sessionHistory img').count(),0);assert.match(await el('#sessionHistory').innerText(),/<img/);
  assert.match(await el('#sessionHistory').innerText(),/Offline/);
  assert.match(await el('#sessionHistory').innerText(),/Conta da sessão · equipe[.]01/);
  assert.doesNotMatch(await el('#sessionHistory').innerText(),/Responsável não informado/);
  assert.equal(await el('[data-op]').count(),0);
  await el('#sessionClose').click();
  await el('[data-key]').click();
  assert.match(await el('#sessionBody').innerText(),/não encerra sessões nem revoga/);
  assert.equal((await el('#sessionBody code').innerText()).replaceAll(' ','').toLowerCase(),fingerprint);
  await el('#sessionBody [value=approve]').click();assert.ok(!calls.some(c=>c.action==='approve_session_key'));
  await el('#sessionBody [name=checked]').check();
  assert.deepEqual(await trigger('#sessionBody [value=approve]','approve_session_key'),{action:'approve_session_key',organization_id:'org',key_id:'k1',fingerprint});
  await el('[data-key]').click();await trigger('#sessionBody [value=reject]','reject_session_key');
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await screenshot('sessoes-mobile');
  await details();await screenshot('sessoes-detalhes');await el('#sessionClose').click();
  await page.setViewportSize({width:1440,height:960});
  await el('[data-product=office]').click();await el('#officeSessions').click();
  await el('[data-session=s2]').waitFor();assert.equal(await el('#presenceRows tr').count(),1);
  await el('#sessionReset').click();await el('#clientSelect').selectOption('other');
  await el('#presenceRows .sn-empty').waitFor();assert.doesNotMatch(await el('#presenceRows').innerText(),/equipe\.01/);
  await page.clock.install();
  await el('#clientSelect').selectOption('org');await el('[data-session=s1]').waitFor();
  status=500;
  await page.clock.runFor(30100);
  await el('#sessionWarning').waitFor();
  assert.equal(await el('[data-counter=online] b').innerText(),'0');
  assert.match(await el('#presenceRows').innerText(),/Não confirmada/);
  status=403;
  await page.clock.runFor(30100);await el('#sessionWarning').getByText(/não autorizada/).waitFor();
  assert.equal(await el('#presenceRows tr').count(),0);
  await page.close();
 }
 assert.deepEqual(errors,[]);
 console.log('Sessions UI: roles, filters, approval, history, mobile, opt-in, separate endpoint, missing optional module, tenant switch and stale-response handling passed.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
