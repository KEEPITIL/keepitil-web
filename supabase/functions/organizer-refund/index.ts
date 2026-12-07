// UNDEPLOYED. See refund.mjs. Deploy (KODE, only after Joe approves): supabase functions deploy organizer-refund --project-ref ovmqtzjfpzrbzrlkxwgw
// verify_jwt can stay ON (the function also checks the user itself). Secrets: STRIPE_SECRET_KEY, ORGANIZER_REFUNDS_ENABLED=true (off by default), ORGANIZER_REFUNDS_LIVE_OK=true (only for live keys).
import { handleRefund } from './refund.mjs';

Deno.serve((req: Request) => handleRefund(req, {
  STRIPE_SECRET_KEY: Deno.env.get('STRIPE_SECRET_KEY') || '',
  SUPABASE_URL: Deno.env.get('SUPABASE_URL') || '',
  SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '',
  ORGANIZER_REFUNDS_ENABLED: Deno.env.get('ORGANIZER_REFUNDS_ENABLED') || '',
  ORGANIZER_REFUNDS_LIVE_OK: Deno.env.get('ORGANIZER_REFUNDS_LIVE_OK') || '',
}, fetch));
