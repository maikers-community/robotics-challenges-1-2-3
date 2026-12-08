// The cell drawing. Everything on it comes from the cell model: layout, envelope, pattern, checked positions.
// It is a drawing with a moving arm, not a physics simulation: the arm follows the program points at the computed cycle time.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, kids = []) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, v); for (const k of [].concat(kids)) if (k) e.append(k); return e; };
const txt = (x, y, s, cls = '', anchor = 'start') => { const t = el('text', { x, y, class: cls, 'text-anchor': anchor }); t.textContent = s; return t; };
const toWorld = (f, p) => { const a = (f.yaw || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [f.x + c * p[0] - s * p[1], f.y + s * p[0] + c * p[1], f.z + (p[2] || 0)]; };
const lerp = (a, b, t) => a + (b - a) * t;

/** program points for the animation, from the same layout and pattern the checks use */
export function taskPoints(m) {
  const L = m.layout, u = m.unit, appr = m.rules?.approach_clearance_mm ?? 120;
  const pick = toWorld(L.infeed, [u.L / 2, u.W / 2, u.H]);
  const home = L.taught?.home || [0, L.pick_radius, L.infeed.z + 800];
  const topZ = (m.pallet?.H || 144) + m.layers * u.H + u.H + 100;
  const clear = [L.taught?.clear_xy?.[0] ?? 0, L.taught?.clear_xy?.[1] ?? L.pick_radius * 0.8, Math.max(topZ, pick[2] + 300)];
  const slots = [];
  for (const p of L.pallets) for (let k = 0; k < m.layers; k++) for (const s of m.pattern) {
    const sx = k % 2 ? (m.pallet.L - s.x) : s.x, sy = k % 2 ? (m.pallet.W - s.y) : s.y;
    slots.push({ pallet: p.id, layer: k + 1, w: toWorld(p.frame, [sx, sy, (k + 1) * u.H]), rot: s.rot, frame: p.frame, local: [sx, sy] });
  }
  return { pick, pick_above: [pick[0], pick[1], pick[2] + appr], home, clear, slots, appr };
}

export class CellDrawing {
  constructor(svg) { this.svg = svg; this.t0 = performance.now(); this.slot = 0; this.raf = null; this.m = null; this.o = {}; }
  /** m: {robot, gripper, layout, pallet, pattern, layers, unit, req, rules}; o: {positions, critical, ghost, frozen, highlight, title, stamp, old, space, cycle_s, period_s} */
  show(m, o = {}) {
    this.m = m; this.o = o; cancelAnimationFrame(this.raf); this.svg.replaceChildren();
    if (!m) { this.svg.append(txt(500, 300, o.empty || 'No cell yet', 'd-empty', 'middle')); return; }
    this.tp = taskPoints(m); this.build(); this.slot = 0; this.t0 = performance.now(); this.tick();
  }
  build() {
    const { m, o, svg } = this, L = m.layout, F = L.fence, R = m.robot, rules = m.rules || {};
    const rmax = R.reach_mm * (1 - (rules.reach_margin ?? 0.05)), zs = L.base_h + R.shoulder_h_mm;
    // ---------- top view
    const pad = 420, wx0 = F.xmin - pad, wx1 = F.xmax + pad, wy0 = F.ymin - pad, wy1 = F.ymax + pad + 500;
    const A = { x: 16, y: 44, w: 560, h: 520 }, sc = Math.min(A.w / (wx1 - wx0), A.h / (wy1 - wy0));
    const ox = A.x + (A.w - (wx1 - wx0) * sc) / 2, oy = A.y + (A.h - (wy1 - wy0) * sc) / 2;
    const X = x => ox + (x - wx0) * sc, Y = y => oy + (wy1 - y) * sc; this.top = { X, Y, sc };
    const poly = (pts, cls) => el('polygon', { points: pts.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' '), class: cls });
    const g = el('g'); svg.append(g);
    g.append(txt(A.x, 30, 'TOP VIEW', 'd-h'), txt(A.x + 84, 30, 'world origin = robot axis 1, mm', 'd-sub'));
    // envelope ring at shoulder height
    g.append(el('circle', { cx: X(0), cy: Y(0), r: rmax * sc, class: 'd-env' }), el('circle', { cx: X(0), cy: Y(0), r: R.r_min_mm * sc, class: 'd-envin' }));
    g.append(txt(X(0) + rmax * sc * 0.71 + 4, Y(0) - rmax * sc * 0.71 - 4, `reach ${Math.round(rmax)} (datasheet ${R.reach_mm} less ${Math.round((rules.reach_margin ?? 0.05) * 100)} %)`, 'd-sub'));
    if (o.ghost) { const gr = o.ghost.reach_mm * 0.95; g.append(el('circle', { cx: X(0), cy: Y(0), r: gr * sc, class: 'd-ghost' }), txt(X(0), Y(0) + gr * sc + 14, `${o.ghost.maker} ${o.ghost.model}: reach ${Math.round(gr)}`, 'd-ghostt', 'middle')); }
    // fence, door, light curtains
    g.append(el('rect', { x: X(F.xmin), y: Y(F.ymax), width: (F.xmax - F.xmin) * sc, height: (F.ymax - F.ymin) * sc, class: 'd-fence', 'data-part': 'fence' }));
    const door = el('line', { x1: X(-450), y1: Y(F.ymin), x2: X(450), y2: Y(F.ymin), class: 'd-door', 'data-part': 'safety' }); g.append(door, txt(X(0), Y(F.ymin) + 15, 'access door, interlocked', 'd-sub', 'middle'));
    g.append(txt(X(F.xmin), Y(F.ymax) - 6, `fence ${Math.round(F.xmax - F.xmin)} x ${Math.round(F.ymax - F.ymin)}`, 'd-sub'));
    if (m.req?.space) g.append(txt(X(F.xmax), Y(F.ymax) - 6, `available ${m.req.space[0]} x ${m.req.space[1]}`, 'd-cust', 'end'));
    // infeed conveyor
    const inf = L.infeed, u = m.unit, cw = u.W + 120, len = (F.ymax - inf.y) + 700;
    g.append(poly([toWorld(inf, [0, -60]), toWorld(inf, [len, -60]), toWorld(inf, [len, cw - 60]), toWorld(inf, [0, cw - 60])], 'd-conv'), el('g', { 'data-part': 'infeed' }), txt(X(toWorld(inf, [len, 0])[0]) + 6, Y(toWorld(inf, [len, 0])[1]) + 12, `infeed, ${inf.z} mm high`, 'd-sub'));
    this.convG = el('g'); g.append(this.convG);
    // pallets and pattern
    this.slotEls = [];
    for (const p of L.pallets) {
      const P = m.pallet, c = (a, b) => toWorld(p.frame, [a, b]);
      g.append(poly([c(0, 0), c(P.L, 0), c(P.L, P.W), c(0, P.W)], 'd-pallet'));
      const mid = c(P.L / 2, P.W / 2), outer = p.frame.x > 0 ? F.xmax : F.xmin;
      g.append(el('line', { x1: X(outer), y1: Y(mid[1] - P.L / 2 - 100), x2: X(outer), y2: Y(mid[1] + P.L / 2 + 100), class: 'd-lc', 'data-part': 'lc' }), txt(X(mid[0]), Y(mid[1] + P.L / 2) - 8, `station ${p.id}`, 'd-sub', 'middle'));
      for (const s of m.pattern) { const a = s.rot === 90 ? [u.W / 2, u.L / 2] : [u.L / 2, u.W / 2];
        const e = poly([c(s.x - a[0], s.y - a[1]), c(s.x + a[0], s.y - a[1]), c(s.x + a[0], s.y + a[1]), c(s.x - a[0], s.y + a[1])], 'd-slot'); g.append(e); this.slotEls.push({ pallet: p.id, e, key: `${s.x},${s.y}` }); }
    }
    // base
    g.append(el('rect', { x: X(-300), y: Y(300), width: 600 * sc, height: 600 * sc, class: 'd-ped' }), el('circle', { cx: X(0), cy: Y(0), r: 170 * sc, class: 'd-base', 'data-part': 'robot' }));
    g.append(el('circle', { cx: X(F.xmax) + 14, cy: Y(F.ymin + 300), r: 7, class: 'd-aux', 'data-part': 'supply' }), txt(X(F.xmax) + 26, Y(F.ymin + 300) + 4, 'air', 'd-sub'));
    this.dotsTop = el('g'); g.append(this.dotsTop);
    this.armTop = el('g'); g.append(this.armTop);
    // ---------- reach chart (radius from axis 1 against height)
    const B = { x: 610, y: 44, w: 374, h: 520 }, rM = Math.max(rmax * 1.12, 2200), zM = Math.max(zs + rmax * 0.9, (m.req?.stack_height_mm || 1600) + 900, 3000);
    const s2 = Math.min((B.w - 50) / rM, B.h / zM), RX = r => B.x + 50 + r * s2, ZY = z => B.y + B.h - z * s2; this.side = { RX, ZY, s2, zs, rmax };
    const h = el('g'); svg.append(h);
    h.append(txt(B.x, 30, 'REACH CHART', 'd-h'), txt(B.x + 104, 30, 'wrist distance from axis 1 against height', 'd-sub'));
    const clip = el('clipPath', { id: 'clipB' }, [el('rect', { x: B.x, y: B.y, width: B.w, height: B.h })]); h.append(el('defs', {}, [clip]));
    const env = el('g', { 'clip-path': 'url(#clipB)' }); h.append(env);
    env.append(el('circle', { cx: RX(0), cy: ZY(zs), r: rmax * s2, class: 'd-env' }), el('circle', { cx: RX(0), cy: ZY(zs), r: R.r_min_mm * s2, class: 'd-envin' }));
    if (o.ghost) env.append(el('circle', { cx: RX(0), cy: ZY(L.base_h + o.ghost.shoulder_h_mm), r: o.ghost.reach_mm * 0.95 * s2, class: 'd-ghost' }));
    h.append(el('line', { x1: B.x, y1: ZY(0), x2: B.x + B.w, y2: ZY(0), class: 'd-floor' }), el('line', { x1: RX(0), y1: ZY(0), x2: RX(0), y2: B.y, class: 'd-axis' }));
    h.append(el('rect', { x: RX(0) - 300 * s2, y: ZY(L.base_h), width: 600 * s2, height: L.base_h * s2, class: 'd-ped' }), txt(RX(0) + 300 * s2 + 4, ZY(L.base_h / 2), L.base_h ? `pedestal ${L.base_h}` : 'floor mounted', 'd-sub'));
    h.append(el('rect', { x: RX(0) - 150 * s2, y: ZY(zs), width: 300 * s2, height: R.shoulder_h_mm * s2, class: 'd-base' }));
    // stack silhouette: radial span of the slots
    const rs = this.tp.slots.map(s => Math.hypot(s.w[0], s.w[1])), r0 = Math.min(...rs) - u.L / 2, r1 = Math.max(...rs) + u.L / 2, pH = m.pallet.H;
    h.append(el('rect', { x: RX(r0), y: ZY(pH), width: (r1 - r0) * s2, height: pH * s2, class: 'd-pallet' }));
    this.layerEls = [];
    for (let k = 0; k < m.layers; k++) { const e = el('rect', { x: RX(r0), y: ZY(pH + (k + 1) * u.H), width: (r1 - r0) * s2, height: u.H * s2, class: 'd-layer' }); h.append(e); this.layerEls.push(e); }
    if (o.old) for (let k = 0; k < o.old.layers; k++) h.append(el('rect', { x: RX(r0), y: ZY(pH + (k + 1) * o.old.H), width: (r1 - r0) * s2, height: o.old.H * s2, class: 'd-oldlayer' }));
    const sh = m.req?.stack_height_mm; if (sh) h.append(el('line', { x1: RX(r0) - 14, y1: ZY(sh), x2: RX(r1) + 14, y2: ZY(sh), class: 'd-limit' }), txt(RX(r1) + 18, ZY(sh) + 4, `stack limit ${sh}`, 'd-cust'));
    h.append(txt(RX((r0 + r1) / 2), ZY(0) + 14, `${m.layers} layers x ${m.pattern.length * (u.n || 1)}`, 'd-sub', 'middle'));
    const pr = Math.hypot(this.tp.pick[0], this.tp.pick[1]); h.append(el('rect', { x: RX(pr) - u.L / 2 * s2, y: ZY(inf.z), width: u.L * s2, height: 40 * s2, class: 'd-conv' }));
    this.dotsSide = el('g'); h.append(this.dotsSide);
    this.armSide = el('g'); h.append(this.armSide);
    // checked positions: real results when given
    const gh = m.gripper.height_mm, dot = (w, cls, r = 2.1) => { this.dotsTop.append(el('circle', { cx: X(w[0]), cy: Y(w[1]), r, class: cls })); this.dotsSide.append(el('circle', { cx: RX(Math.hypot(w[0], w[1])), cy: ZY(w[2] + gh), r, class: cls })); };
    if (o.positions) { for (const p of o.positions.filter(p => p.ok)) dot(p.w, 'd-ok'); for (const p of o.positions.filter(p => !p.ok)) dot(p.w, 'd-bad', 3.4); }
    else for (const s of this.tp.slots) dot(s.w, 'd-dot', 1.6);
    if (o.critical?.world) { const w = o.critical.world; this.dotsSide.append(el('line', { x1: RX(0), y1: ZY(zs), x2: RX(Math.hypot(w[0], w[1])), y2: ZY(w[2] + gh), class: 'd-crit' }), el('circle', { cx: RX(Math.hypot(w[0], w[1])), cy: ZY(w[2] + gh), r: 5, class: 'd-critdot' }));
      this.dotsTop.append(el('circle', { cx: X(w[0]), cy: Y(w[1]), r: 5, class: 'd-critdot' })); h.append(txt(B.x + B.w, B.y + 14, `tightest position: ${o.critical.slack_mm} mm to the limit`, 'd-note', 'end')); }
    if (o.positions) { const bad = o.positions.filter(p => !p.ok).length; h.append(txt(B.x + B.w, B.y + 30, bad ? `${bad} of ${o.positions.length} positions outside` : `${o.positions.length} positions checked, all inside`, bad ? 'd-badt' : 'd-okt', 'end')); }
    // title block
    const T = el('g'); svg.append(T); T.append(el('rect', { x: 16, y: 578, width: 968, height: 34, class: 'd-title' }));
    T.append(txt(28, 600, o.title || '', 'd-tt'));
    if (o.stamp) { const st = el('g', { transform: 'translate(130,535) rotate(-7) scale(.72)', class: 'd-stamp ' + (o.stamp.cls || '') }); st.append(el('rect', { x: -150, y: -30, width: 300, height: 60, rx: 6 }), txt(0, -4, o.stamp.text, 'd-stampt', 'middle'), txt(0, 16, o.stamp.sub || '', 'd-stamps', 'middle')); svg.append(st); this.stampEl = st; setTimeout(() => st.classList.add('in'), 30); }
    // highlights for the stops stage
    this.hl = el('g'); svg.append(this.hl);
  }
  pose(tcp, carry) {
    const { m, top, side } = this, { X, Y } = top, { RX, ZY, zs } = side, gh = m.gripper.height_mm, u = m.unit;
    const r = Math.hypot(tcp[0], tcp[1]), az = Math.atan2(tcp[1], tcp[0]), wz = tcp[2] + gh, a = m.robot.reach_mm * 0.52;
    const dx = r, dz = wz - zs, d = Math.min(Math.hypot(dx, dz), 2 * a - 1), base = Math.atan2(dz, dx), bend = Math.acos(d / (2 * a)), ex = Math.cos(base + bend) * a, ez = zs + Math.sin(base + bend) * a;
    this.armSide.replaceChildren(el('polyline', { points: `${RX(0)},${ZY(zs)} ${RX(ex)},${ZY(ez)} ${RX(r)},${ZY(wz)}`, class: 'd-arm' }), el('circle', { cx: RX(ex), cy: ZY(ez), r: 4, class: 'd-joint' }), el('circle', { cx: RX(0), cy: ZY(zs), r: 5, class: 'd-joint' }),
      el('rect', { x: RX(r) - 60 * side.s2, y: ZY(wz), width: 120 * side.s2, height: gh * side.s2, class: 'd-grip', 'data-part': 'gripper' }),
      carry ? el('rect', { x: RX(r) - u.L / 2 * side.s2, y: ZY(tcp[2]), width: u.L * side.s2, height: u.H * side.s2, class: 'd-carton' }) : null);
    const c = Math.cos(az), s = Math.sin(az), fx = m.gripper.footprint_mm?.[0] || 300, fy = m.gripper.footprint_mm?.[1] || 150;
    this.armTop.replaceChildren(el('polyline', { points: `${X(0)},${Y(0)} ${X(c * ex)},${Y(s * ex)} ${X(tcp[0])},${Y(tcp[1])}`, class: 'd-arm' }),
      carry ? el('rect', { x: X(tcp[0]) - u.W / 2 * top.sc, y: Y(tcp[1]) - u.L / 2 * top.sc, width: u.W * top.sc, height: u.L * top.sc, class: 'd-carton' }) : null,
      el('rect', { x: X(tcp[0]) - fy / 2 * top.sc, y: Y(tcp[1]) - fx / 2 * top.sc, width: fy * top.sc, height: fx * top.sc, class: 'd-grip' }), el('circle', { cx: X(0), cy: Y(0), r: 5, class: 'd-joint' }));
    this.tcp = tcp;
  }
  tick() {
    const { m, o, tp } = this; if (!m) return;
    if (o.frozen) { const s = tp.slots[Math.min(tp.slots.length - 1, 3)], sa = [s.w[0], s.w[1], s.w[2] + tp.appr];
      const P = { home: tp.home, wait_part: tp.home, pick_above: tp.pick_above, pick: tp.pick, grip: tp.pick, clear: tp.clear, place_above: sa, place: s.w, release: s.w, pattern: sa, loop: tp.home }[o.frozen.role] || tp.home;
      this.pose(P, ['clear', 'place_above', 'place', 'release'].includes(o.frozen.role) || (o.frozen.role === 'pick_above' && o.frozen.step === 70)); this.fill(3); this.highlight(); return; }
    const cyc = (o.cycle_s || 3) * 1000, per = Math.max(cyc, (o.period_s || 0) * 1000), now = performance.now();
    let t = (now - this.t0); if (t > per) { this.t0 = now; t = 0; this.slot = (this.slot + 1) % tp.slots.length; }
    const s = tp.slots[this.slot], sa = [s.w[0], s.w[1], s.w[2] + tp.appr];
    // way points with share of the cycle: [point, carrying]
    const W = [[tp.home, 0], [tp.pick_above, 0], [tp.pick, 0], [tp.pick, 1], [tp.pick_above, 1], [tp.clear, 1], [sa, 1], [s.w, 1], [s.w, 0], [sa, 0], [tp.clear, 0], [tp.home, 0]];
    const cyl = p => [Math.hypot(p[0], p[1]), Math.atan2(p[1], p[0]), p[2]], dist = (a, b) => { const A = cyl(a), Bc = cyl(b); return Math.hypot(A[0] - Bc[0], (A[1] - Bc[1]) * Math.max(A[0], Bc[0]), A[2] - Bc[2]) + 90; };
    const ds = W.slice(1).map((w, i) => dist(W[i][0], w[0])), tot = ds.reduce((a, b) => a + b, 0);
    let f = Math.min(1, t / cyc) * tot, i = 0; while (i < ds.length - 1 && f > ds[i]) { f -= ds[i]; i++; }
    const k = Math.min(1, f / ds[i]), e = k * k * (3 - 2 * k), A = cyl(W[i][0]), Bc = cyl(W[i + 1][0]);
    let da = Bc[1] - A[1]; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
    const r = lerp(A[0], Bc[0], e), az = A[1] + da * e;
    this.pose([r * Math.cos(az), r * Math.sin(az), lerp(A[2], Bc[2], e)], W[i + 1][1] && W[i][1]);
    this.fill(this.slot + (i >= 8 ? 1 : 0), t >= cyc);
    this.raf = requestAnimationFrame(() => this.tick());
  }
  fill(n, waiting) {
    const { m, tp } = this, per = m.pattern.length, slot = tp.slots[Math.min(n, tp.slots.length - 1)], layerDone = Math.floor((n % (per * m.layers)) / per), inLayer = n % per, pal = slot?.pallet;
    if (this._fill === n + '|' + waiting) return; this._fill = n + '|' + waiting;
    this.slotEls.forEach((s, i) => { const mine = s.pallet === pal, idx = i % per; s.e.setAttribute('class', 'd-slot' + (mine && idx < inLayer ? ' on' : '')); });
    this.layerEls.forEach((e, k) => e.setAttribute('class', 'd-layer' + (k < layerDone ? ' on' : k === layerDone && inLayer ? ' part' : '')));
    const u = m.unit, { X, Y, sc } = this.top; this.convG.replaceChildren(el('rect', { x: X(tp.pick[0]) - u.W / 2 * sc, y: Y(tp.pick[1]) - u.L / 2 * sc, width: u.W * sc, height: u.L * sc, class: 'd-carton wait' }));
  }
  highlight() {
    const o = this.o, { X, Y } = this.top, { RX, ZY } = this.side, tcp = this.tcp, m = this.m, F = m.layout.fence, tp = this.tp; this.hl.replaceChildren();
    const where = { gripper: [X(tcp[0]), Y(tcp[1])], part: [X(tp.pick[0]), Y(tp.pick[1])], infeed: [X(tp.pick[0]), Y(tp.pick[1] + 250)], upstream: [X(tp.pick[0]), Y(F.ymax + 500)], supply: [X(F.xmax) + 14, Y(F.ymin + 300)],
      'pallet station': [X(m.layout.pallets[0].frame.x - m.pallet.W / 2), Y(0)], safety: [X(0), Y(F.ymin)], program: [X(tcp[0]), Y(tcp[1])], robot: [X(0), Y(0)] };
    (o.highlight || []).slice(0, 3).forEach((h, i) => { const p = where[h.component]; if (!p) return; const r = 14 + h.p * 34;
      this.hl.append(el('circle', { cx: p[0], cy: p[1], r, class: 'd-hl' + (i === 0 ? ' top' : ''), style: `opacity:${0.35 + h.p * 0.65}` }), txt(p[0] + 44, p[1] - 14 + i * 14, `${Math.round(h.p * 100)} % ${h.label}`, 'd-hlt' + (i === 0 ? ' top' : ''))); });
    if (o.frozen) { this.hl.append(el('circle', { cx: RX(Math.hypot(tcp[0], tcp[1])), cy: ZY(tcp[2] + m.gripper.height_mm), r: 13, class: 'd-stop' }), el('circle', { cx: X(tcp[0]), cy: Y(tcp[1]), r: 13, class: 'd-stop' }),
      txt(X(tcp[0]) - 20, Y(tcp[1]) + 4, o.frozen.label, 'd-stopt', 'end')); }
  }
}
