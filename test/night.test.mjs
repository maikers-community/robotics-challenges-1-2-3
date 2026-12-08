// The night-shift replay: scheduled watch, with/without comparison and the error rate, on the recorded stop history.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { freshState } from './helpers.mjs'; freshState('night');
const { replayNights, morningReport, minuteOfNight, clock, INTERVALS, SHIFT_MIN } = await import('../night/shift.mjs');
const J = f => JSON.parse(fs.readFileSync(new URL('../data/stops/' + f, import.meta.url), 'utf8'));
const r = replayNights({ intervalMin: 30 });

test('every recorded stop with a known cause is replayed, and the outcomes add up', () => {
  const truth = J('truth.json').truth, all = J('cell-001-history.json').stops;
  assert.equal(r.stops, all.filter(h => truth[h.id]).length);
  assert.equal(r.stops + r.not_scored, all.length);
  assert.equal(Object.values(r.outcome).reduce((a, b) => a + b, 0), r.stops);
});
test('the replay is the same on every run', () => {
  assert.deepEqual(replayNights({ intervalMin: 30 }).rows, r.rows);
  assert.ok(minuteOfNight('cell-001-h0001') >= 0 && minuteOfNight('cell-001-h0001') < SHIFT_MIN);
  assert.equal(clock(0), '22:00'); assert.equal(clock(300), '03:00'); assert.equal(clock(480), '06:00');
});
test('each stop is diagnosed only from the stops before it', () => {
  r.rows.forEach((row, i) => assert.ok(row.history_before >= i, row.id));
  assert.equal(r.rows[0].history_before, 0);
});
test('a stop is found at the next watch tick, never before it happened and never after the interval', () => {
  const mins = t => { const [h, m] = t.split(':').map(Number); return (h * 60 + m - 22 * 60 + 1440) % 1440; };
  for (const interval of INTERVALS) for (const row of replayNights({ intervalMin: interval }).rows) {
    const wait = (mins(row.found_at) - mins(row.at) + 1440) % 1440;
    assert.ok(wait >= 0 && wait <= interval, `${row.id}: found ${wait} min after the stop at interval ${interval}`);
  }
});
test('the solution never makes a night longer, and only a correct fix shortens it', () => {
  for (const row of r.rows) {
    assert.ok(row.down_with_min <= row.down_without_min, row.id);
    if (row.outcome !== 'fixed') assert.equal(row.down_with_min, row.down_without_min, `${row.id}: time saved without a fix`);
  }
});
test('technician-only codes are never worked by the operator; a wrong fix is counted, not hidden', () => {
  const cat = J('catalogue.json');
  for (const row of r.rows) {
    if (cat.codes[row.code].technician_only) { assert.equal(row.outcome, 'handover_right', row.id); assert.ok(row.steps.every(s => s.do === 'handover'), row.id); }
    for (const s of row.steps) if (s.do === 'fix') { assert.ok(cat.actions[s.action], 'fix outside the permitted catalogue'); assert.equal(cat.actions[s.action].role, 'operator'); }
    if (row.outcome === 'wrong_fix') assert.notEqual(row.steps.at(-1).cause, row.true_cause);
    if (row.outcome === 'fixed') assert.equal(row.steps.at(-1).cause, row.true_cause);
  }
  assert.equal(r.outcome.wrong_fix, r.rows.filter(x => x.outcome === 'wrong_fix').length);
});
test('quality floor on the invented history: most stops fixed, true cause nearly always in the first three, errors reported', () => {
  console.log(`   night replay: ${r.outcome.fixed_by_operator}/${r.stops} fixed, ${r.outcome.handed_to_technician_rightly} handed over, ${r.outcome.wrong_fix} wrong fixes (${r.error_rate.wrong_fix_pct_of_fixes} %), downtime ${r.downtime_min.without} -> ${r.downtime_min.with} min`);
  assert.ok(r.outcome.fixed_by_operator / r.stops >= 0.6);
  assert.ok(r.error_rate.true_cause_outside_top3_pct <= 10);
  assert.ok(r.error_rate.wrong_fix_pct_of_fixes <= 20);
  assert.equal(r.outcome.handed_to_technician_avoidably, 0);
  assert.ok(r.downtime_min.with < r.downtime_min.without);
  assert.ok(r.assumptions.length >= 4, 'the report says what it assumes');
});
test('a shorter watch interval never leaves more downtime; other intervals are refused', () => {
  const [a, b, c] = morningReport().map(x => x.downtime_min.with);
  assert.ok(a <= b && b <= c);
  assert.throws(() => replayNights({ intervalMin: 7 }), /watch interval/);
});
