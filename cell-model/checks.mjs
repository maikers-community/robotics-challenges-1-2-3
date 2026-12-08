// The computed checks. Used by the concept stage (to choose) and by the variants stage (to re-verify
// the SAME cell). Every check returns its formula, its inputs with their source, the result and the limit.
import { reach, toWorld, moveTime, inBox, r1 } from './geometry.mjs';
import { slotsOfLayer } from './pattern.mjs';

const G = 9.81;
const inp = (name, value, unit, source) => ({ name, value, unit, source });
const mk = (id, label, formula, inputs, value, limit, unit, ok, extra = {}) =>
  ({ id, label, formula, inputs, value: r1(value, 2), limit: r1(limit, 2), unit, ok, ...extra });

/** unit = what the gripper picks per cycle: n cartons side by side */
export const pickUnit = (part, n) => ({ id: part.id, L: part.L, W: part.W * n, H: part.H, mass_kg: part.mass_kg * n, n });

export function payloadCheck(robot, gripper, part, n, rules) {
  const load = part.mass_kg * n + gripper.mass_kg, limit = robot.payload_kg * (1 - rules.payload_margin);
  return mk('payload', 'Payload including gripper', 'n x part mass + gripper mass <= rated payload x (1 - margin)',
    [inp('part mass', part.mass_kg, 'kg', part.source?.mass_kg || 'part data'), inp('parts per pick', n, '', 'concept'),
     inp('gripper mass', gripper.mass_kg, 'kg', 'gripper datasheet'), inp('rated payload', robot.payload_kg, 'kg', 'robot datasheet'),
     inp('margin', rules.payload_margin * 100, '%', 'house rule')],
    load, limit, 'kg', load <= limit + 1e-9, { margin_pct: r1((limit - load) / limit * 100) });
}

export function gripperFitCheck(gripper, part, n, productType) {
  const u = pickUnit(part, n), out = [];
  const suits = gripper.suits.includes(productType);
  out.push(mk('gripper_type', 'Gripper principle fits product', `gripper suits: ${gripper.suits.join(', ')}`,
    [inp('product type', productType, '', 'customer')], suits ? 1 : 0, 1, '', suits));
  const cap = part.mass_kg * n <= gripper.max_payload_kg;
  out.push(mk('gripper_payload', 'Gripper rated load', 'n x part mass <= gripper max payload',
    [inp('gripper max payload', gripper.max_payload_kg, 'kg', 'gripper datasheet')], part.mass_kg * n, gripper.max_payload_kg, 'kg', cap));
  // overhang: the gripper must not be larger than the unit (it would hit neighbours on the pallet)
  const [gl, gw] = gripper.footprint_mm, big = Math.max(u.L, u.W), small = Math.min(u.L, u.W);
  const over = Math.max(Math.max(gl, gw) - big, Math.min(gl, gw) - small, 0);
  out.push(mk('gripper_overhang', 'Gripper stays inside part outline', 'gripper footprint <= pick unit footprint (else it collides with neighbouring parts)',
    [inp('gripper footprint', `${gl} x ${gw}`, 'mm', 'gripper data'), inp('pick unit', `${u.L} x ${u.W}`, 'mm', 'part geometry')], over, 0, 'mm overhang', over <= 0));
  return out;
}

export function gripForceCheck(gripper, part, n, rules) {
  if (gripper.type !== 'vacuum') return null;
  const u = pickUnit(part, n), [gl, gw] = gripper.footprint_mm;
  const big = Math.max(u.L, u.W), small = Math.min(u.L, u.W);
  const area = Math.min(Math.max(gl, gw), big) * Math.min(Math.min(gl, gw), small);
  const hold = gripper.vacuum_kpa * 1e-3 * area * gripper.fill;                 // N
  const need = rules.grip_safety_factor * u.mass_kg * (G + rules.vertical_accel_mps2);
  return mk('grip_force', 'Vacuum holding force', 'vacuum x covered area x fill factor >= S x m x (g + a)',
    [inp('vacuum on cardboard', gripper.vacuum_kpa, 'kPa', 'gripper data (estimate)'), inp('covered area', area, 'mm2', 'gripper and part geometry'),
     inp('fill factor', gripper.fill, '', 'gripper data (estimate)'), inp('safety factor S', rules.grip_safety_factor, '', 'house rule'),
     inp('vertical acceleration', rules.vertical_accel_mps2, 'm/s2', 'house rule')],
    hold, need, 'N', hold >= need, { sense: '>=', margin_pct: r1((hold - need) / need * 100) });
}

/** all TCP positions the cell must reach: pick, pick approach, and place + approach for every slot of every layer */
export function taskPoints(cell) {
  const { layout, unit, pattern, layers, rules } = cell, pts = [];
  const appr = cell.approach_mm ?? rules.approach_clearance_mm;
  const pick = toWorld(layout.infeed, [unit.L / 2, unit.W / 2, unit.H]);
  pts.push({ id: 'pick', tcp: pick }, { id: 'pick_above', tcp: [pick[0], pick[1], pick[2] + appr] });
  for (const st of layout.pallets) for (let k = 1; k <= layers; k++) {
    slotsOfLayer(pattern, cell.pallet, k).forEach((s, i) => {
      const p = toWorld(st.frame, [s.x, s.y, k * unit.H]);
      pts.push({ id: `${st.id}/L${k}/S${i + 1}`, tcp: p, layer: k, slot: i + 1, station: st.id },
               { id: `${st.id}/L${k}/S${i + 1}/above`, tcp: [p[0], p[1], p[2] + appr], layer: k, slot: i + 1, station: st.id });
    });
  }
  return pts;
}

