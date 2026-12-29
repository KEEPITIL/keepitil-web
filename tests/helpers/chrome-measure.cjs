// Opt-in real-Chrome measurement for layout tests (no npm dependency: Chrome's DevTools protocol over Node's built-in WebSocket).
// Runs only when KIL_CHROME points at a Chrome binary, so CI skips it, the same way tests/nav-first-paint.test.cjs skips without puppeteer-core:
//   KIL_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node --test tests/<file>.test.cjs
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const CHROME = process.env.KIL_CHROME && fs.existsSync(process.env.KIL_CHROME) ? process.env.KIL_CHROME : '';
const SKIP = CHROME && typeof WebSocket === 'function' ? false : 'set KIL_CHROME to a Chrome binary to run the real-browser measurement';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };

// overlays: { '/organizer-fees.html': '<html…>' } replaces what the server answers for that path (used by negative controls).
function serve(overlays = {}) {
  const srv = http.createServer((q, r) => {
    let u = decodeURIComponent(q.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html';
    const ov = overlays[u] != null ? u : overlays[u + '.html'] != null ? u + '.html' : null;
    if (ov) { r.writeHead(200, { 'content-type': TYPES[path.extname(ov)] || 'text/html' }); return r.end(overlays[ov]); }
    let f = path.join(ROOT, u); if ((!fs.existsSync(f) || fs.statSync(f).isDirectory()) && fs.existsSync(f + '.html')) f += '.html';   // like GitHub Pages: /privacy is privacy.html even beside privacy/
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  });
  return new Promise((res) => srv.listen(0, '127.0.0.1', () => res(srv)));
}

// Opens url at width x height (mobile metrics under 768) and returns the value of expr (evaluated after settleMs).
async function measure(urlPath, width, expr, { overlays = {}, height = 900, settleMs = 1200, touch = false } = {}) {
  const srv = await serve(overlays), base = 'http://127.0.0.1:' + srv.address().port;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kil-chrome-'));
  const ch = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + dir, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const wsUrl = await new Promise((res, rej) => { let buf = ''; const t = setTimeout(() => rej(new Error('Chrome did not start')), 20000);
      ch.stderr.on('data', (d) => { buf += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf); if (m) { clearTimeout(t); res(m[1]); } }); });
    const ws = new WebSocket(wsUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const wait = new Map(), events = [];
    ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id && wait.has(j.id)) { wait.get(j.id)(j); wait.delete(j.id); } else events.push(j); };
    const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const n = ++id; wait.set(n, (j) => (j.error ? rej(new Error(method + ': ' + j.error.message)) : res(j.result))); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 }, sessionId);
    await send('Page.enable', {}, sessionId);
    if (touch) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
    await send('Page.navigate', { url: base + urlPath }, sessionId);
    for (let i = 0; i < 100 && !events.some((e) => e.method === 'Page.loadEventFired'); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, settleMs));
    const evaluate = async (e) => { const out = await send('Runtime.evaluate', { expression: '(' + e + ')', returnByValue: true, awaitPromise: true }, sessionId);
      if (out.exceptionDetails) throw new Error('page expression failed: ' + JSON.stringify(out.exceptionDetails).slice(0, 300)); return out.result.value; };
    // expr may be a function: it gets { evaluate, screenshot } and drives several steps (screenshot(clip) returns a PNG data: URL).
    const screenshot = async (clip) => 'data:image/png;base64,' + (await send('Page.captureScreenshot', { format: 'png', clip: Object.assign({ scale: 1 }, clip) }, sessionId)).data;
    const value = typeof expr === 'function' ? await expr({ evaluate, screenshot, send: (m, p) => send(m, p, sessionId) }) : await evaluate(expr);
    ws.close(); return value;
  } finally { ch.kill('SIGKILL'); srv.close(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* Chrome may still hold files */ } }
}
module.exports = { SKIP, measure, ROOT };
