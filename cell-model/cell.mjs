// The Optimus cell record: one record per cell, written by the concept stage, reprogrammed by the variants stage,
// diagnosed by the stops stage. Persisted as JSON in data/runtime/state.json.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, readJSON, writeJSON } from './data.mjs';
import { pickUnit } from './checks.mjs';

const FILE = () => process.env.CELL_STATE || path.join(DATA, 'runtime/state.json');
export function loadState() { return fs.existsSync(FILE()) ? readJSON(FILE()) : { cells: {}, stops: {}, learned_causes: {}, seq: 0 }; }
export function saveState(s) { writeJSON(FILE(), s); return s; }
export const now = () => new Date().toISOString();

export function buildCell(analysis, candidate, { id, name, enquiry }) {
  const c = candidate, rc = c.layout.pick_radius;
  const layout = { ...c.layout, taught: { home: [0, rc, analysis.req.infeed_height_mm + 800], clear_xy: [0, Math.round(rc * 0.8)] } };
  const part = { id: 'A', name: 'Part A (enquiry)', L: c.part.L, W: c.part.W, H: c.part.H, mass_kg: c.part.mass_kg };
  const signals = [
    { id: 'part_present', type: 'DI', text: 'part at infeed stop' }, { id: 'vacuum', type: 'DO', text: 'vacuum on' },
    { id: 'vacuum_ok', type: 'DI', text: 'vacuum switch reached' }, { id: 'vacuum_kpa', type: 'AI', text: 'vacuum level' },
    { id: 'air_bar', type: 'AI', text: 'compressed air supply' }, { id: 'door_closed', type: 'SI', text: 'access door closed and locked' },
    ...c.layout.pallets.flatMap(p => [{ id: `lc_${p.id}_free`, type: 'SI', text: `light curtain station ${p.id} free` }, { id: `pallet_${p.id}_present`, type: 'DI', text: `pallet present station ${p.id}` }]),
    { id: 'estop_ok', type: 'SI', text: 'emergency stop circuit ok' },
  ];
  return {
    id, name, status: 'concept', created_at: now(), enquiry,
    stated: analysis.stated, assumptions: analysis.assumptions, req: analysis.req, flags: analysis.flags,
    robot: c.robot, gripper: c.gripper, n: c.n, part, parts: { A: part }, unit: pickUnit(part, c.n),
    pallet_type: analysis.req.pallet_type, pallet: c.pallet, pattern: c.pattern, layers: c.layers, per_pallet: c.per_pallet,
    stations: c.stations, pallet_interval_min: c.pallet_interval_min, rules: c.rules, layout,
    checks: c.checks, price: c.price, commercial: analysis.commercial, safety: analysis.safety, engineer_items: analysis.engineer_items,
    rejected: analysis.result.rejected, alternatives: analysis.result.alternatives.map(a => ({ key: a.key, robot: `${a.robot.maker} ${a.robot.model}`, gripper: a.gripper.model, n: a.n, price: [a.price.lo, a.price.hi], min_margin_pct: a.min_margin_pct })),
    questions: analysis.questions, signals, program: null, program_versions: [], events: [{ at: now(), type: 'concept_created', text: `Concept calculated: ${c.robot.maker} ${c.robot.model} with ${c.gripper.model}` }],
    counters: { cycles: 0, cups_cycles: 0 },
  };
}
/** the cell seen by the check functions, optionally with another part / stack height */
export function cellWith(cell, part = cell.part, stack = cell.req.stack_height_mm) {
  return { ...cell, part, unit: pickUnit(part, cell.n), req: { ...cell.req, stack_height_mm: stack } };
}
