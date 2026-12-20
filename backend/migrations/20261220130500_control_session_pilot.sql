-- Opt-in presence only. This migration adds no triggers, policies or writes
-- on Auth, licensing, accounts, project data or Storage. Empty list by default.
set local lock_timeout='3s';
create table private.access_session_pilot (
 device_id uuid primary key, organization_id uuid not null, user_id uuid not null,
 kind text not null unique check(kind in ('mobile','desktop')), branch_id uuid,
 generation bigint not null, activated_at timestamptz, enabled boolean not null default false,
 enrolled_at timestamptz not null default now()
);
create table private.access_session_keys (
 key_id uuid primary key default gen_random_uuid(),
 organization_id uuid not null, user_id uuid not null, device_id uuid not null,
 public_key text not null, fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 status text not null default 'pending' check(status in ('pending','approved','rejected','revoked')),
 requested_at timestamptz not null default now(), decided_at timestamptz, decided_by uuid,
 unique(device_id, fingerprint)
);
create unique index presence_one_approved_key on private.access_session_keys(device_id) where status='approved';
create table private.access_session_challenges (
 session_id uuid primary key, user_id uuid not null, device_id uuid not null, organization_id uuid not null,
 nonce uuid not null default gen_random_uuid(), public_key text not null, fingerprint text not null,
 expires_at timestamptz not null, binding boolean not null, window_at timestamptz not null default now(),
 requests int not null default 1
);
create table private.access_session_devices (
 session_id uuid primary key, user_id uuid not null, organization_id uuid not null, branch_id uuid,
 started_at timestamptz not null, device_id uuid, key_id uuid, application text, app_version text,
 bound_at timestamptz, ended_at timestamptz, ended_by uuid, end_reason text,
 end_state text check(end_state in ('ended','expired','revoked')),
 check ((device_id is null and key_id is null and application is null and bound_at is null)
   or (device_id is not null and key_id is not null and application in ('mobile','desktop') and bound_at is not null))
);
create index presence_org_sessions on private.access_session_devices(organization_id,user_id);
create index presence_device_open on private.access_session_devices(device_id) where ended_at is null;
create table private.access_session_presence (
 session_id uuid primary key references private.access_session_devices on delete cascade,
 last_heartbeat_at timestamptz not null, offline_reported boolean not null default false,
 last_activity_at timestamptz, last_activity_kind text, last_sync_at timestamptz,
 last_offline_activity_at timestamptz
);
create table private.access_session_events (
 id bigint generated always as identity primary key, event_id uuid not null default gen_random_uuid(),
 organization_id uuid not null, session_id uuid, user_id uuid not null, device_id uuid,
 event_type text not null, occurred_at timestamptz not null default now(),
 received_at timestamptz not null default now(), offline boolean not null default false,
 actor_id uuid, actor_login text, reason text, unique(user_id,event_id)
);
create index presence_recent_events on private.access_session_events(organization_id,session_id,received_at desc);
create index presence_expire_events on private.access_session_events(received_at);
do $$
declare rel text;
begin
 foreach rel in array array['access_session_keys','access_session_challenges','access_session_devices',
    'access_session_presence','access_session_events','access_session_pilot'] loop
  execute format('alter table private.%I enable row level security',rel);
  execute format('revoke all on private.%I from public,anon,authenticated,service_role',rel);
 end loop;
end $$;

-- The permission predicate is reused on challenge, signed signal and dashboard reads.
create function private.presence_allowed(d public.license_devices,m public.organization_members)
 returns boolean language sql stable set search_path='' as $$
 select coalesce(d.status='active' and m.active and d.user_id=m.user_id and d.organization_id=m.organization_id
  and private.access_client_valid(m.organization_id)
  and exists(select 1 from private.access_session_pilot a
   where a.device_id=d.id and a.organization_id=d.organization_id and a.user_id=d.user_id
    and a.enabled and a.kind=d.kind and a.branch_id is not distinct from m.branch_id
    and a.activated_at is not distinct from d.activated_at
    and a.generation=case d.kind when 'mobile' then m.mobile_generation else m.desktop_generation end)
  and exists(select 1 from public.profiles p where p.id=m.user_id and p.active)
  and ((d.kind='desktop' and m.desktop_allowed) or
       (d.kind='mobile' and m.mobile_allowed and exists(select 1 from public.organization_branches b
         where b.id=m.branch_id and b.organization_id=m.organization_id and b.active))),false)
