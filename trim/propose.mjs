// Variant to program for the trimming cell. Given the cell, its released program and a new part, it works out:
//   which program elements change, what each one depends on, the new program text, and whether it is safe to hand over.
// Every value comes from a learned rule or from the part data; every check is arithmetic on the path points.
// No language model is involved in this file.
import { CELL, PARAMS, contour, featuresOf, featText, programPath, blockPath, programText, toCell, STEP_MM } from './cell.mjs';
import { learnTrimRules, ruleValue } from './learn.mjs';

const r1 = v => Math.round(v * 10) / 10;
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
const polyDist = (p, poly) => { let d = Infinity; for (let i = 1; i < poly.length; i++) d = Math.min(d, segDist(p, poly[i - 1], poly[i])); return d; };
const inside = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const dense = poly => poly.flatMap((p, i) => { if (!i) return [p]; const a = poly[i - 1], n = Math.ceil(Math.hypot(p[0] - a[0], p[1] - a[1]) / 5); return Array.from({ length: n }, (_, k) => [a[0] + (p[0] - a[0]) * (k + 1) / n, a[1] + (p[1] - a[1]) * (k + 1) / n]); });

export function paramsFor(cell, part, L = learnTrimRules()) {
  return Object.fromEntries(PARAMS.map(k => [k, ruleValue(L.rules[k], { cell: cell.id, laminate: part.laminate_mm, cutter: cell.tool.cutter_d })]));
}
export function validPart(p) {
  const n = v => typeof v === 'number' && Number.isFinite(v);
  if (!p || !Array.isArray(p.features) || !p.outline || !n(p.laminate_mm) || p.laminate_mm <= 0 || !['L', 'W', 'r'].every(k => n(p.outline[k]) && p.outline[k] >= 0)) throw new Error('The part needs a laminate thickness, an outline and a list of features');
  if (new Set(p.features.map(f => f.id)).size !== p.features.length) throw new Error('Two features of the part have the same name');
  for (const f of p.features) if (!/^\w+$/.test(f.id || '') || !(f.type === 'slot' ? ['cx', 'cy', 'len', 'wid', 'r'] : f.type === 'hole' ? ['cx', 'cy', 'd'] : ['?']).every(k => n(f[k]))) throw new Error(`Feature "${f.id}" is not a slot or hole with complete numbers`);
  return p;
}

