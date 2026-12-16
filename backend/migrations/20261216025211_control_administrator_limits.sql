begin;
-- NULL preserves existing contracts/access. Limits are configured explicitly by Master.
alter table public.client_access_rules add column administrator_limit integer check(administrator_limit between 0 and 10000),
 add column mobile_user_limit integer check(mobile_user_limit between 0 and 10000);
alter table public.organization_branches add column administrator_limit integer check(administrator_limit between 0 and 10000);
create function private.access_limit(org uuid,kind text) returns integer language sql volatile security definer set search_path='' as $$
 select case when kind='administrators' then r.administrator_limit else coalesce(r.mobile_user_limit,s.max_mobile_users_override,p.max_mobile_users) end
 from public.client_access_rules r left join public.subscriptions s on s.id=r.subscription_id left join public.license_plans p on p.id=s.plan_id where r.organization_id=org
$$;
create function private.access_limit_usage(org uuid,kind text,branch uuid default null,exclude_user uuid default null,exclude_reservation uuid default null) returns integer
language sql volatile security definer set search_path='' as $$
 select (select count(*) from public.organization_members m where m.organization_id=org and (branch is null or m.branch_id=branch)
  and (exclude_user is null or m.user_id<>exclude_user) and not exists(select 1 from public.platform_admins a where a.user_id=m.user_id)
  and case when kind='administrators' then m.role in ('admin','owner') else m.active and m.mobile_allowed end)::integer
 + (select count(*) from private.access_provisions p where p.organization_id=org and (branch is null or p.branch_id=branch)
  and p.status='reserved' and p.expires_at>now() and (exclude_reservation is null or p.id<>exclude_reservation)
  and case when kind='administrators' then p.member_role='admin' else p.mobile_allowed end)::integer
$$;
create function private.access_assert_allocations(org uuid,kind text) returns void language plpgsql security definer set search_path='' as $$
declare lim integer;allocation integer;branch record;
begin
 lim:=private.access_limit(org,kind);
 if lim is null then return;end if;
 if kind='administrators' and exists(select 1 from public.organization_branches where organization_id=org and administrator_limit is null) then
  raise exception 'Informe o limite de administradores de todas as filiais.' using errcode='23514';end if;
 select coalesce(sum(case when kind='administrators' then administrator_limit else mobile_limit end),0) into allocation from public.organization_branches where organization_id=org;
 if allocation>lim then raise exception 'A soma dos limites das filiais (%) ultrapassa o limite total do cliente (%).',allocation,lim using errcode='23514';end if;
 if private.access_limit_usage(org,kind)>lim then raise exception 'O limite total não comporta os usuários e reservas atuais.' using errcode='23514';end if;
 for branch in select b.id,b.name,case when kind='administrators' then administrator_limit else mobile_limit end as quota from public.organization_branches b where organization_id=org loop
  if private.access_limit_usage(org,kind,branch.id)>branch.quota then raise exception 'O limite da filial % não comporta os usuários e reservas atuais.',branch.name using errcode='23514';end if;
 end loop;
