// INVENTED DEMO DATA: nine "existing programs" from three older cells, written as a programmer would have left them
// (literal numbers, small hand-taught deviations). The learner only ever sees the resulting text files.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, grippers, rules, writeJSON } from '../cell-model/data.mjs';
import { serialise, STEP_TEMPLATE } from '../variants/format.mjs';
import { layerPattern, layerCount } from '../cell-model/pattern.mjs';
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const touch = () => Math.round((rnd() - .5) * 0.8 * 10) / 10;       // +-0.4 mm taught deviation
const G = Object.fromEntries(grippers().map(g => [g.id, g])), R = rules();
const meta = {
  cells: {
    'cell-K12': { gripper: 'fxcb300', stack_height_mm: 1600, pallet_type: 'EUR', home: [0, 900, 1700], clearxy: [620, 610], frames: { infeed: { x: 150, y: 940, z: 800, yaw: 90 }, pallet_A: { x: 1550, y: -600, z: 144, yaw: 90 } } },
    'cell-M07': { gripper: 'vgp20', stack_height_mm: 1200, pallet_type: 'EUR', home: [100, 700, 1400], clearxy: [500, 480], frames: { infeed: { x: 120, y: 790, z: 750, yaw: 90 }, pallet_A: { x: 1300, y: -600, z: 144, yaw: 90 } } },
    'cell-A03': { gripper: 'fxp840', stack_height_mm: 1800, pallet_type: 'IND', home: [-200, 1100, 2100], clearxy: [760, 700], frames: { infeed: { x: 250, y: 1080, z: 900, yaw: 90 }, pallet_A: { x: 1900, y: -600, z: 150, yaw: 90 } } },
  },
  parts: {
    'K-250': { L: 400, W: 300, H: 250, mass_kg: 12 }, 'K-200': { L: 380, W: 280, H: 200, mass_kg: 7.5 }, 'K-320': { L: 350, W: 250, H: 320, mass_kg: 10 },
    'M-150': { L: 300, W: 200, H: 150, mass_kg: 4 }, 'M-180': { L: 320, W: 240, H: 180, mass_kg: 6.5 }, 'M-220': { L: 280, W: 200, H: 220, mass_kg: 5 },
    'A-300': { L: 600, W: 400, H: 300, mass_kg: 22 }, 'A-250': { L: 800, W: 400, H: 250, mass_kg: 31 }, 'A-350': { L: 600, W: 500, H: 350, mass_kg: 27 },
  },
};
const dir = path.join(DATA, 'programs/corpus'); fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
const byCell = { 'cell-K12': ['K-250', 'K-200', 'K-320'], 'cell-M07': ['M-150', 'M-180', 'M-220'], 'cell-A03': ['A-300', 'A-250', 'A-350'] };
for (const [cid, parts] of Object.entries(byCell)) for (const pid of parts) {
  const c = meta.cells[cid], p = meta.parts[pid], g = G[c.gripper], pal = R.pallets[c.pallet_type];
  const prog = { name: `pal_${pid}`, cell: cid, part: pid, gripper: c.gripper, version: 1, frames: { world: { x: 0, y: 0, z: 0, yaw: 0 }, ...c.frames },
    points: {
      home: { frame: 'world', pos: c.home },
      clear: { frame: 'world', pos: [c.clearxy[0], c.clearxy[1], c.stack_height_mm + p.H + 100] },
      pick_above: { frame: 'infeed', pos: [p.L / 2 + touch(), p.W / 2 + touch(), p.H + 120] },
      pick: { frame: 'infeed', pos: [p.L / 2 + touch(), p.W / 2 + touch(), p.H - g.compress_mm + touch()] },
    },
    pattern: { name: 'stack', frames: ['pallet_A'], layers: layerCount(c.stack_height_mm, pal.H, p.H), pitch: p.H, interlock: 'mirror', slots: layerPattern(pal, p) },
    offsets: { place_above: [0, 0, 120], place: [0, 0, -g.compress_mm + 2 + touch()] },
    params: { speed_pick: 250, speed_place: 150, speed_travel: 100, vac_timeout: 1.0 },
    steps: STEP_TEMPLATE.map(([n, text]) => ({ n, text })) };
  fs.writeFileSync(path.join(dir, `${cid}_${pid}.rcp`), serialise(prog));
}
for (const c of Object.values(meta.cells)) { delete c.home; delete c.clearxy; delete c.frames; }
writeJSON(path.join(dir, 'meta.json'), { _note: 'INVENTED FOR THE DEMO: master data of the older cells and parts the existing programs were written for.', ...meta });
console.log('corpus written');
