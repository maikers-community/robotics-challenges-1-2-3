// Optimus interface. Shows what the engine computed; computes nothing itself.
import { CellDrawing } from './draw.js';
import { CellScene } from './scene3d.js';
import { TrimScene } from './trim3d.js';
import { stateAt, OBJECTS } from './factory-sim.js';
import { makeChallenges } from './challenges.js';
import { makeEnquiry } from './enquiry.js';
const $ = s => document.querySelector(s);
const h = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) { if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k === 'value') e.value = v; else e.setAttribute(k, v === true ? '' : v); }
  for (const k of kids.flat(9)) if (k != null && k !== false) e.append(k); return e; };
const api = async (path, body) => { const r = await fetch(path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }); const j = await r.json(); if (!r.ok || j.error) throw new Error(j.error || r.statusText); return j; };
const toast = m => { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 5200); };
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };
const num = (v, d = 1) => typeof v === 'number' ? (Math.round(v * 10 ** d) / 10 ** d).toLocaleString('en') : v;
const eur = v => Math.round(v / 1000) + ' k€';
const tag = (t, cls = '') => h('span', { class: 'tag ' + cls }, t);
const srcTag = s => tag(s, /customer/.test(s) ? 'customer' : /invent|estimate/.test(s) ? 'warn' : /datasheet/.test(s) ? 'cy' : '');
const val = v => Array.isArray(v) ? v.join(' x ') : String(v);

const U = { stage: 'factory', text: '', answers: [], analysis: null, parsed: null, preset: null, proposal: null, variant: null, resolve: null, ghost: null, calc: null, by: {}, cellMode: 'trim', v1: 'rail', c2: 'rail', tprop: null, tpart: null, tReleased: null };
let S = { cell: null, stop: null, weak: null }, T = null, P = null, ROBOTS = [], RULES = null, MODEL = null;
const D2 = new CellDrawing($('#drawing')), D3 = new CellScene($('#scene')), T3 = new TrimScene($('#trimscene')); window.T3 = T3;
const CH = makeChallenges({ h, tag, toast, T3, render: () => render() });
const EN = makeEnquiry({ h, tag, toast, eur, render: () => render(), palletExample: () => P?.enquiries?.[0], onPallet: text => { U.c2 = 'pallet'; U.text = text; U.answers = []; U.preset = null; U.analysis = null; render(); analyse(); } });
const D = { mode: '3d', last: [null, {}], show(m, o) { this.last = [m, o]; D3.show(m, o); if (this.mode === '2d') D2.show(m, o); } };
for (const b of document.querySelectorAll('#viewtabs button')) b.onclick = () => { D.mode = b.dataset.v; document.querySelectorAll('#viewtabs button').forEach(x => x.classList.toggle('on', x === b)); $('#scene').hidden = D.mode !== '3d'; $('#drawing').toggleAttribute('hidden', D.mode !== '2d'); if (D.mode === '2d') D2.show(...D.last); else D2.show(null, {}); };

async function refresh() { [S, T] = await Promise.all([api('/api/state'), api('/api/trim/state')]); render(); }
const railOn = () => U.stage === 'variant' && U.v1 === 'rail' && !!T;
const trimOn = () => U.stage === 'variant' && U.v1 !== 'rail' && U.cellMode === 'trim' && !!T, c2On = () => U.stage === 'concept' && U.c2 === 'rail' && !!T, facOn = () => (U.stage === 'factory' || U.stage === 'night' || railOn() || c2On()) && !!T;
const setStage = s => { U.stage = s; U.calc = null; render(); };

// ---------------------------------------------------------------- header, life line
function renderHead() {
  const c = S.cell;
  $('#cellname').textContent = trimOn() ? `${T.cell.id} · ${T.cell.robot.maker} ${T.cell.robot.model} · program v${T.version}, part ${T.part.id} · carbon trimming` : c ? `${c.id} · ${c.robot.maker} ${c.robot.model} · program v${c.program.version}, part ${c.program.part} · ${String(c.status).replace(/_/g, ' ')}` : 'No cell yet';
  // the three steps are the three challenges, in the order of the brief
  const st = [['factory', 'Factory', 'live simulation'], ['variant', 'Variant to program', 'command, check, execute'],
    ['concept', 'Enquiry to concept', 'ask, compute, release'], ['night', 'Night shift', 'agents keep it running']];
  $('#stages').replaceChildren(...st.map(([id, t, sub], i) => h('button', { class: U.stage === id ? 'on' : '', onclick: () => setStage(id) }, h('i', {}, i || '◉'), h('b', {}, t), h('span', { class: 'st' }, sub))));
  const cls = { concept_released: 'rel', program_released: 'rel', variant_released: 'var', stop: 'stop', stop_resolved: 'fix', touch_up: 'var' };
  const go = { concept_created: 'concept', concept_released: 'concept', program_released: 'variant', variant_released: 'variant', touch_up: 'variant' };
  if (trimOn()) { $('#life').replaceChildren(h('span', { class: 'ev rel' }, h('b', {}, 'seed'), 'Program v1 for Front bumper A in production (invented starting point)'), ...T.events.map(e => h('span', { class: 'ev var' }, h('b', {}, e.at.slice(5, 10)), `Program v${e.version} for ${e.part} released by ${e.by}: ${e.changed_elements.length} elements changed`))); return; }
  $('#life').replaceChildren(...(c ? c.events.map(e => h('span', { class: 'ev ' + (cls[e.type] || ''), title: e.text, onclick: () => setStage(go[e.type] || 'stop') }, h('b', {}, e.at.slice(5, 10)), e.text.length > 58 ? e.text.slice(0, 56) + '…' : e.text))
    : [h('span', { class: 'empty' }, 'The history of the cell appears here: release, every program version, every stop and its fix.')]));
  $('#life').scrollLeft = 1e6;
}

