// "Program archaeology": infer what every program element depends on from EXISTING programs.
// For each element we search the simplest formula  value = sum(coef x feature) + constant  that explains all
// existing programs. Features come from the part, the gripper and the cell (fixture/tray side).
//   constant identical in all cells      -> house convention (no derivation behind it)
//   constant differs per cell            -> taught on that cell / fixed by its fixtures
// Nothing here is generated text: a rule either reproduces every old program within tolerance or it is rejected.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, readJSON, grippers as loadGrippers, rules as loadRules } from '../cell-model/data.mjs';
import { parse, elements } from './format.mjs';
import { layerPattern, layerCount } from '../cell-model/pattern.mjs';

export const FEATURES = [
  { id: 'part.L', group: 'part geometry', label: 'part length' }, { id: 'part.W', group: 'part geometry', label: 'part width' },
  { id: 'part.H', group: 'part geometry', label: 'part height' }, { id: 'part.mass_kg', group: 'part', label: 'part mass' },
  { id: 'gripper.compress_mm', group: 'gripper', label: 'gripper seal compression' }, { id: 'gripper.height_mm', group: 'gripper', label: 'gripper height' },
  { id: 'cell.stack_height_mm', group: 'fixture / tray', label: 'maximum stack height of the cell' },
];
const COEFS = [1, -1, 0.5];
const TOL = 1.0;
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const feat = (ctx, id) => { const [o, k] = id.split('.'); return ctx[o][k]; };

export function loadCorpus(dir = path.join(DATA, 'programs/corpus')) {
  const meta = readJSON(path.join(dir, 'meta.json')), G = Object.fromEntries(loadGrippers().map(g => [g.id, g]));
  return fs.readdirSync(dir).filter(f => f.endsWith('.rcp')).sort().map(f => {
    const prog = parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    return { file: f, prog, ctx: { part: meta.parts[prog.part], gripper: G[prog.gripper], cell: meta.cells[prog.cell] }, cellId: prog.cell };
  });
}

function fit(samples, terms) {
  // residual per program after removing the feature terms
  const res = samples.map(s => ({ cell: s.cellId, r: s.value - terms.reduce((a, t) => a + t.coef * feat(s.ctx, t.feature), 0) }));
  const all = res.map(x => x.r), g = median(all);
  if (all.every(r => Math.abs(r - g) <= TOL)) return { scope: 'global', constant: Math.round(g), max_res: Math.max(...all.map(r => Math.abs(r - g))) };
  const by = {}; for (const x of res) (by[x.cell] ||= []).push(x.r);
  let max = 0; const per = {};
  for (const [c, rs] of Object.entries(by)) { const m = median(rs); per[c] = Math.round(m * 10) / 10; for (const r of rs) max = Math.max(max, Math.abs(r - m)); }
  if (max <= TOL) return { scope: 'per_cell', per_cell: per, max_res: max };
  return null;
}

