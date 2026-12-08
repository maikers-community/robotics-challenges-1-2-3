// A change request in plain words -> the part data of the variant. Fixed patterns read first; a language model (if one is set up)
// may add what they missed. Nothing is decided here: the result is only a filled-in part, which then goes through the same
// proposal and the same computed checks as a part entered by hand. Every value read is shown with the words it came from.
import { modelStatus, assistPart, readerName } from '../reader/local-model.mjs';

const WORD = { wider: ['wid', 1], narrower: ['wid', -1], longer: ['len', 1], shorter: ['len', -1], 'further out': ['from_centre', 1], 'further in': ['from_centre', -1], 'weiter außen': ['from_centre', 1], breiter: ['wid', 1], 'länger': ['len', 1] };
/** the fixed patterns: laminate thickness, side intakes bigger / smaller / moved, tow hook cover removed */
export function readFixed(text, part) {
  const out = [], t = String(text || ''); let m;
  if ((m = t.match(/(\d+(?:[.,]\d+)?)\s*mm\s+(?:thick\s+)?(?:laminate|carbon|sandwich|laminat)/i) || t.match(/(?:laminate|laminat)\s+(?:of|to|is|auf|=)?\s*(\d+(?:[.,]\d+)?)\s*mm/i))) out.push({ op: 'laminate', value: parseFloat(m[1].replace(',', '.')), quote: m[0] });
  for (const sen of t.matchAll(/intakes?[^.;\n]*/gi)) for (const k of sen[0].matchAll(/(\d+(?:[.,]\d+)?)\s*mm\s+(wider|narrower|longer|shorter|further out|further in|weiter außen|breiter|länger)/gi)) { const [field, sign] = WORD[k[2].toLowerCase()];
    for (const f of part.features) if (/^intake/.test(f.id)) out.push({ feature: f.id, field, mode: 'add', value: sign * parseFloat(k[1].replace(',', '.')), quote: k[0] }); }
  if ((m = t.match(/(?:no|without|remove|ohne)\b[^.;\n]*?tow[^.;\n]*/i)) && part.features.some(f => f.id === 'tow')) out.push({ feature: 'tow', op: 'remove', quote: m[0] });
  return out;
}
/** apply checked edits to a copy of the part; returns the part and what was read, each with its words and who read it */
export function applyEdits(part, edits) {
  const p = structuredClone(part), read = [];
  for (const e of edits) {
    if (e.op === 'laminate') { read.push({ what: `laminate ${p.laminate_mm} → ${e.value} mm`, quote: e.quote, by: e.by }); p.laminate_mm = e.value; continue; }
    const f = p.features.find(x => x.id === e.feature); if (!f) continue;
    if (e.op === 'remove') { p.features = p.features.filter(x => x !== f); read.push({ what: `${f.id} removed`, quote: e.quote, by: e.by }); continue; }
    const key = e.field === 'from_centre' ? 'cy' : e.field, old = e.field === 'from_centre' ? Math.abs(f.cy) : f[key], val = e.mode === 'add' ? old + e.value : e.value;
    if (!(val > 0)) continue;
    f[key] = e.field === 'from_centre' ? (Math.sign(f.cy) || 1) * val : val; read.push({ what: `${f.id} ${e.field.replace('_', ' ')} ${old} → ${val} mm`, quote: e.quote, by: e.by });
  }
  return { part: p, read };
}
export async function readRequest(text, current) {
  if (!String(text || '').trim()) throw new Error('Describe what is different about the new part');
  const fixed = readFixed(text, current).map(e => ({ ...e, by: 'fixed pattern' })), taken = new Set(fixed.map(e => `${e.op || ''}|${e.feature || ''}|${e.field || ''}`)); let extra = [], rejected = [], model = null;
  if ((await modelStatus()).available) { try { const a = await assistPart(text, current); model = readerName(); extra = a.accepted.filter(e => !taken.has(`${e.op || ''}|${e.feature || ''}|${e.field || ''}`)).map(e => ({ ...e, by: model })); rejected = a.rejected; } catch (e) { rejected = [{ what: 'reader', reason: e.message }]; } }
  const { part, read } = applyEdits(current, [...fixed, ...extra]);
  if (!read.length) throw new Error('Nothing in this text could be read as a change to the part. Try for example: "4 mm laminate, side intakes 20 mm wider, no tow hook cover".');
  return { part: Object.assign(part, { id: 'BMP-T' + (Date.now() % 1000), name: 'Bumper from text' }), read, rejected, model };
}
