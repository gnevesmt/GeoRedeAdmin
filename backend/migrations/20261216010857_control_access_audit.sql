-- Review/homologation only. Not applied to the hosted project.
-- Run after access_profiles.sql and device_platform_guard.sql against the verified schema.
begin;
create table private.access_identity_refs(id uuid primary key);
insert into private.access_identity_refs select id from auth.users;
create function private.access_keep_identity() returns trigger language plpgsql security definer set search_path='' as $$begin
 if exists(select 1 from private.access_deletions where user_id=new.id) then
  raise exception 'Identidade excluída; crie uma nova conta.' using errcode='23505';end if;
 insert into private.access_identity_refs values(new.id) on conflict do nothing;return new;end;$$;
-- Historical author IDs stay unchanged, with no operational account retained.
-- Explicitly move ONLY historical references. Projects, points and photos are never updated or deleted.
do $$declare r record;begin
 for r in select * from (values
 ('public.projects','projects_created_by_fkey','created_by'),('public.projects','projects_updated_by_fkey','updated_by'),
 ('public.points','points_created_by_fkey','created_by'),('public.points','points_updated_by_fkey','updated_by'),
 ('public.photos','photos_created_by_fkey','created_by'),('public.photos','photos_updated_by_fkey','updated_by'),
 ('public.project_members','project_members_created_by_fkey','created_by'),('public.change_log','change_log_changed_by_fkey','changed_by'),
 ('public.sync_conflicts','sync_conflicts_detected_by_fkey','detected_by'),('public.sync_conflicts','sync_conflicts_resolved_by_fkey','resolved_by'),
 ('public.license_devices','license_devices_approved_by_fkey','approved_by'),
 ('public.license_events','license_events_actor_user_id_fkey','actor_user_id'),
 ('public.mobile_device_replacements','mobile_device_replacements_approved_by_fkey','approved_by'),
 ('private.access_provisions','access_provisions_actor_id_fkey','actor_id')) as t(tbl,fk,col)
 loop
  execute format('alter table %s drop constraint %I',r.tbl,r.fk);
  execute format('alter table %s add constraint %I foreign key (%I) references private.access_identity_refs(id)',r.tbl,r.fk,r.col);
 end loop;
end;$$;
-- A deleted user's devices must not delete the surviving user's replacement history.
alter table public.mobile_device_replacements alter column old_device_id drop not null;
alter table public.mobile_device_replacements alter column new_device_id drop not null;
alter table public.mobile_device_replacements drop constraint mobile_device_replacements_old_device_id_fkey;
alter table public.mobile_device_replacements drop constraint mobile_device_replacements_new_device_id_fkey;
alter table public.mobile_device_replacements add foreign key(old_device_id) references public.license_devices(id) on delete set null;
alter table public.mobile_device_replacements add foreign key(new_device_id) references public.license_devices(id) on delete set null;

create table private.access_account_origins(
 user_id uuid primary key, creator_id uuid, creator_login text, source text check(source in ('control','office')),
 created_at timestamptz not null default now()
);
create table private.access_device_history(
 id bigint generated always as identity primary key, organization_id uuid not null, device_id uuid not null,
 user_id uuid not null, status text not null, actor_id uuid, actor_login text, source text,
 occurred_at timestamptz not null default now()
);
create index on private.access_device_history(organization_id,device_id,id desc);
create table private.access_deletions(
 user_id uuid primary key, organization_id uuid not null, username text not null,
 request_id uuid not null unique, actor_id uuid not null, actor_login text not null,
 source text check(source in ('control','office')), requested_at timestamptz not null default now(),
 deleted_at timestamptz, state text not null default 'pending' check(state in ('pending','completed'))
);
create table private.access_deleted_requests(
 organization_id uuid not null, actor_id uuid not null, request_id uuid not null, user_id uuid not null,
 primary key(organization_id,actor_id,request_id)
);
alter table private.access_provisions add column request_id uuid;
alter table private.access_provisions add column request_payload jsonb;
alter table private.access_provisions add column creation_source text check(creation_source in ('control','office'));
create unique index access_request_once on private.access_provisions(organization_id,actor_id,request_id) where request_id is not null;
create unique index access_reserved_login on private.access_provisions(lower(username)) where status='reserved';
-- No inference of historical creators or source; existing records intentionally remain unknown.
create function private.access_record_creation() returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid:=nullif(current_setting('gneves.actor',true),'')::uuid;begin
 if exists(select 1 from private.access_deletions where user_id=new.user_id) then
  raise exception 'Identidade excluída não pode ser recriada.' using errcode='23505';end if;
 insert into private.access_account_origins(user_id,creator_id,creator_login,source)
 values(new.user_id,actor,(select username from public.profiles where id=actor),nullif(current_setting('gneves.source',true),''))
 on conflict do nothing;return new;end;$$;
