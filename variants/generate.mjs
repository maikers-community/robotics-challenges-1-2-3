// First program of a new cell: every element is produced by a learned rule (or taken from the layout
// where the rule says "fixed in the cell"), so each number in the program has a stated origin.
import { evalRule } from './learn-rules.mjs';
import { STEP_TEMPLATE, setElement, elements } from './format.mjs';

export const ruleCtx = (cell, unit = cell.unit, stack = cell.req.stack_height_mm) => ({ part: unit, gripper: cell.gripper, cell: { stack_height_mm: stack } });

export function generateProgram(cell, learned) {
  const frames = { world: { x: 0, y: 0, z: 0, yaw: 0 }, infeed: cell.layout.infeed };
  for (const p of cell.layout.pallets) frames['pallet_' + p.id] = p.frame;
  const prog = { name: `pal_${cell.id}_${cell.part.id}`, cell: cell.id, part: cell.part.id, gripper: cell.gripper.id, version: 1, frames,
    points: { home: { frame: 'world', pos: [0, 0, 0] }, clear: { frame: 'world', pos: [0, 0, 0] }, pick_above: { frame: 'infeed', pos: [0, 0, 0] }, pick: { frame: 'infeed', pos: [0, 0, 0] } },
    pattern: { name: 'stack', frames: cell.layout.pallets.map(p => 'pallet_' + p.id), layers: cell.layers, pitch: 0, interlock: 'mirror', slots: cell.pattern },
    offsets: { place_above: [0, 0, 0], place: [0, 0, 0] }, params: { speed_pick: 0, speed_place: 0, speed_travel: 0, vac_timeout: 0 },
    steps: STEP_TEMPLATE.map(([n, text]) => ({ n, text })) };
  const ctx = ruleCtx(cell), t = cell.layout.taught, prov = {}, open = [];
  const cellValue = { 'home.x': t.home[0], 'home.y': t.home[1], 'home.z': t.home[2], 'clear.x': t.clear_xy[0], 'clear.y': t.clear_xy[1] };
  for (const id of Object.keys(elements(prog))) {
    const r = learned.rules[id];
    if (!r || r.status !== 'learned') { open.push(id); prov[id] = { kind: 'open', text: r ? r.text || 'ambiguous dependency' : 'no rule' }; continue; }
    if (r.scope === 'per_cell') {
      if (r.terms.length || !(id in cellValue)) { open.push(id); prov[id] = { kind: 'open', text: 'needs a value taught on this cell' }; continue; }
      setElement(prog, id, cellValue[id]); prov[id] = { kind: r.kind, text: 'from the cell layout (concept stage); ' + r.text };
    } else { setElement(prog, id, Math.round(evalRule(r, ctx) * 10) / 10); prov[id] = { kind: r.kind, text: r.text }; }
  }
  return { program: prog, provenance: prov, open };
}
