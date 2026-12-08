// The carbon trimming cell in 3D: a large six-axis robot with a milling spindle, the shaped vacuum fixture,
// the carbon bumper with its cut-outs, and the tool path of the released program or of a proposal.
// Everything is built from the data the server sent. The cutter follows the program points and stands square to
// the surface. Speed is not to scale and nothing here decides anything: the checks do.
// The robot is drawn from estimated arm lengths; it is a likeness, not KUKA's CAD model.
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { Factory } from './factory3d.js';
import { PLANT, stateAt } from './factory-sim.js';

const K = 0.001, V = p => new THREE.Vector3(p[0] * K, (p[2] || 0) * K, -p[1] * K);
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.15, ...o });
const div = (cls, text = '') => { const e = document.createElement('div'); e.className = cls; e.textContent = text; return e; };
const COL = { same: 0xaab0b8, changed: 0x3d8bff, added: 0x2fbf7a, bad: 0xe0483a, removed: 0x9a9c98 };
const KEY = [['same', 'unchanged'], ['changed', 'changed'], ['added', 'new'], ['bad', 'fails a check']];
/** a cylinder along x, y or z; r0 is the radius at the far (+) end */
const cyl = (r0, r1, len, axis = 'y', seg = 28) => { const g = new THREE.CylinderGeometry(r0, r1, len, seg); if (axis === 'x') g.rotateZ(-Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); return g; };
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
function weave() {       // carbon 2x2 twill: tows over and under, drawn once
  const N = 128, T = 16, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'); g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, N, N);
  for (let i = 0; i < N / T; i++) for (let j = 0; j < N / T; j++) { const warp = (((i - j) % 4) + 4) % 4 < 2, x = i * T, y = j * T, gr = warp ? g.createLinearGradient(x, 0, x + T, 0) : g.createLinearGradient(0, y, 0, y + T);
    gr.addColorStop(0, '#0d0e10'); gr.addColorStop(0.5, warp ? '#5a5f66' : '#2b2e33'); gr.addColorStop(1, '#0d0e10'); g.fillStyle = gr; g.fillRect(x, y, T, T);
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 1; for (let k = 2; k < T; k += 3) { g.beginPath(); if (warp) { g.moveTo(x + k, y); g.lineTo(x + k, y + T); } else { g.moveTo(x, y + k); g.lineTo(x + T, y + k); } g.stroke(); } }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}


