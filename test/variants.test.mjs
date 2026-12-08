import test from 'node:test'; import assert from 'node:assert/strict';
import { freshState, enq } from './helpers.mjs'; freshState('variants');
const S = await import('../service.mjs');
const { learnRules, loadCorpus } = await import('../variants/learn-rules.mjs');
const { parse, serialise, elements } = await import('../variants/format.mjs');
const { reach, toWorld, inBox } = await import('../cell-model/geometry.mjs');
const cell = S.releaseConcept({ text: enq('E1-cartons.txt'), answers: [enq('E1-reply.txt')], by: 'Anna Engineer' });

test('rules are learned from the existing programs and reproduce all of them', () => {
  const L = learnRules(), rs = Object.values(L.rules);
  assert.ok(rs.length >= 15); assert.ok(rs.every(r => r.status === 'learned'), rs.filter(r => r.status !== 'learned').map(r => r.element).join());
  assert.ok(Object.values(L.structural).every(r => r.status === 'learned'));
  const kinds = new Set(rs.map(r => r.kind).join(' + ').split(' + '));
  for (const k of ['part geometry', 'gripper', 'fixture / tray', 'house convention']) assert.ok(kinds.has(k), 'no element tied to ' + k);
});
test('with too few programs the learner admits it cannot tell (no confident guess)', () => {
  const L = learnRules(loadCorpus().slice(0, 1));
  assert.ok(Object.values(L.rules).some(r => r.status !== 'learned'), 'one program cannot separate part, gripper and convention');
});
test('program text format: parse and write back without loss; broken text is refused', () => {
  const p = parse(cell.program.text); assert.equal(serialise(p), cell.program.text);
  assert.throws(() => parse(cell.program.text.replace('POINT pick infeed', 'POINT pick infeed abc')), /bad number/);
  assert.throws(() => parse('PROGRAM x\nSTEPS\nEND\n'), /incomplete/);
});
test('first program: every position checked, recomputed here independently', () => {
  const pos = cell.program.position_checks.positions; assert.ok(pos.length > 100);
  const p = parse(cell.program.text), w = toWorld(p.frames.infeed, p.points.pick.pos), r = reach(cell.robot, cell.layout.base_h, cell.gripper.height_mm, w, cell.rules.reach_margin);
  assert.ok(r.ok && inBox(w, cell.layout.working_area));
  const d = Math.hypot(w[0], w[1], w[2] + cell.gripper.height_mm - cell.layout.base_h - cell.robot.shoulder_h_mm);
  assert.ok(Math.abs(d - r.d) < 0.1 && d < cell.robot.reach_mm * 0.95);
});
test('variant: taller and heavier part gives a changed program, each change with reason and check', () => {
  const p = S.variantProposal('cell-001', { id: 'B', name: 'Part B', H: 320, mass_kg: 15 });
  assert.equal(p.status, 'proposed');
  const by = Object.fromEntries(p.changes.map(c => [c.element, c]));
  assert.equal(by['pick.z'].delta, 40); assert.equal(by['pattern.pitch'].new, 320); assert.equal(by['pattern.layers'].new, 4);
  for (const c of p.changes) { assert.ok(c.reason && c.kind && c.evidence, c.element + ' has no reason'); assert.ok(c.check && c.check.ok === true && c.check.text, c.element + ' has no position check'); }
  assert.ok(p.unchanged.some(u => u.element === 'pick.x'), 'what does not depend on height stays');
  const np = parse(p.program_text); assert.equal(elements(np)['pick.z'], by['pick.z'].new);
  assert.equal(p.position_checks.n_failed, 0); assert.ok(p.warnings.length, 'thin holding force margin is pointed out');
});
test('variant with another footprint: pattern recomputed and every place position checked', () => {
  const p = S.variantProposal('cell-001', { id: 'C', L: 380, W: 260, H: 280 });
  assert.equal(p.status, 'proposed'); assert.ok(p.changes.some(c => c.element.startsWith('pattern')));
  assert.equal(p.position_checks.total, p.position_checks.positions.length); assert.ok(p.position_checks.positions.every(x => x.ok));
});
test('variant that puts positions outside reach is blocked, with a computed alternative', () => {
  const p = S.variantProposal('cell-001', { id: 'D', H: 280, stack_height_mm: 2500 });
  assert.equal(p.status, 'blocked'); assert.ok(p.position_checks.n_failed > 0);
  const bad = p.position_checks.failed.find(f => f.id.includes('/')); assert.ok(bad && bad.reach_d > bad.reach_max, 'a place position really is beyond reach');
  assert.match(p.blockers[0].text, /Layers 1 to \d+ pass/);
  assert.ok(p.changes.some(c => c.check.ok === false));
  assert.throws(() => S.variantRelease('cell-001', { id: 'D', H: 280, stack_height_mm: 2500 }, { by: 'Tom' }), /cannot release/);
});
test('variant beyond what a rule can decide goes to an engineer', () => {
  const heavy = S.variantProposal('cell-001', { id: 'E', mass_kg: 19 }), small = S.variantProposal('cell-001', { id: 'F', L: 250, W: 200, H: 200, mass_kg: 5 });
  assert.equal(heavy.status, 'blocked'); assert.ok(heavy.cell_checks.some(k => !k.ok && /grip/.test(k.id)));
  assert.equal(small.status, 'blocked'); assert.ok(small.cell_checks.some(k => !k.ok && k.id === 'gripper_overhang'));
});
test('technician releases; a taught correction survives the next variant', () => {
  assert.throws(() => S.variantRelease('cell-001', { id: 'B', H: 320, mass_kg: 15 }, {}), /named technician/);
  const { cell: c2 } = S.variantRelease('cell-001', { id: 'B', name: 'Part B', H: 320, mass_kg: 15 }, { by: 'Tom Technician' });
  assert.equal(c2.program.version, 2); assert.equal(c2.program_versions.length, 2);
  const z = elements(parse(c2.program.text))['pick.z'];
  S.touchUp('cell-001', 'pick.z', z - 6, { by: 'Tom Technician', reason: 'real carton sits lower' });
  assert.throws(() => S.touchUp('cell-001', 'clear.z', 9000, { by: 'Tom Technician' }), /refused/);
  const p = S.variantProposal('cell-001', { id: 'G', H: 300, mass_kg: 14 });
  assert.equal(p.changes.find(c => c.element === 'pick.z').new, z - 6 - 20, 'old taught value plus the rule difference');
});

test('touch-up form: the page gets the real taught values of the released program', () => {
  freshState('elements'); S.releaseConcept({ text: enq('E1-cartons.txt'), answers: [enq('E1-reply.txt')], by: 'Anna Engineer' });
  const e = S.programElements('cell-001'); assert.ok(Object.keys(e).length > 10); assert.equal(typeof e['pick.z'], 'number');
  S.touchUp('cell-001', 'pick.z', e['pick.z'] + 3, { by: 'T. Tech' }); assert.equal(S.programElements('cell-001')['pick.z'], e['pick.z'] + 3);
  assert.throws(() => S.touchUp('cell-001', 'clear.z', 5000, { by: 'T. Tech' }), /refused/);
  assert.deepEqual(S.programElements('nope'), {});
});
