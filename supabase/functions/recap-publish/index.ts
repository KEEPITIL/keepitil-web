// UNDEPLOYED. See publish.mjs. Needs migration 20261231170000_event_recap (DRAFT) first. Deploy (KODE, only with Joe's OK):
//   supabase functions deploy recap-publish --project-ref ovmqtzjfpzrbzrlkxwgw      (verify_jwt stays ON)
import jpegjs from 'npm:jpeg-js@0.4.4';
import { handlePublish } from './publish.mjs';

Deno.serve((req: Request) => handlePublish(req, {
  SUPABASE_URL: Deno.env.get('SUPABASE_URL') || '',
  SUPABASE_ANON_KEY: Deno.env.get('SUPABASE_ANON_KEY') || '',
  SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '',
}, fetch, jpegjs));
