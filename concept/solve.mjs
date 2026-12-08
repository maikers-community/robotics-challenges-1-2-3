// Concept stage: requirements -> every candidate (robot x gripper x parts-per-pick x layout) -> computed checks
// -> cheapest feasible concept, with the reason every other candidate was rejected,
// questions ranked by whether the answer changes the result, and a feasibility frontier when nothing fits.
import { robots as loadRobots, grippers as loadGrippers, rules as loadRules } from '../cell-model/data.mjs';
import { payloadCheck, gripperFitCheck, gripForceCheck, reachCheck, cycleCheck, pickUnit } from '../cell-model/checks.mjs';
import { layerPattern, layerCount } from '../cell-model/pattern.mjs';
import { r1 } from '../cell-model/geometry.mjs';

export const FIELDS = [
  { key: 'product_type', label: 'Product type', blocking: true, q: 'What is the product: closed carton, open tray, bag or crate?' },
  { key: 'mass_kg', label: 'Heaviest unit', unit: 'kg', blocking: true, q: 'What does the heaviest unit weigh?' },
  { key: 'rate_per_min', label: 'Rate', unit: '/min', blocking: true, q: 'How many units arrive per minute at peak?' },
  { key: 'dims', keys: ['L', 'W', 'H'], label: 'Outer dimensions', unit: 'mm', q: 'What are the outer dimensions (L x W x H) of the unit?',
    scen: [{ L: 300, W: 200, H: 150 }, { L: 400, W: 300, H: 250 }, { L: 600, W: 400, H: 400 }], decides: 'pallet pattern, layers, gripper size, reach' },
  { key: 'stack_height_mm', label: 'Stack height incl. pallet', unit: 'mm', q: 'How high is the finished pallet including the pallet itself?', scen: [1200, 1600, 2000], decides: 'reach, layers' },
  { key: 'pallet_type', label: 'Pallet', q: 'Which pallet is used (Euro 1200x800, industrial 1200x1000, half pallet)?', scen: ['EUR', 'EUR', 'IND'], decides: 'pattern, reach' },
  { key: 'infeed_height_mm', label: 'Infeed height', unit: 'mm', q: 'How high is the conveyor surface where the units arrive?', scen: [600, 800, 1000], decides: 'reach, path length' },
  { key: 'space', label: 'Available space', unit: 'mm', q: 'How much floor space is available for the cell (length x width)?', scen: [[3500, 3000], [6000, 5000], [9000, 8000]], decides: 'layout fit' },
  { key: 'shifts', label: 'Shifts per day', commercial: true, q: 'How many shifts per day does the line run?' },
  { key: 'operators_per_shift', label: 'People palletising per shift', commercial: true, q: 'How many people palletise per shift today?' },
  { key: 'labour_eur_h', label: 'Labour cost', unit: 'EUR/h', commercial: true, q: 'What is the full labour cost per hour?' },
  { key: 'budget_eur', label: 'Budget', unit: 'EUR', commercial: true, q: 'Is there a budget frame for the investment?' },
];
const mid = r => (r[0] + r[1]) / 2;
const chk = (id, label, formula, inputs, value, limit, unit, ok, extra = {}) => ({ id, label, formula, inputs, value, limit, unit, ok, ...extra });
const inp = (name, value, unit, source) => ({ name, value, unit, source });

export function buildLayout(robot, pallet, unit, req, base_h, d, stations, rules) {
  const rc = Math.min(Math.max(0.45 * robot.reach_mm, robot.r_min_mm + 150), 1300);
  const m = rules.fence_margin_mm;
  const pallets = [{ id: 'A', frame: { x: d + pallet.W, y: -pallet.L / 2, z: pallet.H, yaw: 90 } }];
  if (stations === 2) pallets.push({ id: 'B', frame: { x: -(d + pallet.W), y: pallet.L / 2, z: pallet.H, yaw: -90 } });
  const fence = { xmin: stations === 2 ? -(d + pallet.W + m) : -(Math.max(700, unit.W / 2 + 300) + m), xmax: d + pallet.W + m, ymin: -(pallet.L / 2 + m), ymax: rc + unit.L + m, zmin: 0, zmax: rules.fence_height_mm };
  return {
    base_h, pallet_distance: d, pick_radius: r1(rc),
    infeed: { x: unit.W / 2, y: r1(rc), z: req.infeed_height_mm, yaw: 90 },
    pallets, fence,
    working_area: { xmin: fence.xmin + 200, xmax: fence.xmax - 200, ymin: fence.ymin + 200, ymax: fence.ymax - 200, zmin: 100, zmax: req.stack_height_mm + 1200 },
    footprint: [r1(fence.ymax - fence.ymin), r1(fence.xmax - fence.xmin)],
  };
}