$$;
revoke all on function private.presence_allowed(public.license_devices,public.organization_members) from public,anon,authenticated,service_role;

create function private.presence_signal(p_action text,p_payload jsonb,p_user_id uuid,p_session_id uuid)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=p_user_id; sid uuid:=p_session_id; org uuid; did uuid; started timestamptz;
 c private.access_session_challenges%rowtype; d public.license_devices%rowtype; m public.organization_members%rowtype;
 k private.access_session_keys%rowtype; b private.access_session_devices%rowtype; prev private.access_session_presence%rowtype;
 e jsonb; ts timestamptz; was_offline boolean; event_name text; next_nonce uuid; bound boolean;
begin
 if auth.role() is distinct from 'service_role' or not private.access_session_valid(uid,sid) then
  raise exception 'Sessão inválida.' using errcode='28000';
 end if;
 if p_action='proof_key' then
  select * into c from private.access_session_challenges
    where session_id=sid and user_id=uid and nonce=(p_payload->>'nonce')::uuid and expires_at>clock_timestamp();
  if not found then raise exception 'Desafio vencido.' using errcode='23514'; end if;
  return jsonb_build_object('public_key',c.public_key);
 end if;
 -- Serialize pilot writes per installation. Never lock login or licensing records.
 if p_action is null or p_action not in ('challenge','bind_session','heartbeat','offline','report_offline_events','report_activity','close_session') then
  raise exception 'Ação inválida.' using errcode='22023';
 end if;
 if p_action='challenge' then
  select x.* into d from public.license_devices x
   join public.organization_members mm on mm.user_id=x.user_id and mm.organization_id=x.organization_id and mm.active
   join private.access_session_pilot a on a.device_id=x.id and a.enabled and a.user_id=uid and a.organization_id=x.organization_id
   where x.user_id=uid and x.kind=p_payload->>'kind' and x.status='active'
    and x.device_key in (p_payload->>'device_key',uid::text||':'||(p_payload->>'device_key'))
   ;
 else
  select x.* into d from public.license_devices x join private.access_session_challenges h on h.device_id=x.id
    where h.session_id=sid and h.user_id=uid and x.user_id=uid and h.organization_id=x.organization_id ;
 end if;
 if d.id is null then raise exception 'Equipamento não autorizado.' using errcode='42501'; end if;
 did:=d.id; org:=d.organization_id;
 perform 1 from private.access_session_pilot a where a.enabled and a.device_id=did and a.organization_id=org and a.user_id=uid for update;
 if not found then raise exception 'Fora do piloto.' using errcode='42501';end if;
 select * into m from public.organization_members where organization_id=org and user_id=uid;
 if not private.presence_allowed(d,m) then raise exception 'Acesso bloqueado.' using errcode='42501';end if;
 select created_at into started from auth.sessions where id=sid and user_id=uid and (not_after is null or not_after>now());
 if not found then raise exception 'Sessão inválida.' using errcode='28000';end if;
 select * into b from private.access_session_devices where session_id=sid;
 bound:=found;
 if bound and (b.user_id<>uid or b.organization_id<>org or b.device_id is distinct from did or b.ended_at is not null
    or b.branch_id is distinct from m.branch_id) then
  raise exception 'Não é permitido transferir sessões.' using errcode='42501';
 end if;
 select * into c from private.access_session_challenges where session_id=sid for update;
 if c.window_at>now()-interval '1 minute' and c.requests>=24 then raise exception 'Aguarde.' using errcode='P0429'; end if;
 if p_action='challenge' then
  if exists(select 1 from private.access_session_keys where device_id=did and
      ((status='approved' and fingerprint<>p_payload->>'fingerprint') or
       (status in ('rejected','revoked') and fingerprint=p_payload->>'fingerprint'))) then
   raise exception 'Chave não autorizada.' using errcode='42501';
  end if;
  insert into private.access_session_challenges as h(session_id,user_id,device_id,organization_id,public_key,fingerprint,expires_at,binding)
    values(sid,uid,did,org,p_payload->>'public_key',p_payload->>'fingerprint',now()+interval '120 seconds',true)
    on conflict (session_id) do update set device_id=excluded.device_id,organization_id=excluded.organization_id,
     public_key=excluded.public_key,fingerprint=excluded.fingerprint,nonce=excluded.nonce,expires_at=excluded.expires_at,binding=true,
     requests=case when h.window_at>now()-interval '1 minute' then h.requests+1 else 1 end,
     window_at=case when h.window_at>now()-interval '1 minute' then h.window_at else now() end
    returning nonce into next_nonce;
  return jsonb_build_object('ok',true,'nonce',next_nonce);
 end if;
 if c.session_id is null or c.user_id<>uid or c.device_id<>did or c.expires_at<=clock_timestamp()
    or c.nonce is distinct from (p_payload->>'nonce')::uuid or c.binding<>(p_action='bind_session') then
  raise exception 'Renove o desafio.' using errcode='23514';
 end if;
 if p_action not in ('bind_session','heartbeat','offline','report_offline_events','report_activity','close_session') then
  raise exception 'Ação inválida.' using errcode='22023';
 end if;
 select * into k from private.access_session_keys where device_id=did and fingerprint=c.fingerprint for share;
 if not found and c.binding then
  if (select count(*) from private.access_session_keys where device_id=did and status='pending')>=3 then
   raise exception 'Pedidos pendentes.' using errcode='P0429';
  end if;
  insert into private.access_session_keys(organization_id,user_id,device_id,public_key,fingerprint)
   values(org,uid,did,c.public_key,c.fingerprint) returning * into k;
 end if;
 if k.status='pending' and c.binding then
  update private.access_session_challenges set expires_at=now(),nonce=gen_random_uuid() where session_id=sid;
  return jsonb_build_object('ok',false,'code','pending_key');
 end if;
 if k.status is distinct from 'approved' or k.public_key<>c.public_key or k.user_id<>uid or k.organization_id<>org
    or (bound and k.key_id is distinct from b.key_id) then raise exception 'Chave recusada.' using errcode='42501';end if;
 if not bound then
  if not c.binding then raise exception 'Vínculo obrigatório.' using errcode='23514';end if;
  insert into private.access_session_devices(session_id,user_id,organization_id,branch_id,started_at,device_id,key_id,application,app_version,bound_at)
    values(sid,uid,org,m.branch_id,started,did,k.key_id,d.kind,p_payload->>'app_version',now());
 elsif b.app_version is distinct from p_payload->>'app_version' then
  update private.access_session_devices set app_version=p_payload->>'app_version' where session_id=sid;
 end if;
 select * into prev from private.access_session_presence where session_id=sid;
 if not bound or p_action='offline' or prev.offline_reported or prev.last_heartbeat_at<=now()-interval '180 seconds' then
  insert into private.access_session_events(organization_id,session_id,user_id,device_id,event_type)
   values(org,sid,uid,did,case when not bound then 'bind_session' when p_action='offline' then 'offline' else 'reconnect' end);
 end if;
 insert into private.access_session_presence(session_id,last_heartbeat_at,offline_reported)
  values(sid,now(),p_action='offline') on conflict(session_id) do update
  set last_heartbeat_at=excluded.last_heartbeat_at,offline_reported=excluded.offline_reported;
 for e in select value from jsonb_array_elements(p_payload->'events') loop
  ts:=(e->>'at')::timestamptz; was_offline:=(e->>'offline')::boolean; event_name:=e->>'kind';
  -- Client clocks are only historical evidence. Never let them determine presence.
  if ts>now()+interval '5 minutes' or ts<now()-interval '90 days' then continue; end if;
  insert into private.access_session_events(organization_id,session_id,user_id,device_id,event_type,event_id,occurred_at,offline)
   values(org,sid,uid,did,event_name,(e->>'id')::uuid,ts,was_offline) on conflict(user_id,event_id) do nothing;
  if not found then continue;end if;
  if event_name='sync' and not was_offline then
   update private.access_session_presence set last_sync_at=greatest(last_sync_at,ts) where session_id=sid;
  elsif event_name not in ('sync','offline_started') then
   update private.access_session_presence set
    last_activity_kind=case when last_activity_at is null or ts>last_activity_at then event_name else last_activity_kind end,
    last_activity_at=greatest(last_activity_at,ts),
    last_offline_activity_at=case when was_offline then greatest(last_offline_activity_at,ts) else last_offline_activity_at end
   where session_id=sid;
  end if;
 end loop;
 if p_action='close_session' then
  -- The client signs out through the supported Auth route, independently.
  update private.access_session_devices set ended_at=now(),end_state='ended',ended_by=uid,end_reason='Saída da instalação'
    where session_id=sid and device_id=did and user_id=uid and organization_id=org;
  insert into private.access_session_events(organization_id,session_id,user_id,device_id,event_type)
    values(org,sid,uid,did,'close_session');
  delete from private.access_session_challenges where session_id=sid;
  return jsonb_build_object('ok',true);
 end if;
 update private.access_session_challenges set nonce=gen_random_uuid(),binding=false,expires_at=now()+interval '180 seconds',
  requests=case when window_at>now()-interval '1 minute' then requests+1 else 1 end,
  window_at=case when window_at>now()-interval '1 minute' then window_at else now() end
 where session_id=sid returning nonce into next_nonce;
 return jsonb_build_object('ok',true,'nonce',next_nonce);
