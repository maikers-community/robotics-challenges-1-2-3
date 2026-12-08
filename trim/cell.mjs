// The carbon trimming cell: one KUKA robot with a milling spindle trims cut-outs, holes and the outer edge
// of a carbon bumper that lies face up on a shaped vacuum fixture.
//
// What is real and what is invented:
//   - The robot figures (payload, reach) are those of a KUKA KR 210 R2700-2 as we remember them.
//     They are NOT checked against the KUKA datasheet. Arm lengths and axis heights are estimates for the drawing.
//   - The part geometry is invented. It is a stand-in for a sports car front bumper, no real part data.
//   - Spindle, cutter, fixture, vacuum pads and all limits are invented for the demo.
// Simplifications, stated once here and shown in the interface:
//   - the bumper is bent in one direction only (flat in the middle, wrapped at the corners). Such a surface can be
//     unrolled without stretching, so distances measured on the unrolled part are exact. A real bumper is curved in two directions.
//   - the cutter always stands square to the surface; reach is a sphere around the shoulder; joint limits are not modelled
//   - polishing is not modelled, only trimming
const r1 = v => Math.round(v * 10) / 10;

export const CELL = {
  id: 'TC1', name: 'Carbon trimming cell TC1',
  robot: { maker: 'KUKA', model: 'KR 210 R2700-2', payload_kg: 210, reach_mm: 2701, shoulder_h_mm: 675, r_min_mm: 900, reach_margin: 0.05, source: 'figures from memory, not checked against the datasheet',
    geom: { a1_mm: 330, link_mm: 1150, arm_mm: 1220, source: 'estimated, used for the drawing only' } },
  tool: { id: 'SP6', name: 'Milling spindle with 6 mm diamond cutter', length_mm: 420, mass_kg: 28, cutter_d: 6, flute_mm: 12, feed_min: 800, feed_max: 3000, rpm_max: 24000, source: 'invented' },
  // taught on the cell: where the fixture stands in the robot's world. x points away from the robot, y to the left, z up.
  fixture: { id: 'F1', family: 'front-bumper-911', frame: { x: 1700, y: 0, z: 950, yaw: 0 }, nest: { L: 1700, W: 520 }, relief_mm: 5,
    // shape of the nest along the bumper: radius in the middle up to s_mid from the centre, then the corner radius
    bend: { r_mid: 2500, s_mid: 580, r_end: 320 },
    pads: [{ id: 'P1', x: -70, y: -770, r: 45 }, { id: 'P2', x: -70, y: 770, r: 45 }, { id: 'P3', x: 140, y: 0, r: 45 }, { id: 'P4', x: -200, y: -380, r: 45 }, { id: 'P5', x: -200, y: 380, r: 45 }, { id: 'P6', x: 180, y: -560, r: 45 }, { id: 'P7', x: 180, y: 560, r: 45 }],
    source: 'invented' },
  limits: { pad_clear_mm: 10, web_min_mm: 20, hole_over_cutter_mm: 1, chord_mm: 0.1, source: 'invented workshop limits' },
  // the fence as drawn, and the space the tool and wrist may use inside it (300 mm inside the fence)
  fence: { x: [-1500, 3500], y: [-2900, 2900], h: 2200 }, area: { x: [-1200, 3200], y: [-2600, 2600], z: [300, 2400], source: 'invented: 300 mm inside the fence' },
};

