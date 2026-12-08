// The local model is optional and only reads. These tests need no model: they test the checks in code that every
// model answer must pass, and that the app gives the same result as before when no model is running.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { freshState } from './helpers.mjs';
process.env.LOCAL_MODEL_OFF = '1'; freshState('model');
const { groundField, groundCause, missingKeys } = await import('../reader/local-model.mjs');
const S = await import('../service.mjs');
const text = fs.readFileSync(new URL('../data/enquiries/E5-messy.txt', import.meta.url), 'utf8');

test('a value is accepted only with a word-for-word quote that contains the number', () => {
  assert.equal(groundField('mass_kg', { value: 14, unit: 'kg', quote: 'weighs about 14 kilos' }, text).fields.mass_kg.value, 14);
  assert.equal(groundField('mass_kg', { value: 14, unit: 'kg', quote: 'each case weighs 14 kg' }, text).ok, false, 'quote not in the text');
  assert.equal(groundField('mass_kg', { value: 41, unit: 'kg', quote: 'weighs about 14 kilos' }, text).ok, false, 'number not in the quote');
  assert.equal(groundField('mass_kg', { value: 14, unit: 'stone', quote: 'weighs about 14 kilos' }, text).ok, false, 'unknown unit');
});
test('units are converted in code, not by the model', () => {
  assert.equal(groundField('rate_per_min', { value: 7.5, unit: 'seconds_per_unit', quote: 'every 7.5 seconds' }, text).fields.rate_per_min.value, 8);
  assert.equal(groundField('rate_per_min', { value: 8, unit: 'per_minute', quote: 'every 7.5 seconds' }, text).ok, false, 'a converted number is refused');
  const d = groundField('dims', { L: 40, W: 30, H: 28, unit: 'cm', quote: '40 cm long, 30 cm wide and 28 cm tall' }, text).fields;
  assert.deepEqual([d.L.value, d.W.value, d.H.value], [400, 300, 280]);
  assert.deepEqual(groundField('space', { a: 6, b: 5, unit: 'm', quote: 'six by five metres' }, text).fields.space.value, [6000, 5000]);
  assert.equal(groundField('stack_height_mm', { value: 16, unit: 'm', quote: '1.6 metres' }, text).ok, false);
});
test('implausible values and unknown categories are refused', () => {
  assert.equal(groundField('mass_kg', { value: 14, unit: 't', quote: 'weighs about 14 kilos' }, text).ok, false);
  assert.equal(groundField('pallet_type', { value: 'US', quote: 'Euro pallets' }, text).ok, false);
});
test('without a model the loosely written enquiry asks for input, as before', async () => {
  const r = await S.enquiryAssisted(text); assert.equal(r.model.used, false); assert.equal(r.analysis.status, 'need_input');
});
test('model-read values are checked again on release; a changed value does not get through', () => {
  const ok = k => groundField(k.key, k.raw, text).fields;
  const assisted = Object.assign({}, ...[
    { key: 'product_type', raw: { value: 'carton_closed', quote: 'sealed cardboard cases' } }, { key: 'mass_kg', raw: { value: 14, unit: 'kg', quote: 'weighs about 14 kilos' } },
    { key: 'rate_per_min', raw: { value: 7.5, unit: 'seconds_per_unit', quote: 'every 7.5 seconds' } }, { key: 'dims', raw: { L: 40, W: 30, H: 28, unit: 'cm', quote: '40 cm long, 30 cm wide and 28 cm tall' } },
    { key: 'stack_height_mm', raw: { value: 1.6, unit: 'm', quote: '1.6 metres tall' } }, { key: 'infeed_height_mm', raw: { value: 80, unit: 'cm', quote: 'sits 80 cm above the floor' } },
    { key: 'space', raw: { a: 6, b: 5, unit: 'm', quote: 'six by five metres' } }].map(ok));
  assert.equal(S.enquiry(text, [], assisted).analysis.status, 'concept_ready');
  const tampered = structuredClone(assisted); tampered.mass_kg.value = 2;                       // the shown value is changed, the raw answer is not
  assert.equal(S.enquiry(text, [], tampered).parsed.fields.mass_kg.value, 14, 'value is recomputed from the quote, not trusted');
  const forged = structuredClone(assisted); forged.mass_kg.raw = { value: 2, unit: 'kg', quote: 'weighs about 2 kilos' };
  assert.equal(S.enquiry(text, [], forged).parsed.fields.mass_kg, undefined, 'a quote that is not in the text is dropped');
  const regexWins = S.enquiry('Cartons, 14 kg each. ' + text, [], { mass_kg: { akey: 'mass_kg', raw: { value: 7.5, unit: 'kg', quote: '7.5' } } });
  assert.equal(regexWins.parsed.fields.mass_kg.via, undefined, 'a value the fixed rules read is never overwritten');
});
test('a cause suggestion must be a cause of this error code and quote the note', () => {
  const c = [{ id: 'hose_leak', label: 'Vacuum hose or fitting leaking' }];
  assert.equal(groundCause({ cause: 'hose_leak', quote: 'pipe was split' }, 'the pipe was split near the wrist', c).cause, 'hose_leak');
  assert.equal(groundCause({ cause: 'drive_fault', quote: 'pipe was split' }, 'the pipe was split', c), null);
  assert.equal(groundCause({ cause: 'hose_leak', quote: 'hose was leaking' }, 'the pipe was split', c), null);
  assert.deepEqual(missingKeys({ fields: {} }).length, 8);
});