export function learnRules(corpus = loadCorpus()) {
  const cells = [...new Set(corpus.map(c => c.cellId))], ids = Object.keys(elements(corpus[0].prog)), out = {};
  const hyps = [[]];
  for (const f of FEATURES) for (const c of COEFS) hyps.push([{ feature: f.id, coef: c }]);
  for (let i = 0; i < FEATURES.length; i++) for (let j = i + 1; j < FEATURES.length; j++) for (const a of COEFS) for (const b of COEFS)
    hyps.push([{ feature: FEATURES[i].id, coef: a }, { feature: FEATURES[j].id, coef: b }]);
  for (const id of ids) {
    const samples = corpus.filter(c => id in elements(c.prog)).map(c => ({ value: elements(c.prog)[id], ctx: c.ctx, cellId: c.cellId }));
    const fits = [];
    for (const terms of hyps) {
      const r = fit(samples, terms); if (!r) continue;
      // cost = number of free things the explanation needs (fewer = stronger explanation)
      const cost = terms.length + (r.scope === 'global' ? (r.constant !== 0 ? 1 : 0) : cells.length);
      fits.push({ terms, ...r, cost });
    }
    fits.sort((a, b) => a.cost - b.cost);
    if (!fits.length) { out[id] = { element: id, status: 'unexplained', text: 'no dependency found that reproduces the existing programs: a programmer must decide', n_programs: samples.length }; continue; }
    const best = fits[0], ties = fits.filter(f => f.cost === best.cost);
    const groups = [...new Set(best.terms.map(t => FEATURES.find(f => f.id === t.feature).group))];
    const termText = best.terms.map(t => `${t.coef === 1 ? '' : t.coef === -1 ? '- ' : t.coef + ' x '}${FEATURES.find(f => f.id === t.feature).label}`).join(' + ').replace(/\+ - /g, '- ');
    let kind, text;
    if (best.scope === 'global') {
      if (!best.terms.length) { kind = 'house convention'; text = `always ${best.constant} in every existing program: house convention, no derivation`; }
      else { kind = groups.join(' + ') + (best.constant ? ' + house convention' : ''); text = `= ${termText}${best.constant ? (best.constant > 0 ? ' + ' : ' - ') + Math.abs(best.constant) + ' (house convention, same in every cell)' : ''}`; }
    } else {
      if (!best.terms.length) { kind = 'fixed in the cell'; text = 'same value for every part within a cell, different per cell: taught position / fixture, does not depend on the part'; }
      else { kind = groups.join(' + ') + ' + taught per cell'; text = `= ${termText} + an offset taught per cell`; }
    }
    out[id] = { element: id, status: ties.length > 1 ? 'ambiguous' : 'learned', kind, terms: best.terms, scope: best.scope, constant: best.constant, per_cell: best.per_cell, text,
      evidence: { n_programs: samples.length, n_cells: cells.length, max_residual_mm: Math.round(best.max_res * 100) / 100, hypotheses_tested: hyps.length, hypotheses_fitting: fits.length },
      alternatives: ties.length > 1 ? ties.slice(1).map(t => t.terms.map(x => `${x.coef} x ${x.feature}`).join(' + ') || 'constant') : [] };
  }
  // structural rules, verified against the corpus rather than assumed
  const R = loadRules(); let patOk = 0, layOk = 0, seqOk = 0; const seq0 = corpus[0].prog.steps.map(s => s.text).join('|');
  for (const c of corpus) {
    const pal = R.pallets[c.ctx.cell.pallet_type], pat = layerPattern(pal, { L: c.ctx.part.L, W: c.ctx.part.W });
    const same = pat.length === c.prog.pattern.slots.length && pat.every((s, i) => Math.abs(s.x - c.prog.pattern.slots[i].x) <= TOL && Math.abs(s.y - c.prog.pattern.slots[i].y) <= TOL && s.rot === c.prog.pattern.slots[i].rot);
    if (same) patOk++;
    if (layerCount(c.ctx.cell.stack_height_mm, pal.H, c.ctx.part.H) === c.prog.pattern.layers) layOk++;
    if (c.prog.steps.map(s => s.text).join('|') === seq0) seqOk++;
  }
  const structural = {
    'pattern.slots': { element: 'pattern.slots', kind: 'part geometry + fixture / tray', text: 'pallet pattern computed from part footprint and pallet size', evidence: { reproduces: patOk, n_programs: corpus.length }, status: patOk === corpus.length ? 'learned' : 'unexplained' },
    'pattern.layers': { element: 'pattern.layers', kind: 'part geometry + fixture / tray', text: 'layers = floor((maximum stack height - pallet height) / part height)', evidence: { reproduces: layOk, n_programs: corpus.length }, status: layOk === corpus.length ? 'learned' : 'unexplained' },
    'sequence': { element: 'sequence', kind: 'house convention', text: 'step sequence and signals are identical in the existing programs: house standard, not touched by a variant', evidence: { reproduces: seqOk, n_programs: corpus.length }, status: seqOk === corpus.length ? 'learned' : 'unexplained' },
  };
  return { rules: out, structural, corpus: corpus.map(c => ({ file: c.file, cell: c.cellId, part: c.prog.part })), features: FEATURES, tolerance_mm: TOL };
}
export const evalRule = (rule, ctx) => rule.terms.reduce((a, t) => a + t.coef * feat(ctx, t.feature), 0) + (rule.scope === 'global' ? rule.constant : 0);
export const ruleDelta = (rule, oldCtx, newCtx) => rule.terms.reduce((a, t) => a + t.coef * (feat(newCtx, t.feature) - feat(oldCtx, t.feature)), 0);
