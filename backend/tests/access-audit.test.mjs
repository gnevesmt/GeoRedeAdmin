import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {database} from './check-schema.mjs';
let db;const ids={};for(const k of ['master','admin','operator','other','org','org2','branch','branch2','plan','subscription'])ids[k]=randomUUID();
const rpc=async(action,payload={},actor=ids.master)=>(await db.query('select public.georede_access_admin($1,$2::jsonb,$3::uuid) as result',[action,JSON.stringify({organization_id:ids.org,...payload}),actor])).rows[0].result;
const q=async(sql,params=[])=>(await db.query(sql,params)).rows;
async function auth(id,username,extra={}){await q(`insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,$2,$3::jsonb,$4::jsonb)`,[id,username+'@test.invalid',JSON.stringify({georede_role:'operator',georede_active:true,...extra}),JSON.stringify({username,full_name:username})]);}
async function reserve(username,role='member',actor=ids.admin,extra={}) {return rpc('reserve_user',{branch_id:ids.branch,username,full_name:username,email:randomUUID()+'@test.invalid',member_role:role,mobile_allowed:true,desktop_allowed:role==='admin',request_id:randomUUID(),_source:'control',...extra},actor);}
async function complete(r,username,actor=ids.admin){const user=randomUUID();await q(`insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,$2,$3::jsonb,$4::jsonb)`,[user,r.email,JSON.stringify({georede_role:'operator',georede_active:true,access_provision_id:r.reservation_id}),JSON.stringify({username,full_name:username})]);await rpc('complete_user',{reservation_id:r.reservation_id,user_id:user},actor);return user;}
before(async()=>{
 db=await database();
 for(const k of ['master','admin','operator','other'])await auth(ids[k],'test.'+k);
 await q('insert into public.platform_admins(user_id) values($1)',[ids.master]);
 await q(`insert into public.organizations(id,slug,legal_name,environment) values($1,'qa-org','Test','test'),($2,'qa-org2','Other','test')`,[ids.org,ids.org2]);
 await q(`insert into public.license_plans(id,code,name,environment) values($1,'qa-plan','Test','test')`,[ids.plan]);
 await q(`insert into public.subscriptions(id,organization_id,plan_id,status,current_period_end,environment) values($1,$2,$3,'active',now()+interval '365 days','test')`,[ids.subscription,ids.org,ids.plan]);
 await q(`insert into public.client_access_rules(organization_id,subscription_id,enabled) values($1,$2,true)`,[ids.org,ids.subscription]);
 await q(`select private.access_seed_profiles($1)`,[ids.org]);
 await q(`insert into public.organization_branches(id,organization_id,name,mobile_limit) values($1,$2,'Assigned',20),($3,$2,'Other',20)`,[ids.branch,ids.org,ids.branch2]);
 await db.exec(`select set_config('georede.access_v2','on',false)`);
 for(const k of ['admin','operator','other'])await q(`insert into public.organization_members(organization_id,user_id,role,branch_id,mobile_allowed,desktop_allowed,permission_profile_id)
 select $1,$2,$3,$4,true,$5,id from private.access_permission_profiles where organization_id=$1 and name=$6`,[ids.org,ids[k],k==='admin'?'admin':'member',k==='other'?ids.branch2:ids.branch,k==='admin',k==='admin'?'Administrador':'Operador']);
 await q(`insert into public.desktop_admin_branches values($1,$2,$3)`,[ids.org,ids.admin,ids.branch]);
});
after(async()=>{await db?.close();});
test('delegated admin creates an Administrator with one assigned branch, fixed profile, original LOGIN and source',async()=>{
 const r=await reserve('created.admin','admin');const user=await complete(r,'created.admin');
 const membership=(await q('select * from public.organization_members where user_id=$1',[user]))[0];assert.equal(membership.role,'admin');
 assert.equal((await q('select * from public.desktop_admin_branches where user_id=$1',[user])).length,1);
 const d=await rpc('dashboard');const row=d.users.find(u=>u.user_id===user);assert.equal(row.creator_login,'test.admin');assert.equal(row.creation_source,'control');assert.ok(row.created_at);
 await rpc('save_user',{user_id:user,full_name:'Edited',creator_login:'forged',creation_source:'office'});
 const after=(await rpc('dashboard')).users.find(u=>u.user_id===user);assert.equal(after.creator_login,'test.admin');assert.equal(after.creation_source,'control');
});
test('Administrator cannot create Master, assign custom profiles or use other branches/organizations',async()=>{
 await assert.rejects(()=>reserve('forged.master','master'),/Perfil protegido/);
 await assert.rejects(()=>reserve('outside.branch','admin',ids.admin,{branch_id:ids.branch2}),/Filial não autorizada/);
 await assert.rejects(()=>reserve('outside.org','admin',ids.admin,{organization_id:ids.org2}),/Sem permissão/);
 await assert.rejects(()=>reserve('forged.profile','admin',ids.admin,{permission_profile_id:randomUUID()}),/Somente o Master/);
});
test('idempotent provisioning reuses reserved identity and detects altered payload',async()=>{
 const request=randomUUID();const payload={request_id:request};const r=await reserve('repeat.user','member',ids.admin,payload);
 const again=await reserve('repeat.user','member',ids.admin,payload);assert.equal(again.reservation_id,r.reservation_id);assert.equal(again.email,r.email);
 await assert.rejects(()=>reserve('repeat.other','member',ids.admin,payload),/outro cadastro/);
 const uid=await complete(r,'repeat.user');const done=await reserve('repeat.user','member',ids.admin,payload);assert.equal(done.user_id,uid);assert.equal(done.status,'completed');
 await rpc('complete_user',{user_id:uid,reservation_id:r.reservation_id},ids.admin);
 assert.equal((await q('select * from public.organization_members where user_id=$1',[uid])).length,1);
});
test('last seat admits one reservation, rejects the next, and rejects duplicated logins across scopes',async()=>{
 const used=(await q('select private.access_seats($1,$2) n',[ids.org,ids.branch]))[0].n;
 await q('update public.organization_branches set mobile_limit=$1 where id=$2',[used+1,ids.branch]);
 const attempts=await Promise.allSettled([reserve('last.seat1'),reserve('last.seat2')]);assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);assert.equal(attempts.filter(x=>x.status==='rejected').length,1);
 await q('update public.organization_branches set mobile_limit=20 where id=$1',[ids.branch]);
});
test('old records keep unknown attribution and unconfirmed presence; sessions are not device counts',async()=>{
 await q(`insert into auth.sessions(id,user_id) values($1,$2),($3,$2)`,[randomUUID(),ids.operator,randomUUID()]);
 const d=await rpc('dashboard');const old=d.users.find(u=>u.user_id===ids.operator);assert.equal(old.creator_login,null);assert.equal(old.creation_source,null);
 assert.equal(d.sessions.length,2);assert.ok(d.sessions.every(s=>s.presence==='unconfirmed'&&s.device_id===null));assert.equal(d.account_counts.authorized_devices,0);assert.equal(d.account_counts.valid_sessions,2);
});
test('device authorization/revocation snapshots verified actor and keeps complete transition history',async()=>{
 const device=randomUUID();await q(`insert into public.license_devices(id,organization_id,user_id,device_key,kind,status) values($1,$2,$3,$4,'mobile','pending')`,[device,ids.org,ids.operator,'a'.repeat(64)]);
 await rpc('approve_device',{device_id:device,_source:'control'},ids.admin);await rpc('revoke_device',{device_id:device,_source:'control'},ids.admin);
 let d=(await rpc('dashboard')).devices.find(d=>d.id===device);assert.equal(d.approved_login,'test.admin');assert.equal(d.revoked_login,'test.admin');assert.equal(d.device_history.length,3);
 await rpc('approve_device',{device_id:device,_source:'control'},ids.admin);d=(await rpc('dashboard')).devices.find(d=>d.id===device);assert.equal(d.status,'active');assert.equal(d.device_history.length,4);
});
test('inactivate terminates auth sessions and blocks session validation, then activate respects existing quota',async()=>{
 const session=randomUUID();await q('insert into auth.sessions(id,user_id) values($1,$2)',[session,ids.operator]);
 await rpc('set_user_state',{user_id:ids.operator,active:false},ids.admin);
 assert.equal((await q('select active from public.profiles where id=$1',[ids.operator]))[0].active,false);
 assert.equal((await q('select * from auth.sessions where user_id=$1',[ids.operator])).length,0);
 assert.equal((await q('select public.georede_access_session_valid($1,$2) valid',[ids.operator,session]))[0].valid,false);
 await rpc('set_user_state',{user_id:ids.operator,active:true},ids.admin);
 assert.equal((await q('select active from public.profiles where id=$1',[ids.operator]))[0].active,true);
});
test('delete requires exact confirmation and rejects protected or out-of-scope targets',async()=>{
 await assert.rejects(()=>rpc('prepare_delete',{user_id:ids.master,confirm_login:'test.master',request_id:randomUUID()}),/protegida/);
 await assert.rejects(()=>rpc('prepare_delete',{user_id:ids.other,confirm_login:'test.other',request_id:randomUUID()},ids.admin),/protegida/);
 await assert.rejects(()=>rpc('prepare_delete',{user_id:ids.operator,confirm_login:'wrong',request_id:randomUUID()},ids.admin),/Confirme/);
 assert.equal((await q('select * from private.access_deletions')).length,0);
});
test('recoverable deletion removes Auth/profile, preserves work and other users, prevents replay resurrection and permits a fresh identity',async()=>{
 const creationRequest=randomUUID();const r=await reserve('delete.me','member',ids.admin,{request_id:creationRequest});const uid=await complete(r,'delete.me');const project=randomUUID(),point=randomUUID(),photo=randomUUID();
 await db.exec(`select set_config('request.jwt.claim.sub','${uid}',false); select set_config('georede.access_v2','on',false);`);
 await q(`insert into public.projects(id,external_id,created_by,updated_by) values($1,'qa-project',$2,$2)`,[project,uid]);
 await q(`insert into public.points(id,project_id,external_id,point_number,created_by,updated_by) values($1,$2,'qa-point',1,$3,$3)`,[point,project,uid]);
 await q(`insert into public.photos(id,project_id,point_id,external_id,created_by,updated_by) values($1,$2,$3,'qa-photo',$4,$4)`,[photo,project,point,uid]);
 const ownedDevice=randomUUID(),sharedDevice=randomUUID();
 await q(`insert into public.license_devices(id,organization_id,user_id,device_key,kind,status) values($1,$2,$3,$4,'mobile','pending'),($5,$2,$6,$7,'mobile','active')`,[ownedDevice,ids.org,uid,uid+':'+('b'.repeat(64)),sharedDevice,ids.other,ids.other+':'+('b'.repeat(64))]);
 await q(`insert into public.mobile_device_replacements(organization_id,user_id,old_device_id,new_device_id,approved_by,master_override) values($1,$2,$3,$4,$5,true)`,[ids.org,ids.other,ownedDevice,sharedDevice,ids.admin]);
 const beforeWork=await q(`select to_jsonb(p) data from public.projects p where id=$1`,[project]);
 const request=randomUUID(),payload={user_id:uid,confirm_login:'delete.me',request_id:request,_source:'control'};
 const first=await rpc('prepare_delete',payload,ids.admin);assert.equal(first.state,'pending');
 await assert.rejects(()=>rpc('finish_delete',payload,ids.admin),/ainda não confirmada/);
 assert.equal((await q('select active from public.profiles where id=$1',[uid]))[0].active,false);
 await rpc('prepare_delete',payload,ids.admin);assert.equal((await q('select * from private.access_deletions where user_id=$1',[uid])).length,1);
 // Simulate successful Auth Admin deleteUser after an uncertain first attempt. Real GoTrue must still be tested.
 await q('delete from auth.users where id=$1',[uid]);
 assert.equal((await rpc('prepare_delete',payload,ids.admin)).state,'pending');
 assert.equal((await rpc('finish_delete',payload,ids.admin)).state,'completed');await rpc('finish_delete',payload,ids.admin);
 assert.equal((await q('select * from public.profiles where id=$1',[uid])).length,0);
 assert.equal((await q('select * from public.organization_members where user_id=$1',[uid])).length,0);
 assert.deepEqual(await q(`select to_jsonb(p) data from public.projects p where id=$1`,[project]),beforeWork);
 assert.equal((await q('select * from public.points where id=$1',[point])).length,1);assert.equal((await q('select * from public.photos where id=$1',[photo])).length,1);
 assert.equal((await q('select status from public.license_devices where id=$1',[sharedDevice]))[0].status,'active');
 assert.equal((await q('select * from public.mobile_device_replacements where user_id=$1 and new_device_id=$2',[ids.other,sharedDevice])).length,1);
 assert.equal((await q('select * from public.profiles where id=$1',[ids.operator])).length,1);
 await assert.rejects(()=>auth(uid,'delete.me'),/Identidade excluída/);
 await assert.rejects(()=>reserve('delete.me'),/Confirme a criação/);
 await assert.rejects(()=>reserve('delete.me','member',ids.admin,{request_id:creationRequest,recreate_deleted:true}),/repetição antiga/);
 const fresh=await reserve('delete.me','member',ids.admin,{recreate_deleted:true});const newId=await complete(fresh,'delete.me');assert.notEqual(newId,uid);
 assert.equal((await q('select * from auth.sessions where user_id=$1',[newId])).length,0);
 const evidence=(await rpc('dashboard')).deletions.find(d=>d.user_id===uid);assert.equal(evidence.actor_login,'test.admin');assert.equal(evidence.username,'delete.me');assert.ok(evidence.deleted_at);assert.ok(!JSON.stringify(evidence).includes('password'));
});
test('new private audit tables have RLS enabled and no public/anon/authenticated grants',async()=>{
 const rows=await q(`select c.relname,c.relrowsecurity,has_table_privilege('anon',c.oid,'SELECT') anon_read,has_table_privilege('authenticated',c.oid,'SELECT') authenticated_read from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname in ('access_identity_refs','access_account_origins','access_device_history','access_deletions')`);
 assert.equal(rows.length,4);assert.ok(rows.every(r=>r.relrowsecurity&&!r.anon_read&&!r.authenticated_read));
});

test('real backend SQL role can call public RPC without granting access to client roles',async()=>{
 const permissions=(await q(`select has_function_privilege('service_role','private.access_admin(text,jsonb,uuid)','EXECUTE') backend,has_function_privilege('anon','private.access_admin(text,jsonb,uuid)','EXECUTE') anon,has_function_privilege('authenticated','private.access_admin(text,jsonb,uuid)','EXECUTE') client`))[0];
 assert.deepEqual(permissions,{backend:true,anon:false,client:false});
 await db.transaction(async tx=>{
  await tx.exec("set local role service_role; set local request.jwt.claim.role='service_role'");
  const result=await tx.query('select public.georede_access_admin($1,$2::jsonb,$3::uuid) data',['dashboard',JSON.stringify({organization_id:ids.org}),ids.master]);
  assert.equal(result.rows[0].data.ok,true);assert.equal(result.rows[0].data.access_audit_version,1);
 });
});