export class TrimScene {
  constructor(box_) {
    const bx = this.box = box_; this.speed = 1; this.t = 0; this.last = performance.now(); this.labels = [];
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true }); r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1; r.localClippingEnabled = true;
    bx.append(r.domElement);
    const sc = this.scene = new THREE.Scene(); sc.background = new THREE.Color(0xe9ebee); sc.fog = new THREE.Fog(0xe9ebee, 55, 140);
    this.camera = new THREE.PerspectiveCamera(34, 16 / 10, 0.1, 220);
    const c = this.controls = new OrbitControls(this.camera, r.domElement); c.enableDamping = true; c.maxPolarAngle = Math.PI / 2 - 0.03; c.minDistance = 1.2; c.maxDistance = 70; c.target.set(1.15, 0.95, 0);
    sc.add(new THREE.HemisphereLight(0xffffff, 0xaab0b8, 1.35));
    const sun = new THREE.DirectionalLight(0xfff4e6, 2.5); sun.position.set(10, 18, 12); sun.target.position.set(0, 0, -1.8); sc.add(sun.target); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -19, right: 19, top: 13, bottom: -13, near: 1, far: 60 }); sun.shadow.bias = -0.0004; sc.add(sun);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.8); fill.position.set(-5, 4, -6); sc.add(fill);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), std(0xd9dce0, { roughness: 0.9, metalness: 0 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; sc.add(floor);
    const grid = new THREE.GridHelper(120, 120, 0xbcc1c8, 0xcdd1d6); grid.position.y = 0.002; grid.material.transparent = true; grid.material.opacity = 0.6; sc.add(grid);
    this.carbon = weave(); this.fence(sc); this.mode = 'cell'; this.focusOn = 'cell'; this.simT = 0; this.clip = new THREE.Plane(new THREE.Vector3(0, 0, 1), 1e6);
    this.root = new THREE.Group(); sc.add(this.root);
    this.ov = div('s3-ov'); this.lab = div('s3-labels all'); this.read = div('s3-read'); this.stamp = div('s3-stamp'); this.hud = div('s3-hud'); this.key = div('s3-key');
    this.flab = div('s3-labels all'); this.flab.style.display = 'none'; bx.append(this.ov); this.ov.append(this.lab, this.flab, this.read, this.stamp, this.key, this.hud);
    this.factory = new Factory(sc, this.flab);
    for (const [k, t] of KEY) { const s = document.createElement('span'), i = document.createElement('i'); i.style.background = '#' + COL[k].toString(16).padStart(6, '0'); s.append(i, t); this.key.append(s); }
    const btn = (text, fn, key) => { const b = document.createElement('button'); b.textContent = text; b.dataset.k = key || ''; b.onclick = () => { fn(); this.sync(); }; this.hud.append(b); return b; };
    btn('Pause', () => { this.paused = !this.paused; }, 'pause');
    this.speedBtn = btn('1x', () => { this.speed = { 1: 2, 2: 4, 4: 12, 12: 1 }[this.speed]; this.speedBtn.textContent = `${this.speed}x`; });
    this.hud.append(div('s3-sep')); btn('Factory', () => this.focus('factory'), 'f-factory'); btn('Cell', () => this.focus('cell'), 'f-cell'); this.hud.append(div('s3-sep')); btn('Top', () => this.view('top')); btn('Front', () => this.view('front')); btn('Angle', () => this.view('iso'));
    this.hud.append(div('s3-grow')); btn('Expand', () => { this.box.classList.toggle('full'); this.resize(); }, 'full');
    addEventListener('keydown', e => { if (e.key === 'Escape' && this.box.classList.contains('full')) { this.box.classList.remove('full'); this.resize(); this.sync(); } });
    new ResizeObserver(() => this.resize()).observe(bx); this.resize(); this.view('iso'); this.sync();
    const loop = () => { requestAnimationFrame(loop); this.frame(); }; loop();
  }
  setSpeed(v) { this.speed = v; this.speedBtn.textContent = `${v}x`; }
  sync() { for (const b of this.hud.querySelectorAll('button')) b.classList.toggle('on', (b.dataset.k === 'pause' && this.paused) || (b.dataset.k === 'full' && this.box.classList.contains('full')) || b.dataset.k === 'f-' + this.focusOn); }
  resize() { const w = this.box.clientWidth, h = this.box.clientHeight; if (!w || !h) return; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  view(v) { const t = this.controls.target, p = (this.focusOn === 'factory' ? { top: [0.3, 46, 0.01], front: [40, 9, 0], iso: [27, 17, 15] } : { top: [0.3, 10.5, 0.01], front: [7.4, 1.7, 0], iso: [5.6, 3.3, 3.9] })[v]; this.camera.position.set(t.x + p[0], p[1], t.z + p[2]); this.controls.update(); }
  /** where the camera looks: the whole factory or the trimming cell */
  focus(f) { this.focusOn = f; this.controls.target.set(...(f === 'factory' ? [0.4, 0.8, -1.8] : [1.15, 0.95, 0])); this.view('iso'); this.sync(); }
  /** 'factory': the part flows through the plant on the timeline; 'cell': the robot loops the program on the fixture */
  setMode(m) { if (m === this.mode) return; this.mode = m; this.lab.style.display = m === 'factory' ? 'none' : ''; this.flab.style.display = m === 'factory' ? '' : 'none'; this.focus(m); if (m === 'cell') this.still(); }
  setGate(open, lamp) { this.gate.position.y = open * 2.1; this.cellLamps.forEach((mt, k) => { mt.emissiveIntensity = ['red', 'yellow', 'green'][k] === lamp ? 1.8 : 0.05; }); }
  label(text, pos, cls = '') { const e = div('s3-l ' + cls, text); this.lab.append(e); this.labels.push({ e, pos }); }

  /** Safety fence around the cell with an interlocked door. A drawing of the principle; distances are not a safety design. */
  fence(sc) {
    const X0 = -5.5, X1 = 3.5, Z0 = -2.9, Z1 = 2.9, H = 2.2, G = 0.15, g = new THREE.Group(); sc.add(g);
    const cv = document.createElement('canvas'); cv.width = cv.height = 32; const x = cv.getContext('2d'); x.strokeStyle = '#1b1d20'; x.lineWidth = 5; x.strokeRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 8;
    const yel = std(0xf2b705, { roughness: 0.5 }), dark = std(0x2a2d31), red = std(0xc62828), grey = std(0x9aa0a8);
    const box = (w, h, d, m, px, py, pz, ry = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(px, py, pz); b.rotation.y = ry; b.castShadow = true; g.add(b); return b; };
    const panel = (w, m, px, pz, ry, h = H - G, py = G + (H - G) / 2) => { const geo = new THREE.PlaneGeometry(w, h), uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 0.06, uv.getY(i) * h / 0.06); const q = new THREE.Mesh(geo, m); q.position.set(px, py, pz); q.rotation.y = ry; g.add(q); return q; };
    this.fenceSides = [[[X0, Z0], [X1, Z0], [0, -1]], [[X1, Z0], [X1, Z1], [1, 0]], [[X1, Z1], [X0, Z1], [0, 1]], [[X0, Z1], [X0, Z0], [-1, 0]]].map(([a, b, n], si) => {
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false });
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], bays = Math.round(L), w = L / bays, ry = Math.atan2(-d[1], d[0]);
      for (let i = 0; i < bays; i++) {
        const px = a[0] + d[0] * w * i, pz = a[1] + d[1] * w * i, mx = px + d[0] * w / 2, mz = pz + d[1] * w / 2;
        if (!(si === 1 && i === 3)) { box(0.06, H, 0.06, yel, px, H / 2, pz); box(0.14, 0.012, 0.14, dark, px, 0.006, pz); }
        if (si === 1 && (i === 2 || i === 3)) continue;                    // the gate opening, two bays wide, in front of the fixture
        panel(w - 0.06, mat, mx, mz, ry); box(w - 0.06, 0.03, 0.03, dark, mx, G, mz, ry); box(w - 0.06, 0.03, 0.03, dark, mx, H - 0.02, mz, ry);
      }
      return { a, n, mat };
    });
    // lifting gate with guard locking: it only opens when the robot stands still, and the robot only runs when it is down
    const gw = (Z1 - Z0) / 6, za = Z0 + 2 * gw, zb = Z0 + 4 * gw, GH = 4.4, gt = this.gate = new THREE.Group(); g.add(gt);
    for (const z of [za, zb]) box(0.1, GH, 0.1, yel, X1, GH / 2, z); box(0.1, 0.1, zb - za + 0.1, yel, X1, GH, 0);
    gt.add(panel(zb - za - 0.12, this.fenceSides[1].mat, X1, 0, -Math.PI / 2)); for (const y of [G + 0.03, H - 0.03]) gt.add(box(0.05, 0.06, zb - za - 0.1, yel, X1, y, 0)); for (const z of [za + 0.08, zb - 0.08]) gt.add(box(0.05, H - G, 0.05, yel, X1, G + (H - G) / 2, z));
    box(0.09, 0.16, 0.07, red, X1 + 0.07, 1.25, zb);                                                              // interlock switch with guard locking
    this.cellLamps = ['#c62828', '#f2b705', '#2e9e4f'].map((c, k) => { const mt = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k === 2 ? 1.8 : 0.05 }), l = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.08, 16), mt); l.position.set(X1 + 0.12, 2.5 - k * 0.085, zb); g.add(l); return mt; });
    box(0.12, 1.0, 0.12, dark, X1 + 0.4, 0.5, zb + 0.5); box(0.14, 0.22, 0.3, grey, X1 + 0.4, 1.1, zb + 0.5);    // operator station outside the gate with emergency stop
    const es = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 16), red); es.position.set(X1 + 0.49, 1.13, zb + 0.5); es.rotation.z = Math.PI / 2; g.add(es);
    this.doorPos = new THREE.Vector3(X1, H + 0.3, zb + 0.3);
  }

  /** view: the trimming cell with its released program; prop: a proposal or null; stamp: {text, sub, cls} or null */
  show(view, prop, stamp) {
    this.root.traverse(x => x.geometry?.dispose()); this.root.clear(); for (const k of ['partG', 'pathG', 'mouldG', 'cradleG', 'rackG']) this.root.add(this[k] = new THREE.Group()); this.lab.replaceChildren(); this.labels = []; this.t = 0;
    this.stamp.className = 's3-stamp'; this.stamp.replaceChildren(); if (stamp) { this.stamp.append(div('', stamp.text), div('sub', stamp.sub || '')); this.stamp.classList.add(stamp.cls || 'ok'); setTimeout(() => this.stamp.classList.add('in'), 30); }
    const cell = this.cell = view.cell, F = cell.fixture, fr = F.frame, part = prop ? prop.variant : view.part, paths = prop ? prop.paths : view.paths.map(p => ({ ...p, status: 'same' })), root = this.root, S = view.surface;
    // the bent surface: table lookup, then a point on the unrolled part (x, y) at height h along the normal
    const surf = y => { const i = Math.max(0, Math.min(S.length - 1.001, (y - S[0][0]) / (S[1][0] - S[0][0]))), a = S[Math.floor(i)], b = S[Math.floor(i) + 1], f = i - Math.floor(i); return a.map((v, k) => v + (b[k] - v) * f); };
    const P3 = (x, y, h = 0) => { const s = surf(y); return V([fr.x + x, fr.y + s[1] + h * Math.sin(s[3]), fr.z + s[2] + h * Math.cos(s[3])]); };
    const add = (geo, mat, pos, shadow = true) => { const m = new THREE.Mesh(geo, mat); if (pos) m.position.copy(pos); m.castShadow = shadow; m.receiveShadow = true; root.add(m); return m; };
    // a sheet on the surface, built strip by strip along the bumper so that it follows the bend; holes are left open
    const half = (f, y) => { const r = Math.min(f.r, f.hx, f.hy), d = Math.abs(y - f.cy); if (d >= f.hy) return null; const e = d > f.hy - r ? f.hx - r + Math.sqrt(Math.max(0, r * r - (d - (f.hy - r)) ** 2)) : f.hx; return [f.cx - e, f.cx + e]; };
    const spans = (y, outer, holes) => { const o = half(outer, y); if (!o) return []; let out = [o]; for (const hl of holes) { const c = half(hl, y); if (c) out = out.flatMap(([a, b]) => c[1] <= a || c[0] >= b ? [[a, b]] : [[a, Math.min(b, c[0])], [Math.max(a, c[1]), b]].filter(([p, q]) => q - p > 0.01)); } return out; };
    const sheet = (outer, holes, h, mat, uvScale = 0) => { const pos = [], uv = [], dy = 5;
      for (let y = outer.cy - outer.hy; y < outer.cy + outer.hy - 1e-6; y += dy) { const y1 = Math.min(outer.cy + outer.hy, y + dy); let A = spans(y + 0.01, outer, holes), B = spans(y1 - 0.01, outer, holes), ya = y, yb = y1; if (A.length !== B.length) A = B = spans((y + y1) / 2, outer, holes);
        A.forEach((a, i) => { const b = B[i], q = [[a[0], ya], [a[1], ya], [b[1], yb], [a[0], ya], [b[1], yb], [b[0], yb]]; for (const [x, yy] of q) { const p = P3(x, yy, h); pos.push(p.x, p.y, p.z); uv.push(x * uvScale, yy * uvScale); } }); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return add(g, mat); };
    const shapeOf = f => f.type === 'slot' ? { cx: f.cx, cy: f.cy, hx: f.wid / 2, hy: f.len / 2, r: f.r } : { cx: f.cx, cy: f.cy, hx: f.d / 2, hy: f.d / 2, r: f.d / 2 };

    // fixture: shaped nest block, side walls, steel table and legs
    const nest = { cx: 0, cy: 0, hx: F.nest.W / 2 + 40, hy: F.nest.L / 2 + 40, r: 20 }, resin = std(0x7f8a96, { roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide }), steel = std(0x4b5057, { metalness: 0.5, roughness: 0.45 }), zb = fr.z - 330;
    sheet(nest, [], -9, resin);
    const wallsOf = (o, h, mat, zlo) => { const pos = [], wall = (a, b) => { const lo = p => new THREE.Vector3(p.x, zlo * K, p.z); for (const p of [a, b, lo(b), a, lo(b), lo(a)]) pos.push(p.x, p.y, p.z); };
      for (let y = -o.hy; y < o.hy; y += 20) for (const x of [-o.hx, o.hx]) wall(P3(x, y, h), P3(x, Math.min(o.hy, y + 20), h));
      for (const y of [-o.hy, o.hy]) wall(P3(-o.hx, y, h), P3(o.hx, y, h));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return add(g, mat); };
    wallsOf(nest, -9, resin, zb);
    const end = P3(0, nest.hy, -9), tw = (nest.hx * 2 + 160) * K, tl = Math.abs(end.z) * 2 + 0.2;
    add(box(tw, 0.08, tl), steel, V([fr.x, fr.y, zb - 40]));
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) add(box(0.09, (zb - 80) * K, 0.09), steel, new THREE.Vector3(fr.x * K + sx * (tw / 2 - 0.07), (zb - 80) * K / 2, sy * (tl / 2 - 0.07)));
    for (const sy of [-1, 1]) add(box(tw - 0.1, 0.06, 0.06), steel, new THREE.Vector3(fr.x * K, 0.22, sy * (tl / 2 - 0.07)));
    // vacuum pads: a ring on the part shows where each pad sits underneath
    const hits = new Set(paths.filter(p => p.hits).map(p => p.hits));
    for (const k of F.pads) { const bad = hits.has(k.id), m = add(cyl(k.r * K, k.r * K, 0.012, 'y', 24), std(bad ? COL.bad : 0x2f6fb5, { roughness: 0.8 }), P3(k.x, k.y, -10)); m.rotation.x = -surf(k.y)[3];
      root.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 32 }, (_, i) => P3(k.x + k.r * Math.cos(i / 16 * Math.PI), k.y + k.r * Math.sin(i / 16 * Math.PI), 2))), new THREE.LineBasicMaterial({ color: bad ? COL.bad : 0x5d9be0 }))); }
    // the part, drawn as it will be after trimming
    const o = part.outline, outer = { cx: 0, cy: 0, hx: o.W / 2, hy: o.L / 2, r: o.r }, fits = Math.abs(o.L - F.nest.L) < 3 && Math.abs(o.W - F.nest.W) < 3;
    const holes = part.features.filter(f => paths.some(p => p.id === f.id)).map(shapeOf);
    const pm = this.partMat = new THREE.MeshPhysicalMaterial({ map: this.carbon, color: 0xffffff, roughness: 0.3, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide, clippingPlanes: [this.clip] });
    const pg = this.partG; this.partMesh = sheet(outer, holes, 0, fits ? pm : std(COL.bad, { transparent: true, opacity: 0.55, side: THREE.DoubleSide }), 1 / 90); pg.add(this.partMesh); { const sm = pm.clone(); sm.clippingPlanes = []; this.standIn = new THREE.Mesh(this.partMesh.geometry, fits ? sm : this.partMesh.material); root.add(this.standIn); this.standIn.visible = false; }   // a carbon bumper waits on the fixture while the tracked part is elsewhere
    // what the robot still has to cut away: the material in each cut-out and the rough edge around the part
    this.plugs = part.features.filter(f => paths.some(p => p.id === f.id)).map(f => { const k = sheet(shapeOf(f), [], 0, pm, 1 / 90); pg.add(k); return { id: f.id, mesh: k }; });
    { const k = sheet({ cx: 0, cy: 0, hx: outer.hx + 25, hy: outer.hy + 25, r: outer.r + 25 }, [outer], 0, pm, 1 / 90); pg.add(k); this.plugs.push({ id: paths.find(p => p.type === 'outline')?.id, mesh: k }); }
    // the mould the part is laid up and cured on, a cradle of the same shape on the bench, and the finished parts in the rack
    { const mo = { cx: 0, cy: 0, hx: outer.hx + 30, hy: outer.hy + 30, r: outer.r + 30 }, tm = std(0x59606a, { metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide }), mg = this.mouldG, e = P3(0, mo.hy, -3);
      mg.add(sheet(mo, [], -3, tm), wallsOf(mo, -3, tm, zb), add(box((mo.hx * 2 + 40) * K, 0.03, Math.abs(e.z) * 2 + 0.04), tm, V([fr.x, fr.y, zb - 15])));
      this.fx = fr.x * K; this.fz = -fr.y * K; this.cradleG.add(mg.clone(true)); this.cradleG.position.set(PLANT.x.bench - this.fx, 0, PLANT.z.bench - this.fz);
      for (let i = 0; i < PLANT.rack_slots; i++) { const c = this.partMesh.clone(); c.position.set(PLANT.x.bench - this.fx, i * PLANT.rack_pitch_m, PLANT.z.rack - this.fz); this.rackG.add(c); } }
    this.label(`${part.name || part.id}, ${part.laminate_mm} mm carbon`, P3(o.W / 2 + 60, 0, 60), 'name');
    // tool paths, coloured by what happened to each cut. Each point: [X, Y, Z, ny, nz, height above the surface]
    const onSurf = q => V([q[0], q[1] + q[3] * (5 - q[5]), q[2] + q[4] * (5 - q[5])]), lift = (q, d) => V([q[0], q[1] + q[3] * d, q[2] + q[4] * d]);
    for (const p of paths) { const col = p.bad ? COL.bad : COL[p.status] || COL.same, cq = p.pts.filter(q => q[5] < 0), cut = cq.map(onSurf); if (cut.length < 2) continue;
      this.pathG.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(cut), new THREE.LineBasicMaterial({ color: col })));
      if (p.bad || (prop && p.status !== 'same')) { this.pathG.add(add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cut, false, 'catmullrom', 0), Math.min(500, cut.length * 4), 0.005, 6), new THREE.MeshBasicMaterial({ color: col }), null, false));
        if (p.type !== 'outline' || p.bad) { const m = cq[Math.floor(cq.length / 2)], a = cq[0], c = [0, 1, 2, 3, 4].map(k => (m[k] + a[k]) / 2); this.label(`${p.id}: ${p.hits ? 'cuts into pad ' + p.hits : p.bad ? 'fails a check' : p.status === 'added' ? 'new' : 'changed'}`, lift(c, 110), p.bad ? 'bad' : p.status === 'added' ? 'ok' : ''); } } }
    for (const x of (prop?.removed || [])) { const l = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(x.edge.map(V)), new THREE.LineDashedMaterial({ color: COL.removed, dashSize: 0.012, gapSize: 0.01 })); l.computeLineDistances(); root.add(l); const e = x.edge[0]; this.label(`${x.id}: removed`, V([e[0], e[1], e[2] + 100])); }
    this.key.style.display = prop ? '' : 'none';
    this.robot(cell.robot, cell.tool);
    // timeline: every program point in cell coordinates with the direction of the cutter, block after block
    this.line = []; for (const p of paths) for (const q of p.pts) this.line.push({ p: q.slice(0, 3), n: [q[3], q[4]], block: p.id, cutting: q[5] < 0 });
    this.seg = this.line.map((x, i) => i ? Math.hypot(...x.p.map((v, k) => v - this.line[i - 1].p[k])) : 0); this.total = this.seg.reduce((s, v) => s + v, 0);
    // a proposal starts the animation at its first changed cut, so the change is seen at once
    this.blockEnd = {}; { let acc = 0, cutLen = 0; this.line.forEach((x, i) => { acc += this.seg[i]; this.blockEnd[x.block] = acc; if (i && x.cutting && this.line[i - 1].cutting) cutLen += this.seg[i]; }); this.trimMin = Math.max(1, Math.round(cutLen / (view.P?.FEED_CUT || 1500) + (this.total - cutLen) / 12000)); }
    this.still();
    if (prop) { const k = this.line.findIndex((x, i) => i && paths.find(p => p.id === x.block)?.status !== 'same'); if (k > 0) this.t = this.seg.slice(0, k + 1).reduce((s, v) => s + v, 0); }
  }

  /** a large six-axis robot: base frame, rotating column with counterbalance, link arm, arm with its motors, in-line wrist, spindle */
  robot(R, T) {
    const g = R.geom, a1 = this.a1 = g.a1_mm * K, h2 = this.h2 = R.shoulder_h_mm * K, l1 = this.l1 = g.link_mm * K, l2 = this.l2 = g.arm_mm * K, root = this.rob = new THREE.Group(); this.root.add(root); this.railX = 0;
    const orange = std(0xf0611a, { roughness: 0.42, metalness: 0.2 }), black = std(0x1b1d20, { roughness: 0.5, metalness: 0.35 }), grey = std(0x9aa1a9, { metalness: 0.65, roughness: 0.3 }), dark = std(0x3a3e44, { metalness: 0.4, roughness: 0.5 });
    const M = (parent, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
    // base frame, bolted to the floor
    M(root, box(1.0, 0.04, 1.0), dark, 0, 0.02, 0); M(root, cyl(0.38, 0.43, 0.26, 'y', 40), black, 0, 0.17, 0); M(root, cyl(0.40, 0.40, 0.03, 'y', 40), grey, 0, 0.315, 0);
    for (let i = 0; i < 4; i++) M(root, box(0.16, 0.2, 0.1), black, Math.cos(i * Math.PI / 2 + 0.6) * 0.42, 0.13, Math.sin(i * Math.PI / 2 + 0.6) * 0.42).rotation.y = -(i * Math.PI / 2 + 0.6);
    // rotating column (axis 1)
    const tu = this.turret = new THREE.Group(); root.add(tu);
    M(tu, cyl(0.36, 0.38, 0.13, 'y', 40), orange, 0, 0.395, 0);
    M(tu, box(0.66, 0.34, 0.5), orange, 0.1, 0.59, -0.02); M(tu, box(0.3, 0.2, 0.44), orange, -0.2, 0.52, -0.02);
    M(tu, cyl(0.25, 0.25, 0.5, 'z', 36), orange, a1, h2, -0.02); M(tu, cyl(0.2, 0.2, 0.05, 'z', 36), grey, a1, h2, 0.245);
    M(tu, cyl(0.1, 0.1, 0.34, 'y'), black, -0.1, 0.93, 0.1); M(tu, cyl(0.105, 0.105, 0.05, 'y'), grey, -0.1, 0.77, 0.1);            // motor of axis 1
    M(tu, cyl(0.1, 0.1, 0.32, 'z'), black, a1, h2, -0.43); M(tu, box(0.09, 0.07, 0.12), black, a1, h2 + 0.13, -0.5);                 // motor of axis 2
    M(tu, box(0.12, 0.3, 0.2), black, -0.33, 0.62, -0.02);                                                                              // cable entry at the back
    this.cb = new THREE.Group(); tu.add(this.cb); M(this.cb, cyl(0.085, 0.085, 0.62, 'x'), black, 0.34, 0, 0); M(this.cb, cyl(0.03, 0.03, 1, 'x'), grey, 0.5, 0, 0); M(this.cb, cyl(0.1, 0.1, 0.1, 'z'), black, 0, 0, 0);   // counterbalance
    // link arm (axis 2)
    const sh = this.shoulder = new THREE.Group(); sh.position.set(a1, h2, 0); tu.add(sh);
    M(sh, cyl(0.2, 0.2, 0.17, 'z', 32), orange, 0, 0, 0.16); M(sh, cyl(0.17, 0.17, 0.17, 'z', 32), orange, l1, 0, 0.16);
    const la = M(sh, box(l1, 0.27, 0.15), orange, l1 / 2, 0, 0.16); la.geometry.translate(0, 0, 0);
    M(sh, box(l1 * 0.7, 0.3, 0.03), orange, l1 / 2, 0, 0.245);                                                                         // rib on the link arm
    M(sh, cyl(0.035, 0.035, l1 * 0.9, 'x', 12), black, l1 / 2, 0.16, 0.2); for (const f of [0.2, 0.5, 0.8]) M(sh, box(0.05, 0.06, 0.1), dark, l1 * f, 0.15, 0.2);  // cable hose and clamps
    // arm (axis 3) with the three wrist motors at the back
    const el = this.elbow = new THREE.Group(); el.position.set(l1, 0, 0); sh.add(el);
    M(el, cyl(0.19, 0.19, 0.3, 'z', 32), orange, 0, 0, -0.07); M(el, box(0.52, 0.32, 0.3), orange, -0.03, 0.02, -0.07);
    M(el, cyl(0.085, 0.085, 0.26, 'z'), black, 0, 0, -0.33);                                                                            // motor of axis 3
    for (const [y, z] of [[0.1, -0.15], [0.1, 0.0], [-0.06, -0.075]]) { M(el, cyl(0.062, 0.062, 0.3, 'x', 20), black, -0.43, y, z); M(el, box(0.07, 0.05, 0.07), black, -0.5, y + 0.07, z); }
    M(el, cyl(0.1, 0.15, l2 * 0.52, 'x', 28), orange, 0.22 + l2 * 0.26, 0, -0.03); M(el, cyl(0.092, 0.1, l2 * 0.3, 'x', 28), orange, 0.22 + l2 * 0.52 + l2 * 0.15, 0, 0);
    M(el, cyl(0.04, 0.04, l2 * 0.8, 'x', 12), black, l2 * 0.45, 0.2, -0.03); for (const f of [0.15, 0.5, 0.8]) M(el, box(0.05, 0.1, 0.09), dark, l2 * f, 0.16, -0.03);  // energy supply on the arm
    M(el, new THREE.SphereGeometry(0.115, 28, 20), orange, l2, 0, 0); M(el, cyl(0.1, 0.1, 0.25, 'z', 28), dark, l2, 0, 0);            // in-line wrist (axes 4 to 6)
    // spindle on the flange: its tip is the cutter, its length is the tool length
    const tl = T.length_mm * K, to = this.tool = new THREE.Group(); root.add(to);
    M(to, cyl(0.085, 0.085, 0.05, 'y'), grey, 0, -0.13, 0); M(to, box(0.2, 0.09, 0.2), dark, 0, -0.2, 0);
    M(to, cyl(0.075, 0.075, tl - 0.34, 'y', 28), std(0x2d5f9e, { metalness: 0.4, roughness: 0.4 }), 0, -0.245 - (tl - 0.34) / 2, 0);
    M(to, cyl(0.07, 0.078, 0.02, 'y', 28), grey, 0, -tl + 0.105, 0); M(to, cyl(0.022, 0.07, 0.06, 'y', 24), grey, 0, -tl + 0.065, 0);
    M(to, cyl(Math.max(T.cutter_d * K / 2, 0.004), Math.max(T.cutter_d * K / 2, 0.004), 0.035, 'y', 10), std(0xd9dde2, { metalness: 0.8, roughness: 0.2 }), 0, -tl + 0.0175, 0);
    M(to, cyl(0.03, 0.03, 0.2, 'x', 12), black, 0.13, -0.3, 0);                                                                         // supply hose stub
    // what the robot does on the finishing line, shown at the tool tip: a sanding disc, a spray cone, a welding arc
    const fxm = (c, o = 0.9) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide }), fx = this.fxs = {};
    fx.Sanding = M(to, cyl(0.1, 0.1, 0.014, 'y', 6), fxm(0x35d07f), 0, -tl - 0.007, 0); fx['Powder coating'] = M(to, new THREE.ConeGeometry(0.13, 0.15, 24, 1, true), fxm(0xff8a3c, 0.4), 0, -tl - 0.075, 0);
    fx.Welding = M(to, new THREE.SphereGeometry(0.028, 12, 10), fxm(0xd9c8ff), 0, -tl, 0); for (const k of Object.values(fx)) { k.castShadow = k.receiveShadow = false; k.visible = false; }
    this.fxLight = new THREE.PointLight(0xffffff, 0, 3, 1.8); this.fxLight.position.set(0, -tl - 0.05, 0); to.add(this.fxLight);
    this.label(`${R.maker} ${R.model}, ${T.cutter_d} mm cutter`, new THREE.Vector3(-0.1, 0.25, 0.75), 'name');
    this.label('Safety fence · gate locked while the robot runs', this.doorPos, 'name');
  }
  pose(tcp, n) {            // tcp in cell mm, n = direction the cutter stands in (y, z)
    tcp = [tcp[0] - this.railX, tcp[1], tcp[2]]; this.rob.position.x = this.railX * K;                 // the robot stands railX mm along its floor rail
    const tl = this.cell.tool.length_mm, w = [tcp[0], tcp[1] + n[0] * tl, tcp[2] + n[1] * tl], az = Math.atan2(w[1], w[0]), { a1, h2, l1, l2 } = this;
    const r = Math.hypot(w[0], w[1]) * K - a1, dz = w[2] * K - h2, d = Math.max(Math.abs(l1 - l2) + 0.02, Math.min(Math.hypot(r, dz), l1 + l2 - 0.001));
    const q1 = Math.atan2(dz, r) + Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)), ex = Math.cos(q1) * l1, ey = Math.sin(q1) * l1, q2 = Math.atan2(dz - ey, r - ex);
    this.turret.rotation.y = az; this.shoulder.rotation.z = q1; this.elbow.rotation.z = q2 - q1;
    const A = [-0.27, h2 + 0.1], B = [a1 + Math.cos(q1) * 0.5, h2 + Math.sin(q1) * 0.5]; this.cb.position.set(A[0], A[1], -0.02); this.cb.rotation.z = Math.atan2(B[1] - A[1], B[0] - A[0]); this.cb.children[1].scale.x = Math.hypot(B[0] - A[0], B[1] - A[1]); this.cb.children[1].position.x = this.cb.children[1].scale.x / 2;
    const W = V(w), tip = V(tcp); this.tool.position.copy(W); this.tool.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), tip.sub(W).normalize());
  }
  /** the cell on its own: part on the fixture, gate down, everything else in the factory at rest */
  still() {
    if (!this.partG) return; const st = stateAt(0); this.factory.apply(st, 0); this.mouldG.position.set(st.mould.x - this.fx, 0, st.mould.z - this.fz); this.partG.position.set(0, 0, 0); this.setGate(0, 'green'); this.clip.constant = 1e6; this.railX = 0; this.effect(null); this.standIn.visible = false;
    for (const p of this.plugs) p.mesh.visible = false; this.pathG.visible = true; this.rackG.children.forEach(c => { c.visible = false; }); const m = this.partMat; m.roughness = 0.3; m.clearcoat = 1; m.color.setRGB(1, 1, 1);
  }
  /** one moment of the factory timeline */
  flow(st, dt) {
    const f = this.factory, c = st.part.cured, m = this.partMat, s = this.total * Math.max(0, Math.min(1, (st.cell.trim - 0.04) / 0.92)); f.apply(st, dt);
    this.mouldG.position.set(st.mould.x - this.fx, 0, st.mould.z - this.fz); this.partG.position.set(st.part.x - this.fx, st.part.y, st.part.z - this.fz); this.setGate(st.cell.gate, st.cell.light); this.standIn.visible = Math.hypot(st.part.x - this.fx, st.part.z - this.fz) > 5 && st.cell.gate === 0;
    m.roughness = 0.9 - 0.6 * c; m.clearcoat = c; m.color.setRGB(0.6 + 0.4 * c, 0.6 + 0.4 * c, 0.6 + 0.4 * c);                          // uncured prepreg is dull, the cured part shines
    this.clip.constant = st.phase.id === 'layup' ? -(st.part.z + 0.95 - 1.9 * st.part.laid) : 1e6;                                          // the laminate grows along the mould
    for (const p of this.plugs) p.mesh.visible = st.part.trim < 1 && s < this.blockEnd[p.id] - 1e-6;
    this.pathG.visible = st.cell.cutting; this.rackG.children.forEach((k, i) => { k.visible = i < st.rack; });
    // the robot: parked while the gate is open, then the released program once, then parked again
    const X = this.railX = 0, park = { p: [X + 1000, 0, 1900], n: [0, 1] }, jb = st.robot.job, E = v => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); }, mix = (a, b, e) => a.map((v, k) => v + (b[k] - v) * e);
    if (jb) {            // a job on the finishing line: drive there, look, work, lift
      const o = f.objs[jb.index], top = o.top * 1000, hov = [f.beltLine.xs * 1000, -f.beltLine.z * 1000, top + 330], g = jb.f, pi = Math.PI; let tcp, on = false;
      if (jb.stage === 'travel') tcp = mix(park.p, hov, E((g - 0.35) / 0.65)); else if (jb.stage === 'scan') tcp = [hov[0] + 170 * Math.sin(2 * pi * g), hov[1], hov[2]]; else if (jb.stage === 'lift') tcp = mix(hov, park.p, E(g));
      else { const ww = E(Math.min(1, g / 0.12, (1 - g) / 0.12)); let d;
        if (jb.task === 'Sanding') d = [110 * Math.cos(8 * pi * g) + 60 * Math.sin(2 * pi * g), 90 * Math.sin(8 * pi * g), 16];
        else if (jb.task === 'Powder coating') d = [190 * Math.sin(6 * pi * g), 130 * (2 * g - 1), 170];
        else { const a = E((g - 0.12) / 0.3), b = E((g - 0.58) / 0.3), gap = g > 0.42 && g < 0.58; d = [-140 + 280 * a - 280 * b, -90 + 180 * E((g - 0.42) / 0.16), gap ? 16 + 70 * Math.sin(pi * (g - 0.42) / 0.16) : 16]; on = !gap; }
        tcp = mix(hov, [hov[0] + d[0] * 0.75, hov[1] + d[1] * 0.75, top + d[2]], ww); on = ww > 0.9 && (jb.task !== 'Welding' || on); }
      this.pose(tcp, [0, 1]); this.effect(on ? jb.task : null, dt);
    } else { const w = st.cell.cutting ? Math.min(1, st.cell.trim / 0.04, (1 - st.cell.trim) / 0.04) : 0, at = this.along(s), e = w * w * (3 - 2 * w);
      this.pose(mix(park.p, at.p, e), mix(park.n, at.n, e)); this.effect(null); }
    this.read.textContent = `${st.clock}  ·  part ${st.cycle + 1}  ·  ${st.phase.label}`;
  }
  /** light up the process at the tool tip: 'Sanding', 'Powder coating', 'Welding' or nothing */
  effect(task, dt = 0) { if (!this.fxs) return; for (const [k, m] of Object.entries(this.fxs)) m.visible = k === task; const L = this.fxLight;
    if (!task) { L.intensity = 0; return; } const fl = 0.75 + 0.25 * Math.sin(performance.now() / 23) * Math.sin(performance.now() / 7);
    L.color.set({ Sanding: 0x35d07f, 'Powder coating': 0xff8a3c, Welding: 0xb79cff }[task]); L.intensity = { Sanding: 1.5, 'Powder coating': 4, Welding: 9 * fl }[task];
    this.fxs.Sanding.rotation.y += dt * 30; if (task === 'Welding') this.fxs.Welding.scale.setScalar(0.7 + fl); }
  /** the program point s mm along the path */
  along(s) { let i = 1; while (i < this.line.length - 1 && s > this.seg[i]) { s -= this.seg[i]; i++; }
    const A = this.line[i - 1], B = this.line[i], f = this.seg[i] ? Math.min(1, s / this.seg[i]) : 0, mix = (a, b) => a.map((v, k) => v + (b[k] - v) * f); return { p: mix(A.p, B.p), n: mix(A.n, B.n), A, B, i }; }
  frame() {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    if (this.box.hidden || !this.line?.length) return;
    if (this.mode === 'factory') { if (!this.paused) this.simT += dt * { 1: 1, 2: 2, 4: 2.5, 12: 6 }[this.speed]; this.st = stateAt(this.simT, { trimMin: this.trimMin }); if (this.modify) this.st = this.modify(this.st); this.flow(this.st, this.paused ? 0 : dt); }
    else { if (!this.paused) this.t = (this.t + dt * 300 * this.speed) % this.total;       // mm along the program per second, for watching
      const at = this.along(this.t); this.railX = 0; this.pose(at.p, at.n); this.read.textContent = `${at.B.block}: ${at.B.cutting && at.A.cutting ? 'cutting' : 'moving'}  ·  point ${at.i} of ${this.line.length - 1}`; }
    this.controls.update(); { const c = this.camera.position; for (const f of this.fenceSides) f.mat.opacity = (c.x - f.a[0]) * f.n[0] + (c.z - f.a[1]) * f.n[1] > 0 ? 0.12 : 0.6; }
    this.renderer.render(this.scene, this.camera);
    const w = this.box.clientWidth, h = this.box.clientHeight;
    for (const l of this.mode === 'factory' ? Object.values(this.factory.labels) : this.labels) { const p = l.pos.clone().project(this.camera); l.e.style.display = p.z > 1 || l.hide ? 'none' : ''; l.e.style.transform = `translate(-50%,-50%) translate(${(p.x + 1) / 2 * w}px,${(1 - p.y) / 2 * h}px)`; }
  }
}
