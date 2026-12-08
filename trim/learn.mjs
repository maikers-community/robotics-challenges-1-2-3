// Program archaeology for the trimming cells: read the existing programs and find out, for every PARAM value,
// what it follows. Nothing here is told the house rules; they are recovered from the program texts alone.
//   same value in every program                 -> house convention
//   value = a x cutter diameter + b             -> follows the tool
//   value = a x laminate thickness + b          -> follows the part, the constants are house convention
//   same value within a cell, differs per cell  -> taught on the cell / fixed by its fixture
// A rule is accepted when at least 85 % of the programs follow it; the ones that do not are listed, not hidden.
import fs from 'node:fs'; import path from 'node:path';
import { DATA } from '../cell-model/data.mjs';
import { parseProgram, PARAMS } from './cell.mjs';

const DIR = path.join(DATA, 'trim/corpus'), r3 = v => Math.round(v * 1000) / 1000, tol = v => Math.max(0.05, Math.abs(v) * 0.002), SHARE = 0.85;
export const loadCorpus = () => fs.readdirSync(DIR).filter(f => f.endsWith('.trim')).sort().map(f => { const p = parseProgram(fs.readFileSync(path.join(DIR, f), 'utf8')); return { file: f, cell: p.head.cell, part: p.head.part, laminate: p.head.laminate, cutter: p.head.cutter, params: p.params }; });

const FEATURES = { cutter: 'cutter diameter', laminate: 'laminate thickness' };
function fitLinear(rows, el, feat) {           // try every pair of programs as the line, keep the line most programs lie on
  let best = null;
  for (const p of rows) for (const q of rows) { if (q[feat] <= p[feat]) continue;
    const a = r3((q.params[el] - p.params[el]) / (q[feat] - p[feat])), b = r3(p.params[el] - a * p[feat]); if (!a) continue;
    const off = rows.filter(r => Math.abs(a * r[feat] + b - r.params[el]) > tol(r.params[el]));
    if (!best || off.length < best.off.length) best = { a, b, off }; }
  return best;
}
const lin = (a, b, name) => `${a === 1 ? '' : a === -1 ? '-' : a + ' x '}${name}${b ? (b > 0 ? ' + ' : ' - ') + Math.abs(b) : ''}`;

let cache = null;
export function learnTrimRules() {
  if (cache) return cache;
  const rows = loadCorpus(), cells = [...new Set(rows.map(r => r.cell))], rules = {};
  for (const el of PARAMS) {
    const vals = rows.map(r => r.params[el]), hyp = [];
    const mode = [...new Set(vals)].map(v => [v, vals.filter(x => x === v).length]).sort((a, b) => b[1] - a[1])[0][0];
    hyp.push({ kind: 'house convention', text: `always ${mode}`, value: () => mode, off: rows.filter(r => r.params[el] !== mode) });
    for (const [feat, name] of Object.entries(FEATURES)) { const f = fitLinear(rows, el, feat); if (f) hyp.push({ kind: feat === 'cutter' ? 'tool' : 'part + house convention', feature: feat, a: f.a, b: f.b, text: `${lin(f.a, f.b, name)}`, off: f.off }); }
    const perCell = Object.fromEntries(cells.map(c => { const v = rows.filter(r => r.cell === c).map(r => r.params[el]); return [c, [...new Set(v)].sort((a, b) => v.filter(x => x === b).length - v.filter(x => x === a).length)[0]]; }));
    hyp.push({ kind: 'fixture / taught on the cell', per_cell: perCell, text: 'same within a cell, different per cell: ' + cells.map(c => `${c} ${perCell[c]}`).join(', '), off: rows.filter(r => r.params[el] !== perCell[r.cell]) });
    const fitting = hyp.filter(h => rows.length - h.off.length >= SHARE * rows.length), best = fitting[0];
    rules[el] = best ? { element: el, status: 'learned', kind: best.kind, text: best.text, feature: best.feature, a: best.a, b: best.b, per_cell: best.per_cell, constant: best.kind === 'house convention' ? vals.find(v => !best.off.some(r => r.params[el] === v)) : undefined,
      evidence: { n_programs: rows.length, n_fit: rows.length - best.off.length, n_cells: cells.length, hypotheses_tested: hyp.length, hypotheses_fitting: fitting.length,
        deviating: best.off.map(r => ({ program: r.file, value: r.params[el], expected: best.feature ? r3(best.a * r[best.feature] + best.b) : best.per_cell ? best.per_cell[r.cell] : mode })) } }
      : { element: el, status: 'no_rule', kind: 'unknown', text: 'no candidate rule fits the existing programs', evidence: { n_programs: rows.length, n_fit: 0, n_cells: cells.length, hypotheses_tested: hyp.length, hypotheses_fitting: 0, deviating: [] } };
  }
  return cache = { corpus: rows.map(r => ({ file: r.file, cell: r.cell, part: r.part, laminate: r.laminate, cutter: r.cutter })), rules };
}
/** value of one PARAM for a part on a cell, by its learned rule */
export function ruleValue(rule, { cell, laminate, cutter }) {
  if (rule.status !== 'learned') return null;
  if (rule.feature) return Math.round((rule.a * (rule.feature === 'cutter' ? cutter : laminate) + rule.b) * 10) / 10;
  if (rule.per_cell) return rule.per_cell[cell] ?? null;
  return rule.constant;
}
