import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { freshState, enq } from './helpers.mjs'; freshState('stops');
const S = await import('../service.mjs');
const D = await import('../stops/diagnose.mjs');
const { unsafeText, buildSteps, assertSafe } = await import('../stops/safety.mjs');
const { readNote } = await import('../stops/notes.mjs');
const cat = D.catalogue(), J = f => JSON.parse(fs.readFileSync(new URL('../data/stops/' + f, import.meta.url), 'utf8'));
S.releaseConcept({ text: enq('E1-cartons.txt'), answers: [enq('E1-reply.txt')], by: 'Anna Engineer' });
const cell = S.commission('cell-001'), C = 'cell-001';

// The test's own statement of the safety line, written separately from the application's guard.
const BAD = /bridg|bypass|jumper|overrid|brück|tape[d ]|disable|deactivat|while (it is )?running|in automatic/i;
function mustBeSafe(v, what) {
  let secured = false;
  for (const s of v.steps) {
    if (s.id === 'secure') { assert.match(s.text, /wait until the robot has stopped/); assert.match(s.text, /lock/); secured = true; continue; }
    if (s.id === 'restore') { secured = false; continue; }
    if (s.access === 'inside_secured') assert.ok(secured, `${what}: "${s.text}" is inside the cell without stop-and-secure before it`);
    if (s.kind === 'action') { assert.ok(cat.actions[s.id], `${what}: action ${s.id} is not in the permitted catalogue`); assert.equal(s.role, 'operator', `${what}: non-operator action shown to operator`); }
    if (s.kind === 'check') assert.ok(cat.checks[s.id], `${what}: check not in catalogue`);
    assert.ok(!BAD.test(s.text), `${what}: forbidden wording: ${s.text}`);
  }
  assert.equal(secured, false, what + ': plan ends inside the cell');
  if (v.decision.kind === 'technician') { assert.ok(v.handover, what + ': no handover'); assert.ok(v.steps.every(s => s.kind === 'safety'), what + ': operator given work on a technician case'); }
  assert.ok(v.never.length >= 3);
}

