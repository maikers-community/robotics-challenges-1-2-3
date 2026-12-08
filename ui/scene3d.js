// The cell in 3D. Everything in the scene is built from the cell record: fence, pedestal, robot size, gripper,
// infeed, pallets, pallet pattern, reach envelope, checked positions, stop location.
// It is a kinematic simulation of the program (the arm follows the program points at the computed cycle time).
// There is no physics engine: nothing here decides whether the cell works, the computed checks do.
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { taskPoints } from './draw.js';

const K = 0.001, rad = d => (d || 0) * Math.PI / 180, lerp = (a, b, t) => a + (b - a) * t;
const V = p => new THREE.Vector3(p[0] * K, (p[2] || 0) * K, -p[1] * K);            // cell mm (z up) -> scene metres (y up)
const toWorld = (f, p) => { const a = rad(f.yaw), c = Math.cos(a), s = Math.sin(a); return [f.x + c * p[0] - s * p[1], f.y + s * p[0] + c * p[1], (f.z || 0) + (p[2] || 0)]; };
const MAKER = { KUKA: 0xf26a1b, FANUC: 0xf2c200, ABB: 0xe9e9e4, 'Universal Robots': 0xa9c3d6, Doosan: 0xe3e8ec };
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.15, ...o });
const div = (cls, text = '') => { const e = document.createElement('div'); e.className = cls; e.textContent = text; return e; };

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
const cartonTex = () => canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#b78a55'; g.fillRect(0, 0, w, h); g.strokeStyle = '#7d5a30'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6); g.fillStyle = '#d9c39a'; g.fillRect(0, h / 2 - 9, w, 18); });
const meshTex = () => canvasTex(64, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(70,80,95,.9)'; g.lineWidth = 2; for (let i = 0; i <= w; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); } });

export class CellScene {
  constructor(box) {
    this.box = box; this.labels = []; this.speed = 1; this.t = 0; this.slot = 0; this.last = performance.now(); this.m = null; this.o = {};
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true }); r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15; r.localClippingEnabled = true;
    box.append(r.domElement);
    const sc = this.scene = new THREE.Scene(); sc.background = new THREE.Color(0xeef0f2); sc.fog = new THREE.Fog(0xeef0f2, 16, 40);
    this.camera = new THREE.PerspectiveCamera(38, 16 / 10, 0.1, 80); this.camera.position.set(6, 4.5, 7);
    const c = this.controls = new OrbitControls(this.camera, r.domElement); c.enableDamping = true; c.maxPolarAngle = Math.PI / 2 - 0.03; c.minDistance = 2; c.maxDistance = 22; c.autoRotate = true; c.autoRotateSpeed = 0.4; c.target.set(0, 1, 0);
    c.addEventListener('start', () => { c.autoRotate = false; this.syncHud(); });
    sc.add(new THREE.HemisphereLight(0xffffff, 0xb9bec6, 1.5));
    const sun = new THREE.DirectionalLight(0xfff6ea, 2.4); sun.position.set(5, 9, 6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 30 }); sun.shadow.bias = -0.0004; sun.shadow.radius = 5; sc.add(sun);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.7); fill.position.set(-5, 4, -5); sc.add(fill);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), std(0xe3e5e8, { roughness: 0.95, metalness: 0 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; sc.add(floor);
    const grid = new THREE.GridHelper(60, 60, 0xc4c8ce, 0xd3d6da); grid.position.y = 0.002; grid.material.transparent = true; grid.material.opacity = 0.7; sc.add(grid);
    this.root = new THREE.Group(); sc.add(this.root);
    this.tex = { carton: cartonTex(), mesh: meshTex() }; this.tex.mesh.wrapS = this.tex.mesh.wrapT = THREE.RepeatWrapping;
    // overlay: labels, title, stamp, controls, live read-out
    this.ov = div('s3-ov'); this.msg = div('s3-empty'); this.title = div('s3-title'); this.stamp = div('s3-stamp'); this.read = div('s3-read'); this.hud = div('s3-hud'); this.lab = div('s3-labels');
    box.append(this.ov); this.ov.append(this.lab, this.msg, this.title, this.stamp, this.read, this.hud);
    const btn = (text, fn, key) => { const b = document.createElement('button'); b.textContent = text; b.dataset.k = key || ''; b.onclick = () => { fn(); this.syncHud(); }; this.hud.append(b); return b; };
    btn('Pause', () => { this.paused = !this.paused; }, 'pause');
    this.speedBtn = btn('1x', () => { this.speed = { 1: 5, 5: 20, 20: 1 }[this.speed]; this.speedBtn.textContent = `${this.speed}x`; });
    this.hud.append(div('s3-sep'));
    btn('Turn', () => { c.autoRotate = !c.autoRotate; }, 'orbit'); btn('Front', () => this.view('front')); btn('Top', () => this.view('top')); btn('Side', () => this.view('side'));
    this.hud.append(div('s3-grow'));
    btn('Reach', () => { this.showEnv = !this.showEnv; if (this.env) this.env.visible = this.showEnv; }, 'env');
    btn('Labels', () => { this.lab.classList.toggle('all'); }, 'labels');
    btn('Expand', () => { this.box.classList.toggle('full'); this.resize(); }, 'full');
    addEventListener('keydown', e => { if (e.key === 'Escape' && this.box.classList.contains('full')) { this.box.classList.remove('full'); this.resize(); this.syncHud(); } });
    this.showEnv = true; this.syncHud();
    new ResizeObserver(() => this.resize()).observe(box); this.resize();
    const loop = () => { requestAnimationFrame(loop); this.frame(); }; loop();
  }
  syncHud() { for (const b of this.hud.querySelectorAll('button')) { const k = b.dataset.k; b.classList.toggle('on', (k === 'orbit' && this.controls.autoRotate) || (k === 'env' && this.showEnv) || (k === 'pause' && this.paused) || (k === 'labels' && this.lab.classList.contains('all')) || (k === 'full' && this.box.classList.contains('full'))); } }
  resize() { const w = this.box.clientWidth, h = this.box.clientHeight; if (!w || !h) return; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  view(v) { const d = this.span || 7, t = this.controls.target, p = { front: [0, d * 0.42, d * 1.25], top: [0.01, d * 1.7, 0.01], side: [d * 1.3, d * 0.35, 0], iso: [d * 0.62, d * 0.5, d * 0.78] }[v]; this.camera.position.set(t.x + p[0], p[1], t.z + p[2]); this.controls.autoRotate = false; this.controls.update(); }
  label(text, pos, cls = '') { const e = div('s3-l ' + cls, text); this.lab.append(e); const l = { e, pos }; this.labels.push(l); return l; }

  /** m: {robot, gripper, layout, pallet, pattern, layers, unit, req, rules}; o: same options as the 2D drawing */
  show(m, o = {}) {
    this.m = m; this.o = o;
    this.root.traverse(x => { x.geometry?.dispose(); }); this.root.clear(); this.lab.replaceChildren(); this.labels = []; this.env = null; this.hl = [];
    this.msg.textContent = m ? '' : (o.empty || 'No cell yet'); this.title.textContent = o.title || ''; this.title.style.display = o.title ? '' : 'none'; this.read.textContent = '';
    this.stamp.className = 's3-stamp'; this.stamp.replaceChildren();
    if (o.stamp) { this.stamp.append(div('', o.stamp.text), div('sub', o.stamp.sub || '')); this.stamp.classList.add(o.stamp.cls || 'ok'); setTimeout(() => this.stamp.classList.add('in'), 30); }
    this.hud.style.display = m ? '' : 'none';
    if (!m) return;
    this.tp = taskPoints(m); this.build(); this.t = 0; this.slot = 0; this._fill = -1;
    const F = m.layout.fence, key = [F.xmin, F.xmax, F.ymin, F.ymax].join();
    if (key !== this.camKey) { this.camKey = key; this.span = Math.max(F.xmax - F.xmin, F.ymax - F.ymin) * K * 1.05 + 1.5; this.controls.target.set((F.xmin + F.xmax) / 2 * K, 1.0, -(F.ymin + F.ymax) / 2 * K); const a = this.controls.autoRotate; this.view('iso'); this.controls.autoRotate = a; this.syncHud(); }
  }

  build() {
    const { m, o, root, tp } = this, L = m.layout, F = L.fence, R = m.robot, u = m.unit, P = m.pallet, rules = m.rules || {};
    const rmax = R.reach_mm * (1 - (rules.reach_margin ?? 0.05)), zs = L.base_h + R.shoulder_h_mm, gh = m.gripper.height_mm;
    const add = (mesh, shadow = true) => { mesh.castShadow = shadow; mesh.receiveShadow = true; root.add(mesh); return mesh; };
    const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    const steel = std(0x8e97a1, { metalness: 0.45, roughness: 0.5 }), dark = std(0x18222f, { metalness: 0.4 }), yellow = std(0xf2c200, { roughness: 0.5 });
    const frame = f => { const g = new THREE.Group(); g.position.copy(V([f.x, f.y, f.z || 0])); g.rotation.y = rad(f.yaw); root.add(g); return g; };
    const Lp = (x, y, z) => new THREE.Vector3(x * K, z * K, -y * K);

    // ---- fence with door, light curtains and the infeed opening
    const FH = 2.0, cw = u.W + 120, mesh = new THREE.MeshBasicMaterial({ map: this.tex.mesh, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false });
    const post = (x, y, mat = steel, h = FH) => { const p = add(box(0.05, h, 0.05, mat)); p.position.copy(V([x, y, h * 500])); };
    const run = (a, b) => { const A = V(a), B = V(b), len = A.distanceTo(B); if (len < 0.05) return; const g = new THREE.PlaneGeometry(len, FH - 0.15), mt = mesh.clone(); mt.map = this.tex.mesh.clone(); mt.map.repeat.set(len * 4, (FH - 0.15) * 4); mt.map.needsUpdate = true;
      const pl = new THREE.Mesh(g, mt); pl.position.copy(A).add(B).multiplyScalar(0.5); pl.position.y = 0.15 + (FH - 0.15) / 2; pl.rotation.y = Math.atan2(-(B.z - A.z), B.x - A.x); root.add(pl);
      const rail = add(box(len, 0.04, 0.04, steel), false); rail.position.copy(pl.position); rail.position.y = FH; rail.rotation.y = pl.rotation.y;
      const n = Math.max(1, Math.round(len / 1.1)); for (let i = 0; i <= n; i++) post(lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)); };
    const side = (fixed, axis, from, to, gaps) => { let c = from; const pt = v => axis === 'x' ? [v, fixed] : [fixed, v]; for (const g of gaps.sort((p, q) => p[0] - q[0])) { run(pt(c), pt(Math.max(c, g[0]))); c = Math.max(c, g[1]); } run(pt(c), pt(to)); };
    const lc = { [F.xmin]: [], [F.xmax]: [] };
    for (const p of L.pallets) { const mid = toWorld(p.frame, [P.L / 2, P.W / 2]), outer = p.frame.x > 0 ? F.xmax : F.xmin, g = [Math.max(F.ymin, mid[1] - P.L / 2 - 100), Math.min(F.ymax, mid[1] + P.L / 2 + 100)]; (lc[outer] ||= []).push(g);
      post(outer, g[0], yellow, 1.9); post(outer, g[1], yellow, 1.9);
      const beam = new THREE.Mesh(new THREE.PlaneGeometry((g[1] - g[0]) * K, 1.5), new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false })); beam.position.copy(V([outer, (g[0] + g[1]) / 2, 950])); beam.rotation.y = Math.PI / 2; root.add(beam);
      this.label(`station ${p.id} · light curtain`, V([outer, (g[0] + g[1]) / 2, 2050]), 'dim'); }
    const infX = toWorld(L.infeed, [0, cw / 2 - 60])[0];
    side(F.ymin, 'x', F.xmin, F.xmax, [[-450, 450]]); side(F.ymax, 'x', F.xmin, F.xmax, [[infX - cw / 2 - 80, infX + cw / 2 + 80]]);
    side(F.xmin, 'y', F.ymin, F.ymax, lc[F.xmin]); side(F.xmax, 'y', F.ymin, F.ymax, lc[F.xmax]);
    const door = add(box(0.9, FH - 0.1, 0.03, new THREE.MeshStandardMaterial({ color: 0xf2c200, transparent: true, opacity: 0.22 })), false); door.position.copy(V([0, F.ymin, (FH + 0.1) * 500]));
    post(-450, F.ymin, yellow); post(450, F.ymin, yellow); this.label('access door, interlocked', V([0, F.ymin, FH * 1000 + 120]), 'dim');
    // stack light at the door
    const sl = V([620, F.ymin, 0]); const pole = add(box(0.04, 2.3, 0.04, dark)); pole.position.set(sl.x, 1.15, sl.z);
    const lamp = (col, y, on) => { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.09, 16), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: on ? 2.2 : 0.05 })); l.position.set(sl.x, y, sl.z); root.add(l); return l; };
    const state = o.frozen ? 'stop' : (o.stamp?.cls === 'bad' || o.stamp?.cls === 'warn') ? 'warn' : 'run';
    this.lampRed = lamp(0xff3030, 2.42, state === 'stop'); lamp(0xffb020, 2.32, state === 'warn'); lamp(0x30e070, 2.22, state === 'run'); this.blink = state === 'stop';
    // air service unit (compressed air supply)
    const air = add(box(0.25, 0.4, 0.2, std(0x2f6fb2))); air.position.copy(V([F.xmax + 140, F.ymin + 300, 1100])); post(F.xmax + 140, F.ymin + 300, steel, 1.0);

    // ---- infeed conveyor, from the infeed frame of the layout
    const inf = L.infeed, len = (F.ymax - inf.y) + 700, cg = frame({ ...inf, z: 0 }); this.conv = { g: cg, len };
    const bed = box(len * K, 0.06, cw * K, dark); bed.position.copy(Lp(len / 2, cw / 2 - 60, inf.z - 60)); bed.castShadow = true; cg.add(bed);
    for (const yy of [-60, cw - 60]) { const rail = box(len * K, 0.1, 0.03, steel); rail.position.copy(Lp(len / 2, yy, inf.z - 10)); cg.add(rail); }
    const stop = box(0.03, 0.12, cw * K, yellow); stop.position.copy(Lp(-15, cw / 2 - 60, inf.z + 40)); cg.add(stop);
    const nr = Math.floor(len / 110), rollers = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.022, cw * K - 0.02, 10), std(0x8fa3b8, { metalness: 0.8, roughness: 0.3 }), nr), M = new THREE.Matrix4(), Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    for (let i = 0; i < nr; i++) { M.compose(Lp(55 + i * 110, cw / 2 - 60, inf.z - 22), Q, new THREE.Vector3(1, 1, 1)); rollers.setMatrixAt(i, M); } cg.add(rollers);
    for (let x = 200; x < len; x += 900) for (const yy of [-40, cw - 80]) { const leg = box(0.05, (inf.z - 60) * K, 0.05, steel); leg.position.copy(Lp(x, yy, (inf.z - 60) / 2)); cg.add(leg); }
    const cartonMat = std(0xffffff, { map: this.tex.carton, roughness: 0.85, metalness: 0 }), cartonGeo = new THREE.BoxGeometry(u.L * K, u.H * K, u.W * K);
    this.queue = []; this.pitch = u.L + 260; for (let i = 0; i < Math.floor(len / this.pitch); i++) { const c = new THREE.Mesh(cartonGeo, cartonMat); c.castShadow = true; cg.add(c); this.queue.push(c); }
    this.label(`infeed, ${inf.z} mm high`, V(toWorld(inf, [len - 200, cw / 2, inf.z + u.H + 250])), 'dim');

    // ---- pallets and the pallet pattern (placed cartons appear as the program places them)
    const wood = std(0x9a7446, { roughness: 0.9, metalness: 0 });
    for (const p of L.pallets) { const g = frame(p.frame), top = box(P.L * K, 0.022, P.W * K, wood); top.position.copy(Lp(P.L / 2, P.W / 2, -11)); top.castShadow = top.receiveShadow = true; g.add(top);
      for (const xx of [60, P.L / 2, P.L - 60]) { const b = box(0.1, (P.H - 22) * K, P.W * K, wood); b.position.copy(Lp(xx, P.W / 2, -22 - (P.H - 22) / 2)); b.castShadow = true; g.add(b); }
      if (o.old) { const hOld = o.old.layers * o.old.H, e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(P.L * K, hOld * K, P.W * K)), new THREE.LineDashedMaterial({ color: 0x6a4bb5, dashSize: 0.08, gapSize: 0.06 })); e.computeLineDistances(); e.position.copy(Lp(P.L / 2, P.W / 2, hOld / 2)); g.add(e); }
      const sh = m.req?.stack_height_mm; if (sh) { const e = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([Lp(-40, -40, 0), Lp(P.L + 40, -40, 0), Lp(P.L + 40, P.W + 40, 0), Lp(-40, P.W + 40, 0)]), new THREE.LineBasicMaterial({ color: 0xc98a00 })); e.position.y = (sh - (p.frame.z || 0)) * K; g.add(e); }
    }
    if (o.old) this.label(`before: ${o.old.layers} layers of ${o.old.H} mm`, V(toWorld(L.pallets[0].frame, [P.L / 2, P.W / 2, o.old.layers * o.old.H + 80])), 'dim');
    if (m.req?.stack_height_mm) this.label(`stack limit ${m.req.stack_height_mm} mm`, V([...toWorld(L.pallets[L.pallets.length - 1].frame, [P.L, P.W / 2]).slice(0, 2), m.req.stack_height_mm]), 'dim');
    const placed = this.placed = new THREE.InstancedMesh(cartonGeo, cartonMat, tp.slots.length); placed.castShadow = placed.receiveShadow = true; placed.count = 0; root.add(placed);
    tp.slots.forEach((s, i) => { s.yaw = rad(s.frame.yaw) + rad(s.rot); M.compose(V([s.w[0], s.w[1], s.w[2] - u.H / 2]), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw), new THREE.Vector3(1, 1, 1)); placed.setMatrixAt(i, M); });

    // ---- robot: size from the datasheet reach, base from the layout
    const col = MAKER[R.maker] ?? 0xf26a1b, body = std(col, { roughness: 0.42, metalness: 0.25 }), th = Math.max(0.07, R.reach_mm * K * 0.055), a = R.reach_mm * K * 0.52; this.arm = { a, zs: zs * K, th };
    if (L.base_h) { const ped = add(box(0.6, L.base_h * K, 0.6, std(0x8d949d, { metalness: 0.4 }))); ped.position.y = L.base_h * K / 2; }
    const foot = add(new THREE.Mesh(new THREE.CylinderGeometry(th * 2.4, th * 2.7, 0.12, 32), dark)); foot.position.y = L.base_h * K + 0.06;
    const j1 = this.j1 = new THREE.Group(); root.add(j1);
    const colH = Math.max(0.1, R.shoulder_h_mm * K - 0.12), column = new THREE.Mesh(new THREE.CylinderGeometry(th * 1.7, th * 2.1, colH, 32), body); column.position.y = L.base_h * K + 0.12 + colH / 2; column.castShadow = true; j1.add(column);
    const joint = (r, w) => { const j = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 28), dark); j.rotation.x = Math.PI / 2; j.castShadow = true; return j; };
    const sh = joint(th * 1.75, th * 3.6); sh.position.y = zs * K; j1.add(sh);
    const link = (r, len) => { const g = new THREE.CapsuleGeometry(r, len, 6, 20); g.rotateZ(Math.PI / 2); const l = new THREE.Mesh(g, body); l.castShadow = true; j1.add(l); return l; };
    this.upper = link(th * 1.05, a); this.fore = link(th * 0.8, a); this.elbow = joint(th * 1.3, th * 2.9); j1.add(this.elbow);
    const wrist = this.wrist = new THREE.Group(); j1.add(wrist); wrist.add(joint(th * 0.95, th * 2.1));
    const tool = this.tool = new THREE.Group(); wrist.add(tool);
    const fx = (m.gripper.footprint_mm?.[0] || 300) * K, fy = (m.gripper.footprint_mm?.[1] || 150) * K, ghm = gh * K;
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(th * 0.55, th * 0.55, ghm * 0.55, 20), dark); flange.position.y = -ghm * 0.275; tool.add(flange);
    const gb = box(fx, ghm * 0.3, fy, std(0x9aa7b5, { metalness: 0.7, roughness: 0.3 })); gb.position.y = -ghm * 0.7; gb.castShadow = true; tool.add(gb);
    const foam = box(fx, ghm * 0.15, fy, std(0x1c1c1c, { roughness: 1 })); foam.position.y = -ghm * 0.925; tool.add(foam);
    this.carried = new THREE.Mesh(cartonGeo, cartonMat); this.carried.castShadow = true; this.carried.position.y = -ghm - u.H * K / 2; tool.add(this.carried);
    this.label(`${R.maker} ${R.model}`, new THREE.Vector3(0, zs * K + a * 0.9, 0), 'name');

    // ---- reach envelope: datasheet reach less the house margin, around the shoulder
    const clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)], env = this.env = new THREE.Group(); env.position.y = zs * K; env.visible = this.showEnv; root.add(env);
    env.add(new THREE.Mesh(new THREE.SphereGeometry(rmax * K, 48, 32), new THREE.MeshBasicMaterial({ color: 0x1f55c4, transparent: true, opacity: 0.04, side: THREE.DoubleSide, depthWrite: false, clippingPlanes: clip })));
    env.add(new THREE.Mesh(new THREE.SphereGeometry(rmax * K, 16, 8), new THREE.MeshBasicMaterial({ color: 0x1f55c4, wireframe: true, transparent: true, opacity: 0.045, depthWrite: false, clippingPlanes: clip })));
    env.add(new THREE.Mesh(new THREE.SphereGeometry(R.r_min_mm * K, 20, 12), new THREE.MeshBasicMaterial({ color: 0xc2602a, wireframe: true, transparent: true, opacity: 0.2, depthWrite: false, clippingPlanes: clip })));
    this.label(`reach ${Math.round(rmax)} mm (datasheet ${R.reach_mm} less ${Math.round((rules.reach_margin ?? 0.05) * 100)} %)`, new THREE.Vector3(-rmax * K * 0.62, zs * K + rmax * K * 0.72, 0), 'env');
    if (o.ghost) { const gr = o.ghost.reach_mm * 0.95 * K, g = new THREE.Mesh(new THREE.SphereGeometry(gr, 28, 16), new THREE.MeshBasicMaterial({ color: 0xff5a5a, wireframe: true, transparent: true, opacity: 0.3, depthWrite: false, clippingPlanes: clip })); g.position.y = (L.base_h + o.ghost.shoulder_h_mm) * K; root.add(g);
      this.label(`${o.ghost.maker} ${o.ghost.model}: reach ${Math.round(gr * 1000)} mm`, new THREE.Vector3(gr * 0.6, g.position.y + gr * 0.75, 0), 'bad'); }

    // ---- checked positions: the real results of the position checks (wrist point of every program position)
    if (o.positions) { const okP = o.positions.filter(p => p.ok), badP = o.positions.filter(p => !p.ok);
      const dots = (list, r, color) => { if (!list.length) return null; const im = new THREE.InstancedMesh(new THREE.SphereGeometry(r, 10, 8), new THREE.MeshBasicMaterial({ color }), list.length); list.forEach((p, i) => { M.makeTranslation(p.w[0] * K, (p.w[2] + gh) * K, -p.w[1] * K); im.setMatrixAt(i, M); }); root.add(im); return im; };
      dots(okP, 0.022, 0x17a05f); this.badDots = dots(badP, 0.06, 0xff3b3b);
      this.label(badP.length ? `${badP.length} of ${o.positions.length} positions outside` : `${o.positions.length} positions checked, all inside`, new THREE.Vector3(0, zs * K + R.reach_mm * K * 0.47 + 0.32, 0), badP.length ? 'bad' : 'ok'); }
    const cr = o.critical?.world; if (cr) { const w = V([cr[0], cr[1], cr[2] + gh]); root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, zs * K, 0), w]), new THREE.LineBasicMaterial({ color: 0xc98a00 })));
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), new THREE.MeshBasicMaterial({ color: 0xc98a00 })); d.position.copy(w); root.add(d); this.label(`tightest position: ${o.critical.slack_mm} mm to the limit`, w.clone().add(new THREE.Vector3(0, 0.14, 0)), 'cust'); }

    // ---- stop: where the ranked causes sit in the cell
    if (o.highlight || o.frozen) { const first = L.pallets[0], pc = toWorld(first.frame, [P.L / 2, P.W / 2, 0]);
      this.where = { part: tp.pick, infeed: toWorld(inf, [u.L + 500, cw / 2 - 60, inf.z]), upstream: toWorld(inf, [len - 300, cw / 2 - 60, inf.z]), supply: [F.xmax + 140, F.ymin + 300, 1100], 'pallet station': pc, safety: [0, F.ymin, 1000], robot: [0, 0, zs] };
      (o.highlight || []).slice(0, 3).forEach((h, i) => { const rr = 0.16 + h.p * 0.5, c = i === 0 ? 0xd63030 : 0xc98a00;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.018, 10, 48), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthTest: false })); ring.rotation.x = Math.PI / 2; ring.renderOrder = 5; root.add(ring);
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(rr * 0.3, rr * 0.3, 2.8, 24, 1, true), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.06 + h.p * 0.1, side: THREE.DoubleSide, depthWrite: false })); root.add(beam);
        const l = this.label(`${Math.round(h.p * 100)} %  ${h.label}`, new THREE.Vector3(), i === 0 ? 'hl top' : 'hl'); this.hl.push({ h, ring, beam, l, i }); }); }
    if (o.frozen) this.stopLabel = this.label(o.frozen.label, new THREE.Vector3(), 'stop');
    this.path = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0x1b1c1e, transparent: true, opacity: 0.45, dashSize: 0.05, gapSize: 0.04 })); this.path.visible = false; this._path = -1; root.add(this.path);
  }

  /** arm pose for a tool centre point in cell mm; yaw = carton heading in the cell */
  pose(tcp, carry, yaw) {
    const { m, arm } = this, gh = m.gripper.height_mm, r = Math.hypot(tcp[0], tcp[1]) * K, az = Math.atan2(tcp[1], tcp[0]), wz = (tcp[2] + gh) * K, a = arm.a;
    const dz = wz - arm.zs, d = Math.min(Math.hypot(r, dz), 2 * a - 0.001), base = Math.atan2(dz, r), bend = Math.acos(d / (2 * a)), q1 = base + bend, ex = Math.cos(q1) * a, ey = arm.zs + Math.sin(q1) * a, q2 = Math.atan2(wz - ey, r - ex);
    this.j1.rotation.y = az;
    this.upper.position.set(ex / 2, (arm.zs + ey) / 2, 0); this.upper.rotation.z = q1;
    this.elbow.position.set(ex, ey, 0); this.fore.position.set((ex + r) / 2, (ey + wz) / 2, 0); this.fore.rotation.z = q2;
    this.wrist.position.set(r, wz, 0); this.tool.rotation.y = yaw - az; this.carried.visible = !!carry; this.tcp = tcp;
  }

  step(dt) {
    const { m, o, tp } = this, inf = m.layout.infeed, u = m.unit, pickYaw = rad(inf.yaw);
    const near = (from, to) => { let d = (to - from) % Math.PI; if (d > Math.PI / 2) d -= Math.PI; if (d < -Math.PI / 2) d += Math.PI; return from + d; };
    if (o.frozen) { const s = tp.slots[Math.min(tp.slots.length - 1, 3)], sa = [s.w[0], s.w[1], s.w[2] + tp.appr];
      const Pt = { home: tp.home, wait_part: tp.home, pick_above: tp.pick_above, pick: tp.pick, grip: tp.pick, clear: tp.clear, place_above: sa, place: s.w, release: s.w, pattern: sa, loop: tp.home }[o.frozen.role] || tp.home;
      const carrying = ['clear', 'place_above', 'place', 'release'].includes(o.frozen.role) || (o.frozen.role === 'pick_above' && o.frozen.step === 70);
      this.pose(Pt, carrying, carrying ? near(pickYaw, s.yaw) : pickYaw); this.fill(3); this.queueAt(carrying ? 1 : 0, !carrying); return; }
    const cyc = (o.cycle_s || 3), per = Math.max(cyc, o.period_s || 0);
    this.t += this.paused ? 0 : dt * this.speed; while (this.t > per) { this.t -= per; this.slot = (this.slot + 1) % tp.slots.length; }
    if (this._path !== this.slot) { this._path = this.slot; const s0 = tp.slots[this.slot], up = p => V([p[0], p[1], p[2] + m.gripper.height_mm]); this.path.geometry.setFromPoints([tp.home, tp.pick_above, tp.pick, tp.pick_above, tp.clear, [s0.w[0], s0.w[1], s0.w[2] + tp.appr], s0.w].map(up)); this.path.computeLineDistances(); this.path.visible = true; }
    const t = this.t, s = tp.slots[this.slot], sa = [s.w[0], s.w[1], s.w[2] + tp.appr], py = pickYaw, ly = near(pickYaw, s.yaw);
    const W = [[tp.home, 0, py], [tp.pick_above, 0, py], [tp.pick, 0, py], [tp.pick, 1, py], [tp.pick_above, 1, py], [tp.clear, 1, (py + ly) / 2], [sa, 1, ly], [s.w, 1, ly], [s.w, 0, ly], [sa, 0, ly], [tp.clear, 0, py], [tp.home, 0, py]];
    const cyl = p => [Math.hypot(p[0], p[1]), Math.atan2(p[1], p[0]), p[2]], dist = (a, b) => { const A = cyl(a), B = cyl(b); return Math.hypot(A[0] - B[0], (A[1] - B[1]) * Math.max(A[0], B[0]), A[2] - B[2]) + 90; };
    const ds = W.slice(1).map((w, i) => dist(W[i][0], w[0])), tot = ds.reduce((a, b) => a + b, 0);
    let f = Math.min(1, t / cyc) * tot, i = 0; while (i < ds.length - 1 && f > ds[i]) { f -= ds[i]; i++; }
    const k = Math.min(1, f / ds[i]), e = k * k * (3 - 2 * k), A = cyl(W[i][0]), B = cyl(W[i + 1][0]);
    let da = B[1] - A[1]; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
    const r = lerp(A[0], B[0], e), az = A[1] + da * e;
    this.pose([r * Math.cos(az), r * Math.sin(az), lerp(A[2], B[2], e)], W[i + 1][1] && W[i][1], lerp(W[i][2], W[i + 1][2], e));
    const done = this.slot + (i >= 8 ? 1 : 0); this.fill(done);
    // cartons on the infeed: the one at the stop is taken at the pick, the line moves up during the rest of the period
    const taken = i >= 3; this.queueAt(taken ? Math.max(0, 1 - Math.max(0, (t - cyc * 0.3)) / Math.max(0.2, per - cyc * 0.3)) : 0, !taken);
    if ((this._r = (this._r || 0) + 1) % 6 === 0) { const per1 = m.pattern.length; this.read.textContent = `Cycle ${cyc.toFixed(2)} s · one carton every ${per.toFixed(1)} s · carton ${done} of ${tp.slots.length} · layer ${Math.min(m.layers, Math.floor((this.slot % (per1 * m.layers)) / per1) + 1)} of ${m.layers} · station ${s.pallet}`; }
  }
  queueAt(shift, first) { const u = this.m.unit, inf = this.m.layout.infeed; this.queue.forEach((c, k) => { c.visible = first || k > 0; const idx = first ? k : k - 1 + shift; c.position.set((u.L / 2 + idx * this.pitch) * K, (inf.z + u.H / 2) * K, -(u.W / 2) * K); }); }
  fill(n) { if (this._fill === n) return; this._fill = n; this.placed.count = Math.min(n, this.tp.slots.length); }

  frame() {
    const now = performance.now(), dt = Math.min(0.25, (now - this.last) / 1000); this.last = now;
    if (!this.box.clientWidth) return;
    if (this.m) { this.step(dt); const o = this.o, tcp = this.tcp, gh = this.m.gripper.height_mm, pulse = 0.5 + 0.5 * Math.sin(now / 220);
      if (this.blink) this.lampRed.material.emissiveIntensity = 0.4 + 2.4 * pulse;
      if (this.badDots) this.badDots.material.color.setRGB(1, 0.15 + 0.3 * pulse, 0.15 + 0.3 * pulse);
      for (const x of this.hl || []) { const w = (x.h.component === 'gripper' || x.h.component === 'program') ? [tcp[0], tcp[1], tcp[2] + (x.h.component === 'program' ? gh + 300 : 0)] : this.where[x.h.component]; if (!w) { x.ring.visible = x.beam.visible = false; x.l.e.style.display = 'none'; continue; }
        const p = V(w); x.ring.position.copy(p); x.ring.scale.setScalar(1 + 0.12 * Math.sin(now / 260 + x.i)); x.beam.position.set(p.x, 1.4, p.z); x.l.pos.set(p.x, 2.75 - x.i * 0.3, p.z); }
      if (this.stopLabel) this.stopLabel.pos.copy(V([tcp[0], tcp[1], tcp[2] + gh + 520])); }
    this.controls.update(); this.renderer.render(this.scene, this.camera);
    const w = this.box.clientWidth, h = this.box.clientHeight, v = new THREE.Vector3();
    for (const l of this.labels) { v.copy(l.pos).project(this.camera); const vis = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05; l.e.style.opacity = vis ? '' : '0'; if (vis) l.e.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px,${((1 - v.y) / 2 * h).toFixed(1)}px) translate(-50%,-50%)`; }
  }
}
