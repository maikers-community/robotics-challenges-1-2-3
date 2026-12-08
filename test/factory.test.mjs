// The factory timeline: the rules that must hold at every moment of the simulation.
import test from 'node:test'; import assert from 'node:assert/strict';
import { PLANT, OBJECTS, phases, cycleSeconds, stateAt, cureAt } from '../ui/factory-sim.js';

const T = cycleSeconds(), steps = []; for (let t = 0; t < T * 3; t += 0.02) steps.push(stateAt(t));

test('one part takes exactly 60 s on screen and every step has a length', () => {
  assert.equal(T, 60); for (const p of phases()) assert.ok(p.show > 0 && p.min > 0, p.id);
});
test('the robot only cuts with the gate fully closed', () => {
  for (const s of steps) if (s.cell.cutting) assert.equal(s.cell.gate, 0, `t=${s.t}`);
  assert.ok(steps.some(s => s.cell.cutting) && steps.some(s => s.cell.gate === 1));
});
test('the autoclave only holds pressure or heat with the door fully closed', () => {
  for (const s of steps) if (s.autoclave.bar > 0 || s.autoclave.running) assert.equal(s.autoclave.door, 0, `t=${s.t}`);
  assert.equal(cureAt(100).temp_c, PLANT.cure.hold_c); assert.equal(cureAt(100).bar, PLANT.cure.bar); assert.equal(cureAt(PLANT.cure.total_min).bar, 0);
});
test('the CNC spindle only runs with the door fully closed', () => {
  for (const s of steps) if (s.cnc.milling) assert.equal(s.cnc.door, 0, `t=${s.t}`);
});
test('the part is only loaded or unloaded while the gate is fully open', () => {
  for (const s of steps) if (['load', 'unload'].includes(s.phase.id)) assert.equal(s.cell.gate, 1, `t=${s.t}`);
});
test('nothing jumps: vehicle, mould and part move less than 0.25 m per step', () => {
  for (let i = 1; i < steps.length; i++) { const a = steps[i - 1], b = steps[i];
    for (const k of ['agv', 'mould']) assert.ok(Math.hypot(b[k].x - a[k].x, b[k].z - a[k].z) < 0.25, `${k} at t=${b.t}`);
    if (a.cycle === b.cycle) assert.ok(Math.hypot(b.part.x - a.part.x, b.part.z - a.part.z, b.part.y - a.part.y) < 0.25, `part at t=${b.t}`); }
});
test('the vehicle stays on the aisle and the part ends in the rack', () => {
  for (const s of steps) assert.equal(s.agv.x, PLANT.aisle_x);
  const end = stateAt(T - 0.001); assert.equal(end.part.on, 'rack'); assert.ok(Math.abs(end.part.z - PLANT.z.rack) < 0.01); assert.equal(stateAt(T).finished, 1);
});
test('the bench never runs out of brackets and the clock only goes forward', () => {
  for (let i = 0; i < steps.length; i++) { assert.ok(steps[i].bench.stock >= 0, `t=${steps[i].t}`); if (i) assert.ok(steps[i].clock_min >= steps[i - 1].clock_min); }
});

test('the robot is at home and still whenever the gate is not closed or it trims', () => {
  for (const s of steps) if (s.cell.gate > 0 || s.cell.cutting) { assert.equal(s.robot.x, 0, `t=${s.t}`); assert.equal(s.robot.moving, false); assert.equal(s.robot.job, null); }
});
test('the robot stays on its rail, never jumps, and only works standing at the piece', () => {
  for (let i = 0; i < steps.length; i++) { const s = steps[i]; assert.ok(s.robot.x <= 0 && s.robot.x >= PLANT.rail.x_min, `t=${s.t}`);
    if (i) assert.ok(Math.abs(s.robot.x - steps[i - 1].robot.x) < 0.12, `jump at t=${s.t}`);
    if (s.robot.job && s.robot.job.stage !== 'travel') assert.equal(s.robot.x, OBJECTS[s.robot.job.index].x); }
});
test('every piece on the rail gets its task: all ten within two parts, all three tasks', () => {
  const seen = new Set(), tasks = new Set(); for (const s of steps) if (s.robot.job?.stage === 'work') { seen.add(s.robot.job.id); tasks.add(s.robot.job.task); }
  assert.equal(seen.size, OBJECTS.length); assert.deepEqual([...tasks].sort(), ['Powder coating', 'Sanding', 'Welding']);
  assert.equal(stateAt(T * 2 - 0.01).robot.jobs_done, 10);
});

// ---------------------------------------------------------------- the robot on command, the CNC stop
import { operatorState, jobChecks, jobSeconds, cellFree, cncStopped, JOB } from '../ui/factory-sim.js';
import { readCommand } from '../ui/challenges.js';

