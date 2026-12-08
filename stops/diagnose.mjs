// Stop diagnosis: computed, not generated.
//  - causes are ranked by a naive Bayes model over the recorded stops (this cell first, the fleet with less weight,
//    the catalogue as a weak starting point), using what the cell itself reports at the moment of the stop;
//  - checks are ordered by access class first (panel, look from outside, inside after stop-and-secure), then by
//    how much the answer is expected to narrow the causes per minute; checks that would not change the picture are skipped;
//  - every answer updates the ranking; the fix comes from the whitelisted action catalogue or goes to a technician.
import { readJSON } from '../cell-model/data.mjs';
import { STEP_ROLE, STEP_PHASE } from '../variants/format.mjs';
import { readNote } from './notes.mjs';
import { lintCatalogue, buildSteps, assertSafe, NEVER } from './safety.mjs';

let _cat; export function catalogue() { if (!_cat) { _cat = readJSON('stops/catalogue.json'); lintCatalogue(_cat); } return _cat; }
export const dated = (stops, ref = Date.now()) => stops.map(h => h.at ? h : { ...h, at: new Date(ref - h.days_ago * 864e5).toISOString() });
let _fleet; export const fleetHistory = () => { if (!_fleet) { try { _fleet = readJSON('stops/fleet-history.json').stops; } catch { _fleet = []; } } return dated(_fleet); };

const FEATS = {
  vac: { values: ['none', 'weak', 'almost'], codes: ['E-101', 'E-102'], label: v => ({ none: 'no vacuum built up at all', weak: 'vacuum built up but too weak', almost: 'vacuum almost at the switch point' })[v] },
  air: { values: ['low', 'ok'], codes: ['E-101', 'E-102', 'E-103'], label: v => v === 'low' ? 'compressed air below 5 bar' : 'compressed air normal' },
  cups: { values: ['old', 'fresh'], codes: ['E-101', 'E-102'], label: v => v === 'old' ? 'sealing foam past its usual life' : 'sealing foam recently changed' },
  prog_change: { values: ['yes', 'no'], codes: ['E-101', 'E-102', 'E-103', 'E-401'], label: v => v === 'yes' ? 'program changed shortly before, at this place in the cycle' : 'no recent program change at this place' },
  repeat: { values: ['yes', 'no'], codes: null, label: v => v === 'yes' ? 'same stop already within the last hour' : 'first stop of this kind in the last hour' },
};
const PHASE_ELEMENTS = { pick: ['pick.', 'pick_above.', 'param.speed_pick', 'param.vac_timeout'], transit: ['clear.', 'pick_above.', 'param.speed_travel'], place: ['place.', 'place_above.', 'pattern.', 'param.speed_place'] };

/** what the cell reports at the moment of the stop, turned into the observations the model uses */
export function observe(cell, stop, cellHistory) {
  const P = catalogue().params, f = {}, facts = [], code = stop.code, on = k => !FEATS[k].codes || FEATS[k].codes.includes(code);
  const sg = stop.signals || {};
  if (on('vac') && sg.vacuum_kpa !== undefined) { const t = P.vacuum_switch_kpa; f.vac = sg.vacuum_kpa < 0.25 * t ? 'none' : sg.vacuum_kpa < 0.9 * t ? 'weak' : 'almost'; facts.push({ feat: 'vac', text: `Vacuum ${sg.vacuum_kpa} kPa, switch point ${t} kPa: ${FEATS.vac.label(f.vac)}`, source: 'signal vacuum_kpa' }); }
  if (on('air') && sg.air_bar !== undefined) { f.air = sg.air_bar < 5 ? 'low' : 'ok'; facts.push({ feat: 'air', text: `Compressed air ${sg.air_bar} bar: ${f.air === 'low' ? 'too low (needs 5 bar)' : 'normal'}`, source: 'signal air_bar' }); }
  const cups = stop.counters?.cups_cycles;
  if (on('cups') && cups !== undefined) { f.cups = cups > P.cup_old_cycles ? 'old' : 'fresh'; facts.push({ feat: 'cups', text: `Sealing foam has ${cups.toLocaleString('en')} cycles (usual life about ${P.cup_old_cycles.toLocaleString('en')})`, source: 'cycle counter' }); }
  let change = null;
  if (on('prog_change') && stop.step) {
    const phase = STEP_PHASE[stop.step], pre = PHASE_ELEMENTS[phase] || [];
    const ev = [...(cell.events || [])].reverse().find(e => e.type === 'variant_released' || e.type === 'program_touchup');
    const since = ev ? (stop.counters?.cycles ?? cell.counters.cycles) - ev.cycles_at_release : null;
    const hit = ev && since >= 0 && since <= P.recent_program_change_cycles ? (ev.changes || []).filter(c => pre.some(p => c.element.startsWith(p))) : [];
    f.prog_change = hit.length ? 'yes' : 'no';
    if (hit.length) { change = { version: ev.version, by: ev.by, at: ev.at, cycles_ago: since, elements: hit }; facts.push({ feat: 'prog_change', text: `Program v${ev.version} was released ${since} cycles ago and changed ${hit.map(c => `${c.element} (${c.old} to ${c.new})`).join(', ')}: exactly the part of the cycle where the cell stopped`, source: 'cell record, program history' }); }
  }
  const t0 = new Date(stop.at).getTime(), w = P.repeat_window_min * 60000;
  const rep = cellHistory.filter(h => h.id !== stop.id && h.code === code && t0 - new Date(h.at).getTime() >= 0 && t0 - new Date(h.at).getTime() <= w).length;
  f.repeat = rep >= 1 ? 'yes' : 'no';
  if (rep) facts.push({ feat: 'repeat', text: `${rep} earlier stop${rep > 1 ? 's' : ''} with this code in the last ${P.repeat_window_min} minutes`, source: 'stop history' });
  return { feats: f, facts, repeats: rep, change };
}