export function reachCheck(cell) {
  const { robot, gripper, layout, rules } = cell;
  let worst = null, fails = 0; const pts = taskPoints(cell);
  for (const p of pts) {
    const r = reach(robot, layout.base_h, gripper.height_mm, p.tcp, rules.reach_margin);
    if (!r.ok) fails++;
    if (!worst || r.slack < worst.r.slack) worst = { p, r };
  }
  if (!worst) return mk('reach', 'Reach to every pick and place position', 'no positions', [], 0, 0, 'mm', false);
  const { p, r } = worst;
  return mk('reach', 'Reach to every pick and place position, all layers',
    'r_min <= |wrist - shoulder| <= reach x (1 - margin), wrist = TCP + gripper height',
    [inp('datasheet reach', robot.reach_mm, 'mm', 'robot datasheet'), inp('reach margin', rules.reach_margin * 100, '%', 'house rule'),
     inp('inner limit r_min', robot.r_min_mm, 'mm', 'estimate'), inp('pedestal height', layout.base_h, 'mm', 'layout (computed)'),
     inp('shoulder height on robot', robot.shoulder_h_mm, 'mm', 'estimate'), inp('gripper height', gripper.height_mm, 'mm', 'gripper data'),
     inp('positions checked', pts.length, '', 'pattern x layers'), inp('critical position', p.id, '', 'computed')],
    r.d, (r.d - r.rmin) < (r.rmax - r.d) ? r.rmin : r.rmax, 'mm', fails === 0,
    { fails, critical: p.id, slack_mm: r.slack, geom: { tcp: p.tcp.map(v => r1(v)), wrist: r.wrist }, sense: (r.d - r.rmin) < (r.rmax - r.d) ? '>=' : '<=', margin_pct: r1(r.slack / r.rmax * 100) });
}

export function cycleCheck(cell, rate_per_min) {
  const { robot, gripper, layout, unit, rules } = cell;
  const load = unit.mass_kg + gripper.mass_kg;
  const aLoaded = robot.a_mps2 * (1 - rules.load_accel_derate * load / robot.payload_kg);
  const aEmpty = robot.a_mps2 * (1 - rules.load_accel_derate * gripper.mass_kg / robot.payload_kg);
  const pick = toWorld(layout.infeed, [unit.L / 2, unit.W / 2, unit.H]);
  let sum = 0, n = 0, worst = 0, worstId = '', worstPath = 0;
  for (const p of taskPoints(cell)) {
    if (!p.layer || p.id.endsWith('/above')) continue;
    const zc = Math.max(pick[2], p.tcp[2]) + unit.H + rules.travel_clearance_mm;
    const path = (zc - pick[2]) + Math.hypot(p.tcp[0] - pick[0], p.tcp[1] - pick[1]) + (zc - p.tcp[2]);
    const t = moveTime(path, robot.v_mps, aLoaded) + moveTime(path, robot.v_mps, aEmpty) + gripper.t_grip_s + gripper.t_release_s + 2 * rules.settle_s;
    sum += t; n++; if (t > worst) { worst = t; worstId = p.id; worstPath = path; }
  }
  const avail = 60 / rate_per_min * unit.n * (1 - rules.cycle_margin), avg = n ? sum / n : Infinity;
  return mk('cycle', 'Cycle time against required rate',
    'worst cycle = t(path, loaded) + t(path, empty) + grip + release + settle;  path = lift + horizontal + lower;  must be <= 60/rate x parts per pick x (1 - margin)',
    [inp('required rate', rate_per_min, '/min', 'customer'), inp('parts per pick', unit.n, '', 'concept'),
     inp('path speed', robot.v_mps, 'm/s', 'estimate (invented)'), inp('acceleration loaded', r1(aLoaded, 2), 'm/s2', 'estimate, derated by load'),
     inp('grip + release', gripper.t_grip_s + gripper.t_release_s, 's', 'gripper data (estimate)'),
     inp('longest path (one way)', r1(worstPath), 'mm', 'layout (computed)'), inp('critical position', worstId, '', 'computed'),
     inp('margin', rules.cycle_margin * 100, '%', 'house rule')],
    worst, avail, 's', worst <= avail, { avg_s: r1(avg, 2), max_rate_per_min: r1(60 * unit.n * (1 - rules.cycle_margin) / worst, 1), margin_pct: r1((avail - worst) / avail * 100) });
}

/** checks a list of named TCP points (world) for reach and allowed working area — used on every program position */
export function positionCheck(cell, tcp, hangingPartH = 0) {
  const { robot, gripper, layout, rules } = cell;
  const r = reach(robot, layout.base_h, gripper.height_mm, tcp, rules.reach_margin);
  const wa = layout.working_area;
  const top = [tcp[0], tcp[1], tcp[2] + gripper.height_mm], bottom = [tcp[0], tcp[1], tcp[2] - hangingPartH];
  const inArea = inBox(top, wa) && inBox(bottom, wa);
  return { reach_ok: r.ok, reach_d: r.d, reach_max: r.rmax, reach_min: r.rmin, reach_slack: r.slack, area_ok: inArea, ok: r.ok && inArea, world: tcp.map(v => r1(v)) };
}
