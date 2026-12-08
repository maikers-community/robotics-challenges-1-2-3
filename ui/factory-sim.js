// The small carbon parts factory as a timeline: one bumper goes from layup through the autoclave and the KUKA trimming
// cell to the bench, while the CNC machine mills its brackets. Pure numbers, no drawing: the 3D view only shows this state.
//
// Everything here is INVENTED for the demo: the layout, the times, the cure recipe, the bracket count.
// Simplifications: one part in the line at a time; a fixed sequence, not a scheduler; each step is shown at its own
// pace (the clock jumps faster through the long steps); transfers are straight slides, no crane or operator.
export const PLANT = {
  aisle_x: 5.0, deck_m: 0.59,
  z: { layup: -13, autoclave: -8, cell: 0, bench: 6.5, rack: 9.8 },
  x: { layup: 3.5, autoclave: -0.6, fixture: 1.7, bench: 3.0 },
  rack_slots: 4, rack_pitch_m: 0.42, brackets_per_part: 4, bracket_stock_start: 4,
  cnc: { loop_s: 15, conveyor_s: 6, minutes_per_bracket: 18 },
  cure: { ramp_k_per_min: 2, hold_c: 180, hold_min: 60, cool_k_per_min: 3, bar: 6, total_min: 180 },
  shift_start_min: 6 * 60, source: 'invented for the demo',
  // the robot stands on a floor rail and serves a finishing line between two trimming jobs
  rail: { x_min: -4.6, job_s: 6, return_s: 1.6, row_z: 1.5, jobs_per_cycle: 5 },
};
/** the pieces along the rail and what the robot does to each (the ten pieces and three tasks of the reference recording) */
export const OBJECTS = [['s-curve', 'S-curve sheet', 'Sanding'], ['window', 'Window frame', 'Powder coating'], ['container', 'Container', 'Welding'], ['table', 'Table top', 'Sanding'],
  ['sphere', 'Sphere', 'Powder coating'], ['pyramid', 'Pyramid', 'Welding'], ['ramp', 'Incline ramp', 'Sanding'], ['crate', 'Crate', 'Powder coating'], ['cube', 'Cube weldment', 'Welding'], ['drum', 'Drum', 'Powder coating']]
  .map(([id, name, task], i) => ({ id, name, task, x: -1.0 - 0.9 * Math.floor(i / 2), z: (i % 2 ? 1 : -1) * 1.5 }));
/** the steps of one part: [id, what happens, seconds on screen, minutes in the factory] */
export const phases = (trimMin = 38) => [
  ['layup', 'Laying up the laminate', 6, 45], ['toAgv', 'Mould onto the transport', 1.5, 2], ['drive1', 'Transport to the autoclave', 2, 2],
  ['acIn', 'Loading the autoclave', 2.5, 3], ['acClose', 'Autoclave door closes', 1.2, 1], ['cure', 'Curing under heat and pressure', 8, PLANT.cure.total_min],
  ['acOpen', 'Autoclave door opens', 1.2, 1], ['acOut', 'Unloading the autoclave', 2.5, 3], ['drive2', 'Transport to the trimming cell', 3, 3],
  ['gateOpen1', 'Cell gate opens, robot stopped', 1, 1], ['load', 'Part onto the fixture', 2, 3], ['gateClose1', 'Cell gate closes', 1, 1],
  ['trim', 'Robot trims the part', 12, trimMin],
  ['gateOpen2', 'Cell gate opens, robot stopped', 1, 1], ['unload', 'Part off the fixture', 2, 3], ['gateClose2', 'Cell gate closes', 1, 1],
  ['drive3', 'Transport to the bench', 2.6, 3], ['toBench', 'Part onto the bench', 1.8, 2], ['assemble', 'Fitting the brackets', 3, 10],
  ['inspect', 'Measuring the part', 2.5, 6], ['toRack', 'Finished part to the rack', 2.2, 2],
].map(([id, label, show, min]) => ({ id, label, show, min }));
export const cycleSeconds = (trimMin = 38) => Math.round(phases(trimMin).reduce((s, p) => s + p.show, 0) * 1000) / 1000;

