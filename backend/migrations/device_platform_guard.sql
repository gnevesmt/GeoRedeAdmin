CREATE OR REPLACE FUNCTION private.enforce_license_device_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  allowed_limit integer;
  current_active integer;
begin
  if new.status <> 'active' then
    return new;
  end if;

  if new.kind='desktop' and exists(select 1 from public.client_access_rules r where r.organization_id=new.organization_id and r.enabled) then
    if not private.access_client_valid(new.organization_id) or not exists(
      select 1 from public.organization_members m join public.profiles p on p.id=m.user_id
      where m.organization_id=new.organization_id and m.user_id=new.user_id and m.active and p.active
      and m.desktop_allowed
    ) then raise exception 'Usuário Desktop ou licença sem autorização.';end if;
    return new;
  end if;
  if new.kind='mobile' and exists(select 1 from public.client_access_rules r where r.organization_id=new.organization_id and r.enabled) then
    if not private.access_client_valid(new.organization_id) or not exists(
      select 1 from public.organization_members m join public.organization_branches b on b.id=m.branch_id
      where m.user_id=new.user_id and m.organization_id=new.organization_id 
      and m.active and m.mobile_allowed and b.active and private.access_seats(m.organization_id,b.id)<=b.mobile_limit
    ) then raise exception 'Filial, operador ou licença sem autorização.';end if;
    return new;
  end if;

  -- Preserve the old one-Desktop-device behavior for clients not migrated to v2.
  -- Lock the organization so concurrent legacy registrations cannot bypass it.
  perform 1 from public.organizations where id=new.organization_id for update;
  if new.kind='desktop' and exists(select 1 from public.license_devices
    where organization_id=new.organization_id and user_id=new.user_id and kind='desktop'
      and status='active' and id<>new.id) then
    raise exception 'Cliente legado: um Desktop ativo por usuário.' using errcode='23505';
  end if;
  select case
           when new.kind = 'desktop' then coalesce(s.max_desktop_devices_override, lp.max_desktop_devices)
           when new.kind = 'mobile' then coalesce(s.max_mobile_devices_override, lp.max_mobile_devices)
           else 0
         end
    into allowed_limit
  from public.subscriptions s
  join public.license_plans lp on lp.id = s.plan_id
  where s.organization_id = new.organization_id
    and lp.active
    and s.status not in ('suspended','canceled')
    and (
      (s.status in ('trial','active') and now() <= s.current_period_end)
      or (
        (s.status = 'past_due' or now() > s.current_period_end)
        and s.grace_until is not null
        and now() <= s.grace_until
      )
    )
  order by s.created_at desc
  limit 1;

  if allowed_limit is null or allowed_limit <= 0 then
    raise exception 'No valid license is available for this device type';
  end if;

  select count(*)::integer into current_active
  from public.license_devices ld
  where ld.organization_id = new.organization_id
    and ld.kind = new.kind
    and ld.status = 'active'
    and ld.id <> new.id;

  if current_active >= allowed_limit then
    raise exception 'Device limit reached for % (% active of % allowed)',
      new.kind, current_active, allowed_limit;
  end if;

  return new;
end;
$function$;