/** all computed checks for one part with one set of PARAM values */
export function checkProgram(cell, part, P) {
  const lams = learnTrimRules().corpus.map(r => r.laminate), lamMin = Math.min(...lams), lamMax = Math.max(...lams);
  const T = cell.tool, F = cell.fixture, R = cell.robot, lim = cell.limits, feats = featuresOf(part);
  const pp = programPath(part, P), paths = pp.blocks.map(({ f, pts, travel }, i) => ({ id: f.id, type: f.type, pts: [...travel, ...pts, ...(i === pp.blocks.length - 1 ? pp.home : [])], edge: contour(f, 0) }));
  // 1 reach: wrist = cutter tip + tool length along the surface normal (the cutter stands square to the surface)
  const sh = [0, 0, R.shoulder_h_mm], rmax = R.reach_mm * (1 - R.reach_margin); let worst = null, nOut = 0, n = 0;
  for (const p of paths) for (const q of p.pts) { const c = toCell(cell, q[0], q[1], q[2]), w = [c[0], c[1] + c[3] * T.length_mm, c[2] + c[4] * T.length_mm], d = Math.hypot(w[0] - sh[0], w[1] - sh[1], w[2] - sh[2]), slack = Math.min(rmax - d, d - R.r_min_mm); n++; if (slack < 0) { nOut++; p.bad = true; } if (!worst || slack < worst.slack) worst = { slack: r1(slack), d: r1(d), feature: p.id, point: [q[0], q[1], q[2]] }; }
  // 1b working area: cutter tip and wrist of every point inside the allowed space within the fence
  const A = cell.area, inA = c => c[0] >= A.x[0] && c[0] <= A.x[1] && c[1] >= A.y[0] && c[1] <= A.y[1] && c[2] >= A.z[0] && c[2] <= A.z[1]; let nArea = 0, areaWorst = Infinity;
  for (const p of paths) for (const q of p.pts) { const c = toCell(cell, q[0], q[1], q[2]), w = [c[0], c[1] + c[3] * T.length_mm, c[2] + c[4] * T.length_mm]; if (!inA(c) || !inA(w)) { nArea++; p.bad = true; }
    for (const v of [c, w]) areaWorst = Math.min(areaWorst, v[0] - A.x[0], A.x[1] - v[0], v[1] - A.y[0], A.y[1] - v[1], v[2] - A.z[0], A.z[1] - v[2]); }
  // 1c straight moves on a bent part: how far the line between two neighbouring cutting points leaves the surface
  let chord = 0;
  for (const p of paths) for (let i = 1; i < p.pts.length; i++) { const a = p.pts[i - 1], b = p.pts[i]; if (a[2] >= 0 || b[2] >= 0) continue; const ca = toCell(cell, a[0], a[1], a[2]), cb = toCell(cell, b[0], b[1], b[2]), cm = toCell(cell, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, a[2]); chord = Math.max(chord, Math.hypot((ca[0] + cb[0]) / 2 - cm[0], (ca[1] + cb[1]) / 2 - cm[1], (ca[2] + cb[2]) / 2 - cm[2])); }
  chord = Math.round(chord * 1000) / 1000;
  // 2 vacuum pads: the cutter must pass every pad with room to spare
  let pad = null;
  for (const p of paths) { const cut = p.pts.filter(q => q[2] < 0); for (const k of F.pads) { const c = r1(polyDist([k.x, k.y], cut) - k.r - P.TOOL_R); if (!pad || c < pad.clear) pad = { clear: c, feature: p.id, pad: k.id }; if (c < lim.pad_clear_mm) { p.bad = true; p.hits = k.id; } } }
  // 3 material left between cuts and to the edge
  const outline = paths.find(p => p.type === 'outline').edge, cuts = paths.filter(p => p.type !== 'outline'); let web = null;
  const note = (v, a, b) => { v = r1(v); if (!web || v < web.value) web = { value: v, a, b }; if (v < lim.web_min_mm) for (const p of paths) if (p.id === a || p.id === b) p.bad = true; };
  for (const [i, a] of cuts.entries()) { const da = dense(a.edge);
    note(da.every(q => inside(q, outline)) ? Math.min(...da.map(q => polyDist(q, outline))) : -Math.max(...da.filter(q => !inside(q, outline)).map(q => polyDist(q, outline))), a.id, 'outer_edge');
    for (const b of cuts.slice(i + 1)) note(da.some(q => inside(q, b.edge)) || b.edge.some(q => inside(q, a.edge)) ? 0 : Math.min(...da.map(q => polyDist(q, b.edge))), a.id, b.id); }
  // 4 the cutter must fit into every inside corner and every hole
  const fit = feats.filter(f => f.type !== 'outline').map(f => f.type === 'slot' ? { id: f.id, what: 'corner radius', value: Math.min(f.r, f.len / 2, f.wid / 2), need: P.TOOL_R } : { id: f.id, what: 'diameter', value: f.d, need: T.cutter_d + lim.hole_over_cutter_mm }).sort((a, b) => (a.value - a.need) - (b.value - b.need));
  for (const x of fit) if (x.value < x.need) paths.find(p => p.id === x.id).bad = true;
  const depth = r1(-P.PLUNGE_Z), through = r1(depth - part.laminate_mm);
  const cutLen = r1(paths.reduce((s, p) => s + p.pts.reduce((t, q, i) => t + (i && q[2] < 0 && p.pts[i - 1][2] < 0 ? Math.hypot(q[0] - p.pts[i - 1][0], q[1] - p.pts[i - 1][1]) : 0), 0), 0));
  const C = (id, label, value, limit, unit, sense, formula, inputs, extra = {}) => ({ id, label, value, limit, unit, sense, ok: sense === '>=' ? value >= limit : value <= limit, formula, inputs, ...extra });
  const src = 'invented', checks = [
    C('reach', 'Every path point inside reach', n - nOut, n, 'points', '>=', 'each point of the program: r_min <= |wrist - shoulder| <= reach x (1 - margin); wrist = cutter tip + tool length, square to the surface', [{ name: 'points checked', value: n, source: 'program' }, { name: 'reach', value: R.reach_mm, unit: 'mm', source: R.source }, { name: 'margin', value: R.reach_margin, source: 'house rule (invented)' }, { name: 'tool length', value: T.length_mm, unit: 'mm', source: src }, { name: 'tightest point', value: `${worst.feature} at ${worst.point.join(', ')}`, source: 'computed' }, { name: 'spare there', value: worst.slack, unit: 'mm', source: 'computed' }], { worst }),
    C('area', 'Every path point inside the working area', n - nArea, n, 'points', '>=', 'cutter tip and wrist of each point inside the allowed space within the fence', [{ name: 'allowed space', value: `x ${A.x.join(' to ')}, y ${A.y.join(' to ')}, z ${A.z.join(' to ')} mm`, source: A.source }, { name: 'closest to its border', value: r1(areaWorst), unit: 'mm', source: 'computed' }]),
    C('chord', 'Straight moves stay on the bent surface', chord, lim.chord_mm, 'mm', '<=', 'largest distance between the straight line joining two neighbouring cutting points and the bent surface', [{ name: 'longest step along the bumper', value: STEP_MM, unit: 'mm', source: 'program writer' }, { name: 'tightest bend radius', value: cell.fixture.bend?.r_end, unit: 'mm', source: 'fixture (invented)' }, { name: 'allowed', value: lim.chord_mm, unit: 'mm', source: lim.source }]),
    C('pads', 'Cutter clear of the vacuum pads', pad.clear, lim.pad_clear_mm, 'mm', '>=', 'smallest distance from the tool centre path to a pad centre - pad radius - cutter radius', [{ name: 'closest', value: `${pad.feature} to pad ${pad.pad}`, source: 'computed' }, { name: 'cutter radius', value: P.TOOL_R, unit: 'mm', source: 'tool' }, { name: 'room required', value: lim.pad_clear_mm, unit: 'mm', source: lim.source }], { pad }),
    ...(web ? [C('web', 'Material left between cuts and to the edge', web.value, lim.web_min_mm, 'mm', '>=', 'smallest distance between the edges of two cuts, or between a cut and the outer edge', [{ name: 'closest pair', value: `${web.a} and ${web.b}`, source: 'computed' }, { name: 'material required', value: lim.web_min_mm, unit: 'mm', source: lim.source }], { web })] : []),
    ...(fit.length ? [C('fit', 'Cutter fits every corner and hole', r1(fit[0].value - fit[0].need), 0, 'mm', '>=', 'inside corner radius - cutter radius, and hole diameter - (cutter diameter + 1 mm), smallest of all features', [{ name: 'tightest feature', value: `${fit[0].id}: ${fit[0].what} ${fit[0].value} mm, needs ${fit[0].need} mm`, source: 'part data' }, { name: 'cutter diameter', value: T.cutter_d, unit: 'mm', source: 'tool' }], { fit: fit[0] })] : []),
    C('range', 'Laminate inside the range the rules were learned on', part.laminate_mm, lamMax, 'mm', '<=', 'thinnest laminate in the existing programs <= laminate <= thickest; outside it a learned rule would be a guess', [{ name: 'thinnest in the existing programs', value: lamMin, unit: 'mm', source: 'existing programs (invented)' }, { name: 'thickest in the existing programs', value: lamMax, unit: 'mm', source: 'existing programs (invented)' }], { ok: part.laminate_mm >= lamMin && part.laminate_mm <= lamMax, range: [lamMin, lamMax] }),
    C('depth', 'Cut depth within the cutting length', depth, T.flute_mm, 'mm', '<=', 'laminate + breakthrough <= cutting length of the cutter', [{ name: 'laminate', value: part.laminate_mm, unit: 'mm', source: 'part data' }, { name: 'breakthrough', value: through, unit: 'mm', source: 'learned house rule' }, { name: 'cutting length', value: T.flute_mm, unit: 'mm', source: src }]),
    C('relief', 'Breakthrough stays above the fixture', through, F.relief_mm, 'mm', '<=', 'depth below the part <= free depth under the part in the fixture', [{ name: 'free depth', value: F.relief_mm, unit: 'mm', source: src }]),
    C('feed', 'Feed within the cutter limits', P.FEED_CUT, T.feed_min, 'mm/min', '>=', 'feed_min <= feed <= feed_max', [{ name: 'feed', value: P.FEED_CUT, unit: 'mm/min', source: 'learned house rule' }, { name: 'lowest allowed', value: T.feed_min, unit: 'mm/min', source: src }, { name: 'highest allowed', value: T.feed_max, unit: 'mm/min', source: src }], { ok: P.FEED_CUT >= T.feed_min && P.FEED_CUT <= T.feed_max }),
    C('rpm', 'Spindle speed within its limit', P.RPM, T.rpm_max, 'rpm', '<=', 'speed <= highest spindle speed', [{ name: 'highest speed', value: T.rpm_max, unit: 'rpm', source: src }]),
    C('payload', 'Spindle within the robot payload', T.mass_kg, R.payload_kg, 'kg', '<=', 'tool mass <= payload', [{ name: 'payload', value: R.payload_kg, unit: 'kg', source: R.source }, { name: 'tool mass', value: T.mass_kg, unit: 'kg', source: src }]),
  ];
  return { checks, paths: paths.map(p => ({ id: p.id, type: p.type, pts: p.pts.map(q => [...toCell(cell, q[0], q[1], q[2]).map(v => Math.round(v * 1000) / 1000), q[2]]), bad: !!p.bad, hits: p.hits })), points: n, cut_length_mm: cutLen, cut_time_s: r1(cutLen / P.FEED_CUT * 60) };
}
const blockerText = (k, part) => ({
  reach: () => `${k.limit - k.value} of ${k.limit} path points are outside the reach of the robot. The tightest is on ${k.worst.feature}, ${-k.worst.slack} mm too far.`,
  area: () => `${k.limit - k.value} of ${k.limit} path points are outside the allowed working area inside the fence.`,
  chord: () => `A straight move leaves the bent surface by ${k.value} mm; ${k.limit} mm are allowed.`,
  pads: () => `The cut ${k.pad.feature} passes vacuum pad ${k.pad.pad} with ${k.value} mm room${k.value < 0 ? ' (it would cut into the pad)' : ''}; ${k.limit} mm are required. Move the cut, or have the fixture changed.`,
  web: () => k.value <= 0 ? `${k.web.a} and ${k.web.b} overlap or cross the outer edge.` : `Only ${k.value} mm of material are left between ${k.web.a} and ${k.web.b}; ${k.limit} mm are required.`,
  fit: () => `${k.fit.id}: ${k.fit.what} ${k.fit.value} mm is smaller than the ${k.fit.need} mm this cutter needs. The cutter cannot make this shape; a smaller cutter is a tool change, not a program change.`,
  range: () => `The rules for depth and feed were learned from laminates of ${k.range[0]} to ${k.range[1]} mm. ${k.value} mm is outside that; applying the rules there would be a guess. An engineer sets these values.`,
  depth: () => `Cut depth ${k.value} mm is more than the ${k.limit} mm cutting length of the cutter. ${part.laminate_mm} mm laminate needs a longer cutter.`,
  relief: () => `The cutter would go ${k.value} mm below the part; the fixture leaves ${k.limit} mm free.`,
  feed: () => `The house rule gives a feed of ${k.value} mm/min for ${part.laminate_mm} mm laminate, outside the ${k.inputs[1].value} to ${k.inputs[2].value} mm/min this cutter allows.`,
  rpm: () => `Spindle speed ${k.value} rpm is above the limit of ${k.limit} rpm.`,
  payload: () => `The spindle is heavier than the robot payload.`,
}[k.id] || (() => k.label))();

