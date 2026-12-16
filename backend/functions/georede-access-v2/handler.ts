import {verifyInstaller} from './office-download.ts';
/* Factory shared by the deployed Edge Function and local HTTP integration tests.
 * Roles are read from the DB; no role or actor supplied by the client is trusted. */
export function accessHandler(admin: any, allowedOrigins: string[], options: {readOnly?: boolean, source?: 'office'|'control'} = {}) {
 const origins = new Set(allowedOrigins);
 return async (req: Request): Promise<Response> => {
  const origin = req.headers.get('origin') || '';
  const headers: Record<string,string> = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin'};
  if (origins.has(origin)) Object.assign(headers, {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'});
  const reply=(body: any,status=200)=>new Response(JSON.stringify(body),{status,headers});
  if (origin && !origins.has(origin)) return reply({error:'Origem não autorizada.'},403);
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers});
  if(req.method!=='POST') return reply({error:'Método não permitido.'},405);
  const token=(req.headers.get('authorization')||'').match(/^Bearer (\S+)$/)?.[1];
  if(!token) return reply({error:'Faça login.'},401);
  try {
   const auth=await admin.auth.getUser(token);
   if(auth.error || !auth.data?.user) return reply({error:'Sessão inválida.'},401);
   let claims: any;
   try {claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));}catch{return reply({error:'Sessão inválida.'},401);}
   if(!claims.session_id) return reply({error:'Sessão não verificável.'},401);
   const check=await admin.rpc('georede_access_session_valid',{p_user_id:auth.data.user.id,p_session_id:claims.session_id});
   if(check.error || check.data!==true) return reply({error:'Sessão revogada ou expirada.'},401);
   const body=await req.json();
   if(!body || typeof body!=='object' || Array.isArray(body)) return reply({error:'Requisição inválida.'},400);
   const actorId=auth.data.user.id;
   if(options.readOnly && !['clients','dashboard','office_catalog'].includes(body.action))return reply({error:'Ambiente de homologação somente para consulta.'},403);
   // Do not accept provenance or actors from the payload. Native legacy requests remain unknown.
   const source=options.source || (origin && origins.has(origin) ? 'control' : null);
   const call=async(action: string,payload: any)=>{
    const r=await admin.rpc('georede_access_admin',{p_action:action,p_payload:{...payload,_source:source},p_actor_id:actorId});
    if(r.error) throw r.error;return r.data;
   };
   if(body.action==='clients') {
    const master=await admin.from('platform_admins').select('user_id').eq('user_id',actorId).maybeSingle();
    if(master.error) throw master.error;
    if(master.data){
     const [orgs,plans]=await Promise.all([admin.from('organizations').select('id,legal_name,trade_name,active').not('slug','like','qa-archived-%').order('legal_name'),admin.from('license_plans').select('id,name').eq('active',true)]);
     if(orgs.error||plans.error) throw orgs.error||plans.error;
     return reply({ok:true,role:'master',clients:orgs.data,plans:plans.data});
    }
    const membership=await admin.from('organization_members').select('organization_id,role,active,desktop_allowed').eq('user_id',actorId).eq('active',true).maybeSingle();
    if(membership.error) throw membership.error;
    if(!membership.data?.desktop_allowed||!['owner','admin'].includes(membership.data?.role))return reply({error:'Administrador Desktop necessário.'},403);
    const org=await admin.from('organizations').select('id,legal_name,trade_name,active').eq('id',membership.data.organization_id).single();
    if(org.error)throw org.error;
    return reply({ok:true,role:'client_admin',clients:[org.data],plans:[]});
   }
   if(body.action==='create_user') {
    const username=String(body.username||'').trim().toLowerCase(),fullName=String(body.full_name||'').trim();
    const password=typeof body.password==='string'?body.password:'';
    if(!/^[a-z0-9._-]{3,60}$/.test(username)||!fullName||fullName.length>120||password.length<8||password.length>512)return reply({error:'Informe nome, login válido e senha de 8 a 512 caracteres.'},400);
    // Internal Auth email is never returned or used as an authorization claim.
    const email=crypto.randomUUID()+'@login.georede.invalid';
    const payload={organization_id:body.organization_id,branch_id:body.branch_id,member_role:body.member_role,mobile_allowed:body.mobile_allowed,desktop_allowed:body.desktop_allowed,permission_profile_id:body.permission_profile_id,username,full_name:fullName,email};
    const reserve=await call('reserve_user',{...payload,...(body.request_id?{request_id:body.request_id}:{}),...(body.recreate_deleted===true?{recreate_deleted:true}:{})});
    if(reserve.status==='completed'&&reserve.user_id)return reply({ok:true,message:'Usuário já cadastrado.',user_id:reserve.user_id});
    const reservation={organization_id:body.organization_id,reservation_id:reserve.reservation_id};
    let state=await call('provision_state',reservation);
    let createdId=state.user_id;
    if(!createdId){
     const creation=await admin.auth.admin.createUser({email:reserve.email||email,password,email_confirm:true,
      user_metadata:{username,full_name:fullName,georede_provision_token:reserve.reservation_id},
      app_metadata:{georede_role:'operator',georede_active:true,access_provision_id:reserve.reservation_id}});
     if(creation.error||!creation.data?.user){
      // A concurrent retry may have created the same reserved Auth identity already.
      state=await call('provision_state',reservation);createdId=state.user_id;
      if(!createdId)throw creation.error||new Error('Cadastro não confirmado; repita a mesma solicitação.');
     }else createdId=creation.data.user.id;
    }
    await call('complete_user',{...reservation,user_id:createdId});
    return reply({ok:true,message:'Usuário cadastrado.',user_id:createdId});
   }
   if(body.action==='delete_user'){
    const target={organization_id:body.organization_id,user_id:body.user_id,request_id:body.request_id,confirm_login:body.confirm_login};
    const operation=await call('prepare_delete',target);
    if(operation.state==='completed')return reply(operation);
    const deleted=await admin.auth.admin.deleteUser(body.user_id,false);
    // Auth user already absent after a response loss: SQL finish independently verifies every operational table.
    if(deleted.error && deleted.error.status!==404 && deleted.error.code!=='user_not_found')
     return reply({error:'Exclusão pendente: a conta foi bloqueada. Repita a mesma solicitação para concluir.',code:'deletion_pending'},409);
    return reply(await call('finish_delete',target));
   }
   if(body.action==='reset_password'){
    const password=typeof body.password==='string'?body.password:'';
    if(password.length<8||password.length>512)return reply({error:'Senha deve conter de 8 a 512 caracteres.'},400);
    const target={organization_id:body.organization_id,user_id:body.user_id};
    await call('authorize_password_reset',target);
    const changed=await admin.auth.admin.updateUserById(body.user_id,{password});
    if(changed.error)throw changed.error;
    await call('password_reset_done',target);
    return reply({ok:true,message:'Senha redefinida.'});
   }
   if(body.action==='save_office_release'){
    await call('office_catalog',{}); // Master authorization before any network request.
    let verified;
    try{verified=await verifyInstaller(body.download_url);}catch(e:any){return reply({error:e.message||'Não foi possível validar o link do instalador.'},400);}
    return reply(await call('save_office_release',{release_id:body.release_id,version:body.version,channel:body.channel,notes:body.notes,...verified}));
   }
   const actions=new Set(['dashboard','office_catalog','set_desktop_access','office_approve_device','office_revoke_device','set_access_limits','create_client','save_branch','set_rules','set_admin_branches','enable_client','set_client_active','save_user','approve_device','revoke_device','save_permission_profile','set_user_state']);
   if(!actions.has(body.action))return reply({error:'Ação inválida.'},400);
   return reply(await call(body.action,body));
  }catch(e: any){
   const status=e?.code==='42501'?403:['23505','23514'].includes(e?.code)?409:e instanceof SyntaxError||e?.code==='22023'?400:500;
   return reply({error:status===500?'Operação não concluída. Consulte o diagnóstico do servidor.':String(e?.message||'Operação recusada.')},status);
  }
 };
}

