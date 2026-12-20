import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {chromium} from 'playwright';
const root=new URL('../',import.meta.url),allowed=new Set(['index.html','app.js','config.js','access.css','access-view.js','help.js','releases.js','server-panel.js','server-panel.css','session-panel.js','session-panel.css','office.js','assets/gneves.webp']);
const server=createServer((req,res)=>{const name=req.url==='/'?'index.html':req.url.split('?')[0].slice(1);if(!allowed.has(name)){res.writeHead(404);return res.end();}res.setHeader('content-type',name.endsWith('.css')?'text/css':name.endsWith('.js')?'text/javascript':'text/html');res.end(readFileSync(new URL(name,root)));});
await new Promise(r=>server.listen(8767,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
const fixture={scope:'platform',measured_at:'2026-12-16T02:00:00Z',counts:{projects:64,points:311,photo_records:2430},buckets:[{id:'project-photos',public:false,files:694,bytes:404531542},{id:'pontogeo-updates',public:true,files:65,bytes:1734156451}],history:[{day:'2026-12-15',measured_at:'2026-12-16T02:00:00Z',files:759,bytes:2138687993}]};
let passed=0;
try{
 for(const role of ['master','client_admin']){
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));let requests=0,fail=false;
  await page.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:'window.GEOREDE_CONFIG={supabaseUrl:"https://monitor.test.invalid",publishableKey:"test"};'}));
  await page.route('https://monitor.test.invalid/**',async r=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
   const url=r.request().url();let result;
   if(url.endsWith('/georede-access-login'))result={access_token:'synthetic',expires_at:Math.floor(Date.now()/1000)+3600};
   else if(url.endsWith('/gneves_server_overview')){requests++;if(fail)return r.fulfill({status:403,headers,contentType:'application/json',body:JSON.stringify({message:'Sessão revogada'})});result=fixture;}
   else {const b=r.request().postDataJSON();result=b.action==='clients'?{role,clients:[{id:'org',legal_name:'Cliente de teste'}],plans:[]}:{users:[],branches:[],rules:{},permission_profiles:[],permissions:{users:{view:true,edit:false}},devices:[]};}
   return r.fulfill({headers,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto('http://127.0.0.1:8767');await page.locator('#loginForm [name=login]').fill('teste');await page.locator('#login-password').fill('test-password');await page.locator('#loginForm button[type=submit]').click();await page.locator('#app').waitFor({state:'visible'});
  if(role==='master'){
   await page.locator('[data-product=server]').click();await page.locator('#serverContent').waitFor({state:'visible'});assert.equal(requests,1);assert.ok((await page.locator('#serverModule').boundingBox()).width>1000);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await page.locator('#serverProjects').innerText(),'64');assert.equal(await page.locator('#serverPhotoRecords').innerText(),'2.430');assert.equal(await page.locator('#app > nav').isVisible(),false);assert.equal(await page.locator('#officeModule').isVisible(),false);
   await page.locator('#serverEstimateGb').fill('500');assert.match(await page.locator('#serverEstimateResult').innerText(),/33,52/);assert.match(await page.locator('#serverContent').innerText(),/Não monitorado/);passed++;
   mkdirSync(new URL('../review/',import.meta.url),{recursive:true});await page.screenshot({path:new URL('../review/servidor-desktop.png',import.meta.url).pathname,fullPage:true});
   await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:new URL('../review/servidor-mobile.png',import.meta.url).pathname,fullPage:true});passed++;
   fail=true;await page.locator('#refreshServer').click();await page.locator('#serverError').waitFor({state:'visible'});assert.equal(await page.locator('#serverContent').isVisible(),false);assert.match(await page.locator('#serverError').innerText(),/Sessão revogada/);passed++;
   fail=false;await page.locator('#refreshServer').click();await page.locator('#serverContent').waitFor({state:'visible'});
   await page.locator('[data-product=office]').click();assert.equal(await page.locator('#serverModule').isVisible(),false);assert.equal(await page.locator('#officeModule').isVisible(),true);
   await page.locator('[data-product=pontogeo]').click();assert.equal(await page.locator('#serverModule').isVisible(),false);assert.equal(await page.locator('#app > nav').isVisible(),true);passed++;
  }else{assert.equal(await page.locator('[data-product=server]').isVisible(),false);assert.equal(requests,0);passed++;}
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log(`${passed} fluxos de monitoramento validados no navegador.`);
}finally{await browser.close();await new Promise(r=>server.close(r));}
