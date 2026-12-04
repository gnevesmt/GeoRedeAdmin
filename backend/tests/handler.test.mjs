import assert from 'node:assert/strict';
import test from 'node:test';
import {accessHandler} from '../functions/georede-access-v2/handler.ts';

const origin='https://painel.gnevesmt.com.br';
const token='header.'+Buffer.from(JSON.stringify({session_id:'session'})).toString('base64url')+'.signature';
const request=body=>new Request(origin,{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
function mock(){
 const calls=[];
 const admin={auth:{getUser:async()=>({data:{user:{id:'actor'}}}),admin:{createUser:async()=>({data:{user:{id:'new-user'}}})}},rpc:async(name,args)=>{
  calls.push({name,args});return {data:name==='georede_access_session_valid'?true:args.p_action==='reserve_user'?{reservation_id:'reservation'}:{ok:true}};
 }};
 return {admin,calls};
}
test('new identity reserves both platforms and chosen profile in the atomic RPC',async()=>{
 const {admin,calls}=mock();const handler=accessHandler(admin,[origin]);
 const result=await handler(request({action:'create_user',organization_id:'org',branch_id:'branch',username:'new.user',full_name:'Synthetic User',password:'Temporary123',member_role:'member',mobile_allowed:true,desktop_allowed:true,permission_profile_id:'profile'}));
 assert.equal(result.status,200);const payload=calls.find(c=>c.args?.p_action==='reserve_user').args.p_payload;
 assert.equal(payload.mobile_allowed,true);assert.equal(payload.desktop_allowed,true);assert.equal(payload.permission_profile_id,'profile');
 assert.equal(calls.find(c=>c.args?.p_action==='complete_user').args.p_actor_id,'actor');
});
test('profile saves use verified actor and database authorization',async()=>{
 const {admin,calls}=mock();const result=await accessHandler(admin,[origin])(request({action:'save_permission_profile',organization_id:'org',p_actor_id:'forged',permissions:{users:{view:true,edit:false}}}));
 assert.equal(result.status,200);assert.equal(calls.at(-1).args.p_actor_id,'actor');assert.equal(calls.at(-1).args.p_action,'save_permission_profile');
});
test('revoked session cannot save platforms or profiles',async()=>{
 const {admin,calls}=mock();admin.rpc=async()=>({data:false});
 assert.equal((await accessHandler(admin,[origin])(request({action:'save_permission_profile'}))).status,401);
 assert.equal(calls.length,0);
});
test('server permission denial is returned as forbidden',async()=>{
 const {admin}=mock();admin.rpc=async name=>name==='georede_access_session_valid'?{data:true}:{error:{code:'42501',message:'Seu perfil não permite editar esta área.'}};
 assert.equal((await accessHandler(admin,[origin])(request({action:'save_user'}))).status,403);
});
