import test from 'node:test';
import assert from 'node:assert/strict';
import {sessionRows,historyIdentity} from '../session-panel.js';

const ts='2026-12-18T20:00:00Z';
const session={
  session_id:'s',user_id:'u',username:'usuario',device_id:'d',application:'mobile',
  device_status:'active',state:'valid',presence:'online',last_heartbeat_at:ts,branch_id:'b'
};
const row=changes=>sessionRows({presence_version:1,server_time:ts,sessions:[{...session,...changes}]})[0];

test('Legacy and unversioned data never match equipment or presence by account',()=>{
 const legacy={sessions:[{...session,last_activity:ts}],devices:[{user_id:'u',id:'d'}]};
 for(const snapshot of [null,legacy]){
   const r=sessionRows(snapshot,legacy)[0];
   assert.equal(r.presence,'unconfirmed');assert.equal(r.bound,false);
   assert.equal(r.application,'unknown');assert.equal(r.activity,Date.parse(ts));
 }
});
test('Only verified recent signals can mark an authorized installation online',()=>{
 assert.equal(row({}).presence,'online');
 for(const changes of [{device_id:null},{session_id:null},{device_status:'pending'},{device_status:'revoked'},
   {application:'free text'},{state:'expired'},{state:'ended'},{state:'revoked'},{last_heartbeat_at:null},
   {last_heartbeat_at:'2026-12-18T19:56:59Z'},{last_heartbeat_at:'2026-12-18T20:00:01Z'}]){
    assert.equal(row(changes).presence,'unconfirmed');
 }
});
test('A valid offline grant does not imply offline operation, online use, or activity',()=>{
 const r=row({presence:'no_contact',offline_valid_until:'2026-12-20T00:00:00Z'});
 assert.equal(r.state,'valid');assert.equal(r.presence,'no_contact');assert.equal(r.activity,0);
 assert.equal(row({presence:'offline_reported'}).presence,'offline_reported');
});
test('Different sessions for one user preserve application, status and timestamps independently',()=>{
 const [a,b]=sessionRows({presence_version:1,server_time:ts,sessions:[session,
   {...session,session_id:'s2',device_id:'d2',application:'desktop',presence:'no_contact',last_activity_at:ts}
 ]});
 assert.equal(a.application,'mobile');assert.equal(a.presence,'online');assert.equal(a.activity,0);
 assert.equal(b.application,'desktop');assert.equal(b.presence,'no_contact');assert.equal(b.activity,Date.parse(ts));
});

test('History distinguishes signed in account, automatic events and explicit administrative actor',()=>{
 const account={username:'equipe.01'};
 for(const event_type of ['point_saved','project_saved','photo_saved','project_opened']){
  assert.equal(historyIdentity({event_type},account),'Conta da sessão · equipe.01');
  assert.equal(historyIdentity({event_type},{}),'Atividade da instalação');
 }
 assert.equal(historyIdentity({event_type:'reconnect'},account),'Evento do sistema');
 assert.equal(historyIdentity({event_type:'key_approved',actor_login:'admin.teste'},account),'Administrador registrado · admin.teste');
 assert.equal(historyIdentity({event_type:'key_approved'},account),'Ação administrativa sem login registrado');
});
test('The 180 second boundary removes the online badge without changing activity or expiring the login',()=>{
 const r=row({last_heartbeat_at:'2026-12-18T19:57:00Z',last_activity_at:'2026-12-18T19:47:00Z'});
 assert.notEqual(r.presence,'online');assert.equal(r.state,'valid');
 assert.equal(r.activity,Date.parse('2026-12-18T19:47:00Z'));
});