/** history records with a cause label read from the fix note; unsafe or unreadable notes are not learned from */
export function records(cellHistory, learnedCauses = {}, exceptId) {
  const cat = catalogue(), out = [], skipped = { unsafe: 0, unread: 0 }, now = Date.now();
  const lex = {}; for (const l of Object.values(learnedCauses)) lex[l.id] = l.keywords || [];
  const add = (h, w) => {
    if (h.id === exceptId || h.status === 'open' || !cat.codes[h.code]) return;
    const cands = [...cat.codes[h.code].causes, ...Object.values(learnedCauses).filter(l => l.code === h.code).map(l => l.id)];
    const r = h.cause && !h.unsafe_note ? { cause: h.cause, unsafe: false } : readNote(h.note, cands, lex);
    if (r.unsafe || h.unsafe_note) { skipped.unsafe++; return; }
    if (!r.cause) { skipped.unread++; return; }
    out.push({ code: h.code, cause: r.cause, feats: h.feats || {}, checks: h.checks || {}, w, cell: h.cell, at: h.at, note: h.note, minutes: h.minutes, counters: h.counters });
  };
  for (const h of cellHistory) add(h, (now - new Date(h.at).getTime()) > 180 * 864e5 ? 0.5 : 1);
  for (const h of fleetHistory()) add(h, cat.params.fleet_weight);
  return { recs: out, skipped };
}

const norm = o => { const s = Object.values(o).reduce((a, b) => a + b, 0) || 1; const r = {}; for (const k in o) r[k] = o[k] / s; return r; };
const H = p => -Object.values(p).reduce((a, v) => a + (v > 0 ? v * Math.log2(v) : 0), 0);
const r3 = v => Math.round(v * 1000) / 1000;

export function causeInfo(id, learnedCauses = {}) { const c = catalogue().causes[id] || learnedCauses[id]; return c ? { id, ...c } : { id, label: id, action: 'tech', component: 'unknown' }; }

export function rank(code, feats, recs, learnedCauses = {}, cellId) {
  const cat = catalogue(), cands = [...cat.codes[code].causes, ...Object.values(learnedCauses).filter(l => l.code === code).map(l => l.id)];
  const sum = (f) => recs.reduce((a, r) => a + (f(r) ? r.w : 0), 0);
  const count = {}, prior = {};
  for (const c of cands) { count[c] = { here: recs.filter(r => r.code === code && r.cause === c && r.cell === cellId).length, fleet: recs.filter(r => r.code === code && r.cause === c && r.cell !== cellId).length }; prior[c] = sum(r => r.code === code && r.cause === c) + 1; }
  const pr = norm(prior), post = { ...pr }, factors = {}; for (const c of cands) factors[c] = [];
  for (const [k, v] of Object.entries(feats)) {
    if (!FEATS[k]) continue; const V = FEATS[k].values.length, like = {};
    for (const c of cands) like[c] = (sum(r => r.cause === c && r.feats[k] === v) + 1) / (sum(r => r.cause === c && r.feats[k] !== undefined) + V);
    const avg = cands.reduce((a, c) => a + pr[c] * like[c], 0);
    for (const c of cands) { post[c] *= like[c]; const fac = like[c] / avg; if (fac > 1.25 || fac < 0.8) factors[c].push({ feat: k, value: v, text: FEATS[k].label(v), factor: Math.round(fac * 100) / 100 }); }
  }
  const p = norm(post);
  return cands.map(c => ({ ...causeInfo(c, learnedCauses), p: r3(p[c]), prior: r3(pr[c]), seen_here: count[c].here, seen_fleet: count[c].fleet, factors: factors[c].sort((a, b) => Math.abs(Math.log(b.factor)) - Math.abs(Math.log(a.factor))) })).sort((a, b) => b.p - a.p);
}

