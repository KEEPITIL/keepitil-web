-- Rollback of 20261231210000_event_recap_reconcile_cron.
select cron.unschedule('keepitil-recap-reconcile') where exists (select 1 from cron.job where jobname = 'keepitil-recap-reconcile');
