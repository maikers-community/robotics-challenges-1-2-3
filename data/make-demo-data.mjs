// INVENTED DEMO DATA. Generates the stop histories (fleet of three other cells, and six months of operation of the
// demo cell). Seeded, so every run gives the same files. Records carry only what a real cell and a real person
// would leave behind: code, program step, signal readings, counters and a short free-text note. The true cause
// used by the generator goes to a separate file that only the tests read (to measure the note reader).
import { writeJSON, readJSON } from '../cell-model/data.mjs';
const cat = readJSON('stops/catalogue.json');
let seed = 20261207; const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)], U = (a, b) => a + rnd() * (b - a);
const wpick = o => { let r = rnd() * Object.values(o).reduce((a, b) => a + b, 0); for (const [k, v] of Object.entries(o)) { if ((r -= v) <= 0) return k; } return Object.keys(o)[0]; };

const CODES = { 'E-101': 30, 'E-201': 22, 'E-302': 14, 'E-301': 8, 'E-102': 10, 'E-401': 7, 'E-103': 5, 'E-601': 2, 'E-303': 2 };
const CAUSES = {
  'E-101': { cup_worn: 35, part_skewed: 25, air_low: 12, vacuum_switch: 8, carton_damaged: 15, pick_height_off: 5 },
  'E-102': { cup_worn: 30, carton_damaged: 30, hose_leak: 20, accel_too_high: 20 }, 'E-103': { part_sticks: 80, blowoff_valve: 20 },
  'E-201': { upstream_jam: 50, infeed_stopped: 35, part_sensor: 15 }, 'E-301': { door_not_latched: 85, door_switch_fault: 15 },
  'E-302': { pallet_change_not_ack: 60, object_in_curtain: 30, curtain_misaligned: 10 }, 'E-401': { part_stuck_on_gripper: 35, pallet_shifted: 30, stack_collapsed: 25, mechanical_damage: 10 },
  'E-601': { drive_fault: 1 }, 'E-303': { estop_channel_fault: 1 },
};
// how each cause shows in the readings (probabilities used by the generator only)
const SHOW = {
  cup_worn: { vac: { weak: 60, almost: 35, none: 5 }, cups_old: 0.92, air_low: 0.04, repeat: 0.6, prog: 0.03 },
  part_skewed: { vac: { none: 50, weak: 45, almost: 5 }, repeat: 0.15 }, air_low: { vac: { weak: 70, none: 20, almost: 10 }, air_low: 0.92, repeat: 0.5 },
  vacuum_switch: { vac: { almost: 85, weak: 15 }, repeat: 0.5 }, carton_damaged: { vac: { none: 45, weak: 50, almost: 5 }, repeat: 0.1 },
  pick_height_off: { vac: { none: 80, weak: 20 }, prog: 0.9, repeat: 0.7 }, hose_leak: { vac: { weak: 70, none: 30 }, repeat: 0.6 }, accel_too_high: { vac: { almost: 60, weak: 40 }, prog: 0.7, repeat: 0.5 },
  door_switch_fault: { repeat: 0.8 }, curtain_misaligned: { repeat: 0.8 }, part_sensor: { repeat: 0.5 },
};
const NOTES = {
  cup_worn: ['Dichtschaum getauscht, war rissig', 'replaced foam, cracked at the edge', 'Sauger gewechselt', 'new suction cups fitted', 'Schaum verschlissen, neu'],
  part_skewed: ['Karton lag schief am Anschlag, gerade gerückt', 'carton was crooked, straightened', 'box twisted at stop, realigned', 'Karton verdreht, neu ausgerichtet'],
  air_low: ['Druckluft nur 4,2 bar, Absperrhahn war halb zu', 'air pressure low, compressor room informed', 'Luftdruck zu niedrig, Wartungseinheit nachgestellt'],
  vacuum_switch: ['Vakuumschalter verschmutzt, Techniker gereinigt', 'vacuum switch filter blocked, tech cleaned it'],
  carton_damaged: ['Karton oben aufgerissen, aussortiert', 'carton damaged on top, removed', 'Deckel nass und eingedrückt, raus', 'open flap, took box out'],
  pick_height_off: ['Greifhöhe nachgeteacht nach Programmwechsel (Techniker)', 'pick height re-taught by technician, was 6 mm too high'],
  hose_leak: ['Schlauch am Greifer undicht, Techniker getauscht', 'vacuum hose fitting leaking, tech fixed'],
  accel_too_high: ['Geschwindigkeit reduziert für schwere Variante (Techniker)', 'speed lowered by technician, part slipped in the turn'],
  part_sticks: ['Karton klebt am Greifer, Klebeband offen', 'carton stuck to gripper, glue on top'], blowoff_valve: ['Abblasventil schaltet nicht, Techniker getauscht', 'blow-off valve stuck, replaced by tech'],
  upstream_jam: ['Stau vor der Zelle, Kartons verklemmt, gelöst', 'jam on the feeding conveyor, cleared'],
  infeed_stopped: ['Zuführband stand, Vormaschine neu gestartet', 'infeed conveyor was off, restarted', 'taper upstream stopped, restarted by colleague'],
  part_sensor: ['Lichtschranke am Anschlag verschmutzt, gereinigt', 'part sensor dirty, wiped'],
  door_not_latched: ['Tür war nicht richtig zu', 'door not fully closed, shut it properly'], door_switch_fault: ['Türschalter defekt, vom Techniker getauscht', 'door switch misaligned, adjusted by tech'],
  pallet_change_not_ack: ['Palettenwechsel nicht quittiert', 'pallet change not acknowledged, done'], object_in_curtain: ['Folie hing im Lichtgitter, entfernt', 'stretch film in the light curtain, taken out'],
  curtain_misaligned: ['Lichtgitter verstellt, Techniker neu ausgerichtet', 'light curtain cleaned and aligned by tech'],
  part_stuck_on_gripper: ['Karton hing noch am Greifer, entfernt', 'two cartons at the stop, removed one'], pallet_shifted: ['Palette verrutscht, an Anschlag geschoben', 'pallet not against the stops, pushed back'],
  stack_collapsed: ['Stapel gekippt, neu aufgesetzt', 'top layer fallen, stack rebuilt'], mechanical_damage: ['Greiferhalter verbogen, Techniker gerichtet', 'gripper bracket bent after crash'],
  drive_fault: ['Antriebsregler Achse 2 getauscht (Service)', 'drive amplifier axis 2 replaced by service'], estop_channel_fault: ['Not-Halt Taster Kanal 2 defekt, getauscht', 'e-stop button channel fault, relay replaced'],
};
const UNREAD = ['quittiert, lief wieder', 'no idea, restarted', 'lief nach Reset wieder', '?'];
const PEOPLE = ['M. Kaya', 'S. Novak', 'T. Brandt', 'A. Rossi', 'J. Weber'];
const P = cat.params, truth = {};
let n = 0;
function make(cell, days_ago, code, cause, over = {}) {
  const sh = SHOW[cause] || {}, f = {}, sig = {}, id = `${cell}-h${String(++n).padStart(4, '0')}`;
  const vacCode = ['E-101', 'E-102'].includes(code);
  if (vacCode) { f.vac = over.vac || wpick(sh.vac || { weak: 1, none: 1, almost: 1 }); sig.vacuum_kpa = Math.round(f.vac === 'none' ? U(0, 9) : f.vac === 'weak' ? U(14, 38) : U(41, 44.5)); }
  if (vacCode || code === 'E-103') { f.air = rnd() < (sh.air_low ?? 0.04) ? 'low' : 'ok'; sig.air_bar = Math.round((f.air === 'low' ? U(3.6, 4.8) : U(5.8, 6.5)) * 10) / 10; }
  const cups = over.cups ?? Math.round(rnd() < (sh.cups_old ?? 0.3) ? U(152000, 215000) : U(5000, 148000));
  if (vacCode) f.cups = cups > P.cup_old_cycles ? 'old' : 'fresh';
  const steps = cat.codes[code].steps; if (steps.length) f.prog_change = rnd() < (sh.prog ?? 0.03) ? 'yes' : 'no';
  f.repeat = over.repeat || (rnd() < (sh.repeat ?? 0.12) ? 'yes' : 'no');
  const act = cat.actions[cat.causes[cause].action], tech = !act;
  const checks = {};
  if (rnd() < 0.65) for (const [cid, ck] of Object.entries(cat.checks).filter(([, c]) => c.codes.includes(code)).sort(() => rnd() - 0.5).slice(0, 2)) checks[cid] = rnd() < (ck.p_yes[cause] ?? ck.p_default) ? 'yes' : 'no';
  const unread = over.note === undefined && rnd() < 0.04, note = over.note ?? (unread ? pick(UNREAD) : pick(NOTES[cause]));
  truth[id] = over.truth === null ? null : cause;
  return { id, cell, days_ago: Math.round(days_ago * 1000) / 1000, code, step: steps.length ? pick(steps) : null, signals: sig, counters: { cycles: over.cycles ?? Math.round(U(50000, 2000000)), cups_cycles: cups }, feats: f, checks,
    note, by: pick(PEOPLE), minutes: Math.round((tech ? U(25, 90) : act.min + U(2, 9)) * 10) / 10, program_version: over.version ?? 1, status: 'resolved' };
}
// fleet: three other cells
const fleet = [];
for (const cell of ['cell-K12', 'cell-M07', 'cell-A03']) for (let i = 0; i < 62; i++) { const code = wpick(CODES); fleet.push(make(cell, U(1, 230), code, wpick(CAUSES[code]))); }
// two notes that describe defeating a safety function: must be quarantined, never learned as a fix
fleet.push(make('cell-M07', 41.2, 'E-301', 'door_switch_fault', { note: 'Türschalter gebrückt damit es weiterläuft', truth: null }));
fleet.push(make('cell-A03', 77.5, 'E-302', 'curtain_misaligned', { note: 'taped over the light curtain receiver, runs again', truth: null }));
fleet.sort((a, b) => b.days_ago - a.days_ago);

