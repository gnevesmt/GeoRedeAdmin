-- Platform access is independent of administrative role. Existing access is preserved.
create table private.access_permission_profiles (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 name text not null check(length(btrim(name)) between 1 and 80), level integer not null check(level between 1 and 99),
 permissions jsonb not null default '{}', active boolean not null default true,
 unique(organization_id,id),unique(organization_id,name)
);
alter table private.access_permission_profiles enable row level security;
revoke all on private.access_permission_profiles from public,anon,authenticated;
alter table public.organization_members add column permission_profile_id uuid,
 add constraint member_permission_profile_fk foreign key(organization_id,permission_profile_id) references private.access_permission_profiles(organization_id,id);
alter table private.access_provisions add column mobile_allowed boolean not null default true,
 add column desktop_allowed boolean not null default false, add column permission_profile_id uuid,
 add constraint provision_permission_profile_fk foreign key(organization_id,permission_profile_id) references private.access_permission_profiles(organization_id,id);
update private.access_provisions set mobile_allowed=member_role='member',desktop_allowed=member_role='admin';
create function private.access_seed_profiles(org uuid) returns void language sql set search_path='' as $$
 insert into private.access_permission_profiles(organization_id,name,level,permissions) values
 (org,'Operador',1,'{"users":{"view":false,"edit":false},"branches":{"view":false,"edit":false},"devices":{"view":false,"edit":false},"rules":{"view":false,"edit":false},"profiles":{"view":false,"edit":false}}'),
 (org,'Consulta',2,'{"users":{"view":true,"edit":false},"branches":{"view":true,"edit":false},"devices":{"view":true,"edit":false},"rules":{"view":true,"edit":false},"profiles":{"view":false,"edit":false}}'),
 (org,'Administrador',3,'{"users":{"view":true,"edit":true},"branches":{"view":true,"edit":false},"devices":{"view":true,"edit":true},"rules":{"view":true,"edit":false},"profiles":{"view":false,"edit":false}}')
 on conflict(organization_id,name) do nothing;
$$;
select private.access_seed_profiles(id) from public.organizations;
select set_config('georede.access_v2','on',true);
update public.organization_members m set permission_profile_id=p.id from private.access_permission_profiles p
 where p.organization_id=m.organization_id and p.name=case when m.role='member' then 'Operador' else 'Administrador' end;
create function private.access_permissions(actor uuid,org uuid) returns jsonb language sql stable set search_path='' as $$
 select coalesce((select p.permissions from public.organization_members m join public.profiles u on u.id=m.user_id
 join private.access_permission_profiles p on p.id=m.permission_profile_id and p.organization_id=m.organization_id
 where m.user_id=actor and m.organization_id=org and m.active and u.active and p.active),'{}'::jsonb);
$$;
create function private.access_can(actor uuid,org uuid,area text,editing boolean default false) returns boolean language sql stable set search_path='' as $$
 select private.access_master(actor) or coalesce((private.access_permissions(actor,org)->area->>'view')::boolean,false)
 and (not editing or coalesce((private.access_permissions(actor,org)->area->>'edit')::boolean,false));
$$;
create function private.access_select_profile(org uuid,payload jsonb,member_role text,master boolean,current_profile uuid) returns uuid language plpgsql set search_path='' as $$
declare profile_id uuid;
begin
 if not master and payload ? 'permission_profile_id' and nullif(payload->>'permission_profile_id','')::uuid is distinct from current_profile then
  raise exception 'Somente o Master atribui perfis de permissões.' using errcode='42501';end if;
 if master and payload ? 'permission_profile_id' then profile_id:=nullif(payload->>'permission_profile_id','')::uuid;
 else profile_id:=current_profile;end if;
 if profile_id is null then select id into profile_id from private.access_permission_profiles where organization_id=org and name=case when member_role='member' then 'Operador' else 'Administrador' end;end if;
 if not exists(select 1 from private.access_permission_profiles where id=profile_id and organization_id=org and active) then
  raise exception 'Perfil de permissões inválido ou inativo.' using errcode='22023';end if;
 return profile_id;
