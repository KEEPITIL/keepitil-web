// UNDEPLOYED. See reconcile.mjs. Needs migration 20261231170000_event_recap first. Deploy (KODE, only with Joe's OK):
//   supabase functions deploy recap-reconcile --no-verify-jwt --project-ref ovmqtzjfpzrbzrlkxwgw
// Secret: RECAP_RECONCILE_SECRET (the same value goes into the vault as recap_reconcile_secret for the cron job). The cron job never sees a service key.
import { handleReconcile } from './reconcile.mjs';

Deno.serve((req: Request) => handleReconcile(req, {
  SUPABASE_URL: Deno.env.get('SUPABASE_URL') || '',
  SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '',
  RECAP_RECONCILE_SECRET: Deno.env.get('RECAP_RECONCILE_SECRET') || '',
}, fetch));