// ---------------------------------------------------------------- drawing + gauges
function renderLeft() {
  const c = S.cell, a = U.analysis, best = a?.result?.best;
  let m = null, o = {}, checks = [];
  const cyc = cs => { const k = cs.find(x => x.id === 'cycle'); const r = (m?.req?.rate_per_min) || 8; return { cycle_s: Math.max(1.6, k?.value || 3), period_s: 60 / r * (m?.unit?.n || 1) }; };
  if (U.stage === 'concept') {
    if (a && U.fresh && !best) o.empty = 'No feasible cell for this enquiry: see what would make it feasible';
    else if (best && !c) { m = { ...best, req: a.req }; checks = best.checks; o = { title: `Concept, not released: ${best.robot.maker} ${best.robot.model} with ${best.gripper.model}`, stamp: a.status === 'concept_ready' ? null : { text: 'Open questions', sub: 'concept on assumptions', cls: 'warn' } }; }
    else if (c && !(best && U.fresh)) { m = c; checks = c.checks; o = { title: `${c.id}: ${c.robot.maker} ${c.robot.model} with ${c.gripper.model}`, positions: U.calc === 'reach' ? c.program.position_checks.positions : null, stamp: U.justReleased ? { text: 'Released', sub: `${c.released.by}, ${c.released.role}` } : null }; }
    else if (best) { m = { ...best, req: a.req }; checks = best.checks; o = { title: `Concept, not released: ${best.robot.maker} ${best.robot.model}` }; }
    else o.empty = a ? 'No feasible cell for this enquiry: see what would make it feasible' : 'The cell appears here once an enquiry is read';
    if (m) { const r = checks.find(x => x.id === 'reach'); if (r?.geom?.tcp) o.critical = { world: r.geom.tcp, slack_mm: r.slack_mm }; o.ghost = U.ghost; }
  } else if (c && U.stage === 'variant') {
    const p = U.proposal;
    if (p) { m = { ...c, unit: { ...c.unit, ...Object.fromEntries(['L', 'W', 'H', 'mass_kg'].filter(k => p.variant[k] != null).map(k => [k, p.variant[k]])) }, pattern: p.pattern, layers: p.layers, req: { ...c.req, stack_height_mm: p.stack_height_mm } };
      const pk = p.position_checks; checks = [...p.cell_checks, { id: 'reach', label: 'Every program position inside reach and working area', formula: 'each position of the proposed program: r_min <= |wrist - shoulder| <= reach x (1 - margin), and inside the allowed working area', inputs: [{ name: 'positions checked', value: pk.total, source: 'proposed program' }, { name: 'tightest position', value: pk.critical?.id, source: 'computed' }, { name: 'spare at the tightest position', value: pk.critical?.slack_mm, unit: 'mm', source: 'computed' }], value: pk.total - pk.n_failed, limit: pk.total, unit: 'positions', ok: pk.ok, sense: '>=' }];
      o = { title: `Proposal: ${p.variant.name || 'variant'} on ${c.id}`, positions: p.position_checks.positions, critical: p.position_checks.critical, old: { layers: c.layers, H: c.unit.H },
        stamp: p.status === 'blocked' ? { text: 'Blocked', sub: 'cannot be released', cls: 'bad' } : p.status === 'needs_engineer' ? { text: 'Needs an engineer', sub: 'not a program change', cls: 'warn' } : null }; }
    else { m = c; checks = c.checks; o = { title: `${c.id}: program v${c.program.version}, part ${c.program.part}`, positions: c.program.position_checks.positions, critical: c.program.position_checks.critical, stamp: U.justReleased ? { text: 'Released', sub: U.justReleased } : null }; }
  } else if (c && U.stage === 'stop') {
    m = c; checks = c.checks; const s = S.stop;
    o = { title: s ? `Stopped: ${s.stop.code} ${s.stop.text}` : `${c.id}: ${c.commissioned ? 'running' : 'released, not in operation'}, program v${c.program.version}` };
    if (s) { o.frozen = { role: s.stop.step_role || 'home', step: s.stop.step, label: `${s.stop.code}${s.stop.step != null ? ' at step ' + s.stop.step : ''}` }; o.highlight = s.ranked.slice(0, 3).map(r => ({ component: r.component, p: r.p, label: r.label.length > 34 ? r.label.slice(0, 32) + '…' : r.label })); }
  } else o.empty = 'No cell yet';
  if (m) Object.assign(o, cyc(checks), { footer: `drawn from the cell record · not a physics simulation` });
  const sig = JSON.stringify([U.stage, m?.robot?.id, m?.layers, m?.unit, o.title, o.stamp, o.ghost?.id, o.frozen, o.highlight, o.positions?.length, o.positions?.filter(p => !p.ok).length, o.empty]);
  const fac = facOn(), trim = trimOn() || fac;
  $('#trimscene').hidden = !trim; $('#scene').hidden = trim || D.mode !== '3d'; $('#drawing').toggleAttribute('hidden', trim || D.mode !== '2d'); $('#viewtabs').style.display = trim ? 'none' : '';
  T3.modify = fac ? CH.modify(railOn() ? 'command' : U.stage) : null; if (U.stage !== 'night') CH.stopNight();
  if (fac) { T3.setMode('factory'); if (renderLeft.fstage !== U.stage + U.v1 + U.c2) { renderLeft.fstage = U.stage + U.v1 + U.c2; T3.focus(railOn() || c2On() ? 'cell' : 'factory'); } const tsig = 'factory' + T.version; if (tsig !== renderLeft.tsig) { renderLeft.tsig = tsig; T3.show(T, null, null); } checks = c2On() ? EN.checks() : [];
    $('#viewtitle').textContent = c2On() ? EN.title() : railOn() ? 'KUKA cell: pieces on the line' : U.stage === 'night' ? 'The factory at night' : 'The factory, running'; $('#viewnote').textContent = c2On() ? 'The view is the simulated reference cell; it is not redrawn to the figures of this enquiry.' : 'A simulation with invented layout, times and recipes. Drag to turn, scroll to zoom.'; }
  else if (trim) { renderLeft.fstage = null; T3.setMode('cell'); const p = U.tprop; checks = p ? p.checks : T.checks;
    const stamp = p?.status === 'blocked' ? { text: 'Blocked', sub: 'cannot be released', cls: 'bad' } : p?.status === 'needs_engineer' ? { text: 'Needs an engineer', sub: 'not a program change', cls: 'warn' } : !p && U.tReleased ? { text: 'Released', sub: U.tReleased, cls: 'ok' } : null;
    const tsig = JSON.stringify([T.version, p?.variant, p?.status, stamp]); if (tsig !== renderLeft.tsig) { renderLeft.tsig = tsig; T3.show(T, p, stamp); }
    $('#viewtitle').textContent = p ? `Proposal: ${p.variant.name || p.variant.id} on ${T.cell.id}` : `${T.cell.id}: program v${T.version}, ${T.part.name}`;
    $('#viewnote').textContent = 'Drawn from the cell and part data; not a physics simulation. Drag to turn, scroll to zoom.'; }
  if (!trim && sig !== renderLeft.sig) { renderLeft.sig = sig; D.show(m, o); }
  if (!trim) $('#viewtitle').textContent = o.title || 'Cell'; if (!trim) $('#viewnote').textContent = m ? 'Drawn from the cell record; not a physics simulation. Drag to turn, scroll to zoom.' : '';
  // gauges: every computed check with its value against its limit
  const nOk = checks.filter(k => k.ok).length, shown = U.allChecks || checks.length <= 6 ? checks : [...checks.filter(k => !k.ok), ...checks.filter(k => k.ok)].slice(0, Math.max(4, checks.length - nOk + (checks.length - nOk) % 2));
  $('#gsum').replaceChildren(...(checks.length ? [h('b', { class: nOk === checks.length ? 'ok' : 'bad' }, `${nOk} of ${checks.length} checks pass`), h('span', {}, ' · computed, not generated'), checks.length > 6 ? h('button', { class: 'link', onclick: () => { U.allChecks = !U.allChecks; render(); } }, U.allChecks ? 'show fewer' : `show all ${checks.length}`) : ''] : []));
  $('#gauges').replaceChildren(...shown.map(k => { const hasN = typeof k.value === 'number' && typeof k.limit === 'number' && k.limit;
    const fill = hasN ? (k.sense === '>=' ? k.limit / Math.max(k.value, 1e-9) : k.value / k.limit) : (k.ok ? .5 : 1), thin = k.ok && k.margin_pct != null && k.margin_pct < 8;
    return h('div', { class: 'g' + (k.ok ? '' : ' bad') + (thin ? ' thin' : '') + (U.calc === k.id ? ' on' : ''), onclick: () => { U.calc = U.calc === k.id ? null : k.id; render(); } },
      h('div', { class: 't' }, h('b', {}, k.label), h('span', {}, k.ok ? 'ok' : 'fails')), h('div', { class: 'bar' }, h('i', { style: `width:${Math.min(100, fill * 100)}%` })),
      h('div', { class: 'v' }, hasN ? `${num(k.value, k.value < 1 ? 3 : 1)} ${k.sense || '<='} ${num(k.limit)} ${k.unit || ''}` : (k.ok ? 'fits' : 'does not fit'), k.margin_pct != null ? `  ·  ${num(k.margin_pct)} % margin` : '')); }));
  const k = checks.find(x => x.id === U.calc);
  $('#calc').replaceChildren(k ? h('div', { class: 'card' }, h('b', {}, k.label), h('code', {}, k.formula || ''),
    h('table', {}, h('tr', {}, h('th', {}, 'Input'), h('th', {}, 'Value'), h('th', {}, 'Where it comes from')), (k.inputs || []).map(i => h('tr', {}, h('td', {}, i.name), h('td', { class: 'n' }, `${val(typeof i.value === 'number' ? num(i.value, 2) : i.value)} ${i.unit || ''}`), h('td', {}, srcTag(i.source || ''))))),
    k.fails?.length ? h('p', { class: 'dim' }, `Failing: ${k.fails.slice(0, 4).map(f => f.id || f).join(', ')}`) : null) : (checks.length ? h('p', { class: 'note' }, 'Click a check for its formula and where each input comes from.') : ''));
  if (U.stage === 'night' && fac) $('#calc').replaceChildren(CH.topology());
}

