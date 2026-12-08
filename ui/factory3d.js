// The small factory around the KUKA trimming cell: layup station, autoclave, CNC machine with its conveyor, bench with
// a measuring portal, finished-parts rack and the transport vehicle on the aisle.
// It draws the state that factory-sim.js computes and decides nothing. Machines are simple likenesses, not CAD models.
import * as THREE from 'three';
import { PLANT, OBJECTS } from './factory-sim.js';

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.15, ...o });
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const cyl = (r0, r1, len, axis = 'y', seg = 24, open = false) => { const g = new THREE.CylinderGeometry(r0, r1, len, seg, 1, open); if (axis === 'x') g.rotateZ(-Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); return g; };
const glow = (color, k = 1) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: k, roughness: 0.5 });
const lerp = (a, b, f) => a + (b - a) * f;

export class Factory {
  constructor(scene, labBox) {
    const g = this.g = new THREE.Group(); scene.add(g); this.labBox = labBox; this.labels = {}; this.spin = [];
    const m = this.m = { white: std(0xeef0f2, { roughness: 0.45 }), light: std(0xcdd2d8, { roughness: 0.5 }), dark: std(0x2a2d31, { roughness: 0.55, metalness: 0.3 }), steel: std(0x8d949c, { metalness: 0.65, roughness: 0.35 }),
      yellow: std(0xf2b705, { roughness: 0.5 }), blue: std(0x2d5f9e, { roughness: 0.45, metalness: 0.2 }), alu: std(0xd5d9de, { metalness: 0.8, roughness: 0.28 }), black: std(0x15171a, { roughness: 0.8 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x9cc4e4, transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide }), wood: std(0xb08a5a, { roughness: 0.85, metalness: 0 }) };
    this.building(); this.agvBuild(); this.layup(); this.autoclave(); this.cellExtras(); this.finishing(); this.cnc(); this.bench(); this.rack();
    const Z = PLANT.z, X = PLANT.x;
    this.label('layup', 'Layup', [X.layup, 3.05, Z.layup]); this.label('autoclave', 'Autoclave', [1.2, 3.75, Z.autoclave]); this.label('cell', 'KUKA', [0.6, 2.9, 0]); this.label('job', '', [0, 1.6, 0]); this.labels.job.hide = true;
    this.label('cnc', 'CNC', [-1.3, 3.0, 5]); this.label('bench', 'Bench', [X.bench, 2.25, Z.bench - 0.6]); this.label('rack', 'Parts', [X.bench, 3.0, Z.rack]); this.label('agv', 'Transport', [PLANT.aisle_x, 1.55, 0]);
  }
  M(parent, geo, mat, x = 0, y = 0, z = 0, shadow = true) { const k = new THREE.Mesh(geo, mat); k.position.set(x, y, z); k.castShadow = shadow; k.receiveShadow = true; parent.add(k); return k; }
  label(id, name, pos) { const e = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span'); e.className = 's3-l st'; b.textContent = name; e.append(b, s); this.labBox.append(e); this.labels[id] = { e, s, pos: new THREE.Vector3(...pos) }; }
  /** a roller table top at deck height: frame, rollers and legs. cx, cz centre; lx, lz size */
  rollerTable(parent, cx, cz, lx, lz, legs = true) {
    const { M, m } = this, D = PLANT.deck_m; M.call(this, parent, box(lx, 0.05, lz), m.dark, cx, D - 0.045, cz);
    for (let x = -lx / 2 + 0.08; x <= lx / 2 - 0.07; x += 0.14) M.call(this, parent, cyl(0.02, 0.02, lz - 0.1, 'z', 10), m.steel, cx + x, D - 0.02, cz, false);
    if (legs) for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.call(this, parent, box(0.06, D - 0.07, 0.06), m.dark, cx + sx * (lx / 2 - 0.05), (D - 0.07) / 2, cz + sz * (lz / 2 - 0.05));
  }
  tower(parent, x, y, z) { const mats = ['#c62828', '#f2b705', '#2e9e4f'].map(c => glow(c, 0.05)); this.M(parent, cyl(0.015, 0.015, 0.25, 'y', 8), this.m.dark, x, y + 0.125, z); mats.forEach((mt, k) => this.M(parent, cyl(0.04, 0.04, 0.08, 'y', 16), mt, x, y + 0.45 - k * 0.085, z, false)); return mats; }
  static lamp(mats, which) { mats.forEach((mt, k) => { mt.emissiveIntensity = ['red', 'yellow', 'green'][k] === which ? 1.8 : 0.05; }); }

  building() {
    const g = this.g, { m } = this, wall = std(0xe6e8eb, { roughness: 0.95, metalness: 0 }), plane = (w, h, x, y, z, ry, mat) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); p.position.set(x, y, z); p.rotation.y = ry; p.receiveShadow = true; g.add(p); return p; };
    plane(30, 5.2, -6.2, 2.6, -1.8, Math.PI / 2, wall); plane(13.4, 5.2, 0.5, 2.6, -16.8, 0, wall);          // two walls, seen from inside only
    plane(27, 1.1, -6.18, 3.9, -1.8, Math.PI / 2, new THREE.MeshBasicMaterial({ color: 0xd3e6f6 }));          // window band
    for (let z = -16.6; z <= 13.2; z += 4.95) this.M(g, box(0.28, 5.2, 0.28), m.light, -6.05, 2.6, z);
    const line = (w, d, x, z, mat = m.yellow) => this.M(g, box(w, 0.004, d), mat, x, 0.004, z, false);
    line(0.08, 29, 4.2, -1.8); line(0.08, 29, 5.8, -1.8);                                                      // the aisle
    for (const z of Object.values(PLANT.z).slice(0, 4)) for (const s of [-1.25, 1.25]) line(1.6, 0.06, 5, z + s);
  }
  agvBuild() {
    const a = this.agv = new THREE.Group(), { m } = this, D = PLANT.deck_m; a.position.set(PLANT.aisle_x, 0, PLANT.z.layup); this.g.add(a);
    this.M(a, box(1.0, 0.1, 2.16), m.dark, 0, 0.08, 0); this.M(a, box(0.94, 0.24, 2.08), m.white, 0, 0.24, 0);
    for (const sz of [-1, 1]) { this.M(a, box(0.96, 0.05, 0.03), m.yellow, 0, 0.16, sz * 1.07); for (const sx of [-1, 1]) this.M(a, box(0.07, D - 0.41, 0.07), m.steel, sx * 0.36, 0.36 + (D - 0.41) / 2, sz * 0.85); }
    this.agvLed = glow(0x2e9e4f, 1.5); for (const sz of [-1, 1]) this.M(a, box(0.6, 0.03, 0.02), this.agvLed, 0, 0.3, sz * 1.045, false);
    this.M(a, cyl(0.07, 0.07, 0.07, 'y', 20), m.black, 0.33, 0.395, 0.95); this.rollerTable(a, 0, 0, 0.9, 2.0, false);
  }
  layup() {
    const g = this.g, { m } = this, z = PLANT.z.layup, x = PLANT.x.layup;
    this.rollerTable(g, x, z, 0.9, 2.0);
    for (const s of [-1, 1]) this.M(g, box(0.06, 2.7, 0.06), m.light, x - 0.62, 1.35, z + s * 1.2); this.M(g, box(0.06, 0.06, 2.46), m.light, x - 0.62, 2.7, z); this.M(g, box(0.75, 0.05, 0.06), m.light, x - 0.27, 2.7, z - 1.2); this.M(g, box(0.75, 0.05, 0.06), m.light, x - 0.27, 2.7, z + 1.2);
    this.M(g, box(0.12, 0.04, 2.3), glow(0xfff6e0, 1.2), x, 2.66, z, false);                                    // work light
    for (const s of [-1, 1]) this.M(g, box(0.07, 1.75, 0.5), m.dark, 1.7, 0.875, z + s * 0.8);                  // prepreg rolls on a rack
    for (let i = 0; i < 3; i++) { this.M(g, cyl(0.15, 0.15, 1.4, 'z', 28), m.black, 1.7, 0.5 + i * 0.5, z); this.M(g, cyl(0.04, 0.04, 1.66, 'z', 12), m.steel, 1.7, 0.5 + i * 0.5, z); }
    this.M(g, box(1.3, 2.0, 0.9), m.white, -0.4, 1.0, z - 1.6); this.M(g, box(0.02, 1.8, 0.02), m.dark, -0.4, 1.0, z - 1.14); this.M(g, box(0.04, 0.4, 0.05), m.steel, -0.3, 1.1, z - 1.12);   // freezer for the prepreg
  }
  autoclave() {
    const g = this.g, { m } = this, cx = PLANT.x.autoclave, cz = PLANT.z.autoclave, R = 1.45, cy = 1.55, L = 4, D = PLANT.deck_m;
    const shell = this.acShell = std(0xc3cad2, { metalness: 0.55, roughness: 0.32, side: THREE.DoubleSide, emissive: 0xff5a1f, emissiveIntensity: 0 });
    this.M(g, cyl(R, R, L, 'x', 56, true), shell, cx, cy, cz);
    const back = this.M(g, new THREE.SphereGeometry(R, 40, 20), shell, cx - L / 2, cy, cz); back.scale.x = 0.38;
    for (const dx of [-1.2, 0, 1.2, 1.95]) { const t = this.M(g, new THREE.TorusGeometry(R + 0.02, dx > 1.5 ? 0.11 : 0.05, 10, 56), dx > 1.5 ? m.steel : shell, cx + dx, cy, cz); t.rotation.y = Math.PI / 2; }
    for (const dx of [-1.3, 1.1]) this.M(g, box(0.34, 0.95, 2.5), m.dark, cx + dx, 0.475, cz);
    this.M(g, box(L - 0.3, 0.04, 1.9), m.dark, cx, D - 0.02, cz, false);                                         // floor inside
    this.acGlow = new THREE.MeshBasicMaterial({ color: 0x1a1210 }); const disc = new THREE.Mesh(new THREE.CircleGeometry(R - 0.05, 40), this.acGlow); disc.position.set(cx - L / 2 + 0.25, cy, cz); disc.rotation.y = Math.PI / 2; g.add(disc);
    this.acLight = new THREE.PointLight(0xff7a30, 0, 7, 1.6); this.acLight.position.set(cx + 0.6, cy + 0.3, cz); g.add(this.acLight);
    // the door: a dished disc that slides sideways on a rail above
    const d = this.acDoor = new THREE.Group(); d.position.set(cx + L / 2 + 0.2, cy, cz); g.add(d);
    this.M(d, cyl(R + 0.1, R + 0.1, 0.14, 'x', 56), m.steel, -0.05, 0, 0); const dish = this.M(d, new THREE.SphereGeometry(R - 0.05, 40, 20), m.blue, 0, 0, 0); dish.scale.x = 0.22;
    this.acEye = glow(0xff7a30, 0); const eye = this.M(d, cyl(0.11, 0.11, 0.04, 'x', 24), this.acEye, 0.31, 0.25, 0, false); const wheel = this.M(d, new THREE.TorusGeometry(0.22, 0.025, 8, 28), m.dark, 0.36, -0.3, 0); wheel.rotation.y = Math.PI / 2;
    this.M(d, box(0.1, 0.42, 0.1), m.dark, 0, R + 0.27, -0.7); this.M(d, box(0.1, 0.42, 0.1), m.dark, 0, R + 0.27, 0.7);
    const rz0 = cz - 1.75, rz1 = cz + 4.95; this.M(g, box(0.18, 0.2, rz1 - rz0), m.yellow, cx + L / 2 + 0.2, cy + R + 0.56, (rz0 + rz1) / 2);
    for (const z of [rz0 + 0.1, rz1 - 0.1]) this.M(g, box(0.16, cy + R + 0.46, 0.16), m.yellow, cx + L / 2 + 0.2, (cy + R + 0.46) / 2, z);
    this.rollerTable(g, 3.2, cz, 2.55, 1.7);                                                                       // bridge between the door and the aisle
    this.M(g, cyl(0.07, 0.07, 3.2, 'x', 14), m.steel, cx - 0.2, cy + R + 0.09, cz - 0.5); this.M(g, cyl(0.07, 0.07, 1.2, 'y', 14), m.steel, cx - 1.8, cy + R - 0.45, cz - 0.5); this.M(g, cyl(0.05, 0.05, 2.2, 'x', 14), m.blue, cx + 0.2, cy + R + 0.07, cz + 0.45);
    this.M(g, box(1.3, 1.7, 1.0), std(0x3f6b57, { roughness: 0.5 }), cx - 1.7, 0.85, cz - 2.4); this.M(g, cyl(0.07, 0.07, 1.9, 'y', 14), m.steel, cx - 1.8, 2.3, cz - 1.95);   // pressure and vacuum unit
    this.M(g, box(0.75, 1.9, 0.5), m.light, 2.7, 0.95, cz - 2.3); const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.36), new THREE.MeshBasicMaterial({ color: 0x14324d })); scr.position.set(3.08, 1.45, cz - 2.3); scr.rotation.y = Math.PI / 2; g.add(scr);
    this.acLamps = this.tower(g, 2.7, 1.9, cz - 2.3);
  }
  cellExtras() {
    const g = this.g, { m } = this; this.M(g, box(0.75, 1.65, 0.8), m.dark, -4.3, 0.825, 3.45); this.M(g, box(0.77, 0.12, 0.82), std(0xf0611a), -4.3, 1.45, 3.45);     // robot controller, outside the fence
    this.M(g, box(0.9, 1.9, 0.9), m.light, -3.0, 0.95, -3.6); this.M(g, cyl(0.16, 0.16, 1.1, 'y', 18), m.steel, -3.0, 2.45, -3.6); this.M(g, cyl(0.16, 0.16, 1.3, 'z', 18), m.steel, -3.0, 2.95, -3.0);   // dust extraction
  }
  /** the floor rail the robot rides on, and the finishing line: ten pieces on stands, five on each side of the rail */
  finishing() {
    const g = this.g, { m } = this, B = this.beltLine = { z: 1.3, xs: -1.0, P: 0.6, x0: -5.35, x1: 0.95, H: 0.42 }, L = B.x1 - B.x0, cx = (B.x0 + B.x1) / 2;
    this.M(g, box(L, 0.1, 0.72), m.dark, cx, B.H - 0.07, B.z); this.M(g, box(L - 0.06, 0.012, 0.6), m.black, cx, B.H - 0.012, B.z, false);              // conveyor: frame and belt
    for (const s of [-1, 1]) this.M(g, box(L, 0.05, 0.03), m.steel, cx, B.H + 0.015, B.z + s * 0.345, false);
    for (let x = B.x0 + 0.25; x < B.x1; x += 1.2) for (const s of [-1, 1]) this.M(g, box(0.06, B.H - 0.12, 0.06), m.steel, x, (B.H - 0.12) / 2, B.z + s * 0.3);
    for (const x of [B.x0, B.x1]) this.M(g, cyl(0.06, 0.06, 0.66, 'z', 16), m.steel, x, B.H - 0.07, B.z, false);
    this.cleats = Array.from({ length: Math.floor(L / 0.3) }, () => this.M(g, box(0.02, 0.006, 0.58), m.steel, 0, B.H - 0.004, B.z, false));
    { const y = B.H + 0.75, x = B.xs - 0.55; for (const s of [-1, 1]) this.M(g, box(0.05, y, 0.05), m.yellow, x, y / 2, B.z + s * 0.42); this.M(g, box(0.05, 0.05, 0.89), m.yellow, x, y, B.z); this.M(g, box(0.1, 0.08, 0.14), m.black, x, y - 0.06, B.z, false); }   // camera gate before the robot
    this.M(g, cyl(0.42, 0.48, 0.04, 'y', 28), m.dark, 0, 0.02, 0, false);                                                                 // robot base plate
    const raw = 0x8f969e, part = (grp, geo, mat, x, y, z) => { const k = this.M(grp, geo, mat, x, y, z); k.userData.part = true; return k; };
    const shapes = {
      's-curve': (q, mt) => { const ge = new THREE.PlaneGeometry(0.62, 0.5, 24, 1), p = ge.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, 0.07 * Math.sin(p.getX(i) / 0.31 * Math.PI)); ge.rotateX(-Math.PI / 2); ge.computeVertexNormals(); mt.side = THREE.DoubleSide; part(q, ge, mt, 0, 0.09, 0); return 0.17; },
      window: (q, mt) => { for (const s of [-1, 0, 1]) { part(q, box(0.62, 0.05, 0.05), mt, 0, 0.025, s * 0.25); part(q, box(0.05, 0.05, 0.55), mt, s * 0.285, 0.025, 0); } return 0.05; },
      container: (q, mt) => { part(q, box(0.68, 0.36, 0.4), mt, 0, 0.18, 0); for (let i = -4; i <= 4; i++) part(q, box(0.02, 0.32, 0.42), mt, i * 0.075, 0.18, 0); return 0.36; },
      table: (q, mt) => { part(q, box(0.62, 0.04, 0.48), mt, 0, 0.3, 0); for (const a of [-1, 1]) for (const b of [-1, 1]) part(q, box(0.04, 0.28, 0.04), mt, a * 0.27, 0.14, b * 0.2); return 0.32; },
      sphere: (q, mt) => { part(q, new THREE.SphereGeometry(0.23, 36, 24), mt, 0, 0.23, 0); return 0.46; },
      pyramid: (q, mt) => { const c = part(q, new THREE.ConeGeometry(0.32, 0.4, 4), mt, 0, 0.2, 0); c.rotation.y = Math.PI / 4; return 0.4; },
      ramp: (q, mt) => { const sh = new THREE.Shape([new THREE.Vector2(-0.3, 0), new THREE.Vector2(0.3, 0), new THREE.Vector2(0.3, 0.3)]), ge = new THREE.ExtrudeGeometry(sh, { depth: 0.46, bevelEnabled: false }); ge.translate(0, 0, -0.23); part(q, ge, mt, 0, 0, 0); return 0.17; },
      crate: (q, mt) => { part(q, box(0.42, 0.36, 0.42), mt, 0, 0.18, 0); for (const a of [-1, 1]) this.M(q, cyl(0.05, 0.05, 0.01, 'y', 20), m.black, a * 0.09, 0.362, a * 0.05, false); return 0.36; },
      cube: (q, mt) => { part(q, box(0.4, 0.4, 0.4), mt, 0, 0.2, 0); return 0.4; },
      drum: (q, mt) => { part(q, cyl(0.2, 0.2, 0.52, 'x', 36), mt, 0, 0.2, 0); return 0.4; },
    };
    const wire = new THREE.MeshBasicMaterial({ color: 0x2fd4e6, wireframe: true, transparent: true, opacity: 0.75 }), H = 0.42;
    this.objs = OBJECTS.map(o => { const q = new THREE.Group(), mat = std(raw, { roughness: 0.7, metalness: 0.3 }), w = new THREE.Group(); q.position.set(0, 0, B.z); g.add(q); this.M(q, box(0.54, 0.03, 0.5), m.steel, 0, H + 0.015, 0);
      const top = new THREE.Group(); top.position.y = H + 0.03; top.scale.setScalar(0.78); q.add(top); const h = shapes[o.id](top, mat) * 0.78 + 0.03;
      top.traverse(k => { if (k.userData.part) { const c = new THREE.Mesh(k.geometry, wire); c.position.copy(k.position); c.rotation.copy(k.rotation); c.scale.setScalar(1.03); w.add(c); } }); w.position.y = H + 0.03; w.scale.setScalar(0.78); w.visible = false; q.add(w);
      return { ...o, q, mat, wire: w, top: H + h, k: 0 }; });
    this.beltB = 0; this.beltKey = null;
    this.doneCol = { Sanding: new THREE.Color(0xe3e7ea), 'Powder coating': new THREE.Color(0xe8622a), Welding: new THREE.Color(0x7a84c8) }; this.rawCol = new THREE.Color(raw);
  }
  cnc() {
    const g = this.g, { m } = this, cx = -1.3, cz = 5, ix = -0.6;
    this.M(g, box(2.8, 0.75, 2.2), m.dark, cx, 0.375, cz); this.M(g, box(2.8, 1.55, 0.08), m.white, cx, 1.525, cz - 1.06); this.M(g, box(0.08, 1.55, 2.2), m.white, cx - 1.36, 1.525, cz); this.M(g, box(0.08, 1.55, 2.2), m.white, cx + 1.36, 1.525, cz);
    this.M(g, box(2.8, 0.08, 2.2), m.white, cx, 2.34, cz); this.M(g, box(1.4, 1.55, 0.08), m.white, cx - 0.7, 1.525, cz + 1.06); this.M(g, box(1.4, 0.14, 0.08), m.white, cx + 0.7, 2.23, cz + 1.06); this.M(g, box(2.8, 0.1, 0.1), m.blue, cx, 0.8, cz + 1.07);
    this.M(g, box(0.5, 0.62, 0.1), m.dark, cx - 0.72, 1.52, cz + 1.14); const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.28), new THREE.MeshBasicMaterial({ color: 0x1d5a86 })); scr.position.set(cx - 0.72, 1.6, cz + 1.195); g.add(scr);
    this.M(g, box(1.3, 0.04, 0.5), glow(0xeaf3ff, 0.9), ix, 2.28, cz, false);                                     // light inside
    this.M(g, box(1.05, 0.12, 0.75), m.steel, ix, 0.81, cz); this.M(g, box(0.36, 0.1, 0.24), m.dark, ix, 0.92, cz); this.M(g, box(0.5, 1.5, 0.4), m.light, ix, 1.5, cz - 0.8);
    const dr = this.cncDoor = new THREE.Group(); dr.position.set(ix, 1.48, cz + 1.12); g.add(dr);
    this.M(dr, box(1.36, 1.36, 0.02), m.glass, 0, 0, 0, false); for (const s of [-1, 1]) { this.M(dr, box(0.05, 1.45, 0.05), m.white, s * 0.69, 0, 0); this.M(dr, box(1.43, 0.05, 0.05), m.white, 0, s * 0.7, 0); } this.M(dr, box(0.04, 0.3, 0.06), m.dark, -0.6, 0, 0.04);
    const hd = this.cncHead = new THREE.Group(); g.add(hd); this.M(hd, box(0.28, 0.5, 0.32), m.white, 0, 0.42, 0); this.M(hd, box(0.26, 0.26, 0.6), m.light, 0, 0.5, -0.42); this.M(hd, cyl(0.07, 0.07, 0.14, 'y', 20), m.steel, 0, 0.1, 0);
    this.cncTool = this.M(hd, cyl(0.014, 0.014, 0.13, 'y', 6), m.alu, 0, -0.03, 0);
    this.cncBlank = this.M(g, box(0.2, 0.1, 0.14), m.alu, ix, 1.02, cz);
    this.cncLamps = this.tower(g, cx - 1.1, 2.38, cz + 0.8); this.M(g, box(0.6, 0.5, 0.8), m.dark, cx - 1.75, 0.25, cz - 0.5);
    this.M(g, box(0.9, 0.12, 0.7), m.wood, ix, 0.06, cz + 1.95); for (let i = 0; i < 6; i++) this.M(g, box(0.2, 0.1, 0.14), m.alu, ix - 0.25 + (i % 3) * 0.25, 0.17 + Math.floor(i / 3) * 0.1, cz + 1.95);   // blanks on a pallet
    // conveyor from the machine to the bracket bin at the bench
    this.M(g, box(1.95, 0.08, 0.4), m.dark, 1.07, 0.76, cz); this.M(g, box(1.9, 0.012, 0.32), m.black, 1.07, 0.806, cz, false); for (const x of [0.25, 1.9]) for (const s of [-1, 1]) this.M(g, box(0.05, 0.72, 0.05), m.dark, x, 0.36, cz + s * 0.16);
    this.belt = [0, 1, 2].map(() => this.M(g, box(0.12, 0.06, 0.09), m.alu, 0, 0.845, cz));
    this.M(g, box(0.5, 0.42, 0.5), m.dark, 2.32, 0.21, cz); this.M(g, box(0.56, 0.03, 0.56), m.blue, 2.32, 0.435, cz); for (const [dx, dz, w, d] of [[-0.27, 0, 0.02, 0.56], [0.27, 0, 0.02, 0.56], [0, -0.27, 0.56, 0.02], [0, 0.27, 0.56, 0.02]]) this.M(g, box(w, 0.22, d), m.blue, 2.32 + dx, 0.55, cz + dz);
    this.bin = Array.from({ length: 8 }, (_, i) => this.M(g, box(0.12, 0.06, 0.09), m.alu, 2.2 + (i % 2) * 0.22, 0.48 + Math.floor(i / 4) * 0.065, cz - 0.13 + (Math.floor(i / 2) % 2) * 0.24));
  }
  bench() {
    const g = this.g, { m } = this, x = PLANT.x.bench, z = PLANT.z.bench; this.rollerTable(g, x, z, 0.9, 2.0);
    for (const s of [-1, 1]) this.M(g, box(0.05, 0.03, 2.7), m.steel, x + s * 0.62, 0.015, z);
    const p = this.portal = new THREE.Group(); p.position.set(x, 0, z - 1.15); g.add(p);
    for (const s of [-1, 1]) this.M(p, box(0.07, 1.8, 0.1), m.white, s * 0.62, 0.9, 0); this.M(p, box(1.31, 0.1, 0.12), m.white, 0, 1.82, 0); this.M(p, box(0.3, 0.14, 0.16), m.blue, 0, 1.72, 0);
    this.beam = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.75), new THREE.MeshBasicMaterial({ color: 0x35d07f, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false })); this.beam.position.set(0, 1.28, 0); p.add(this.beam);
    this.brackets = [-0.5, -0.17, 0.17, 0.5].map(dz => this.M(g, box(0.07, 0.05, 0.1), m.alu, x + 0.12, 0.975 - dz * dz / 5, z + dz));
  }
  rack() {
    const g = this.g, { m } = this, x = PLANT.x.bench, z = PLANT.z.rack, n = PLANT.rack_slots, top = 0.95 + n * PLANT.rack_pitch_m;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { this.M(g, box(0.06, top, 0.06), m.blue, x + sx * 0.5, top / 2, z + sz * 0.55); for (let i = 0; i < n; i++) if (sx > 0) this.M(g, box(1.0, 0.04, 0.05), m.blue, x, 0.86 + i * PLANT.rack_pitch_m, z + sz * 0.55); }
    for (const sz of [-1, 1]) this.M(g, box(1.06, 0.06, 0.06), m.blue, x, 0.1, z + sz * 0.55);
  }

  /** show one state of the factory; dt in seconds for the things that simply spin */
  apply(st, dt) {
    const Z = PLANT.z, a = st.autoclave, c = st.cnc, heat = Math.max(0, (a.temp_c - 20) / 160);
    this.agv.position.z = st.agv.z; this.agvLed.color.set(st.agv.moving ? 0xf2b705 : 0x2e9e4f); this.agvLed.emissive.copy(this.agvLed.color); this.labels.agv.pos.z = st.agv.z;
    this.acDoor.position.z = Z.autoclave + a.door * 3.3; this.acShell.emissiveIntensity = heat * 0.1; this.acEye.emissiveIntensity = heat * 2.2; this.acLight.intensity = heat * 14 * (a.door < 0.5 ? 0.4 : 1); this.acGlow.color.setRGB(0.1 + heat * 0.9, 0.07 + heat * 0.35, 0.06);
    Factory.lamp(this.acLamps, a.running ? 'green' : a.door < 1 || a.loaded ? 'yellow' : null);
    this.cncDoor.position.x = -0.6 - c.door * 1.38; Factory.lamp(this.cncLamps, c.alarm ? 'red' : c.milling ? 'green' : 'yellow');
    const down = Math.min(1, c.mill / 0.06) * Math.min(1, (1 - c.mill) / 0.06), ang = c.mill * Math.PI * 2;
    this.cncHead.position.set(-0.6 + (c.milling ? 0.07 * Math.sin(ang * 3) : 0), 1.52 - 0.33 * (c.milling ? Math.max(0, down) : 0), 5 + (c.milling ? 0.045 * Math.cos(ang * 5) : 0)); if (c.milling) this.cncTool.rotation.y += dt * 40;
    const b = this.cncBlank; b.visible = c.has_blank; if (c.blank_in < 1) { const f = c.blank_in; b.position.set(-0.6, lerp(0.42, 1.02, f) + Math.sin(Math.PI * f) * 0.45, lerp(6.95, 5, f)); } else b.position.set(lerp(-0.6, 0.18, c.out), lerp(1.02, 0.845, c.out), 5);
    this.belt.forEach((k, i) => { k.visible = i < c.belt.length; if (k.visible) k.position.x = 0.2 + 1.8 * c.belt[i]; });
    this.bin.forEach((k, i) => { k.visible = i < st.bench.stock; });
    const s = st.bench.scan; this.portal.position.z = Z.bench - 1.15 + 2.3 * (1 - Math.abs(1 - 2 * s)); this.beam.visible = st.bench.measuring;
    this.brackets.forEach((k, i) => { k.visible = st.part.on === 'bench' && i < st.bench.fitted; });
    for (const x of st.stations) { const l = this.labels[x.id === 'job' ? '' : x.id]; if (l && l.s.textContent !== x.text) l.s.textContent = x.text; l?.e.classList.toggle('busy', !!x.busy); l?.e.classList.toggle('alarm', !!x.alarm); }
    // the line: the belt only runs forward; the piece of the current job stops in front of the robot
    const BL = this.beltLine, NP = this.objs.length, loop = NP * BL.P, jb = st.robot.job;
    if (jb) { const key = jb.index + ':' + (jb.n ?? st.robot.jobs_done); if (key !== this.beltKey || !dt) { this.beltKey = key; this.beltFrom = dt ? this.beltB : jb.index * BL.P - BL.P; let T = jb.index * BL.P; while (T < this.beltFrom - 1e-6) T += loop; this.beltTo = T; }
      const e = jb.stage === 'travel' ? jb.f * jb.f * (3 - 2 * jb.f) : 1; this.beltB = this.beltFrom + (this.beltTo - this.beltFrom) * e; }
    else if (!dt) this.beltB = ((st.robot.jobs_done % NP) - 1) * BL.P;
    this.cleats.forEach((k, i) => { const Lc = this.cleats.length * 0.3; k.position.x = BL.x0 + 0.05 + (((i * 0.3 + this.beltB) % Lc) + Lc) % Lc; k.visible = k.position.x < BL.x1 - 0.05; });
    this.objs.forEach((o, i) => { const so = st.objects[i]; let u = (((i * BL.P - this.beltB) % loop) + loop) % loop; if (u > loop - 2.6 * BL.P) u -= loop; o.x = BL.xs - u; o.z = BL.z; o.q.position.x = o.x; o.q.visible = o.x > BL.x0 + 0.2 && o.x < BL.x1 - 0.2;
      const at = Math.abs(u) < 0.02, want = at ? (so.done || so.stage === 'lift' ? 1 : so.stage === 'work' ? jb.f : 0) : u < 0 ? 1 : 0; o.k = dt && at ? o.k + (want - o.k) * Math.min(1, dt * 6) : want;
      o.mat.color.copy(this.rawCol).lerp(this.doneCol[o.task], o.k); o.mat.roughness = o.task === 'Sanding' ? 0.7 - 0.45 * o.k : 0.7; o.wire.visible = so.stage === 'scan'; });
    { const j = st.robot.job, l = this.labels.job; l.hide = !j; if (j) { const o = this.objs[j.index]; l.pos.set(this.beltLine.xs, o.top + 0.75, o.z + 0.3); const tx = j.task; if (l.e.firstChild.textContent !== tx) l.e.firstChild.textContent = tx;
      const sx = ({ travel: 'Arriving', scan: 'Scanning', work: 'Working', lift: 'Done' })[j.stage]; if (l.s.textContent !== sx) l.s.textContent = sx; l.e.classList.toggle('busy', j.stage === 'work'); } }
    const r = this.labels.rack, rt = `${st.rack} in the rack · ${st.finished} finished`; if (r.s.textContent !== rt) r.s.textContent = rt;
  }
}
