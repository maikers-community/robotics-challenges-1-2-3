// Application service: the operations the interface (and the tests) call. All state lives in the cell record.
import { parseEnquiry, mergeFields } from './concept/parse-enquiry.mjs';
import { analyse } from './concept/solve.mjs';
import { buildCell, loadState, saveState, now } from './cell-model/cell.mjs';
import { learnRules } from './variants/learn-rules.mjs';
import { generateProgram } from './variants/generate.mjs';
import { proposeVariant, checkProgram } from './variants/propose.mjs';
import { serialise, parse } from './variants/format.mjs';
import { pickUnit } from './cell-model/checks.mjs';
import { modelStatus, missingKeys, groundField, assistEnquiry, assistNote } from './reader/local-model.mjs';

let _learned; export const learned = () => (_learned ||= learnRules());

/** assisted = values a local model read (see reader/local-model.mjs). They are checked again here, in code, against the text,
 *  and only fill what the fixed patterns left empty. */
export function enquiry(text, answers = [], assisted = {}) {
  let parsed = parseEnquiry(text);
  for (const a of answers) parsed = mergeFields(parsed, parseEnquiry(a));
  const full = [text, ...answers].join('\n'), seen = new Set();
  for (const f of Object.values(assisted || {})) { const id = JSON.stringify([f?.akey, f?.raw]); if (!f?.raw || !f.akey || seen.has(id)) continue; seen.add(id);
    const g = groundField(f.akey, f.raw, full); if (g.ok) for (const [k, v] of Object.entries(g.fields)) if (!parsed.fields[k]) parsed.fields[k] = v; }
  return { parsed, analysis: analyse(parsed) };
}
/** same, but first lets the local model (if one is running) read what the fixed patterns missed */
export async function enquiryAssisted(text, answers = []) {
  const base = enquiry(text, answers), st = await modelStatus(), missing = missingKeys(base.parsed);
  if (!st.available || !missing.length) return { ...base, assisted: {}, model: { ...st, used: false, missing } };
  try { const t0 = Date.now(), { accepted, rejected } = await assistEnquiry([text, ...answers].join('\n'), missing), r = enquiry(text, answers, accepted);
    return { ...r, assisted: accepted, model: { ...st, used: true, asked: missing, accepted: Object.keys(accepted).filter(k => r.parsed.fields[k]?.via), rejected, seconds: Math.round((Date.now() - t0) / 100) / 10 } }; }
  catch (e) { return { ...base, assisted: {}, model: { ...st, used: false, error: e.message, missing } }; }
}
/** records a fix; if the note cannot be read by the fixed lexicon, a running local model may SUGGEST a cause. A person confirms it. */
export async function resolveStopAssisted(cellId, stopId, body) {
  const r = resolveStop(cellId, stopId, body);
  if (r.needs_label) { const st = await modelStatus(); if (st.available) { try { r.suggestion = await assistNote(body.note, r.candidates); if (r.suggestion) r.suggestion.model = st.model; } catch { /* no suggestion */ } } }
  return r;
}

