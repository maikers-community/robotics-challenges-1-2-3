// Night-shift replay: what the stop engine would have done, stop by stop, measured against the recorded outcome.
//
// Every recorded stop of the cell is replayed in the order it happened. For each one the engine sees only the stops
// that came before it, exactly as it would have on that night. A watch job looks at the cell every `intervalMin`
// minutes; when it finds a stop it runs the same `diagnose()` the Stop screen uses and gives the night operator
// the ordered steps. The replay then compares two versions of the same night:
//
//   without: the operator has an error code and a manual, the hotline answers in the morning, the cell stands until 06:00
//   with:    the stop is found at the next watch tick and worked through with the computed steps
//
// The engine never restarts anything by itself here. In this cell every fix needs hands or a look at the station,
// so what runs without a person is detection, diagnosis and the instruction; the restart is the operator's acknowledge.
//
// What is assumed (and invented), so the numbers can be read correctly:
//   - the time of night of each stop is derived from its id, spread over 22:00 to 06:00;
//   - when the engine asks for a check that the record has no answer for, the operator is assumed to see what is
//     usual for the true cause (catalogue value at or above 50 % means "yes");
//   - a wrong fix costs its time and the cell then waits for the morning (the cautious reading);
//   - `data/stops/truth.json` is used only here, to score the result. No decision reads it.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJSON } from '../cell-model/data.mjs';
import { diagnose, catalogue, dated } from '../stops/diagnose.mjs';

export const SHIFT_MIN = 480;            // 22:00 to 06:00
export const INTERVALS = [15, 30, 60];   // watch intervals the brief names
const SECURE_MIN = 2;                    // stop-and-secure plus leave-and-restore around work inside the fence
const MAX_ROUNDS = 8;

/** minute of the shift (0 = 22:00) at which a stop is placed; a fixed function of its id, so every run is the same */
export function minuteOfNight(id) {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h % SHIFT_MIN;
}
export const clock = m => {
  const t = (22 * 60 + Math.round(m)) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/** what the operator reports for a check: the recorded answer if there is one, else what is usual for the true cause */
function answerFor(checkId, record, trueCause) {
  if (record.checks?.[checkId]) return record.checks[checkId];
  const ck = catalogue().checks[checkId];
  return (ck.p_yes[trueCause] ?? ck.p_default) >= 0.5 ? 'yes' : 'no';
}

/** one stop, worked through with the engine's own steps until it is fixed, handed over, or the engine is wrong */
export function replayStop(cell, record, earlier, trueCause) {
  const cat = catalogue();
  const stop = { ...record, answers: {}, tried: [], status: 'open' };
  const trail = [];
  let minutes = 0, firstTop = null, firstTop3 = null, enteredCell = false;
  const truthNeedsTechnician = cat.codes[record.code].technician_only || (cat.causes[trueCause]?.action ?? 'tech') === 'tech';

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const view = diagnose(cell, stop, earlier, {});
    if (round === 0) { firstTop = view.ranked[0]?.id ?? null; firstTop3 = view.ranked.slice(0, 3).map(c => c.id); }
    const inside = view.steps.some(s => s.access === 'inside_secured');
    // counted by the replay itself, apart from the guard in stops/safety.mjs: work inside always follows stop-and-secure
    if (inside && view.steps.findIndex(s => s.id === 'secure') > view.steps.findIndex(s => s.access === 'inside_secured')) throw new Error('step inside the cell before stop-and-secure: ' + record.id);

    if (view.decision.kind === 'technician') {
      trail.push({ do: 'handover', to: view.handover.to, why: view.decision.reasons[0] });
      return { outcome: truthNeedsTechnician ? 'handover_right' : 'handover_avoidable', minutes, trail, firstTop, firstTop3, enteredCell };
    }
    if (view.decision.kind === 'check') {
      const check = view.checks[0], answer = answerFor(check.id, record, trueCause);
      minutes += check.min + (check.access === 'inside_secured' ? SECURE_MIN : 0);
      enteredCell ||= check.access === 'inside_secured';
      stop.answers = { ...stop.answers, [check.id]: answer };
      trail.push({ do: 'check', id: check.id, access: check.access, answer });
      continue;
    }
    // decision 'fix'
    const action = cat.actions[view.fix.action];
    minutes += action.min + cat.actions.act_reset.min + (action.access === 'inside_secured' ? SECURE_MIN : 0);
    enteredCell ||= action.access === 'inside_secured';
    trail.push({ do: 'fix', cause: view.fix.cause, action: view.fix.action, access: action.access, p: view.fix.p });
    if (view.fix.cause === trueCause) return { outcome: 'fixed', minutes, trail, firstTop, firstTop3, enteredCell };
    if (view.fix.tried_first) { stop.tried.push(view.fix.cause); continue; }   // the quick try from outside did not hold; go on
    return { outcome: 'wrong_fix', minutes, trail, firstTop, firstTop3, enteredCell };
  }
  return { outcome: 'not_settled', minutes, trail, firstTop, firstTop3, enteredCell };
}

