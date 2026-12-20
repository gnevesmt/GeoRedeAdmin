// Native device proof and review use different endpoints. No user/device management here.
const allowed=new Set(['list_sessions','session_history','approve_session_key','reject_session_key']);
const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const decoder=new TextDecoder('utf-8',{fatal:true});
async function readBody(req:Request){
 const reader=req.body?.getReader();
 if(!reader||Number(req.headers.get('content-length'))>4096)throw Error();
 const b=new Uint8Array(4096);let n=0;
 while(true){
  const part=await reader.read();
  if(part.done)break;
  if(n+part.value.length>b.length){await reader.cancel();throw Error()}
  b.set(part.value,n);n+=part.value.length;
 }
 return JSON.parse(decoder.decode(b.subarray(0,n)));
}
export function sessionAdminHandler(admin:any,allowedOrigins:string[],options:{readOnly?:boolean}={}){
 const origins=new Set(allowedOrigins);
 return async (req:Request)=>{
  const origin=req.headers.get('origin')||'';
  const headers:Record<string,string>={'Cache-Control':'no-store','Vary':'Origin','Content-Type':'application/json; charset=utf-8'};
  const reply=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers});
  const error=(status:number,message:string)=>reply(status,{ok:false,error:message});
  if(!origin||!origins.has(origin))return error(403,'Origem não autorizada.');
  headers['Access-Control-Allow-Origin']=origin;
  headers['Access-Control-Allow-Headers']='authorization,apikey,content-type,x-client-info';
  headers['Access-Control-Allow-Methods']='POST,OPTIONS';
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return error(405,'Método não permitido.');
  const token=req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  if(!token)return error(401,'Sessão ausente.');
  let body;
  try{body=await readBody(req)}catch{return error(400,'Mensagem inválida.')}
  if(!body||!allowed.has(body.action))return error(403,'Ação fora do piloto.');
  const {action,organization_id,session_id,key_id,fingerprint}=body;
  const review=action==='approve_session_key'||action==='reject_session_key';
  if(!uuid.test(organization_id)||(action==='session_history'&&!uuid.test(session_id))||
     (review&&(!uuid.test(key_id)||!/^[0-9a-f]{64}$/.test(fingerprint))))return error(400,'Confira os dados do pedido.');
  if(review&&options.readOnly)return error(403,'Somente consulta.');
  try{
   const auth=await admin.auth.getUser(token);
   if(auth.error?.status>=500||auth.error?.status===0)return error(503,'Serviço temporariamente indisponível.');
   const uid=auth.data?.user?.id;
   if(auth.error||!uid)return error(401,'Sessão inválida.');
   let sid;
   try{
    const claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
    if(claims.sub!==uid||!uuid.test(claims.session_id))throw Error();
    sid=claims.session_id;
   }catch{return error(401,'Sessão inválida.')}
   const r=await admin.rpc('georede_presence_admin',{p_action:action,p_actor_id:uid,p_session_id:sid,
    p_payload:{organization_id,session_id:action==='session_history'?session_id:null,key_id:review?key_id:null,fingerprint:review?fingerprint:null}});
   if(!r.error&&r.data?.ok===true)return reply(200,r.data);
   if(r.error?.code==='42501')return error(403,'Acesso negado ou pedido indisponível. Confira cliente, equipamento e chave.');
   if(['23505','23514'].includes(r.error?.code))return error(409,'Pedido já analisado. Atualize as sessões.');
   return error(503,'Sessões temporariamente indisponíveis.');
  }catch{return error(503,'Serviço temporariamente indisponível.')}
 };
}