/** A person releases the concept. Open "decides" questions block the release unless an engineer explicitly accepts the assumptions. */
export function releaseConcept({ text, answers = [], assisted = {}, by, role = 'application engineer', accept_assumptions = false, id = 'cell-001', name = 'Palletising cell' }) {
  if (!by) throw new Error('a named person must release the concept');
  const { analysis } = enquiry(text, answers, assisted);
  if (analysis.status === 'need_input') throw new Error('cannot release: required information is missing (' + analysis.questions.map(q => q.label).join(', ') + ')');
  if (analysis.status === 'infeasible') throw new Error('cannot release: no feasible cell for this enquiry');
  if (analysis.status === 'open_questions' && !accept_assumptions) throw new Error('cannot release: open questions change the result (' + analysis.questions.filter(q => q.kind === 'decides').map(q => q.label).join(', ') + '). Ask the customer, or an engineer accepts the assumptions explicitly.');
  const cell = buildCell(analysis, analysis.result.best, { id, name, enquiry: [text, ...answers] });
  const gen = generateProgram(cell, learned());
  if (gen.open.length) throw new Error('program elements without a rule: ' + gen.open.join(', '));
  const pc = checkProgram(cell, gen.program, cell.unit.H);
  if (!pc.ok) throw new Error(`generated program has ${pc.n_failed} positions outside reach or working area (first ${pc.failed[0].id})`);
  cell.program = { version: 1, part: cell.part.id, text: serialise(gen.program), provenance: gen.provenance, position_checks: { total: pc.total, critical: pc.critical, positions: pc.positions }, released_by: by, released_at: now() };
  cell.program_versions = [{ version: 1, part: cell.part.id, text: cell.program.text, released_by: by, released_at: cell.program.released_at }];
  cell.status = 'released'; cell.released = { by, role, at: now(), accepted_assumptions: accept_assumptions ? analysis.assumptions.filter(a => a.changes_result) : [] };
  cell.events.push({ at: now(), type: 'concept_released', by, text: `Concept released by ${by} (${role})` },
    { at: now(), type: 'program_released', by, version: 1, text: `Program v1 for ${cell.part.name}: ${pc.total} positions checked for reach and working area` });
  const s = loadState(); s.cells[id] = cell; s.stops[id] ||= []; saveState(s);
  return cell;
}
export const getCell = id => { const c = loadState().cells[id]; if (!c) throw new Error('unknown cell ' + id); return c; };

export function variantProposal(cellId, variant) { return proposeVariant(getCell(cellId), variant, learned()); }

export function variantRelease(cellId, variant, { by, role = 'technician' }) {
  if (!by) throw new Error('a named technician must release the program');
  const s = loadState(), cell = s.cells[cellId]; if (!cell) throw new Error('unknown cell');
  const p = proposeVariant(cell, variant, learned());
  if (p.status !== 'proposed') throw new Error('cannot release: ' + p.blockers.map(b => b.text).join(' | '));
  cell.part = p.variant; cell.parts[p.variant.id] = p.variant; cell.unit = pickUnit(p.variant, cell.n);
  cell.pattern = p.pattern; cell.layers = p.layers; cell.per_pallet = p.pattern.length * cell.n * p.layers; cell.req.stack_height_mm = p.stack_height_mm;
  // the cell's check list follows the released program: recomputed checks replace the concept-stage ones, reach becomes the per-position result
  const pc = p.position_checks, fresh = Object.fromEntries(p.cell_checks.map(c => [c.id, c]));
  fresh.reach = { id: 'reach', label: 'Every program position inside reach and working area', formula: 'each position of the program: r_min <= |wrist - shoulder| <= reach x (1 - margin), and inside the allowed working area',
    inputs: [{ name: 'positions checked', value: pc.total, unit: '', source: 'program v' + (p.base_version + 1) }, { name: 'tightest position', value: pc.critical?.id, unit: '', source: 'computed' }, { name: 'spare at the tightest position', value: pc.critical?.slack_mm, unit: 'mm', source: 'computed' }],
    value: pc.total - pc.n_failed, limit: pc.total, unit: 'positions', ok: pc.ok, sense: '>=' };
  cell.checks = cell.checks.map(c => fresh[c.id] || c).concat(p.cell_checks.filter(c => !cell.checks.some(x => x.id === c.id)));
  const v = p.base_version + 1;
  cell.program = { version: v, part: p.variant.id, text: p.program_text, position_checks: { total: p.position_checks.total, critical: p.position_checks.critical, positions: p.position_checks.positions }, released_by: by, released_at: now(), changes: p.changes };
  cell.program_versions.push({ version: v, part: p.variant.id, text: p.program_text, released_by: by, released_at: cell.program.released_at });
  cell.events.push({ at: now(), type: 'variant_released', by, version: v, cycles_at_release: cell.counters.cycles, changed_elements: p.changes.map(c => c.element),
    changes: p.changes.map(c => ({ element: c.element, old: c.old, new: c.new, reason: c.reason })), text: `Program v${v} for ${p.variant.name} released by ${by} (${role}): ${p.changes.length} elements changed` });
  saveState(s); return { cell, proposal: p };
}

