// Supabase secrets are project-wide: stripe-webhook (the platform endpoint) already reads STRIPE_WEBHOOK_SECRET.
// The Connect endpoint has its own signing secret, so connect-webhook must read a different name or one endpoint breaks the other.
// (tests/connect-webhook.test.mjs holds the handler tests; CI runs assets/js/*.test.mjs, so this guard lives here.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../supabase/functions/connect-webhook/index.ts', import.meta.url), 'utf8');
const probe = (s) => /Deno\.env\.get\('STRIPE_CONNECT_WEBHOOK_SECRET'\)/.test(s) && !/Deno\.env\.get\(['"]STRIPE_WEBHOOK_SECRET['"]\)/.test(s);

test('connect-webhook reads STRIPE_CONNECT_WEBHOOK_SECRET, never the platform STRIPE_WEBHOOK_SECRET', () => {
  assert.equal(probe(SRC), true);
});

test('NEGATIVE CONTROL: the old shared name fails the probe', () => {
  assert.equal(probe(SRC.replace("'STRIPE_CONNECT_WEBHOOK_SECRET'", "'STRIPE_WEBHOOK_SECRET'")), false);
});

test('DEPLOY.md tells Joe the new name and warns off the platform one', () => {
  const doc = readFileSync(new URL('../../supabase/functions/connect-webhook/DEPLOY.md', import.meta.url), 'utf8');
  assert.match(doc, /supabase secrets set STRIPE_CONNECT_WEBHOOK_SECRET=whsec_/);
  assert.doesNotMatch(doc, /secrets set STRIPE_WEBHOOK_SECRET=/);
});