end $$;
revoke all on function private.presence_signal(text,jsonb,uuid,uuid) from public,anon,authenticated;
grant execute on function private.presence_signal(text,jsonb,uuid,uuid) to service_role;
create function public.georede_presence(p_action text,p_payload jsonb,p_user_id uuid,p_session_id uuid)
 returns jsonb language sql security invoker set search_path='' as $$
 select private.presence_signal(p_action,p_payload,p_user_id,p_session_id)
$$;
revoke all on function public.georede_presence(text,jsonb,uuid,uuid) from public,anon,authenticated;
grant execute on function public.georede_presence(text,jsonb,uuid,uuid) to service_role;

create function private.presence_list(org uuid) returns jsonb
 language sql stable security definer set search_path='' as $$
 with visible as (
  -- Only signed, reviewed pilot sessions can appear in this list.
  select x.session_id as sid,x.user_id as uid from private.access_session_devices x
   join private.access_session_pilot a on a.device_id=x.device_id and a.organization_id=x.organization_id
    and a.user_id=x.user_id and a.enabled
   where x.organization_id=org and (x.ended_at is null or x.ended_at>now()-interval '90 days')
 ), rows as (
  select v.sid as session_id,v.uid as user_id,p.username,
   case when b.session_id is null then m.branch_id else b.branch_id end as branch_id,
   coalesce(b.started_at,s.created_at) as started_at,b.bound_at,b.ended_at,b.end_reason,b.application,b.app_version,b.device_id,
   d.display_name as device_name,d.status as device_status,t.last_heartbeat_at,t.last_activity_at,
   t.last_activity_kind,t.last_offline_activity_at,t.last_sync_at,
   case when b.session_id is null then s.updated_at end as last_activity,
   null::timestamptz as offline_valid_until,
   case when b.end_state is not null then b.end_state
    when s.id is null then 'ended'
    when s.not_after<=now() then 'expired'
    when p.active is not true or m.active is not true or d.id is null or (b.device_id is not null and
       (not private.presence_allowed(d,m) or k.status is distinct from 'approved' or m.branch_id is distinct from b.branch_id))
       then 'revoked'
    else 'valid' end as state,
   case when t.last_heartbeat_at is null then 'unconfirmed'
    when t.offline_reported then 'offline_reported'
    when t.last_heartbeat_at<=now()-interval '180 seconds' then 'no_contact'
    else 'online' end as signal,
   false as manageable
  from visible v join public.organization_members m on m.user_id=v.uid and m.organization_id=org
  join public.profiles p on p.id=v.uid
  left join auth.sessions s on s.id=v.sid and s.user_id=v.uid
  left join private.access_session_devices b on b.session_id=v.sid and b.organization_id=org and b.user_id=v.uid
  left join private.access_session_presence t on t.session_id=b.session_id
  left join public.license_devices d on d.id=b.device_id and d.user_id=v.uid and d.organization_id=org
  left join private.access_session_keys k on k.key_id=b.key_id and k.device_id=d.id

 ), pending as (
  select k.key_id,k.fingerprint,k.device_id,d.display_name as device_name,p.username,m.branch_id,d.kind,k.requested_at
   from private.access_session_keys k
   join public.license_devices d on d.id=k.device_id and d.user_id=k.user_id and d.organization_id=k.organization_id
   join public.organization_members m on m.user_id=k.user_id and m.organization_id=org
   join public.profiles p on p.id=k.user_id
   where k.organization_id=org and k.status='pending' and private.presence_allowed(d,m)
 )
 select jsonb_build_object('ok',true,'presence_version',1,'server_time',now(),
  'sessions',coalesce((select jsonb_agg((to_jsonb(r)-'signal'-'manageable') || jsonb_build_object(
    'presence',case when r.state='valid' then r.signal else 'unconfirmed' end,
    'can_terminate',r.manageable and r.state='valid','can_terminate_all',r.manageable and r.state='valid',
    'can_revoke',false) order by r.started_at desc) from rows r),'[]'),
  'pending_keys',coalesce((select jsonb_agg(to_jsonb(k) order by k.requested_at) from pending k),'[]'))
