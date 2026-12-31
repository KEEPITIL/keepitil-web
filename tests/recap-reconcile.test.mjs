// recap-reconcile: the scheduled clean-up, against a fake fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleReconcile } from '../supabase/functions/recap-reconcile/reconcile.mjs';
const SECRET = 's'.repeat(40);
const ENV = { SUPABASE_URL: 'https://x.test', SUPABASE_SERVICE_ROLE_KEY: 'srv', RECAP_RECONCILE_SECRET: SECRET };
const res = (b, status = 200) => new Response(JSON.stringify(b), { status });
function world({ paths = ['a/event-recaps/1.jpg', 'a/event-recaps/2.jpg'], del = () => res({}), left = 0 } = {}) {
  const calls = [];
  const fetch = async (url, init) => { calls.push([init.method, url.slice(ENV.SUPABASE_URL.length)]);
    if (url.endsWith('reconcile_list')) return res({ ok: true, paths });
    if (url.endsWith('reconcile_done')) return res({ ok: true, forgotten: 1, left });
    return del(url); };
  const run = async (secret = SECRET, env = ENV) => { const r = await handleReconcile(new Request('https://f.test', { method: 'POST', headers: { 'x-reconcile-secret': secret } }), env, fetch); return [r.status, await r.json()]; };
  return { calls, run };
}
test('without the right secret nothing is read or deleted', async () => {
  for (const [secret, env] of [['', ENV], ['s'.repeat(39), ENV], ['t'.repeat(40), ENV], [SECRET, { ...ENV, RECAP_RECONCILE_SECRET: '' }], ['abc', { ...ENV, RECAP_RECONCILE_SECRET: 'abc' }]]) {
    const w = world(); const [s] = await w.run(secret, env); assert.ok(s === 403 || s === 503); assert.equal(w.calls.length, 0);
  }
});
test('deletes what the database lists, then has the database verify', async () => {
  const w = world(); assert.deepEqual(await w.run(), [200, { ok: true, tried: 2, failed: 0, forgotten: 1, left: 0 }]);
  assert.deepEqual(w.calls.map((c) => c[0] + ' ' + c[1]), ['POST /rest/v1/rpc/kil_recap_reconcile_list', 'DELETE /storage/v1/object/chat-images/a/event-recaps/1.jpg', 'DELETE /storage/v1/object/chat-images/a/event-recaps/2.jpg', 'POST /rest/v1/rpc/kil_recap_reconcile_done']);
});
test('a failed or timed-out delete does not stop the rest, and the run reports what is left', async () => {
  let n = 0; const w = world({ del: () => { if (++n === 1) throw new Error('timeout'); return res({}, 500); }, left: 2 });
  assert.deepEqual(await w.run(), [500, { ok: true, tried: 2, failed: 2, forgotten: 1, left: 2 }]);
});