// ---------------------------------------------------------------- stage 1: concept
const KEYNAME = { mass_kg: 'Unit mass (kg)', rate_per_min: 'Rate (per minute)', stack_height_mm: 'Stack height (mm)', product_type: 'Product', L: 'Length (mm)', W: 'Width (mm)', H: 'Height (mm)', space: 'Space (mm)', infeed_height_mm: 'Infeed height (mm)', pallet_type: 'Pallet', shifts: 'Shifts', operators_per_shift: 'People per shift', labour_eur_h: 'Labour cost (€/h)', budget_eur: 'Budget (€)' };
const analyse = guard(async () => { if (MODEL?.available) toast(MODEL.kind === 'claude' ? 'Fixed rules first; Claude then reads what they missed.' : 'Fixed rules first; the local model then reads what they missed. This can take a minute.'); const r = await api('/api/enquiry', { text: U.text, answers: U.answers }); U.analysis = r.analysis; U.parsed = r.parsed; U.assisted = r.assisted || {}; U.model = r.model || null; $('#toast').style.display = 'none'; U.fresh = true; U.justReleased = null; U.ghost = null; U.calc = null; render(); });
function panelConcept() {
  if (U.c2 === 'rail' && T) return EN.panel();
  const a = U.analysis, c = S.cell, out = [h('p', {}, tag('Use-case Sorter: palletising', 'cy'), ' ', h('button', { class: 'link', onclick: () => { U.c2 = 'rail'; render(); } }, 'New enquiry for the KUKA cell'))];
  out.push(h('h2', {}, 'Customer enquiry', h('small', {}, MODEL?.available ? `fixed rules first; ${MODEL.kind === 'claude' ? 'Claude' : 'the local model'} reads only what they miss` : 'read by fixed rules')),
    h('label', {}, 'Examples'), h('div', { class: 'chips' }, P.enquiries.map(e => h('button', { class: 'chip' + (U.preset?.id === e.id ? ' on' : ''), onclick: () => { U.preset = e; U.text = e.text; U.answers = []; analyse(); } }, e.title))),
    h('textarea', { id: 'enq', placeholder: 'Paste the enquiry text here', oninput: e => U.text = e.target.value }, U.text),
    U.answers.map((t, i) => h('div', { class: 'card' }, h('span', { class: 'tag customer' }, 'customer reply ' + (i + 1)), ' ', t)),
    h('div', { class: 'row' }, h('button', { class: a ? 'ghost' : '', onclick: analyse }, a ? 'Read again' : 'Read enquiry and compute')));
  out.push(pipeline(a, c));
  if (!a) { if (c) out.push(h('div', { class: 'banner ok' }, h('b', {}, `Released concept: ${c.robot.maker} ${c.robot.model}`), `Released by ${c.released.by} (${c.released.role}).`), conceptBody(c.checks, { engineer_items: c.engineer_items, commercial: c.commercial, safety: c.safety, result: { best: c, rejected: c.rejected }, stated: c.stated, questions: [], assumptions: c.assumptions || [], flags: c.flags || [] }, true)); return out; }
  out.push(conceptBody(a.result?.best?.checks || [], a, false));
  return out;
}
// the road from the enquiry to the concept, as the steps the engine really runs; only the first may use a language model
function pipeline(a, c) {
  const qs = a?.questions || [], dec = qs.filter(q => q.kind === 'decides').length, best = a?.result?.best, cm = a?.commercial, n = a?.stated ? Object.keys(a.stated).length : 0, rel = !a && c;
  const st = [['Enquiry Reader', a ? `${n} figures read${U.model?.used ? `, ${U.model.accepted.length} by ${MODEL?.kind === 'claude' ? 'Claude' : 'the model'}` : ''}` : rel ? 'done' : 'waiting for text', a || rel ? 'ok' : ''],
    ['Question Writer', a ? (qs.length ? `${qs.length} questions back${dec ? `, ${dec} decide` : ''}` : 'nothing missing') : rel ? 'done' : '', a ? (dec ? 'warn' : 'ok') : rel ? 'ok' : ''],
    ['Cell Calculator', a ? (best ? `${best.robot.model} · ${best.checks.filter(k => k.ok).length} of ${best.checks.length} checks` : 'no feasible cell') : rel ? `${c.robot.model}` : '', a ? (best ? 'ok' : 'bad') : rel ? 'ok' : ''],
    ['Cost Estimator', cm?.price ? `${eur(cm.price.lo)} to ${eur(cm.price.hi)}` : rel && c.commercial?.price ? `${eur(c.commercial.price.lo)} to ${eur(c.commercial.price.hi)}` : '', cm?.price || rel ? 'ok' : ''],
    ['Engineer', rel ? `released by ${c.released.by}` : best ? 'checks and releases' : 'person', rel ? 'ok' : best ? 'now' : '', true]];
  return h('div', { class: 'pl', title: 'These are the steps the engine runs. The checks are computed; only the reader may use a language model.' }, st.map(([name, sub, cls, person]) => h('div', { class: 'pl-s ' + cls + (person ? ' person' : '') }, h('b', {}, name), h('span', {}, sub || '\u00a0'))));
}
function conceptBody(checks, a, released) {
  const out = [], best = a.result?.best, qs = a.questions || [];
  if (!released) {
    const txt = { concept_ready: ['ok', 'Concept ready for release', 'All checks pass.'], open_questions: ['warn', 'Concept on assumptions: ask the customer first', `${qs.filter(q => q.kind === 'decides').length} missing answer(s) would change the concept.`],
      infeasible: ['bad', 'No feasible cell', 'No robot and gripper in the catalogue passes every check.'], needs_input: ['warn', 'Not enough to compute a concept', 'The basic figures are missing.'] }[a.status] || ['cy', a.status, ''];
    out.push(h('div', { class: 'banner ' + txt[0] }, h('b', {}, txt[1]), txt[2]));
    const mo = U.model; if (mo?.used) out.push(h('div', { class: 'banner cy' }, h('b', {}, `${MODEL?.name || 'Local model'} read ${mo.accepted.length} value(s) the fixed rules missed (${mo.seconds} s, ${mo.model})`), 'It only reads: a value counts only if its quote is in the text word for word. The checks are computed as before.',
      mo.rejected.length ? h('div', { class: 'dim' }, 'Not accepted: ' + mo.rejected.map(x => `${KEYNAME[x.key] || x.key} (${x.reason})`).join('; ')) : null));
    else if (mo?.error) out.push(h('div', { class: 'banner warn' }, h('b', {}, `${MODEL?.name || 'Local model'} did not answer`), `Continued with the fixed rules only (${mo.error}).`));
  }
  if (a.flags?.length) out.push(a.flags.map(f => h('div', { class: 'banner warn' }, h('b', {}, 'Needs an engineer: ' + f.id), f.why, f.quote ? [' ', h('q', {}, f.quote)] : null)));
  if (a.frontier?.length) out.push(h('h2', {}, 'What would make it feasible', h('small', {}, 'found by bisection on the same checks')), a.frontier.map(f => h('div', { class: 'card' }, h('b', {}, f.text), h('div', { class: 'dim' }, 'with ' + f.with))));
  if (a.blockers && !best) out.push(h('p', { class: 'dim' }, 'Checks that fail most often across all candidates: ', Object.entries(a.blockers).map(([k, v]) => tag(`${k}: ${v} robots`, 'bad'))));
  if (qs.length && !released) { out.push(h('h2', {}, 'Questions back to the customer', h('small', {}, 'most decisive first')));
    for (const [kind, title] of [['decides', 'Decides the concept'], ['confirm', 'Assumed, please confirm'], ['commercial', 'For the payback only']]) { const g = qs.filter(q => q.kind === kind); if (!g.length) continue;
      out.push(g.map(q => h('div', { class: 'card q ' + kind }, tag(title, kind === 'decides' ? 'warn' : kind === 'confirm' ? 'cy' : ''), h('b', {}, q.question), h('span', { class: 'dim' }, q.why), q.detail ? h('ul', {}, q.detail.map(d => h('li', {}, d.replace(/-> (\w+)$/, (m, id) => { const r = ROBOTS.find(x => x.id === id); return '→ ' + (r ? r.maker + ' ' + r.model : id); }).replace('->', '→')))) : null))); }
    out.push(h('label', {}, 'Customer reply (free text)'), h('textarea', { id: 'reply', style: 'min-height:60px', placeholder: 'e.g. Carton is 400 x 300 x 280 mm, we have 6 x 5 m' }),
      h('div', { class: 'row' }, h('button', { onclick: () => { const t = $('#reply').value.trim(); if (!t) return toast('Type the reply first'); U.answers.push(t); analyse(); } }, 'Add reply and recompute'),
        U.preset?.reply && !U.answers.length ? h('button', { class: 'ghost', onclick: () => { U.answers.push(U.preset.reply); analyse(); } }, 'Use the sample reply') : null)); }
  if (a.stated && Object.keys(a.stated).length) out.push(h('h2', {}, 'What was read', h('small', {}, 'every figure with the words it came from')),
    h('table', {}, Object.entries(a.stated).map(([k, v]) => h('tr', {}, h('td', {}, KEYNAME[k] || k), h('td', { class: 'n' }, val(v.value)), h('td', {}, srcTag(v.source || ''), v.via ? tag('read by ' + v.via + ', quote checked', 'cy') : null, v.quote ? h('q', {}, v.quote) : null)))));
  if (a.assumptions?.length) out.push(h('h2', {}, 'Assumptions'), a.assumptions.map(x => h('div', { class: 'card' }, tag('assumed', 'warn'), ' ', x.text || `${KEYNAME[x.key] || x.key}: ${val(x.value)}`, x.why ? h('div', { class: 'dim' }, x.why) : null)));
  if (best) {
    out.push(h('h2', {}, 'Cell concept', h('small', {}, 'cheapest candidate that passes every check')),
      h('table', {}, [['Robot', `${best.robot.maker} ${best.robot.model}`, `${best.robot.payload_kg} kg, ${best.robot.reach_mm} mm reach (datasheet)`], ['Gripper', best.gripper.model, `${best.n} per pick, ${best.gripper.mass_kg} kg`],
        ['Mounting', best.layout.base_h ? `pedestal ${best.layout.base_h} mm` : 'floor', 'chosen so the top layer and the infeed are both inside the envelope'], ['Pallet', `${best.pallet.name || ''}`, `${best.layers} layers x ${best.pattern.length} = ${best.per_pallet} per pallet, full every ${num(best.pallet_interval_min)} min`],
        ['Stations', String(best.stations ?? best.layout.pallets.length), `footprint ${best.layout.footprint.map(x => Math.round(x)).join(' x ')} mm`]].map(r => h('tr', {}, h('td', { class: 'dim' }, r[0]), h('td', {}, h('b', {}, r[1])), h('td', { class: 'dim' }, r[2])))));
  }
  const rej = a.result?.rejected || [];
  if (rej.length) out.push(h('h2', {}, 'Robots ruled out', h('small', {}, 'hover to see the envelope on the drawing')), rej.map(r => h('div', { class: 'card hov', onmouseenter: () => { U.ghost = ROBOTS.find(x => x.id === r.robot_id) || null; renderLeft(); }, onmouseleave: () => { U.ghost = null; renderLeft(); } },
    h('b', {}, r.robot), ' ', h('span', { class: 'dim' }, r.tried ? 'best attempt: ' + r.tried : ''), h('div', {}, r.fails.map(f => tag(`${f.label}: ${num(f.value)} ${f.unit || ''}, ${f.sense === '>=' ? 'needs at least' : 'allowed'} ${num(f.limit)}`, 'bad'))))));
  if (a.engineer_items?.length) out.push(h('h2', {}, 'Stays with an engineer', h('small', {}, 'not derived here')), a.engineer_items.map(e => h('div', { class: 'card' }, e.why, ' ', srcTag(e.source || ''))));
  const cm = a.commercial;
  if (cm?.price) out.push(h('h2', {}, 'Price range and payback', h('small', {}, 'price list invented for the demo')),
    h('div', { class: 'banner cy' }, h('b', {}, `${eur(cm.price.lo)} to ${eur(cm.price.hi)}`), cm.budget?.text || '', cm.payback?.years_lo != null ? `  ·  payback ${cm.payback.years_lo} to ${cm.payback.years_hi} years (saving ${eur(cm.payback.saving_per_year)} per year)` : '  ·  payback not computed: shifts and people are missing'),
    h('details', {}, h('summary', {}, 'Price items and payback inputs'), h('div', {}, h('table', {}, cm.price.items.map(i => h('tr', {}, h('td', {}, i.name), h('td', { class: 'n' }, `${eur(i.lo)} to ${eur(i.hi)}`))), (cm.payback?.inputs || []).map(i => h('tr', {}, h('td', { class: 'dim' }, i.name), h('td', { class: 'n' }, `${val(i.value)} ${i.unit || ''}`, ' ', srcTag(i.source || ''))))), cm.payback?.formula ? h('p', { class: 'dim' }, cm.payback.formula) : null)));
  if (a.safety?.devices && best) out.push(h('details', {}, h('summary', {}, 'Safety devices in the price range'), h('div', {}, h('p', {}, a.safety.devices.map(d => tag(d.name))), h('p', { class: 'dim' }, a.safety.note))));
  if (best && !released) out.push(h('div', { class: 'sign' }, h('h3', {}, 'Release by a person'), h('p', { class: 'dim' }, 'The concept becomes the cell record only when an application engineer releases it by name.'),
    a.status === 'open_questions' ? h('label', {}, h('input', { type: 'checkbox', id: 'acc', style: 'width:auto;margin-right:8px' }), 'I accept the assumptions listed above for this concept') : null,
    h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Name'), h('input', { id: 'relby', placeholder: 'application engineer' })), h('button', { class: 'okb', onclick: guard(async () => { const by = $('#relby').value.trim(); if (!by) return toast('A release needs a name');
      await api('/api/release', { text: U.text, answers: U.answers, assisted: U.assisted || {}, by, accept_assumptions: !!$('#acc')?.checked }); U.fresh = false; U.analysis = null; U.proposal = null; U.justReleased = by; await refresh(); }) }, S.cell ? 'Release (replaces the current cell)' : 'Release concept'))));
  return out;
}

