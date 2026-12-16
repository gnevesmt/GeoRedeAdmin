import {test} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {testService} from './test-service.mjs';
test('hierarchical admin/Mobile quotas: atomic allocations, branch/client scope, reservations and existing access',async()=>{
 const s=await testService(),{q,ids}=s;const branch2=randomUUID(),org2=randomUUID(),foreign=randomUUID();
 const request=async(action,values={},actor='master')=>{const r=await s.request({action,organization_id:ids.org,...values},actor);return {status:r.status,body:await r.json()};};
 const limits=(product,total,a,b,actor='master')=>request('set_access_limits',{product,total_limit:total,branch_limits:[{branch_id:ids.branch,limit:a},{branch_id:branch2,limit:b}]},actor);
 const rpc=async(action,values={})=>(await q('select public.georede_access_admin($1,$2::jsonb,$3) r',[action,JSON.stringify({organization_id:ids.org,...values}),ids.master]))[0].r;
 const reserve=(username,kind='admin',branch=ids.branch,extra={})=>rpc('reserve_user',{request_id:randomUUID(),username,full_name:username,email:randomUUID()+'@test.invalid',member_role:kind,mobile_allowed:kind==='member',desktop_allowed:kind==='admin',branch_id:branch,...extra});
 const complete=async(r,username)=>{const id=randomUUID();await q('insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,$2,$3::jsonb,$4::jsonb)',[id,r.email,JSON.stringify({georede_role:'operator',georede_active:true,access_provision_id:r.reservation_id}),JSON.stringify({username,full_name:username})]);await rpc('complete_user',{reservation_id:r.reservation_id,user_id:id});return id;};
 try{
  await q("insert into organization_branches(id,organization_id,name,mobile_limit) values($1,$2,'Second',2)",[branch2,ids.org]);
  await q("insert into organizations(id,slug,legal_name,environment) values($1,'qa-quota-other','Other','test')",[org2]);await q("insert into organization_branches(id,organization_id,name,mobile_limit) values($1,$2,'Foreign',9)",[foreign,org2]);
  const snapshot=(await q('select to_jsonb(m) r from organization_members m order by user_id')).map(x=>x.r);
  assert.equal((await limits('administrators',2,1,1,'admin')).status,403);
  assert.equal((await limits('administrators',2,2,1)).status,409); // aggregate > client
  assert.equal((await request('set_access_limits',{product:'administrators',total_limit:3,branch_limits:[{branch_id:ids.branch,limit:1},{branch_id:foreign,limit:1}]})).status,403);
  for(const bad of [-1,1.5,'3',null,10001])assert.equal((await request('set_access_limits',{product:'administrators',total_limit:bad,branch_limits:[{branch_id:ids.branch,limit:1},{branch_id:branch2,limit:1}]})).status,400);
  assert.equal((await limits('administrators',2,1,1)).status,200);
  assert.deepEqual((await q('select to_jsonb(m) r from organization_members m order by user_id')).map(x=>x.r),snapshot);
  await assert.rejects(()=>reserve('branch.full'),/filial atingido/);
  const r=await reserve('reserved.admin','admin',branch2); // Office-only Master admin keeps explicit branch
  assert.equal((await q('select branch_id from private.access_provisions where id=$1',[r.reservation_id]))[0].branch_id,branch2);
  await assert.rejects(()=>reserve('global.full','admin',branch2),/total.*atingido/);
  assert.equal((await limits('administrators',1,1,0)).status,409); // outstanding reservation consumes quota
  const admin2=await complete(r,'reserved.admin'); // converts, never double-counts own reservation
  await rpc('set_user_state',{user_id:admin2,active:false});
  await assert.rejects(()=>reserve('inactive.counts','admin',branch2),/total.*atingido/);
  const d=(await request('dashboard')).body;assert.equal(d.account_counts.administrators,2);assert.equal(d.account_counts.administrator_reserved,0);assert.equal(d.access_limits.branches.find(b=>b.branch_id===branch2).administrator_used,1);
  assert.equal((await limits('administrators',3,1,2)).status,200);
  await assert.rejects(()=>reserve('branch.required','admin',null),/Selecione a filial/);
  await assert.rejects(()=>rpc('save_user',{user_id:ids.operator,member_role:'admin',branch_id:ids.branch}),/filial atingido/);
  const expired=await reserve('expired.quota','admin',branch2);await q("update private.access_provisions set expires_at=now()-interval '1 second' where id=$1",[expired.reservation_id]);
  const fresh=await reserve('fresh.quota','admin',branch2);await rpc('cancel_user',{reservation_id:fresh.reservation_id});
  assert.equal((await limits('mobile',2,1,2)).status,409);
  assert.equal((await limits('mobile',3,1,2)).status,200);
  await assert.rejects(()=>reserve('mobile.full.branch','member'),/filial atingido/);
  const m1=await reserve('mobile.first','member',branch2);const m2=await reserve('mobile.second','member',branch2);
  await assert.rejects(()=>reserve('mobile.third','member',branch2),/atingido/);
  assert.equal((await limits('mobile',2,1,1)).status,409);
  await rpc('cancel_user',{reservation_id:m2.reservation_id});const member2=await complete(m1,'mobile.first');
  await assert.rejects(()=>rpc('save_user',{user_id:member2,branch_id:ids.branch}),/filial atingido/);
  assert.equal((await limits('mobile',3,2,1)).status,200); // capacity transferred atomically
  await rpc('save_user',{user_id:member2,branch_id:ids.branch});
  assert.equal((await q('select mobile_limit from organization_branches where id=$1',[ids.branch]))[0].mobile_limit,2);
  const reserved=(await reserve('last.mobile','member',branch2));assert.ok(reserved.reservation_id);
  await assert.rejects(()=>reserve('over.mobile','member',branch2),/atingido/);
  await assert.rejects(()=>rpc('save_branch',{branch_id:ids.branch,name:'Assigned',mobile_limit:3}),/soma.*ultrapassa/);
  assert.equal((await q('select mobile_limit from organization_branches where id=$1',[ids.branch]))[0].mobile_limit,2);
  // Direct legacy membership writes are constrained too, not only the new setter.
  const legacy=randomUUID();await q('insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,$2,$3,$4)',[legacy,'legacy@test.invalid',JSON.stringify({georede_role:'operator',georede_active:true}),JSON.stringify({username:'legacy.quota',full_name:'Legacy'})]);
  await assert.rejects(()=>q("insert into organization_members(organization_id,user_id,role,active,branch_id,mobile_allowed,desktop_allowed) values($1,$2,'member',true,$3,true,false)",[ids.org,legacy,branch2]),/atingido/);
  await q('update license_plans set max_mobile_users=3 where id=$1',[ids.plan]);assert.equal((await limits('mobile',4,2,2)).status,409);
  assert.equal((await q('select mobile_limit from organization_branches where id=$1',[foreign]))[0].mobile_limit,9);
  const dashboard=(await request('dashboard')).body;assert.ok(dashboard.office.history.some(h=>h.action==='access_limits_changed'&&h.actor_login==='qa.master'));
  assert.equal((await request('dashboard',{},'admin')).body.access_limits,undefined);
  await q('begin');await q('set local role service_role');assert.ok((await q('select public.georede_access_admin($1,$2::jsonb,$3) r',['dashboard',JSON.stringify({organization_id:ids.org}),ids.master]))[0].r.access_limits);await q('rollback');
 }finally{await s.close();}
});
