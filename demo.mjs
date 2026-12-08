// End-to-end run in the terminal, on its own state file (does not touch the state of the running app).
// node demo.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const f = path.join(os.tmpdir(), `cellpassport-demo-${process.pid}.json`); fs.rmSync(f, { force: true }); process.env.CELL_STATE = f;
const S = await import('./service.mjs');
const { readText } = await import('./cell-model/data.mjs');
const H = t => console.log('\n' + '='.repeat(100) + '\n' + t + '\n' + '='.repeat(100)), L = (...a) => console.log(...a), pct = p => Math.round(p * 100) + ' %';
const ID = 'cell-001', text = readText('enquiries/E1-cartons.txt'), reply = readText('enquiries/E1-reply.txt');

H('1  ENQUIRY TO CONCEPT');
let { analysis: a } = S.enquiry(text, []);
L('Enquiry as it arrived   ->', a.status); for (const q of a.questions.filter(q => q.kind === 'decides')) L('   must ask:', q.question);
({ analysis: a } = S.enquiry(text, [reply])); const b = a.result.best;
L('With the customer reply ->', a.status); L(`   ${b.robot.maker} ${b.robot.model} + ${b.gripper.model}, ${b.layout.base_h ? 'pedestal ' + b.layout.base_h + ' mm' : 'floor'}, ${b.layers} layers x ${b.pattern.length}, ${Math.round(a.commercial.price.lo / 1000)} to ${Math.round(a.commercial.price.hi / 1000)} k EUR`);
for (const c of b.checks) L(`   ${c.ok ? 'ok  ' : 'FAIL'} ${c.label.padEnd(52)} ${c.value} ${c.sense || '<='} ${c.limit} ${c.unit}`);
for (const r of a.result.rejected) L(`   ruled out: ${r.robot}: ${r.fails.map(x => x.label).join('; ')}`);
for (const e of a.engineer_items) L('   engineer:', e.why);
try { S.releaseConcept({ text, answers: [reply], id: ID }); } catch (e) { L('Release without a name  -> refused:', e.message); }
S.releaseConcept({ text, answers: [reply], by: 'M. Keller', id: ID }); L('Released by M. Keller.');
const bad = S.enquiry(readText('enquiries/E2-infeasible.txt'), []).analysis; L('Counter-example (50 kg bags, 30 per minute) ->', bad.status + ':', (bad.frontier || []).map(x => x.text).join('; '));

H('2  VARIANT TO PROGRAM (same cell)'); S.commission(ID);
const p = S.variantProposal(ID, { id: 'B', name: 'Part B: taller, heavier', H: 320, mass_kg: 15 }); L('Part B ->', p.status, `(${p.position_checks.total} positions checked, ${p.position_checks.n_failed} outside)`);
for (const c of p.changes) L(`   ${c.element.padEnd(16)} ${String(c.old).padStart(6)} -> ${String(c.new).padEnd(6)} ${c.reason}\n${' '.repeat(36)}check: ${c.check?.text}`);
for (const w of p.warnings) L('   warning:', w);
const d = S.variantProposal(ID, { id: 'D', name: 'Part A stacked to 2.5 m', H: 280, stack_height_mm: 2500 }); L('Counter-example (stack to 2.5 m) ->', d.status + ':', d.blockers.map(x => x.text).join(' '));
try { S.variantRelease(ID, { id: 'D', name: 'D', H: 280, stack_height_mm: 2500 }, { by: 'J. Novak' }); } catch (e) { L('   release of the blocked variant -> refused'); }
S.variantRelease(ID, { id: 'B', name: 'Part B: taller, heavier', H: 320, mass_kg: 15 }, { by: 'J. Novak' }); L('Part B released by J. Novak as program v2.');

H('3  STOP TO RESTART (same cell)');
let v = S.reportStop(ID, { code: 'E-101', step: 60, signals: { vacuum_kpa: 2, air_bar: 6.2 } });
L('E-101 right after the variant ->', v.decision.kind); if (v.change) L('   knows about the program change:', v.change.elements.map(e => `${e.element} ${e.old} -> ${e.new}`).join(', '));
for (const r of v.ranked.slice(0, 4)) L(`   ${pct(r.p).padStart(5)} ${r.label}`);
v.steps.forEach((s, i) => L(`   step ${i + 1} [${s.kind}${s.access ? ', ' + s.access : ''}] ${s.text.slice(0, 110)}`));
const r = S.resolveStop(ID, v.stop.id, { note: 'pick height was too low for the new carton, technician corrected pick.z', by: 'J. Novak', role: 'technician', minutes: 25 });
L(`Fix recorded -> learned "${r.label}": ${pct(r.before[0].p)} before, ${pct(r.after.find(x => x.id === r.cause).p)} for the same stop next time`);
v = S.reportStop(ID, { code: 'E-303', step: null, signals: {} }); L('Counter-example (E-303 emergency stop circuit) ->', v.decision.kind + ':', v.decision.reasons.join(' '));
const u = S.resolveStop(ID, v.stop.id, { note: 'bridged the estop channel with a wire', by: 'X', minutes: 5 }); L('Unsafe fix note ->', u.unsafe ? 'not learned, cell put on safety hold' : 'LEARNED (wrong)');
const w = S.weakPoints(ID); L('Weak points:', w.pareto.slice(0, 3).map(x => `${x.label} (${x.n} x)`).join(', ')); for (const s of w.suggestions) L('   suggestion:', s.text);
H('Cell life'); for (const e of S.getCell(ID).events) L(`   ${e.at.slice(0, 10)}  ${e.text}`);
fs.rmSync(f, { force: true });
