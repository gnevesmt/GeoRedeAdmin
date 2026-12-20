import {createRequire} from 'node:module';import assert from 'node:assert/strict';import fs from 'node:fs';
const {createServer}=await import('node:http');const server=createServer((req,res)=>{const name=req.url==='/'?'index.html':req.url.split('?')[0].slice(1);if(!['index.html','app.js','server-panel.js','server-panel.css','session-panel.js','session-panel.css','config.js','releases.js','office.js','access-view.js','help.js','access.css','assets/gneves.webp'].includes(name)){res.writeHead(404);res.end();return;}res.setHeader('content-type',name.endsWith('.css')?'text/css':name.endsWith('.js')?'text/javascript':name.endsWith('.webp')?'image/webp':'text/html');res.end(fs.readFileSync(new URL('../'+name,import.meta.url)));});await new Promise(resolve=>server.listen(8765,'127.0.0.1',resolve));
const {chromium}=await import('playwright');
// Exercise the approved existing host, with every HTTP request intercepted.
const backendUrl='https://uzsmsecjgmzlfdafyjai.supabase.co';
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});let passed=0;
async function checkPasswordToggle(page,form,value){const field=page.locator(form+' [name=password]');assert.equal(await field.inputValue(),value);assert.equal(await field.getAttribute('type'),'password');const show=page.locator(form).getByRole('button',{name:'Exibir senha',exact:true});assert.equal(await show.getAttribute('type'),'button');await show.click();assert.equal(await field.getAttribute('type'),'text');assert.equal(await field.inputValue(),value);await page.locator(form).getByRole('button',{name:'Ocultar senha',exact:true}).click();assert.equal(await field.getAttribute('type'),'password');assert.equal(await field.inputValue(),value);passed++;}