// stages 2 and 3 need a cell: offer the example cell so they never stand empty
const loadExample = guard(async () => { const e = P.enquiries[0]; await api('/api/release', { text: e.text, answers: [e.reply], assisted: {}, by: 'Example engineer (demo)', accept_assumptions: true }); await api('/api/commission', {}); Object.assign(U, { analysis: null, fresh: false, proposal: null, justReleased: null }); await refresh(); });
const noCell = why => [h('div', { class: 'start' }, h('h2', {}, 'No cell yet'), h('p', {}, why), h('p', { class: 'dim' }, 'The example cell is the carton palletiser from the brief, with invented stop history.'),
  h('div', { class: 'row' }, h('button', { onclick: loadExample }, 'Load the example cell'), h('button', { class: 'ghost', onclick: () => setStage('concept') }, 'Start from an enquiry')))];

// ---------------------------------------------------------------- stage 2: variant
const propose = guard(async v => { U.variant = v; U.proposal = await api('/api/variant/propose', { variant: v }); U.justReleased = null; U.calc = null; render(); });
const cellSwitch = () => h('div', { class: 'seg' }, [['trim', 'Carbon trimming cell'], ['pal', 'Palletising cell']].map(([k, t]) => h('button', { class: U.cellMode === k ? 'on' : '', onclick: () => { U.cellMode = k; U.calc = null; render(); } }, t)));
const v1Switch = () => h('div', { class: 'seg' }, [['rail', 'Pieces on the line'], ['trim', 'Bumper trimming']].map(([k, t]) => h('button', { class: U.v1 === k ? 'on' : '', onclick: () => { U.v1 = k; U.calc = null; render(); } }, t)));
function panelVariant() {
  if (U.v1 === 'rail' && T) return [v1Switch(), CH.panelCommand()];
  if (U.cellMode === 'trim' && T) return [v1Switch(), panelTrim()];
  const c = S.cell; if (!c) return [cellSwitch(), noCell('A new variant starts from the released program of a cell.')];
  const p = U.proposal, out = [cellSwitch()], f = k => Number($('#v' + k).value) || undefined;
  out.push(h('h2', {}, 'New variant on this cell', h('small', {}, `now running part ${c.program.part}: ${c.unit.L} x ${c.unit.W} x ${c.unit.H} mm, ${c.unit.mass_kg} kg`)),
    h('div', { class: 'chips' }, P.variants.map(v => h('button', { class: 'chip' + (U.variant?.id === v.id ? ' on' : ''), onclick: () => propose(v) }, v.name))),
    h('div', { class: 'row' }, ['L', 'W', 'H'].map(k => h('div', {}, h('label', {}, k + ' mm'), h('input', { id: 'v' + k, value: U.variant?.[k] ?? c.unit[k] }))), h('div', {}, h('label', {}, 'mass kg'), h('input', { id: 'vM', value: U.variant?.mass_kg ?? c.unit.mass_kg })), h('div', {}, h('label', {}, 'stack mm'), h('input', { id: 'vS', value: U.variant?.stack_height_mm ?? c.req.stack_height_mm })),
      h('button', { class: 'ghost', onclick: () => propose({ id: 'X' + Date.now() % 1000, name: 'Custom part', L: f('L'), W: f('W'), H: f('H'), mass_kg: f('M'), stack_height_mm: f('S') }) }, 'Propose')));
  if (!p) { out.push(h('p', { class: 'dim' }, 'The proposal is the released program plus rule changes, learned from 9 existing programs.'), rulesBox(), currentProgram(c)); return out; }
  const pc = p.position_checks, b = { proposed: ['ok', 'Proposal ready for the technician', `${p.changes.length} elements change, ${p.unchanged.length} stay. ${pc.total} positions checked against reach and working area: all inside.`], blocked: ['bad', 'Blocked: this cannot be released', ''], needs_engineer: ['warn', 'Not a program change: goes to an engineer', ''] }[p.status] || ['cy', p.status, ''];
  out.push(h('div', { class: 'banner ' + b[0] }, h('b', {}, b[1]), b[2], p.blockers.map(x => h('div', {}, x.text))));
  if (p.warnings?.length) out.push(p.warnings.map(w => h('div', { class: 'banner warn' }, w)));
  if (p.open?.length) out.push(p.open.map(w => h('div', { class: 'banner warn' }, typeof w === 'string' ? w : (w.text || w.why || JSON.stringify(w)))));
  out.push(h('h2', {}, 'What is different about the part'), h('p', {}, p.part_diff.length ? p.part_diff.map(d => tag(`${d.label}: ${d.old} → ${d.new} ${d.unit || ''}`, 'customer')) : h('span', { class: 'dim' }, 'same part data')));
  out.push(h('h2', {}, 'What changes in the program, and why'), h('table', {}, h('tr', {}, h('th', {}, 'Element'), h('th', {}, 'Old → new'), h('th', {}, 'Reason'), h('th', {}, 'Position check')),
    p.changes.map(x => h('tr', {}, h('td', {}, h('b', {}, x.element), h('div', {}, x.kind.split(' + ').map(k => tag(k, 'cy')))), h('td', { class: 'n' }, `${num(x.old)} → ${num(x.new)}`), h('td', {}, x.reason, h('div', { class: 'dim', style: 'font-size:11.5px' }, x.evidence)), h('td', {}, x.check ? [tag(x.check.ok ? 'inside' : 'OUTSIDE', x.check.ok ? 'ok' : 'bad'), h('div', { class: 'dim', style: 'font-size:11.5px' }, x.check.text)] : '')))));
  out.push(h('p', {}, 'Stack by layer: ', pc.by_layer.map(l => tag(`L${l.layer} ${l.ok ? num(l.min_slack, 0) + ' mm spare' : num(-l.min_slack, 0) + ' mm short'}`, l.ok ? 'ok' : 'bad'))));
  if (pc.failed?.length) out.push(h('details', { open: true }, h('summary', {}, `${pc.n_failed} positions outside (red on the drawing)`), h('div', {}, h('table', {}, pc.failed.slice(0, 12).map(x => h('tr', {}, h('td', {}, x.id), h('td', { class: 'n' }, x.world.map(v => Math.round(v)).join(', ')), h('td', {}, x.reach_ok ? null : tag(`reach ${num(x.reach_d)} > ${num(x.reach_max)}`, 'bad'), x.area_ok ? null : tag('outside working area', 'bad'))))))));
  out.push(h('details', {}, h('summary', {}, `${p.unchanged.length} elements that stay, and why`), h('div', {}, h('table', {}, p.unchanged.map(x => h('tr', {}, h('td', {}, x.element), h('td', { class: 'n' }, num(x.value)), h('td', {}, tag(x.kind), h('span', { class: 'dim' }, ' ' + x.why))))))),
    h('details', {}, h('summary', {}, 'Program text, changed lines (format RCP 1)'), h('div', {}, h('pre', {}, p.diff.map(d => h('span', { class: d.op === '+' ? 'add' : d.op === '-' ? 'del' : 'same' }, `${d.op} ${d.line}\n`))), h('details', {}, h('summary', {}, 'Whole proposed program'), h('div', {}, h('pre', {}, p.program_text))))), rulesBox());
  if (p.status === 'proposed') out.push(h('div', { class: 'sign' }, h('h3', {}, 'Release by the technician'), h('p', { class: 'dim' }, p.note),
    h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Name'), h('input', { id: 'vby', placeholder: 'technician' })), h('button', { class: 'okb', onclick: guard(async () => { const by = $('#vby').value.trim(); if (!by) return toast('A release needs a name'); await api('/api/variant/release', { variant: U.variant, by }); U.proposal = null; U.justReleased = `program by ${by}`; await refresh(); }) }, 'Release program'))));
  else out.push(h('div', { class: 'sign' }, h('h3', {}, 'No release offered'), h('p', { class: 'dim' }, 'Blocked and engineer-only proposals cannot be released. The server refuses them too.')));
  return out;
}
const rulesBox = () => RULES ? h('details', {}, h('summary', {}, `House rules learned from ${RULES.corpus.length} existing programs (invented corpus)`), h('div', {}, h('table', {}, h('tr', {}, h('th', {}, 'Element'), h('th', {}, 'Tied to'), h('th', {}, 'Rule'), h('th', {}, 'Evidence')),
  Object.values(RULES.rules).map(r => h('tr', {}, h('td', {}, r.element), h('td', {}, tag(r.kind)), h('td', {}, r.text), h('td', { class: 'dim' }, r.evidence ? `${r.evidence.n_programs} programs, ${r.evidence.n_cells} cells, max ${r.evidence.max_residual_mm} mm off; ${r.evidence.hypotheses_fitting} of ${r.evidence.hypotheses_tested} candidate rules fit` : r.status)))))) : null;
const currentProgram = c => [h('details', {}, h('summary', {}, `Released program v${c.program.version} (format RCP 1)`), h('div', {}, h('pre', {}, c.program.text))),
  h('details', {}, h('summary', {}, 'Technician touch-up of a taught value'), h('div', {}, h('p', { class: 'dim' }, 'A value corrected on the cell is kept as an offset and carried into every later variant.'),
    h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Element'), h('select', { id: 'tel' }, Object.entries(S.elements || {}).filter(([, v]) => typeof v === 'number').map(([k, v]) => h('option', { value: k }, `${k} (now ${v})`)))), h('div', {}, h('label', {}, 'New value'), h('input', { id: 'tval' })), h('div', {}, h('label', {}, 'Name'), h('input', { id: 'tby' })),
      h('button', { class: 'ghost', onclick: guard(async () => { if (!$('#tby').value.trim() || $('#tval').value === '') return toast('Value and name are needed'); await api('/api/touchup', { element: $('#tel').value, value: $('#tval').value, by: $('#tby').value, reason: 'touch-up on the cell' }); await refresh(); }) }, 'Save'))))];

// ---------------------------------------------------------------- stage 2, trimming cell
const kindTag = k => tag(k, /part/.test(k) ? 'customer' : /tool/.test(k) ? 'cy' : /fixture/.test(k) ? 'warn' : '');
const tpropose = guard(async (part, read) => { U.tpart = part; U.tread = read || null; U.tprop = await api('/api/trim/propose', { part }); U.tReleased = null; U.calc = null; render(); });
const treadGo = guard(async () => { const text = $('#treq').value.trim(); if (!text) return toast('Describe the new part first'); U.treq = text; const r = await api('/api/trim/read', { text }); await tpropose(r.part, r); });
const mins = s => s < 90 ? `${num(s, 0)} s` : `${num(s / 60, 0)} min`;
const tback = () => { U.tprop = null; U.tpart = null; U.tread = null; render(); };
function panelTrim() {
  const p = U.tprop, out = [], cur = T.part, v = (U.tpart || cur).features.find(f => /^intake/.test(f.id)), g = id => Number($('#' + id).value);
  out.push(h('h2', {}, 'New part on the trimming cell', h('small', {}, `running ${cur.name}, program v${T.version}`)),
    h('div', { class: 'chips' }, T.presets.map(x => h('button', { class: 'chip' + (U.tpart?.id === x.id ? ' on' : ''), onclick: () => tpropose(x) }, x.name))),
    h('div', { class: 'row' }, h('div', { style: 'flex:4' }, h('label', {}, 'Or describe the change in your own words'), h('input', { id: 'treq', value: U.treq || '', placeholder: '4 mm laminate, side intakes 20 mm wider, no tow hook cover', onkeydown: e => { if (e.key === 'Enter') treadGo(); } })), h('button', { onclick: treadGo }, 'Read and propose')));
  if (v) out.push(h('details', {}, h('summary', {}, 'Enter dimensions by hand'), h('div', {}, h('div', { class: 'row' }, h('div', {}, h('label', {}, 'laminate mm'), h('input', { id: 'tl', value: U.tpart?.laminate_mm ?? cur.laminate_mm })), h('div', {}, h('label', {}, 'intake length'), h('input', { id: 'tlen', value: v.len })), h('div', {}, h('label', {}, 'intake width'), h('input', { id: 'twid', value: v.wid })), h('div', {}, h('label', {}, 'from centre'), h('input', { id: 'tcy', value: Math.abs(v.cy) })), h('div', {}, h('label', {}, 'corner r'), h('input', { id: 'tr', value: v.r })),
    h('button', { class: 'ghost', onclick: () => { const part = structuredClone(cur); Object.assign(part, { id: 'BMP-X' + Date.now() % 1000, name: 'Custom bumper', laminate_mm: g('tl') }); for (const f of part.features) if (/^intake/.test(f.id)) Object.assign(f, { len: g('tlen'), wid: g('twid'), r: g('tr'), cy: Math.sign(f.cy || 1) * g('tcy') }); tpropose(part); } }, 'Propose')))));
  if (!p) {
    out.push(h('h2', {}, 'What each program element depends on', h('small', {}, `found in ${T.rules.corpus.length} existing programs, not written by hand`)), trimRules(),
      h('details', {}, h('summary', {}, `${cur.features.length + 1} cuts, ${T.points} program points, ${num(T.cut_length_mm / 1000, 1)} m of cut`), h('div', {}, h('table', {}, h('tr', {}, h('th', {}, 'Cut'), h('th', {}, 'Depends on'), h('th', {}, 'Shape')), [...cur.features, { id: 'outer_edge', type: 'outline', ...cur.outline }].map(f => h('tr', {}, h('td', {}, h('b', {}, 'BLOCK ' + f.id)), h('td', {}, kindTag('part geometry'), kindTag('tool')), h('td', { class: 'dim' }, f.type === 'outline' ? `outer edge ${f.L} x ${f.W} mm, corner r ${f.r}` : f.type === 'slot' ? `slot ${f.len} x ${f.wid} mm, corner r ${f.r}, at ${f.cx}, ${f.cy}` : `hole Ø ${f.d} mm at ${f.cx}, ${f.cy}`)))))),
      h('details', {}, h('summary', {}, `Released program v${T.version} (demo format, KRL-like)`), h('div', {}, h('pre', {}, T.program_text))),
      h('details', {}, h('summary', {}, 'What is invented and what is not modelled'), h('div', {}, h('p', {}, `Robot: ${T.cell.robot.maker} ${T.cell.robot.model}, ${T.cell.robot.payload_kg} kg, ${T.cell.robot.reach_mm} mm reach (${T.cell.robot.source}). Part shape, spindle, cutter, fixture, limits and the existing programs are invented for the demo.`), h('ul', {}, T.not_modelled.map(x => h('li', {}, x))))));
    return out; }
  const rd = U.tread;
  if (rd) out.push(h('div', { class: 'card' }, h('b', {}, 'Read from your words'), rd.read.map(x => h('div', {}, tag(x.by, x.by === 'fixed pattern' ? '' : 'cy'), ' ', x.what, ' ', h('q', {}, x.quote))), rd.rejected?.length ? h('div', { class: 'dim' }, 'Not accepted: ' + rd.rejected.map(x => `${x.what} (${x.reason})`).join('; ')) : null));
  const b = { proposed: ['ok', 'Proposal ready for the technician', `${p.changes.length} elements change, ${p.unchanged.length} stay. All ${p.points} points pass every check.`], blocked: ['bad', 'Blocked: this cannot be released', ''], needs_engineer: ['warn', 'Not a program change: goes to an engineer', ''] }[p.status];
  out.push(h('div', { class: 'banner ' + b[0] }, h('b', {}, b[1]), b[2], p.blockers.map(x => h('div', {}, x.text))));
  if (p.fix) out.push(h('div', { class: 'banner cy' }, h('b', {}, 'Nearest part that passes every check'), p.fix.items.map(i => h('div', {}, `${i.label}: `, h('span', { style: 'font-weight:600' }, num(Math.abs(i.passes)) + ' mm'), ` instead of ${num(Math.abs(i.asked))} (released: ${num(Math.abs(i.released))})`)),
    h('div', { class: 'dim' }, `Found by halving between the released part and the request, ${p.fix.tried} full check runs.`), h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { onclick: () => tpropose(p.fix.part) }, 'Propose this instead'))));
  if (p.status === 'proposed' && p.trial) { const t = p.trial; out.push(h('div', { class: 'card' }, h('b', {}, `First run on the cell: ${t.blocks.length} of ${t.of} cuts at ${t.feed_pct} % feed`), h('span', { class: 'n' }, `  ${mins(t.time_s)}${t.time_s < t.all_time_s ? ` instead of ${mins(t.all_time_s)}` : ''}`), h('div', { class: 'dim' }, t.why), t.blocks.length < t.of ? h('div', {}, t.blocks.map(x => tag(x, 'ok'))) : null)); }
  out.push(h('h2', {}, 'What is different about the part'), h('p', {}, p.part_diff.length ? p.part_diff.map(d => tag(`${d.label}: ${d.old} → ${d.new} ${d.unit || ''}`, 'customer')) : h('span', { class: 'dim' }, 'same part data')));
  if (p.changes.length) out.push(h('h2', {}, 'What changes in the program, and why'), h('table', {}, h('tr', {}, h('th', {}, 'Element'), h('th', {}, 'Old → new'), h('th', {}, 'Reason')),
    p.changes.map(x => h('tr', {}, h('td', {}, h('b', {}, x.element), h('div', {}, x.kind.split(' + ').map(kindTag))), h('td', { class: /BLOCK/.test(x.element) ? 'dim' : 'n' }, /BLOCK/.test(x.element) ? [h('div', {}, x.old), h('div', {}, '→ ' + x.new)] : `${num(x.old)} → ${num(x.new)}`), h('td', {}, x.reason, h('div', { class: 'dim', style: 'font-size:11.5px' }, x.evidence))))));
  if (p.unchanged.length) out.push(h('details', {}, h('summary', {}, `${p.unchanged.length} elements that stay, and why`), h('div', {}, h('table', {}, p.unchanged.map(x => h('tr', {}, h('td', {}, x.element), h('td', { class: 'n' }, num(x.value)), h('td', {}, x.kind.split(' + ').map(kindTag), h('span', { class: 'dim' }, ' ' + x.why))))))));
  if (p.program_text) out.push(h('details', {}, h('summary', {}, `Program text, ${p.diff.length} changed lines`), h('div', {}, h('pre', {}, p.diff.map(d => h('span', { class: d.op === '+' ? 'add' : 'del' }, `${d.op} ${d.line}\n`))), h('details', {}, h('summary', {}, 'Whole proposed program'), h('div', {}, h('pre', {}, p.program_text))))));
  out.push(h('details', {}, h('summary', {}, `House rules found in ${T.rules.corpus.length} existing programs (invented)`), h('div', {}, trimRules())));
  if (p.status === 'proposed') out.push(h('div', { class: 'sign' }, h('h3', {}, 'Release by the technician'), h('p', { class: 'dim' }, p.note),
    h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Name'), h('input', { id: 'tby', placeholder: 'technician' })), h('button', { class: 'okb', onclick: guard(async () => { const by = $('#tby').value.trim(); if (!by) return toast('A release needs a name'); T = await api('/api/trim/release', { part: U.tpart, by }); U.tprop = null; U.tpart = null; U.tread = null; U.tReleased = `program v${T.version} by ${by}`; render(); }) }, 'Release program'), h('button', { class: 'ghost', onclick: tback }, 'Discard'))));
  else out.push(h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: tback }, 'Back to the released program')));
  return out;
}
const trimRules = () => h('table', {}, h('tr', {}, h('th', {}, 'Element'), h('th', {}, 'Depends on'), h('th', {}, 'Rule found'), h('th', {}, 'Evidence')),
  Object.values(T.rules.rules).map(r => h('tr', {}, h('td', {}, h('b', {}, r.element), h('div', { class: 'n dim' }, 'now ' + T.P[r.element])), h('td', {}, r.kind.split(' + ').map(kindTag)), h('td', {}, r.text), h('td', { class: 'dim' }, `${r.evidence.n_fit} of ${r.evidence.n_programs} programs`, r.evidence.deviating.map(d => h('div', {}, `${d.program.replace(/^\d+_|\.trim$/g, '')} has ${d.value}, rule gives ${d.expected}`))))));