/** the part the cell runs today, measured on the unrolled surface: L along the bumper (y), W across it (x, lower edge at -x), origin in the middle */
export const BASE_PART = {
  id: 'BMP-A', name: 'Front bumper A (series)', family: 'front-bumper-911', laminate_mm: 3,
  outline: { L: 1700, W: 520, r: 80 },
  features: [
    { id: 'grille', type: 'slot', cx: -60, cy: 0, len: 620, wid: 150, r: 30 },
    { id: 'intake_l', type: 'slot', cx: -70, cy: -560, len: 230, wid: 130, r: 25 },
    { id: 'intake_r', type: 'slot', cx: -70, cy: 560, len: 230, wid: 130, r: 25 },
    { id: 'plate_l', type: 'hole', cx: 130, cy: -110, d: 8 },
    { id: 'plate_r', type: 'hole', cx: 130, cy: 110, d: 8 },
    { id: 'tow', type: 'hole', cx: 120, cy: 380, d: 42 },
  ],
};
const edit = (fn, over = {}) => { const p = structuredClone(BASE_PART); fn(p); return Object.assign(p, over); };
const feat = (p, id) => p.features.find(f => f.id === id);
const intakes = (p, o) => { for (const id of ['intake_l', 'intake_r']) Object.assign(feat(p, id), typeof o === 'function' ? o(feat(p, id)) : o); };
export const PRESETS = [
  edit(p => intakes(p, { len: 280, wid: 150 }), { id: 'BMP-B', name: 'Bumper B: larger side intakes' }),
  edit(p => { p.laminate_mm = 4; }, { id: 'BMP-C', name: 'Bumper C: 4 mm laminate' }),
  edit(p => { p.features.push(...[-640, -250, 250, 640].map((cy, i) => ({ id: 'pdc_' + (i + 1), type: 'hole', cx: 150, cy, d: 22 }))); }, { id: 'BMP-D', name: 'Bumper D: four parking sensors' }),
  edit(p => { p.features = p.features.filter(f => f.id !== 'tow'); }, { id: 'BMP-E', name: 'Bumper E: no tow hook cover' }),
  edit(p => intakes(p, f => ({ cy: Math.sign(f.cy) * 640 })), { id: 'BMP-F', name: 'Bumper F: intakes further out (hits a pad)' }),
  edit(p => intakes(p, { r: 2 }), { id: 'BMP-G', name: 'Bumper G: sharp intake corners' }),
  edit(p => { p.laminate_mm = 7; }, { id: 'BMP-H', name: 'Bumper H: 7 mm sandwich' }),
  edit(p => { p.family = 'rear-bumper-911'; p.outline = { L: 1650, W: 600, r: 60 }; }, { id: 'RB-X', name: 'Rear bumper (other part family)' }),
];

// ---------------------------------------------------------------- the bent surface of the fixture
/** where the surface is at the unrolled position y: sideways Y, height Z and tilt th (radians), all in the fixture frame */
export function surface(F, y) {
  const b = F.bend; if (!b) return { Y: y, Z: 0, th: 0 };
  const s = Math.abs(y), g = Math.sign(y) || 1, t1 = Math.min(s, b.s_mid) / b.r_mid; let th = t1, Y = b.r_mid * Math.sin(t1), Z = b.r_mid * (Math.cos(t1) - 1);
  if (s > b.s_mid) { th = t1 + (s - b.s_mid) / b.r_end; Y += b.r_end * (Math.sin(th) - Math.sin(t1)); Z += b.r_end * (Math.cos(th) - Math.cos(t1)); }
  return { Y: g * Y, Z, th: g * th };
}
/** a point given on the unrolled part (x, y) at height h along the surface normal -> [X, Y, Z, tilt in degrees] in the fixture frame */
export function toFixture(F, x, y, h = 0) { const s = surface(F, y); return [r1(x), r1(s.Y + h * Math.sin(s.th)), r1(s.Z + h * Math.cos(s.th)), r1(s.th * 180 / Math.PI)]; }
/** the same point in the cell (robot) frame with the direction the cutter stands in: [X, Y, Z, ny, nz] */
export function toCell(cell, x, y, h = 0) { const F = cell.fixture, s = surface(F, y); return [F.frame.x + x, F.frame.y + s.Y + h * Math.sin(s.th), F.frame.z + s.Z + h * Math.cos(s.th), Math.sin(s.th), Math.cos(s.th)]; }

