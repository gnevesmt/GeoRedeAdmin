import {randomUUID} from 'node:crypto';
import {database} from './check-schema.mjs';
import {accessHandler} from '../functions/georede-access-v2/handler.ts';
export async function testService(){
 const db=await database();const ids={};for(const k of ['master','admin','operator','org','branch','plan','subscription','master_session','admin_session'])ids[k]=randomUUID();
 const q=async(sql,p=[])=>(await db.query(sql,p)).rows;
 for(const k of ['master','admin','operator'])await q(`insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,$2,$3::jsonb,$4::jsonb)`,[ids[k],`qa.${k}@test.invalid`,JSON.stringify({georede_role:'operator',georede_active:true}),JSON.stringify({username:`qa.${k}`,full_name:`Homologação ${k}`})]);
 await q(`insert into public.platform_admins(user_id) values($1)`,[ids.master]);
 await q(`insert into public.organizations(id,slug,legal_name,trade_name,environment) values($1,'qa-control','Cliente de homologação','Homologação local','test')`,[ids.org]);
 await q(`insert into public.license_plans(id,code,name,environment) values($1,'qa-control','Homologação','test')`,[ids.plan]);
 await q(`insert into public.subscriptions(id,organization_id,plan_id,status,current_period_end,environment) values($1,$2,$3,'active',now()+interval '30 days','test')`,[ids.subscription,ids.org,ids.plan]);
 await q(`insert into public.client_access_rules(organization_id,subscription_id,enabled,offline_hours) values($1,$2,true,24)`,[ids.org,ids.subscription]);
 await q(`select private.access_seed_profiles($1)`,[ids.org]);
 await q(`insert into public.organization_branches(id,organization_id,name,mobile_limit) values($1,$2,'Filial de homologação',10)`,[ids.branch,ids.org]);
 await db.exec(`select set_config('georede.access_v2','on',false)`);
 for(const k of ['admin','operator'])await q(`insert into public.organization_members(organization_id,user_id,role,active,branch_id,mobile_allowed,desktop_allowed,permission_profile_id) select $1,$2,$3,true,$4,$5,$6,id from private.access_permission_profiles where organization_id=$1 and name=$7`,[ids.org,ids[k],k==='admin'?'admin':'member',ids.branch,k==='operator',k==='admin',k==='admin'?'Administrador':'Operador']);
 await q(`insert into public.desktop_admin_branches values($1,$2,$3)`,[ids.org,ids.admin,ids.branch]);
 for(const k of ['master','admin'])await q('insert into auth.sessions(id,user_id) values($1,$2)',[ids[k+'_session'],ids[k]]);
 const tokens=Object.fromEntries(['master','admin'].map(k=>[k,'test.'+Buffer.from(JSON.stringify({session_id:ids[k+'_session'],sub:ids[k]})).toString('base64url')+'.test']));
 const failures={deleteBefore:false,deleteAfter:false,completeAfter:false};
 const admin={auth:{
  getUser:async token=>{const k=Object.keys(tokens).find(k=>tokens[k]===token);return k?{data:{user:{id:ids[k]}}}:{error:{message:'Invalid fixture token'}};},
  admin:{createUser:async fields=>{try{const id=randomUUID();await q('insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,$2,$3::jsonb,$4::jsonb)',[id,fields.email,JSON.stringify(fields.app_metadata),JSON.stringify(fields.user_metadata)]);return {data:{user:{id}}};}catch(error){return {error};}},
   deleteUser:async id=>{if(failures.deleteBefore){failures.deleteBefore=false;return {error:{status:500}};}const exists=await q('select id from auth.users where id=$1',[id]);if(!exists.length)return {error:{status:404,code:'user_not_found'}};try{await q('delete from auth.users where id=$1',[id]);if(failures.deleteAfter){failures.deleteAfter=false;return {error:{status:500}};}return {data:{user:{id}}};}catch(error){return {error};}},
   updateUserById:async()=>({data:{}})
  }
 },rpc:async(name,args)=>{try{
  if(name==='georede_access_session_valid')return {data:(await q('select public.georede_access_session_valid($1,$2) result',[args.p_user_id,args.p_session_id]))[0].result};
  const data=(await q('select public.georede_access_admin($1,$2::jsonb,$3) result',[args.p_action,JSON.stringify(args.p_payload),args.p_actor_id]))[0].result;
  if(args.p_action==='complete_user'&&failures.completeAfter){failures.completeAfter=false;return {error:{code:'XX000',message:'Synthetic lost response'}};}return {data};
 }catch(error){return {error};}},
 from(table){if(!['platform_admins','organizations','license_plans','organization_members'].includes(table))throw Error('Fixture table not allowed');let cols='*',where=[],params=[],sort='';let single=false;
  const b={select(value){cols=value;return b;},eq(key,v){where.push(`"${key}"=$${params.push(v)}`);return b;},not(key,op,v){if(op!=='like')throw Error('Unsupported fixture operation');where.push(`"${key}" not like $${params.push(v)}`);return b;},order(key){sort=` order by "${key}"`;return b;},maybeSingle(){single=true;return b;},single(){single=true;return b;},then(resolve,reject){return q(`select ${cols} from public.${table}${where.length?' where '+where.join(' and '):''}${sort}`,params).then(rows=>({data:single?rows[0]||null:rows})).then(resolve,reject);}};return b;
 }};
 const origin='https://gneves-control.pages.dev';
 const handler=accessHandler(admin,[origin]);
 const request=(body,actor='master',headers={})=>handler(new Request(origin,{method:'POST',headers:{origin,'content-type':'application/json',authorization:'Bearer '+tokens[actor],...headers},body:JSON.stringify(body)}));
 return {db,q,ids,tokens,admin,handler,request,failures,close:()=>db.close()};
}