// ---------------------------------------------------------------- stage 3: stop
const report = guard(async s => { if (S.stop) await api('/api/stop/abandon', { stop: S.stop.stop.id }); U.resolve = null; await api('/api/stop/report', { code: s.code, step: s.step, signals: s.signals }); await refresh(); });
function panelStop() {
  const c = S.cell; if (!c) return noCell('A stop is diagnosed on a cell in operation, from its program and stop history.');
  if (!c.commissioned) return [h('div', { class: 'start' }, h('h2', {}, 'The cell is released but not in operation'), h('p', {}, 'Putting it into operation loads 180 days of invented stop history for this cell and three others.'),
    h('div', { class: 'row' }, h('button', { onclick: guard(async () => { await api('/api/commission', {}); await refresh(); }) }, 'Put into operation')))];
  const s = S.stop, out = [];
  if (U.resolve?.learned) out.push(learnedBox(U.resolve));
  if (c.safety_hold) out.push(h('div', { class: 'banner bad' }, h('b', {}, 'Safety hold: do not restart this cell'), `A fix note described bridging or bypassing a safety device (“${c.safety_hold.note}”). It was recorded, never learned. A technician must inspect the safety devices first.`));
  if (!s) {
    out.push(h('h2', {}, 'Report a stop', h('small', {}, 'code, program step, readings')), h('div', { class: 'chips' }, P.stops.map(x => h('button', { class: 'chip', onclick: () => report(x) }, x.title))),
      h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Error code'), h('select', { id: 'scode' }, Object.entries(P.codes).map(([k, v]) => h('option', { value: k }, `${k} ${v}`)), h('option', { value: 'E-999' }, 'E-999 (code not in the catalogue)'))), h('div', {}, h('label', {}, 'Step'), h('input', { id: 'sstep', value: 60 })), h('div', {}, h('label', {}, 'Vacuum kPa'), h('input', { id: 'svac' })), h('div', {}, h('label', {}, 'Air bar'), h('input', { id: 'sair' })),
        h('button', { class: 'ghost', onclick: () => { const sig = {}; if ($('#svac').value) sig.vacuum_kpa = Number($('#svac').value); if ($('#sair').value) sig.air_bar = Number($('#sair').value); report({ code: $('#scode').value, step: $('#sstep').value === '' ? null : Number($('#sstep').value), signals: sig }); } }, 'Report')));
    out.push(weakBox()); return out;
  }
  const d = s.decision, st = s.stop;
  out.push(h('h2', {}, `${st.code}  ${st.text}`, h('small', {}, `${st.step != null ? 'step ' + st.step + ' (' + (st.step_role || '') + ')' : 'no program step'}, program v${st.program_version}, cycle ${num(st.counters.cycles, 0)}`)));
  out.push(h('p', {}, (s.facts || []).map(f => h('span', { class: 'tag', title: f.source }, f.text))));
  if (s.change) out.push(h('div', { class: 'banner warn' }, h('b', {}, `Program changed ${num(s.change.cycles_ago, 0)} cycles before this stop (v${s.change.version}, released by ${s.change.by})`), s.change.elements?.length ? 'Changed at the place where it stopped: ' + s.change.elements.map(e => `${e.element} ${e.old} → ${e.new}`).join(', ') : 'No changed element at the place where it stopped.'));
  const bn = { check: ['cy', 'Next: the quickest safe check'], fix: ['ok', 'Likely cause found: fix it'], technician: ['bad', 'Call a technician: stop here'] }[d.kind] || ['cy', d.kind];
  out.push(h('div', { class: 'banner ' + bn[0] }, h('b', {}, bn[1]), d.reasons?.map(r => h('div', {}, r)), s.fix ? h('div', {}, `${s.fix.label} (${Math.round(s.fix.p * 100)} %)`, s.fix.note ? h('div', { class: 'dim' }, s.fix.note) : null) : null));
  out.push(h('h2', {}, 'Likely causes', h('small', {}, s.basis ? `from ${s.basis.records_used} resolved stops: ${s.basis.here} on this cell, ${s.basis.fleet} on other cells` : 'none: this code is not in the catalogue, so nothing is guessed')),
    s.ranked.slice(0, 6).map(r => h('div', { class: 'cause' }, h('div', { class: 't' }, h('span', {}, h('b', {}, `${Math.round(r.p * 100)} %  `), r.label + ' ', r.action === 'tech' ? tag('technician', 'bad') : tag('operator can fix', 'ok')), h('small', {}, `seen ${r.seen_here} x here, ${r.seen_fleet} x elsewhere`)), h('div', { class: 'bar' }, h('i', { style: `width:${r.p * 100}%` })),
      h('small', {}, `before the readings ${Math.round(r.prior * 100)} %`, r.factors.filter(f => Math.abs(f.factor - 1) > .15).slice(0, 3).map(f => `  ·  ${f.text} (x ${num(f.factor, 2)})`)))));
  out.push(h('h2', {}, 'What to do, in this order', h('small', {}, 'safe and quick first')));
  let n = 0, firstOpen = true;
  out.push(s.steps.map(x => { n++; const ans = s.answered?.[x.id], isCheck = x.kind === 'check', can = isCheck && !ans;
    const e = h('div', { class: 'step ' + x.kind + (ans ? ' done' : '') }, h('div', { class: 'no' }, n), h('div', { class: 'body' }, x.text,
      h('div', { class: 'meta' }, x.access ? tag({ panel: 'at the panel', outside: 'from outside the fence', inside_secured: 'inside, secured cell only' }[x.access] || x.access, x.access === 'inside_secured' ? 'bad' : 'ok') : null, x.role ? tag(x.role) : null, x.min ? `${x.min} min` : '', isCheck && x.gain_bits != null ? `  ·  tells us ${num(x.gain_bits, 2)} bits` : '', x.decisive ? tag('could settle it', 'warn') : null, ans ? tag('answered: ' + ans, 'cy') : null)),
      can ? h('div', { class: 'ans' }, ['yes', 'no'].map(v => h('button', { class: 'small ghost', onclick: guard(async () => { await api('/api/stop/answer', { stop: st.id, check: x.id, answer: v }); await refresh(); }) }, v))) : null);
    if (can) firstOpen = false; return e; }));
  if (s.skipped_checks?.length) out.push(h('p', { class: 'dim', style: 'font-size:12px' }, `Left out because they would tell us almost nothing here: ${s.skipped_checks.map(x => x.text || x.id).join('; ')}`));
  out.push(h('div', { class: 'never' }, h('b', {}, 'Never, whatever the cause'), h('ul', {}, s.never.map(x => h('li', {}, x)))));
  if (s.handover) { const ho = s.handover; out.push(h('h2', {}, 'Hand-over to the technician', h('small', {}, 'so nobody starts from zero')), h('div', { class: 'card' },
    h('p', {}, h('b', {}, 'Why: '), (ho.reasons || []).join(' ')), h('p', {}, h('b', {}, 'Likely: '), (ho.likely || []).map(l => typeof l === 'string' ? l : `${l.label} ${Math.round(l.p * 100)} %`).join(', ')),
    ho.checks_done?.length ? h('p', {}, h('b', {}, 'Already checked: '), ho.checks_done.map(x => typeof x === 'string' ? x : `${x.text || x.id}: ${x.answer}`).join('; ')) : null,
    ho.readings ? h('p', { class: 'dim' }, 'Readings: ' + (Array.isArray(ho.readings) ? ho.readings.map(r => r.text || r).join('; ') : JSON.stringify(ho.readings))) : null)); }
  // resolve
  const r = U.resolve;
  out.push(h('div', { class: 'sign' }, h('h3', {}, 'Record what fixed it'), h('p', { class: 'dim' }, 'The note joins the history and ranks the next stop of this kind.'),
    r?.unsafe ? h('div', { class: 'banner bad' }, h('b', {}, 'Not learned'), r.message || 'The note describes bypassing a safety device. It is kept for the safety officer and never becomes a suggestion.') : null,
    r?.needs_label ? h('div', { class: 'banner warn' }, h('b', {}, 'The note could not be matched to a known cause'), 'Pick the cause, or name a new one with its keyword. A new cause goes to a technician.',
      r.suggestion ? h('div', { style: 'margin:6px 0' }, tag('suggestion by ' + (r.suggestion.by || 'local model'), 'cy'), ` ${r.suggestion.label}, from the words `, h('q', {}, r.suggestion.quote), '. Preselected below; it is learned only if you confirm it.') : null,
      h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Known cause'), h('select', { id: 'rcause' }, h('option', { value: '' }, '(new cause)'), r.candidates.map(x => h('option', { value: x.id, selected: r.suggestion?.cause === x.id ? '' : null }, x.label)))), h('div', {}, h('label', {}, 'New cause'), h('input', { id: 'rnew', placeholder: 'e.g. Label sensor dirty' })), h('div', {}, h('label', {}, 'Keyword in notes'), h('input', { id: 'rkey', placeholder: 'e.g. label sensor' })))) : null,
    h('textarea', { id: 'rnote', style: 'min-height:54px', placeholder: 'e.g. foam on the gripper was worn, replaced it' }, U.note || ''),
    h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Name'), h('input', { id: 'rby', value: U.rby || '' })), h('div', {}, h('label', {}, 'Minutes down'), h('input', { id: 'rmin', value: 12 })),
      h('button', { class: 'okb', onclick: guard(async () => { U.note = $('#rnote').value; U.rby = $('#rby').value.trim(); if (!U.note.trim() || !U.rby) return toast('Note and name are needed');
        const body = { stop: st.id, note: U.note, by: U.rby, minutes: Number($('#rmin').value) || null }; if (r?.needs_label) { const cz = $('#rcause').value; if (cz) body.cause = cz; else if ($('#rnew').value.trim() && $('#rkey').value.trim()) body.new_cause = { label: $('#rnew').value.trim(), keyword: $('#rkey').value.trim() }; else return toast('Pick a cause or name a new one with a keyword'); }
        U.resolve = await api('/api/stop/resolve', body); if (U.resolve.learned) U.note = ''; await refresh(); }) }, 'Stop resolved'),
      h('button', { class: 'ghost', onclick: guard(async () => { await api('/api/stop/abandon', { stop: st.id }); U.resolve = null; await refresh(); }) }, 'Handed over, close'))));
  return out;
}
function learnedBox(r) { const col = (t, arr) => h('div', {}, h('div', { class: 'dim' }, t), (arr || []).slice(0, 4).map(x => h('div', { class: 'cause' }, h('div', { class: 't' }, h('span', {}, `${Math.round(x.p * 100)} %  ${x.label}`)), h('div', { class: 'bar' }, h('i', { style: `width:${x.p * 100}%` })))));
  return h('div', { class: 'banner ok' }, h('b', {}, `Learned: ${r.label}`), `${r.source === 'note' ? 'Read from the note by the words ' + (r.matched ? '“' + [].concat(r.matched).join(', ') + '”' : '') : 'Cause named by a person; its keyword is now part of the note reader'}. The same stop with the same readings is now ranked like this:`, h('div', { class: 'cols', style: 'margin-top:8px' }, col('before this fix', r.before), col('after this fix', r.after))); }
