// Optional reader: a language model that only READS text the fixed patterns could not read:
//   - enquiry values (it must give the exact words it read them from)
//   - a suggestion for the cause named in a free-text fix note
// Two possible readers, picked in this order:
//   1. the Claude API, when ANTHROPIC_API_KEY is set (in the environment or in the file .env next to package.json)
//   2. a small open model running on this machine (any server with the OpenAI chat format, e.g. llama.cpp's llama-server)
// It never decides anything. Every value it returns is checked in code before it is used (see ground* below):
// the quote must be in the text word for word, the number must be in the quote, units are converted here, not by the model.
// Without a reader the app works exactly as before.
import fs from 'node:fs';

// .env: plain KEY=value lines. Values already set in the environment win. The key is never logged or sent to the browser.
try { for (const line of fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/i); if (!m || line.trim().startsWith('#')) continue;
  if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2'); } } catch { /* no .env file */ }

const BASE = (process.env.LOCAL_MODEL_URL || 'http://127.0.0.1:8090/v1').replace(/\/$/, '');
const CLAUDE_URL = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '') + '/v1/messages';
const CLAUDE_MODEL = () => process.env.CLAUDE_MODEL || 'claude-fable-5-2';
const off = () => process.env.LOCAL_MODEL_OFF === '1';
const claudeKey = () => (off() || process.env.CLAUDE_OFF === '1') ? '' : (process.env.ANTHROPIC_API_KEY || '').trim();
/** name of the reader shown next to every value it read */
export const readerName = () => claudeKey() ? 'Claude' : 'local model';

export async function modelStatus() {
  if (off()) return { available: false, url: BASE, why: 'switched off' };
  if (claudeKey()) return { available: true, kind: 'claude', name: 'Claude', model: CLAUDE_MODEL() };
  try { const r = await fetch(BASE + '/models', { signal: AbortSignal.timeout(900) }); if (!r.ok) throw new Error(r.status);
    const id = (await r.json()).data?.[0]?.id || 'local model'; return { available: true, kind: 'local', name: 'Local model', url: BASE, model: String(id).split('/').pop().replace(/\.gguf$/i, '') }; }
  catch { return { available: false, url: BASE, why: 'no model server answering' }; }
}

const firstJSON = text => { const a = text.indexOf('{'), b = text.lastIndexOf('}'); if (a < 0 || b <= a) throw new Error('model gave no JSON'); return JSON.parse(text.slice(a, b + 1)); };

// Claude Messages API over plain fetch (this app has no dependencies). Thinking is always on for this model family, so
// max_tokens leaves room for it; effort is low because the task is copying values out of a short text.
async function askClaude(system, user) {
  const r = await fetch(CLAUDE_URL, { method: 'POST', signal: AbortSignal.timeout(Number(process.env.CLAUDE_TIMEOUT_MS) || 120000),
    headers: { 'content-type': 'application/json', 'x-api-key': claudeKey(), 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: CLAUDE_MODEL(), max_tokens: 4000, output_config: { effort: 'low' }, system, messages: [{ role: 'user', content: user }] }) });
  if (!r.ok) { let why = ''; try { why = (await r.json()).error?.message || ''; } catch { /* no body */ }
    throw new Error(r.status === 401 ? 'the Claude API did not accept the key' : r.status === 429 ? 'the Claude API is rate limiting' : `Claude API answered ${r.status}${why ? ': ' + why.slice(0, 120) : ''}`); }
  const m = await r.json(); if (m.stop_reason === 'refusal') throw new Error('Claude declined to read this text');
  if (m.stop_reason === 'max_tokens') throw new Error('Claude answer was cut off');
  return firstJSON((m.content || []).filter(b => b.type === 'text').map(b => b.text).join(''));
}

async function askJSON(system, user, max_tokens = 450) {
  if (claudeKey()) return askClaude(system, user);
  const r = await fetch(BASE + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(Number(process.env.LOCAL_MODEL_TIMEOUT_MS) || 180000),
    body: JSON.stringify({ model: process.env.LOCAL_MODEL || 'local', temperature: 0, max_tokens, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) });
  if (!r.ok) throw new Error('model server answered ' + r.status);
  return firstJSON((await r.json()).choices?.[0]?.message?.content || '');
}

