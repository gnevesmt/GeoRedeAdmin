-- Run as PostgreSQL administrator after the monitoring migration. This schedules
-- only metadata sampling, not backups. No service keys or HTTP calls are needed.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('gneves-server-monitor-hourly','7 * * * *','select private.capture_control_server_snapshot();');
select private.capture_control_server_snapshot();
