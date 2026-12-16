-- Additive monitoring only. No changes to Auth, projects, devices, licences or access handlers.
create table private.control_server_snapshots (
 day date primary key, measured_at timestamptz not null,
 bytes bigint not null check (bytes >= 0), files bigint not null check (files >= 0),
 counts jsonb not null, buckets jsonb not null
);
alter table private.control_server_snapshots enable row level security;
revoke all on private.control_server_snapshots from public, anon, authenticated;
create policy monitor_service_only on private.control_server_snapshots to service_role using (true) with check (true);

-- Invoker helper: only the guarded reader and PostgreSQL scheduler may use it.
create function private.control_server_sample() returns jsonb
language plpgsql security invoker set search_path='' as $$
declare folders jsonb;
begin
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'public',s.public,'files',s.files,'bytes',s.bytes) order by s.bytes desc,s.id),'[]'::jsonb)
 into folders from (
  select b.id,b.public,count(o.id) files,
   coalesce(sum(case when o.metadata->>'size' ~ '^[0-9]+$' then (o.metadata->>'size')::bigint else 0 end),0)::bigint bytes
  from storage.buckets b left join storage.objects o on o.bucket_id=b.id group by b.id,b.public
 ) s;
 return jsonb_build_object('scope','platform','measured_at',clock_timestamp(),'buckets',folders,
  'counts',jsonb_build_object(
   'projects',(select count(*) from public.projects where deleted_at is null),
   'points',(select count(*) from public.points where deleted_at is null),
   'photo_records',(select count(*) from public.photos where deleted_at is null)));
end $$;
revoke all on function private.control_server_sample() from public,anon,authenticated;

-- Internal collector: metadata only; no app user may execute it.
create function private.capture_control_server_snapshot() returns void
language plpgsql security invoker set search_path='' as $$
declare sample jsonb; total_bytes bigint; total_files bigint;
begin
 sample:=private.control_server_sample();
 select coalesce(sum((x->>'bytes')::bigint),0),coalesce(sum((x->>'files')::bigint),0)
 into total_bytes,total_files from jsonb_array_elements(sample->'buckets') x;
 insert into private.control_server_snapshots(day,measured_at,bytes,files,counts,buckets)
 values((now() at time zone 'America/Sao_Paulo')::date,(sample->>'measured_at')::timestamptz,total_bytes,total_files,sample->'counts',sample->'buckets')
 on conflict(day) do update set measured_at=excluded.measured_at,bytes=excluded.bytes,files=excluded.files,counts=excluded.counts,buckets=excluded.buckets;
 delete from private.control_server_snapshots where day<(now() at time zone 'America/Sao_Paulo')::date-89;
end $$;
revoke all on function private.capture_control_server_snapshot() from public,anon,authenticated;

-- Global view: requires active Master and a live session, both read from signed claims.
create function private.control_server_overview() returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid; session_claim text; sample jsonb; history jsonb;
begin
 actor:=auth.uid(); session_claim:=auth.jwt()->>'session_id';
 if actor is null or not private.access_master(actor) then
  raise exception using errcode='42501',message='Acesso exclusivo do Master.';
 end if;
 if session_claim is null or not exists(
  select 1 from auth.sessions s where s.id::text=session_claim and s.user_id=actor
  and (s.not_after is null or s.not_after>now())
 ) then
  raise exception using errcode='42501',message='Sessão revogada ou expirada. Entre novamente.';
 end if;
 sample:=private.control_server_sample();
 select coalesce(jsonb_agg(jsonb_build_object('day',s.day,'measured_at',s.measured_at,'bytes',s.bytes,'files',s.files) order by s.day),'[]'::jsonb)
 into history from private.control_server_snapshots s where s.day >=(now() at time zone 'America/Sao_Paulo')::date-89;
 return sample||jsonb_build_object('history',history,'billing_status','not_connected','backup_status','not_monitored','device_sync_status','not_connected');
end $$;
revoke all on function private.control_server_overview() from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.control_server_overview() to authenticated;

-- Public invoker wrapper delegates to the guarded private implementation.
create function public.gneves_server_overview() returns jsonb
language sql security invoker set search_path='' as $$select private.control_server_overview()$$;
revoke all on function public.gneves_server_overview() from public,anon;
grant execute on function public.gneves_server_overview() to authenticated;
comment on function public.gneves_server_overview() is 'Read-only global infrastructure overview, restricted to active Master with live Auth session.';
