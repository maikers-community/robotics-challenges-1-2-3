// The HTTP layer: routing, refusals and headers. Runs the real handler on a free loopback port with its own state file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshState } from './helpers.mjs';

process.env.LOCAL_MODEL_OFF = '1';
freshState('server');
const { start } = await import('../server.mjs');
let server, base;
before(async () => { server = start(0); await new Promise(r => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => server.close());
const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', body, headers });

test('server listens on the loopback address only', () => {
  assert.equal(server.address().address, '127.0.0.1');
});
test('the page is served with headers that forbid framing, sniffing and foreign scripts', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  const html = await r.text();
  assert.match(html, /Optimus/);
  // the only inline script is the import map, and the policy allows exactly that one by its hash
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.equal(inline.length, 1);
  const { createHash } = await import('node:crypto');
  assert.ok(r.headers.get('content-security-policy').includes(`'sha256-${createHash('sha256').update(inline[0]).digest('base64')}'`));
  assert.doesNotMatch(r.headers.get('content-security-policy'), /script-src[^;]*unsafe-inline/);
});
test('files outside ui/ are never served, however the path is written', async () => {
  for (const p of ['/../package.json', '/..%2f.env', '/%2e%2e/.env', '/..%5c.env', '/vendor/../../.env', '//etc/passwd', '/.env']) {
    const r = await fetch(base + p);
    assert.equal(r.status, 404, p);
    assert.doesNotMatch(await r.text(), /ANTHROPIC|"scripts"|root:/, p);
  }
});
test('a directory is not listed', async () => {
  assert.equal((await fetch(base + '/vendor')).status, 404);
});
test('API answers JSON; presets carry the five enquiries', async () => {
  const r = await fetch(base + '/api/presets');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /application\/json/);
  assert.equal((await r.json()).enquiries.length, 5);
});
test('the model status never contains a key', async () => {
  const text = await (await fetch(base + '/api/model')).text();
  assert.doesNotMatch(text, /sk-ant-|api[_-]?key"\s*:\s*"[^"]/i);
});
test('wrong method on an API route is refused with 405 and the allowed method', async () => {
  const r = await fetch(base + '/api/reset');
  assert.equal(r.status, 405);
  assert.equal(r.headers.get('allow'), 'POST');
  assert.equal((await fetch(base + '/app.js', { method: 'DELETE' })).status, 405);
});
test('a body that is not a JSON object is refused with 400, not a crash', async () => {
  for (const body of ['{not json', '[1,2]', 'null', '"text"']) {
    const r = await post('/api/enquiry', body);
    assert.equal(r.status, 400, body);
    assert.ok((await r.json()).error);
  }
  assert.equal((await fetch(base + '/api/presets')).status, 200, 'server still answers');
});
test('a body over the size limit is refused with 413', async () => {
  const r = await post('/api/enquiry', JSON.stringify({ text: 'x'.repeat(2.1e6) }));
  assert.equal(r.status, 413);
});
test('an engine error becomes a 400 with its message', async () => {
  const r = await post('/api/variant/propose', JSON.stringify({ variant: { H: 300 } }));
  assert.equal(r.status, 400);
  assert.ok((await r.json()).error.length > 0);
});
test('an enquiry posted over HTTP comes back computed', async () => {
  const { enquiries } = await (await fetch(base + '/api/presets')).json();
  const r = await post('/api/enquiry', JSON.stringify({ text: enquiries[0].text, answers: [enquiries[0].reply] }));
  assert.equal(r.status, 200);
  const a = await r.json();
  assert.ok(a && typeof a === 'object' && Object.keys(a).length > 0);
});
test('the night replay is served: one summary per watch interval, or the rows for one interval', async () => {
  const all = await (await fetch(base + '/api/night')).json();
  assert.deepEqual(all.map(x => x.interval_min), [15, 30, 60]);
  const one = await (await fetch(base + '/api/night?interval=15')).json();
  assert.ok(one.rows.length > 0 && one.error_rate);
  assert.equal((await fetch(base + '/api/night?interval=7')).status, 400);
});