const clamp = v => Math.max(0, Math.min(1, v)), E = v => { v = clamp(v); return v * v * (3 - 2 * v); }, hop = v => Math.sin(Math.PI * E(v)), r1 = v => Math.round(v * 10) / 10;
/** temperature and pressure in the autoclave m minutes into the cure */
export function cureAt(m) {
  const c = PLANT.cure, up = (c.hold_c - 20) / c.ramp_k_per_min, coolFrom = up + c.hold_min;
  const temp = m < up ? 20 + c.ramp_k_per_min * m : m < coolFrom ? c.hold_c : Math.max(60, c.hold_c - (m - coolFrom) * c.cool_k_per_min);
  const bar = m < 20 ? c.bar * m / 20 : m < c.total_min - 15 ? c.bar : Math.max(0, c.bar * (c.total_min - m) / 15);
  return { temp_c: Math.round(temp), bar: r1(bar) };
}

/** the whole factory t seconds (screen time at 1x) after the start */
export function stateAt(t, { trimMin = 38 } = {}) {
  const P = phases(trimMin), T = cycleSeconds(trimMin), cycle = Math.floor(t / T), u = t - cycle * T, Z = PLANT.z, X = PLANT.x, A = PLANT.aisle_x;
  let k = 0, s0 = 0; while (k < P.length - 1 && u >= s0 + P[k].show) { s0 += P[k].show; k++; }
  const cur = P[k], f = clamp((u - s0) / cur.show), idx = Object.fromEntries(P.map((p, i) => [p.id, i]));
  const pr = id => idx[id] < k ? 1 : idx[id] > k ? 0 : f, is = (...ids) => ids.includes(cur.id);
  const minBefore = P.slice(0, k).reduce((s, p) => s + p.min, 0), minCycle = P.reduce((s, p) => s + p.min, 0), clock = cycle * minCycle + minBefore + f * cur.min;
  // the transport vehicle: always on the aisle; it goes back to layup while the bench works
  const s3 = P.slice(0, idx.assemble).reduce((s, p) => s + p.show, 0), back = E((u - s3) / (T - s3));
  const fwd = Z.layup + (Z.autoclave - Z.layup) * E(pr('drive1')) + (Z.cell - Z.autoclave) * E(pr('drive2')) + (Z.bench - Z.cell) * E(pr('drive3'));
  const agv = { x: A, z: fwd + (Z.layup - Z.bench) * back, moving: is('drive1', 'drive2', 'drive3') || (u > s3 && back > 0.001 && back < 0.999) };
  // the mould: on the layup table, on the vehicle, or in the autoclave
  const mould = { x: A - (A - X.layup) * (E(pr('layup') / 0.2) - E(pr('toAgv'))) - (A - X.autoclave) * (E(pr('acIn')) - E(pr('acOut'))), z: agv.z };
  // the part: on the mould until it is loaded onto the fixture, back on the mould to the bench, then to the rack
  const slot = cycle % PLANT.rack_slots;
  const part = {
    x: mould.x - (A - X.fixture) * (E(pr('load')) - E(pr('unload'))) - (A - X.bench) * E(pr('toBench')),
    z: fwd + (Z.rack - Z.bench) * E((pr('toRack') - 0.25) / 0.75),
    y: 0.35 * (hop(pr('load')) * (is('load') ? 1 : 0) + hop(pr('unload')) * (is('unload') ? 1 : 0) + hop(pr('toBench')) * (is('toBench') ? 1 : 0)) + slot * PLANT.rack_pitch_m * E(pr('toRack') / 0.3),
    laid: clamp((pr('layup') - 0.2) / 0.8), cured: pr('cure'), trim: pr('trim'), slot,
    on: idx.load > k ? 'mould' : idx.unload >= k ? 'fixture' : idx.toBench > k ? 'mould' : idx.toRack > k ? 'bench' : 'rack',
  };
  const m = pr('cure') * PLANT.cure.total_min, cure = is('cure') ? cureAt(m) : { temp_c: idx.cure < k && idx.acOut >= k ? 60 : 20, bar: 0 };
  const autoclave = { door: clamp(1 - E(pr('acClose')) + E(pr('acOpen'))), ...cure, minute: Math.round(m), running: is('cure'), loaded: idx.acIn <= k && idx.acOut >= k && !(is('acIn') && f < 0.5) };
  const gate = clamp(E(pr('gateOpen1')) - E(pr('gateClose1')) + E(pr('gateOpen2')) - E(pr('gateClose2')));
  // the robot on its rail: finishing jobs before the part arrives and after it has left; at home and still whenever the gate moves
  const RL = PLANT.rail, J = RL.job_s, NO = OBJECTS.length, tB = P.slice(0, idx.drive3).reduce((a, p) => a + p.show, 0);
  const robot = { x: 0, moving: false, job: null, jobs_done: cycle * RL.jobs_per_cycle };
  for (const [start, count, off] of [[0, RL.jobs_per_cycle - 1, 0], [tB, 1, RL.jobs_per_cycle - 1]]) {
    const loc = u - start; if (loc < 0) continue; const j = Math.floor(loc / J), n0 = cycle * RL.jobs_per_cycle + off;
    robot.jobs_done = n0 + Math.min(j, count);
    if (j < count) { const n = n0 + j, g = (loc - j * J) / J, o = OBJECTS[n % NO], from = j === 0 ? 0 : OBJECTS[(n - 1) % NO].x;
      const stage = g < 0.25 ? 'travel' : g < 0.45 ? 'scan' : g < 0.9 ? 'work' : 'lift', sf = g < 0.25 ? g / 0.25 : g < 0.45 ? (g - 0.25) / 0.2 : g < 0.9 ? (g - 0.45) / 0.45 : (g - 0.9) / 0.1;
      robot.x = stage === 'travel' ? from + (o.x - from) * E(sf) : o.x; robot.moving = stage === 'travel' && sf > 0 && from !== o.x; robot.job = { n, index: n % NO, id: o.id, name: o.name, task: o.task, stage, f: sf }; }
    else { const b = (loc - count * J) / RL.return_s, last = OBJECTS[(n0 + count - 1) % NO].x; robot.x = b < 1 ? last * (1 - E(b)) : 0; robot.moving = b > 0 && b < 1; robot.job = null; }
  }
  const pass = robot.jobs_done % NO, objects = OBJECTS.map((o, i) => ({ id: o.id, done: i < pass, stage: robot.job?.index === i ? robot.job.stage : null }));
  const cell = { gate, cutting: is('trim'), trim: pr('trim'), light: is('trim') || robot.job ? 'green' : 'yellow' };
  // the CNC machine runs its own loop: door, blank in, milling, door, bracket out to the conveyor
  const C = PLANT.cnc, L = C.loop_s, n = Math.floor(t / L), v = t - n * L, seg = (a, b) => clamp((v - a) / (b - a));
  const cnc = { door: clamp(E(seg(0, 1.2)) - E(seg(2.4, 3.4)) + E(seg(11.4, 12.4)) - E(seg(13.6, 14.6))), blank_in: seg(1.2, 2.4), milling: v >= 3.4 && v < 11.4, mill: seg(3.4, 11.4), out: seg(12.4, 13.6),
    has_blank: v >= 1.2 && v < 13.6, made: n + (v >= 13.6 ? 1 : 0), belt: [] };
  let arrived = 0; for (let i = Math.max(0, n - 2); i <= n; i++) { const age = t - (i * L + 13.6); if (age >= 0 && age < C.conveyor_s) cnc.belt.push(age / C.conveyor_s); }
  for (let i = 0; i <= n; i++) if (t - (i * L + 13.6) >= C.conveyor_s) arrived++;
  const fitted = is('assemble') ? Math.floor(E(f) * PLANT.brackets_per_part + 1e-9) : idx.assemble < k ? PLANT.brackets_per_part : 0;
  const bench = { fitted, scan: pr('inspect'), measuring: is('inspect'), ok: idx.inspect < k, stock: PLANT.bracket_stock_start + arrived - cycle * PLANT.brackets_per_part - fitted };
  const pct = v => Math.round(v * 100) + ' %';
  const stations = [
    { id: 'layup', name: 'Layup', busy: is('layup'), f: pr('layup'), text: is('layup') ? (f < 0.2 ? 'Mould arrives' : 'Laying up · ' + pct(part.laid)) : 'Waiting for the mould' },
    { id: 'autoclave', name: 'Autoclave', busy: is('cure'), f: pr('cure'), text: is('cure') ? `Curing · ${cure.temp_c} °C · ${cure.bar.toFixed(1)} bar · minute ${Math.round(m)} of ${PLANT.cure.total_min}` : is('acIn') ? 'Loading' : is('acOut') ? 'Unloading' : is('acClose', 'acOpen') ? 'Door moving · no pressure' : 'Open, empty' },
    { id: 'cell', name: 'KUKA cell', busy: is('trim') || !!robot.job, f: is('trim') ? f : robot.job ? ({ travel: 0, scan: 0.1, work: 0.2 + 0.8 * robot.job.f, lift: 1 })[robot.job.stage] : 0,
      text: is('trim') ? 'Trimming the bumper · ' + pct(f) : robot.job ? `${robot.job.task} · ${robot.job.name} · ${({ travel: 'piece arriving', scan: 'scanning', work: 'working', lift: 'done' })[robot.job.stage]}` : gate > 0 ? 'Gate open · robot stopped' : robot.moving ? 'Next piece coming' : 'Ready, gate closed' },
    { id: 'cnc', name: 'CNC machine', busy: cnc.milling, f: cnc.mill, text: cnc.milling ? 'Milling a bracket · ' + pct(cnc.mill) : cnc.door > 0 ? 'Door open · spindle off' : 'Ready' },
    { id: 'bench', name: 'Bench', busy: is('assemble', 'inspect'), f: is('inspect') ? f : fitted / PLANT.brackets_per_part, text: is('assemble') ? `Fitting brackets · ${fitted} of ${PLANT.brackets_per_part}` : is('inspect') ? 'Measuring · ' + pct(f) : is('toRack') ? 'Measured, passed' : `Waiting · ${bench.stock} brackets in stock` },
    { id: 'agv', name: 'Transport', busy: agv.moving, f: 0, text: agv.moving ? 'Driving' : is('acIn', 'acOut', 'load', 'unload', 'toBench', 'toAgv') ? 'Docked, transferring' : 'Waiting' },
  ];
  const day = PLANT.shift_start_min + clock, hh = Math.floor(day / 60) % 24, mm = Math.floor(day % 60);
  return { t, cycle, phase: { id: cur.id, label: cur.label, f, index: k, of: P.length }, clock_min: clock, clock: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
    agv, mould, part, autoclave, cell, robot, objects, cnc, bench, stations, finished: cycle, rack: cycle % PLANT.rack_slots, shipped: Math.floor(cycle / PLANT.rack_slots) * PLANT.rack_slots };
}

