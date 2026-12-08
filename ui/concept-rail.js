// Use-case type "one robot on a rail, finishing pieces on stations": from the customer's text to a cell concept.
// Fixed approach for this type: read the figures, ask for what is missing, then compute payload, reach, rail,
// floor space, rate and a price range. Pure functions, no drawing, no language model.
//
// DATA: robot payload and reach are KUKA datasheet figures written from memory, NOT checked against the datasheet.
// Tool masses, process speeds, clearances and every price are INVENTED for the demo.
export const RAIL_ROBOTS = [
  { id: 'kr10', maker: 'KUKA', model: 'KR 10 R1100-2', payload_kg: 10, reach_mm: 1101, price_eur: [22000, 28000] },
  { id: 'kr20', maker: 'KUKA', model: 'KR 20 R1810-2', payload_kg: 20, reach_mm: 1813, price_eur: [32000, 40000] },
  { id: 'kr70', maker: 'KUKA', model: 'KR 70 R2100', payload_kg: 70, reach_mm: 2101, price_eur: [48000, 58000] },
  { id: 'kr120', maker: 'KUKA', model: 'KR 120 R2700-2', payload_kg: 120, reach_mm: 2701, price_eur: [62000, 74000] },
  { id: 'kr210', maker: 'KUKA', model: 'KR 210 R2700-2', payload_kg: 210, reach_mm: 2701, price_eur: [70000, 84000] },
].map(r => ({ ...r, source: 'datasheet figure from memory, not checked' }));
export const TOOLS = {
  Sanding: { name: 'Orbital sanding head', mass_kg: 9, price: [8000, 12000], rate: 0.6, unit: 'm² per minute', by: 'area' },
  'Powder coating': { name: 'Powder spray gun', mass_kg: 4, price: [10000, 15000], rate: 2.0, unit: 'm² per minute', by: 'area' },
  Welding: { name: 'Welding torch with hose pack', mass_kg: 8, price: [12000, 18000], rate: 0.5, unit: 'm of seam per minute', by: 'seam' },
  Trimming: { name: 'Milling spindle', mass_kg: 28, price: [14000, 20000], rate: 1.5, unit: 'm of edge per minute', by: 'edge' },
};
export const RULES = { changer_kg: 6, reach_margin: 0.05, shoulder_m: 0.7, stand_m: 0.42, near_m: 0.6, gap_m: 0.3, end_m: 1.0, side_m: 0.8, rail_mps: 1.5, settle_s: 2, scan_s: 8, toolchange_s: 20, source: 'invented for the demo' };
const DEFAULTS = { pieces: 10, size: [0.8, 0.6, 0.5], rate: 20 };
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20 };
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;

/** which fixed approach fits the text */
export const useCase = text => /pallet|carton|\bbags?\b|\btrays?\b|stack/i.test(text) ? 'pallet' : 'rail';