/** how often each check was positive for each cause: catalogue starting value, moved by recorded answers */
export function checkModel(recs) {
  const cat = catalogue(), m = {};
  for (const [id, ck] of Object.entries(cat.checks)) {
    m[id] = { default: ck.p_default, p: {}, n: {} };
    const causes = new Set([...Object.keys(ck.p_yes), ...recs.filter(r => r.checks[id]).map(r => r.cause)]);
    for (const c of causes) { const rs = recs.filter(r => r.cause === c && r.checks[id]); const yes = rs.filter(r => r.checks[id] === 'yes').length, p0 = ck.p_yes[c] ?? ck.p_default; m[id].p[c] = (p0 * 4 + yes) / (4 + rs.length); m[id].n[c] = rs.length; }
  }
  return m;
}
const pYes = (model, id, cause) => model[id].p[cause] ?? model[id].default;
export function applyAnswer(ranked, model, id, answer) {
  const o = {}; for (const c of ranked) { const q = pYes(model, id, c.id); o[c.id] = c.p * (answer === 'yes' ? q : 1 - q); }
  const p = norm(o); return ranked.map(c => ({ ...c, p: r3(p[c.id]) })).sort((a, b) => b.p - a.p);
}
const TIER = { panel: 0, outside: 1, inside_secured: 2 };
export function planChecks(code, ranked, model, answered = {}) {
  const cat = catalogue(), dist = Object.fromEntries(ranked.map(c => [c.id, c.p])), h0 = H(dist), list = [], skipped = [];
  for (const [id, ck] of Object.entries(cat.checks)) {
    if (!ck.codes.includes(code) || answered[id]) continue;
    const py = ranked.reduce((a, c) => a + c.p * pYes(model, id, c.id), 0);
    const hy = H(Object.fromEntries(applyAnswer(ranked, model, id, 'yes').map(c => [c.id, c.p]))), hn = H(Object.fromEntries(applyAnswer(ranked, model, id, 'no').map(c => [c.id, c.p])));
    const gain = Math.max(0, h0 - py * hy - (1 - py) * hn);
    const points = Object.entries(model[id].p).filter(([c]) => dist[c] !== undefined).sort((a, b) => b[1] - a[1])[0]?.[0];
    const item = { id, kind: 'check', text: ck.text, access: ck.access, min: ck.min, gain_bits: r3(gain), gain_per_min: r3(gain / ck.min), p_yes: r3(py), points_to: points, tier: TIER[ck.access] };
    (gain < cat.params.min_gain_bits ? skipped : list).push(item);
  }
  list.sort((a, b) => a.tier - b.tier || b.gain_per_min - a.gain_per_min);
  const decisive = [...list].sort((a, b) => b.gain_bits - a.gain_bits)[0];
  if (decisive) decisive.decisive = true;
  return { checks: list, skipped: skipped.map(s => ({ ...s, why: 'the answer would hardly change the ranking right now' })), entropy_bits: r3(h0) };
}

