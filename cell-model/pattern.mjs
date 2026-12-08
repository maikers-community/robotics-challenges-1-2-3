// Pallet layer pattern: best of single-orientation grids and two-block guillotine splits.
// Slots are unit centres in the pallet frame (origin = pallet corner, x along pallet L, y along W).
function grid(x0, y0, Lr, Wr, l, w, rot) {
  const nx = Math.floor((Lr + 1e-6) / l), ny = Math.floor((Wr + 1e-6) / w), out = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) out.push({ x: x0 + l * (i + .5), y: y0 + w * (j + .5), rot });
  return { slots: out, usedL: nx * l, usedW: ny * w };
}
export function layerPattern(pallet, unit) {
  const { L, W } = pallet, a = unit.L, b = unit.W;
  let best = [];
  const consider = s => { if (s.length > best.length) best = s; };
  consider(grid(0, 0, L, W, a, b, 0).slots);
  consider(grid(0, 0, L, W, b, a, 90).slots);
  for (const [l1, w1, r1_, l2, w2, r2] of [[a, b, 0, b, a, 90], [b, a, 90, a, b, 0]]) {
    for (let n = 1; n * l1 <= L; n++) {            // split along L
      const A = grid(0, 0, n * l1, W, l1, w1, r1_), B = grid(n * l1, 0, L - n * l1, W, l2, w2, r2);
      consider([...A.slots, ...B.slots]);
    }
    for (let n = 1; n * w1 <= W; n++) {            // split along W
      const A = grid(0, 0, L, n * w1, l1, w1, r1_), B = grid(0, n * w1, L, W - n * w1, l2, w2, r2);
      consider([...A.slots, ...B.slots]);
    }
  }
  // centre the pattern on the pallet
  if (best.length) {
    const ext = s => s.rot === 0 ? [a, b] : [b, a];
    const xmax = Math.max(...best.map(s => s.x + ext(s)[0] / 2)), ymax = Math.max(...best.map(s => s.y + ext(s)[1] / 2));
    const dx = (L - xmax) / 2, dy = (W - ymax) / 2;
    best = best.map(s => ({ x: Math.round((s.x + dx) * 10) / 10, y: Math.round((s.y + dy) * 10) / 10, rot: s.rot }));
  }
  best.sort((p, q) => p.x - q.x || p.y - q.y);
  return best;
}
export const layerCount = (stackMax, palletH, unitH) => Math.max(0, Math.floor((stackMax - palletH + 1e-6) / unitH));
/** slots of layer k (1-based); odd/even layers are mirrored for interlocking */
export function slotsOfLayer(slots, pallet, k, interlock = 'mirror') {
  if (interlock !== 'mirror' || k % 2 === 1) return slots;
  return slots.map(s => ({ x: Math.round((pallet.L - s.x) * 10) / 10, y: Math.round((pallet.W - s.y) * 10) / 10, rot: s.rot }));
}
