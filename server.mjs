// Optimus: local server. Serves the interface from ui/ and a small JSON API over service.mjs.
// No dependencies; runs offline. node server.mjs [port]
import http from 'node:http'; import crypto from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import * as S from './service.mjs';
import { ROOT, DATA, readText } from './cell-model/data.mjs';
import { loadState, saveState } from './cell-model/cell.mjs';
import { catalogue } from './stops/diagnose.mjs';
import { modelStatus } from './reader/local-model.mjs';
import { trimView, trimProposal, trimRelease, trimRead } from './trim/service.mjs';
import { replayNights, morningReport } from './night/shift.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 4173), CELL = 'cell-001';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
const presets = () => ({
  enquiries: [
    { id: 'E1', title: 'Cartons, 14 kg, 8 per minute (the brief)', text: readText('enquiries/E1-cartons.txt'), reply: readText('enquiries/E1-reply.txt') },
    { id: 'E2', title: 'Bags, 50 kg, 30 per minute (cannot be done)', text: readText('enquiries/E2-infeasible.txt') },
    { id: 'E3', title: 'Small cartons, 3 x 3 m of floor (no room)', text: readText('enquiries/E3-small.txt') },
    { id: 'E4', title: 'Open meat trays, washdown area', text: readText('enquiries/E4-food.txt') },
    { id: 'E5', title: 'Written loosely (needs the model reader)', text: readText('enquiries/E5-messy.txt') },
  ],
  variants: [
    { id: 'B', name: 'Part B: taller, heavier', H: 320, mass_kg: 15 },
    { id: 'C', name: 'Part C: other footprint', L: 380, W: 260, H: 280 },
    { id: 'D', name: 'Part A stacked to 2.5 m', H: 280, stack_height_mm: 2500 },
    { id: 'E', name: 'Part E: 19 kg', mass_kg: 19 },
    { id: 'F', name: 'Part F: small carton', L: 250, W: 200, H: 200, mass_kg: 5 },
  ],
  stops: [
    { id: 'S1', title: 'E-101 vacuum not reached, weak vacuum', code: 'E-101', step: 60, signals: { vacuum_kpa: 31, air_bar: 6.2 } },
    { id: 'S2', title: 'E-101 no vacuum at all (try after releasing a variant)', code: 'E-101', step: 60, signals: { vacuum_kpa: 2, air_bar: 6.2 } },
    { id: 'S3', title: 'E-101 with low air pressure', code: 'E-101', step: 60, signals: { vacuum_kpa: 28, air_bar: 4.1 } },
    { id: 'S4', title: 'E-201 no part at infeed', code: 'E-201', step: 20, signals: {} },
    { id: 'S5', title: 'E-302 light curtain at pallet station', code: 'E-302', step: null, signals: {} },
    { id: 'S6', title: 'E-303 emergency stop circuit fault', code: 'E-303', step: null, signals: {} },
    { id: 'S7', title: 'E-401 collision while placing', code: 'E-401', step: 100, signals: {} },
  ],
  codes: Object.fromEntries(Object.entries(catalogue().codes).map(([k, v]) => [k, v.text])),
});
const cellOrNull = () => loadState().cells[CELL] || null;
const openStop = () => { const s = loadState(); const o = (s.stops[CELL] || []).filter(x => x.status === 'open').pop(); return o ? S.stopView(CELL, o.id) : null; };
const api = {
  'GET /api/state': () => ({ cell: cellOrNull(), stop: cellOrNull() ? openStop() : null, weak: cellOrNull()?.commissioned ? S.weakPoints(CELL) : null, elements: cellOrNull() ? S.programElements(CELL) : {} }),
  'GET /api/presets': presets,
  'GET /api/rules': () => S.learned(),
  'GET /api/robots': () => JSON.parse(readText('robots.json')),
  'GET /api/history': () => S.stopHistory(CELL).slice(0, 60),
  'GET /api/model': () => modelStatus(),
  'POST /api/enquiry': b => S.enquiryAssisted(b.text || '', b.answers || []),
  'POST /api/release': b => S.releaseConcept({ text: b.text, answers: b.answers || [], assisted: b.assisted || {}, by: b.by, accept_assumptions: !!b.accept_assumptions, id: CELL }),
  'POST /api/commission': () => S.commission(CELL),
  'POST /api/variant/propose': b => S.variantProposal(CELL, b.variant),
  'POST /api/variant/release': b => S.variantRelease(CELL, b.variant, { by: b.by }).cell,
  'POST /api/touchup': b => S.touchUp(CELL, b.element, Number(b.value), { by: b.by, reason: b.reason }),
  'POST /api/cycles': b => S.runCycles(CELL, Number(b.n) || 0),
  'POST /api/stop/report': b => S.reportStop(CELL, b),
  'POST /api/stop/answer': b => S.answerCheck(CELL, b.stop, b.check, b.answer),
  'POST /api/stop/resolve': b => S.resolveStopAssisted(CELL, b.stop, b),
  'POST /api/stop/abandon': b => { const s = loadState(); const st = s.stops[CELL].find(x => x.id === b.stop); if (st && st.status === 'open') { st.status = 'handed_over'; st.note = ''; } saveState(s); return { ok: true }; },
  'GET /api/trim/state': () => trimView(),
  'POST /api/trim/read': b => trimRead(b.text),
  'POST /api/trim/propose': b => trimProposal(b.part),
  'POST /api/trim/release': b => trimRelease(b.part, { by: b.by }),
  'GET /api/night': (_, q) => q.get('interval') ? replayNights({ intervalMin: Number(q.get('interval')) }) : morningReport(),
  'POST /api/reset': () => { saveState({ cells: {}, stops: {}, learned_causes: {}, seq: 0 }); return { ok: true }; },
};
// Headers on every response: the page loads only its own scripts and styles, and is never framed or sniffed.
// The one inline script, the import map for the vendored three.js, is allowed by its hash and nothing else inline is.
const UI = path.join(ROOT, 'ui');
const importMap = /<script type="importmap">([\s\S]*?)<\/script>/.exec(fs.readFileSync(path.join(UI, 'index.html'), 'utf8'))?.[1] ?? '';
const SECURITY = {
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
  'content-security-policy': `default-src 'self'; script-src 'self' 'sha256-${crypto.createHash('sha256').update(importMap).digest('base64')}'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'`,
};
const MAX_BODY = 2e6; // bytes; larger requests are refused with 413
const ROUTES = new Set(Object.keys(api).map(k => k.split(' ')[1]));