// ------------------------------------------------------------------ checks in code (no model involved)
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  ein: 1, eine: 1, zwei: 2, drei: 3, vier: 4, 'fünf': 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, 'zwölf': 12, zwanzig: 20, 'dreißig': 30, vierzig: 40, 'fünfzig': 50, sechzig: 60 };
const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const numbersIn = q => [...norm(q).matchAll(/\d+(?:[.,]\d+)?/g)].map(m => parseFloat(m[0].replace(',', '.'))).concat(norm(q).split(/[^a-zäöüß]+/).filter(w => w in WORDS).map(w => WORDS[w]));
// the model may give a number as the word it read ("six"); the word is turned into a number here, in code
const toNum = v => typeof v === 'string' && v.trim().toLowerCase() in WORDS ? WORDS[v.trim().toLowerCase()] : Number(typeof v === 'string' ? v.replace(',', '.') : v);
const has = (q, v) => Number.isFinite(v) && numbersIn(q).some(n => Math.abs(n - v) < 1e-9);
const LEN = { mm: 1, cm: 10, m: 1000 }, RANGE = { mass_kg: [0.05, 1500], rate_per_min: [0.1, 200], dim: [20, 3000], stack_height_mm: [300, 4000], infeed_height_mm: [100, 2500], space: [1000, 50000] };
const within = (v, k) => v >= RANGE[k][0] && v <= RANGE[k][1];
const ENUM = { pallet_type: ['EUR', 'IND', 'HALF'], product_type: ['carton_closed', 'carton_open', 'bag', 'crate'] };
export const ASSIST_KEYS = ['product_type', 'mass_kg', 'rate_per_min', 'dims', 'stack_height_mm', 'pallet_type', 'infeed_height_mm', 'space'];

/** which of the values the concept needs are still missing after the fixed patterns */
export function missingKeys(parsed) { const f = parsed.fields; return ASSIST_KEYS.filter(k => k === 'dims' ? ['L', 'W', 'H'].some(d => !f[d]) : !f[k]); }

/** check one value the model returned against the text. Returns { ok, fields } or { ok: false, reason }. */
export function groundField(key, cand, text) {
  const bad = reason => ({ ok: false, key, reason, quote: cand?.quote ?? null });
  if (!cand || typeof cand !== 'object') return bad('nothing returned');
  const q = String(cand.quote || '').trim(); if (!q || q.length > 240) return bad('no usable quote');
  if (!norm(text).includes(norm(q))) return bad('the quoted words are not in the text');
  const mk = value => ({ value, source: 'customer', quote: q, via: readerName(), akey: key, raw: cand }), unit = String(cand.unit || '').toLowerCase();
  if (ENUM[key]) return ENUM[key].includes(cand.value) ? { ok: true, key, fields: { [key]: mk(cand.value) } } : bad('not one of the allowed values');
  if (key === 'dims') { const d = ['L', 'W', 'H'].map(k => toNum(cand[k])); if (!(unit in LEN)) return bad('unit not understood'); if (!d.every(v => has(q, v))) return bad('a number is not in the quoted words');
    const mm = d.map(v => v * LEN[unit]); if (!mm.every(v => within(v, 'dim'))) return bad('outside the plausible range');
    return { ok: true, key, fields: { L: mk(Math.max(mm[0], mm[1])), W: mk(Math.min(mm[0], mm[1])), H: mk(mm[2]) } }; }
  if (key === 'space') { const d = [toNum(cand.a), toNum(cand.b)]; if (!(unit in LEN)) return bad('unit not understood'); if (!d.every(v => has(q, v))) return bad('a number is not in the quoted words');
    const mm = d.map(v => v * LEN[unit]); if (!mm.every(v => within(v, 'space'))) return bad('outside the plausible range'); return { ok: true, key, fields: { space: mk([Math.max(...mm), Math.min(...mm)]) } }; }
  const v = toNum(cand.value); if (!has(q, v)) return bad('the number is not in the quoted words');
  let out;
  if (key === 'mass_kg') out = { kg: v, g: v / 1000, t: v * 1000 }[unit];
  else if (key === 'rate_per_min') out = { per_minute: v, per_hour: v / 60, seconds_per_unit: v > 0 ? 60 / v : NaN }[unit];
  else out = unit in LEN ? v * LEN[unit] : undefined;
  if (out === undefined || !Number.isFinite(out)) return bad('unit not understood');
  out = Math.round(out * 100) / 100; if (!within(out, key)) return bad('outside the plausible range');
  return { ok: true, key, fields: { [key]: mk(out) } };
}

/** check a cause suggestion for a fix note: must be one of the causes of this error code, with words that are in the note */
export function groundCause(cand, note, candidates) {
  if (!cand || !cand.cause) return null; const c = candidates.find(k => k.id === cand.cause), q = String(cand.quote || '').trim();
  if (!c || !q || !norm(note).includes(norm(q))) return null; return { cause: c.id, label: c.label, quote: q, by: readerName() };
}