try{
for(const role of ['master','client_admin']){
 const page=await browser.newPage({viewport:{width:1440,height:1040}});const calls=[];
 const data={ok:true,role,permissions:{users:{view:true,edit:true},branches:{view:true,edit:false},devices:{view:true,edit:true},rules:{view:true,edit:false}},organization:{id:'org',legal_name:'Cliente de Homologação'},rules:{enabled:true,offline_hours:72,replacement_limit:2,replacement_window_days:30},license:{current_period_end:'2026-12-31T23:59:00Z'},branches:[{id:'filial-a',name:'Confresa',active:true,used:1,mobile_limit:12}],users:[{user_id:'operator-a',full_name:'Equipe <A>',username:'equipe.a',role:'member',mobile_allowed:true,desktop_allowed:false,branch_id:'filial-a',active:true,profile_active:true}],devices:[{id:'pending-device',user_id:'operator-a',device_key:'synthetic-device-key',display_name:'Aparelho de teste',status:'pending',kind:'mobile'}],assignments:[],replacements:[{user_id:'operator-a'},{user_id:'operator-a'}]};
 await page.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:'window.GEOREDE_CONFIG='+JSON.stringify({supabaseUrl:backendUrl,publishableKey:'test-publishable'})}));
 await page.route(backendUrl+'/**',async r=>{const q=r.request();if(q.method()==='OPTIONS')return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});let body=q.postDataJSON(),payload;
  if(q.url().endsWith('/georede-access-login'))payload={access_token:'fake-test-token',refresh_token:'fake-refresh',expires_at:Math.floor(Date.now()/1000)+3600};
  else{calls.push(body);if(body.action==='clients')payload={ok:true,role,clients:[{id:'org',legal_name:'Cliente de Homologação'}],plans:[{id:'plan',name:'Homologação'}]};else if(body.action==='dashboard')payload=data;else if(body.action==='create_user'){assert.equal(body.username,'equipe.b');assert.equal(body.branch_id,'filial-a');data.users.push({user_id:'operator-b',...body,role:'member',active:true,profile_active:true});data.branches[0].used++;payload={ok:true};}else if(body.action==='save_user'){Object.assign(data.users.find(u=>u.user_id===body.user_id),body);payload={ok:true};}else if(body.action==='save_branch'){data.branches[0].mobile_limit=+body.mobile_limit;payload={ok:true};}else payload={ok:true};}
  return r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/json',body:JSON.stringify(payload)});
 });
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:8765');
 if(role==='master'){
  fs.mkdirSync('review',{recursive:true});
  for(const [width,height] of [[1365,768],[1365,640],[390,844]]){
   await page.setViewportSize({width,height});
   const dims=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
   assert.ok(dims.scroll<=dims.width+1,'Login must not overflow horizontally');
   if(width>720){const button=await page.locator('#loginForm button.primary').boundingBox();assert.ok(button.y>=0&&button.y+button.height<=height,'Login submit must fit the desktop viewport');const layout=await page.evaluate(()=>({height:document.documentElement.clientHeight,scroll:document.documentElement.scrollHeight}));assert.ok(layout.scroll<=layout.height+1,'Approved desktop login must fit without page scrolling');}
   assert.equal(await page.locator('#login img').count(),0,'Use the header brand without repeating its logo in the card');
   await page.screenshot({path:'review/GNEVES_Control_Login_'+width+'x'+height+'.png',fullPage:true});passed++;
  }
  await page.setViewportSize({width:1440,height:1040});
 }

 await page.locator('[name=login]').fill('teste');await page.locator('[name=password]').fill('testpassword');await checkPasswordToggle(page,'#loginForm','testpassword');assert.equal(calls.length,0);await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();await page.locator('#app').waitFor({state:'visible',timeout:10000}).catch(async err=>{console.error('LOGIN DEBUG',{notice:await page.locator('#notice').textContent(),errors});throw err;});
 assert.equal(await page.locator('#offlineContext').innerText(),'72 horas');assert.equal(await page.locator('#userRows b').first().innerText(),'Equipe <A>');passed++;
 await page.locator('#newUser').click();await page.locator('#editor [name=full_name]').fill('Equipe B');await page.locator('#editor [name=username]').fill('equipe.b');await page.locator('#editor [name=password]').fill('Testpass123');const countBeforeToggle=calls.length;await checkPasswordToggle(page,'#editor','Testpass123');assert.equal(calls.length,countBeforeToggle);await page.locator('#editor button.primary').click();await page.locator('#editor').waitFor({state:'hidden'});await page.locator('[data-edit-user="operator-b"]').waitFor({state:'visible'});assert.equal(await page.locator('#userRows tr').count(),2);passed++;
 await page.locator('[data-password="operator-b"]').click();await page.locator('#editor [name=password]').fill('NewTestpass123');await checkPasswordToggle(page,'#editor','NewTestpass123');await page.locator('#editor').getByRole('button',{name:'Exibir senha',exact:true}).click();await page.locator('#cancel').click();await page.locator('#newUser').click();assert.equal(await page.locator('#editor [name=password]').getAttribute('type'),'password');assert.equal(await page.locator('#editor [name=password]').inputValue(),'');await page.setViewportSize({width:360,height:800});await page.locator('#editor [name=password]').fill('MobileTest123');await checkPasswordToggle(page,'#editor','MobileTest123');const box=await page.locator('#editor [data-toggle-password]').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=360);await page.screenshot({path:'GeoRedeAdmin-senha-mobile.png'});await page.locator('#cancel').click();await page.setViewportSize({width:1440,height:1040});
 await page.locator('[data-password="operator-b"]').click();await page.locator('#editor [name=password]').fill('NewTestpass123');await page.locator('#editor button.primary').click();await page.locator('#editor').waitFor({state:'hidden'});assert.ok(calls.some(c=>c.action==='reset_password'&&c.password==='NewTestpass123'));passed++;
 await page.locator('[data-edit-user="operator-b"]').click();await page.locator('#editor [name=full_name]').fill('Equipe B editada');await page.locator('#editor button.primary').click();await page.locator('#editor').waitFor({state:'hidden'});await page.getByText('Equipe B editada',{exact:true}).waitFor();assert.ok((await page.locator('#userRows').innerText()).includes('Equipe B editada'));passed++;
 if(role==='master'){await page.locator('[data-tab=branches]').click();await page.locator('[data-edit-branch]').click();await page.locator('#editor [name=mobile_limit]').fill('15');await page.locator('#editor button.primary').click();await page.locator('#editor').waitFor({state:'hidden'});await page.locator('#branchRows').getByText('2 / 15',{exact:true}).waitFor();assert.ok((await page.locator('#branchRows').innerText()).includes('2 / 15'));passed++;await page.locator('[data-tab=users]').click();await page.screenshot({path:'GeoRedeAdmin-homologacao.png',fullPage:true});}
 else {assert.equal(await page.locator('#newClient').isVisible(),false);await page.locator('[data-tab=devices]').click();assert.equal(await page.getByRole('button',{name:'Exige Master'}).isDisabled(),true);passed++;}
 if(role==='master') {
  const countBefore=calls.length;
  await page.locator('[data-product="office"]').click();
  assert.equal(await page.locator('#officeModule').isVisible(),true);await page.screenshot({path:'GNEVES-Control-Office.png',fullPage:true});
  assert.equal(await page.locator('#newUser').isVisible(),false);
  await page.locator('[data-product="siger"]').click();
  assert.equal(await page.locator('#sigerModule').isVisible(),true);await page.screenshot({path:'GNEVES-Control-SIGER.png',fullPage:true});
  await page.locator('[data-product="pontogeo"]').click();
  assert.equal(await page.locator('#userRows').isVisible(),true);
  assert.equal(calls.length,countBefore);passed++;
 } else {
  assert.equal(await page.locator('[data-product="office"]').isVisible(),false);
  assert.equal(await page.locator('[data-product="siger"]').isVisible(),false);passed++;
 }
 assert.deepEqual(errors,[]);await page.close();
}
{
 const page=await browser.newPage();let created=false;
 await page.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:'window.GEOREDE_CONFIG='+JSON.stringify({supabaseUrl:backendUrl,publishableKey:'test-publishable'})}));
 await page.route(backendUrl+'/**',async r=>{
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
  const body=r.request().postDataJSON();let payload;
  if(r.request().url().endsWith('/georede-access-login'))payload={access_token:'synthetic-master',expires_at:Math.floor(Date.now()/1000)+3600};
  else if(body.action==='clients')payload={role:'master',clients:created?[{id:'new-client',legal_name:'Primeiro cliente'}]:[],plans:[{id:'plan',name:'GeoRede por filial'}]};
  else if(body.action==='create_client'){assert.equal(body.legal_name,'Primeiro cliente');assert.equal(body.plan_id,'plan');assert(!body.organization_id);created=true;payload={ok:true,organization_id:'new-client'};}
  else if(body.action==='dashboard')payload={rules:{enabled:true,offline_hours:72,replacement_limit:2,replacement_window_days:30},branches:[],users:[],devices:[],assignments:[],replacements:[]};
  else throw Error('Unexpected request in fresh-catalog test: '+body.action);
  return r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/json',body:JSON.stringify(payload)});
 });
 await page.goto('http://127.0.0.1:8765');await page.locator('[name=login]').fill('master.test');await page.locator('[name=password]').fill('SyntheticTest123');await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();await page.locator('#app').waitFor({state:'visible'});
 assert.equal(await page.locator('#newUser').isDisabled(),true);assert.equal(await page.locator('#newBranch').isDisabled(),true);
 await page.locator('#newClient').click();await page.locator('#editor [name=legal_name]').fill('Primeiro cliente');await page.locator('#editor [name=expires_at]').fill('2030-01-01T12:00');await page.locator('#editor button.primary').click();await page.locator('#editor').waitFor({state:'hidden'});
 await page.waitForFunction(()=>!document.querySelector('#newUser').disabled);assert.equal(created,true);assert.equal(await page.locator('#newUser').isEnabled(),true);assert.equal(await page.locator('#clientSelect').inputValue(),'new-client');passed++;
 await page.close();
}