function priceOf(c, rules) {
  const P = rules.prices_eur, items = [];
  const add = (name, r, source = 'price list (invented for demo)') => items.push({ name, lo: r[0], hi: r[1], source });
  add(`Robot ${c.robot.maker} ${c.robot.model}`, c.robot.price_eur);
  add(`Gripper ${c.gripper.model}`, c.gripper.price_eur);
  if (c.layout.base_h > 0) add(`Pedestal ${c.layout.base_h} mm`, P.pedestal_per_100mm.map(v => v * c.layout.base_h / 100));
  add('Infeed section with stop and part sensor', P.infeed_stop_section);
  add(`Pallet station x ${c.stations}`, P.pallet_station.map(v => v * c.stations));
  if (c.robot.kind === 'cobot') add('Safety: area scanner with speed reduction', P.safety_cobot_scanner);
  else { add('Safety: fence, interlocked door, safety controller', P.safety_fenced_base); add(`Safety: light curtain with muting x ${c.stations}`, P.light_curtain_muting_per_station.map(v => v * c.stations)); }
  add('Controls, HMI, software', P.controls_software);
  const lo = items.reduce((s, i) => s + i.lo, 0), hi = items.reduce((s, i) => s + i.hi, 0);
  add('Engineering and commissioning', [lo * P.engineering_commissioning_frac[0], hi * P.engineering_commissioning_frac[1]]);
  const L = Math.round(items.reduce((s, i) => s + i.lo, 0) / 1000) * 1000, H = Math.round(items.reduce((s, i) => s + i.hi, 0) / 1000) * 1000;
  return { items: items.map(i => ({ ...i, lo: Math.round(i.lo), hi: Math.round(i.hi) })), lo: L, hi: H, mid: (L + H) / 2 };
}

export function evalCandidate(robot, gripper, n, req, rules) {
  const part = { id: 'part', L: req.L, W: req.W, H: req.H, mass_kg: req.mass_kg };
  const c = { key: `${robot.id}+${gripper.id}x${n}`, robot, gripper, n, checks: [], ok: false };
  const g2 = gripper.cardboard_payload_kg && req.product_type.startsWith('carton') ? { ...gripper, max_payload_kg: gripper.cardboard_payload_kg } : gripper;
  c.checks.push(payloadCheck(robot, gripper, part, n, rules), ...gripperFitCheck(g2, part, n, req.product_type));
  const gf = gripForceCheck(gripper, part, n, rules); if (gf) c.checks.push(gf);
  const compat = gripper.for.includes(robot.kind);
  c.checks.push(chk('mount', 'Gripper class fits robot class', `gripper for: ${gripper.for.join(', ')}`, [inp('robot class', robot.kind, '', 'robot data')], compat ? 1 : 0, 1, '', compat));
  if (c.checks.some(k => !k.ok)) return c;                       // component-level failure: no layout needed
  const pallet = rules.pallets[req.pallet_type], unit = pickUnit(part, n);
  const pattern = layerPattern(pallet, unit), layers = layerCount(req.stack_height_mm, pallet.H, unit.H);
  const perPallet = pattern.length * n * layers;
  c.checks.push(chk('pattern', 'Pallet pattern exists', 'units per layer x layers within stack height', [inp('pallet', pallet.name, '', req.source?.pallet_type || 'customer'),
    inp('units per layer', pattern.length * n, '', 'pattern (computed)'), inp('layers', layers, '', 'floor((stack - pallet) / unit height)')], perPallet, 1, 'units per pallet', perPallet >= 1, { sense: '>=' }));
  if (perPallet < 1) return c;
  const interval = perPallet / req.rate_per_min;
  const stations = interval < rules.two_stations_if_pallet_interval_below_min ? 2 : 1;
  Object.assign(c, { part, unit, pallet, pattern, layers, per_pallet: perPallet, pallet_interval_min: r1(interval), stations, rules });
  // layout search: pedestal height x pallet distance, keep the layout with the largest reach slack
  const dmin = Math.max(400, unit.W / 2 + 200);
  let best = null;
  for (const base_h of rules.pedestal_options_mm) for (let d = dmin; d <= dmin + 800; d += 50) {
    const layout = buildLayout(robot, pallet, unit, req, base_h, d, stations, rules);
    const rc = reachCheck({ ...c, layout });
    const score = (rc.ok ? 1e6 : 0) + rc.slack_mm - base_h * 0.05;
    if (!best || score > best.score) best = { score, layout, rc };
  }
  c.layout = best.layout; c.checks.push(best.rc);
  c.checks.push(cycleCheck(c, req.rate_per_min));
  const load = perPallet * part.mass_kg;
  c.checks.push(chk('pallet_load', 'Pallet load', 'units per pallet x mass <= pallet load limit', [inp('units per pallet', perPallet, '', 'computed'), inp('load limit', pallet.max_load_kg, 'kg', 'pallet standard')], load, pallet.max_load_kg, 'kg', load <= pallet.max_load_kg));
  if (req.space) {
    const [a, b] = c.layout.footprint, [A, B] = req.space;
    const fits = (a <= A && b <= B) || (a <= B && b <= A);
    c.checks.push(chk('space', 'Cell footprint fits the available space', 'fence footprint <= available space (either orientation)',
      [inp('cell footprint', `${a} x ${b}`, 'mm', 'layout (computed)'), inp('available', `${A} x ${B}`, 'mm', 'customer')], Math.max(a, b), Math.max(A, B), 'mm', fits, { footprint: [a, b] }));
  }
  c.ok = c.checks.every(k => k.ok);
  c.price = priceOf(c, rules);
  c.min_margin_pct = Math.min(...c.checks.filter(k => k.margin_pct !== undefined).map(k => k.margin_pct));
  return c;
}

