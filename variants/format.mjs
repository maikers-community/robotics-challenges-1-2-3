// RCP 1 — a neutral, documented text format for robot cell programs (see README). Parse and serialise.
const f1 = v => (Math.round(v * 10) / 10).toString();
export const STEP_TEMPLATE = [
  [10, 'MOVEJ home'],
  [20, 'WAIT part_present=1 TIMEOUT 30 ERR E-201'],
  [30, 'MOVEJ pick_above'],
  [40, 'MOVEL pick SPEED speed_pick'],
  [50, 'SET vacuum=1'],
  [60, 'WAIT vacuum_ok=1 TIMEOUT vac_timeout ERR E-101'],
  [70, 'MOVEL pick_above'],
  [80, 'MOVEJ clear'],
  [90, 'MOVEJ slot+place_above'],
  [100, 'MOVEL slot+place SPEED speed_place'],
  [110, 'SET vacuum=0'],
  [120, 'WAIT vacuum_ok=0 TIMEOUT 0.5 ERR E-103'],
  [130, 'MOVEL slot+place_above'],
  [140, 'NEXT slot ON_FULL pallet_change'],
  [150, 'GOTO 20'],
];
/** which program element each step uses: links a stop at a program line back to the cell model */
export const STEP_ROLE = { 10: 'home', 20: 'wait_part', 30: 'pick_above', 40: 'pick', 50: 'grip', 60: 'grip', 70: 'pick_above', 80: 'clear', 90: 'place_above', 100: 'place', 110: 'release', 120: 'release', 130: 'place_above', 140: 'pattern', 150: 'loop' };
export const STEP_PHASE = { 10: 'idle', 20: 'idle', 30: 'pick', 40: 'pick', 50: 'pick', 60: 'pick', 70: 'transit', 80: 'transit', 90: 'transit', 100: 'place', 110: 'place', 120: 'place', 130: 'place', 140: 'idle', 150: 'idle' };

export function serialise(p) {
  const L = ['# RCP 1 - neutral robot cell program. Units mm, deg, mm/s, s. Positions are TCP positions in the named frame.',
    `PROGRAM ${p.name}`, `CELL ${p.cell}`, `PART ${p.part}`, `GRIPPER ${p.gripper}`, `VERSION ${p.version}`];
  for (const [n, fr] of Object.entries(p.frames)) L.push(`FRAME ${n} ${f1(fr.x)} ${f1(fr.y)} ${f1(fr.z)} ${f1(fr.yaw)}`);
  for (const [n, pt] of Object.entries(p.points)) L.push(`POINT ${n} ${pt.frame} ${pt.pos.map(f1).join(' ')}`);
  const pa = p.pattern;
  L.push(`PATTERN ${pa.name} ON ${pa.frames.join(',')} LAYERS ${pa.layers} PITCH ${f1(pa.pitch)} INTERLOCK ${pa.interlock}`);
  pa.slots.forEach((s, i) => L.push(`SLOT ${i + 1} ${f1(s.x)} ${f1(s.y)} ${s.rot}`));
  for (const [n, o] of Object.entries(p.offsets)) L.push(`OFFSET ${n} ${o.map(f1).join(' ')}`);
  for (const [n, v] of Object.entries(p.params)) L.push(`PARAM ${n} ${v}`);
  L.push('STEPS'); for (const s of p.steps) L.push(`${s.n} ${s.text}`); L.push('END');
  return L.join('\n') + '\n';
}
export function parse(text) {
  const p = { frames: {}, points: {}, offsets: {}, params: {}, steps: [], pattern: null }; let inSteps = false;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const t = line.split(/\s+/), k = t[0];
    if (inSteps) { if (k === 'END') { inSteps = false; continue; } if (!/^\d+$/.test(k)) throw new Error('bad step line: ' + line); p.steps.push({ n: +k, text: t.slice(1).join(' ') }); continue; }
    const nums = a => a.map(v => { const x = Number(v); if (!Number.isFinite(x)) throw new Error('bad number in: ' + line); return x; });
    if (k === 'PROGRAM') p.name = t[1]; else if (k === 'CELL') p.cell = t[1]; else if (k === 'PART') p.part = t[1]; else if (k === 'GRIPPER') p.gripper = t[1];
    else if (k === 'VERSION') p.version = +t[1];
    else if (k === 'FRAME') { const [x, y, z, yaw] = nums(t.slice(2, 6)); p.frames[t[1]] = { x, y, z, yaw }; }
    else if (k === 'POINT') p.points[t[1]] = { frame: t[2], pos: nums(t.slice(3, 6)) };
    else if (k === 'PATTERN') p.pattern = { name: t[1], frames: t[3].split(','), layers: +t[5], pitch: +t[7], interlock: t[9], slots: [] };
    else if (k === 'SLOT') { const [x, y, rot] = nums(t.slice(2, 5)); p.pattern.slots.push({ x, y, rot }); }
    else if (k === 'OFFSET') p.offsets[t[1]] = nums(t.slice(2, 5));
    else if (k === 'PARAM') p.params[t[1]] = Number(t[2]);
    else if (k === 'STEPS') inSteps = true;
    else throw new Error('unknown keyword: ' + k);
  }
  if (!p.name || !p.pattern || !p.steps.length) throw new Error('incomplete program');
  return p;
}
/** flat list of learnable scalar elements of a program */
export function elements(p) {
  const e = {};
  for (const [n, pt] of Object.entries(p.points)) ['x', 'y', 'z'].forEach((ax, i) => e[`${n}.${ax}`] = pt.pos[i]);
  for (const [n, o] of Object.entries(p.offsets)) e[`${n}.dz`] = o[2];
  e['pattern.pitch'] = p.pattern.pitch;
  for (const [n, v] of Object.entries(p.params)) e[`param.${n}`] = v;
  return e;
}
export function setElement(p, id, v) {
  const [a, b] = id.split('.');
  if (a === 'pattern') p.pattern.pitch = v; else if (a === 'param') p.params[b] = v;
  else if (b === 'dz') p.offsets[a][2] = v; else p.points[a].pos['xyz'.indexOf(b)] = v;
}
