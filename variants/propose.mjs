// Variants stage: propose the changed program for a part variant on an existing cell.
// new value = old value + delta computed from the learned dependency (hand-taught touch-ups survive).
// Every change carries its reason; every position is checked for reach and working area; the cell's own
// payload / grip / cycle checks are re-run for the variant. A technician releases — never the system.
import { parse, serialise, elements, setElement } from './format.mjs';
import { ruleDelta } from './learn-rules.mjs';
import { ruleCtx } from './generate.mjs';
import { pickUnit, payloadCheck, gripperFitCheck, gripForceCheck, cycleCheck, positionCheck } from '../cell-model/checks.mjs';
import { layerPattern, layerCount, slotsOfLayer } from '../cell-model/pattern.mjs';
import { toWorld, r1 } from '../cell-model/geometry.mjs';
import { FEATURES } from './learn-rules.mjs';

/** every TCP position a program visits, in world coordinates */
export function programPositions(prog, H) {
  const out = [], carry = { pick_above: H, clear: H };
  for (const [n, pt] of Object.entries(prog.points)) out.push({ id: n, element: n, world: toWorld(prog.frames[pt.frame], pt.pos), hang: carry[n] || 0 });
  const pa = prog.pattern, pal = { L: 0, W: 0 };
  for (const fr of pa.frames) for (let k = 1; k <= pa.layers; k++) {
    const slots = pa._pallet ? slotsOfLayer(pa.slots, pa._pallet, k, pa.interlock) : pa.slots;
    slots.forEach((s, i) => {
      const base = [s.x, s.y, k * pa.pitch];
      out.push({ id: `${fr}/L${k}/S${i + 1}/place`, element: 'place', layer: k, slot: i + 1, frame: fr, world: toWorld(prog.frames[fr], [base[0], base[1], base[2] + prog.offsets.place[2]]), hang: 0 });
      out.push({ id: `${fr}/L${k}/S${i + 1}/place_above`, element: 'place_above', layer: k, slot: i + 1, frame: fr, world: toWorld(prog.frames[fr], [base[0], base[1], base[2] + prog.offsets.place_above[2]]), hang: H });
    });
  }
  return out;
}
export function checkProgram(cell, prog, H) {
  prog.pattern._pallet = cell.pallet;
  const pos = programPositions(prog, H).map(p => ({ ...p, check: positionCheck(cell, p.world, p.hang) }));
  delete prog.pattern._pallet;
  const failed = pos.filter(p => !p.check.ok), crit = pos.reduce((a, b) => (a.check.reach_slack <= b.check.reach_slack ? a : b));
  const byLayer = {};
  for (const p of pos) if (p.layer) (byLayer[p.layer] ||= { layer: p.layer, ok: true, min_slack: Infinity }, byLayer[p.layer].ok &&= p.check.ok, byLayer[p.layer].min_slack = Math.min(byLayer[p.layer].min_slack, p.check.reach_slack));
  return { total: pos.length, n_failed: failed.length, n_place_failed: failed.filter(p => p.layer).length, ok: failed.length === 0,
    failed: [...failed.filter(p => !p.layer), ...failed.filter(p => p.layer).slice(0, 12)].map(p => ({ id: p.id, world: p.check.world, reach_d: p.check.reach_d, reach_max: p.check.reach_max, reach_ok: p.check.reach_ok, area_ok: p.check.area_ok })),
    critical: { id: crit.id, slack_mm: crit.check.reach_slack, world: crit.check.world }, by_layer: Object.values(byLayer),
    points: Object.fromEntries(pos.filter(p => !p.layer).map(p => [p.id, p.check])), positions: pos.map(p => ({ id: p.id, w: p.check.world, ok: p.check.ok, layer: p.layer || 0 })) };
}
const featLabel = id => FEATURES.find(f => f.id === id).label;
const featVal = (ctx, id) => { const [o, k] = id.split('.'); return ctx[o][k]; };

