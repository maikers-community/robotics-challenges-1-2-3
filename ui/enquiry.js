// Challenge 2 screen: the customer's text goes in like a chat, a checked cell concept comes out.
// Everything shown is computed by concept-rail.js with fixed rules; no language model is used on this screen.
// The "agents" in the strip are the steps of that computation, named so the road is visible.
import { conceptFor, useCase, RAIL_EXAMPLES } from './concept-rail.js';

const SAFETY = ['Fence all around, one interlocked gate', 'Robot and rail stop when the gate opens', 'Pieces are loaded only with the gate open and the robot at home'];

export function makeEnquiry({ h, tag, toast, render, eur, onPallet, palletExample }) {
  const E = { msgs: [], input: '', res: null, released: null, by: '', showPrice: false };
  const reset = () => Object.assign(E, { msgs: [], input: '', res: null, released: null, showPrice: false });
  const send = () => {
    const t = E.input.trim(); if (!t) return toast('Type or paste the enquiry');
    const full = [...E.msgs.filter(m => m.who === 'customer').map(m => m.text), t].join(' ');
    if (useCase(full) === 'pallet') { reset(); return onPallet(full); }
    E.msgs.push({ who: 'customer', text: t }); E.input = ''; E.released = null; E.res = conceptFor(full); E.msgs.push({ who: 'optimus', res: E.res }); render();
  };
  const release = by => { if (!E.res?.best) return; E.released = { by, at: new Date().toISOString().slice(0, 16).replace('T', ' ') }; render(); };
  const dec = r => r.questions.filter(q => q.kind === 'decides');
  const answer = r => { const b = r.best, q = dec(r);
    if (r.status === 'needs_input') return [h('b', {}, 'I need one thing before I can compute.'), h('ul', {}, q.slice(0, 1).map(x => h('li', {}, x.question)))];
    if (r.status === 'infeasible') return [h('b', {}, 'This does not fit as written.'), h('ul', {}, r.hints.map(x => h('li', {}, x)))];
    const line = `${b.robot.maker} ${b.robot.model} on a ${b.rail_m} m rail · ${b.per_hour} pieces per hour · ${eur(r.price.lo)} to ${eur(r.price.hi)}`;
    if (r.status === 'open_questions') return [h('b', {}, 'A first concept, on assumptions.'), h('p', {}, line), h('p', {}, 'To make it firm, please answer:'), h('ul', {}, q.map(x => h('li', {}, x.question)))];
    return [h('b', {}, 'Concept ready for the engineer.'), h('p', {}, line)]; };
  const strip = r => { const n = r ? Object.keys(r.stated).length : 0, q = r ? dec(r).length : 0, ok = r?.checks.filter(k => k.ok).length;
    const st = [['Use-case Sorter', r ? 'robot on a rail' : 'waiting for text', r ? 'ok' : ''], ['Enquiry Reader', r ? `${n} figures read` : '', r ? 'ok' : ''], ['Question Writer', r ? (q ? `${q} questions back` : 'nothing missing') : '', r ? (q ? 'warn' : 'ok') : ''],
      ['Cell Calculator', r?.checks.length ? `${ok} of ${r.checks.length} checks` : '', r?.checks.length ? (ok === r.checks.length ? 'ok' : 'bad') : ''], ['Cost Estimator', r?.price ? `${eur(r.price.lo)} to ${eur(r.price.hi)}` : '', r?.price ? 'ok' : ''],
      ['Engineer', E.released ? `released by ${E.released.by}` : r?.best ? 'checks and releases' : 'person', E.released ? 'ok' : r?.best ? 'now' : '', true]];
    return h('div', { class: 'pl', title: 'The steps of the computation. Fixed rules, no language model.' }, st.map(([a, b, c, p]) => h('div', { class: 'pl-s ' + c + (p ? ' person' : '') }, h('b', {}, a), h('span', {}, b || ' ')))); };
  const sheet = r => { const b = r.best; return [`CELL CONCEPT · released by ${E.released.by}, ${E.released.at}`, `Robot: ${b.robot.maker} ${b.robot.model} on a ${b.rail_m} m floor rail`, `Tools: ${b.tools.join(', ')}`, `Layout: ${b.pieces} stations in two rows, ${b.footprint[0]} x ${b.footprint[1]} m`,
    `Rate: ${b.per_hour} pieces per hour (${b.per_piece_s} s per piece)`, `Safety: ${SAFETY.join('; ')}`, `Price range: ${eur(r.price.lo)} to ${eur(r.price.hi)} (invented price list)`, ...(r.assumptions.length ? ['Assumed: ' + r.assumptions.map(a => a.text).join('; ')] : []), 'Open for the engineer: ' + r.engineer_items.map(x => x.why).join('; ')].join('\n'); };

  function panel() {
    const r = E.res, b = r?.best, open = r && r.status !== 'concept_ready', out = [];
    const ta = h('textarea', { id: 'enqin', placeholder: E.msgs.length ? 'Answer for the customer …' : 'Paste what the customer wrote …', oninput: e => { E.input = e.target.value; }, onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } } }); ta.value = E.input;
    out.push(h('h2', {}, 'Customer enquiry', h('small', {}, 'text in, checked concept out')));
    if (!E.msgs.length) out.push(h('div', { class: 'chips' }, RAIL_EXAMPLES.map(x => h('button', { class: 'chip', onclick: () => { E.input = x.text; send(); } }, x.title)), palletExample() ? h('button', { class: 'chip', onclick: () => { E.input = palletExample().text; send(); } }, 'Palletising cartons (other type)') : null));
    else out.push(h('div', { class: 'ch' }, E.msgs.map(m => m.who === 'customer' ? h('div', { class: 'ch-m me' }, m.text) : h('div', { class: 'ch-m' }, h('em', {}, 'Optimus'), answer(m.res)))));
    const hint = RAIL_EXAMPLES.find(x => x.reply && E.msgs[0]?.text === x.text && E.msgs.length === 2);
    out.push(h('div', { class: 'ch-in' }, ta, h('button', { onclick: send }, 'Send')), h('div', { class: 'row' }, hint ? h('button', { class: 'chip', onclick: () => { E.input = hint.reply; send(); } }, 'Use the example reply') : null, E.msgs.length ? h('button', { class: 'link', onclick: () => { reset(); render(); } }, 'New enquiry') : null));
    out.push(strip(r));
    if (!r) return out;
    const st = Object.entries(r.stated), nm = { tasks: 'Processes', pieces: 'Pieces', size: 'Largest piece', rate: 'Rate', space: 'Floor space', budget: 'Budget' }, show = (k, v) => k === 'tasks' ? v.join(', ') : k === 'size' ? v.join(' x ') + ' m' : k === 'space' ? v.join(' x ') + ' m' : k === 'rate' ? v + ' per hour' : k === 'budget' ? eur(v) : v;
    if (st.length) out.push(h('h2', {}, 'Read from the text'), h('table', {}, st.map(([k, v]) => h('tr', {}, h('td', {}, nm[k]), h('td', {}, h('b', {}, show(k, v.value))), h('td', { class: 'dim' }, `“${v.quote}”`)))));
    if (r.assumptions.length) out.push(h('p', {}, r.assumptions.map(a => tag('assumed: ' + a.text, 'warn'))));
    if (b) { out.push(h('h2', {}, 'Cell concept', h('small', {}, 'smallest robot that passes every check')),
      h('table', {}, [['Robot', `${b.robot.maker} ${b.robot.model} · ${b.robot.payload_kg} kg · ${b.robot.reach_mm} mm`], ['Tools', b.tools.join(', ') + (b.tools.length > 1 ? ' · tool changer' : '')], ['Layout', `${b.pieces} stations in two rows · ${b.rail_m} m rail`], ['Floor space', `${b.footprint[0]} x ${b.footprint[1]} m`],
        ['Rate', `${b.per_hour} pieces per hour · ${b.per_piece_s} s per piece`], ['Safety', SAFETY.join(' · ')], ['Price range', [h('b', {}, `${eur(r.price.lo)} to ${eur(r.price.hi)}`), r.price.budget ? tag(r.price.budget.text, r.price.budget.ok ? 'ok' : 'warn') : null, ' ', h('button', { class: 'link', onclick: () => { E.showPrice = !E.showPrice; render(); } }, E.showPrice ? 'hide items' : 'show items')]]].map(([a, v]) => h('tr', {}, h('td', { class: 'dim' }, a), h('td', {}, v)))));
      if (E.showPrice) out.push(h('table', {}, r.price.items.map(i => h('tr', {}, h('td', {}, i.name), h('td', { class: 'n' }, `${eur(i.lo)} to ${eur(i.hi)}`)))), h('p', { class: 'dim' }, 'Every price is invented for the demo.')); }
    if (r.rejected.length && b) out.push(h('p', { class: 'dim' }, 'Ruled out: ' + r.rejected.map(x => `${x.robot} (${x.fails.map(f => f.id).join(', ')})`).join(' · ')));
    if (r.engineer_items.length && b) out.push(h('h2', {}, 'For the engineer', h('small', {}, 'not derived here')), h('ul', {}, r.engineer_items.map(x => h('li', {}, x.why))));
    if (b && !E.released) out.push(h('div', { class: 'sign' }, h('h3', {}, 'Release by a person'), h('p', { class: 'dim' }, open ? 'Questions are open: releasing means accepting the assumptions.' : 'Nothing goes to the customer until an engineer releases it.'),
      h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Engineer'), h('input', { id: 'enqby', value: E.by, placeholder: 'name', oninput: e => { E.by = e.target.value; } })), h('button', { class: 'okb', onclick: () => { if (!E.by.trim()) return toast('Releasing needs a name'); release(E.by.trim()); } }, open ? 'Release on assumptions' : 'Release concept'))));
    if (b && E.released) { const txt = sheet(r); out.push(h('div', { class: 'banner ok' }, h('b', {}, `Released by ${E.released.by}`), E.released.at), h('h2', {}, 'Concept sheet', h('small', {}, 'the output')), h('pre', { class: 'ch-sheet' }, txt), h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => navigator.clipboard?.writeText(txt).then(() => toast('Copied')) }, 'Copy'))); }
    out.push(h('p', { class: 'dim' }, 'Read and computed by fixed rules, no language model. Robot figures are from memory, not checked against the datasheet. Tool data, clearances, process speeds and prices are invented. The release is kept in this browser tab only.'));
    return out;
  }
  const demo = { type: t => { E.input = t; const e = document.querySelector('#enqin'); if (e) e.value = t; }, send, release: by => { E.by = by; release(by); }, reset: () => { reset(); render(); }, examples: RAIL_EXAMPLES };
  return { panel, checks: () => E.res?.checks || [], title: () => E.res?.best ? `Concept: ${E.res.best.robot.maker} ${E.res.best.robot.model} on a rail${E.released ? ' · released' : ''}` : 'KUKA cell: robot on a rail', demo };
}
