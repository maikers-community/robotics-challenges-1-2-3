// The trimming cell as the app sees it: the released program lives in the same state file as the palletising cell.
import { loadState, saveState, now } from '../cell-model/cell.mjs';
import { CELL, BASE_PART, PRESETS, programText, surface } from './cell.mjs';
import { readRequest } from './read.mjs';
import { learnTrimRules } from './learn.mjs';
import { proposeTrim, paramsFor, checkProgram, validPart } from './propose.mjs';

const seed = () => ({ version: 1, part: structuredClone(BASE_PART), released: { by: 'Existing program (demo seed)', role: 'technician', at: null }, events: [] });
// a stored program for a part this fixture does not hold (an older demo state) is ignored
function current(s) { const t = s.trim?.part?.family === CELL.fixture.family ? s.trim : seed(), P = paramsFor(CELL, t.part); return { ...t, P, text: programText({ cell: CELL, part: t.part, version: t.version, P }) }; }

export function trimView() {
  const c = current(loadState()), chk = checkProgram(CELL, c.part, c.P), L = learnTrimRules();
  return { cell: CELL, part: c.part, version: c.version, released: c.released, events: c.events, P: c.P, program_text: c.text, checks: chk.checks, paths: chk.paths, points: chk.points, cut_length_mm: chk.cut_length_mm, cut_time_s: chk.cut_time_s,
    rules: L, presets: PRESETS,
    // the bent surface as a table for the drawing: [position on the unrolled part, sideways, height, tilt in radians]
    surface: Array.from({ length: Math.round((CELL.fixture.nest.L + 400) / 10) + 1 }, (_, i) => { const y = -CELL.fixture.nest.L / 2 - 200 + i * 10, f = surface(CELL.fixture, y); return [y, f.Y, f.Z, f.th]; }),
    not_modelled: ['the robot is drawn from estimated arm lengths; the fence and the locked door show the principle, safety distances are not calculated', 'the cutter speed in the animation is not to scale', 'the bumper is bent in one direction only, so it can be unrolled flat without stretching; a real bumper is curved in two directions', 'the cutter stands square to the surface; reach is a sphere around the shoulder; joint limits, singularities and collisions of the arm are not checked', 'polishing is not modelled, only trimming', 'the program text is a demo format, not KRL that a KUKA controller would load'] };
}
export const trimRead = text => readRequest(text, current(loadState()).part);
export const trimProposal = part => proposeTrim(CELL, current(loadState()), validPart(part));
export function trimRelease(part, { by } = {}) {
  if (!by || !String(by).trim()) throw new Error('A release needs the name of the technician');
  const s = loadState(), c = current(s), p = proposeTrim(CELL, c, validPart(part));
  if (p.status !== 'proposed') throw new Error(p.status === 'blocked' ? 'This proposal is blocked by a failed check and cannot be released' : 'This is not a program change; it goes to an engineer');
  if (!p.changes.length) throw new Error('Nothing changes: this part is already released');
  s.trim = { version: c.version + 1, part: p.variant, released: { by: String(by).trim(), role: 'technician', at: now() },
    events: [...c.events, { at: now(), type: 'trim_variant_released', by: String(by).trim(), version: c.version + 1, part: p.variant.id, from_part: c.part.id, changed_elements: p.changes.map(x => x.element) }] };
  saveState(s); return trimView();
}