test('a commanded job never starts unless the cell is closed and free for its whole length', () => {
  const job = { index: 3, task: 'Sanding', passes: 2 }, need = jobSeconds(2);
  for (let t = 0; t < 2 * cycleSeconds(); t += 0.5) {
    const ok = jobChecks(job, t).every(k => k.ok); assert.equal(ok, cellFree(t, need));
    if (ok) for (let d = 0; d <= need; d += 0.25) { const s = stateAt(t + d); assert.ok(s.cell.gate === 0 && !s.cell.cutting, `gate or trimming during the job at ${t}+${d}`); }
  }
});
test('without a command the robot stays home; with one it drives there, works every pass and comes home', () => {
  const idle = operatorState(stateAt(5), null, []); assert.equal(idle.robot.x, 0); assert.equal(idle.robot.job, null); assert.ok(idle.objects.every(o => !o.done && !o.stage));
  const job = { index: 4, task: 'Powder coating', passes: 2, start: 3 }, seen = new Set(), passes = new Set(); let px = 0;
  for (let t = 3; t <= 3 + jobSeconds(2) + 0.5; t += 0.05) { const s = operatorState(stateAt(t), job, []);
    assert.ok(s.robot.x <= 1e-9 && s.robot.x >= PLANT.rail.x_min - 1e-9); assert.ok(Math.abs(s.robot.x - px) < 0.4, 'no jump on the rail'); px = s.robot.x;
    if (s.robot.job) { seen.add(s.robot.job.stage); if (s.robot.job.stage === 'work') { assert.equal(s.robot.x, OBJECTS[4].x); passes.add(s.robot.job.pass); } } }
  assert.deepEqual([...seen], ['travel', 'scan', 'work', 'lift']); assert.deepEqual([...passes], [1, 2]);
  const end = operatorState(stateAt(3 + jobSeconds(2) + 0.1), job, []); assert.ok(end.robot.finished); assert.equal(end.robot.x, 0);
  assert.equal(JOB.travel_s + JOB.scan_s + 2 * JOB.pass_s + JOB.lift_s + JOB.home_s, jobSeconds(2));
});
test('a job with an unknown task or too many passes fails its checks', () => {
  assert.ok(jobChecks({ index: 2, task: 'Welding', passes: 1 }, 2).every(k => k.ok));
  assert.ok(!jobChecks({ index: 2, task: 'Cutting', passes: 1 }, 2).find(k => k.id === 'task').ok);
  assert.ok(!jobChecks({ index: 2, task: 'Welding', passes: 4 }, 2).find(k => k.id === 'passes').ok);
});
test('typed orders are read by fixed rules', () => {
  assert.deepEqual((({ index, task, passes }) => [index, task, passes])(readCommand('Surface-sand @Table top with a smooth orbital pass')), [3, 'Sanding', 1]);
  assert.deepEqual((({ index, task, passes }) => [index, task, passes])(readCommand('Apply a uniform spray coat to @Sphere with a high-effort finishing pass')), [4, 'Powder coating', 2]);
  assert.equal(readCommand('sand @Cube weldment').task, 'Sanding');
  assert.ok(readCommand('weld it').missing);
});
test('a stopped CNC machine is not milling and says so', () => {
  const s = cncStopped(stateAt(8)); assert.equal(s.cnc.milling, false); assert.ok(s.cnc.alarm); assert.ok(s.stations.find(x => x.id === 'cnc').alarm);
});

// ---- challenge 2: enquiry to concept for the robot on a rail
import { conceptFor, readEnquiry, useCase, RAIL_EXAMPLES } from '../ui/concept-rail.js';
test('enquiry: figures are read with the words they came from', () => {
  const s = readEnquiry(RAIL_EXAMPLES[0].text);
  assert.deepEqual(s.tasks.value, ['Sanding', 'Powder coating', 'Welding']); assert.equal(s.pieces.value, 10); assert.deepEqual(s.size.value, [0.8, 0.6, 0.5]);
  assert.equal(s.rate.value, 25); assert.deepEqual(s.space.value, [9, 6]); assert.equal(s.budget.value, 320000); assert.ok(RAIL_EXAMPLES[0].text.includes(s.rate.quote));
});
test('enquiry: the fitting example gives a concept where every check passes', () => {
  const r = conceptFor(RAIL_EXAMPLES[0].text);
  assert.equal(r.status, 'concept_ready'); assert.ok(r.checks.length >= 5 && r.checks.every(k => k.ok)); assert.equal(r.best.robot.id, 'kr20'); assert.equal(r.best.rail_m, 4.4);
  assert.ok(r.price.lo < r.price.hi && r.price.budget.ok); assert.ok(r.rejected.some(x => x.robot.includes('KR 10')));
});
test('enquiry: too little floor fails the length check and says what would fit', () => {
  const r = conceptFor(RAIL_EXAMPLES[1].text);
  assert.equal(r.status, 'infeasible'); assert.equal(r.best, null); assert.ok(!r.checks.find(k => k.id === 'length').ok); assert.match(r.hints.join(' '), /4 pieces would fit/);
  assert.equal(conceptFor(RAIL_EXAMPLES[1].text.replace('10 different', '4 different')).status, 'concept_ready');
});
test('enquiry: missing figures become questions and assumptions, the reply settles them', () => {
  const a = conceptFor(RAIL_EXAMPLES[2].text);
  assert.equal(a.status, 'open_questions'); assert.equal(a.questions.filter(q => q.kind === 'decides').length, 4); assert.equal(a.assumptions.filter(x => x.key === 'size').length, 1);
  const b = conceptFor(RAIL_EXAMPLES[2].text + ' ' + RAIL_EXAMPLES[2].reply);
  assert.equal(b.status, 'concept_ready'); assert.equal(b.best.pieces, 8); assert.equal(b.questions.filter(q => q.kind === 'decides').length, 0);
  assert.equal(conceptFor('We need a robot.').status, 'needs_input');
});
test('enquiry: a heavy tool or a rate too high is caught, palletising goes to the other approach', () => {
  assert.equal(conceptFor('Trimming of 4 different parts, largest 900 x 500 x 300 mm, 5 per hour, 8 x 6 m').best.robot.id, 'kr70');
  const r = conceptFor('Welding of 10 different parts, largest 800 x 600 x 500 mm, 60 parts per hour, 9 x 6 m');
  assert.equal(r.status, 'infeasible'); assert.ok(!r.checks.find(k => k.id === 'rate').ok);
  assert.equal(useCase('Palletise cartons of 12 kg, 8 per minute'), 'pallet'); assert.equal(useCase('sand and coat our parts'), 'rail');
});