export function solve(req, opts = {}) {
  const rules = opts.rules || loadRules(), R = opts.robots || loadRobots(), G = opts.grippers || loadGrippers();
  const cands = [];
  for (const robot of R) for (const gripper of G) for (const n of [1, 2]) cands.push(evalCandidate(robot, gripper, n, req, rules));
  const feasible = cands.filter(c => c.ok).sort((a, b) => a.price.mid - b.price.mid);
  // per robot: its best attempt and why it failed
  const rejected = [];
  for (const robot of R) {
    if (feasible.some(c => c.robot.id === robot.id)) continue;
    const mine = cands.filter(c => c.robot.id === robot.id).sort((a, b) => (a.layout ? 0 : 1) - (b.layout ? 0 : 1) || a.checks.filter(k => !k.ok).length - b.checks.filter(k => !k.ok).length || b.checks.length - a.checks.length)[0];   // the attempt that got furthest
    rejected.push({ robot: `${robot.maker} ${robot.model}`, robot_id: robot.id, tried: `${mine.gripper.model}, ${mine.n} per pick`,
      fails: mine.checks.filter(k => !k.ok).map(k => ({ id: k.id, label: k.label, value: k.value, limit: k.limit, unit: k.unit, sense: k.sense || '<=' })) });
  }
  return { feasible: feasible.length > 0, best: feasible[0] || null, alternatives: feasible.slice(1, 6), n_candidates: cands.length, n_feasible: feasible.length, rejected };
}
const signature = s => s.best ? `${s.best.robot.id}|${s.best.gripper.id}|${s.best.n}|${s.best.stations}` : 'infeasible';

/** highest value of one requirement for which any candidate is still feasible (bisection on the real solver) */
function frontier(req, key, lo, hi, opts, digits = 1) {
  if (!solve({ ...req, [key]: lo }, opts).feasible) return null;
  for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (solve({ ...req, [key]: m }, opts).feasible) lo = m; else hi = m; }
  const v = Math.floor(lo * 10 ** digits) / 10 ** digits, s = solve({ ...req, [key]: v }, opts);
  return s.feasible ? { key, value: v, with: `${s.best.robot.maker} ${s.best.robot.model}, ${s.best.gripper.model}, ${s.best.n} per pick` } : null;
}