const TRIAL_FEED = 0.1;
const WHY_STAYS = { 'house convention': 'house convention, the same in every existing program', tool: 'follows the cutter, and the cutter stays', 'fixture / taught on the cell': 'taught on this cell, does not depend on the part', 'part + house convention': 'follows the laminate thickness, which is the same' };

export function proposeTrim(cell, current, part) {
  const L = learnTrimRules(), oldP = current.P, base = { cell: cell.id, variant: part, base_version: current.version, base_part: current.part.id };
  // not a program change at all: other part family, or a part that does not sit in this fixture
  const eng = [];
  if (part.family !== cell.fixture.family) eng.push({ text: `Fixture ${cell.fixture.id} holds parts of the family "${cell.fixture.family}". This part is "${part.family}". It needs its own fixture and a newly taught fixture position.` });
  if (Math.abs(part.outline.L - cell.fixture.nest.L) > 2 || Math.abs(part.outline.W - cell.fixture.nest.W) > 2) eng.push({ text: `The part is ${part.outline.L} x ${part.outline.W} mm, the fixture nest is ${cell.fixture.nest.L} x ${cell.fixture.nest.W} mm. The part does not sit in this fixture.` });
  const missing = PARAMS.filter(k => L.rules[k].status !== 'learned');
  if (missing.length) eng.push({ text: `No rule could be learned for ${missing.join(', ')}; these values need an engineer.` });
  if (eng.length) { let paths = []; try { paths = checkProgram(cell, part, oldP).paths.map(p => ({ ...p, bad: true })); } catch { /* geometry not drawable */ }
    return { ...base, status: 'needs_engineer', blockers: eng, changes: [], unchanged: [], part_diff: partDiff(current.part, part), checks: [], paths, removed: [], diff: [], program_text: null }; }

  const P = paramsFor(cell, part, L), chk = checkProgram(cell, part, P), changes = [], unchanged = [];
  for (const k of PARAMS) { const r = L.rules[k], ev = `learned from ${r.evidence.n_fit} of ${r.evidence.n_programs} existing programs in ${r.evidence.n_cells} cells`;
    if (P[k] !== oldP[k]) changes.push({ element: k, kind: r.kind, old: oldP[k], new: P[k], reason: `${k} = ${r.text}. Laminate ${current.part.laminate_mm} → ${part.laminate_mm} mm.`, evidence: ev });
    else unchanged.push({ element: k, value: P[k], kind: r.kind, why: `${WHY_STAYS[r.kind]} (${r.text})` }); }
  unchanged.push({ element: `BASE fixture_${cell.fixture.id}`, value: `X ${cell.fixture.frame.x} Y ${cell.fixture.frame.y} Z ${cell.fixture.frame.z}`, kind: 'fixture / taught on the cell', why: 'taught fixture position; the part sits in the same fixture' });
  const oldF = Object.fromEntries(featuresOf(current.part).map(f => [f.id, f])), newF = featuresOf(part), status = {};
  for (const f of newF) { const o = oldF[f.id], pts = chk.paths.find(p => p.id === f.id).pts.length;
    if (!o) { status[f.id] = 'added'; changes.push({ element: `BLOCK ${f.id}`, kind: 'part geometry', old: 'not in the program', new: featText(f), reason: `New ${f.type} on the part. The block is built like every other block: approach, plunge, lead-in, cut along the edge with the cutter radius inside, retract. ${pts} points.`, evidence: 'block pattern as in the existing programs' }); }
    else if (featText(o) !== featText(f)) { status[f.id] = 'changed'; const d = Object.keys(f).filter(k => f[k] !== o[k]).map(k => `${k} ${o[k]} → ${f[k]}`).join(', '); changes.push({ element: `BLOCK ${f.id}`, kind: 'part geometry', old: featText(o), new: featText(f), reason: `The ${f.type} changed on the part (${d}). All ${pts} points of this block are recomputed from the new shape.`, evidence: 'points follow the part data, offset by the cutter radius' }); }
    else { status[f.id] = 'same'; unchanged.push({ element: `BLOCK ${f.id}`, value: featText(f), kind: 'part geometry', why: 'same shape and place on the part' }); } }
  const removed = Object.values(oldF).filter(o => !newF.some(f => f.id === o.id));
  for (const o of removed) changes.push({ element: `BLOCK ${o.id}`, kind: 'part geometry', old: featText(o), new: 'removed', reason: `The part no longer has this ${o.type}. The whole block is taken out.`, evidence: 'part data' });
  const text = programText({ cell, part, version: current.version + 1, P }), a = current.text.split('\n'), b = text.split('\n'), sa = new Set(a), sb = new Set(b);
  const diff = [...a.filter(l => !sb.has(l)).map(line => ({ op: '-', line })), ...b.filter(l => !sa.has(l)).map(line => ({ op: '+', line }))];
  // first run on the cell: only cuts whose points differ from the released program are run slowly
  const len = Object.fromEntries(chk.paths.map(p => [p.id, p.pts.reduce((t, q, i) => t + (i && q[5] < 0 && p.pts[i - 1][5] < 0 ? Math.hypot(q[0] - p.pts[i - 1][0], q[1] - p.pts[i - 1][1], q[2] - p.pts[i - 1][2]) : 0), 0)]));
  const fresh = newF.filter(f => !oldF[f.id] || JSON.stringify(blockPath(oldF[f.id], oldP)) !== JSON.stringify(blockPath(f, P))).map(f => f.id), slow = ids => r1(ids.reduce((t, id) => t + len[id], 0) / (P.FEED_CUT * TRIAL_FEED) * 60);
  const trial = { feed_pct: TRIAL_FEED * 100, blocks: fresh, of: newF.length, time_s: slow(fresh), all_time_s: slow(newF.map(f => f.id)), source: 'first run at 10 % feed: invented house convention',
    why: fresh.length === newF.length ? 'A value used by every cut changed, so every cut is run slowly once.' : 'The other cuts are point for point the released program, which has already run on the cell.' };
  const blockers = chk.checks.filter(k => !k.ok).map(k => ({ check: k.id, text: blockerText(k, part) }));
  const fix = blockers.length ? nearestPassing(cell, current, part) : null;
  return { ...base, status: blockers.length ? 'blocked' : 'proposed', blockers, fix, trial, changes, unchanged, part_diff: partDiff(current.part, part), P, checks: chk.checks, points: chk.points, cut_length_mm: chk.cut_length_mm, cut_time_s: chk.cut_time_s,
    paths: chk.paths.map(p => ({ ...p, status: status[p.id] })), removed: removed.map(o => ({ id: o.id, edge: contour(o, 0).map(q => toCell(cell, q[0], q[1], 4).slice(0, 3)) })), diff, program_text: text,
    note: 'First run at reduced speed with a technician at the cell. Not checked: joint limits, collisions of the arm, cutter wear, clamping force.' };
}
/** A blocked request: how far can the part go from the released one towards the request and still pass every check?
 *  All changed dimensions move together; the answer is found by halving and is itself run through every check. */
