// Two screens that run on the factory simulation.
//  1. Command: a typed order for a piece on the rail becomes a robot job. The job is read by fixed rules in the
//     browser, checked in code, and starts only when a person presses Execute (or at once in autonomous mode).
//  2. Night shift: the schedule of the machines, the agents that would look after it, and one worked example of a
//     CNC stop. This screen is a SCRIPTED DEMONSTRATION: no agents run behind it, and its data is invented.
import { OBJECTS, JOB, jobSeconds, jobChecks, operatorState, cncStopped } from './factory-sim.js';

const TASKS = [['Sanding', /sand|polish|smooth|grind/i, 'sanding disc', 'orbital pass over the top surface'], ['Powder coating', /coat|spray|paint|powder/i, 'spray gun', 'even sweeps 170 mm above the surface'], ['Welding', /weld|seam|torch/i, 'welding torch', 'two straight seams, torch off between them']];
const WORDS = { one: 1, once: 1, two: 2, twice: 2, double: 2, three: 3, four: 4, five: 5 };

/** read a typed order with fixed rules: which piece, which task, how many passes */
export function readCommand(text) {
  const t = String(text || ''), low = t.toLowerCase(), notes = [];
  const named = OBJECTS.map((o, i) => ({ i, at: low.indexOf('@' + o.name.toLowerCase()), any: low.indexOf(o.name.toLowerCase()) })).filter(x => x.any >= 0).sort((a, b) => (b.at >= 0) - (a.at >= 0) || a.any - b.any);
  const index = named.length ? named[0].i : -1, rest = index < 0 ? low : low.split(OBJECTS[index].name.toLowerCase()).join(' '), hit = TASKS.find(x => x[1].test(rest));
  let task = hit?.[0] || null, passes = 1;
  const m = low.match(/(\d+|one|two|three|four|five|double)\s*(?:x\s*)?(?:pass|coat|layer|time)/) || low.match(/\b(twice|once)\b/);
  if (m) passes = Number(m[1]) || WORDS[m[1]] || 1; else if (/high[- ]effort|thorough/.test(low)) { passes = 2; notes.push('"high-effort" read as 2 passes'); }
  if (!task && index >= 0) { task = OBJECTS[index].task; notes.push(`no task in the text: the usual one for this piece is assumed`); }
  if (/\bcut|trim/.test(low) && !hit) notes.push('cutting is the bumper trimming program, see the second tab');
  return { index, task, passes, notes, missing: index < 0 ? 'Which piece? Name one of the ten.' : null };
}

const fmt = s => s.toFixed(1) + ' s';
function programLines(job) {
  const o = OBJECTS[job.index], tk = TASKS.find(x => x[0] === job.task) || [], d = Math.abs(o.x).toFixed(1);
  return [['Rail', `drive ${d} m to ${o.name}`, JOB.travel_s], ['Scan', 'find the piece and its top surface', JOB.scan_s], ['Tool', tk[2] || '?', 0],
    ['Work', `${tk[3] || job.task}${job.passes > 1 ? ` · ${job.passes} passes` : ''}`, JOB.pass_s * job.passes], ['Lift', 'clear the piece', JOB.lift_s], ['Rail', 'drive home', JOB.home_s]];
}