export function analyse(parsed, opts = {}) {
  const rules = opts.rules || loadRules();
  const f = parsed.fields, has = k => f[k] !== undefined;
  const missing = FIELDS.filter(F => F.keys ? !F.keys.every(has) : !has(F.key));
  const blocking = missing.filter(F => F.blocking);
  const stated = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v]));
  if (blocking.length) return { status: 'need_input', stated, questions: blocking.map(F => ({ key: F.key, label: F.label, question: F.q, kind: 'blocking', why: 'no concept can be calculated without it' })), assumptions: [], engineer_items: [], flags: parsed.flags };
  const req = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.value]));
  const assumptions = [], tech = missing.filter(F => !F.commercial && F.scen);
  for (const F of tech) { const typ = F.scen[1]; if (F.keys) Object.assign(req, typ); else if (F.key !== 'space') req[F.key] = typ; }
  const result = solve(req, opts), base = signature(result);
  const questions = [];
  for (const F of tech) {
    const outcomes = F.scen.map(v => { const r2 = F.keys ? { ...req, ...v } : { ...req, [F.key]: v }; return { v, sig: signature(solve(r2, opts)) }; });
    const changes = outcomes.some(o => o.sig !== base) || (F.key === 'space' && new Set(outcomes.map(o => o.sig)).size > 1);
    const show = v => F.keys ? `${v.L} x ${v.W} x ${v.H}` : Array.isArray(v) ? v.join(' x ') : v;
    const detail = outcomes.map(o => `${show(o.v)}${F.unit ? ' ' + F.unit : ''} -> ${o.sig === 'infeasible' ? 'no feasible cell' : o.sig.split('|').slice(0, 1) + (o.sig.split('|')[2] === '2' ? ' (2 per pick)' : '')}`);
    if (changes) questions.push({ key: F.key, label: F.label, question: F.q, kind: 'decides', why: `the answer changes the concept (${F.decides})`, detail });
    else if (F.key !== 'space') questions.push({ key: F.key, label: F.label, question: F.q, kind: 'confirm', why: `assumed ${show(F.scen[1])}${F.unit ? ' ' + F.unit : ''}; the concept is the same across the plausible range`, detail });
    else questions.push({ key: F.key, label: F.label, question: F.q, kind: 'confirm', why: 'the cell footprint is given below; please confirm it fits', detail });
    if (F.key !== 'space') assumptions.push({ key: F.key, label: F.label, value: show(F.scen[1]), unit: F.unit || '', changes_result: changes });
  }
  for (const F of missing.filter(F => F.commercial)) questions.push({ key: F.key, label: F.label, question: F.q, kind: 'commercial', why: F.key === 'budget_eur' ? 'needed to say whether the price range is a lead' : 'needed for the payback calculation' });
  const order = { decides: 0, confirm: 1, commercial: 2 }; questions.sort((a, b) => order[a.kind] - order[b.kind]);

  const out = { status: result.feasible ? (questions.some(q => q.kind === 'decides') ? 'open_questions' : 'concept_ready') : 'infeasible', stated, req, questions, assumptions, flags: parsed.flags, result };
  out.engineer_items = engineerItems(req, parsed.flags, result, rules);
  if (result.best) { out.commercial = commercial(req, result.best, rules); out.safety = safetyConcept(result.best); }
  if (!result.feasible) {
    out.frontier = [frontier(req, 'rate_per_min', 0.5, req.rate_per_min, opts), frontier(req, 'mass_kg', 0.5, req.mass_kg, opts), frontier(req, 'stack_height_mm', 400, req.stack_height_mm, opts, -1)].filter(Boolean)
      .map(x => ({ ...x, stated: req[x.key], text: { rate_per_min: `feasible up to ${x.value} per minute (stated: ${req.rate_per_min})`, mass_kg: `feasible up to ${x.value} kg per unit (stated: ${req.mass_kg})`, stack_height_mm: `feasible up to ${x.value} mm stack height (stated: ${req.stack_height_mm})` }[x.key] }));
    if (req.space) { const s2 = solve({ ...req, space: undefined }, opts); if (s2.feasible) out.frontier.push({ key: 'space', value: s2.best.layout.footprint, stated: req.space, with: `${s2.best.robot.maker} ${s2.best.robot.model}`, text: `feasible if ${s2.best.layout.footprint.join(' x ')} mm of floor space is available (stated: ${req.space.join(' x ')})` }); }
    // which checks block most candidates
    out.blockers = result.rejected.flatMap(r => r.fails.map(x => x.label)).reduce((m, l) => (m[l] = (m[l] || 0) + 1, m), {});
  }
  return out;
}