create trigger access_record_creation after insert on public.organization_members for each row execute function private.access_record_creation();
create trigger access_keep_identity before insert on auth.users for each row execute function private.access_keep_identity();
create function private.access_record_device() returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid:=nullif(current_setting('gneves.actor',true),'')::uuid;begin
 if tg_op='UPDATE' and new.status is not distinct from old.status then return new;end if;
 insert into private.access_device_history(organization_id,device_id,user_id,status,actor_id,actor_login,source)
 values(new.organization_id,new.id,new.user_id,new.status,actor,(select username from public.profiles where id=actor),nullif(current_setting('gneves.source',true),''));
 return new;end;$$;
create trigger access_record_device after insert or update of status on public.license_devices for each row execute function private.access_record_device();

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
      where m.organization_id=org and (master or (m.role in ('member','admin') and private.access_branch_admin(p_actor_id,org,m.branch_id)))) q),'[]'),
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
   if requested_role not in ('admin','member') then raise exception 'Perfil protegido.' using errcode='42501';end if;
   if coalesce(p_payload->>'username','') !~ '^[a-z0-9._-]{3,60}$' or length(btrim(coalesce(p_payload->>'full_name','')))=0 then raise exception 'Login ou nome inválido.' using errcode='22023';end if;
   if exists(select 1 from public.profiles where lower(username)=p_payload->>'username') then raise exception 'Login já cadastrado.' using errcode='23505';end if;
   mobile:=coalesce((p_payload->>'mobile_allowed')::boolean,requested_role='member');
   desktop:=coalesce((p_payload->>'desktop_allowed')::boolean,requested_role='admin');
   if not mobile and not desktop then raise exception 'Selecione Mobile, Desktop ou ambos.' using errcode='22023';end if;
   profile_id:=private.access_select_profile(org,p_payload,requested_role,master,null);
   if mobile or requested_role='member' or not master then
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
    if provision.member_role='admin' and provision.branch_id is not null then
     insert into public.desktop_admin_branches(organization_id,user_id,branch_id)
     values(org,target,provision.branch_id) on conflict do nothing;
    end if;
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
    if mobile or requested_role='member' or not master then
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


