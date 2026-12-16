import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {database} from './check-schema.mjs';
let db;const master=randomUUID(),other=randomUUID(),session=randomUUID(),otherSession=randomUUID();
const q=async(sql,params=[])=>(await db.query(sql,params)).rows;
async function asUser(actor,sid,sql='select public.gneves_server_overview() value'){
 await q("select set_config('request.jwt.claim.sub',$1,false),set_config('test.session',$2,false)",[actor||'',sid||'']);
 await db.exec('set role authenticated');try{return await q(sql);}finally{await db.exec('reset role');}
}
before(async()=>{
 db=await database();
 await db.exec(`create or replace function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('session_id',nullif(current_setting('test.session',true),''))$$;
 create schema storage; create table storage.buckets(id text primary key, public boolean);
 create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,metadata jsonb);
 insert into storage.buckets values('project-photos',false),('updates',true),('empty',false);
 insert into storage.objects(bucket_id,metadata) values('project-photos','{"size":1000}'),('project-photos','{"size":3000}'),('updates','{"size":6000}'),('updates','{"size":"invalid"}');`);
 for(const [id,name] of [[master,'monitor.master'],[other,'monitor.other']])await q(`insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data) values($1,$2,$3::jsonb,'{"georede_role":"operator","georede_active":true}')`,[id,name+'@test.invalid',JSON.stringify({username:name})]);
 await q('update public.profiles set active=true where id in ($1,$2)',[master,other]);
 await q('insert into public.platform_admins(user_id) values($1)',[master]);
 await q('insert into auth.sessions(id,user_id) values($1,$2),($3,$4)',[session,master,otherSession,other]);
 await q('insert into public.projects(external_id,created_by,updated_by) values($1,$2,$2)',[randomUUID(),master]);
 await q('insert into public.projects(external_id,created_by,updated_by,deleted_at) values($1,$2,$2,now())',[randomUUID(),master]);
});
after(async()=>{await db?.close();});
test('anonymous and non-Master are denied even if they know the RPC name',async()=>{
 await db.exec('set role anon');try{await assert.rejects(()=>q('select public.gneves_server_overview()'),/permission denied/);}finally{await db.exec('reset role');}
 await assert.rejects(()=>asUser(other,otherSession),/exclusivo do Master/);
 await assert.rejects(()=>asUser(null,session),/exclusivo do Master/);
});
test('active Master receives exact storage aggregates, active-only counts and explicit unknown statuses',async()=>{
 const r=(await asUser(master,session))[0].value;assert.equal(r.scope,'platform');assert.equal(r.counts.projects,1);assert.equal(r.buckets.find(b=>b.id==='project-photos').bytes,4000);assert.equal(r.buckets.find(b=>b.id==='empty').files,0);assert.equal(r.buckets.reduce((n,b)=>n+b.bytes,0),10000);assert.equal(r.backup_status,'not_monitored');assert.deepEqual(r.history,[]);
});
test('collector is inaccessible to users, and reading never writes history',async()=>{
 await assert.rejects(()=>asUser(master,session,'select private.capture_control_server_snapshot()'),/permission denied/);
 await assert.rejects(()=>asUser(master,session,'select * from private.control_server_snapshots'),/permission denied/);
 await asUser(master,session);assert.equal(Number((await q('select count(*) n from private.control_server_snapshots'))[0].n),0);
});
test('scheduler samples without a login; repeated daily samples update one entry; old entries expire',async()=>{
 await q("insert into private.control_server_snapshots values(current_date-100,now(),0,0,'{}','[]')");
 await q('select private.capture_control_server_snapshot()');await q('select private.capture_control_server_snapshot()');
 const rows=await q('select * from private.control_server_snapshots');assert.equal(rows.length,1);assert.equal(Number(rows[0].bytes),10000);assert.equal(Number(rows[0].files),4);
 const r=(await asUser(master,session))[0].value;assert.equal(r.history.length,1);
});
test('expired or missing sessions and disabled Master are denied',async()=>{
 await assert.rejects(()=>asUser(master,otherSession),/Sessão revogada/);
 await assert.rejects(()=>asUser(master,null),/Sessão revogada/);
 await q("update auth.sessions set not_after=now()-interval '1 second' where id=$1",[session]);await assert.rejects(()=>asUser(master,session),/Sessão revogada/);
 await q('update auth.sessions set not_after=null where id=$1',[session]);await q('update public.profiles set active=false where id=$1',[master]);await assert.rejects(()=>asUser(master,session),/exclusivo do Master/);
});