/** read the figures the customer stated, each with the words it came from */
export function readEnquiry(text) {
  let t = ' ' + String(text || '').replace(/\s+/g, ' ') + ' '; const out = {}, last = re => { let m, k = null; const g = new RegExp(re.source, 'gi'); while ((m = g.exec(t))) k = m; return k; };
  const put = (key, value, quote) => { out[key] = { value, quote: quote.trim(), source: 'customer text' }; };
  const u = { mm: 0.001, cm: 0.01, m: 1 }, n = '(\\d+(?:[.,]\\d+)?)', f = s => Number(s.replace(',', '.'));
  const s3 = last(new RegExp(`${n}\\s*(?:x|by|×)\\s*${n}\\s*(?:x|by|×)\\s*${n}\\s*(mm|cm|m)\\b`));
  if (s3) { put('size', [f(s3[1]), f(s3[2]), f(s3[3])].map(v => r2(v * u[s3[4].toLowerCase()])), s3[0]); t = t.split(s3[0]).join(' § '); }
  const s2 = last(new RegExp(`${n}\\s*(?:x|by|×)\\s*${n}\\s*(?:m|metres|meters)\\b`)); if (s2) put('space', [f(s2[1]), f(s2[2])], s2[0]);
  const pc = last(/(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty)\s+(?:different |kinds of |types of )?(?:pieces|parts|workpieces|objects|items|variants)(?!\s*(?:per|an|a|\/))/); if (pc) put('pieces', Number(pc[1]) || WORDS[pc[1].toLowerCase()], pc[0]);
  const rt = last(/(\d+)\s*(?:pieces|parts|workpieces|objects|items)?\s*(?:per|an|a|\/)\s*(hour|shift|day)/); if (rt) put('rate', r1(Number(rt[1]) / ({ hour: 1, shift: 8, day: 8 })[rt[2].toLowerCase()]), rt[0]);
  const bd = last(/(?:€|eur(?:o|os)?)\s*(\d[\d.,]*)\s*(k|thousand)?|(\d[\d.,]*)\s*(k|thousand)?\s*(?:€|eur(?:o|os)?)\b/);
  if (bd) { const raw = bd[1] || bd[3], k = bd[2] || bd[4]; let v = Number(raw.replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')); if (k) v *= 1000; put('budget', v, bd[0]); }
  const tasks = [['Sanding', /sand\w*|polish\w*|grind\w*/i], ['Powder coating', /(?:powder[- ]?)?coat\w*|spray\w*|paint\w*/i], ['Welding', /weld\w*/i], ['Trimming', /trim\w*|cut\w*|mill\w*/i]].filter(x => x[1].test(t));
  if (tasks.length) put('tasks', tasks.map(x => x[0]), tasks.map(x => t.match(x[1])[0]).join(', '));
  return out;
}

const ck = (id, label, value, sense, limit, unit, formula, inputs) => { const ok = sense === '>=' ? value >= limit - 1e-9 : value <= limit + 1e-9;
  return { id, label, ok, value: r2(value), sense, limit: r2(limit), unit, formula, inputs, margin_pct: r1((sense === '>=' ? value - limit : limit - value) / Math.max(limit, 1e-9) * 100) }; };

/** the whole road: stated figures -> questions, assumptions, checks, robot choice, price range */
export function conceptFor(text) {
  const stated = readEnquiry(text), R = RULES, questions = [], assumptions = [], inv = 'invented rule of thumb', cu = 'customer text';
  const need = (key, kind, question, why) => { if (!stated[key]) questions.push({ key, kind, question, why }); };
  need('tasks', 'decides', 'Which processes should the robot do (sanding, coating, welding, trimming)?', 'decides the tools and the payload');
  need('pieces', 'decides', 'How many different pieces stand in the cell at once?', 'decides the stations and the rail length');
  need('size', 'decides', 'What are the outer dimensions (L x W x H) of the largest piece?', 'decides the reach and the floor space');
  need('rate', 'decides', 'How many pieces per hour are needed?', 'decides whether one robot is enough');
  need('space', 'decides', 'How much floor space is available (length x width)?', 'decides whether the cell fits');
  need('budget', 'commercial', 'Is there a budget?', 'only for the price comparison');
  if (!stated.tasks) return { type: 'rail', status: 'needs_input', stated, questions, assumptions, checks: [], rejected: [], engineer_items: [] };
  const val = key => { if (stated[key]) return stated[key].value; if (DEFAULTS[key] != null) assumptions.push({ key, value: DEFAULTS[key], text: ({ pieces: `${DEFAULTS.pieces} pieces in the cell`, size: `largest piece ${DEFAULTS.size.join(' x ')} m`, rate: `${DEFAULTS.rate} pieces per hour` })[key], why: 'not in the text: the reference cell is assumed' }); return DEFAULTS[key]; };
  const tasks = stated.tasks.value, n = val('pieces'), sz = val('size'), L = Math.max(sz[0], sz[1]), W = Math.min(sz[0], sz[1]), H = sz[2], rate = val('rate');
  if (tasks.length > 1) assumptions.push({ key: 'mix', text: 'each process gets an equal share of the pieces', why: 'the text gives no split' });
  // payload: the heaviest tool plus the tool changer
  const heavy = tasks.map(k => TOOLS[k]).sort((a, b) => b.mass_kg - a.mass_kg)[0], payload = heavy.mass_kg + (tasks.length > 1 ? R.changer_kg : 0);
  // reach: from the robot shoulder to the far top edge of a piece on its stand
  const dx = R.near_m + W, dz = R.stand_m + H - R.shoulder_m, reach = Math.hypot(dx, dz);
  // rail and floor space: two rows of stations along the rail
  const perRow = Math.ceil(n / 2), pitch = L + R.gap_m, travel = Math.max(0, (perRow - 1) * pitch), cellL = travel + L + 2 * R.end_m, cellW = 2 * (R.near_m + W + R.side_m);
  // rate: mean time per piece
  const work = k => { const T = TOOLS[k], q = T.by === 'area' ? L * W : T.by === 'seam' ? 2 * L : 2 * (L + W); return q / T.rate * 60; };
  const meanWork = tasks.reduce((s, k) => s + work(k), 0) / tasks.length, drive = travel / 3 / R.rail_mps + R.settle_s, perPiece = drive + R.scan_s + meanWork + (tasks.length > 1 ? R.toolchange_s : 0), perHour = 3600 / perPiece;
  const tried = RAIL_ROBOTS.map(rb => { const usable = rb.reach_mm / 1000 * (1 - R.reach_margin);
    const c = [ck('payload', 'Payload including the tool', payload, '<=', rb.payload_kg, 'kg', 'heaviest tool + tool changer <= robot payload', [{ name: heavy.name, value: heavy.mass_kg, unit: 'kg', source: 'invented tool data' }, { name: 'Tool changer', value: tasks.length > 1 ? R.changer_kg : 0, unit: 'kg', source: 'invented tool data' }, { name: `${rb.model} payload`, value: rb.payload_kg, unit: 'kg', source: rb.source }]),
      ck('reach', 'Reach to the far edge of the piece', reach, '<=', usable, 'm', 'sqrt((distance to piece + width)² + (stand + height − shoulder)²) <= reach − 5 %', [{ name: 'Piece width', value: W, unit: 'm', source: stated.size ? cu : 'assumed' }, { name: 'Piece height', value: H, unit: 'm', source: stated.size ? cu : 'assumed' }, { name: 'Distance rail to piece', value: R.near_m, unit: 'm', source: inv }, { name: 'Stand height', value: R.stand_m, unit: 'm', source: inv }, { name: `${rb.model} reach`, value: rb.reach_mm / 1000, unit: 'm', source: rb.source }])];
    return { robot: rb, checks: c, ok: c.every(k => k.ok) }; });
  const best = tried.find(x => x.ok) || null, rejected = tried.filter(x => !x.ok).map(x => ({ robot: `${x.robot.maker} ${x.robot.model}`, fails: x.checks.filter(k => !k.ok) }));
  const checks = best ? [...best.checks] : [...tried[tried.length - 1].checks];
  checks.push(ck('rate', 'Pieces per hour with one robot', perHour, '>=', rate, 'per hour', '3600 / (drive + scan + mean process time + tool change)', [{ name: 'Mean process time', value: r1(meanWork), unit: 's', source: 'piece size and ' + inv }, { name: 'Drive on the rail', value: r1(drive), unit: 's', source: inv }, { name: 'Scan', value: R.scan_s, unit: 's', source: inv }, { name: 'Tool change', value: tasks.length > 1 ? R.toolchange_s : 0, unit: 's', source: inv }, { name: 'Needed', value: rate, unit: 'per hour', source: stated.rate ? cu : 'assumed' }]));
  if (stated.space) { const [a, b] = [...stated.space.value].sort((x, y) => y - x);
    checks.push(ck('length', 'Cell length fits the hall', cellL, '<=', a, 'm', 'rail travel + piece length + 2 × end clearance', [{ name: 'Rail travel', value: r1(travel), unit: 'm', source: 'stations per row × pitch' }, { name: 'Stations per row', value: perRow, unit: '', source: 'pieces / 2 rows' }, { name: 'End clearance', value: R.end_m, unit: 'm', source: inv }, { name: 'Hall length', value: a, unit: 'm', source: cu }]),
      ck('width', 'Cell width fits the hall', cellW, '<=', b, 'm', '2 × (distance to piece + piece width + walkway)', [{ name: 'Piece width', value: W, unit: 'm', source: stated.size ? cu : 'assumed' }, { name: 'Walkway and fence', value: R.side_m, unit: 'm', source: inv }, { name: 'Hall width', value: b, unit: 'm', source: cu }])); }
  // price range, every item invented
  const items = []; let price = null;
  if (best) { const rail = Math.max(1, travel + 1), fence = 2 * (cellL + cellW), add = (name, lo, hi) => items.push({ name, lo: Math.round(lo), hi: Math.round(hi) });
    add(`Robot ${best.robot.model}`, ...best.robot.price_eur); add(`Floor rail, ${r1(rail)} m`, rail * 9000, rail * 12000); for (const k of tasks) add(TOOLS[k].name, ...TOOLS[k].price);
    if (tasks.length > 1) add('Tool changer and stand', 6000, 9000); add('3D scanner for the pieces', 8000, 14000); add(`${n} piece stands`, n * 800, n * 1400); add(`Fence and gate, ${r1(fence)} m`, fence * 350, fence * 500); add('Safety and controls', 25000, 35000);
    const lo = items.reduce((s, i) => s + i.lo, 0), hi = items.reduce((s, i) => s + i.hi, 0); add('Integration and commissioning (30 %)', lo * 0.3, hi * 0.3); price = { lo: Math.round(lo * 1.3), hi: Math.round(hi * 1.3), items };
    if (stated.budget) price.budget = { value: stated.budget.value, ok: price.hi <= stated.budget.value, text: price.hi <= stated.budget.value ? 'inside the budget' : price.lo > stated.budget.value ? 'above the budget' : 'the budget lies inside the range' }; }
  const engineer_items = [{ why: 'Risk assessment and safety concept of the final cell' }, { why: 'Whether the stated rate and sizes are realistic on site' }];
  if (tasks.includes('Powder coating')) engineer_items.push({ why: 'Powder coating: booth, extraction and explosion protection' });
  if (tasks.includes('Welding')) engineer_items.push({ why: 'Welding: fume extraction and arc screens' });
  if (tasks.includes('Trimming')) engineer_items.push({ why: 'Trimming: fixture design and dust extraction' });
  const fails = checks.filter(k => !k.ok), open = questions.some(q => q.kind === 'decides');
  const hints = fails.map(k => k.id === 'rate' ? `One robot makes ${r1(perHour)} per hour. ${Math.ceil(rate / perHour)} cells, or a rate of ${Math.floor(perHour)} per hour, would pass.` : k.id === 'length' ? `Needs ${r1(cellL)} m of length. ${Math.max(2, 2 * Math.floor((k.limit - L - 2 * R.end_m) / pitch + 1))} pieces would fit.` : k.id === 'width' ? `Needs ${r1(cellW)} m of width.` : k.id === 'reach' ? 'No robot in the list reaches across this piece: a turntable or a second rail is an engineer decision.' : 'No robot in the list carries this tool.');
  return { type: 'rail', status: fails.length ? 'infeasible' : open ? 'open_questions' : 'concept_ready', stated, questions, assumptions, checks, rejected, engineer_items, hints, price,
    best: best && !fails.length ? { robot: best.robot, tasks, tools: tasks.map(k => TOOLS[k].name), pieces: n, size: [L, W, H], rail_m: r1(travel), per_row: perRow, footprint: [r1(cellL), r1(cellW)], per_hour: r1(perHour), per_piece_s: r1(perPiece) } : null };
}
export const RAIL_EXAMPLES = [
  { id: 'R1', title: 'Finishing cell, 10 pieces (fits)', text: 'We finish small batches of metal and carbon parts by hand today. We want one robot cell that sands, powder-coats and welds 10 different pieces, the largest 800 x 600 x 500 mm. We need 25 pieces per hour. The free area in the hall is 9 x 6 m. Budget 320,000 EUR.' },
  { id: 'R2', title: 'Same, 4 x 4 m of floor (no room)', text: 'One robot cell for sanding and powder coating of 10 different pieces, largest 800 x 600 x 500 mm, 20 pieces per hour. We only have 4 x 4 m.' },
  { id: 'R3', title: 'Written loosely (asks back)', text: 'Can a KUKA sand and paint our parts? There are quite a few variants and it should be faster than by hand.', reply: 'It is 8 different parts, the largest 600 x 400 x 300 mm, 15 parts per hour, and we have 8 x 5 m.' },
];
