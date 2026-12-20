// Native clients only. Authentication and device proof are independent checks.
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', {fatal:true});
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const actions = new Set(['bind_session','heartbeat','report_activity','report_offline_events','close_session','offline']);
const types = new Set(['point_saved','project_opened','sync','project_saved','offline_started','photo_saved']);
function bytes(s:string) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]+$/.test(s)) throw new TypeError();
  const bin = atob(s.replace(/-/g,'+').replace(/_/g,'/'));
  if (btoa(bin).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_') !== s) throw new TypeError();
  return Uint8Array.from(bin, ch => ch.charCodeAt(0));
}
const readJSON = (s:string) => JSON.parse(dec.decode(bytes(s)));
const keyFor = (data:Uint8Array<ArrayBuffer>) =>
  crypto.subtle.importKey('spki',data,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
const reply = (status:number,body:unknown) => new Response(JSON.stringify(body),{
  status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}
});
const error = (status:number,code:string) => reply(status,{ok:false,code});
async function readBody(req:Request) {
  const reader = req.body?.getReader();
  if (!reader || Number(req.headers.get('content-length')) > 16384) return null;
  const buf = new Uint8Array(16384);
  let i=0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    if (chunk.value.length + i > buf.length) { await reader.cancel(); return null; }
    buf.set(chunk.value,i);
    i += chunk.value.length;
  }
  return JSON.parse(dec.decode(buf.subarray(0,i)));
}
function parseEvents(events:any[]) {
  if (!Array.isArray(events) || events.length > 25) throw new TypeError();
  return events.map(e => {
    if (!e || !uuid.test(e.id) || !types.has(e.kind) || typeof e.offline !== 'boolean'
      || typeof e.at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|\+00:00)$/.test(e.at)
      || !Number.isFinite(Date.parse(e.at))) throw new TypeError();
    return {id:e.id,kind:e.kind,at:e.at,offline:e.offline};
  });
}
export function presenceHandler(admin:any) {
  return async (req:Request) => {
    if (req.headers.has('origin')) return error(403,'native_only');
    if (req.method!=='POST') return error(405,'method_not_allowed');
    const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) return error(401,'invalid_session');
    try {
      const auth = await admin.auth.getUser(token);
      if (auth.error?.status >= 500 || auth.error?.status===0) return error(503,'unavailable');
      const user = auth.data?.user?.id;
      if (auth.error || !user) return error(401,'invalid_session');
      let sid;
      try {
        const claims = readJSON(token.split('.')[1]);
        if (claims.sub !== user || !uuid.test(claims.session_id)) throw new Error();
        sid = claims.session_id;
      } catch { return error(401,'invalid_session'); }
      const identity = {p_user_id:user,p_session_id:sid};
      const valid = await admin.rpc('georede_access_session_valid',identity);
      if (valid.error) return error(503,'unavailable');
      if (valid.data !== true) return error(401,'invalid_session');
      const call = async (p_action:string,p_payload:any) => {
        const r=await admin.rpc('georede_presence',{...identity,p_action,p_payload});
        if (r.error) throw r.error;
        return r.data;
      };
      let body;
      try { body=await readBody(req); } catch { return error(400,'bad_request'); }
      if (!body || typeof body!=='object' || Array.isArray(body)) return error(400,'bad_request');
      if (body.action==='challenge') {
        const {kind,device_key,public_key} = body;
        if (!['mobile','desktop'].includes(kind) || typeof device_key!=='string' ||
            device_key.length<16 || device_key.length>256 || typeof public_key!=='string'
            || public_key.length!==122) return error(400,'bad_device');
        let raw;
        try { raw=bytes(public_key); await keyFor(raw); } catch { return error(400,'bad_key'); }
        const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),
          b => b.toString(16).padStart(2,'0')).join('');
        return reply(200,await call('challenge',{kind,device_key,public_key,fingerprint}));
      }
      // The raw wire value is signed. No JSON canonicalization or DER conversion on the server.
      let data,sig,events;
      try {
        data=readJSON(body.payload);
        sig=bytes(body.signature);
        if (!actions.has(data.action) || !uuid.test(data.nonce) || sig.length!==64 ||
          !/^[\w.+() -]{1,40}$/.test(data.app_version) || typeof data.app_version!=='string') throw new TypeError();
        events=parseEvents(data.events ?? []);
        if (data.action==='bind_session' && events.length) throw new TypeError();
      } catch { return error(400,'bad_payload'); }
      if (data.session_id!==sid) return error(403,'wrong_session');
      const proof=await call('proof_key',{nonce:data.nonce});
      const key=await keyFor(bytes(proof.public_key));
      if (!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,sig,enc.encode(body.payload)))
        return error(403,'bad_signature');
      // Consumption checks the nonce again, under a row lock, before any state change.
      const result=await call(data.action,{nonce:data.nonce,app_version:data.app_version,events});
      return reply(result.code==='pending_key'?202:200,result);
    } catch(e:any) {
      switch(e?.code) {
        case '28000': return error(401,'invalid_session');
        case '42501': return error(403,'access_denied');
        case '23505': case '23514': return error(409,'challenge_required');
        case '22023': case '22P02': return error(400,'bad_request');
        case 'P0429': return error(429,'rate_limited');
        default: return error(503,'unavailable');
      }
    }
  };
}
