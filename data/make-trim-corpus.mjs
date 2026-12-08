// Writes the invented "existing programs" of three carbon trimming cells into data/trim/corpus.
// The house values below exist only in this file. The app never reads this file: it learns the rules from the
// program texts (trim/learn.mjs). One program is hand-tuned on purpose, as real program collections are.
import fs from 'node:fs'; import path from 'node:path';
import { DATA } from '../cell-model/data.mjs';
import { CELL, BASE_PART, programText } from '../trim/cell.mjs';

const SAFE = { TC1: 400, TC2: 450, TC3: 380 };
const house = (cell, lam, cut) => ({ SAFE_Z: SAFE[cell], APPROACH_H: 60, PLUNGE_Z: -(lam + 1.5), LEAD_IN: 1.5 * cut, FEED_CUT: 3200 - 400 * lam, FEED_PLUNGE: 300, CORNER_FEED_PCT: 60, RPM: 42000 - 3000 * cut, TOOL_R: cut / 2 });
const cellOf = (id, cut) => ({ ...CELL, id, tool: { ...CELL.tool, cutter_d: cut }, fixture: { ...CELL.fixture, id: id === 'TC1' ? 'F1' : 'F-' + id } });
const part = (id, family, lam, L, W, r, features) => ({ id, family, laminate_mm: lam, outline: { L, W, r }, features });
const slot = (id, cx, cy, len, wid, r = 10) => ({ id, type: 'slot', cx, cy, len, wid, r }), hole = (id, cx, cy, d) => ({ id, type: 'hole', cx, cy, d });
const list = [
  ['TC1', 6, BASE_PART],
  ['TC1', 6, part('WING-1', 'rear-wing', 2, 1500, 320, 40, [hole('mount_l', 0, -420, 12), hole('mount_r', 0, 420, 12)])],
  ['TC1', 6, part('MIRROR-1', 'mirror-cap', 2.5, 260, 180, 50, [hole('lamp', 0, 0, 40)])],
  ['TC2', 8, part('BUMPER-1', 'bumper-insert', 4, 1200, 300, 30, [slot('duct_l', 0, -350, 260, 80, 15), slot('duct_r', 0, 350, 260, 80, 15)])],
  ['TC2', 8, part('DIFF-1', 'diffuser', 3.5, 1300, 600, 40, [slot('fin_1', 0, -300, 30, 300, 6), slot('fin_2', 0, 300, 30, 300, 6)])],
  ['TC2', 6, part('SPLIT-1', 'splitter', 2, 1600, 280, 30, [hole('fix_1', 0, -600, 10), hole('fix_2', 0, 600, 10)])],
  ['TC2', 8, part('SILL-1', 'side-sill', 3, 1700, 220, 30, [hole('jack', 0, 0, 60)]), { FEED_CUT: 1800 }],
  ['TC3', 8, part('HOOD-G', 'hood-offroad', 5, 1650, 1250, 60, [slot('scoop', -200, 0, 500, 120, 20)])],
  ['TC3', 8, part('ROOF-1', 'roof-panel', 2.5, 1200, 1000, 80, [hole('antenna', 400, 0, 25)])],
];
const dir = path.join(DATA, 'trim/corpus'); fs.mkdirSync(dir, { recursive: true }); for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f));
list.forEach(([c, cut, p, tuned], i) => fs.writeFileSync(path.join(dir, `${String(i + 1).padStart(2, '0')}_${c}_${p.id}.trim`), programText({ cell: cellOf(c, cut), part: p, version: 1, P: { ...house(c, p.laminate_mm, cut), ...tuned } }) + '\n'));
console.log(`${list.length} invented trimming programs written to ${dir}`);
