import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {testService} from './test-service.mjs';
import {installerUrl,verifyInstaller} from '../functions/georede-access-v2/office-download.ts';
const url='https://uzsmsecjgmzlfdafyjai.supabase.co/storage/v1/object/public/pontogeo-updates/office/releases/1.27.126/Instalar_PontoGeo_Office_v1.27.126.msi';
test('installer validation rejects arbitrary hosts, credentials, redirects, expiring links, HTML and missing downloads',async()=>{
 for(const value of ['http://127.0.0.1/file.msi','https://evil.test/file.msi',url+'?token=secret',url+'#fragment',url.replace('https://','https://user@')])assert.throws(()=>installerUrl(value));
 for(const [status,type,size] of [[302,'application/x-msi','12345'],[404,'application/x-msi','12345'],[200,'text/html','12345'],[200,'application/x-msi','0']])await assert.rejects(()=>verifyInstaller(url,async()=>new Response(null,{status,headers:{'content-type':type,'content-length':size}})),/instalador válido/);
 const r=await verifyInstaller(url,async(_url,options)=>{assert.equal(options.redirect,'manual');assert.equal(options.method,'HEAD');return new Response(null,{headers:{'content-type':'application/x-msi','content-length':'50000000'}});});assert.equal(r.file_size,50000000);
});
test('Office operations preserve App/account/session/other-client data and enforce Master, quota, device kind and verified catalog',async()=>{
 const s=await testService();const {q,ids}=s;const originalFetch=global.fetch;let network=0;
 global.fetch=async()=>{network++;return new Response(null,{headers:{'content-type':'application/x-msi','content-length':'50000000'}});};
 const request=async(action,values={},actor='master')=>{const r=await s.request({action,organization_id:ids.org,...values},actor);return {status:r.status,body:await r.json()};};
 const member=async()=> (await q('select * from public.organization_members where user_id=$1',[ids.operator]))[0];
 try{
  const initial=await member();const mobile=randomUUID(),desktop=randomUUID();
  for(const [id,kind] of [[mobile,'mobile'],[desktop,'desktop']])await q(`insert into public.license_devices(id,organization_id,user_id,device_key,kind,status,display_name,app_version,platform_version) values($1,$2,$3,$4,$5,'pending','Synthetic PC','1.27.125','Windows 11')`,[id,ids.org,ids.operator,randomUUID(),kind]);
  assert.equal((await request('set_desktop_access',{user_id:ids.operator,desktop_allowed:true},'admin')).status,403);
  assert.equal((await request('set_desktop_access',{user_id:ids.operator,desktop_allowed:'true'})).status,400);
  assert.equal((await request('set_desktop_access',{user_id:ids.master,desktop_allowed:false})).status,403);
  assert.equal((await request('set_desktop_access',{organization_id:randomUUID(),user_id:ids.operator,desktop_allowed:true})).status,400);
  assert.equal((await request('set_desktop_access',{user_id:ids.operator,desktop_allowed:true,actor_login:'forged'})).status,200);
  let after=await member();for(const key of ['active','mobile_allowed','mobile_generation','role','branch_id','permission_profile_id'])assert.equal(after[key],initial[key],key);assert.equal(after.desktop_generation,initial.desktop_generation+1);
  assert.equal((await request('office_approve_device',{device_id:mobile})).status,403);
  assert.equal((await request('office_approve_device',{device_id:desktop})).status,200);
  assert.equal((await request('office_revoke_device',{device_id:desktop})).status,200);
  assert.equal((await member()).mobile_generation,initial.mobile_generation);assert.equal((await q('select status from public.license_devices where id=$1',[mobile]))[0].status,'pending');
  const gen=(await member()).desktop_generation;
  assert.equal((await request('set_desktop_access',{user_id:ids.operator,desktop_allowed:false})).status,200);
  assert.equal((await request('set_desktop_access',{user_id:ids.operator,desktop_allowed:false})).status,200); // idempotent
  after=await member();assert.equal(after.desktop_generation,gen+1);assert.equal(after.mobile_generation,initial.mobile_generation);assert.equal(after.mobile_allowed,true);assert.equal(after.active,true);
  assert.equal((await q('select active from public.profiles where id=$1',[ids.operator]))[0].active,true);
  assert.equal((await q('select count(*)::int n from auth.sessions'))[0].n,2);
  await q('update public.license_plans set max_desktop_users=1 where id=$1',[ids.plan]);
  assert.equal((await request('set_desktop_access',{user_id:ids.operator,desktop_allowed:true})).status,409);
  await q('update public.license_plans set max_desktop_users=null where id=$1',[ids.plan]);
  const payload={version:'1.27.126',channel:'testing',notes:'Versão sintética <script> não executável',download_url:url,verified_at:'2000-01-01',actor_login:'forged'};
  assert.equal((await request('save_office_release',payload,'admin')).status,403);assert.equal(network,0);
  assert.equal((await request('save_office_release',{...payload,download_url:'https://evil.test/file.msi'})).status,400);assert.equal(network,0);
  const saved=await request('save_office_release',payload);assert.equal(saved.status,200);assert.ok(saved.body.release_id);assert.equal(network,1);
  assert.equal((await request('save_office_release',{...payload,version:'1.27.127'})).status,400);
  assert.equal((await request('save_office_release',{...payload,release_id:saved.body.release_id,channel:'published'})).status,200);
  const dashboard=(await request('dashboard')).body;
  const catalog=dashboard.office.releases.find(r=>r.version==='1.27.126');assert.equal(catalog.channel,'published');assert.equal(catalog.updated_login,'qa.master');assert.equal(catalog.file_size,50000000);assert.ok(Date.parse(catalog.verified_at)>Date.parse('2026-01-01'));
  assert.equal(dashboard.office.history.filter(h=>h.action==='desktop_removed').length,1);assert.ok(dashboard.office.history.every(h=>h.actor_login==='qa.master'));
  assert.equal((await request('dashboard',{},'admin')).body.office,undefined);
  await q("begin");await q("set local role service_role"); // check actual SQL role, in addition to claims
  assert.ok((await q('select public.georede_access_admin($1,$2::jsonb,$3) result',['office_catalog','{}',ids.master]))[0].result.releases.length);
  await q('rollback');
  for(const role of ['anon','authenticated'])assert.equal((await q("select has_function_privilege($1,'private.access_admin(text,jsonb,uuid)','EXECUTE') allowed",[role]))[0].allowed,false);
  assert.equal((await q("select bool_and(relrowsecurity) ok from pg_class where relname in ('access_office_releases','access_office_history')"))[0].ok,true);
 }finally{global.fetch=originalFetch;await s.close();}
});