$$;
revoke all on function private.presence_list(uuid) from public,anon,authenticated,service_role;

create function private.presence_manage(p_action text,p_payload jsonb,p_actor_id uuid,p_session_id uuid)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid:=(p_payload->>'organization_id')::uuid; sid uuid:=(p_payload->>'session_id')::uuid;
 approved boolean;
 k private.access_session_keys%rowtype; d public.license_devices%rowtype;
begin
 if auth.role() is distinct from 'service_role' or not private.access_session_valid(p_actor_id,p_session_id)
    or not private.access_master(p_actor_id) or not exists(select 1 from public.organizations where id=org) then
  raise exception 'Acesso restrito ao Master.' using errcode='42501';
 end if;
 if p_action='list_sessions' then return private.presence_list(org);end if;
 if p_action='session_history' then
  if not exists(select 1 from private.access_session_devices x
       join private.access_session_pilot a on a.device_id=x.device_id and a.organization_id=x.organization_id and a.user_id=x.user_id
       where x.organization_id=org and x.session_id=sid and a.enabled) then
   raise exception 'Sessão fora do cliente.' using errcode='42501';
  end if;
  return jsonb_build_object('ok',true,'events',coalesce((select jsonb_agg(to_jsonb(x)) from
   (select event_type,occurred_at,received_at,offline,actor_login,reason from private.access_session_events
     where organization_id=org and session_id=sid and received_at>=now()-interval '90 days'
     order by received_at desc,id desc limit 200) x),'[]'));
 end if;
 if p_action in ('approve_session_key','reject_session_key') then
  approved:=p_action='approve_session_key';
  select l.* into d from public.license_devices l join private.access_session_keys a on a.device_id=l.id
   join private.access_session_pilot r on r.device_id=l.id and r.user_id=l.user_id and r.organization_id=l.organization_id and r.enabled
   where a.key_id=(p_payload->>'key_id')::uuid and a.fingerprint=p_payload->>'fingerprint' and a.organization_id=org
    and a.user_id=l.user_id and l.organization_id=org and a.status='pending' for update of r;
  if d.id is null or not exists(select 1 from public.organization_members m where m.organization_id=org
     and m.user_id=d.user_id and private.presence_allowed(d,m)) then
   raise exception 'Confira a instalação e a impressão digital.' using errcode='42501';
  end if;
  update private.access_session_keys set status=case when approved then 'approved' else 'rejected' end,
   decided_at=now(),decided_by=p_actor_id where key_id=(p_payload->>'key_id')::uuid and status='pending'
    and device_id=d.id and fingerprint=p_payload->>'fingerprint' returning * into k;
  if not found then raise exception 'Solicitação já analisada.' using errcode='23514';end if;
  if approved then
   update private.access_session_keys set status='rejected',decided_at=now(),decided_by=p_actor_id
    where device_id=d.id and status='pending';
  end if;
  insert into private.access_session_events(organization_id,user_id,device_id,event_type,actor_id,actor_login,reason)
   values(org,d.user_id,d.id,case when approved then 'key_approved' else 'key_rejected' end,p_actor_id,
    (select username from public.profiles where id=p_actor_id),left(k.fingerprint,12));
  return jsonb_build_object('ok',true);
 end if;
 raise exception 'Operação fora do piloto.' using errcode='42501';