// ---------------------------------------------------------------- stops stage
import { diagnose, catalogue, rank, records, observe, dated } from './stops/diagnose.mjs';
import { readFix, weakPoints as weak } from './stops/learn.mjs';
import { readJSON } from './cell-model/data.mjs';
import { setElement, elements } from './variants/format.mjs';

/** DEMO: put the released cell into operation and load its invented six months of stop history. */
export function commission(cellId) {
  const s = loadState(), cell = s.cells[cellId]; if (!cell) throw new Error('unknown cell'); if (cell.status !== 'released') throw new Error('only a released cell can go into operation');
  if (cell.commissioned) return cell;
  const h = readJSON('stops/cell-001-history.json'), t0 = Date.now() - (h.days + 12) * 864e5;
  cell.events.forEach((e, i) => e.at = new Date(t0 + i * 3600e3).toISOString());
  cell.commissioned = { at: new Date(Date.now() - h.days * 864e5).toISOString(), demo_history: true };
  cell.events.push({ at: cell.commissioned.at, type: 'commissioned', text: `Cell in operation (demo: ${h.days} days of invented stop history loaded, ${h.stops.length} stops)` });
  cell.counters = { cycles: h.cycles, cups_cycles: h.cups_cycles };
  s.stops[cellId] = dated(h.stops).map(x => ({ ...x, cell: cellId })); cell.status = 'operating';
  saveState(s); return cell;
}
export function runCycles(cellId, n) { const s = loadState(), c = s.cells[cellId]; c.counters.cycles += n; c.counters.cups_cycles += n; saveState(s); return c.counters; }

