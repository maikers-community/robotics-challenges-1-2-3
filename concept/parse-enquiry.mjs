// Reads a free-text enquiry (EN/DE) into requirement fields. Deterministic keyword/number reader:
// every value keeps the text snippet it came from. Nothing is assumed here — missing stays missing.
const num = s => parseFloat(String(s).replace(/\.(?=\d{3}\b)/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.'));
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
  ein: 1, eine: 1, zwei: 2, drei: 3, vier: 4, 'fünf': 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, 'zwölf': 12 };
const N = `(\\d+(?:[.,]\\d+)?|${Object.keys(WORDS).join('|')})`;
const val = s => (s.toLowerCase() in WORDS ? WORDS[s.toLowerCase()] : num(s));
const toMm = (v, u) => ({ mm: 1, cm: 10, m: 1000 })[u.toLowerCase()] * v;

export function parseEnquiry(text) {
  const t = text.replace(/\s+/g, ' '), f = {}, set = (k, value, m) => { if (f[k] === undefined) f[k] = { value, source: 'customer', quote: (m[0] || '').trim() }; };
  let m;
  // dimensions L x W x H
  const dimRe = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*(mm|cm|m)?\\s*[x×*]\\s*(\\d+(?:[.,]\\d+)?)\\s*(mm|cm|m)?\\s*[x×*]\\s*(\\d+(?:[.,]\\d+)?)\\s*(mm|cm|m)\\b`, 'i');
  if ((m = t.match(dimRe))) {
    const u = m[6]; const d = [toMm(num(m[1]), m[2] || u), toMm(num(m[3]), m[4] || u), toMm(num(m[5]), u)];
    set('L', Math.max(d[0], d[1]), m); set('W', Math.min(d[0], d[1]), m); set('H', d[2], m);
  }
  // space A x B m
  const spRe = /(?:space|platz|fläche|area|footprint)[^.]*?(\d+(?:[.,]\d+)?)\s*(m|mm)?\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(m|mm)\b/i;
  if ((m = t.match(spRe))) { const u = m[4]; const a = toMm(num(m[1]), m[2] || u), b = toMm(num(m[3]), u); set('space', [Math.max(a, b), Math.min(a, b)], m); }
  if (!f.space && (m = t.match(/(\d+(?:[.,]\d+)?)\s*(m)?\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*m\b\s*(?:of\s+)?(?:space|platz|fläche|area)/i))) { const a = num(m[1]) * 1000, b = num(m[3]) * 1000; set('space', [Math.max(a, b), Math.min(a, b)], m); }
  if ((m = t.match(new RegExp(`${N}\\s*kg`, 'i')))) set('mass_kg', val(m[1]), m);
  // rate
  if ((m = t.match(new RegExp(`${N}\\s*(?!kg|eur|€)(?:[^\\s\\d.,]+\\s+){0,3}?(?:per|pro|je|/)\\s*(minute|min|hour|stunde|h)\\b`, 'i'))))
    set('rate_per_min', /min/i.test(m[2]) ? val(m[1]) : Math.round(val(m[1]) / 60 * 100) / 100, m);
  // stack height
  if ((m = t.match(new RegExp(`(?:stack\\w*|gestapelt|stapelh[öo]he|pallet height|high|hoch|pal\\w*\\s+(?:to|bis|auf))[^.\\d]{0,30}?${N}\\s*(mm|cm|m|metres|meters|meter|metre)\\b`, 'i'))))
    set('stack_height_mm', toMm(val(m[1]), m[2].startsWith('met') ? 'm' : m[2]), m);
  // infeed height
  if ((m = t.match(/(?:conveyor|infeed|f[öo]rder\w*|band)\w*[^.\d]{0,30}?(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\b/i))) set('infeed_height_mm', toMm(num(m[1]), m[2]), m);
  // pallet
  if ((m = t.match(/half[- ]pallet|halbpalette|800\s*[x×]\s*600/i))) set('pallet_type', 'HALF', m);
  else if ((m = t.match(/euro\s?-?pal\w*|europalette\w*|EUR[- ]pal\w*|1200\s*[x×]\s*800/i))) set('pallet_type', 'EUR', m);
  else if ((m = t.match(/industr\w*\s?-?pal\w*|1200\s*[x×]\s*1000/i))) set('pallet_type', 'IND', m);
  // product
  if ((m = t.match(/open[- ]top|offene?\w*\s+(?:karton|kiste|tray)|trays?\b/i))) set('product_type', 'carton_open', m);
  else if ((m = t.match(/\bbags?\b|s[aä]cke?n?\b/i))) set('product_type', 'bag', m);
  else if ((m = t.match(/crates?\b|kisten?\b|KLT/i))) set('product_type', 'crate', m);
  else if ((m = t.match(/cartons?\b|kartons?\b|boxes\b|\bbox\b|schachteln?/i))) set('product_type', 'carton_closed', m);
  // commercial
  if ((m = t.match(new RegExp(`${N}\\s*-?\\s*(?:shifts?|schicht\\w*)`, 'i')))) set('shifts', val(m[1]), m);
  if ((m = t.match(new RegExp(`${N}\\s*(?:person|people|operators?|mitarbeiter|personen)\\w*(?:\\s+(?:per|pro|je)\\s+(?:shift|schicht))?`, 'i')))) set('operators_per_shift', val(m[1]), m);
  if ((m = t.match(/(\d+(?:[.,]\d+)?)\s*(?:EUR|€|euro)\s*(?:per|pro|je|\/)\s*(?:hour|stunde|h)\b/i))) set('labour_eur_h', num(m[1]), m);
  if ((m = t.match(/budget[^.\d]{0,30}?(\d[\d.,]*)\s*(k)?\s*(?:EUR|€|euro)/i))) set('budget_eur', num(m[1]) * (m[2] ? 1000 : 1), m);
  // conditions that need an engineer
  const flags = [];
  for (const [re, id, why] of [
    [/washdown|wash-down|hygien|food|lebensmittel|meat|fleisch|dairy|molkerei|pharma/i, 'hygiene', 'hygiene / food contact area: materials, cleaning and protection class must be chosen by an engineer'],
    [/atex|explosi|ex-zone/i, 'atex', 'explosive atmosphere: needs certified equipment and a specialist'],
    [/clean ?room|reinraum/i, 'cleanroom', 'cleanroom class constrains robot and gripper choice'],
    [/fragile|zerbrechlich|glass|glas\b/i, 'fragile', 'fragile product: grip force and acceleration must be tested'],
    [/freez|tiefk[üu]hl|cold store|-\d+\s*°/i, 'cold', 'low temperature: robot and vacuum components need a cold-rated version'],
    [/outdoor|im freien/i, 'outdoor', 'outdoor installation'],
    [/tight|eng\b|very little space|wenig platz/i, 'tight_space', 'customer describes the space as tight: layout must be checked on site'],
  ]) { const mm = t.match(re); if (mm) flags.push({ id, why, quote: mm[0] }); }
  return { fields: f, flags };
}
export function mergeFields(base, extra) {
  const ids = new Set(base.flags.map(x => x.id));
  return { fields: { ...base.fields, ...extra.fields }, flags: [...base.flags, ...extra.flags.filter(x => !ids.has(x.id))] };
}