end $$;
revoke all on function private.presence_manage(text,jsonb,uuid,uuid) from public,anon,authenticated;
grant execute on function private.presence_manage(text,jsonb,uuid,uuid) to service_role;
create function public.georede_presence_admin(p_action text,p_payload jsonb,p_actor_id uuid,p_session_id uuid)
 returns jsonb language sql security invoker set search_path='' as $$
 select private.presence_manage(p_action,p_payload,p_actor_id,p_session_id)
$$;
revoke all on function public.georede_presence_admin(text,jsonb,uuid,uuid) from public,anon,authenticated;
grant execute on function public.georede_presence_admin(text,jsonb,uuid,uuid) to service_role;

-- Only maintenance, never presence, relies on scheduling.
create function private.presence_cleanup() returns void language plpgsql security definer set search_path='' as $$
begin
 delete from private.access_session_challenges where expires_at<now()-interval '1 day';
 -- Account removal must not transfer a user's evidence to any new registration.
 delete from private.access_session_events e where not exists (select 1 from public.profiles p where p.id=e.user_id);
 delete from private.access_session_devices e where not exists (select 1 from public.profiles p where p.id=e.user_id);
 delete from private.access_session_pilot a where not exists(select 1 from public.license_devices d where d.id=a.device_id and d.user_id=a.user_id and d.organization_id=a.organization_id);
 update private.access_session_devices b set ended_at=now(),end_state='expired'
  where b.ended_at is null and exists(select 1 from auth.sessions s where s.id=b.session_id and s.not_after<=now());
 update private.access_session_devices b set ended_at=now(),end_state='ended'
  where b.ended_at is null and not exists(select 1 from auth.sessions s where s.id=b.session_id);
 delete from private.access_session_events where received_at<now()-interval '90 days';
 delete from private.access_session_devices where ended_at<now()-interval '90 days';
 delete from private.access_session_keys k where
   (status='pending' and requested_at<now()-interval '7 days') or
   (status in ('revoked','rejected') and decided_at<now()-interval '90 days') or
   not exists(select 1 from public.license_devices d where d.id=k.device_id and d.user_id=k.user_id and d.organization_id=k.organization_id);
end $$;
revoke all on function private.presence_cleanup() from public,anon,authenticated,service_role;

-- Apply in hosted PostgreSQL only when pg_cron is installed. Test fixture has no cron.
do $$
begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
  perform cron.schedule('georede_presence_pilot_cleanup','27 6 * * *','select private.presence_cleanup()');
 end if;
end $$;