export function nearestPassing(cell, current, part) {
  const L = []; if (current.part.laminate_mm !== part.laminate_mm) L.push({ label: 'laminate', old: current.part.laminate_mm, new: part.laminate_mm, step: 0.5, set: (p, v) => { p.laminate_mm = v; } });
  const of = Object.fromEntries(current.part.features.map(f => [f.id, f]));
  for (const f of part.features) { const o = of[f.id]; if (!o || o.type !== f.type) continue; for (const k of Object.keys(f)) if (typeof f[k] === 'number' && f[k] !== o[k]) L.push({ label: `${f.id} ${k}`, old: o[k], new: f[k], step: 1, set: (p, v) => { p.features.find(x => x.id === f.id)[k] = v; } }); }
  if (!L.length) return null;
  const val = (l, t) => l.old + Math.trunc((l.new - l.old) * t / l.step) * l.step, at = t => { const p = structuredClone(part); for (const l of L) l.set(p, val(l, t)); return p; };
  const ok = p => { try { return checkProgram(cell, p, paramsFor(cell, p)).checks.every(k => k.ok); } catch { return false; } };
  if (!ok(at(0))) return null;
  let lo = 0, hi = 1, tried = 1; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; tried++; if (ok(at(m))) lo = m; else hi = m; }
  const items = L.map(l => ({ label: l.label, released: l.old, asked: l.new, passes: val(l, lo) })); if (items.every(i => i.passes === i.released)) return null;
  return { part: Object.assign(at(lo), { id: part.id + '-adj', name: `${part.name || part.id}, adjusted to pass` }), items, share_pct: Math.round(lo * 100), tried };
}
function partDiff(o, p) {
  const d = []; if (o.family !== p.family) d.push({ label: 'family', old: o.family, new: p.family });
  if (o.laminate_mm !== p.laminate_mm) d.push({ label: 'laminate', old: o.laminate_mm, new: p.laminate_mm, unit: 'mm' });
  for (const k of ['L', 'W', 'r']) if (o.outline[k] !== p.outline[k]) d.push({ label: 'outline ' + k, old: o.outline[k], new: p.outline[k], unit: 'mm' });
  const of = Object.fromEntries(o.features.map(f => [f.id, f]));
  for (const f of p.features) { if (!of[f.id]) d.push({ label: f.id, old: 'none', new: f.type }); else for (const k of Object.keys(f)) if (f[k] !== of[f.id][k]) d.push({ label: `${f.id} ${k}`, old: of[f.id][k], new: f[k] }); }
  for (const f of o.features) if (!p.features.some(x => x.id === f.id)) d.push({ label: f.id, old: f.type, new: 'removed' });
  return d;
}