function engineerItems(req, flags, result, rules) {
  const items = flags.map(x => ({ id: x.id, why: x.why, source: `customer wrote "${x.quote}"` }));
  const dens = req.mass_kg / (req.L * req.W * req.H / 1e6);
  if (dens > 1.5 || dens < 0.03) items.push({ id: 'numbers', why: `stated weight and size give ${r1(dens, 2)} kg per litre, which is unusual: check the customer's numbers`, source: 'computed from mass and dimensions' });
  const b = result.best;
  if (b) {
    for (const k of b.checks) if (k.margin_pct !== undefined && k.margin_pct < 8) items.push({ id: 'margin_' + k.id, why: `${k.label}: only ${k.margin_pct} % above the limit that already includes the house margin; confirm with real data`, source: 'computed' });
    if (b.n > 1) items.push({ id: 'multipick', why: `${b.n} units per pick: the infeed must present them side by side and the pattern must allow placing them together`, source: 'concept' });
    if (b.robot.kind === 'cobot') items.push({ id: 'cobot_safety', why: 'collaborative robot with this payload: speeds near people must be limited; whether a scanner or a fence is needed is decided in the risk assessment', source: 'house rule' });
    if (b.gripper.type === 'vacuum') items.push({ id: 'surface', why: 'vacuum grip assumes a closed, flat, reasonably airtight top surface: confirm with a sample carton', source: 'house rule' });
    if (b.stations === 2) items.push({ id: 'pallet_logistics', why: `a pallet is full every ${b.pallet_interval_min} min: two stations are planned; who brings empty pallets and removes full ones?`, source: 'computed from rate and pattern' });
  }
  items.push({ id: 'risk_assessment', why: 'the risk assessment of the final cell and the feasibility check stay with an engineer; this concept does not replace them', source: 'always' });
  return items;
}
function commercial(req, b, rules) {
  const out = { price: b.price };
  if (req.budget_eur) out.budget = { budget: req.budget_eur, ok: b.price.hi <= req.budget_eur, text: b.price.hi <= req.budget_eur ? 'upper price is within the stated budget' : b.price.lo > req.budget_eur ? `even the lower price is ${Math.round((b.price.lo / req.budget_eur - 1) * 100)} % over the stated budget` : 'budget lies inside the price range' };
  if (req.shifts && req.operators_per_shift && req.labour_eur_h) {
    const p = rules.payback, saving = req.shifts * req.operators_per_shift * req.labour_eur_h * p.hours_per_shift * p.work_days_per_year;
    const run = b.price.mid * p.running_cost_frac, net = saving - run;
    out.payback = { formula: 'price / (shifts x people x labour cost x hours per shift x work days - running cost)', saving_per_year: Math.round(saving), running_per_year: Math.round(run),
      years_lo: r1(b.price.lo / net, 1), years_hi: r1(b.price.hi / net, 1), inputs: [inp('shifts', req.shifts, '', 'customer'), inp('people per shift', req.operators_per_shift, '', 'customer'), inp('labour cost', req.labour_eur_h, 'EUR/h', 'customer'),
        inp('hours per shift', p.hours_per_shift, 'h', 'house rule'), inp('work days', p.work_days_per_year, '/year', 'house rule'), inp('running cost', p.running_cost_frac * 100, '% of price / year', 'house rule')] };
  }
  return out;
}
export function safetyConcept(b) {
  const dev = b.robot.kind === 'cobot'
    ? [{ id: 'scanner', name: 'Area scanner (speed reduction and stop zones)' }, { id: 'estop', name: 'Emergency stop' }]
    : [{ id: 'fence', name: 'Guard fence 2.2 m' }, { id: 'door', name: 'Access door with interlock and guard locking' },
       ...b.layout.pallets.map(p => ({ id: 'lc_' + p.id, name: `Light curtain with muting, pallet station ${p.id}` })), { id: 'estop', name: 'Emergency stop' }];
  return { devices: dev, note: 'proposal for the price range only; the safety concept is fixed in the risk assessment by a person' };
}
