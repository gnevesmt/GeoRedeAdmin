import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {testService} from './test-service.mjs';import {accessHandler} from '../functions/georede-access-v2/handler.ts';
test('HTTP handler + real SQL: create both types, preserve actor, recover lost completion and Auth deletion responses',async()=>{
 const s=await testService();try{
 const body={action:'create_user',organization_id:s.ids.org,branch_id:s.ids.branch,username:'qa.new',full_name:'New test account',password:'OnlySynthetic123',member_role:'admin',mobile_allowed:true,desktop_allowed:true,request_id:randomUUID(),creator_login:'forged',_source:'office'};
 s.failures.completeAfter=true;const failed=await s.request(body,'admin');assert.equal(failed.status,500);
 const retried=await s.request(body,'admin');assert.equal(retried.status,200);const user=(await retried.json()).user_id;
 const repeated=await s.request(body,'admin');assert.equal((await repeated.json()).user_id,user);
 const dashboard=await (await s.request({action:'dashboard',organization_id:s.ids.org})).json();const u=dashboard.users.find(x=>x.user_id===user);assert.equal(u.creator_login,'qa.admin');assert.equal(u.creation_source,'control');
 const native={...body,username:'qa.native',request_id:randomUUID(),member_role:'member'};
 const result=await s.request(native,'admin',{origin:''});assert.equal(result.status,200);const nativeId=(await result.json()).user_id;
 let d=await (await s.request({action:'dashboard',organization_id:s.ids.org})).json();assert.equal(d.users.find(x=>x.user_id===nativeId).creation_source,null);
 const deletion={action:'delete_user',organization_id:s.ids.org,user_id:nativeId,confirm_login:'qa.native',request_id:randomUUID()};
 s.failures.deleteBefore=true;assert.equal((await s.request(deletion,'admin')).status,409);
 s.failures.deleteAfter=true;assert.equal((await s.request(deletion,'admin')).status,409);
 const done=await s.request(deletion,'admin');assert.equal(done.status,200);assert.equal((await done.json()).state,'completed');
 assert.equal((await s.request(deletion,'admin')).status,200);assert.equal((await s.q('select * from private.access_deletions')).length,1);
 const denied=await s.request({...deletion,user_id:s.ids.master,confirm_login:'qa.master'});assert.equal(denied.status,403);
 }finally{await s.close();}
});
test('read-only server option rejects a mutation even if the browser bypasses its UI guard',async()=>{
 const s=await testService();try{const ro=accessHandler(s.admin,['https://gneves-control.pages.dev'],{readOnly:true});
 const r=await ro(new Request('https://gneves-control.pages.dev',{method:'POST',headers:{origin:'https://gneves-control.pages.dev',authorization:'Bearer '+s.tokens.master,'content-type':'application/json'},body:JSON.stringify({action:'set_user_state',organization_id:s.ids.org,user_id:s.ids.operator,active:false})}));assert.equal(r.status,403);
 assert.equal((await s.q('select active from public.profiles where id=$1',[s.ids.operator]))[0].active,true);
 }finally{await s.close();}
});