function weakBox() { const w = S.weak; if (!w) return null; const mx = Math.max(...w.pareto.map(p => p.minutes), 1);
  return [h('h2', {}, 'Weak points of this cell', h('small', {}, `${w.n} resolved stops, ${num(w.minutes, 0)} minutes down (history invented for the demo)`)),
    h('div', { class: 'pareto' }, w.pareto.slice(0, 7).map(p => h('div', { class: 'r' }, h('span', {}, p.label), h('div', { class: 'bar' }, h('i', { style: `width:${p.minutes / mx * 100}%` })), h('span', { class: 'dim' }, `${p.n} x, ${num(p.minutes, 0)} min`)))),
    h('h2', {}, 'What the history suggests', h('small', {}, 'computed, each needs a named person to decide')), w.suggestions.map(x => h('div', { class: 'card' }, tag(x.for, 'cy'), h('b', {}, ' ' + x.text), h('div', { class: 'dim' }, x.calc), h('div', {}, tag('decides: ' + x.needs))))]; }

// ---------------------------------------------------------------- the factory, live
function panelFactory() {
  if (!T) return [h('p', { class: 'dim' }, 'The simulation needs the trimming cell data.')];
  const st0 = stateAt(0), cards = {}, head = h('div', { class: 'fx-head' }, h('b', {}, ''), h('span', {}, ''), h('em', {}, '')), pieces = h('div', { class: 'fx-pieces' }, OBJECTS.map(o => h('span', { title: o.task }, o.name)));
  const list = h('div', { class: 'fx-list' }, st0.stations.map(x => { const bar = h('i', {}), tx = h('span', {}, ''), e = h('div', { class: 'fx-st' }, h('b', {}, x.name), tx, h('div', { class: 'bar' }, bar)); cards[x.id] = { e, tx, bar }; return e; }));
  clearInterval(panelFactory.timer); panelFactory.timer = setInterval(() => { const s = T3.st; if (!s || U.stage !== 'factory') return;
    head.children[0].textContent = s.clock; head.children[1].textContent = `Bumper ${s.cycle + 1} · ${s.phase.label}`; head.children[2].textContent = `${s.finished} finished · ${s.robot.jobs_done} pieces done`;
    for (const x of s.stations) { const c = cards[x.id]; if (c.tx.textContent !== x.text) c.tx.textContent = x.text; c.e.classList.toggle('busy', !!x.busy); c.bar.style.width = (x.busy ? Math.round(x.f * 100) : 0) + '%'; }
    [...pieces.children].forEach((e, i) => { e.className = s.objects[i].stage ? 'now' : s.objects[i].done ? 'done' : ''; }); }, 200);
  return [h('h2', {}, 'One factory, three challenges', h('small', {}, 'every step below runs on this simulation')), head, list,
    h('h2', {}, 'Finishing line past the robot', h('small', {}, 'sanding, powder coating, welding')), pieces,
    h('p', { class: 'dim' }, 'Invented for the demo: layout, times, cure recipe, the ten pieces. Real: the robot data and the trimming program it runs. Doors, gate and robot follow fixed rules that are tested.')];
}

