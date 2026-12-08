// Learning from resolved stops, and what the stop history says about the cell as a whole.
import { catalogue, records, causeInfo } from './diagnose.mjs';
import { readNote } from './notes.mjs';

/** read a fix note for a stop; returns what will be learned (or why nothing can be) */
export function readFix(stop, note, learnedCauses = {}) {
  const cat = catalogue(), cands = [...(cat.codes[stop.code]?.causes || []), ...Object.values(learnedCauses).filter(l => l.code === stop.code).map(l => l.id)];
  const lex = {}; for (const l of Object.values(learnedCauses)) lex[l.id] = l.keywords || [];
  return { ...readNote(note, cands, lex), candidates: cands.map(c => causeInfo(c, learnedCauses)) };
}

export function weakPoints(cell, cellHistory, learnedCauses = {}) {
  const cat = catalogue(), { recs } = records(cellHistory, learnedCauses), mine = recs.filter(r => r.cell === cell.id), fleet = recs.filter(r => r.cell !== cell.id);
  const by = {}; for (const r of mine) { const b = by[r.cause] ||= { ...causeInfo(r.cause, learnedCauses), n: 0, minutes: 0 }; b.n++; b.minutes += r.minutes || 0; }
  const pareto = Object.values(by).sort((a, b) => b.minutes - a.minutes), total = pareto.reduce((a, b) => a + b.minutes, 0);
  let acc = 0; for (const p of pareto) { acc += p.minutes; p.share = Math.round(p.minutes / (total || 1) * 100); p.cum = Math.round(acc / (total || 1) * 100); const fl = fleet.filter(r => r.cause === p.id).length / (fleet.length || 1), me = p.n / (mine.length || 1); p.vs_fleet = fl ? Math.round(me / fl * 10) / 10 : null; }
  const suggestions = [];
  const worn = mine.filter(r => r.cause === 'cup_worn' && r.counters?.cups_cycles).map(r => r.counters.cups_cycles).sort((a, b) => a - b);
  if (worn.length >= 3) {
    const first = worn[0], interval = Math.floor(first * 0.85 / 5000) * 5000, mins = mine.filter(r => r.cause === 'cup_worn').reduce((a, r) => a + (r.minutes || 0), 0);
    suggestions.push({ id: 'cup_interval', for: 'maintenance plan', text: `Change the sealing foam every ${interval.toLocaleString('en')} cycles as planned work.`,
      calc: `${worn.length} stops from worn foam on this cell, the earliest at ${first.toLocaleString('en')} cycles, median ${worn[worn.length >> 1].toLocaleString('en')}. 85 % of the earliest, rounded down to 5,000. These stops cost ${Math.round(mins)} minutes so far.`, needs: 'maintenance lead' });
    const grip = (cell.checks || []).find(k => k.id === 'grip_force');
    if (grip && grip.margin_pct !== undefined && grip.margin_pct < 15) suggestions.push({ id: 'grip_margin_rule', for: 'concept stage (house rule)', text: `For the next concept of this kind, ask for at least 15 % margin on holding force (this cell was released with ${grip.margin_pct} %).`,
      calc: `Worn foam is ${by.cup_worn.vs_fleet ?? '?'} times as frequent here as in the other cells. A thin holding force margin means slightly worn foam already loses the part.`, needs: 'application engineer' });
  }
  const touch = mine.filter(r => r.cause === 'pick_height_off').length;
  if (touch >= 1) suggestions.push({ id: 'variant_touchup', for: 'variants stage', text: 'After each released variant, run the first cycles at reduced speed with the technician present and record the touch-up of the pick height.', calc: `${touch} stop(s) on this cell came right after a program change at the pick position.`, needs: 'technician' });
  return { n: mine.length, minutes: Math.round(total), pareto, suggestions };
}