// ---------------------------------------------------------------- the robot on command (challenge 1)
/** seconds of one commanded job: drive there, scan, work (per pass), lift, drive home */
export const JOB = { travel_s: 1.6, scan_s: 1.3, pass_s: 2.8, lift_s: 0.6, home_s: PLANT.rail.return_s };
export const jobSeconds = (passes = 1) => JOB.travel_s + JOB.scan_s + JOB.pass_s * passes + JOB.lift_s + JOB.home_s;
/** is the cell closed and not trimming from t for `need` seconds? Only then may a commanded job start. */
export function cellFree(t, need, o) { for (let d = 0; d <= need + 1e-9; d += 0.25) { const s = stateAt(t + d, o); if (s.cell.gate > 0 || s.cell.cutting) return false; } return true; }
/** computed checks of a commanded job, before a person (or the autonomous mode) may start it */
export function jobChecks(job, t, o) {
  const ob = OBJECTS[job.index], need = jobSeconds(job.passes), free = cellFree(t, need, o);
  return [
    { id: 'piece', label: 'Piece is on the line', ok: !!ob, text: ob ? `${ob.name} at ${Math.abs(ob.x).toFixed(1)} m up the line` : 'unknown piece' },
    { id: 'rail', label: 'On the belt', ok: !!ob && ob.x >= PLANT.rail.x_min && ob.x <= 0, text: ob ? `${Math.abs(ob.x).toFixed(1)} m of ${Math.abs(PLANT.rail.x_min).toFixed(1)} m` : '' },
    { id: 'task', label: 'Task the robot can do', ok: ['Sanding', 'Powder coating', 'Welding'].includes(job.task), text: job.task || 'none found' },
    { id: 'passes', label: 'Passes within the limit', ok: job.passes >= 1 && job.passes <= 3, text: `${job.passes} of at most 3` },
    { id: 'free', label: 'Cell closed, no trimming', ok: free, wait: !free, text: free ? `free for the ${need.toFixed(1)} s the job takes` : 'busy now: the job starts when the cell is free' },
  ];
}
/** the factory with the scheduled finishing jobs replaced by one commanded job (or none): job = { index, task, passes, start } */
export function operatorState(st, job, done = []) {
  const robot = { x: 0, moving: false, job: null, jobs_done: done.length, finished: false };
  if (job && job.start != null && st.t >= job.start) { const o = OBJECTS[job.index], J = JOB, w = J.pass_s * job.passes, u = st.t - job.start, a = J.travel_s, b = a + J.scan_s, c = b + w, d = c + J.lift_s, e = d + J.home_s;
    const mk = (stage, f) => { robot.x = o.x; robot.job = { n: done.length, index: job.index, id: o.id, name: o.name, task: job.task, stage, f, passes: job.passes }; };
    if (u < a) { mk('travel', u / a); robot.x = o.x * E(u / a); robot.moving = u > 0; } else if (u < b) mk('scan', (u - a) / J.scan_s); else if (u < c) mk('work', ((u - b) / J.pass_s) % 1); else if (u < d) mk('lift', (u - c) / J.lift_s);
    else if (u < e) { robot.x = o.x * (1 - E((u - d) / J.home_s)); robot.moving = true; } else robot.finished = true;
    if (robot.job?.stage === 'work') robot.job.pass = Math.min(job.passes, Math.floor((u - b) / J.pass_s) + 1); }
  const objects = OBJECTS.map((o, i) => ({ id: o.id, done: done.includes(i), stage: robot.job?.index === i ? robot.job.stage : null }));
  const cell = { ...st.cell, light: st.cell.cutting || robot.job ? 'green' : 'yellow' }, j = robot.job;
  const stations = st.stations.map(x => x.id !== 'cell' || st.cell.cutting ? x : { ...x, busy: !!j, f: j ? ({ travel: 0, scan: 0.1, work: 0.2 + 0.8 * j.f, lift: 1 })[j.stage] : 0,
    text: j ? `${j.task} · ${j.name} · ${({ travel: 'piece arriving', scan: 'scanning', work: 'working', lift: 'done' })[j.stage]}` : st.cell.gate > 0 ? 'Gate open · robot stopped' : robot.moving ? 'Next piece coming' : 'Waiting for a command' });
  return { ...st, robot, objects, cell, stations };
}
/** the factory with the CNC machine stopped on an alarm (challenge 3, scripted) */
export function cncStopped(st, text = 'Stopped · alarm') {
  const cnc = { ...st.cnc, door: 0, blank_in: 1, milling: false, mill: 0.35, out: 0, belt: [], has_blank: true, alarm: true };
  return { ...st, cnc, stations: st.stations.map(x => x.id === 'cnc' ? { ...x, busy: false, f: 0, alarm: true, text } : x) };
}