// ------------------------------------------------------------------ the two reading tasks
const SPEC = {
  product_type: '{"value": "carton_closed" | "carton_open" | "bag" | "crate", "quote": "..."}',
  mass_kg: '{"value": number as written, "unit": "kg" | "g" | "t", "quote": "..."}   (weight of the heaviest unit)',
  rate_per_min: '{"value": number as written, "unit": "per_minute" | "per_hour" | "seconds_per_unit", "quote": "..."}   (how fast units arrive)',
  dims: '{"L": number, "W": number, "H": number, "unit": "mm" | "cm" | "m", "quote": "..."}   (outer size of one unit, numbers as written; H is the height)',
  stack_height_mm: '{"value": number as written, "unit": "mm" | "cm" | "m", "quote": "..."}   (height of the finished pallet stack)',
  pallet_type: '{"value": "EUR" | "IND" | "HALF", "quote": "..."}   (EUR = 1200x800, IND = 1200x1000, HALF = 800x600)',
  infeed_height_mm: '{"value": number as written, "unit": "mm" | "cm" | "m", "quote": "..."}   (height of the conveyor where units arrive)',
  space: '{"a": number, "b": number, "unit": "mm" | "cm" | "m", "quote": "..."}   (floor space available for the cell)',
};
export async function assistEnquiry(text, keys) {
  const sys = 'You read customer enquiries for robot palletising cells. You only copy what the text states. Do not convert units, do not calculate, do not guess. If the text does not state a value, return null for it. "quote" must be copied word for word from the text and must contain the number(s). Answer with one JSON object only.';
  const user = `Text:\n"""\n${text}\n"""\n\nReturn JSON with exactly these keys:\n${keys.map(k => `"${k}": ${SPEC[k]} or null`).join('\n')}`;
  const out = await askJSON(sys, user), accepted = {}, rejected = [];
  for (const k of keys) { if (out[k] == null) continue; const g = groundField(k, out[k], text); if (g.ok) Object.assign(accepted, g.fields); else rejected.push({ key: k, reason: g.reason, quote: g.quote }); }
  return { accepted, rejected };
}
export async function assistNote(note, candidates) {
  const sys = 'You read short maintenance notes (English or German) from a robot palletising cell and say which listed cause the note describes. If none fits clearly, answer {"cause": null}. "quote" must be words copied from the note. Answer with one JSON object only: {"cause": "<id>" or null, "quote": "..."}.';
  const user = `Note: """${note}"""\n\nCauses:\n${candidates.map(c => `${c.id}: ${c.label}`).join('\n')}`;
  return groundCause(await askJSON(sys, user, 120), note, candidates);
}

// ------------------------------------------------------------------ a change request for a trimmed part, in plain words
const PART_FIELDS = { slot: ['len', 'wid', 'r', 'from_centre'], hole: ['d', 'from_centre'] };
/** one edit the reader proposed, checked in code: the feature exists, the field fits it, the quote is in the text and holds the number */
export function groundPartEdit(e, text, part) {
  const f = part.features.find(x => x.id === e?.feature), q = String(e?.quote || ''), v = toNum(e?.value);
  if (!f) return { ok: false, reason: 'no such cut on the part' };
  if (!q || !norm(text).includes(norm(q))) return { ok: false, reason: 'the quoted words are not in the text', quote: q };
  if (e.op === 'remove') return { ok: true, feature: f.id, op: 'remove', quote: q };
  if (!PART_FIELDS[f.type].includes(e.field)) return { ok: false, reason: `a ${f.type} has no "${e.field}"`, quote: q };
  if (!has(q, Math.abs(v))) return { ok: false, reason: 'the number is not in the quoted words', quote: q };
  if (/\d\s*(cm|m|inch|in|")(\s|$)/.test(norm(q))) return { ok: false, reason: 'only millimetres are read', quote: q };
  return { ok: true, feature: f.id, field: e.field, mode: e.mode === 'add' ? 'add' : 'set', value: v, quote: q };
}
export async function assistPart(text, part) {
  const sys = 'You read a short change request for a carbon car part that a robot trims. You only copy what the text states: no calculating, no guessing, no unit conversion. For "20 mm wider" give mode "add" and value 20; for "20 mm narrower" mode "add" and value -20; for "150 mm wide" mode "set" and value 150. "quote" must be copied word for word from the text and contain the number. If both side intakes are meant, give one edit per intake. Answer with one JSON object only: {"laminate_mm": {"value": number, "quote": "..."} or null, "edits": [{"feature": "<id>", "field": "len" | "wid" | "r" | "d" | "from_centre", "mode": "set" | "add", "value": number, "quote": "..."}], "remove": [{"feature": "<id>", "quote": "..."}]}';
  const user = `Change request:\n"""\n${text}\n"""\n\nCuts on the part now (len = along the bumper, wid = across it, r = corner radius, d = diameter, from_centre = distance from the middle of the bumper, all mm):\n${part.features.map(f => `${f.id}: ${f.type} ${f.type === 'slot' ? `len ${f.len} wid ${f.wid} r ${f.r}` : `d ${f.d}`} from_centre ${Math.abs(f.cy)}`).join('\n')}\nLaminate now: ${part.laminate_mm} mm`;
  const out = await askJSON(sys, user, 500), accepted = [], rejected = [];
  if (out.laminate_mm) { const q = String(out.laminate_mm.quote || ''), v = toNum(out.laminate_mm.value); if (norm(text).includes(norm(q)) && has(q, v) && v > 0 && v <= 30) accepted.push({ op: 'laminate', value: v, quote: q }); else rejected.push({ what: 'laminate', reason: 'not word for word in the text', quote: q }); }
  for (const e of [...(out.edits || []), ...(out.remove || []).map(r => ({ ...r, op: 'remove' }))]) { const g = groundPartEdit(e, text, part); if (g.ok) accepted.push(g); else rejected.push({ what: `${e?.feature} ${e?.field || ''}`.trim(), reason: g.reason, quote: g.quote }); }
  return { accepted, rejected };
}
