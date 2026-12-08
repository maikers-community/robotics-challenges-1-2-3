import test from 'node:test'; import assert from 'node:assert/strict';
import { freshState, enq } from './helpers.mjs'; freshState('concept');
const { parseEnquiry, mergeFields } = await import('../concept/parse-enquiry.mjs');
const { analyse, solve } = await import('../concept/solve.mjs');
const S = await import('../service.mjs');
const E1 = enq('E1-cartons.txt'), R1 = enq('E1-reply.txt');

test('reader: takes the stated numbers and nothing else', () => {
  const f = parseEnquiry(E1).fields;
  assert.equal(f.mass_kg.value, 14); assert.equal(f.rate_per_min.value, 8); assert.equal(f.stack_height_mm.value, 1600);
  assert.equal(f.L, undefined, 'dimensions were not stated and must not be invented');
  const g = parseEnquiry('Wir zahlen 38 EUR per hour. 30 Säcke pro Minute, 50 kg.').fields;
  assert.equal(g.rate_per_min.value, 30, 'hourly wage must not be read as a rate'); assert.equal(g.mass_kg.value, 50);
});
test('enquiry with almost nothing in it: asks, does not guess', () => {
  const a = analyse(parseEnquiry('We would like a robot to stack our boxes. Can you send a quote?'));
  assert.equal(a.status, 'need_input'); assert.ok(a.questions.length >= 2); assert.equal(a.result, undefined);
});
test('the brief enquiry: questions are ranked by whether the answer changes the cell', () => {
  const a = analyse(parseEnquiry(E1));
  assert.equal(a.status, 'open_questions');
  const decides = a.questions.filter(q => q.kind === 'decides').map(q => q.key || q.id || q.label).join(' ');
  assert.match(decides, /dimension|size|L|space/i);
  assert.ok(a.questions.some(q => q.kind === 'confirm'), 'some assumptions are shown as not changing the result');
  assert.throws(() => S.releaseConcept({ text: E1, by: 'Anna' }), /open questions/);
});
test('with the customer reply: a feasible cell, every check computed and passing', () => {
  const a = analyse(mergeFields(parseEnquiry(E1), parseEnquiry(R1))), b = a.result.best;
  assert.equal(a.status, 'concept_ready'); assert.equal(b.robot.id, 'kr40pa'); assert.equal(b.gripper.id, 'fxcb300');
  assert.ok(b.checks.every(k => k.ok));
  const pay = b.checks.find(k => k.id === 'payload');
  assert.equal(pay.value, 14 * b.n + b.gripper.mass_kg, 'payload includes the gripper');
  assert.ok(pay.value <= b.robot.payload_kg * 0.9);
  for (const k of b.checks) for (const i of k.inputs || []) assert.ok(i.source, `input ${i.name} of check ${k.id} has a stated source`);
  const rej = Object.fromEntries(a.result.rejected.map(r => [r.robot, r.fails.map(f => f.id)]));
  assert.deepEqual(rej['Universal Robots UR10e'], ['payload']); assert.ok(rej['Universal Robots UR20'].includes('cycle'));
  assert.ok(a.engineer_items.some(e => e.id === 'risk_assessment'));
});
test('reach is checked to the top layer: a higher stack needs more, and eventually nothing reaches', () => {
  const req = analyse(mergeFields(parseEnquiry(E1), parseEnquiry(R1))).req;
  const top = h => solve({ ...req, stack_height_mm: h });
  assert.ok(top(1600).feasible); assert.equal(top(6000).feasible, false);
  assert.ok(top(6000).rejected.some(r => r.fails.some(f => f.id === 'reach')));
});
test('monotonic: making the task harder never makes an infeasible task feasible', () => {
  const req = analyse(mergeFields(parseEnquiry(E1), parseEnquiry(R1))).req;
  for (const key of ['mass_kg', 'rate_per_min']) { let was = true; for (const m of [1, 1.5, 2.5, 4, 7, 12]) { const f = solve({ ...req, [key]: req[key] * m }).feasible; assert.ok(was || !f, `${key} x${m} became feasible again`); was = f; } assert.equal(was, false, `${key}: 12 times the demand must be infeasible`); }
});
test('infeasible enquiry (50 kg bags, 30 per minute): says no, and the stated limit is true', () => {
  const a = analyse(parseEnquiry(enq('E2-infeasible.txt')));
  assert.equal(a.status, 'infeasible'); assert.equal(a.result.feasible, false);
  const fr = a.frontier.find(f => f.key === 'rate_per_min'); assert.ok(fr && fr.value < 30);
  assert.ok(solve({ ...a.req, rate_per_min: fr.value }).feasible, 'at the stated limit a cell exists');
  assert.equal(solve({ ...a.req, rate_per_min: fr.value * 1.1 }).feasible, false, 'just above it none does');
  assert.throws(() => S.releaseConcept({ text: enq('E2-infeasible.txt'), by: 'Anna' }), /no feasible cell/);
});
test('infeasible on floor space: reports the space that would be needed', () => {
  const a = analyse(parseEnquiry(enq('E3-small.txt')));
  assert.equal(a.status, 'infeasible'); assert.ok(a.frontier.some(f => f.key === 'space'));
});
test('open-top food trays: no vacuum gripper, hygiene goes to the engineer', () => {
  const a = analyse(parseEnquiry(enq('E4-food.txt')));
  assert.ok(a.result.feasible); assert.notEqual(a.result.best.gripper.type, 'vacuum'); assert.ok(a.flags.some(f => f.id === 'hygiene'));
});
test('numbers that cannot be right are flagged for the engineer', () => {
  const a = analyse(parseEnquiry('Cartons 100 x 100 x 100 mm, 40 kg each, 4 per minute, Euro pallets to 1.2 m, 6 x 6 m space, conveyor at 800 mm.'));
  assert.ok(a.engineer_items.some(e => e.id === 'numbers'));
});
test('a person releases: no name, no release', () => { assert.throws(() => S.releaseConcept({ text: E1, answers: [R1] }), /named person/); });