/** the whole recorded history of one cell replayed as night stops, with and without the watch job */
export function replayNights({ cellId = 'cell-001', intervalMin = 30 } = {}) {
  if (!INTERVALS.includes(intervalMin)) throw new Error(`watch interval must be one of ${INTERVALS.join(', ')} minutes`);
  const file = readJSON(`stops/${cellId}-history.json`), truth = readJSON('stops/truth.json').truth;
  const history = dated(file.stops).sort((a, b) => a.at.localeCompare(b.at));
  const cell = { id: cellId, events: [], counters: { cycles: 0, cups_cycles: 0 }, program: null };
  const rows = [], notScored = [];

  history.forEach((record, i) => {
    const trueCause = truth[record.id];
    if (!trueCause) { notScored.push(record.id); return; }           // fix note unreadable even for the generator
    const at = minuteOfNight(record.id), left = SHIFT_MIN - at;
    const found = Math.min(left, Math.ceil((at + 0.001) / intervalMin) * intervalMin - at);
    const r = replayStop(cell, record, history.slice(0, i), trueCause);
    const down = r.outcome === 'fixed' ? Math.min(left, found + r.minutes) : left;
    rows.push({
      id: record.id, code: record.code, at: clock(at), found_at: clock(at + found), true_cause: trueCause,
      history_before: i, outcome: r.outcome, first_guess: r.firstTop, first_guess_right: r.firstTop === trueCause,
      in_top3: r.firstTop3.includes(trueCause), steps: r.trail, work_min: round1(r.minutes), entered_cell: r.enteredCell,
      down_without_min: left, down_with_min: round1(down),
    });
  });

  const n = rows.length, count = f => rows.filter(f).length, sum = k => round1(rows.reduce((a, r) => a + r[k], 0));
  const fixesTried = count(r => r.outcome === 'fixed' || r.outcome === 'wrong_fix');
  const pct = (a, b) => b ? Math.round(1000 * a / b) / 10 : null;
  return {
    cell: cellId, interval_min: intervalMin, stops: n, not_scored: notScored.length,
    outcome: {
      fixed_by_operator: count(r => r.outcome === 'fixed'),
      handed_to_technician_rightly: count(r => r.outcome === 'handover_right'),
      handed_to_technician_avoidably: count(r => r.outcome === 'handover_avoidable'),
      wrong_fix: count(r => r.outcome === 'wrong_fix'),
      not_settled: count(r => r.outcome === 'not_settled'),
    },
    error_rate: {
      wrong_fix_pct_of_fixes: pct(count(r => r.outcome === 'wrong_fix'), fixesTried),
      first_guess_wrong_pct: pct(count(r => !r.first_guess_right), n),
      true_cause_outside_top3_pct: pct(count(r => !r.in_top3), n),
      avoidable_handover_pct: pct(count(r => r.outcome === 'handover_avoidable'), n),
    },
    downtime_min: { without: sum('down_without_min'), with: sum('down_with_min'), saved_pct: pct(sum('down_without_min') - sum('down_with_min'), sum('down_without_min')) },
    assumptions: [
      'Invented history of an invented cell; this measures the engine against its own generator, not against a real plant.',
      'Without: the cell stands from the stop until 06:00. With: found at the next watch tick, then worked with the computed steps.',
      'Time of night comes from the stop id. A wrong fix or a handover leaves the cell standing until 06:00.',
      'A check the record has no answer for is answered with what is usual for the true cause.',
      'Records of the other cells are used with their full history (not cut off at the night being replayed).',
    ],
    rows,
  };
}
const round1 = v => Math.round(v * 10) / 10;

/** the morning comparison for the head of production, for each watch interval */
export function morningReport(cellId = 'cell-001') {
  return INTERVALS.map(intervalMin => { const { rows, ...summary } = replayNights({ cellId, intervalMin }); return summary; });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const interval = Number(process.argv[2]) || 30, r = replayNights({ intervalMin: interval });
  console.log(`Night replay, ${r.cell}, watch every ${r.interval_min} min: ${r.stops} recorded stops (${r.not_scored} not scored)\n`);
  for (const x of r.rows) console.log(`${x.at}  ${x.code}  ${x.outcome.padEnd(18)} ${String(x.down_without_min).padStart(4)} -> ${String(x.down_with_min).padStart(5)} min   ${x.true_cause}${x.first_guess_right ? '' : `  (first guess: ${x.first_guess})`}`);
  console.log('\nOutcome   ', r.outcome); console.log('Error rate', r.error_rate); console.log('Downtime  ', r.downtime_min);
  console.log('\nRead with these assumptions:'); for (const a of r.assumptions) console.log(' - ' + a);
}