-- Keep the existing permission matrix, legacy action behavior and public RPC signature.
alter function private.access_admin(text,jsonb,uuid) rename to access_admin_before_audit;
create function private.access_admin(p_action text,p_payload jsonb,p_actor_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 org uuid:=nullif(p_payload->>'organization_id','')::uuid;
 target uuid:=nullif(p_payload->>'user_id','')::uuid;
 request_key uuid:=nullif(p_payload->>'request_id','')::uuid;
 master boolean:=private.access_master(p_actor_id);
 m public.organization_members%rowtype; provision private.access_provisions%rowtype;
 deletion private.access_deletions%rowtype; result jsonb; item jsonb; enriched jsonb; snapshot jsonb;
 source text:=case when p_payload->>'_source' in ('control','office') then p_payload->>'_source' end;
 actor_login text; state_active boolean;
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null then
  raise exception 'Backend administrativo obrigatório.' using errcode='42501';end if;
 select username into actor_login from public.profiles where id=p_actor_id and active;
 if actor_login is null then raise exception 'Sessão inválida.' using errcode='42501';end if;
 perform set_config('georede.access_v2','on',true);
 perform set_config('gneves.actor',p_actor_id::text,true);
 perform set_config('gneves.source',coalesce(source,''),true);
 if org is not null then
  perform 1 from public.organizations where id=org for update;
  if not found then raise exception 'Cliente inválido.' using errcode='22023';end if;
 end if;
 if p_action in ('reserve_user','provision_state','prepare_delete','finish_delete','set_user_state') then
  if org is null or not private.access_can(p_actor_id,org,'users',true) or
   (not master and (not private.access_client_valid(org) or not exists(select 1 from public.organization_members
    where user_id=p_actor_id and organization_id=org and active and desktop_allowed and role in ('admin','owner')))) then
   raise exception 'Sem permissão para administrar este cliente.' using errcode='42501';end if;
 end if;
 if p_action='reserve_user' then
  if request_key is not null and exists(select 1 from private.access_deleted_requests
   where organization_id=org and actor_id=p_actor_id and request_id=request_key) then
   raise exception 'Cadastro excluído; repetição antiga recusada.' using errcode='23505';end if;
  if exists(select 1 from private.access_deletions where username=p_payload->>'username')
   and (request_key is null or coalesce((p_payload->>'recreate_deleted')::boolean,false) is not true) then
   raise exception 'Login já pertenceu a conta excluída. Confirme a criação de nova identidade.' using errcode='23505';end if;
  -- A reservation contains the complete canonical request except the password; never persist credentials.
  snapshot:=p_payload-array['email','_source','request_id'];
  if request_key is not null then
   select * into provision from private.access_provisions
    where organization_id=org and actor_id=p_actor_id and request_id=request_key for update;
   if provision.id is not null then
    if provision.request_payload is distinct from snapshot then raise exception 'Chave de repetição usada com outro cadastro.' using errcode='23505';end if;
    if provision.status='completed' and exists(select 1 from private.access_deletions where user_id=provision.user_id) then
     raise exception 'Conta excluída; inicie um novo cadastro.' using errcode='23505';end if;
    if provision.status='completed' or (provision.status='reserved' and provision.expires_at>now()) then
     return jsonb_build_object('ok',true,'reservation_id',provision.id,'email',provision.email,'user_id',provision.user_id,'status',provision.status);end if;
    raise exception 'Cadastro anterior expirado ou cancelado; inicie nova solicitação.' using errcode='23514';
   end if;
  end if;
  update private.access_provisions set status='canceled' where status='reserved' and expires_at<=now();
  result:=private.access_admin_before_audit(p_action,p_payload,p_actor_id);
  update private.access_provisions set request_id=request_key,request_payload=snapshot,creation_source=source
   where id=(result->>'reservation_id')::uuid returning * into provision;
  return result||jsonb_build_object('email',provision.email,'status',provision.status);
 elsif p_action='provision_state' then
  select * into provision from private.access_provisions where id=(p_payload->>'reservation_id')::uuid
   and organization_id=org and actor_id=p_actor_id;
  if provision.id is null then raise exception 'Reserva inválida.' using errcode='42501';end if;
  return jsonb_build_object('ok',true,'status',provision.status,'user_id',coalesce(provision.user_id,
   (select id from auth.users where lower(email)=lower(provision.email) and raw_app_meta_data->>'access_provision_id'=provision.id::text)));
 elsif p_action='complete_user' then
  select * into provision from private.access_provisions where id=(p_payload->>'reservation_id')::uuid
   and organization_id=org and actor_id=p_actor_id for update;
  if provision.id is not null and provision.status='completed' and provision.user_id=target then
   return jsonb_build_object('ok',true,'user_id',target);end if;
  perform set_config('gneves.source',coalesce(provision.creation_source,''),true);
 elsif p_action in ('prepare_delete','finish_delete') then
  select * into deletion from private.access_deletions where user_id=target for update;
  if deletion.user_id is not null then
   if deletion.organization_id<>org or (not master and deletion.actor_id<>p_actor_id) then
    raise exception 'Exclusão fora do escopo autorizado.' using errcode='42501';end if;
   if deletion.state='completed' then return jsonb_build_object('ok',true,'state','completed','user_id',target);end if;
   if p_action='prepare_delete' and not exists(select 1 from auth.users where id=target) then
    if p_payload->>'confirm_login' is distinct from deletion.username then
     raise exception 'Confirme o login da conta antes de excluir.' using errcode='22023';end if;
    return jsonb_build_object('ok',true,'state','pending','user_id',target);
   end if;
  end if;
  if p_action='finish_delete' then
   if deletion.user_id is null or exists(select 1 from auth.users where id=target)
    or exists(select 1 from public.profiles where id=target)
    or exists(select 1 from public.organization_members where user_id=target) then
    raise exception 'Exclusão ainda não confirmada na autenticação e nos cadastros.' using errcode='23514';end if;
   update private.access_deletions set state='completed',deleted_at=now() where user_id=target;
   delete from private.access_account_origins where user_id=target;
   delete from private.access_device_history where user_id=target;
   return jsonb_build_object('ok',true,'state','completed','user_id',target);
  end if;
  select * into m from public.organization_members where organization_id=org and user_id=target for update;
  if m.user_id is null or target=p_actor_id or m.role='owner' or exists(select 1 from public.platform_admins where user_id=target)
   or (not master and (m.role<>'member' or not private.access_branch_admin(p_actor_id,org,m.branch_id))) then
   raise exception 'Conta protegida ou fora das filiais autorizadas.' using errcode='42501';end if;
  if p_payload->>'confirm_login' is distinct from (select username from public.profiles where id=target) or request_key is null then
   raise exception 'Confirme o login da conta antes de excluir.' using errcode='22023';end if;
  if deletion.user_id is null then
   insert into private.access_deletions(user_id,organization_id,username,request_id,actor_id,actor_login,source)
   select target,org,username,request_key,p_actor_id,actor_login,source from public.profiles where id=target;
  end if;
  -- Prepared operation is recoverable: block access before deleting Auth; return no success yet.
  update public.organization_members set active=false,mobile_generation=mobile_generation+1,desktop_generation=desktop_generation+1 where user_id=target;
  update public.profiles set active=false where id=target;
  delete from auth.sessions where user_id=target;
  delete from public.desktop_admin_branches where user_id=target;
  delete from public.mobile_device_replacements where user_id=target;
  delete from private.georede_user_provision_intents where email in (select email from private.access_provisions where user_id=target);
  insert into private.access_deleted_requests(organization_id,actor_id,request_id,user_id)
   select organization_id,actor_id,request_id,user_id from private.access_provisions where user_id=target and request_id is not null on conflict do nothing;
  delete from private.access_provisions where user_id=target;
  return jsonb_build_object('ok',true,'state','pending','user_id',target);
 elsif p_action='set_user_state' then
  if jsonb_typeof(p_payload->'active') is distinct from 'boolean' then raise exception 'Situação obrigatória.' using errcode='22023';end if;
  if exists(select 1 from private.access_deletions where user_id=target) then raise exception 'Conta em exclusão não pode ser reativada.' using errcode='23514';end if;
  result:=private.access_admin_before_audit('save_user',jsonb_build_object('organization_id',org,'user_id',target,'active',p_payload->'active'),p_actor_id);
  update public.profiles set active=(p_payload->>'active')::boolean where id=target;
  if not (p_payload->>'active')::boolean then delete from auth.sessions where user_id=target;end if;
  return result;
 end if;
 if p_action='save_user' and exists(select 1 from private.access_deletions where user_id=target) then
  raise exception 'Conta em exclusão não pode ser alterada.' using errcode='23514';end if;
 result:=private.access_admin_before_audit(p_action,p_payload,p_actor_id);
 if p_action='save_user' then
  select active into state_active from public.organization_members where user_id=target and organization_id=org;
  update public.profiles set active=state_active where id=target;
  if not state_active then delete from auth.sessions where user_id=target;end if;
 end if;
 if p_action='dashboard' then
  enriched:='[]'::jsonb;
  for item in select value from jsonb_array_elements(result->'users') loop
   enriched:=enriched||jsonb_build_array(item||coalesce((select jsonb_build_object(
    'creator_id',a.creator_id,'creator_login',a.creator_login,'creation_source',a.source,
    'created_at',coalesce(a.created_at,p.created_at),'deletion_pending',exists(select 1 from private.access_deletions e where e.user_id=p.id))
    from public.profiles p left join private.access_account_origins a on a.user_id=p.id where p.id=(item->>'user_id')::uuid),'{}'));
  end loop;
  result:=result||jsonb_build_object('users',enriched);
  enriched:='[]'::jsonb;
  for item in select value from jsonb_array_elements(result->'devices') loop
   enriched:=enriched||jsonb_build_array(item||jsonb_build_object(
    'approved_login',coalesce((select h.actor_login from private.access_device_history h where h.device_id=(item->>'id')::uuid and h.status='active' order by h.id desc limit 1),
      (select p.username from public.profiles p where p.id=(item->>'approved_by')::uuid)),
    'revoked_login',(select h.actor_login from private.access_device_history h where h.device_id=(item->>'id')::uuid and h.status='revoked' order by h.id desc limit 1),
    'device_history',coalesce((select jsonb_agg(to_jsonb(h) order by h.id desc) from private.access_device_history h where h.device_id=(item->>'id')::uuid),'[]'::jsonb),
    'presence','unconfirmed'));
  end loop;
  result:=result||jsonb_build_object('devices',enriched,'access_audit_version',1,
   'sessions',case when master then coalesce((select jsonb_agg(jsonb_build_object(
    'id',s.id,'user_id',s.user_id,'username',p.username,'created_at',s.created_at,'last_activity',s.updated_at,
    'state',case when p.active and om.active and (s.not_after is null or s.not_after>now()) then 'valid' else 'expired' end,
    'presence','unconfirmed','device_id',null,'application',null))
    from auth.sessions s join public.profiles p on p.id=s.user_id join public.organization_members om on om.user_id=s.user_id
    where om.organization_id=org),'[]'::jsonb) else '[]'::jsonb end,
   'deletions',case when master then coalesce((select jsonb_agg(to_jsonb(d) order by d.requested_at desc) from private.access_deletions d where d.organization_id=org),'[]'::jsonb) else '[]'::jsonb end,
   'actor_login',actor_login);
  -- An administrator count is not a Desktop device/user quota. No admin-specific quota exists today.
  result:=result||jsonb_build_object('account_counts',jsonb_build_object(
   'administrators',(select count(*) from jsonb_array_elements(result->'users') u where u->>'role' in ('admin','owner')),
   'administrator_limit',null,
   'mobile_registered',(select count(*) from jsonb_array_elements(result->'users') u where (u->>'mobile_allowed')::boolean),
   'mobile_active',(select count(*) from jsonb_array_elements(result->'users') u where (u->>'mobile_allowed')::boolean and (u->>'active')::boolean),
   'authorized_devices',(select count(distinct (d->>'kind')||':'||regexp_replace(d->>'device_key','^[0-9a-f-]{36}:','')) from jsonb_array_elements(result->'devices') d where d->>'status'='active'),
   'valid_sessions',case when master then (select count(*) from jsonb_array_elements(result->'sessions') s where s->>'state'='valid') else null end));
 end if;
 return result;
end;$$;
-- Prevent direct legacy Auth recreation with an already deleted stable identity.
-- No source/creator updates are exposed to clients: audit metadata is server-written only.
do $$declare t text;begin
 foreach t in array array['access_identity_refs','access_account_origins','access_device_history','access_deletions','access_deleted_requests'] loop
  execute format('alter table private.%I enable row level security',t);
  execute format('revoke all on private.%I from public,anon,authenticated',t);
 end loop;
end;$$;
revoke all on function private.access_admin_before_audit(text,jsonb,uuid),private.access_admin(text,jsonb,uuid),
 private.access_record_creation(),private.access_record_device(),private.access_keep_identity() from public,anon,authenticated;
commit;
