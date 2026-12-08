import test from 'node:test'; import assert from 'node:assert/strict';
import { freshState } from './helpers.mjs'; freshState('trim');
const S = await import('../trim/service.mjs');
const { learnTrimRules } = await import('../trim/learn.mjs');
const { parseProgram, contour, CELL } = await import('../trim/cell.mjs');
const preset = id => structuredClone(S.trimView().presets.find(p => p.id === id));

test('trim rules are found in the existing programs, and the hand-tuned program is reported', () => {
  const R = learnTrimRules().rules;
  assert.equal(R.APPROACH_H.kind, 'house convention'); assert.equal(R.SAFE_Z.kind, 'fixture / taught on the cell');
  assert.equal(R.TOOL_R.kind, 'tool'); assert.equal(R.TOOL_R.a, 0.5);
  assert.deepEqual([R.PLUNGE_Z.a, R.PLUNGE_Z.b], [-1, -1.5]); assert.deepEqual([R.FEED_CUT.a, R.FEED_CUT.b], [-400, 3200]);
  assert.equal(R.FEED_CUT.evidence.n_fit, 8); assert.equal(R.FEED_CUT.evidence.deviating[0].value, 1800);
});
test('the released trimming program passes every check and reads back from its text', () => {
  const v = S.trimView(); assert.ok(v.checks.every(k => k.ok), v.checks.filter(k => !k.ok).map(k => k.id).join());
  const p = parseProgram(v.program_text); assert.equal(p.params.PLUNGE_Z, -4.5); assert.equal(p.blocks.length, 7);
});
test('the tool path keeps the cutter radius inside a cut-out and outside the outer edge', () => {
  const slot = { type: 'slot', cx: 0, cy: 0, len: 200, wid: 40, r: 10 }, xs = contour(slot, 3).map(p => p[0]), ys = contour(slot, 3).map(p => p[1]);
  assert.equal(Math.max(...xs), 17); assert.equal(Math.max(...ys), 97);
  assert.equal(Math.max(...contour({ type: 'outline', L: 1400, W: 1000, r: 120 }, 3).map(p => p[0])), 503);
});
test('larger intakes change only the two intake blocks', () => {
  const p = S.trimProposal(preset('BMP-B')); assert.equal(p.status, 'proposed');
  assert.deepEqual(p.changes.map(c => c.element), ['BLOCK intake_l', 'BLOCK intake_r']); assert.ok(p.changes.every(c => c.kind === 'part geometry'));
  assert.ok(p.diff.every(d => !/PARAM|BASE/.test(d.line) || /^;/.test(d.line)));
});
test('thicker laminate changes depth and feed by the learned rules, and no block geometry', () => {
  const p = S.trimProposal(preset('BMP-C')); assert.equal(p.status, 'proposed');
  assert.deepEqual(p.changes.map(c => [c.element, c.old, c.new]), [['PLUNGE_Z', -4.5, -5.5], ['FEED_CUT', 2000, 1600]]);
});
test('a new hole adds a block, a missing hole removes one', () => {
  assert.deepEqual(S.trimProposal(preset('BMP-D')).changes.map(c => c.old), ['not in the program', 'not in the program', 'not in the program', 'not in the program']);
  assert.equal(S.trimProposal(preset('BMP-E')).changes[0].new, 'removed');
});
test('a cut over a vacuum pad is blocked with the distance', () => {
  const p = S.trimProposal(preset('BMP-F')); assert.equal(p.status, 'blocked'); assert.equal(p.blockers[0].check, 'pads'); assert.match(p.blockers[0].text, /pad P1 with -30 mm/);
  // recomputed by hand: the tool path of the intake runs to y = -640 - 115 + 3 = -752 at x = -70, pad P1 sits at (-70, -770): 18 mm from its centre
  assert.equal(p.checks.find(k => k.id === 'pads').value, 18 - 45 - 3);
});
test('a corner smaller than the cutter, a laminate outside the learned range, and a cut too deep are blocked', () => {
  assert.equal(S.trimProposal(preset('BMP-G')).blockers[0].check, 'fit');
  assert.deepEqual(S.trimProposal(preset('BMP-H')).blockers.map(b => b.check), ['range', 'feed']);
  const deep = preset('BMP-C'); deep.laminate_mm = 11; assert.ok(S.trimProposal(deep).blockers.some(b => b.check === 'depth'));
  const near = preset('BMP-B'); near.features[1].cy = -760; assert.ok(S.trimProposal(near).blockers.some(b => b.check === 'web'));
});
test('a part of another family goes to an engineer and gets no program', () => {
  const p = S.trimProposal(preset('RB-X')); assert.equal(p.status, 'needs_engineer'); assert.equal(p.program_text, null);
});
test('reach is checked on every point: a fixture further away fails', async () => {
  const { checkProgram, paramsFor } = await import('../trim/propose.mjs'); const far = structuredClone(CELL); far.fixture.frame.x = 2500;
  const k = checkProgram(far, S.trimView().part, paramsFor(CELL, S.trimView().part)).checks.find(x => x.id === 'reach'); assert.equal(k.ok, false); assert.ok(k.worst.slack < 0);
});
test('the program points lie on the bent surface and the cutter tilts with it', async () => {
  const { surface, toFixture } = await import('../trim/cell.mjs'); const F = CELL.fixture;
  assert.deepEqual(toFixture(F, 10, 0, 60), [10, 0, 60, 0]);                                   // flat in the middle
  const e = surface(F, 850); assert.ok(Math.abs(e.th * 180 / Math.PI - (580 / 2500 + 270 / 320) * 180 / Math.PI) < 1e-9);   // tilt = sum of the two arcs
  let len = 0, a = surface(F, 0); for (let y = 1; y <= 850; y++) { const b = surface(F, y); len += Math.hypot(b.Y - a.Y, b.Z - a.Z); a = b; }
  assert.ok(Math.abs(len - 850) < 0.05);                                                       // unrolling keeps lengths
  assert.match(S.trimView().program_text, /LIN X [-\d.]+ Y [-\d.]+ Z [-\d.]+ B [-\d.]+ F FEED_CUT/);
});
test('release needs a name, refuses blocked and engineer cases, and bumps the version', () => {
  assert.throws(() => S.trimRelease(preset('BMP-B'), {}), /name/);
  assert.throws(() => S.trimRelease(preset('BMP-F'), { by: 'Tom' }), /blocked/);
  assert.throws(() => S.trimRelease(preset('RB-X'), { by: 'Tom' }), /engineer/);
  const v = S.trimRelease(preset('BMP-B'), { by: 'Tom Technician' });
  assert.equal(v.version, 2); assert.equal(v.part.id, 'BMP-B'); assert.equal(v.events[0].by, 'Tom Technician');
  assert.throws(() => S.trimRelease(preset('BMP-B'), { by: 'Tom' }), /Nothing changes/);
  assert.equal(S.trimProposal(preset('BMP-C')).base_version, 2);
});