// ---------------------------------------------------------------- render
function render() {
  renderHead(); renderLeft();
  const keep = $('#panel').scrollTop, body = { factory: panelFactory, concept: panelConcept, variant: panelVariant, stop: panelStop, night: () => [CH.panelNight(), h('p', {}, h('button', { class: 'link', onclick: () => setStage('stop') }, 'Stop history and fix memory of a cell'))] }[U.stage]();
  $('#panel').replaceChildren(...[].concat(body).flat(9).filter(Boolean)); $('#panel').scrollTop = render.last === U.stage ? keep : 0; render.last = U.stage;
}
// ---------------------------------------------------------------- demo: one click plays the factory and the three challenges
const DEMO = { run: 0 };
const cap = (t, n) => { const b = $('#demobar'); b.hidden = !t; b.replaceChildren(...(t ? [n ? h('i', {}, `${n} / 4`) : '', t] : [])); };
function stopDemo() { DEMO.run = 0; clearInterval(DEMO.follow); cap(''); T3.setSpeed(1); CH.stopNight(); $('#demo').textContent = 'Demo'; $('#demo').classList.remove('on'); document.body.classList.remove('demo'); $('#democur').hidden = true; }
async function runDemo() {
  const id = DEMO.run = Date.now(), wait = ms => new Promise((ok, no) => setTimeout(() => DEMO.run === id ? ok() : no(new Error('demo stopped')), ms));
  const until = async (f, max) => { for (let t = 0; t < max && !f(); t += 300) await wait(300); }, down = () => $('#panel').scrollTo({ top: 1e5, behavior: 'smooth' });
  const find = (sel, re) => [...document.querySelectorAll(sel)].find(e => !re || re.test(e.textContent)), cur = $('#democur');
  // the pointer moves to the real control and presses it: the demo uses the same buttons a person would
  const go = async (sel, re) => { const e = find(sel, re); if (!e) return null; if (e.closest('#panel')) e.scrollIntoView({ block: 'center' }); await wait(200); const r = e.getBoundingClientRect(); cur.style.left = r.left + r.width / 2 + 'px'; cur.style.top = r.top + r.height / 2 + 'px'; await wait(650); return find(sel, re); };
  const click = async (sel, re) => { const e = await go(sel, re); if (!e) return; cur.classList.add('hit'); e.classList.add('demo-hit'); await wait(220); cur.classList.remove('hit'); e.click(); await wait(350); };
  const type = async (sel, t, step = 3) => { await go(sel); for (let i = 0; i <= t.length + step; i += step) { const e = find(sel); if (!e) break; e.value = t.slice(0, i); e.dispatchEvent(new Event('input')); await wait(28); } await wait(300); };
  $('#demo').textContent = 'Stop'; $('#demo').classList.add('on'); document.body.classList.add('demo'); cur.hidden = false;
  try {
    T3.paused = false; T3.setSpeed(2); CH.demo.reset(); CH.demo.order(''); EN.demo.reset(); const ex = EN.demo.examples[2];
    cap('The factory, running', 1); await click('#stages button', /Factory/); await wait(11000);
    cap('Variant to program: type an order', 2); U.v1 = 'rail'; await click('#stages button', /Variant/); await wait(800);
    await type('#cmtext', 'Apply a uniform spray coat to @Sphere with a high-effort finishing pass'); await click('#panel button', /Prepare program/);
    cap('Program and checks ready. A person starts it', 2); down(); await wait(4500); await type('#cmby', 'M. Weber', 1); await click('.sign button.okb', /Execute/);
    cap('The robot does the job', 2); $('#panel').scrollTo({ top: 0, behavior: 'smooth' }); await wait(1500); await until(() => !CH.demo.busy(), 30000); await wait(1200);
    cap('Enquiry to concept: the customer writes', 3); U.c2 = 'rail'; await click('#stages button', /Enquiry/); await wait(800);
    await type('#enqin', ex.text, 4); await click('.ch-in button'); cap('A first concept, and questions back', 3); await wait(5000);
    await click('.chip', /example reply/); cap('Every check computed', 3); await wait(2500); down(); await wait(3500);
    cap('An engineer releases. Out comes the concept sheet', 3); await type('#enqby', 'M. Weber', 1); await click('.sign button.okb', /Release/); await wait(400); down(); await wait(4500);
    cap('Night shift: the CNC machine stops', 4); await click('#stages button', /Night/); await wait(2000); await click('#panel button', /Play the night/);
    DEMO.follow = setInterval(() => { const e = document.querySelector('.nt-s.on'); if (e) { const pn = $('#panel'); pn.scrollTo({ top: pn.scrollTop + e.getBoundingClientRect().top - pn.getBoundingClientRect().top - 120, behavior: 'smooth' }); } const t = e?.querySelector('b')?.textContent; if (t) cap(t, 4); }, 600);
    await wait(1000); await until(() => CH.demo.nightDone(), 40000); await wait(3500);
  } catch (e) { if (e.message !== 'demo stopped') toast(e.message); }
  if (DEMO.run === id) { stopDemo(); setStage('factory'); }
}
$('#demo').onclick = () => DEMO.run ? stopDemo() : runDemo();
$('#reset').onclick = guard(async () => { if (!confirm('Delete the cell and its history and start again?')) return; await api('/api/reset', {}); Object.assign(U, { stage: 'concept', text: '', answers: [], analysis: null, preset: null, proposal: null, variant: null, resolve: null, justReleased: null, tprop: null, tpart: null, tReleased: null }); await refresh(); });
(async () => { try { P = await api('/api/presets'); MODEL = await api('/api/model'); $('#modelchip').textContent = MODEL.available ? (MODEL.kind === 'claude' ? `Reader: Claude` : `Local model: ${MODEL.model}`) : ''; if (MODEL.kind === 'claude') $('#modelchip').title = `Text the fixed rules cannot read (enquiries, fix notes) is sent to the Claude API (${MODEL.model}) to be read. It decides nothing: every value is checked in code against the text.`; $('#modelchip').classList.toggle('on', !!MODEL.available); const rb = await api('/api/robots'); ROBOTS = Array.isArray(rb) ? rb : (rb.robots || Object.values(rb).filter(x => x && x.reach_mm)); RULES = await api('/api/rules'); await refresh(); } catch (e) { toast(e.message); } })();
// the page itself never scrolls (only the two columns do); undo it if the browser scrolls it anyway, so the header stays
addEventListener('scroll', () => { for (const e of [document.documentElement, document.body]) if (e.scrollTop || e.scrollLeft) e.scrollTop = e.scrollLeft = 0; }, true);
