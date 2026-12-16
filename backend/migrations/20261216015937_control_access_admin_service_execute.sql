-- The public RPC uses SECURITY INVOKER and calls this private SECURITY DEFINER function.
-- Renaming the old implementation preserved its grant, but the new function needs its own.
-- Keep the public clients excluded; only the trusted backend receives EXECUTE.
grant execute on function private.access_admin(text,jsonb,uuid) to service_role;