{
 // Staging live-preview guard must not allow mutations even if the user is Master.
 const page=await browser.newPage();const calls=[];
 await page.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:'window.GEOREDE_CONFIG='+JSON.stringify({supabaseUrl:backendUrl,publishableKey:'test-publishable',readOnlyPreview:true})}));
 await page.route(backendUrl+'/**',async r=>{
   if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
   let body=r.request().postDataJSON();const action=body?.action;calls.push(action||'login');
   let payload;
   if(r.request().url().endsWith('/georede-access-login'))payload={access_token:'readonly-master-test',refresh_token:'none',expires_at:Math.floor(Date.now()/1000)+3600};
   else if(action==='clients')payload={role:'master',clients:[{id:'org',legal_name:'Cliente Teste'}],plans:[]};
   else if(action==='dashboard')payload={rules:{enabled:true,offline_hours:72,replacement_limit:2,replacement_window_days:30},license:{current_period_end:'2027-11-10'},branches:[],users:[],devices:[],assignments:[],replacements:[]};
   else if(action==='list')payload={current:{version_name:'1.9.130',size_bytes:14000000},history:[]};
   else throw Error('Unexpected staging write: '+action);
   return r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/json',body:JSON.stringify(payload)});
 });
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8765');
 await page.locator('[name=login]').fill('master.test');
 await page.locator('[name=password]').fill('ReadonlyTest123');
 await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
 await page.locator('#app').waitFor({state:'visible'});
 assert.equal(await page.locator('#previewBanner').isVisible(),true);
 assert.equal(await page.locator('#newUser').isDisabled(),true);
 assert.equal(await page.locator('#newClient').isDisabled(),true);
 await page.clock.install();await page.locator('#newUser').locator('..').focus();await page.clock.runFor(2100);assert.equal(await page.locator('#contextHelp').isVisible(),true);assert.ok((await page.locator('#contextHelp').innerText()).includes('somente para consulta'));await page.keyboard.press('Escape');await page.clock.resume();passed++;
 await page.locator('[data-tab=updates]').click();
 assert.equal(await page.locator('#releaseFile').isDisabled(),true);
 await page.locator('[data-product=office]').click();
 assert.equal(await page.locator('#officeModule').isVisible(),true);
 await page.locator('[data-product=siger]').click();
 assert.equal(await page.locator('#sigerModule').isVisible(),true);
 await page.locator('[data-product=pontogeo]').click();
 assert.deepEqual(errors,[]);
 assert.ok(calls.every(x=>!x||['login','clients','dashboard','list'].includes(x)),JSON.stringify(calls));
 await page.screenshot({path:'GNEVES-Control-Homologacao-Leitura.png',fullPage:true});passed++;await page.close();
}

console.log(passed+' browser flows passed (HTTP fixtures, not live Supabase).');fs.writeFileSync('ui-test-results.json',JSON.stringify({passed,auth:'HTTP fixtures',roles:['master','client_admin'],fresh_catalog:true,password_toggle:["login","create_user","reset_password"],password_preserved:true,hidden_on_reopen:true,mobile_viewport:360},null,2));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}

