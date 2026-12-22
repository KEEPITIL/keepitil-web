// Thin Deno glue. See status.mjs for the logic and DEPLOY.md for the secrets. Merging this file does not deploy it.
import { handleStatus } from './status.mjs';

Deno.serve((req: Request) => handleStatus(req, {
  STRIPE_SECRET_KEY: Deno.env.get('STRIPE_SECRET_KEY') || '',
  SUPABASE_URL: Deno.env.get('SUPABASE_URL') || '',
  SUPABASE_ANON_KEY: Deno.env.get('SUPABASE_ANON_KEY') || '',
  SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '',
}, fetch));