export function reportStop(cellId, { code, step = null, signals = {}, at }) {
  const s = loadState(), cell = s.cells[cellId]; if (!cell) throw new Error('unknown cell');
  const stop = { id: `${cellId}-s${String(++s.seq).padStart(3, '0')}`, cell: cellId, at: at || now(), code, step, signals, counters: { ...cell.counters }, program_version: cell.program?.version, answers: {}, status: 'open' };
  if (catalogue().codes[code]) stop.feats = observe(cell, stop, s.stops[cellId] || []).feats;
  (s.stops[cellId] ||= []).push(stop); cell.events.push({ at: stop.at, type: 'stop', stop: stop.id, text: `Stop ${code}${step ? ' at program step ' + step : ''}` });
  saveState(s); return stopView(cellId, stop.id);
}
export function stopView(cellId, stopId) {
  const s = loadState(), cell = s.cells[cellId], stop = (s.stops[cellId] || []).find(x => x.id === stopId); if (!stop) throw new Error('unknown stop');
  return diagnose(cell, stop, s.stops[cellId], s.learned_causes);
}
export function answerCheck(cellId, stopId, checkId, answer) {
  if (!['yes', 'no'].includes(answer)) throw new Error('answer yes or no'); if (!catalogue().checks[checkId]) throw new Error('unknown check');
  const s = loadState(), stop = s.stops[cellId].find(x => x.id === stopId); if (stop.status !== 'open') throw new Error('stop is already closed');
  stop.answers[checkId] = answer; saveState(s); return stopView(cellId, stopId);
}
/** A person records what fixed it. The note is read into a cause; if it cannot be read the person picks one or names a new one. */
export function resolveStop(cellId, stopId, { note, by, role = 'operator', minutes = null, cause = null, new_cause = null }) {
  if (!by) throw new Error('a named person records the fix'); if (!note || !note.trim()) throw new Error('write what was done');
  const s = loadState(), cell = s.cells[cellId], hist = s.stops[cellId], stop = hist.find(x => x.id === stopId); if (!stop || stop.status !== 'open') throw new Error('no open stop ' + stopId);
  const cat = catalogue(), read = readFix(stop, note, s.learned_causes);
  const view = () => { const { recs } = records(hist, s.learned_causes); return cat.codes[stop.code] ? rank(stop.code, stop.feats || {}, recs, s.learned_causes, cellId) : []; };
  const before = view();
  const close = extra => { Object.assign(stop, { note, by, role, minutes: minutes ?? Math.round((Date.now() - new Date(stop.at).getTime()) / 6000) / 10, status: 'resolved', checks: stop.answers, resolved_at: now() }, extra); };
  if (read.unsafe) {
    close({ unsafe_note: true, cause: null });
    cell.events.push({ at: now(), type: 'safety_review', stop: stop.id, text: `Fix note of ${stop.id} describes defeating a safety function. Not learned. The cell needs a safety inspection before it runs again.` });
    cell.safety_hold = { since: now(), stop: stop.id, note }; saveState(s);
    return { learned: false, unsafe: true, message: 'This note describes bridging or bypassing a safety device. It is recorded, not learned as a fix, and the cell is marked for a safety inspection by a technician before restart.', before, after: before };
  }
  let c = read.cause, source = 'note';
  if (cause) { if (!read.candidates.some(k => k.id === cause)) throw new Error('cause does not belong to this error code'); c = cause; source = 'picked'; }
  if (!c && new_cause?.label) {
    const id = 'learned_' + new_cause.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30);
    s.learned_causes[id] = { id, label: new_cause.label, code: stop.code, keywords: [new_cause.keyword || new_cause.label].filter(Boolean), action: 'tech', component: new_cause.component || 'not yet assigned', by, at: now() };
    c = id; source = 'new';
  }
  if (!c) return { learned: false, needs_label: true, message: 'The note could not be matched to a known cause. Pick one, or name a new cause.', candidates: read.candidates.map(k => ({ id: k.id, label: k.label })), before, after: before };
  close({ cause: c, cause_source: source, matched: read.matched });
  const act = cat.actions[cat.causes[c]?.action]; if (act?.resets) cell.counters[act.resets] = 0;
  cell.events.push({ at: now(), type: 'stop_resolved', stop: stop.id, by, text: `${stop.code} resolved by ${by}: ${note}` });
  saveState(s);
  return { learned: true, cause: c, label: (cat.causes[c] || s.learned_causes[c]).label, source, matched: read.matched, before, after: view(), new_cause_note: source === 'new' ? 'New causes go to the technician until someone with authority assigns a permitted operator action.' : null };
}
export function weakPoints(cellId) { const s = loadState(); return weak(s.cells[cellId], s.stops[cellId] || [], s.learned_causes); }
export function stopHistory(cellId) { const s = loadState(); return (s.stops[cellId] || []).slice().reverse(); }

/** Technician corrects one taught value after a variant (e.g. pick height). Checked like any other position; kept as taught deviation for later variants. */
/** Names and current values of the taught values in the released program, for the touch-up form. */
export function programElements(cellId) { const c = loadState().cells[cellId]; return c?.program?.text ? elements(parse(c.program.text)) : {}; }

export function touchUp(cellId, element, value, { by, reason = '' }) {
  if (!by) throw new Error('a named technician records the touch-up');
  const s = loadState(), cell = s.cells[cellId], prog = parse(cell.program.text), old = elements(prog)[element];
  if (old === undefined) throw new Error('unknown program element ' + element);
  setElement(prog, element, value); prog.version = cell.program.version + 1;
  const pc = checkProgram(cell, prog, cell.unit.H);
  if (!pc.ok) throw new Error(`touch-up refused: ${pc.n_failed} positions would be outside reach or working area (first ${pc.failed[0].id})`);
  const text = serialise(prog);
  cell.program = { ...cell.program, version: prog.version, text, position_checks: { total: pc.total, critical: pc.critical, positions: pc.positions }, released_by: by, released_at: now() };
  cell.program_versions.push({ version: prog.version, part: cell.program.part, text, released_by: by, released_at: now() });
  cell.events.push({ at: now(), type: 'program_touchup', by, version: prog.version, cycles_at_release: cell.counters.cycles, changed_elements: [element], changes: [{ element, old, new: value, reason }], text: `Touch-up by ${by}: ${element} ${old} to ${value}. ${reason}` });
  saveState(s); return { element, old, new: value, version: prog.version, checked: pc.total };
}
