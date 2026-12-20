import {test, before, after, beforeEach, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {createHash, generateKeyPairSync, randomUUID, sign} from 'node:crypto';
import {testService} from './test-service.mjs';
import {sessionAdminHandler} from '../functions/georede-access-session-admin/handler.ts';
import {presenceHandler} from '../functions/georede-access-presence/handler.ts';

// Only identity lookup and RPC transport are simulated. Every request passes
// through the real HTTP handlers and the migration in a disposable PostgreSQL.
const origin = 'https://control.test.invalid';
const reason = 'Encerramento solicitado em homologação';
const id = randomUUID;
const sha = data => createHash('sha256').update(data).digest('hex');
let service, q, ids, api, readonly, presence;
let app, office, otherOrg, rpcFailure;

before(async () => {
  service = await testService();
  ({q, ids} = service);
  // The reduced fixture omits authenticated's existing schema USAGE grant
  // and uses a constant auth.jwt(). Give each lease the calling JWT context.
  await service.db.exec(`
    grant usage on schema private to authenticated;
    create or replace function auth.jwt() returns jsonb language sql stable as $$
      select jsonb_build_object('session_id',nullif(current_setting('test.session',true),''))
    $$;`);
  const admin = {
    ...service.admin,
    async rpc(name, args) {
      if (!['georede_presence', 'georede_presence_admin'].includes(name)) {
        return service.admin.rpc(name, args);
      }
      const actor = name === 'georede_presence' ? args.p_user_id : args.p_actor_id;
      const params = [args.p_action, JSON.stringify(args.p_payload), actor, args.p_session_id];
      // Simulate a separate PostgREST call even on SQL exceptions.
      await q('savepoint rpc');
      try {
        await q('set local role service_role');
        const [{value}] = await q(`select public.${name}($1,$2::jsonb,$3,$4) value`, params);
        await q('reset role');
        return {data:value};
      } catch (error) {
        rpcFailure = [error.code,error.message,error.where].filter(Boolean).join(' ');
        await q('rollback to savepoint rpc');
        return {error};
      } finally {
        await q('release savepoint rpc');
      }
    }
  };
  api = sessionAdminHandler(admin, [origin]);
  readonly = sessionAdminHandler(admin, [origin], {readOnly:true});
  presence = presenceHandler(admin);
});
after(async () => service?.close());

function issueToken(sid, user = ids.operator) {
  // getUser in testService accepts only fixture tokens added under ids[key].
  const claims = {session_id:sid, sub:user, jti:id()};
  const token = 'qa.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.qa';
  ids[claims.jti] = user;
  service.tokens[claims.jti] = token;
  return token;
}
async function installation(kind) {
  const sid = id(), device = id(), deviceKey = sha(id());
  const key = generateKeyPairSync('ec', {namedCurve:'P-256'});
  const spki = key.publicKey.export({type:'spki', format:'der'});
  await q('insert into auth.sessions(id,user_id) values($1,$2)', [sid,ids.operator]);
  await q('insert into auth.refresh_tokens(session_id,user_id,token) values($1,$2,$3)', [sid,ids.operator,id()]);
  await q(`insert into public.license_devices(id,organization_id,user_id,device_key,kind,status,display_name)
    values($1,$2,$3,$4,$5,'active',$6)`, [device,ids.org,ids.operator,ids.operator+':'+deviceKey,kind,'Test '+kind]);
  return {
    sid, device, kind, key, fingerprint:sha(spki), token:issueToken(sid),
    challenge:{action:'challenge',kind,device_key:deviceKey,public_key:spki.toString('base64url')},
    version:kind === 'mobile' ? '1.9.160' : '1.27.128'
  };
}
beforeEach(async () => {
  await q('begin');
  otherOrg = id();
  await q("insert into public.organizations(id,slug,legal_name,environment) values($1,'qa-other','Other','test')",[otherOrg]);
  await q('update public.organization_members set desktop_allowed=true where user_id=$1', [ids.operator]);
  app = await installation('mobile');
  office = await installation('desktop');
  await q(`insert into private.access_session_pilot(device_id,organization_id,user_id,kind,branch_id,generation,activated_at,enabled)
    select d.id,d.organization_id,d.user_id,d.kind,m.branch_id,case when d.kind='mobile' then m.mobile_generation else m.desktop_generation end,d.activated_at,true
    from public.license_devices d join public.organization_members m on d.user_id=m.user_id and d.organization_id=m.organization_id
    where d.id in ($1,$2)`,[app.device,office.device]);
});
afterEach(async () => q('rollback'));

async function post(handler, token, body, status = 200) {
  rpcFailure = '';
  const headers = {'content-type':'application/json',apikey:'qa'};
  if (token) headers.authorization = 'Bearer '+token;
  if (handler === api || handler === readonly) headers.origin = origin;
  const res = await handler(new Request(origin, {method:'POST', headers, body:JSON.stringify(body)}));
  const data = await res.json();
  assert.ok([status].flat().includes(res.status),
    `${body.action || 'signed request'} expected HTTP ${status}, got ${res.status} ${JSON.stringify(data)} ${rpcFailure}`);
  return data;
}
const control = (action, args={}, expected=200, token=service.tokens.master, handler=api) =>
  post(handler, token, {action,organization_id:ids.org,...args}, expected);
const list = () => control('list_sessions');
const row = async c => (await list()).sessions.find(x => x.session_id === c.sid);
const history = async c => (await control('session_history', {session_id:c.sid})).events;
const valid = async c => (await q('select public.georede_access_session_valid($1,$2) ok', [ids.operator,c.sid]))[0].ok;
async function challenge(c) {
  const data = await post(presence,c.token,c.challenge);
  assert.ok(data.ok && data.nonce);
  c.nonce = data.nonce;
}
function signed(c, action, events=[], override={}) {
  const fields = {action,session_id:c.sid,nonce:c.nonce,app_version:c.version,events,...override};
  const payload = Buffer.from(JSON.stringify(fields)).toString('base64url');
  const signature = sign('sha256', Buffer.from(payload,'ascii'),
    {key:c.key.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
  return {payload,signature};
}
async function emit(c, action, events=[]) {
  const message = signed(c,action,events);
  const result = await post(presence,c.token,message);
  assert.equal(result.ok,true);
  if (action !== 'close_session') {
    assert.ok(result.nonce);
    assert.notEqual(result.nonce,c.nonce);
    c.nonce = result.nonce;
  }
  return message;
}
async function enroll(c) {
  await challenge(c);
  const pending = await post(presence,c.token,signed(c,'bind_session'),202);
  assert.equal(pending.code,'pending_key');
  const item = (await list()).pending_keys.find(x => x.device_id === c.device);
  assert.equal(item.kind,c.kind);
  assert.equal(item.fingerprint,c.fingerprint);
  return {key_id:item.key_id, fingerprint:item.fingerprint};
}
async function bind(c) {
  await control('approve_session_key',await enroll(c));
  await challenge(c);
  await emit(c,'bind_session');
}

test('native transport rejects invalid messages and distinguishes an Auth outage from logout', async () => {
  await post(presence,null,app.challenge,401);
  await post(presence,'invalid',app.challenge,401);
  await post(presence,issueToken(office.sid,ids.admin),office.challenge,401);
  const badKey = {...app.challenge,public_key:'a'.repeat(122)};
  await post(presence,app.token,badKey,400);
  await post(presence,app.token,{...app.challenge,kind:'unknown'},400);
  await post(presence,app.token,{padding:'a'.repeat(16384)},400);
  const req = new Request(origin,{method:'GET'});
  assert.equal((await presence(req)).status,405);
  const unavailable = presenceHandler({auth:{getUser:async()=>({error:{status:503}})}});
  await post(unavailable,app.token,app.challenge,503);
});

test('browser roles cannot invoke private operations directly, and only Master can inspect sessions', async () => {
  for (const role of ['anon','authenticated']) {
    for (const fn of ['georede_presence','georede_presence_admin']) {
      const [{allowed}] = await q("select has_function_privilege($1,$2,'EXECUTE') allowed",
        [role,`public.${fn}(text,jsonb,uuid,uuid)`]);
      assert.equal(allowed,false);
    }
    for (const tab of ['access_session_devices','access_session_presence','access_session_events',
      'access_session_keys','access_session_challenges','access_session_pilot']) {
      const [{allowed,rls}] = await q(`select has_table_privilege($1,oid,'SELECT,INSERT,UPDATE,DELETE') allowed,
        relrowsecurity rls from pg_class where oid=$2::regclass`,[role,'private.'+tab]);
      assert.equal(allowed,false);
      assert.equal(rls,true);
    }
  }
  await control('list_sessions',{p_actor_id:ids.master,master:true},403,service.tokens.admin);
  await control('list_sessions',{},403,app.token);
  const data = await list();
  assert.equal(data.presence_version,1);
  assert.ok(data.server_time);
  assert.deepEqual((await control('list_sessions',{organization_id:otherOrg})).sessions,[]);
  assert.equal((await list()).sessions.length,0);
});

test('only the owner of an authorized installation may request its association', async () => {
  await post(presence,service.tokens.admin,app.challenge,403);
  await post(presence,app.token,{...app.challenge,kind:'desktop'},403);
  await post(presence,app.token,{...app.challenge,device_key:sha(id())},403);
  await q("update public.license_devices set status='pending' where id=$1",[app.device]);
  await post(presence,app.token,app.challenge,403);
  await q("update public.license_devices set status='revoked' where id=$1",[app.device]);
  await post(presence,app.token,app.challenge,403);
  await q('update public.organization_members set desktop_allowed=false where user_id=$1',[ids.operator]);
  await post(presence,office.token,office.challenge,403);
  assert.deepEqual((await list()).pending_keys,[]);
});

test('expired challenges are refused, nonces are replaced and abusive bursts are throttled', async () => {
  await challenge(app);
  const previous = signed(app,'bind_session');
  await challenge(app);
  await post(presence,app.token,previous,409);
  await q("update private.access_session_challenges set expires_at=now()-interval '1 second' where session_id=$1",[app.sid]);
  await post(presence,app.token,signed(app,'bind_session'),409);
  await q("update private.access_session_challenges set requests=24 where session_id=$1",[app.sid]);
  await post(presence,app.token,app.challenge,429);
  await challenge(office);
  await q("update private.access_session_challenges set window_at=now()-interval '61 seconds' where session_id=$1",[app.sid]);
  await challenge(app);
  assert.deepEqual(await q('select * from private.access_session_keys'),[]);
});

test('a pending key proves possession before review and cannot auto-authorize or forge approval', async () => {
  await challenge(app);
  await post(presence,app.token,signed({...app,key:office.key},'bind_session'),403);
  assert.deepEqual((await list()).pending_keys,[]);
  const key = await enroll(app);
  assert.equal(await row(app),undefined);
  await control('approve_session_key',key,403,service.tokens.admin);
  await control('approve_session_key',key,403,service.tokens.master,readonly);
  await control('approve_session_key',{...key,fingerprint:office.fingerprint},403);
  assert.deepEqual((await control('list_sessions',{organization_id:otherOrg})).pending_keys,[]);
  await control('approve_session_key',{...key,organization_id:otherOrg},403);
  await control('reject_session_key',key);
  assert.deepEqual((await list()).pending_keys,[]);
  assert.equal(await row(app),undefined);
  assert.equal(await valid(app),true);
});

test('one account binds App and Office independently, with no heartbeat counted as user work', async () => {

  await bind(app);
  await bind(office);
  for (const c of [app,office]) {
    const session = await row(c);
    assert.equal(session.application,c.kind);
    assert.equal(session.device_id,c.device);
    assert.equal(session.app_version,c.version);
    assert.equal(session.branch_id,ids.branch);
    assert.equal(session.state,'valid');
    assert.equal(session.presence,'online');
    assert.ok(session.last_heartbeat_at);
    c.token = issueToken(c.sid);
    await emit(c,'heartbeat');
    assert.equal((await row(c)).last_activity_at,session.last_activity_at);
  }
  const dashboard = await list();
  assert.equal(dashboard.sessions.filter(x => x.user_id === ids.operator).length,2);
  assert.deepEqual(dashboard.pending_keys,[]);
  assert.ok(!JSON.stringify(dashboard).includes(app.challenge.public_key));
  assert.equal((await row(app)).offline_valid_until,null);
  assert.equal((await row(office)).offline_valid_until,null);
  await post(presence,app.token,office.challenge,403);
  await post(presence,app.token,{...app.challenge,public_key:office.challenge.public_key},403);
});

test('single-use nonce, session binding and signed event limits are enforced', async () => {
  await bind(app);
  const message = await emit(app,'heartbeat');
  await post(presence,app.token,message,409);
  await post(presence,office.token,signed(app,'heartbeat'),403);
  await post(presence,app.token,signed(app,'heartbeat',[],{session_id:office.sid}),403);
  const event = {id:id(),kind:'point_saved',at:new Date().toISOString(),offline:false};
  await post(presence,app.token,signed(app,'report_activity',Array(26).fill(event)),400);
  await post(presence,app.token,signed(app,'report_activity',[{...event,kind:'fake'}]),400);
  assert.equal(await row(office),undefined);
  assert.equal((await history(app)).filter(e => e.event_type === 'point_saved').length,0);
});

test('offline work is deduplicated and ordered by occurrence, distinctly from receipt and sync', async () => {
  await bind(app);
  const earlier = {id:id(),kind:'point_saved',at:new Date(Date.now()-3600000).toISOString(),offline:true};
  const recent = {id:id(),kind:'project_opened',at:new Date().toISOString(),offline:false};
  await emit(app,'report_activity',[recent]);
  await emit(app,'offline');
  assert.equal((await row(app)).presence,'offline_reported');
  await emit(app,'report_offline_events',[earlier]);
  await emit(app,'report_offline_events',[earlier]);
  const record = await row(app);
  assert.equal(record.presence,'online');
  assert.equal(record.last_activity_kind,recent.kind);
  assert.equal(Date.parse(record.last_offline_activity_at),Date.parse(earlier.at));
  const events = (await history(app)).filter(e => e.event_type === earlier.kind);
  assert.equal(events.length,1);
  assert.equal(Date.parse(events[0].occurred_at),Date.parse(earlier.at));
  assert.ok(Date.parse(events[0].received_at) > Date.parse(events[0].occurred_at));
  await emit(app,'report_activity',[{...recent,id:id(),kind:'sync'}]);
  assert.ok((await row(app)).last_sync_at);
  await control('session_history',{session_id:app.sid,organization_id:otherOrg},403);
});

test('loss of signal does not expire Auth, and expired Auth overrides any recent signal', async () => {
  await bind(app);
  await q("update private.access_session_presence set last_heartbeat_at=now()-interval '181 seconds' where session_id=$1", [app.sid]);
  assert.equal((await row(app)).presence,'no_contact');
  assert.equal((await row(app)).state,'valid');
  assert.equal(await valid(app),true);
  await emit(app,'heartbeat');
  assert.equal((await row(app)).presence,'online');
  await q("update auth.sessions set not_after=now()-interval '1 second' where id=$1",[app.sid]);
  const expired = await row(app);
  assert.equal(expired.state,'expired');
  assert.notEqual(expired.presence,'online');
  await post(presence,app.token,signed(app,'heartbeat'),401);
});

test('a third authorized device cannot participate, even if owned by the pilot operator',async()=>{
 const other=await installation('desktop');
 await post(presence,other.token,other.challenge,403);
 assert.equal(await valid(other),true);
 assert.equal((await list()).sessions.length,0);
 await control('session_history',{session_id:other.sid},403);
 await q("update private.access_session_pilot set enabled=false where device_id=$1",[app.device]);
 await post(presence,app.token,app.challenge,403);
 assert.equal(await valid(app),true);
 assert.deepEqual((await list()).pending_keys,[]);
});
test('the pilot never terminates real sessions and has no administrative write commands', async()=>{
 await bind(app);await bind(office);
 for(const action of ['revoke_device','office_revoke_device','terminate_session','terminate_user_sessions','save_user']){
  await control(action,{session_id:app.sid,reason},403);
 }
 await emit(app,'close_session');
 assert.equal((await row(app)).state,'ended');
 assert.equal(await valid(app),true);
 assert.equal(await valid(office),true);
 assert.equal((await row(office)).presence,'online');
 assert.equal((await row(app)).can_terminate,false);
 assert.equal((await row(app)).can_revoke,false);
 await post(presence,app.token,app.challenge,403);
 assert.equal((await q('select count(*)::int n from auth.refresh_tokens where session_id=$1 and not revoked',[app.sid]))[0].n,1);
});
test('changing generation or reauthorizing a device requires renewed pilot enrollment',async()=>{
 await bind(app); await bind(office);
 await q('update public.organization_members set mobile_generation=mobile_generation+1 where user_id=$1',[ids.operator]);
 assert.equal((await row(app)).state,'revoked');
 await post(presence,app.token,signed(app,'heartbeat'),403);
 assert.equal((await row(office)).presence,'online');
 await q("update public.license_devices set activated_at=now()+interval '5 minutes' where id=$1",[office.device]);
 await post(presence,office.token,office.challenge,403);
 assert.equal(await valid(office),true);
});
test('review blocked after pilot is disabled. Cross origin and invalid scope are rejected',async()=>{
 const proof=await enroll(app);
 await q("update private.access_session_pilot set enabled=false where device_id=$1",[app.device]);
 await control('approve_session_key',proof,403);
 await control('list_sessions',{organization_id:'bad'},400);
 const headers={origin:'https://other.invalid',authorization:'Bearer '+service.tokens.master};
 const request=new Request(origin,{headers,method:'POST',body:'{}'});
 assert.equal((await api(request)).status,403);
 assert.equal((await api(new Request(origin,{headers:{origin},method:'OPTIONS'}))).status,204);
 assert.equal((await presence(request)).status,403);
});
test('history retains seven offline events with their original times and skips duplicates',async()=>{
 await bind(app);const events=Array.from({length:7},(_,i)=>({kind:'point_saved',offline:true,id:id(),at:new Date(Date.now()-(30-i)*1000).toISOString()}));
 await emit(app,'report_offline_events',events);await emit(app,'report_offline_events',events);
 const entries=(await history(app)).filter(x=>x.event_type==='point_saved');
 assert.equal(entries.length,7);
 assert(entries.every(e=>e.offline&&Date.parse(e.occurred_at)<Date.parse(e.received_at)));
 assert.equal(Date.parse((await row(app)).last_activity_at),Date.parse(events.at(-1).at));
 await q('select private.presence_cleanup()');
 assert.equal((await row(app)).state,'valid');
});