// ---------------------------------------------------------------- geometry in the fixture plane
const arc = (cx, cy, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
/** closed rounded rectangle, half sizes hx (along x) and hy (along y); starts in the middle of the long side that faces the robot */
function rrect(cx, cy, hx, hy, r) {
  r = Math.max(0, Math.min(r, hx, hy)); const n = r > 0 ? 6 : 0, P = [[cx - hx, cy]];
  const corner = (x, y, a0) => (r > 0 ? arc(x, y, r, a0, a0 - 90, n) : [[x, y]]);   // walked from the near side over +y, far side, -y and back
  P.push(...corner(cx - hx + r, cy + hy - r, 180), ...corner(cx + hx - r, cy + hy - r, 90), ...corner(cx + hx - r, cy - hy + r, 0), ...corner(cx - hx + r, cy - hy + r, -90), [cx - hx, cy]);
  return dedupe(P.map(([x, y]) => [r1(x), r1(y)]));
}
const dedupe = P => P.filter((p, i) => i === 0 || p[0] !== P[i - 1][0] || p[1] !== P[i - 1][1]);

/** edge of a feature (off = 0) or the tool centre path (off = cutter radius, inside for cut-outs, outside for the outer edge) */
export function contour(f, off = 0) {
  if (f.type === 'outline') return rrect(0, 0, f.W / 2 + off, f.L / 2 + off, f.r + off);
  if (f.type === 'slot') return rrect(f.cx, f.cy, f.wid / 2 - off, f.len / 2 - off, f.r - off);
  if (f.type === 'hole') return dedupe(arc(f.cx, f.cy, Math.max(0.05, f.d / 2 - off), 180, -180, 24).map(([x, y]) => [r1(x), r1(y)]));
  throw new Error(`feature type "${f.type}" is not known to the trimming cell`);
}
export const featuresOf = part => [...part.features, { id: 'outer_edge', type: 'outline', ...part.outline }];
export const featText = f => f.type === 'outline' ? `outline L=${f.L} W=${f.W} r=${f.r}` : f.type === 'slot' ? `slot cx=${f.cx} cy=${f.cy} len=${f.len} wid=${f.wid} r=${f.r}` : `hole cx=${f.cx} cy=${f.cy} d=${f.d}`;

// ---------------------------------------------------------------- program text
// Format TRIM 1: a simplified, KRL-like text made for this demo. PARAM lines carry the values that rules decide,
// BLOCK ... END carries one cut. Every point is written in the fixture frame: X Y Z and the tilt B of the cutter.
// The note after ";" says which PARAM gave the height above the surface. A real cell would get KRL from the same blocks; that export is not written.
export const PARAMS = ['SAFE_Z', 'APPROACH_H', 'PLUNGE_Z', 'LEAD_IN', 'FEED_CUT', 'FEED_PLUNGE', 'CORNER_FEED_PCT', 'RPM', 'TOOL_R'];

// A straight move between two program points is a straight line in space, but the part is bent. So no cutting move may span
// more than STEP_MM along the bumper; then the line stays within a few hundredths of a millimetre of the surface (checked in propose.mjs).
export const STEP_MM = 12;
const fine = pts => pts.flatMap((p, i) => { if (!i) return [p]; const a = pts[i - 1], n = Math.max(1, Math.ceil(Math.abs(p[1] - a[1]) / STEP_MM)); return Array.from({ length: n }, (_, k) => [r1(a[0] + (p[0] - a[0]) * (k + 1) / n), r1(a[1] + (p[1] - a[1]) * (k + 1) / n)]); });
/** points of one cut on the unrolled part: [x, y, height along the surface normal, kind] */
export function blockPath(f, P) {
  const pts = contour(f, P.TOOL_R), s = pts[0], c = f.type === 'outline' ? [s[0] - 1, s[1]] : [f.cx, f.cy];
  const d = Math.hypot(c[0] - s[0], c[1] - s[1]) || 1, lead = f.type === 'outline' ? P.LEAD_IN : Math.min(P.LEAD_IN, d);
  const l = [r1(s[0] + (c[0] - s[0]) / d * lead), r1(s[1] + (c[1] - s[1]) / d * lead)], chain = fine([l, ...pts, l]);
  return [[...l, P.SAFE_Z, 'safe'], [...l, P.APPROACH_H, 'approach'], [...l, P.PLUNGE_Z, 'plunge'], ...chain.slice(1, -1).map(p => [...p, P.PLUNGE_Z, 'cut']), [...l, P.PLUNGE_Z, 'lead_out'], [...l, P.APPROACH_H, 'retract'], [...l, P.SAFE_Z, 'safe_out']];
}
/** the whole program as blocks of points. Between two cuts the cutter travels at SAFE_Z along the bumper, not straight through it:
 *  travel points every TRAVEL_MM lead from the end of one cut to the start of the next, and after the last cut back to the first. */
export const TRAVEL_MM = 80;
export function programPath(part, P) {
  const blocks = featuresOf(part).map(f => ({ f, pts: blockPath(f, P), travel: [] }));
  const via = (a, b) => { const n = Math.max(1, Math.ceil(Math.abs(b[1] - a[1]) / TRAVEL_MM)); return Array.from({ length: n - 1 }, (_, k) => [r1(a[0] + (b[0] - a[0]) * (k + 1) / n), r1(a[1] + (b[1] - a[1]) * (k + 1) / n), P.SAFE_Z, 'travel']); };
  blocks.forEach((b, i) => { if (i) b.travel = via(blocks[i - 1].pts[0], b.pts[0]); });
  const home = blocks.length > 1 ? [...via(blocks.at(-1).pts[0], blocks[0].pts[0]), [...blocks[0].pts[0].slice(0, 2), P.SAFE_Z, 'travel']] : [];
  return { blocks, home };
}
export function programText({ cell, part, version, P }) {
  const fr = cell.fixture.frame, out = [`; TRIM 1  simplified KRL-like text, demo format`, `; cell=${cell.id} part=${part.id} family=${part.family} laminate=${part.laminate_mm} cutter=${cell.tool.cutter_d} version=${version}`,
    ...PARAMS.map(k => `PARAM ${k} = ${P[k]}`), `BASE fixture_${cell.fixture.id} = X ${fr.x} Y ${fr.y} Z ${fr.z} A ${fr.yaw}`, `SPINDLE ON RPM`];
  const { blocks, home } = programPath(part, P), line = ([x, y, h]) => { const [X, Y, Z, B] = toFixture(cell.fixture, x, y, h); return `X ${X} Y ${Y} Z ${Z} B ${B}`; };
  for (const { f, pts, travel } of blocks) {
    for (const q of travel) out.push(`PTP ${line(q)} ; travel at SAFE_Z`);
    out.push(`BLOCK ${f.id} ${featText(f)}`);
    for (const q of pts) { const kind = q[3], at = line(q);
      out.push(kind === 'safe' ? `  PTP ${at} ; H = SAFE_Z` : kind === 'safe_out' ? `  LIN ${at} ; H = SAFE_Z` : kind === 'approach' || kind === 'retract' ? `  LIN ${at} ; H = APPROACH_H` : kind === 'plunge' ? `  LIN ${at} F FEED_PLUNGE ; H = PLUNGE_Z` : `  LIN ${at} F FEED_CUT ; H = PLUNGE_Z`); }
    out.push('END');
  }
  for (const q of home) out.push(`PTP ${line(q)} ; travel at SAFE_Z`);
  out.push('SPINDLE OFF', 'PTP HOME');
  return out.join('\n');
}
/** read back what a TRIM 1 text says: header facts, PARAM values, block names. Used to learn from existing programs. */
export function parseProgram(text) {
  const head = Object.fromEntries([...text.split('\n')[1].matchAll(/(\w+)=([^\s]+)/g)].map(m => [m[1], isNaN(Number(m[2])) ? m[2] : Number(m[2])]));
  const params = Object.fromEntries([...text.matchAll(/^PARAM (\w+) = (-?[\d.]+)/gm)].map(m => [m[1], Number(m[2])]));
  const blocks = [...text.matchAll(/^BLOCK (\w+) (\w+)/gm)].map(m => ({ id: m[1], type: m[2] }));
  return { head, params, blocks };
}
