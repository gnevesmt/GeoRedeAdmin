-- Each scenario runs in a subtransaction that is deliberately rolled back.
do $$
declare actor uuid; org uuid; member uuid; administrator uuid; branch uuid; consultation uuid;
 result jsonb; n integer; rejected boolean; snapshot jsonb;
begin
 select a.user_id into actor from public.platform_admins a join public.profiles p on p.id=a.user_id where p.active limit 1;
 select o.id into org from public.organizations o where private.access_client_valid(o.id) limit 1;
 select m.user_id into member from public.organization_members m join public.profiles p on p.id=m.user_id where m.organization_id=org and m.role='member' and m.active and p.active limit 1;
 select m.user_id into administrator from public.organization_members m join public.profiles p on p.id=m.user_id where m.organization_id=org and m.role='admin' and m.active and p.active and not private.access_master(m.user_id) limit 1;
 select id into branch from public.organization_branches where organization_id=org and active and mobile_limit>private.access_seats(org,id) limit 1;
 select id into consultation from private.access_permission_profiles where organization_id=org and name='Consulta';
 if actor is null or org is null or member is null or administrator is null or branch is null then raise exception 'Missing regression test fixture';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
 snapshot:=(select jsonb_agg(to_jsonb(m) order by user_id) from public.organization_members m);
 begin
  -- Existing Mobile operator gains Desktop without promotion or duplicate identity.
  perform private.access_admin('save_user',jsonb_build_object('organization_id',org,'user_id',member,'mobile_allowed',true,'desktop_allowed',true),actor);
  if not exists(select 1 from public.organization_members where user_id=member and role='member' and mobile_allowed and desktop_allowed) then raise exception 'dual member failed';end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',member,'role','authenticated')::text,true);
  result:=private.access_lease(repeat('e',64),'desktop','Regression temporary','test');
  if result->>'allowed' is distinct from 'true' then raise exception 'member Desktop lease failed: %',result;end if;
  -- Existing Desktop administrator gains Mobile with a valid branch and seat.
  perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  n:=private.access_seats(org,branch);
  perform private.access_admin('save_user',jsonb_build_object('organization_id',org,'user_id',administrator,'branch_id',branch,'mobile_allowed',true,'desktop_allowed',true),actor);
  if private.access_seats(org,branch)<>n+1 then raise exception 'admin Mobile seat not counted';end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',administrator,'role','authenticated')::text,true);
  result:=private.access_lease(repeat('d',64),'mobile','Regression temporary','test');
  if result->>'mode'='product_not_authorized' then raise exception 'admin Mobile rejected';end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  perform private.access_admin('approve_device',jsonb_build_object('organization_id',org,'device_id',(select id from public.license_devices where organization_id=org and user_id=administrator and kind='mobile' and device_key=administrator::text||':'||repeat('d',64))),actor);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',administrator,'role','authenticated')::text,true);
  result:=private.access_lease(repeat('d',64),'mobile','Regression temporary','test');
  if result->>'allowed' is distinct from 'true' then raise exception 'admin Mobile approval failed: %',result;end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  -- A view-only administrator cannot edit, even through the RPC directly.
  perform private.access_admin('save_user',jsonb_build_object('organization_id',org,'user_id',administrator,'permission_profile_id',consultation),actor);
  if not private.access_can(administrator,org,'users',false) or private.access_can(administrator,org,'users',true) then raise exception 'view-only permission failed';end if;
  rejected:=false;
  begin perform private.access_admin('save_user',jsonb_build_object('organization_id',org,'user_id',member,'active',false),administrator);
  exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'view-only edit bypass';end if;
  rejected:=false;
  begin perform private.access_admin('save_permission_profile',jsonb_build_object('organization_id',org),administrator);
  exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'profile escalation';end if;
  -- No platform must be rejected.
  rejected:=false;
  begin perform private.access_admin('save_user',jsonb_build_object('organization_id',org,'user_id',member,'mobile_allowed',false,'desktop_allowed',false),actor);
  exception when invalid_parameter_value then rejected:=true;end;
  if not rejected then raise exception 'empty platforms accepted';end if;
  -- Invalid edit-without-view matrix must be rejected.
  rejected:=false;
  begin perform private.access_admin('save_permission_profile',jsonb_build_object('organization_id',org,'name','temporary regression','level',4,'permissions','{"users":{"view":false,"edit":true}}'::jsonb),actor);
  exception when invalid_parameter_value then rejected:=true;end;
  if not rejected then raise exception 'invalid permission matrix accepted';end if;
  raise exception using errcode='ZX001',message='regression scenarios complete';
 exception when sqlstate 'ZX001' then null;
 end;
 if snapshot is distinct from (select jsonb_agg(to_jsonb(m) order by user_id) from public.organization_members m) then raise exception 'Test changed real memberships';end if;
end;$$;