end;$$;
CREATE OR REPLACE FUNCTION private.access_admin_base(p_action text, p_payload jsonb, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
 master boolean:=private.access_master(p_actor_id);
 org uuid:=nullif(p_payload->>'organization_id','')::uuid;
 branch uuid:=nullif(p_payload->>'branch_id','')::uuid;
 target uuid:=nullif(p_payload->>'user_id','')::uuid;
 requested_role text:=coalesce(p_payload->>'member_role','member');
 m public.organization_members%rowtype; b public.organization_branches%rowtype;
 r public.client_access_rules%rowtype; d public.license_devices%rowtype; old public.license_devices%rowtype;
 provision private.access_provisions%rowtype; new_id uuid; total integer; lim integer; is_active boolean;
 mobile boolean; desktop boolean; profile_id uuid;
 result jsonb; items jsonb; event text:=p_action; sub uuid; expiry timestamptz;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Backend administrativo obrigatório.' using errcode='42501';end if;
 perform set_config('georede.access_v2','on',true);
 if p_actor_id is null or not exists(select 1 from public.profiles where id=p_actor_id and active) then
  raise exception 'Sessão administrativa inválida.' using errcode='42501'; end if;
 if p_action='create_client' then
  if not master then raise exception 'Somente o Master cadastra clientes.' using errcode='42501'; end if;
  if length(btrim(coalesce(p_payload->>'legal_name','')))=0 then raise exception 'Informe o nome do cliente.' using errcode='22023'; end if;
  expiry:=(p_payload->>'expires_at')::timestamptz;
  if expiry is null or expiry<=now() then raise exception 'Vencimento inválido.' using errcode='22023';end if;
  if not exists(select 1 from public.license_plans where id=(p_payload->>'plan_id')::uuid and active) then raise exception 'Plano inválido.';end if;
  insert into public.organizations(slug,legal_name,trade_name,document,environment)
  values('cliente-'||gen_random_uuid(),p_payload->>'legal_name',coalesce(p_payload->>'trade_name',''),coalesce(p_payload->>'document',''),'test') returning id into org;
  insert into public.subscriptions(organization_id,plan_id,status,billing_cycle,starts_at,current_period_end,environment)
  values(org,(p_payload->>'plan_id')::uuid,'trial','test',now(),expiry,'test') returning id into sub;
  insert into public.client_access_rules(organization_id,subscription_id,enabled) values(org,sub,true);
  result:=jsonb_build_object('organization_id',org);
 else
  if org is null then raise exception 'Cliente obrigatório.' using errcode='22023';end if;
  -- The same lock serializes provisioning, transfers, activation and approval.
  perform 1 from public.organizations where id=org for update;
  if not found then raise exception 'Cliente não encontrado.' using errcode='22023';end if;
  select * into r from public.client_access_rules where organization_id=org;
  if not master and (not private.access_client_valid(org) or not exists(
   select 1 from public.organization_members where organization_id=org and user_id=p_actor_id
    and active and desktop_allowed and role in ('admin','owner'))) then
    raise exception 'Cliente ou administrador sem autorização.' using errcode='42501';end if;
  if p_action='dashboard' then
   return jsonb_build_object('ok',true,'role',case when master then 'master' else 'client_admin' end,
    'organization',(select to_jsonb(o) from public.organizations o where id=org),
    'rules',to_jsonb(r),'license',(select to_jsonb(s) from public.subscriptions s where id=r.subscription_id),
    'branches',coalesce((select jsonb_agg(to_jsonb(q)) from (select b.*,private.access_seats(org,b.id) as used
       from public.organization_branches b where b.organization_id=org and private.access_branch_admin(p_actor_id,org,b.id) order by b.name) q),'[]'),
    'assignments',coalesce((select jsonb_agg(to_jsonb(a)) from public.desktop_admin_branches a where organization_id=org and (master or user_id=p_actor_id)),'[]'),
    'users',coalesce((select jsonb_agg(to_jsonb(q)) from (select m.*,p.username,p.full_name,p.active as profile_active
      from public.organization_members m join public.profiles p on p.id=m.user_id
      where m.organization_id=org and (master or (m.role='member' and private.access_branch_admin(p_actor_id,org,m.branch_id)))) q),'[]'),
    'devices',coalesce((select jsonb_agg(to_jsonb(d)) from public.license_devices d join public.organization_members m on m.user_id=d.user_id and m.organization_id=d.organization_id
      where d.organization_id=org and (master or (d.kind='mobile' and m.role='member' and private.access_branch_admin(p_actor_id,org,m.branch_id)))),'[]'),
    'replacements',coalesce((select jsonb_agg(to_jsonb(c)) from public.mobile_device_replacements c join public.organization_members m on m.user_id=c.user_id and m.organization_id=c.organization_id
      where c.organization_id=org and c.approved_at>now()-make_interval(days=>r.replacement_window_days)
      and (master or private.access_branch_admin(p_actor_id,org,m.branch_id))),'[]'));
  elsif p_action in ('save_branch','set_rules','set_admin_branches','enable_client','set_client_active') then
   if not master then raise exception 'Somente o Master altera filiais, permissões e limites.' using errcode='42501';end if;
   if p_action='save_branch' then
    lim:=(p_payload->>'mobile_limit')::integer;
    if lim is null or lim<0 or lim>10000 then raise exception 'Limite inválido.';end if;
    if branch is null then
     insert into public.organization_branches(organization_id,name,mobile_limit) values(org,p_payload->>'name',lim) returning id into branch;
    else
     if not exists(select 1 from public.organization_branches where id=branch and organization_id=org) then raise exception 'Filial inválida.';end if;
     if lim<private.access_seats(org,branch) then raise exception 'Limite inferior aos operadores e reservas atuais.' using errcode='23514';end if;
     update public.organization_branches set name=p_payload->>'name',mobile_limit=lim,active=coalesce((p_payload->>'active')::boolean,true) where id=branch;
    end if;
    result:=jsonb_build_object('branch_id',branch);
   elsif p_action='set_rules' then
    update public.client_access_rules set offline_hours=coalesce((p_payload->>'offline_hours')::integer,offline_hours),
     replacement_limit=coalesce((p_payload->>'replacement_limit')::integer,replacement_limit),
     replacement_window_days=coalesce((p_payload->>'replacement_window_days')::integer,replacement_window_days) where organization_id=org;
    if p_payload ? 'expires_at' then
     expiry:=(p_payload->>'expires_at')::timestamptz;
     if expiry is null then raise exception 'Vencimento inválido.';end if;
     update public.subscriptions set current_period_end=expiry where id=r.subscription_id and organization_id=org;
    end if;
   elsif p_action='set_client_active' then
    update public.organizations set active=(p_payload->>'active')::boolean where id=org;
   elsif p_action='set_admin_branches' then
    if not exists(select 1 from public.organization_members where organization_id=org and user_id=target and role in ('admin','owner') and desktop_allowed) then raise exception 'Administrador Desktop inválido.';end if;
    if jsonb_typeof(p_payload->'branch_ids')<>'array' then raise exception 'Lista de filiais obrigatória.';end if;
    if exists(select 1 from jsonb_array_elements_text(p_payload->'branch_ids') x where not exists(select 1 from public.organization_branches where id=x.value::uuid and organization_id=org)) then raise exception 'Filial de outro cliente.' using errcode='42501';end if;
    -- Only permissions are replaced; no users, projects or collections are removed.
    delete from public.desktop_admin_branches where organization_id=org and user_id=target;
    insert into public.desktop_admin_branches select org,target,value::uuid from jsonb_array_elements_text(p_payload->'branch_ids') on conflict do nothing;
   else
    if exists(select 1 from public.organization_members m where organization_id=org and active and mobile_allowed and (branch_id is null)) then raise exception 'Mapeie todos os operadores para filiais antes de ativar.';end if;
    update public.client_access_rules set enabled=true where organization_id=org;
   end if;
  elsif p_action='reserve_user' then
   if requested_role not in ('admin','member') or (requested_role='admin' and not master) then raise exception 'Perfil protegido.' using errcode='42501';end if;
   if coalesce(p_payload->>'username','') !~ '^[a-z0-9._-]{3,60}$' or length(btrim(coalesce(p_payload->>'full_name','')))=0 then raise exception 'Login ou nome inválido.' using errcode='22023';end if;
   if exists(select 1 from public.profiles where lower(username)=p_payload->>'username') then raise exception 'Login já cadastrado.' using errcode='23505';end if;
   mobile:=coalesce((p_payload->>'mobile_allowed')::boolean,requested_role='member');
   desktop:=coalesce((p_payload->>'desktop_allowed')::boolean,requested_role='admin');
   if not mobile and not desktop then raise exception 'Selecione Mobile, Desktop ou ambos.' using errcode='22023';end if;
   profile_id:=private.access_select_profile(org,p_payload,requested_role,master,null);
   if mobile or requested_role='member' then
    select * into b from public.organization_branches where id=branch and organization_id=org and active;
    if b.id is null or not private.access_branch_admin(p_actor_id,org,branch) then raise exception 'Filial não autorizada.' using errcode='42501';end if;
    if mobile and private.access_seats(org,branch)>=b.mobile_limit then raise exception 'Limite de operadores da filial atingido.' using errcode='23514';end if;
   else branch:=null;end if;
   update private.access_provisions set status='canceled' where status='reserved' and expires_at<=now();
   delete from private.georede_user_provision_intents where expires_at<=now();
   insert into private.access_provisions(organization_id,actor_id,branch_id,username,email,full_name,member_role,mobile_allowed,desktop_allowed,permission_profile_id)
    values(org,p_actor_id,branch,p_payload->>'username',p_payload->>'email',p_payload->>'full_name',requested_role,mobile,desktop,profile_id) returning * into provision;
   insert into private.georede_user_provision_intents(email,actor_id,organization_id,nonce,expires_at)
    values(lower(provision.email),p_actor_id,org,provision.id::text,provision.expires_at);
   result:=jsonb_build_object('reservation_id',provision.id);
  elsif p_action in ('complete_user','cancel_user') then
   select * into provision from private.access_provisions where id=(p_payload->>'reservation_id')::uuid and organization_id=org and actor_id=p_actor_id for update;
   if provision.id is null or provision.status<>'reserved' then raise exception 'Reserva inválida.';end if;
   delete from private.georede_user_provision_intents where nonce=provision.id::text and actor_id=p_actor_id;
   if p_action='cancel_user' then update private.access_provisions set status='canceled' where id=provision.id;
   else
    if provision.expires_at<=now() then raise exception 'Reserva expirada.';end if;
    if (provision.mobile_allowed or provision.member_role='member') and not private.access_branch_admin(p_actor_id,org,provision.branch_id) then raise exception 'Permissão de filial revogada.' using errcode='42501';end if;
    if not exists(select 1 from auth.users u where u.id=target and lower(u.email)=lower(provision.email) and u.raw_app_meta_data->>'access_provision_id'=provision.id::text) then raise exception 'Identidade não corresponde à reserva.';end if;
    if exists(select 1 from public.organization_members where user_id=target) then raise exception 'Usuário já vinculado.';end if;
    if provision.mobile_allowed and private.access_seats(org,provision.branch_id,null,provision.id)>=(select mobile_limit from public.organization_branches where id=provision.branch_id and active) then raise exception 'Limite da filial atingido.';end if;
    update public.profiles set full_name=provision.full_name,username=provision.username,active=true where id=target;
    insert into public.organization_members(organization_id,user_id,role,active,mobile_allowed,desktop_allowed,branch_id,permission_profile_id)
      values(org,target,provision.member_role,true,provision.mobile_allowed,provision.desktop_allowed,provision.branch_id,provision.permission_profile_id);
    update private.access_provisions set status='completed',user_id=target where id=provision.id;
   end if;
  elsif p_action in ('save_user','authorize_password_reset','password_reset_done') then
   select * into m from public.organization_members where organization_id=org and user_id=target for update;
   if m.user_id is null or exists(select 1 from public.platform_admins where user_id=target) or (target=p_actor_id and p_action='save_user') then raise exception 'Perfil protegido ou usuário inválido.' using errcode='42501';end if;
   if not master and (m.role<>'member' or not private.access_branch_admin(p_actor_id,org,m.branch_id)) then raise exception 'Usuário de filial não autorizada.' using errcode='42501';end if;
   if p_action='save_user' then
    branch:=coalesce(branch,m.branch_id);is_active:=coalesce((p_payload->>'active')::boolean,m.active);
    requested_role:=case when master then coalesce(p_payload->>'member_role',m.role) else m.role end;
    if requested_role not in ('member','admin','owner') or (m.role='owner' and requested_role<>'owner') then raise exception 'Perfil protegido.' using errcode='42501';end if;
    mobile:=coalesce((p_payload->>'mobile_allowed')::boolean,m.mobile_allowed);
    desktop:=coalesce((p_payload->>'desktop_allowed')::boolean,m.desktop_allowed);
    if not mobile and not desktop then raise exception 'Selecione Mobile, Desktop ou ambos.' using errcode='22023';end if;
    profile_id:=private.access_select_profile(org,p_payload,requested_role,master,m.permission_profile_id);
    if mobile or requested_role='member' then
     select * into b from public.organization_branches where id=branch and organization_id=org and active;
     if b.id is null or not private.access_branch_admin(p_actor_id,org,branch) then raise exception 'Filial de destino não autorizada.' using errcode='42501';end if;
     if is_active and mobile and private.access_seats(org,branch,target)>=b.mobile_limit then raise exception 'Limite de operadores da filial atingido.' using errcode='23514';end if;
    end if;
    if p_payload ? 'username' and coalesce(p_payload->>'username','') !~ '^[a-z0-9._-]{3,60}$' then raise exception 'Login inválido.';end if;
    if p_payload ? 'full_name' and length(btrim(coalesce(p_payload->>'full_name','')))=0 then raise exception 'Nome obrigatório.';end if;
    update public.profiles set full_name=coalesce(p_payload->>'full_name',full_name),username=coalesce(p_payload->>'username',username) where id=target;
    update public.organization_members set branch_id=branch,active=is_active,role=requested_role,mobile_allowed=mobile,desktop_allowed=desktop,permission_profile_id=profile_id,
      mobile_generation=mobile_generation+1,desktop_generation=desktop_generation+1 where organization_id=org and user_id=target;
   elsif p_action='password_reset_done' then
    update public.organization_members set mobile_generation=mobile_generation+1,desktop_generation=desktop_generation+1 where organization_id=org and user_id=target;
   end if;
  elsif p_action in ('approve_device','revoke_device') then
   select * into d from public.license_devices where id=(p_payload->>'device_id')::uuid and organization_id=org for update;
   select * into m from public.organization_members where organization_id=org and user_id=d.user_id for update;
   if d.id is null or not m.active or not exists(select 1 from public.profiles where id=d.user_id and active)
     or (d.kind='mobile' and (not m.mobile_allowed or not exists(select 1 from public.organization_branches where id=m.branch_id and active))) or (d.kind='desktop' and not m.desktop_allowed)
     or (not master and (d.kind<>'mobile' or m.role<>'member' or not private.access_branch_admin(p_actor_id,org,m.branch_id))) then
    raise exception 'Dispositivo sem autorização.' using errcode='42501';end if;
   if p_action='revoke_device' then
    update public.license_devices set status='revoked',revoked_at=now(),revocation_reason='admin_revoked' where id=d.id;
   elsif d.status='active' then return jsonb_build_object('ok',true,'message','Dispositivo já autorizado.');
   else
    if not private.access_client_valid(org) then raise exception 'Licença vencida ou bloqueada.';end if;
    if d.kind='mobile' then
     -- Reusing a handset must not bypass the former operator's branch scope.
     if exists(select 1 from public.license_devices other
       join public.organization_members owner on owner.organization_id=other.organization_id and owner.user_id=other.user_id
       where other.organization_id=org and other.kind='mobile' and other.status='active' and other.user_id<>d.user_id
       and regexp_replace(other.device_key,'^[0-9a-f-]{36}:','')=regexp_replace(d.device_key,'^[0-9a-f-]{36}:','')
       and not private.access_branch_admin(p_actor_id,org,owner.branch_id)) then
      raise exception 'Aparelho vinculado a outra filial não autorizada. Solicite o Master.' using errcode='42501';
     end if;
     with displaced as (
      update public.license_devices other set status='revoked',revoked_at=now(),revocation_reason='reassigned_to_operator',replaced_by_device_id=d.id
       where other.organization_id=org and other.kind='mobile' and other.status='active' and other.user_id<>d.user_id
       and regexp_replace(other.device_key,'^[0-9a-f-]{36}:','')=regexp_replace(d.device_key,'^[0-9a-f-]{36}:','')
       returning other.user_id,other.id
     ), audited as (
      insert into public.license_events(organization_id,actor_user_id,event_type,details)
       select org,p_actor_id,'access_v2_device_reassigned',jsonb_build_object('old_user_id',user_id,'old_device_id',id,'new_user_id',d.user_id,'new_device_id',d.id) from displaced
     )
     update public.organization_members set mobile_generation=mobile_generation+1 where organization_id=org and user_id in (select user_id from displaced);
    end if;
    select * into old from public.license_devices where user_id=d.user_id and kind=d.kind and activated_at is not null order by activated_at desc,id limit 1;
    if old.id is not null and old.id<>d.id and d.kind='mobile' then
     select count(*) into total from public.mobile_device_replacements where user_id=d.user_id and approved_at>now()-make_interval(days=>r.replacement_window_days);
     if total>=r.replacement_limit and not master then raise exception 'Limite de substituições atingido. Aprovação exclusiva do Master.' using errcode='42501';end if;
     insert into public.mobile_device_replacements(organization_id,user_id,old_device_id,new_device_id,approved_by,master_override)
       values(org,d.user_id,old.id,d.id,p_actor_id,total>=r.replacement_limit);
    end if;
    update public.license_devices set status='revoked',revoked_at=now(),revocation_reason='replaced_by_new_device',replaced_by_device_id=d.id
      where user_id=d.user_id and kind='mobile' and d.kind='mobile' and status='active' and id<>d.id;
    update public.license_devices set status='active',activated_at=now(),revoked_at=null,approved_by=p_actor_id,replaced_device_id=case when old.id<>d.id then old.id else d.replaced_device_id end,revocation_reason=null where id=d.id;
   end if;
   update public.organization_members set mobile_generation=mobile_generation+case when d.kind='mobile' then 1 else 0 end,
    desktop_generation=desktop_generation+case when d.kind='desktop' then 1 else 0 end where organization_id=org and user_id=d.user_id;
  else raise exception 'Ação desconhecida.' using errcode='22023';end if;
 end if;
 insert into public.license_events(organization_id,actor_user_id,event_type,details)
 values(org,p_actor_id,'access_v2_'||event,jsonb_build_object('user_id',target,'branch_id',branch,'device_id',p_payload->>'device_id','mobile_allowed',mobile,'desktop_allowed',desktop,'permission_profile_id',profile_id));
 return coalesce(result,'{}')||jsonb_build_object('ok',true);
end;
$function$;


CREATE OR REPLACE FUNCTION private.access_lease(p_device_key text, p_kind text, p_display_name text, p_app_version text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 uid uuid:=auth.uid(); m public.organization_members%rowtype; r public.client_access_rules%rowtype;
 s public.subscriptions%rowtype; d public.license_devices%rowtype; until_at timestamptz; generation bigint; storage_key text;
begin
 perform set_config('georede.access_v2','on',true);
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='28000';end if;
 if p_kind not in ('mobile','desktop') or length(p_device_key) not between 16 and 256 then raise exception 'Identificação de aparelho inválida.';end if;
 select om.* into m from public.organization_members om join public.profiles p on p.id=om.user_id where om.user_id=uid and om.active and p.active;
 if m.user_id is null or not private.access_client_valid(m.organization_id) then return jsonb_build_object('allowed',false,'mode','blocked','reason','Cliente, usuário ou licença bloqueada.');end if;
 if (p_kind='mobile' and (not m.mobile_allowed or not exists(select 1 from public.organization_branches where id=m.branch_id and active)))
  or (p_kind='desktop' and (not m.desktop_allowed)) then
  return jsonb_build_object('allowed',false,'mode','product_not_authorized','reason','Perfil sem autorização para este aplicativo.');end if;
 select * into r from public.client_access_rules where organization_id=m.organization_id;
 select * into s from public.subscriptions where id=r.subscription_id;
 -- Keep past ownership records while permitting scoped reassignment of a handset
 -- and separate authorization for Desktop administrators sharing a workstation.
 storage_key:=uid::text||':'||p_device_key;
 select ld.* into d from public.license_devices ld where ld.organization_id=m.organization_id and ld.user_id=uid and ld.kind=p_kind and ld.device_key in (p_device_key,storage_key);
 if d.id is null then
  insert into public.license_devices(organization_id,user_id,device_key,kind,display_name,app_version,status,activated_at)
    values(m.organization_id,uid,storage_key,p_kind,left(p_display_name,180),left(p_app_version,40),
      case when p_kind='desktop' then 'active' else 'pending' end,
      case when p_kind='desktop' then now() else null end)
    on conflict(organization_id,device_key,kind) do nothing returning * into d;
  if d.id is not null and p_kind='desktop' then
   insert into public.license_events(organization_id,actor_user_id,event_type,details)
   values(m.organization_id,uid,'access_v2_desktop_registered',jsonb_build_object('device_id',d.id));
  end if;
 end if;
 if d.id is null or d.status<>'active' then return jsonb_build_object('allowed',false,'mode','device_pending','reason','Aparelho aguardando autorização do administrador.');end if;
 update public.license_devices set last_seen_at=now() where id=d.id;
 until_at:=least(now()+make_interval(hours=>r.offline_hours),s.current_period_end);
 generation:=case when p_kind='mobile' then m.mobile_generation else m.desktop_generation end;
 return jsonb_build_object('allowed',true,'customer_allowed',true,'mode','active','reason','Acesso autorizado.',
  'user_id',uid,'organization_id',m.organization_id,'branch_id',m.branch_id,'device_id',d.id,'device_key',p_device_key,'device_kind',p_kind,
  'access_generation',generation,'server_time',now(),'offline_valid_until',until_at,'current_period_end',s.current_period_end,
  'offline_hours',r.offline_hours,'member_role',m.role,
  'username',(select username from public.profiles where id=uid),
  'full_name',(select full_name from public.profiles where id=uid),
  'organization_name',(select legal_name from public.organizations where id=m.organization_id),
  'subscription_id',s.id,'panel_permissions',private.access_permissions(uid,m.organization_id),'permission_profile_id',m.permission_profile_id);
end;
$function$;


CREATE OR REPLACE FUNCTION private.access_seats(org uuid, branch uuid, exclude_user uuid DEFAULT NULL::uuid, exclude_reservation uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select (select count(*) from public.organization_members m where m.organization_id=org and m.branch_id=branch
 and m.active and m.mobile_allowed and (exclude_user is null or m.user_id<>exclude_user))::integer
 + (select count(*) from private.access_provisions p where p.organization_id=org and p.branch_id=branch and p.mobile_allowed
 and p.status='reserved' and p.expires_at>now() and (exclude_reservation is null or p.id<>exclude_reservation))::integer
$function$;



create or replace function private.access_admin(p_action text,p_payload jsonb,p_actor_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid:=nullif(p_payload->>'organization_id','')::uuid; master boolean:=private.access_master(p_actor_id);
 area text; result jsonb; profile_id uuid; permissions jsonb; entry jsonb; key text; profile_name text; profile_level integer;
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null or not exists(select 1 from public.profiles where id=p_actor_id and active) then
  raise exception 'Backend administrativo obrigatório.' using errcode='42501';end if;
 if org is not null then perform 1 from public.organizations where id=org for update;end if;
 area:=case when p_action in ('reserve_user','complete_user','cancel_user','save_user','authorize_password_reset','password_reset_done') then 'users'
 when p_action in ('approve_device','revoke_device') then 'devices'
 when p_action in ('save_branch','set_admin_branches') then 'branches'
 when p_action in ('set_rules','enable_client','set_client_active') then 'rules' end;
 if area is not null and not private.access_can(p_actor_id,org,area,true) then
  raise exception 'Seu perfil não permite editar esta área.' using errcode='42501';end if;
 if p_action='save_permission_profile' then
  if not master then raise exception 'Somente o Master configura perfis e permissões.' using errcode='42501';end if;
  if org is null or not exists(select 1 from public.organizations where id=org) then raise exception 'Cliente inválido.' using errcode='22023';end if;
  profile_id:=nullif(p_payload->>'profile_id','')::uuid;
  profile_name:=btrim(p_payload->>'name');profile_level:=(p_payload->>'level')::integer;permissions:=p_payload->'permissions';
  if profile_name is null or length(profile_name) not between 1 and 80 or profile_level is null or profile_level not between 1 and 99
    or permissions is null or jsonb_typeof(permissions)<>'object' then raise exception 'Nome, nível e permissões obrigatórios.' using errcode='22023';end if;
  if exists(select 1 from jsonb_object_keys(permissions) k where k not in ('users','branches','devices','rules','profiles')) then raise exception 'Área inválida.' using errcode='22023';end if;
  foreach key in array array['users','branches','devices','rules','profiles'] loop
   entry:=permissions->key;
   if entry is null or jsonb_typeof(entry->'view') is distinct from 'boolean' or jsonb_typeof(entry->'edit') is distinct from 'boolean'
     or ((entry->>'edit')::boolean and not (entry->>'view')::boolean) then raise exception 'Editar exige permissão de acesso.' using errcode='22023';end if;
   -- Central license, branch limits and profile definitions remain Master-only.
   if key in ('branches','rules','profiles') and (entry->>'edit')::boolean then raise exception 'Esta edição é exclusiva do Master.' using errcode='42501';end if;
  end loop;
  if profile_id is null then
   insert into private.access_permission_profiles(organization_id,name,level,permissions) values(org,profile_name,profile_level,permissions) returning id into profile_id;
  else
   update private.access_permission_profiles set name=profile_name,level=profile_level,permissions=permissions where id=profile_id and organization_id=org;
   if not found then raise exception 'Perfil de outro cliente ou inexistente.' using errcode='42501';end if;
   perform set_config('georede.access_v2','on',true);
   update public.organization_members set mobile_generation=mobile_generation+1,desktop_generation=desktop_generation+1
    where organization_id=org and permission_profile_id=profile_id;
  end if;
  insert into public.license_events(organization_id,actor_user_id,event_type,details) values(org,p_actor_id,'access_permission_profile_saved',jsonb_build_object('profile_id',profile_id,'name',profile_name,'level',profile_level,'permissions',permissions));
  return jsonb_build_object('ok',true,'profile_id',profile_id);
 end if;
 result:=private.access_admin_base(p_action,p_payload,p_actor_id);
 if p_action='create_client' then perform private.access_seed_profiles((result->>'organization_id')::uuid);end if;
 if p_action='dashboard' then
  result:=result||jsonb_build_object('permissions',private.access_permissions(p_actor_id,org),
    'permission_profiles',coalesce((select jsonb_agg(to_jsonb(p) order by level,name) from private.access_permission_profiles p where p.organization_id=org and (master or private.access_can(p_actor_id,org,'profiles',false))),'[]'::jsonb));
  if not private.access_can(p_actor_id,org,'users',false) then result:=result||'{"users":[],"assignments":[]}';end if;
  if not private.access_can(p_actor_id,org,'devices',false) then result:=result||'{"devices":[],"replacements":[]}';end if;
  -- Branch names are required to edit scoped users and devices. Full branch administration is separately gated.
  if not private.access_can(p_actor_id,org,'branches',false) and not private.access_can(p_actor_id,org,'users',false) and not private.access_can(p_actor_id,org,'devices',false) then result:=result||'{"branches":[]}';end if;
  if not private.access_can(p_actor_id,org,'rules',false) then result:=result||'{"rules":{},"license":{}}';end if;
 end if;
 return result;
end;$$;
revoke all on function private.access_admin_base(text,jsonb,uuid),private.access_seed_profiles(uuid),private.access_permissions(uuid,uuid),private.access_can(uuid,uuid,text,boolean),private.access_select_profile(uuid,jsonb,text,boolean,uuid) from public,anon,authenticated;