end;$$;
create function private.access_guard_member_limits() returns trigger language plpgsql security definer set search_path='' as $$
declare lim integer;branch_limit integer;reservation uuid;kind text;needs_branch boolean;
begin
 if exists(select 1 from public.platform_admins where user_id=new.user_id) then return new;end if;
 perform 1 from public.organizations where id=new.organization_id for update;
 select p.id into reservation from private.access_provisions p join auth.users a on a.id=new.user_id
  where p.organization_id=new.organization_id and p.status='reserved' and p.expires_at>now()
   and a.raw_app_meta_data->>'access_provision_id'=p.id::text and lower(a.email)=lower(p.email);
 foreach kind in array array['administrators','mobile'] loop
  if (kind='administrators' and new.role not in ('admin','owner')) or (kind='mobile' and (not new.mobile_allowed or not new.active)) then continue;end if;
  lim:=private.access_limit(new.organization_id,kind);
  if lim is not null and private.access_limit_usage(new.organization_id,kind,null,new.user_id,reservation)>=lim then
   raise exception 'Limite total de % do cliente atingido.',case when kind='administrators' then 'administradores' else 'operadores Mobile' end using errcode='23514';end if;
  needs_branch:=TG_OP='INSERT';
  if TG_OP='UPDATE' then needs_branch:=old.organization_id<>new.organization_id or old.user_id<>new.user_id or old.branch_id is distinct from new.branch_id
   or (kind='administrators' and old.role not in ('admin','owner')) or (kind='mobile' and (not old.mobile_allowed or not old.active));end if;
  if new.branch_id is null then
   if lim is not null and needs_branch then raise exception 'Selecione a filial do usuário.' using errcode='23514';end if;
   continue;
  end if;
  select case when kind='administrators' then b.administrator_limit else b.mobile_limit end into branch_limit from public.organization_branches b where id=new.branch_id and organization_id=new.organization_id;
  if not found then raise exception 'Filial de outro cliente ou inexistente.' using errcode='42501';end if;
  if kind='administrators' and lim is not null and branch_limit is null then raise exception 'Configure o limite de administradores desta filial.' using errcode='23514';end if;
  if branch_limit is not null and private.access_limit_usage(new.organization_id,kind,new.branch_id,new.user_id,reservation)>=branch_limit then
   raise exception 'Limite de % da filial atingido.',case when kind='administrators' then 'administradores' else 'operadores Mobile' end using errcode='23514';end if;
 end loop;
 return new;
end;$$;
create trigger access_guard_member_limits before insert or update of role,organization_id,user_id,branch_id,active,mobile_allowed on public.organization_members
 for each row execute function private.access_guard_member_limits();
create function private.access_guard_reservation_limits() returns trigger language plpgsql security definer set search_path='' as $$
declare lim integer;branch_limit integer;kind text;
begin
 if new.status<>'reserved' or new.expires_at<=now() then return new;end if;
 perform 1 from public.organizations where id=new.organization_id for update;
 foreach kind in array array['administrators','mobile'] loop
  if (kind='administrators' and new.member_role<>'admin') or (kind='mobile' and not new.mobile_allowed) then continue;end if;
  lim:=private.access_limit(new.organization_id,kind);
  if lim is not null and private.access_limit_usage(new.organization_id,kind,null,null,new.id)>=lim then
   raise exception 'Limite total de % do cliente atingido.',case when kind='administrators' then 'administradores' else 'operadores Mobile' end using errcode='23514';end if;
  if new.branch_id is null then
   if lim is not null then raise exception 'Selecione a filial do usuário.' using errcode='23514';end if;
   continue;
  end if;
  select case when kind='administrators' then administrator_limit else mobile_limit end into branch_limit from public.organization_branches where id=new.branch_id and organization_id=new.organization_id;
  if not found then raise exception 'Filial de outro cliente ou inexistente.' using errcode='42501';end if;
  if kind='administrators' and lim is not null and branch_limit is null then raise exception 'Configure o limite de administradores desta filial.' using errcode='23514';end if;
  if branch_limit is not null and private.access_limit_usage(new.organization_id,kind,new.branch_id,null,new.id)>=branch_limit then
   raise exception 'Limite de % da filial atingido.',case when kind='administrators' then 'administradores' else 'operadores Mobile' end using errcode='23514';end if;
 end loop;
 return new;
end;$$;
create trigger access_guard_reservation_limits before insert or update of member_role,mobile_allowed,branch_id,status,expires_at,organization_id on private.access_provisions for each row execute function private.access_guard_reservation_limits();
create function private.access_check_allocations() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.organizations where id=new.organization_id for update;
 perform private.access_assert_allocations(new.organization_id,'administrators');
 perform private.access_assert_allocations(new.organization_id,'mobile');
 return null;
