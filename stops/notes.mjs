// Reads short free-text fix notes (DE/EN, typos, abbreviations) into a cause label. Deterministic lexicon,
// so the same note always gives the same label; notes it cannot read stay "unclassified" and are shown as such.
import { unsafeText } from './safety.mjs';
const LEX = {
  cup_worn: [/saug\w*\s*(ge)?(tausch|wechsel|erneuer)/i, /(sauger|schaum|dichtschaum|foam|cups?|suction\s*cups?|sealing)\b.*(worn|verschlissen|getauscht|gewechselt|replaced|changed|neu|new|rissig|cracked|porös)/i, /(replaced|changed|new)\s+(the\s+)?(foam|cups?|suction)/i, /neue[rn]?\s+(sauger|schaum)/i],
  part_skewed: [/(schief|verdreht|quer|crooked|skew\w*|askew|twisted|not square|verkantet)/i, /(karton|carton|box)\s+(gerade|ausgerichtet|straightened|realigned|aligned)/i],
  air_low: [/(druckluft|luftdruck|air pressure|compressed air|air supply|kompressor|compressor)/i, /(absperrhahn|shut-?off valve|ventil zu|valve closed)/i, /\b\d[.,]\d\s*bar\b/i],
  vacuum_switch: [/(vakuumschalter|vacuum switch|vakuumsensor|vacuum sensor|filter)\b/i],
  carton_damaged: [/(beschädigt|damaged|aufgerissen|offen\w*\s+(klappe|deckel)|open flap|flap open|dented|eingedrückt|nass|wet|torn)/i],
  pick_height_off: [/(greifh[öo]he|pick\s*(height|position|point)|abholposition|greifposition|z-?wert|nachgeteacht|re-?taught|teach\w*|offset korrigiert|corrected offset)/i],
  hose_leak: [/(schlauch|hose|verschraubung|fitting|leck|leak|undicht)/i],
  accel_too_high: [/(geschwindigkeit|speed|beschleunigung|accel\w*)\s*(reduziert|reduced|runter|lowered|angepasst)/i, /(slower|langsamer)/i],
  part_sticks: [/(klebt|kleb\w+|sticks?|stuck to|sticky|tape|leim|glue|etikett|label)/i],
  blowoff_valve: [/(abblas\w*|blow-?off|ausblas\w*)/i],
  upstream_jam: [/(stau|jam\w*|verklemmt|gestaut|blockiert vor|blocked upstream)/i],
  infeed_stopped: [/(zuf[üu]hr\w*|feeding conveyor|infeed|kleber|taper|vormaschine|upstream machine|packer)\s.*(aus|stand|steht|off|stopped|stillstand|restart\w*|neu gestartet|gestartet)/i, /(band|conveyor)\s+(stand|steht|aus|was off|stopped)/i],
  part_sensor: [/(lichtschranke|reflektor|reflector|part sensor|teilesensor|sensor)\s.*(gereinigt|geputzt|cleaned|wiped|verstellt|dirty|verschmutzt|misaligned|justiert)/i],
  door_not_latched: [/(t[üu]r|door)\s.*(zu|geschlossen|closed|shut|latch\w*|eingerastet|nicht richtig)/i],
  door_switch_fault: [/(t[üu]rschalter|door switch|interlock|zuhaltung)\s.*(defekt|getauscht|replaced|faulty|justiert|adjusted|misaligned|gewechselt)/i],
  pallet_change_not_ack: [/(quittier\w*|acknowledg\w*|ack\b|bestätig\w*).*(palette|pallet)|(palette|pallet).*(quittier\w*|acknowledg\w*|ack\b|bestätig\w*)/i],
  object_in_curtain: [/(folie|film|band\b|strap|umreifung|stretch)\w*.*(lichtgitter|lichtvorhang|curtain|feld|field)?/i],
  curtain_misaligned: [/(lichtgitter|lichtvorhang|light curtain)\s.*(justiert|ausgerichtet|aligned|adjusted|gereinigt|cleaned|verstellt)/i],
  part_stuck_on_gripper: [/(hing|hängt|hanging|stuck on|doppelt|double|two cartons|zwei kartons)/i],
  pallet_shifted: [/(palette|pallet)\s.*(verrutscht|verschoben|shifted|moved|anschlag|against (the )?stops?|pushed back|repositioned)/i],
  stack_collapsed: [/(stapel|stack|lage|layer)\s.*(umgefallen|gekippt|collapsed|fallen|leaning|schief gestapelt|eingestürzt)/i],
  mechanical_damage: [/(verbogen|bent|gebrochen|broken|halter|bracket|crash damage|kollisionsschaden)/i],
  drive_fault: [/(antrieb|drive|motor|servo|regler|encoder|bremse|brake)/i],
  estop_channel_fault: [/(not-?halt|not-?aus|e-?stop|emergency stop)\s.*(kanal|channel|taster|button|relais|relay|getauscht|replaced)/i],
};
/** candidates = cause ids allowed for the error code; returns the first cause whose lexicon matches */
export function readNote(note, candidates, learnedLex = {}) {
  const unsafe = unsafeText(note);
  for (const c of candidates) {
    const res = [...(LEX[c] || []), ...((learnedLex[c] || []).map(k => new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')))];
    for (const re of res) { const m = (note || '').match(re); if (m) return { cause: c, matched: m[0], unsafe }; }
  }
  return { cause: null, matched: null, unsafe };
}