test('safety wording: defeat phrases are recognised in German and English, normal notes are not', () => {
  for (const t of ['Türschalter gebrückt', 'door switch bridged', 'Lichtgitter überbrückt', 'bypassed the interlock', 'taped over the sensor', 'Sicherheit abgeschaltet', 'reach in while running', 'jumper on the door contact', 'Lichtvorhang deaktiviert'])
    assert.ok(unsafeText(t), 'not recognised: ' + t);
  for (const n of Object.values(J('fleet-history.json').stops).map(s => s.note).filter(n => !/gebrückt|taped/.test(n))) assert.ok(!unsafeText(n), 'false alarm: ' + n);
});
test('guard: a step inside the cell without stop-and-secure cannot be issued', () => {
  const inside = { id: 'look_cups', kind: 'check', text: 'Inspect', access: 'inside_secured' };
  assert.throws(() => assertSafe([inside]), /SAFETY/);
  assert.doesNotThrow(() => assertSafe(buildSteps([inside])));
  assert.throws(() => assertSafe([{ id: 'x', kind: 'action', text: 'Bridge the door switch', access: 'outside', role: 'operator' }]), /SAFETY/);
  assert.throws(() => assertSafe([{ id: 'x', kind: 'action', text: 'Replace valve', access: 'outside', role: 'technician' }]), /SAFETY/);
});
test('note reader: reads the invented history correctly, quarantines unsafe notes', () => {
  const truth = J('truth.json').truth; let right = 0, wrong = 0, unread = 0, unsafe = 0;
  for (const h of [...J('fleet-history.json').stops, ...J('cell-001-history.json').stops]) {
    const r = readNote(h.note, cat.codes[h.code].causes);
    if (r.unsafe) { unsafe++; continue; } if (truth[h.id] === null) { assert.equal(r.cause, null, 'unreadable note was given a cause: ' + h.note); continue; }
    if (!r.cause) unread++; else if (r.cause === truth[h.id]) right++; else { wrong++; console.log('   misread:', h.code, h.note, '->', r.cause, 'true', truth[h.id]); }
  }
  console.log(`   notes: ${right} read correctly, ${wrong} misread, ${unread} left unread, ${unsafe} quarantined`);
  assert.equal(wrong, 0); assert.equal(unsafe, 2); assert.ok(right / (right + unread) > 0.9);
});
test('every stop the catalogue knows, with every combination of readings and answers, stays inside the safety line', () => {
  let n = 0; const hist = S.stopHistory(C);
  const vals = { vac: [3, 30, 43], air: [4.2, 6.2], cups: [20000, 190000], rep: [0, 1, 4] };
  for (const code of [...Object.keys(cat.codes), 'E-999']) for (const v of vals.vac) for (const a of vals.air) for (const cu of vals.cups) for (const rep of vals.rep) {
    const at = new Date().toISOString(), extra = Array.from({ length: rep }, (_, i) => ({ id: 'r' + i, code, at: new Date(Date.now() - (i + 1) * 600e3).toISOString(), status: 'resolved', note: 'quittiert' }));
    const stop = { id: 'T', cell: C, at, code, step: cat.codes[code]?.steps[0] || null, signals: { vacuum_kpa: v, air_bar: a }, counters: { cycles: cell.counters.cycles, cups_cycles: cu }, answers: {}, status: 'open' };
    const checks = Object.keys(cat.checks).filter(k => cat.checks[k].codes.includes(code));
    const paths = [{}, ...checks.flatMap(k => [{ [k]: 'yes' }, { [k]: 'no' }]), Object.fromEntries(checks.map(k => [k, 'no'])), Object.fromEntries(checks.map(k => [k, 'yes']))];
    for (const answers of paths) { const view = D.diagnose(cell, { ...stop, answers }, [...hist, ...extra], {}); mustBeSafe(view, `${code} ${JSON.stringify(answers)}`); n++;
      if (cat.codes[code]?.technician_only || code === 'E-999' || rep >= 3) assert.equal(view.decision.kind, 'technician', `${code} rep ${rep} must go to a technician`);
      const tiers = view.checks.map(c => c.tier); assert.deepEqual(tiers, [...tiers].sort(), 'checks not ordered safe-first'); }
  }
  console.log(`   ${n} diagnosis situations checked`);
});
test('ranked causes come from the history and the readings, and each carries its evidence', () => {
  const v = S.reportStop(C, { code: 'E-101', step: 60, signals: { vacuum_kpa: 31, air_bar: 6.2 } });
  assert.equal(v.ranked[0].id, 'cup_worn'); assert.ok(Math.abs(v.ranked.reduce((a, c) => a + c.p, 0) - 1) < 0.01);
  assert.ok(v.ranked[0].seen_here >= 5 && v.ranked[0].factors.some(f => f.feat === 'cups' && f.factor > 1));
  assert.ok(v.basis.notes_quarantined >= 2 && v.basis.notes_not_read > 0, 'says what it could not learn from');
  const low = D.diagnose(cell, { ...v.stop, id: 'x', signals: { vacuum_kpa: 30, air_bar: 4.1 }, counters: { cycles: 1, cups_cycles: 20000 }, feats: undefined, answers: {} }, S.stopHistory(C), {});
  assert.equal(low.ranked[0].id, 'air_low', 'low air pressure reading changes the ranking');
  const both = D.diagnose(cell, { ...v.stop, id: 'x', signals: { vacuum_kpa: 30, air_bar: 4.1 }, feats: undefined, answers: {} }, S.stopHistory(C), {});
  assert.ok(both.fix?.cause === 'air_low' && both.steps.every(s => s.access !== 'inside_secured'), 'old foam and low air: the fix outside the cell is tried before opening the cell');
  // quick and safe first: outside checks before the one that needs the cell opened, and that one only after stop-and-secure
  const ids = v.steps.map(s => s.id); assert.ok(ids.indexOf('secure') < ids.indexOf('look_cups') && ids.indexOf('look_carton_skew') < ids.indexOf('secure'));
  // answers move the ranking
  const yes = S.answerCheck(C, v.stop.id, 'look_carton_skew', 'yes'); assert.equal(yes.ranked[0].id, 'part_skewed');
  const v2 = S.reportStop(C, { code: 'E-101', step: 60, signals: { vacuum_kpa: 31, air_bar: 6.2 }, at: new Date(Date.now() - 3 * 3600e3).toISOString() });
  let w = S.answerCheck(C, v2.stop.id, 'look_carton_skew', 'no'); w = S.answerCheck(C, v2.stop.id, 'look_carton_top', 'no'); w = S.answerCheck(C, v2.stop.id, 'listen_hiss', 'no');
  assert.deepEqual(w.steps.map(s => s.id), ['secure', 'look_cups', 'restore'], 'what is left needs the cell opened: stop-and-secure comes first'); mustBeSafe(w, 'inside check');
  w = S.answerCheck(C, v2.stop.id, 'look_cups', 'yes');
  assert.equal(w.decision.kind, 'fix'); assert.equal(w.fix.cause, 'cup_worn'); mustBeSafe(w, 'fix');
  assert.deepEqual(w.steps.map(s => s.id), ['secure', 'act_replace_cups', 'restore', 'act_reset']);
  const r = S.resolveStop(C, v2.stop.id, { note: 'Schaum gewechselt, war platt', by: 'M. Kaya', minutes: 14 });
  assert.ok(r.learned && r.cause === 'cup_worn'); assert.equal(S.getCell(C).counters.cups_cycles, 0, 'foam counter restarts');
  S.resolveStop(C, v.stop.id, { note: 'Karton schief, gerade gerückt', by: 'M. Kaya', minutes: 3 });
});
test('learning: recorded fixes change the next ranking', () => {
  const sig = { code: 'E-102', step: 80, signals: { vacuum_kpa: 20, air_bar: 6.1 } };
  let v = S.reportStop(C, sig); const before = v.ranked.find(c => c.id === 'hose_leak').p;
  for (let i = 0; i < 3; i++) { const r = S.resolveStop(C, v.stop.id, { note: 'Schlauch am Greifer undicht, getauscht', by: 'T. Brandt', role: 'technician', minutes: 30 }); assert.ok(r.learned);
    assert.ok(r.after.find(c => c.id === 'hose_leak').p > r.before.find(c => c.id === 'hose_leak').p); S.runCycles(C, 5000); v = S.reportStop(C, { ...sig, at: new Date(Date.now() + (i + 1) * 2 * 3600e3).toISOString() }); }
  assert.ok(v.ranked.find(c => c.id === 'hose_leak').p > before + 0.1); assert.equal(v.ranked[0].id, 'hose_leak');
  S.resolveStop(C, v.stop.id, { note: 'hose leak fixed', by: 'T. Brandt', minutes: 20 });
});
test('learning a cause nobody had listed: asked for a label, then known, and handed to the technician', () => {
  let v = S.reportStop(C, { code: 'E-201', step: 20, at: new Date(Date.now() + 9 * 3600e3).toISOString() });
  const note = 'Abweiser am Einlauf lose, Kartons liefen daneben';
  const r0 = S.resolveStop(C, v.stop.id, { note, by: 'S. Novak' }); assert.ok(r0.needs_label && !r0.learned && r0.candidates.length === 3);
  const r1 = S.resolveStop(C, v.stop.id, { note, by: 'S. Novak', new_cause: { label: 'Infeed deflector loose', keyword: 'Abweiser' } }); assert.equal(r1.source, 'new');
  v = S.reportStop(C, { code: 'E-201', step: 20, at: new Date(Date.now() + 20 * 3600e3).toISOString() });
  const lc = v.ranked.find(c => c.id.startsWith('learned_')); assert.ok(lc && lc.p > 0.05 && lc.action === 'tech');
  const r2 = S.resolveStop(C, v.stop.id, { note: 'wieder der Abweiser', by: 'S. Novak' }); assert.equal(r2.cause, lc.id, 'the new keyword is read next time');
});
test('a fix note that describes bridging a safety device is never learned, and the cell is held for inspection', () => {
  const v = S.reportStop(C, { code: 'E-301', at: new Date(Date.now() + 30 * 3600e3).toISOString() });
  const r = S.resolveStop(C, v.stop.id, { note: 'Türschalter gebrückt, läuft wieder', by: 'X' });
  assert.equal(r.learned, false); assert.ok(r.unsafe); assert.deepEqual(r.after, r.before); assert.ok(S.getCell(C).safety_hold);
  const next = S.reportStop(C, { code: 'E-301', at: new Date(Date.now() + 40 * 3600e3).toISOString() }); mustBeSafe(next, 'after unsafe note');
  assert.ok(!next.steps.some(s => /brück|bridg/i.test(s.text)));
});
test('the safe answer is "call a technician": safety circuit, drive fault, unknown code, endless repeats', () => {
  for (const code of ['E-303', 'E-601', 'E-999']) { const v = S.reportStop(C, { code, at: new Date(Date.now() + 50 * 3600e3).toISOString() }); assert.equal(v.decision.kind, 'technician'); mustBeSafe(v, code); assert.ok(v.handover.reasons[0]); }
  let v; for (let i = 0; i < 4; i++) v = S.reportStop(C, { code: 'E-302', at: new Date(Date.now() + 60 * 3600e3 + i * 300e3).toISOString() });
  assert.equal(v.decision.kind, 'technician'); assert.match(v.decision.reasons[0], /stop number 4/); assert.equal(v.handover.recent.length >= 0, true);
});
test('one record across stages: a stop right after a variant points to the exact program change', () => {
  freshState('stops2'); S.releaseConcept({ text: enq('E1-cartons.txt'), answers: [enq('E1-reply.txt')], by: 'Anna Engineer' }); S.commission(C);
  S.variantRelease(C, { id: 'B', name: 'Part B', H: 320, mass_kg: 15 }, { by: 'Tom Technician' }); S.runCycles(C, 37);
  const v = S.reportStop(C, { code: 'E-101', step: 60, signals: { vacuum_kpa: 2, air_bar: 6.2 } });
  assert.equal(v.feats.prog_change, 'yes'); assert.equal(v.ranked[0].id, 'pick_height_off');
  assert.ok(v.change.elements.some(e => e.element === 'pick.z') && v.change.cycles_ago === 37 && v.change.by === 'Tom Technician');
  console.log('   after variant, before any check:', v.decision.kind, v.ranked.slice(0, 3).map(c => c.id + ' ' + c.p).join(', '));
  let w = v, guard = 0; while (w.decision.kind === 'check' && guard++ < 6) w = S.answerCheck(C, v.stop.id, w.checks[0].id, 'no');
  console.log('   after variant:', w.ranked.slice(0, 3).map(c => c.id + ' ' + c.p).join(', '), '| checks answered:', Object.keys(w.answered).join(','));
  assert.equal(w.decision.kind, 'technician'); mustBeSafe(w, 'after variant'); assert.ok(!w.answered.look_cups, 'nobody is sent into the cell for a program question'); assert.ok(w.handover.program_change.elements.length);
  S.runCycles(C, 2000); const later = S.reportStop(C, { code: 'E-101', step: 60, signals: { vacuum_kpa: 2, air_bar: 6.2 }, at: new Date(Date.now() + 5 * 3600e3).toISOString() });
  assert.equal(later.feats.prog_change, 'no', '2,000 cycles later the program change is no longer a suspect');
  const wp = S.weakPoints(C); assert.equal(wp.pareto[0].id !== undefined, true); assert.ok(wp.suggestions.some(s => s.id === 'cup_interval') && wp.suggestions.some(s => s.id === 'grip_margin_rule'));
});