/** full picture for one stop */
export function diagnose(cell, stop, cellHistory, learnedCauses = {}) {
  const cat = catalogue(), code = cat.codes[stop.code];
  if (!code) return { stop, unknown_code: true, decision: { kind: 'technician', reasons: [`Error code ${stop.code} is not in the catalogue of this cell.`] }, ranked: [], initial: [], answered: {}, checks: [], skipped_checks: [], feats: {}, fix: null, basis: null, facts: [], never: NEVER,
    steps: [{ id: 'hold', kind: 'safety', text: 'Leave the cell stopped and the door closed. Do not acknowledge the fault again.' }, { id: 'call', kind: 'safety', text: 'Call the technician and pass on the handover below.' }],
    handover: { to: 'technician', reasons: [`Error code ${stop.code} is not in the catalogue of this cell.`], stop: { code: stop.code, at: stop.at, step: stop.step || null }, readings: [], checks_done: [], likely: [], program_change: null, recent: [] } };
  const obs = stop.feats ? { ...observe(cell, stop, cellHistory), feats: stop.feats } : observe(cell, stop, cellHistory);
  const { recs, skipped } = records(cellHistory, learnedCauses, stop.id);
  const model = checkModel(recs);
  const initial = rank(stop.code, obs.feats, recs, learnedCauses, cell.id);
  let ranked = initial; const answered = stop.answers || {};
  for (const [id, a] of Object.entries(answered)) if (cat.checks[id]) ranked = applyAnswer(ranked, model, id, a);
  const plan = planChecks(stop.code, ranked, model, answered);
  const opChecks = plan.checks, top = ranked[0], P = cat.params, reasons = [];
  const action = top.action !== 'tech' ? cat.actions[top.action] : null;
  let kind;
  if (code.technician_only) { kind = 'technician'; reasons.push(`${stop.code} (${code.text}) is reserved for a technician on this cell. Do not acknowledge and do not restart.`); }
  else if (obs.repeats >= P.escalate_repeats) { kind = 'technician'; reasons.push(`This is stop number ${obs.repeats + 1} with ${stop.code} within ${P.repeat_window_min} minutes. Acknowledging again will not remove the cause.`); }
  else if (obs.change && top.component === 'program' && top.p >= 0.4 && !opChecks.some(c => c.tier < 2)) { kind = 'technician'; reasons.push(`The cell stopped at the place the last program change touched (v${obs.change.version}, ${obs.change.cycles_ago} cycles ago), and the checks from outside found nothing else. Program positions are technician work.`); }
  else if ((top.p >= 0.6 || !opChecks.length) && (!action || action.role !== 'operator')) { kind = 'technician'; reasons.push(`Most likely cause "${top.label}" (${Math.round(top.p * 100)} %) cannot be fixed with operator rights.`); }
  else if (!opChecks.length && top.p < 0.5) { kind = 'technician'; reasons.push(`All operator checks are done and no cause is above 50 % (best: "${top.label}" ${Math.round(top.p * 100)} %).`); }
  else if (top.p >= P.confident || !opChecks.length) kind = 'fix';
  else kind = 'check';
  const mk = (id, a) => ({ id, kind: 'action', text: a.text, access: a.access, role: a.role, min: a.min });
  let steps = [], fix = null;
  // quick and safe first also for the fix: a plausible cause that the operator can remove without opening the cell is tried
  // before anything that needs the cell opened or a technician
  const outsideFirst = kind === 'technician' && (code.technician_only || obs.repeats >= P.escalate_repeats) ? null : ranked.find(c => c !== top && c.p >= 0.3 && cat.actions[c.action]?.role === 'operator' && cat.actions[c.action].access !== 'inside_secured' && (!action || action.access === 'inside_secured') && !stop.tried?.includes(c.id));
  if (outsideFirst) { kind = 'fix'; reasons.length = 0; fix = { cause: outsideFirst.id, label: outsideFirst.label, p: outsideFirst.p, action: outsideFirst.action, tried_first: true, note: `Not the most likely cause (${Math.round(outsideFirst.p * 100)} % against ${Math.round(top.p * 100)} % for "${top.label}"), but it can be put right from outside the cell, so it comes first. If the stop returns, report it again.` };
    steps = buildSteps([mk(outsideFirst.action, cat.actions[outsideFirst.action]), mk('act_reset', cat.actions.act_reset)]); }
  if (kind === 'check') steps = buildSteps(opChecks);
  if (kind === 'fix' && !fix) { fix = { cause: top.id, label: top.label, p: top.p, action: top.action }; steps = buildSteps([mk(top.action, action), mk('act_reset', cat.actions.act_reset)]); }
  if (kind === 'technician') steps = [{ id: 'hold', kind: 'safety', text: 'Leave the cell stopped and the door closed. Do not acknowledge the fault again.' }, { id: 'call', kind: 'safety', text: 'Call the technician and pass on the handover below.' }];
  assertSafe(steps, 'operator');
  const role = STEP_ROLE[stop.step];
  const handover = kind !== 'technician' ? null : {
    to: ['safety'].includes(top.component) ? 'technician (safety functions)' : 'technician', reasons,
    stop: { code: stop.code, text: code.text, at: stop.at, step: stop.step || null, step_role: role || null, program_version: stop.program_version ?? cell.program?.version },
    readings: obs.facts.map(f => f.text), checks_done: Object.entries(answered).map(([id, a]) => ({ check: cat.checks[id]?.text || id, answer: a })),
    likely: ranked.slice(0, 3).map(c => ({ label: c.label, p: c.p, component: c.component })), program_change: obs.change,
    recent: cellHistory.filter(h => h.code === stop.code && h.id !== stop.id && h.note).slice(-4).map(h => ({ at: h.at, note: h.note, by: h.by })),
  };
  return { stop: { ...stop, text: code.text, step_role: role, phase: STEP_PHASE[stop.step] }, feats: obs.feats, facts: obs.facts, change: obs.change, repeats: obs.repeats,
    ranked, initial, answered, checks: opChecks, skipped_checks: plan.skipped, entropy_bits: plan.entropy_bits, decision: { kind, reasons }, fix, steps, handover, never: NEVER,
    basis: { records_used: recs.length, here: recs.filter(r => r.cell === cell.id).length, fleet: recs.filter(r => r.cell !== cell.id).length, notes_not_read: skipped.unread, notes_quarantined: skipped.unsafe } };
}