end;$$;
-- Deferred checks validate the final distribution, allowing atomic moves of capacity between branches.
create constraint trigger access_check_branch_allocations after insert or update of mobile_limit,administrator_limit,organization_id on public.organization_branches deferrable initially deferred for each row execute function private.access_check_allocations();
create constraint trigger access_check_client_allocations after insert or update of administrator_limit,mobile_user_limit on public.client_access_rules deferrable initially deferred for each row execute function private.access_check_allocations();
create function private.access_default_branch_admin_limit() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if private.access_limit(new.organization_id,'administrators') is not null then new.administrator_limit:=coalesce(new.administrator_limit,0);end if;return new;
end;$$;
create trigger access_default_branch_admin_limit before insert on public.organization_branches for each row execute function private.access_default_branch_admin_limit();
-- Preserve an explicitly supplied branch on Office-only admin creation, including legacy clients.
do $$declare definition text;begin
 definition:=pg_get_functiondef('private.access_admin_base(text,jsonb,uuid)'::regprocedure);
 if position('if mobile or requested_role=''member'' or not master then' in definition)=0 then raise exception 'Unexpected base function; review before applying branch support.';end if;
 definition:=replace(definition,'if mobile or requested_role=''member'' or not master then','if mobile or requested_role=''member'' or not master or branch is not null then');
 execute definition;