export function proposeVariant(cell, variant, learned) {
  if (!cell.program) throw new Error('cell has no released program');
  const oldProg = parse(cell.program.text), newProg = parse(cell.program.text);
  const oldPart = cell.part, newPart = { id: variant.id, name: variant.name || variant.id, L: variant.L ?? oldPart.L, W: variant.W ?? oldPart.W, H: variant.H ?? oldPart.H, mass_kg: variant.mass_kg ?? oldPart.mass_kg };
  const oldStack = cell.req.stack_height_mm, newStack = variant.stack_height_mm ?? oldStack;
  const oldUnit = pickUnit(oldPart, cell.n), newUnit = pickUnit(newPart, cell.n);
  const oldCtx = ruleCtx(cell, oldUnit, oldStack), newCtx = ruleCtx(cell, newUnit, newStack);
  const partDiff = [];
  for (const [k, label, unit] of [['L', 'length', 'mm'], ['W', 'width', 'mm'], ['H', 'height', 'mm'], ['mass_kg', 'mass', 'kg']]) if (newPart[k] !== oldPart[k]) partDiff.push({ key: k, label, old: oldPart[k], new: newPart[k], unit, delta: r1(newPart[k] - oldPart[k], 2) });
  if (newStack !== oldStack) partDiff.push({ key: 'stack_height_mm', label: 'maximum stack height', old: oldStack, new: newStack, unit: 'mm', delta: newStack - oldStack });

  const changes = [], unchanged = [], open = [];
  const olds = elements(oldProg);
  for (const [id, oldV] of Object.entries(olds)) {
    const r = learned.rules[id];
    if (!r || r.status !== 'learned') { open.push({ element: id, old: oldV, why: r?.status === 'ambiguous' ? `existing programs fit more than one dependency (${[r.text, ...r.alternatives].join(' / ')}): a programmer must decide` : 'no dependency could be learned from existing programs: a programmer must decide' }); continue; }
    const delta = r1(ruleDelta(r, oldCtx, newCtx), 2);
    const dep = r.terms.map(t => featLabel(t.feature));
    if (Math.abs(delta) < 1e-9) {
      const why = !r.terms.length ? (r.scope === 'per_cell' ? 'fixed position of this cell; depends on nothing in the part' : `house convention (always ${r.constant}); does not follow from the part`)
        : `depends on ${dep.join(' and ')}, which did not change`;
      unchanged.push({ element: id, value: oldV, kind: r.kind, why }); continue;
    }
    const moved = r.terms.filter(t => featVal(newCtx, t.feature) !== featVal(oldCtx, t.feature))
      .map(t => `${featLabel(t.feature)} ${featVal(oldCtx, t.feature)} -> ${featVal(newCtx, t.feature)} (x ${t.coef})`);
    const nv = r1(oldV + delta, 1); setElement(newProg, id, nv);
    const taught = r.scope === 'global' ? r1(oldV - (r.terms.reduce((a, t) => a + t.coef * featVal(oldCtx, t.feature), 0) + r.constant), 1) : 0;
    changes.push({ element: id, old: oldV, new: nv, delta, kind: r.kind, rule: r.text, reason: `${id} ${r.text}. ${moved.join('; ')} => ${delta > 0 ? '+' : ''}${delta}.` + (Math.abs(taught) >= 0.05 ? ` The taught deviation of ${taught > 0 ? '+' : ''}${taught} from the rule value is kept.` : ''),
      evidence: `rule reproduces ${r.evidence.n_programs} existing programs from ${r.evidence.n_cells} cells within ${r.evidence.max_residual_mm} mm` });
  }
  // structural elements: pattern and layers
  const S = learned.structural;
  const newSlots = layerPattern(cell.pallet, newUnit), newLayers = layerCount(newStack, cell.pallet.H, newUnit.H);
  const sameSlots = newSlots.length === oldProg.pattern.slots.length && newSlots.every((s, i) => s.x === oldProg.pattern.slots[i].x && s.y === oldProg.pattern.slots[i].y && s.rot === oldProg.pattern.slots[i].rot);
  if (!sameSlots) { newProg.pattern.slots = newSlots; changes.push({ element: 'pattern.slots', old: `${oldProg.pattern.slots.length} per layer`, new: `${newSlots.length} per layer`, kind: S['pattern.slots'].kind, rule: S['pattern.slots'].text,
    reason: `The pallet pattern follows from the part footprint and the pallet. Footprint ${oldUnit.L} x ${oldUnit.W} -> ${newUnit.L} x ${newUnit.W} on ${cell.pallet.name}: pattern recomputed, ${oldProg.pattern.slots.length} -> ${newSlots.length} per layer.`, evidence: `pattern rule reproduces ${S['pattern.slots'].evidence.reproduces} of ${S['pattern.slots'].evidence.n_programs} existing programs` }); }
  else unchanged.push({ element: 'pattern.slots', value: `${newSlots.length} per layer`, kind: S['pattern.slots'].kind, why: 'depends on part footprint and pallet, which did not change' });
  if (newLayers !== oldProg.pattern.layers) { newProg.pattern.layers = newLayers; changes.push({ element: 'pattern.layers', old: oldProg.pattern.layers, new: newLayers, delta: newLayers - oldProg.pattern.layers, kind: S['pattern.layers'].kind, rule: S['pattern.layers'].text,
    reason: `layers = floor((${newStack} - ${cell.pallet.H}) / ${newUnit.H}) = ${newLayers} (was ${oldProg.pattern.layers}).`, evidence: `layer rule reproduces ${S['pattern.layers'].evidence.reproduces} of ${S['pattern.layers'].evidence.n_programs} existing programs` }); }
  else unchanged.push({ element: 'pattern.layers', value: newLayers, kind: S['pattern.layers'].kind, why: 'same number of layers fits under the stack height' });
  unchanged.push({ element: 'frames', value: Object.keys(oldProg.frames).join(', '), kind: 'fixed in the cell', why: 'frames belong to the conveyor stop and pallet stations; a part variant does not move them' });
  unchanged.push({ element: 'sequence and signals', value: `${oldProg.steps.length} steps`, kind: S.sequence.kind, why: S.sequence.text });
  newProg.version = oldProg.version + 1; newProg.part = newPart.id; newProg.name = `pal_${cell.id}_${newPart.id}`;

  // checks on the SAME cell
  const vcell = { ...cell, part: newPart, unit: newUnit, pattern: newSlots, layers: newLayers, req: { ...cell.req, stack_height_mm: newStack } };
  const pc = checkProgram(vcell, newProg, newUnit.H);
  const pointOf = el => el.split('.')[0], placeFailed = pc.failed.filter(f => f.id.includes('/'));
  for (const c of changes) {
    const pt = pointOf(c.element);
    if (pc.points[pt]) { const k = pc.points[pt]; c.check = { ok: k.ok, text: `reach ${k.reach_d} mm (allowed ${k.reach_min} to ${k.reach_max}) ${k.reach_ok ? 'ok' : 'OUTSIDE'}; working area ${k.area_ok ? 'ok' : 'OUTSIDE'}`, world: k.world }; }
    else if (['place', 'place_above', 'pattern'].includes(pt)) c.check = { ok: !placeFailed.length, text: !placeFailed.length ? `all ${pc.total - Object.keys(pc.points).length} place positions on ${newProg.pattern.frames.length} station(s) within reach and working area; tightest: ${pc.critical.id}, ${pc.critical.slack_mm} mm to the limit` : `${pc.n_place_failed} place positions outside reach or working area, first: ${placeFailed[0].id} (${placeFailed[0].reach_d} mm against ${placeFailed[0].reach_max} mm)` };
    else c.check = { ok: true, text: 'not a position' };
  }
  const cellChecks = [payloadCheck(cell.robot, cell.gripper, newPart, cell.n, cell.rules),
    ...gripperFitCheck(cell.gripper.cardboard_payload_kg && cell.req.product_type.startsWith('carton') ? { ...cell.gripper, max_payload_kg: cell.gripper.cardboard_payload_kg } : cell.gripper, newPart, cell.n, cell.req.product_type)];
  const gf = gripForceCheck(cell.gripper, newPart, cell.n, cell.rules); if (gf) cellChecks.push(gf);
  if (newSlots.length && newLayers) cellChecks.push(cycleCheck(vcell, cell.req.rate_per_min));
  const clearZ = newProg.points.clear.pos[2], need = newStack + newUnit.H + 50;
  cellChecks.push({ id: 'travel_clearance', label: 'Carried part clears the full stack', formula: 'clear height - part height >= maximum stack height + 50', inputs: [], value: clearZ, limit: need, unit: 'mm', ok: clearZ >= need, sense: '>=' });
  const load = newSlots.length * cell.n * newLayers * newPart.mass_kg;
  cellChecks.push({ id: 'pallet_load', label: 'Pallet load', formula: 'units per pallet x mass <= pallet load limit', inputs: [], value: load, limit: cell.pallet.max_load_kg, unit: 'kg', ok: load <= cell.pallet.max_load_kg });
  if (!newSlots.length || !newLayers) cellChecks.push({ id: 'pattern', label: 'Part fits on the pallet under the stack height', formula: '', inputs: [], value: 0, limit: 1, unit: 'units', ok: false, sense: '>=' });

  const blockers = [];
  if (!pc.ok) {
    const okLayers = pc.by_layer.filter(l => l.ok).length;
    const f0 = pc.failed[0]; blockers.push({ id: 'positions', text: `${pc.n_failed} of ${pc.total} positions are outside reach or working area (first: ${f0.id}: ${!f0.reach_ok ? `reach ${f0.reach_d} mm against ${f0.reach_max} mm allowed` : 'outside the allowed working area'}).` + (pc.n_place_failed ? ` Layers 1 to ${okLayers} pass; computed alternative: limit the stack to ${okLayers} layers (${cell.pallet.H + okLayers * newUnit.H} mm).` : '') });
  }
  for (const k of cellChecks) if (!k.ok) blockers.push({ id: k.id, text: `${k.label}: ${k.value} ${k.unit} against limit ${k.limit} ${k.unit}. This variant needs an engineer (gripper or cell change), not a program change.` });
  for (const o of open) blockers.push({ id: 'open_' + o.element, text: `${o.element}: ${o.why}` });
  const warnings = cellChecks.filter(k => k.ok && k.margin_pct !== undefined && k.margin_pct < 8).map(k => `${k.label}: only ${k.margin_pct} % margin left on this cell. Test at reduced speed first.`);
  const oldText = cell.program.text, newText = serialise(newProg), a = oldText.trim().split('\n'), b = newText.trim().split('\n');
  const diff = []; const setA = new Set(a), setB = new Set(b);
  for (const l of a) if (!setB.has(l)) diff.push({ op: '-', line: l }); for (const l of b) if (!setA.has(l)) diff.push({ op: '+', line: l });
  return { cell: cell.id, variant: newPart, stack_height_mm: newStack, base_version: oldProg.version, part_diff: partDiff, changes, unchanged, open, position_checks: pc, cell_checks: cellChecks, blockers, warnings,
    status: blockers.length ? 'blocked' : 'proposed', program_text: newText, diff, pattern: newSlots, layers: newLayers,
    note: 'Proposal only. Test at reduced speed on the cell; a technician releases it.' };
}
