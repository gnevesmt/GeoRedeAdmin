begin;
-- Catalog is administrative only: it does not change any installed application's update channel.
create table private.access_office_releases (
 id uuid primary key default gen_random_uuid(), version text not null unique check(version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,6}$'),
 channel text not null check(channel in ('testing','published','archived')), notes text not null check(length(notes) between 1 and 12000),
 download_url text not null check(download_url ~ '^https://uzsmsecjgmzlfdafyjai[.]supabase[.]co/storage/v1/object/public/pontogeo-updates/office/releases/[0-9]+[.][0-9]+[.][0-9]+/[a-zA-Z0-9_.-]+[.](msi|exe|zip)$'),
 file_size bigint not null check(file_size>=1024),verified_at timestamptz not null,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),updated_login text not null
);
create table private.access_office_history (
 id bigint generated always as identity primary key, organization_id uuid references public.organizations(id) on delete cascade,
 actor_id uuid not null references private.access_identity_refs(id),actor_login text not null,
 action text not null,subject text not null,details jsonb not null default '{}',occurred_at timestamptz not null default now()
);
create index access_office_history_org_time on private.access_office_history(organization_id,occurred_at desc);
alter table private.access_office_releases enable row level security;
alter table private.access_office_history enable row level security;
revoke all on private.access_office_releases,private.access_office_history from public,anon,authenticated;
alter function private.access_admin(text,jsonb,uuid) rename to access_admin_before_office;
create function private.access_admin(p_action text,p_payload jsonb,p_actor_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 org uuid:=nullif(p_payload->>'organization_id','')::uuid;target uuid:=nullif(p_payload->>'user_id','')::uuid;
 actor_login text;target_login text;m public.organization_members%rowtype;result jsonb;lim integer;enabled boolean;
 release private.access_office_releases%rowtype;release_id uuid:=nullif(p_payload->>'release_id','')::uuid;
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null then raise exception 'Backend administrativo obrigatório.' using errcode='42501';end if;
 select username into actor_login from public.profiles where id=p_actor_id and active;
 if actor_login is null then raise exception 'Sessão inválida.' using errcode='42501';end if;
 if p_action in ('office_catalog','save_office_release','set_desktop_access','office_approve_device','office_revoke_device') then
  if not private.access_master(p_actor_id) then raise exception 'Somente o Master administra a central Office.' using errcode='42501';end if;
  if p_action in ('office_approve_device','office_revoke_device') then
   if not exists(select 1 from public.license_devices where id=(p_payload->>'device_id')::uuid and organization_id=org and kind='desktop') then
    raise exception 'Computador Office inválido.' using errcode='42501';end if;
   return private.access_admin_before_office(case when p_action='office_approve_device' then 'approve_device' else 'revoke_device' end,p_payload,p_actor_id);
  elsif p_action='office_catalog' then
   return jsonb_build_object('ok',true,'releases',coalesce((select jsonb_agg(to_jsonb(r) order by r.updated_at desc) from private.access_office_releases r),'[]'::jsonb));
  elsif p_action='set_desktop_access' then
   if org is null or jsonb_typeof(p_payload->'desktop_allowed') is distinct from 'boolean' then raise exception 'Cliente e autorização Office obrigatórios.' using errcode='22023';end if;
   perform 1 from public.organizations where id=org for update;
   if not found then raise exception 'Cliente inválido.' using errcode='22023';end if;
   select * into m from public.organization_members where organization_id=org and user_id=target for update;
   if m.user_id is null or target=p_actor_id or m.role='owner' or exists(select 1 from public.platform_admins where user_id=target) then
    raise exception 'Perfil protegido ou usuário inválido.' using errcode='42501';end if;
   if exists(select 1 from private.access_deletions where user_id=target) then raise exception 'Conta em exclusão não pode ser alterada.' using errcode='23514';end if;
   enabled:=(p_payload->>'desktop_allowed')::boolean;
   if m.desktop_allowed=enabled then return jsonb_build_object('ok',true,'message','Autorização já atualizada.');end if;
   if enabled then
    if not m.active or not exists(select 1 from public.profiles where id=target and active) or not private.access_client_valid(org) then
     raise exception 'Conta inativa ou licença vencida/bloqueada.' using errcode='23514';end if;
    select coalesce(s.max_desktop_users_override,p.max_desktop_users) into lim from public.client_access_rules r
     join public.subscriptions s on s.id=r.subscription_id join public.license_plans p on p.id=s.plan_id where r.organization_id=org;
    if lim is not null and (select count(*) from public.organization_members om join public.profiles p on p.id=om.user_id
      where om.organization_id=org and om.active and p.active and om.desktop_allowed)>=lim then
     raise exception 'Limite de usuários Office atingido.' using errcode='23514';end if;
   end if;
   perform set_config('georede.access_v2','on',true);
   -- No account deactivation, session deletion, Mobile lease/device/generation change.
   update public.organization_members set desktop_allowed=enabled,desktop_generation=desktop_generation+1 where organization_id=org and user_id=target;
   select username into target_login from public.profiles where id=target;
   insert into private.access_office_history(organization_id,actor_id,actor_login,action,subject,details)
    values(org,p_actor_id,actor_login,case when enabled then 'desktop_allowed' else 'desktop_removed' end,target_login,jsonb_build_object('user_id',target,'desktop_allowed',enabled));
   return jsonb_build_object('ok',true);
  else
   if coalesce(p_payload->>'version','') !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,6}$' or
    p_payload->>'channel' not in ('testing','published','archived') or length(btrim(coalesce(p_payload->>'notes','')))=0 then
    raise exception 'Informe versão, situação e notas da versão.' using errcode='22023';end if;
   if p_payload->>'download_url' not like ('%/office/releases/'||(p_payload->>'version')||'/%') then
    raise exception 'A versão do link deve corresponder à versão cadastrada.' using errcode='22023';end if;
   if (p_payload->>'verified_at')::timestamptz < now()-interval '5 minutes' or (p_payload->>'verified_at')::timestamptz>now()+interval '1 minute' then
    raise exception 'Valide novamente o link do instalador.' using errcode='22023';end if;
   if release_id is null then
    insert into private.access_office_releases(version,channel,notes,download_url,file_size,verified_at,updated_login)
     values(p_payload->>'version',p_payload->>'channel',btrim(p_payload->>'notes'),p_payload->>'download_url',(p_payload->>'file_size')::bigint,(p_payload->>'verified_at')::timestamptz,actor_login) returning * into release;
   else
    update private.access_office_releases set version=p_payload->>'version',channel=p_payload->>'channel',notes=btrim(p_payload->>'notes'),download_url=p_payload->>'download_url',
     file_size=(p_payload->>'file_size')::bigint,verified_at=(p_payload->>'verified_at')::timestamptz,updated_at=now(),updated_login=actor_login where id=release_id returning * into release;
    if not found then raise exception 'Versão não encontrada.' using errcode='22023';end if;
   end if;
   insert into private.access_office_history(actor_id,actor_login,action,subject,details)
    values(p_actor_id,actor_login,'release_saved',release.version,jsonb_build_object('channel',release.channel,'release_id',release.id));
   return jsonb_build_object('ok',true,'release_id',release.id);
  end if;
 end if;
 result:=private.access_admin_before_office(p_action,p_payload,p_actor_id);
 if p_action='dashboard' and private.access_master(p_actor_id) then
  result:=result||jsonb_build_object('office',jsonb_build_object(
   'desktop_limit',(select coalesce(s.max_desktop_users_override,p.max_desktop_users) from public.client_access_rules r join public.subscriptions s on s.id=r.subscription_id join public.license_plans p on p.id=s.plan_id where r.organization_id=org),
   'license_valid',private.access_client_valid(org),
   'releases',coalesce((select jsonb_agg(to_jsonb(r) order by r.updated_at desc) from private.access_office_releases r),'[]'::jsonb),
   'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.occurred_at desc,h.id desc) from (select * from private.access_office_history where organization_id=org or organization_id is null order by occurred_at desc,id desc limit 200) h),'[]'::jsonb)));
 end if;
 return result;
end;$$;
revoke all on function private.access_admin(text,jsonb,uuid),private.access_admin_before_office(text,jsonb,uuid) from public,anon,authenticated;
grant execute on function private.access_admin(text,jsonb,uuid) to service_role;
-- A verified, older installer is retained strictly as archive. No stable channel is promoted.
insert into private.access_office_releases(version,channel,notes,download_url,file_size,verified_at,created_at,updated_login)
 values('1.27.109','archived','Instalador histórico preservado para recuperação. Não representa a versão atual de testes. Utilize em ambiente separado e mantenha cópia dos seus projetos.',
 'https://uzsmsecjgmzlfdafyjai.supabase.co/storage/v1/object/public/pontogeo-updates/office/releases/1.27.109/Instalar_PontoGeo_Office_v1.27.109.msi',50630952,'2026-12-16T02:30:21Z','2026-12-04T16:43:35Z','Importação do acervo');
commit;
