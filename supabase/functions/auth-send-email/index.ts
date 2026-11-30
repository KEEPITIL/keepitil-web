// Scaffold only (draft, NOT deployed, hook NOT enabled). See hook.mjs and docs/auth-email/SEND_EMAIL_HOOK.md.
// verify_jwt must be off: Supabase Auth signs the call with the hook secret (Standard Webhooks), not a JWT.
import { handleHook } from './hook.mjs';

Deno.serve((req: Request) => handleHook(req, {
  SEND_EMAIL_HOOK_SECRET: Deno.env.get('SEND_EMAIL_HOOK_SECRET') || '',
  RESEND_API_KEY: Deno.env.get('RESEND_API_KEY') || '',
  SUPABASE_URL: Deno.env.get('SUPABASE_URL') || '',
  AUTH_BASE_URL: Deno.env.get('AUTH_BASE_URL') || '',
  FMW_MAIL_PROVIDER: Deno.env.get('FMW_MAIL_PROVIDER') || '',
  FMW_RESEND_API_KEY: Deno.env.get('FMW_RESEND_API_KEY') || '',
  FMW_FROM_ADDRESS: Deno.env.get('FMW_FROM_ADDRESS') || '',
  FMW_REPLY_TO: Deno.env.get('FMW_REPLY_TO') || '',
  CF_ACCOUNT_ID: Deno.env.get('CF_ACCOUNT_ID') || '',
  CF_EMAIL_TOKEN: Deno.env.get('CF_EMAIL_TOKEN') || '',
}, fetch));
