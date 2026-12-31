-- DRAFT, NOT APPLIED. Runs the recap-reconcile function every 30 minutes. Apply AFTER the function is deployed and the vault holds recap_reconcile_secret
-- (the same value as the function's RECAP_RECONCILE_SECRET). The job carries only that secret, never a service key. Rollback: 20261231210000_event_recap_reconcile_cron.rollback.sql.
begin;
do $g$ begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'recap_reconcile_secret') then raise exception 'vault secret recap_reconcile_secret is missing'; end if;
end $g$;
select cron.schedule('keepitil-recap-reconcile', '*/30 * * * *', $job$
  select net.http_post(
    url := 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/functions/v1/recap-reconcile',
    headers := jsonb_build_object('content-type', 'application/json', 'x-reconcile-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'recap_reconcile_secret')),
    body := '{}'::jsonb)
$job$);
commit;