/** The request handler, exported so the tests can run it on a free port without touching the demo state. */
export function handle(req, res) {
  const url = new URL(req.url, 'http://x'), key = `${req.method} ${url.pathname}`;
  const send = (code, body, type = 'application/json', extra = {}) => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...SECURITY, ...extra });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
  };
  if (api[key]) {
    const chunks = []; let size = 0, tooBig = false;
    req.on('data', d => { size += d.length; if (size > MAX_BODY) tooBig = true; else chunks.push(d); });
    req.on('end', async () => {
      if (tooBig) return send(413, { error: 'request body too large' });
      let body = {};
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw) { try { body = JSON.parse(raw); } catch { return send(400, { error: 'request body is not valid JSON' }); } }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'request body must be a JSON object' });
      try { send(200, (await api[key](body, url.searchParams)) ?? {}); } catch (e) { send(400, { error: e.message }); }
    });
    return;
  }
  if (ROUTES.has(url.pathname)) return send(405, { error: 'method not allowed' }, 'application/json', { allow: Object.keys(api).filter(k => k.endsWith(' ' + url.pathname)).map(k => k.split(' ')[0]).join(', ') });
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'method not allowed', 'text/plain', { allow: 'GET, HEAD' });
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1), file = path.join(UI, path.normalize(rel));
  if (!file.startsWith(UI + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(404, 'not found', 'text/plain');
  send(200, req.method === 'HEAD' ? '' : fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
}
/** Starts the server on the loopback address only; it is a local tool and is never reachable from the network. */
export const start = (port = PORT) => http.createServer(handle).listen(port, '127.0.0.1');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start().on('listening', () => console.log(`Optimus running at http://localhost:${PORT}`));