// ------------------------------------------------------------------------------------------------ night shift data (invented)
const AGENTS = {
  planner: ['Night Planner', 'keeps the schedule'], watch: ['Machine Watch', 'reads signals and alarms'], reader: ['Fault Reader', 'finds the cause'],
  writer: ['Program Writer', 'corrects the program'], check: ['Safety Check', 'computed limits, no model'], restart: ['Restart Operator', 'restarts, measures'],
  report: ['Shift Report', 'writes the morning note'], lead: ['Shift lead', 'person'],
  kuka: ['KUKA robot', ''], cnc: ['CNC machine', ''], autoclave: ['Autoclave', ''], agv: ['Transport', ''],
};
const POS = { planner: [450, 40], report: [680, 40], lead: [840, 40], watch: [90, 150], reader: [250, 150], writer: [410, 150], check: [570, 150], restart: [730, 150], kuka: [90, 275], cnc: [250, 275], autoclave: [410, 275], agv: [570, 275] };
const EDGES = {
  bus: 'M90,253 V225 M250,253 V225 M410,253 V225 M570,253 V225 M90,225 H730 M90,172 V225 M730,172 V225',
  'watch-planner': 'M90,128 V40 H385', 'planner-reader': 'M450,62 V100 H250 V128', 'planner-writer': 'M450,62 V100 H410 V128', 'planner-check': 'M450,62 V100 H570 V128', 'planner-restart': 'M450,62 V100 H730 V128',
  'reader-writer': 'M315,150 H345', 'writer-check': 'M475,150 H505', 'check-restart': 'M635,150 H665', 'planner-report': 'M515,40 H615', 'report-lead': 'M745,40 H790',
};
const NIGHT = [22 * 60, 30 * 60];                      // 22:00 to 06:00
const T = (h, m = 0) => (h < 12 ? h + 24 : h) * 60 + m;
const PLAN = replanned => [
  ['kuka', 'KUKA robot', [[T(22), T(0, 40), 'Trim 4 bumpers A'], [T(0, 40), T(3), 'Finish 10 pieces on the line'], [T(3), T(5, 40), 'Trim 4 bumpers B']]],
  ['cnc', 'CNC machine', replanned ? [[T(22), T(1, 30), '24 brackets BR-12'], [T(1, 30), T(4, 13), '16 hinge plates HP-3'], [T(4, 13), T(5, 43), '12 clamp blocks']] : [[T(22), T(1, 30), '24 brackets BR-12'], [T(1, 30), T(4), '16 hinge plates HP-3'], [T(4), T(5, 30), '12 clamp blocks']]],
  ['autoclave', 'Autoclave', [[T(22, 10), T(1, 10), 'Cure batch 1'], [T(1, 40), T(4, 40), 'Cure batch 2']]],
  ['agv', 'Transport', [[T(22), T(22, 10), ''], [T(1, 10), T(1, 40), ''], [T(4, 40), T(4, 55), '']]],
];
const STEPS = [
  { at: '01:42', who: 'watch', on: ['cnc', 'watch'], edges: ['bus'], title: 'CNC machine stopped', text: 'Alarm 4062 at block N0180, hinge plate 1 of 16. Spindle off. Robot and autoclave keep running.' },
  { at: '01:42', who: 'planner', on: ['planner'], edges: ['watch-planner', 'planner-reader'], title: 'CNC jobs paused', text: 'Everything else continues. Fault Reader gets the alarm, the program and the CAD file.' },
  { at: '01:43', who: 'reader', on: ['reader'], edges: ['planner-reader'], title: 'Cause: an error in the CAD file', text: 'Alarm 4062 means the tool path enters a clamp. N0180 mills the slot to 48 mm; clamp 2 starts at 47 mm. The released drawing says 45 mm. CAD revision C is wrong, the machine is fine.',
    detail: [['Alarm', '4062 · path enters protected zone (clamp 2)'], ['CAD rev C', 'slot length 48.0 mm'], ['Drawing HP-3', 'slot length 45.0 mm']] },
  { at: '01:46', who: 'writer', on: ['writer'], edges: ['reader-writer'], title: 'Program corrected to the drawing', text: 'One block changes. Program O1311 version 2.', code: [['-', 'N0180 G1 X45.000 F600   (slot end 48.0)'], ['+', 'N0180 G1 X42.000 F600   (slot end 45.0)']] },
  { at: '01:47', who: 'check', on: ['check'], edges: ['writer-check'], title: 'Checks pass', text: 'Computed against the night limits the shift lead set.',
    checks: [['Clamp clearance', '2.0 mm ≥ 1.5 mm'], ['Changed blocks', '1 of at most 5'], ['Tool and feed', 'unchanged'], ['Geometry', 'back to the released drawing']] },
  { at: '01:48', who: 'restart', on: ['restart', 'cnc'], edges: ['check-restart', 'bus'], title: 'CNC machine restarted', text: 'Alarm reset, restart at N0160 at half feed. First plate measured: slot 45.02 mm, tolerance ± 0.05. Full speed from 01:55.' },
  { at: '01:55', who: 'planner', on: ['planner'], edges: ['planner-restart'], title: 'Schedule moved by 13 minutes', text: 'Hinge plates end 04:13, clamp blocks 05:43. Everything is still done by 06:00.' },
  { at: '06:00', who: 'report', on: ['report', 'lead'], edges: ['planner-report', 'report-lead'], title: 'Morning note for the shift lead', text: 'One stop, 13 minutes. Cause: CAD revision C. Program version 2 ran under the night limits. Open for a person: correct the CAD file, confirm version 2.' },
];
const CNC_DOWN = i => i >= 0 && i < 5;