// The Claude API reader, with the network replaced by a fixed answer: its values pass the same checks in code.
test('a Claude answer is used only where the quote and the number are in the text', async () => {
  const real = globalThis.fetch, env = { ...process.env }; let sent;
  process.env.LOCAL_MODEL_OFF = '0'; process.env.ANTHROPIC_API_KEY = 'test-key';
  globalThis.fetch = async (url, o) => { sent = { url: String(url), headers: o.headers, body: JSON.parse(o.body) };
    return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify({
      mass_kg: { value: 14, unit: 'kg', quote: 'weighs about 14 kilos' }, space: { a: 'six', b: 'five', unit: 'm', quote: 'six by five metres' },
      rate_per_min: { value: 8, unit: 'per_minute', quote: 'every 7.5 seconds' }, stack_height_mm: { value: 1.9, unit: 'm', quote: 'pallets are 1.9 metres tall' } }) }] }), { status: 200 }); };
  try { const r = await S.enquiryAssisted(text);
    assert.match(sent.url, /\/v1\/messages$/); assert.equal(sent.headers['x-api-key'], 'test-key'); assert.equal(sent.body.temperature, undefined);
    assert.equal(r.model.kind, 'claude'); assert.deepEqual(r.model.accepted.sort(), ['mass_kg', 'space']);
    assert.deepEqual(r.model.rejected.map(x => x.key).sort(), ['rate_per_min', 'stack_height_mm']);
    assert.equal(r.parsed.fields.mass_kg.via, 'Claude'); assert.ok(!JSON.stringify(r).includes('test-key'), 'the key never leaves the reader');
  } finally { globalThis.fetch = real; process.env.LOCAL_MODEL_OFF = '1'; if (env.ANTHROPIC_API_KEY === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY; }
});
test('if the Claude API fails, the result is the same as without a reader', async () => {
  const real = globalThis.fetch, key = process.env.ANTHROPIC_API_KEY; process.env.LOCAL_MODEL_OFF = '0'; process.env.ANTHROPIC_API_KEY = 'test-key';
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'invalid x-api-key' } }), { status: 401 });
  try { const r = await S.enquiryAssisted(text); assert.equal(r.model.used, false); assert.match(r.model.error, /did not accept the key/); assert.equal(r.analysis.status, 'need_input'); }
  finally { globalThis.fetch = real; process.env.LOCAL_MODEL_OFF = '1'; if (key === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = key; }
});