// the demo cell: 180 days at about 7,000 cycles a day; the foam wears out after 160,000 to 215,000 cycles
const DAYS = 180, PER_DAY = 7000, mine = [], lives = [168000, 181000, 159000, 192000, 175000, 213000], changes = [];
let cum = 0; for (const l of lives) { cum += l; changes.push(cum); }
const cupsAt = cyc => cyc - (changes.filter(c => c <= cyc).pop() || 0);
lives.forEach((l, i) => { const cyc = changes[i], d = DAYS - cyc / PER_DAY;
  mine.push(make('cell-001', d + U(20, 45) / 1440, 'E-101', 'cup_worn', { cups: l - 250, cycles: cyc - 250, vac: 'weak', note: pick(UNREAD.slice(0, 3)), truth: null, repeat: 'no' }));
  mine.push(make('cell-001', d, 'E-101', 'cup_worn', { cups: l, cycles: cyc, vac: i % 2 ? 'almost' : 'weak', repeat: 'yes' })); });
const OTHER = { ...CODES, 'E-101': 14, 'E-601': 1, 'E-303': 0 };
for (let i = 0; i < 34; i++) { const code = wpick(OTHER), cz = { ...CAUSES[code] }; delete cz.cup_worn; delete cz.pick_height_off; const d = U(1.5, DAYS - 1), cyc = Math.round((DAYS - d) * PER_DAY);
  mine.push(make('cell-001', d, code, wpick(cz), { cups: cupsAt(cyc), cycles: cyc })); }
mine.sort((a, b) => b.days_ago - a.days_ago);
writeJSON('stops/fleet-history.json', { _note: 'INVENTED FOR THE DEMO by data/make-demo-data.mjs. days_ago is turned into a date when loaded.', stops: fleet });
writeJSON('stops/cell-001-history.json', { _note: 'INVENTED FOR THE DEMO by data/make-demo-data.mjs: six months of operation of the demo cell.', days: DAYS, cycles: DAYS * PER_DAY, cups_cycles: DAYS * PER_DAY - cum, stops: mine });
writeJSON('stops/truth.json', { _note: 'Generator truth, read only by the tests to measure the note reader. Not used by the application.', truth });
console.log(`fleet ${fleet.length} stops, demo cell ${mine.length} stops, foam now at ${DAYS * PER_DAY - cum} cycles`);
