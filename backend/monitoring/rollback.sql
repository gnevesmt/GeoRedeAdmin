-- Disables this feature only; leaves the App, Office, Control access and data intact.
select cron.unschedule(jobid) from cron.job where jobname='gneves-server-monitor-hourly';
drop function if exists public.gneves_server_overview();
drop function if exists private.control_server_overview();
drop function if exists private.capture_control_server_snapshot();
drop function if exists private.control_server_sample();
-- Keep private.control_server_snapshots for diagnostics. Do not drop other jobs/extensions.