test('cutting moves are short enough to stay on the bent surface, and travel between cuts follows it', async () => {
  const { checkProgram, paramsFor } = await import('../trim/propose.mjs'); const { CELL, BASE_PART, programPath, STEP_MM, TRAVEL_MM } = await import('../trim/cell.mjs');
  const P = paramsFor(CELL, BASE_PART), chk = checkProgram(CELL, BASE_PART, P), chord = chk.checks.find(k => k.id === 'chord'), area = chk.checks.find(k => k.id === 'area');
  assert.ok(chord.ok && chord.value <= 0.1 && area.ok);
  const { blocks } = programPath(BASE_PART, P);
  for (const b of blocks) { for (let i = 1; i < b.pts.length; i++) if (b.pts[i][2] < 0 && b.pts[i - 1][2] < 0) assert.ok(Math.abs(b.pts[i][1] - b.pts[i - 1][1]) <= STEP_MM + 0.11);
    for (const q of b.travel) assert.equal(q[2], P.SAFE_Z); }
  const far = blocks.find(b => b.travel.length > 3); assert.ok(far, 'a long move between cuts has via points'); assert.ok(Math.abs(far.travel[1][1] - far.travel[0][1]) <= TRAVEL_MM + 0.11);
});
test('a blocked part comes with the nearest part that passes, and that part really passes', async () => {
  const { proposeTrim, checkProgram, paramsFor } = await import('../trim/propose.mjs'); const { CELL, BASE_PART, PRESETS, programText } = await import('../trim/cell.mjs');
  const P = paramsFor(CELL, BASE_PART), cur = { version: 1, part: BASE_PART, P, text: programText({ cell: CELL, part: BASE_PART, version: 1, P }) };
  const p = proposeTrim(CELL, cur, PRESETS.find(x => x.id === 'BMP-F')); assert.equal(p.status, 'blocked'); assert.ok(p.fix);
  const it = p.fix.items.find(i => i.label === 'intake_r cy'); assert.ok(it.passes > 560 && it.passes < 640);
  assert.ok(checkProgram(CELL, p.fix.part, paramsFor(CELL, p.fix.part)).checks.every(k => k.ok));
  const one = { ...p.fix.part, features: p.fix.part.features.map(f => f.id === 'intake_r' ? { ...f, cy: it.passes + 2 } : f) };
  assert.ok(!checkProgram(CELL, one, paramsFor(CELL, one)).checks.every(k => k.ok), 'two millimetres further fails');
  assert.equal(proposeTrim(CELL, cur, p.fix.part).status, 'proposed');
});
test('the first run tests only the cuts whose points changed', async () => {
  const { proposeTrim, paramsFor } = await import('../trim/propose.mjs'); const { CELL, BASE_PART, PRESETS, programText } = await import('../trim/cell.mjs');
  const P = paramsFor(CELL, BASE_PART), cur = { version: 1, part: BASE_PART, P, text: programText({ cell: CELL, part: BASE_PART, version: 1, P }) };
  const d = proposeTrim(CELL, cur, PRESETS.find(x => x.id === 'BMP-D')).trial; assert.deepEqual(d.blocks, ['pdc_1', 'pdc_2', 'pdc_3', 'pdc_4']); assert.ok(d.time_s < d.all_time_s / 10);
  const c = proposeTrim(CELL, cur, PRESETS.find(x => x.id === 'BMP-C')).trial; assert.equal(c.blocks.length, c.of); assert.equal(c.time_s, c.all_time_s);
});
test('a change request in plain words is read by fixed patterns, with the words each value came from', async () => {
  process.env.LOCAL_MODEL_OFF = '1'; const { readRequest, applyEdits } = await import('../trim/read.mjs'); const { groundPartEdit } = await import('../reader/local-model.mjs'); const { BASE_PART } = await import('../trim/cell.mjs');
  const text = 'New variant: 4 mm laminate, side intakes 20 mm wider and 30 mm further out, no tow hook cover.', r = await readRequest(text, BASE_PART);
  assert.equal(r.part.laminate_mm, 4); const i = r.part.features.find(f => f.id === 'intake_l'); assert.equal(i.wid, 150); assert.equal(i.cy, -590); assert.ok(!r.part.features.some(f => f.id === 'tow'));
  for (const x of r.read) assert.ok(text.includes(x.quote));
  await assert.rejects(readRequest('make it nicer', BASE_PART));
  // what a model returns is checked in code: an invented number or a quote that is not in the text is refused
  assert.equal(groundPartEdit({ feature: 'grille', field: 'len', mode: 'set', value: 700, quote: 'grille 650 mm long' }, 'grille 650 mm long', BASE_PART).ok, false);
  assert.equal(groundPartEdit({ feature: 'grille', field: 'len', mode: 'set', value: 650, quote: 'grille 650 mm wide' }, 'grille 650 mm long', BASE_PART).ok, false);
  assert.equal(groundPartEdit({ feature: 'grille', field: 'len', mode: 'set', value: 650, quote: 'grille 650 mm long' }, 'grille 650 mm long', BASE_PART).ok, true);
  assert.equal(applyEdits(BASE_PART, [{ feature: 'grille', field: 'len', mode: 'set', value: 650, quote: 'q', by: 't' }]).part.features[0].len, 650);
});