export function makeChallenges({ h, tag, toast, T3, render }) {
  const C = { text: 'Surface-sand @Table top with a smooth orbital pass', mode: 'person', draft: null, job: null, done: [], log: [], by: '' };
  const N = { i: -1, playing: false };
  let timer = null, nightTimer = null;
  const opts = () => ({ trimMin: T3.trimMin });

  // ---------------------------------------------------------------- challenge 1: command, check, execute
  const start = by => { const d = C.draft; if (!d || d.blocked) return; C.job = { ...d.job, start: null, by }; C.log.unshift({ ...d.job, by, text: d.text, state: 'waiting' }); C.draft = null; render(); };
  const prepare = () => {
    const text = C.text.trim(); if (!text) return toast('Type what the robot should do');
    if (C.job) return toast('The robot is still on a job');
    const r = readCommand(text), job = { index: r.index, task: r.task, passes: r.passes };
    if (r.missing) { C.draft = { text, missing: r.missing, notes: r.notes }; return render(); }
    const checks = jobChecks(job, T3.simT, opts()), blocked = checks.some(k => !k.ok && !k.wait);
    if (!blocked && C.done.includes(r.index)) r.notes.push('this piece was already worked on: it gets another pass');
    C.draft = { text, job, checks, blocked, notes: r.notes };
    if (C.mode === 'auto' && !blocked) return start('autonomous mode'); render();
  };
  const tick = live => () => {
    const st = T3.st, j = C.job; if (!st) return;
    if (j && j.start == null && jobChecks(j, T3.simT, opts()).every(k => k.ok)) { j.start = T3.simT; C.log[0].state = 'running'; }
    if (j && st.robot.finished) { C.done.push(j.index); C.log[0].state = 'done'; C.job = null; return render(); }
    const rj = st.robot.job;
    live.className = 'cm-live' + (j ? ' on' : ''); live.textContent = !j ? (C.draft && !C.draft.missing ? 'Program ready · waiting for a person' : 'Robot waiting for a command')
      : j.start == null ? 'Released · waiting until the cell is closed and free' : rj ? `${({ travel: 'Driving to', scan: 'Scanning', work: rj.task + ' ·', lift: 'Done ·' })[rj.stage]} ${rj.name}${rj.stage === 'work' && j.passes > 1 ? ` · pass ${rj.pass} of ${j.passes}` : ''}` : 'Driving home';
  };
  function panelCommand() {
    const d = C.draft, ta = h('textarea', { id: 'cmtext', placeholder: 'Sand @Table top …', oninput: e => { C.text = e.target.value; } }); ta.value = C.text;
    const live = h('div', { class: 'cm-live' }, ''); clearInterval(timer); timer = setInterval(tick(live), 200); tick(live)();
    const out = [h('h2', {}, 'Tell the robot what to do', h('small', {}, 'a new piece or task becomes a program, a person starts it')),
      h('div', { class: 'seg' }, [['person', 'Person checks'], ['auto', 'Autonomous']].map(([k, t]) => h('button', { class: C.mode === k ? 'on' : '', onclick: () => { C.mode = k; render(); } }, t))),
      ta, h('div', { class: 'fx-pieces cm-pick' }, OBJECTS.map((o, i) => h('span', { class: C.done.includes(i) ? 'done' : '', title: 'usual task: ' + o.task, onclick: () => { C.text = (C.text.trim() ? C.text.trim() + ' ' : '') + '@' + o.name; render(); } }, o.name))),
      h('div', { class: 'row' }, h('button', { onclick: prepare }, C.mode === 'auto' ? 'Prepare and run' : 'Prepare program'), live)];
    if (C.mode === 'auto') out.push(h('p', { class: 'dim' }, 'Autonomous: a program that passes every check starts without a person. A failed check still stops it.'));
    if (d?.missing) out.push(h('div', { class: 'banner warn' }, h('b', {}, d.missing), d.notes.join(' · ')));
    else if (d) { const lines = programLines(d.job), o = OBJECTS[d.job.index];
      out.push(h('h2', {}, `Program ready: ${d.job.task} · ${o.name}`, h('small', {}, `${fmt(jobSeconds(d.job.passes))} on screen · nothing moves until it is started`)),
        d.notes.length ? h('p', {}, d.notes.map(n => tag(n, 'warn'))) : null,
        h('table', { class: 'cm-prog' }, lines.map(([a, b, s], i) => h('tr', {}, h('td', { class: 'dim' }, i + 1), h('td', {}, h('b', {}, a)), h('td', {}, b), h('td', { class: 'n dim' }, s ? fmt(s) : '')))),
        h('div', { class: 'cm-checks' }, d.checks.map(k => h('div', { class: k.ok ? 'ok' : k.wait ? 'wait' : 'bad' }, h('b', {}, (k.ok ? '✓ ' : k.wait ? '… ' : '✕ ') + k.label), h('span', {}, k.text)))),
        d.blocked ? h('div', { class: 'sign' }, h('h3', {}, 'Cannot be started'), h('p', { class: 'dim' }, 'A check fails. Neither a person nor the autonomous mode can run this program.'))
          : h('div', { class: 'sign' }, h('h3', {}, 'Check and start'), h('p', { class: 'dim' }, 'The robot does nothing until a named person starts the program.'),
            h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Checked by'), h('input', { id: 'cmby', value: C.by, placeholder: 'name', oninput: e => { C.by = e.target.value; } })),
              h('button', { class: 'okb', onclick: () => { if (!C.by.trim()) return toast('Starting needs a name'); start(C.by.trim()); } }, 'Execute'), h('button', { class: 'ghost', onclick: () => { C.draft = null; render(); } }, 'Discard')))); }
    else if (!C.log.length) out.push(h('div', { class: 'chips' }, ['Apply a uniform spray coat to @Sphere with a high-effort finishing pass', 'Run a precise edge weld along @Container, two straight seams', 'Sand @Incline ramp twice'].map(x => h('button', { class: 'chip', onclick: () => { C.text = x; render(); } }, x))));
    if (C.log.length) out.push(h('h2', {}, 'Jobs', h('small', {}, 'who started what')), h('table', {}, C.log.map(l => h('tr', {}, h('td', {}, h('b', {}, `${l.task} · ${OBJECTS[l.index].name}`), h('div', { class: 'dim' }, l.text)), h('td', {}, tag(l.by, l.by === 'autonomous mode' ? 'warn' : 'cy')), h('td', {}, tag(l.state, l.state === 'done' ? 'ok' : ''))))));
    out.push(h('p', { class: 'dim' }, 'The order is read by fixed rules in the browser, not by a language model. Pieces, tasks and times are invented. Tool change is not modelled.'));
    return out;
  }

  // ---------------------------------------------------------------- challenge 3: night shift (scripted)
  const setStep = i => { N.i = i; render(); };
  const stop = () => { N.playing = false; clearInterval(nightTimer); };
  const play = () => { stop(); N.playing = true; N.i = -1; render(); nightTimer = setInterval(() => { if (N.i >= STEPS.length - 1) { stop(); return render(); } N.i++; render(); }, 2600); };
  const sv = (name, attrs = {}, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', name); for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v); for (const k of kids.flat()) if (k != null) e.append(k); return e; };
  function topology() {
    const s = STEPS[N.i], on = new Set(s?.on || []), eOn = new Set(s?.edges || []), seen = new Set(STEPS.slice(0, Math.max(0, N.i)).map(x => x.who));
    const node = id => { const [x, y] = POS[id], [name, role] = AGENTS[id], mach = ['kuka', 'cnc', 'autoclave', 'agv'].includes(id), w = id === 'lead' ? 100 : 130, hh = 44;
      const cls = 'tp-n' + (mach ? ' mach' : id === 'lead' ? ' person' : '') + (on.has(id) ? ' on' : seen.has(id) ? ' seen' : '') + (id === 'cnc' && CNC_DOWN(N.i) ? ' alarm' : '');
      return sv('g', { class: cls }, sv('rect', { x: x - w / 2, y: y - hh / 2, width: w, height: hh, rx: mach ? 4 : 22 }), sv('text', { x, y: role ? y - 2 : y + 4, class: 'nm' }, name),
        role || mach ? sv('text', { x, y: y + 12, class: 'rl' }, mach ? (id === 'cnc' && CNC_DOWN(N.i) ? 'stopped · alarm 4062' : 'running') : role) : null); };
    return h('div', { class: 'tp' }, h('div', { class: 'tp-h' }, h('b', {}, 'Agents for the night shift'), h('span', {}, s ? `${s.at} · ${AGENTS[s.who][0]}` : 'all quiet')),
      sv('svg', { viewBox: '0 0 900 305', class: 'tp-svg' }, Object.entries(EDGES).map(([k, d]) => sv('path', { d, class: 'tp-e' + (eOn.has(k) ? ' on' : '') })), sv('text', { x: 744, y: 221, class: 'rl', 'text-anchor': 'start' }, 'machine network'), Object.keys(POS).map(node)));
  }
  // The computed part of challenge 3: night/shift.mjs replays the recorded stops with the stop engine (GET /api/night).
  let replay = null;
  function measured() {
    if (replay === null) { replay = false; fetch('/api/night').then(r => r.json()).then(j => { replay = Array.isArray(j) ? j : false; render(); }).catch(() => {}); }
    if (!replay) return [];
    const o = replay[0].outcome, e = replay[0].error_rate, n = v => Math.round(v).toLocaleString('en');
    return [h('h2', {}, 'Measured on the recorded stops', h('small', {}, `${replay[0].stops} stops of the palletising cell, each diagnosed only from the stops before it`)),
      h('table', {}, h('tr', {}, ['Watch every', 'Standing without', 'Standing with', 'Saved'].map(t => h('th', {}, t))),
        replay.map(x => h('tr', {}, h('td', {}, x.interval_min + ' min'), h('td', {}, n(x.downtime_min.without) + ' min'), h('td', {}, n(x.downtime_min.with) + ' min'), h('td', {}, h('b', {}, x.downtime_min.saved_pct + ' %'))))),
      h('p', { class: 'dim' }, `${o.fixed_by_operator} fixed by the operator with the computed steps, ${o.handed_to_technician_rightly} handed to a technician, ${o.wrong_fix} wrong fixes (${e.wrong_fix_pct_of_fixes} % of the fixes tried). Computed by the stop engine on invented history; "without" assumes the cell stands until 06:00. Nothing is restarted without a person.`)];
  }
  function panelNight() {
    const i = N.i, s = STEPS[i], now = s ? T(...s.at.split(':').map(Number)) : T(1, 30), span = NIGHT[1] - NIGHT[0], pc = m => ((m - NIGHT[0]) / span * 100).toFixed(2) + '%';
    const down = CNC_DOWN(i), status = { kuka: ['Finishing pieces on the line', 1], cnc: i < 0 ? ['Milling hinge plates HP-3', 1] : down ? ['Stopped · alarm 4062', 0] : i === 5 ? ['Restarted · half feed', 1] : ['Milling hinge plates · program v2', 1], autoclave: [now < T(1, 40) ? 'Loading batch 2' : 'Curing batch 2', 1], agv: ['Waiting', 1] };
    if (i === 7) Object.assign(status, { kuka: ['Night jobs done', 1], cnc: ['Night jobs done', 1], autoclave: ['Open, empty', 1] });
    const gantt = h('div', { class: 'gt' }, h('div', { class: 'gt-ax' }, [22, 0, 2, 4, 6].map(x => h('span', { style: `left:${pc(T(x))}` }, String(x).padStart(2, '0')))),
      PLAN(i >= 6).map(([id, name, blocks]) => h('div', { class: 'gt-r' }, h('b', {}, name), h('div', { class: 'gt-t' }, blocks.map(([a, b, t]) => h('i', { class: (b <= now ? 'past' : '') + (t ? '' : ' thin'), style: `left:${pc(a)};width:${pc(b + NIGHT[0] - a)}`, title: t }, t)),
        id === 'cnc' && i >= 0 ? h('u', { style: `left:${pc(T(1, 42))};width:${pc(NIGHT[0] + 13)}`, title: 'stop, 13 minutes' }) : null))),
      h('div', { class: 'gt-now', style: `left:calc(96px + (100% - 96px) * ${(now - NIGHT[0]) / span})` }));
    return [h('h2', {}, 'Night shift, 22:00 to 06:00', h('small', {}, 'nobody in the hall · the agents keep the plan running')),
      h('div', { class: 'row' }, h('button', { onclick: N.playing ? () => { stop(); render(); } : play }, N.playing ? 'Pause' : i >= 0 ? 'Play again' : 'Play the night'), i >= 0 ? h('button', { class: 'ghost', onclick: () => { stop(); setStep(-1); } }, 'Back to the plan') : null, h('div', { class: 'cm-live' + (down ? ' bad' : ' on') }, s ? `${s.at} · ${s.title}` : '01:30 · all machines running')),
      h('div', { class: 'fx-list nt-m' }, Object.entries(status).map(([id, [t, ok]]) => h('div', { class: 'fx-st' + (ok ? ' busy' : ' alarm') }, h('b', {}, AGENTS[id][0]), h('span', {}, t)))),
      h('h2', {}, 'Scheduled for tonight'), gantt,
      h('h2', {}, 'A stop at 01:42', h('small', {}, 'read the alarm, find the cause, correct the program, restart')),
      h('div', { class: 'nt-steps' }, STEPS.map((x, k) => h('div', { class: 'nt-s' + (k === i ? ' on' : k < i ? ' past' : ''), onclick: () => { stop(); setStep(k); } }, h('em', {}, x.at), h('div', {}, h('b', {}, x.title), h('span', { class: 'who' }, AGENTS[x.who][0]),
        k <= i ? [h('p', {}, x.text), x.detail ? h('table', {}, x.detail.map(([a, b]) => h('tr', {}, h('td', { class: 'dim' }, a), h('td', {}, b)))) : null,
          x.code ? h('pre', {}, x.code.map(([op, l]) => h('span', { class: op === '+' ? 'add' : 'del' }, `${op} ${l}\n`))) : null,
          x.checks ? h('div', { class: 'cm-checks' }, x.checks.map(([a, b]) => h('div', { class: 'ok' }, h('b', {}, '✓ ' + a), h('span', {}, b)))) : null] : null)))),
      ...measured(),
      h('p', { class: 'dim' }, 'A scripted demonstration in the interface: no agents run behind it yet. Schedule, alarm code, program and measurements are invented. Outside the night limits the agents would stop and wait for a person.')];
  }
  const modify = stage => stage === 'night' ? (st => CNC_DOWN(N.i) ? cncStopped(st, 'Stopped · alarm 4062') : st) : stage === 'command' ? (st => operatorState(st, C.job, C.done)) : null;
  const leave = () => { clearInterval(timer); };
  // handles for the Demo button: the same functions the buttons call
  const demo = { order: t => { C.draft = null; C.mode = 'person'; C.text = t; render(); }, prepare, execute: by => { C.by = by; start(by); }, busy: () => !!C.job || !!C.draft, playNight: play, nightDone: () => !N.playing && N.i >= STEPS.length - 1, reset: () => { stop(); N.i = -1; C.draft = null; } };
  return { panelCommand, panelNight, topology, modify, leave, stopNight: stop, demo };
}