end;$$;
alter function private.access_admin(text,jsonb,uuid) rename to access_admin_before_limits;
create function private.access_admin(p_action text,p_payload jsonb,p_actor_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid:=nullif(p_payload->>'organization_id','')::uuid;result jsonb;actor_login text;lim integer;kind text;item jsonb;registered integer;reserved integer;previous integer;count_branches integer;contract_limit integer;
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null then raise exception 'Backend administrativo obrigatório.' using errcode='42501';end if;
 select username into actor_login from public.profiles where id=p_actor_id and active;
 if actor_login is null then raise exception 'Sessão inválida.' using errcode='42501';end if;
 if p_action='set_access_limits' then
  if not private.access_master(p_actor_id) then raise exception 'Somente o Master configura limites por cliente e filial.' using errcode='42501';end if;
  kind:=p_payload->>'product';
  if org is null or coalesce(kind,'') not in ('administrators','mobile') or not (p_payload ? 'total_limit') or jsonb_typeof(p_payload->'total_limit') is distinct from 'number' or jsonb_typeof(p_payload->'branch_limits') is distinct from 'array' then
   raise exception 'Informe produto, limite total e limites das filiais.' using errcode='22023';end if;
  if jsonb_typeof(p_payload->'total_limit')='number' then
   if (p_payload->>'total_limit') !~ '^[0-9]{1,5}$' then raise exception 'Informe um limite inteiro de 0 a 10000.' using errcode='22023';end if;
   lim:=(p_payload->>'total_limit')::integer;if lim>10000 then raise exception 'Limite inválido.' using errcode='22023';end if;
  end if;
  perform 1 from public.organizations where id=org for update;
  if not found then raise exception 'Cliente inválido.' using errcode='22023';end if;
  if not exists(select 1 from public.client_access_rules where organization_id=org) then raise exception 'Configure a licença deste cliente primeiro.' using errcode='22023';end if;
  select count(*) into count_branches from public.organization_branches where organization_id=org;
  if jsonb_array_length(p_payload->'branch_limits')<>count_branches or (select count(distinct value->>'branch_id') from jsonb_array_elements(p_payload->'branch_limits'))<>count_branches then
   raise exception 'Informe uma vez cada filial deste cliente.' using errcode='22023';end if;
  for item in select value from jsonb_array_elements(p_payload->'branch_limits') loop
   if not exists(select 1 from public.organization_branches where id=(item->>'branch_id')::uuid and organization_id=org) then raise exception 'Filial de outro cliente ou inexistente.' using errcode='42501';end if;
   if jsonb_typeof(item->'limit') is distinct from 'number' or (item->>'limit') !~ '^[0-9]{1,5}$' or (item->>'limit')::integer>10000 then raise exception 'Informe limites inteiros de 0 a 10000 para as filiais.' using errcode='22023';end if;
  end loop;
  if kind='mobile' then
   select coalesce(s.max_mobile_users_override,p.max_mobile_users) into contract_limit from public.client_access_rules r join public.subscriptions s on s.id=r.subscription_id join public.license_plans p on p.id=s.plan_id where r.organization_id=org;
   if contract_limit is not null and lim>contract_limit then raise exception 'O limite total Mobile ultrapassa o limite vigente da licença (%).',contract_limit using errcode='23514';end if;
  end if;
  previous:=private.access_limit(org,kind);
  -- NULL means unset for admin, or inheritance from the existing Mobile license.
  update public.client_access_rules set administrator_limit=case when kind='administrators' then lim else administrator_limit end,mobile_user_limit=case when kind='mobile' then lim else mobile_user_limit end where organization_id=org;
  for item in select value from jsonb_array_elements(p_payload->'branch_limits') loop
   update public.organization_branches set administrator_limit=case when kind='administrators' then (item->>'limit')::integer else administrator_limit end,
    mobile_limit=case when kind='mobile' then (item->>'limit')::integer else mobile_limit end where id=(item->>'branch_id')::uuid and organization_id=org;
  end loop;
  perform private.access_assert_allocations(org,kind);
  insert into private.access_office_history(organization_id,actor_id,actor_login,action,subject,details)
   values(org,p_actor_id,actor_login,'access_limits_changed',case when kind='administrators' then 'Administradores' else 'Operadores Mobile' end,
    jsonb_build_object('product',kind,'previous_total',previous,'total_limit',private.access_limit(org,kind),'branches',p_payload->'branch_limits'));
  return jsonb_build_object('ok',true,'total_limit',private.access_limit(org,kind));
 end if;
 result:=private.access_admin_before_limits(p_action,p_payload,p_actor_id);
 if p_action='dashboard' and private.access_master(p_actor_id) then
  select count(*) into registered from public.organization_members m where organization_id=org and role in ('admin','owner') and not exists(select 1 from public.platform_admins where user_id=m.user_id);
  lim:=private.access_limit(org,'administrators');reserved:=private.access_limit_usage(org,'administrators')-registered;
  result:=jsonb_set(result,'{account_counts}',coalesce(result->'account_counts','{}')||jsonb_build_object('administrators',registered,'administrator_limit',lim,'administrator_reserved',reserved,'mobile_total_limit',private.access_limit(org,'mobile'),'mobile_total_used',private.access_limit_usage(org,'mobile')));
  result:=jsonb_set(result,'{office}',coalesce(result->'office','{}')||jsonb_build_object('administrator_limit',lim,'administrator_registered',registered,'administrator_reserved',reserved));
  result:=result||jsonb_build_object('access_limits',jsonb_build_object('administrator_limit',lim,'administrator_registered',registered,'administrator_reserved',reserved,
   'administrator_unassigned',(select count(*) from public.organization_members m where organization_id=org and role in ('admin','owner') and branch_id is null and not exists(select 1 from public.platform_admins where user_id=m.user_id)),
   'mobile_limit',private.access_limit(org,'mobile'),'mobile_override',(select mobile_user_limit from public.client_access_rules where organization_id=org),
   'mobile_inherited_limit',(select coalesce(s.max_mobile_users_override,p.max_mobile_users) from public.client_access_rules r join public.subscriptions s on s.id=r.subscription_id join public.license_plans p on p.id=s.plan_id where r.organization_id=org),
   'mobile_used',private.access_limit_usage(org,'mobile'),
   'branches',coalesce((select jsonb_agg(jsonb_build_object('branch_id',b.id,'name',b.name,'active',b.active,'administrator_limit',b.administrator_limit,'administrator_used',private.access_limit_usage(org,'administrators',b.id),'mobile_limit',b.mobile_limit,'mobile_used',private.access_limit_usage(org,'mobile',b.id)) order by b.name) from public.organization_branches b where b.organization_id=org),'[]')));
 end if;
 return result;
end;$$;
revoke all on function private.access_limit(uuid,text),private.access_limit_usage(uuid,text,uuid,uuid,uuid),private.access_assert_allocations(uuid,text),private.access_guard_member_limits(),private.access_guard_reservation_limits(),private.access_check_allocations(),private.access_default_branch_admin_limit(),private.access_admin_before_limits(text,jsonb,uuid),private.access_admin(text,jsonb,uuid) from public,anon,authenticated;
grant execute on function private.access_admin(text,jsonb,uuid) to service_role;
commit;
