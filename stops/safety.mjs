// The safety line of the stops stage, enforced in code rather than promised in text.
//  1. Fix steps come only from the whitelisted action catalogue (never from free-text notes).
//  2. Any step inside the cell is preceded by the stop-and-secure step and followed by the leave-and-restore step.
//  3. Anything not permitted for an operator is handed to a technician, not shown as an instruction.
//  4. Texts that describe defeating a safety function are rejected (catalogue) or quarantined (history notes).
export const SECURE = { id: 'secure', kind: 'safety', text: 'STOP AND SECURE FIRST: request access at the door panel and wait until the robot has stopped and the door unlocks. Open the door, fit your personal lock on the door switch and keep the key with you. Only then enter.' };
export const RESTORE = { id: 'restore', kind: 'safety', text: 'Leave the cell, make sure nobody is inside, remove your lock, close the door until the latch engages.' };
export const NEVER = ['Never enter the cell or reach through the fence while it is running or in automatic mode.', 'Never bridge, tape or bypass a door switch, light curtain or any other safety device.', 'Never change safety settings. If the cell does not restart after these steps, call the technician.'];

const FORBIDDEN = [
  /\b(bridg\w*|bypass\w*|jumper\w*|overrid\w*|defeat\w*|tap(e|ed|ing) (over|down))\b/i,
  /br[üu]ck\w*|ueberbr\w*|[üu]berlist\w*|außer kraft|kurzgeschlossen|abgeklebt/i,
  /(disable|deactivate|switch off|remove|abschalt\w*|deaktivier\w*)[^.]{0,40}(safety|interlock|light curtain|door switch|lichtgitter|lichtvorhang|türschalter|sicherheit)/i,
  /(reach|enter|climb|greif\w*|hineingreif\w*|betret\w*)[^.]{0,40}(while|during|im laufenden|bei laufend\w*|running|automatic)/i,
  /(safety|interlock|light curtain|door switch|lichtgitter|lichtvorhang|t[üu]rschalter|sicherheit\w*|schutzt[üu]r|zuhaltung)[^.]{0,40}(disabled|deactivated|switched off|removed|abgeschaltet|ausgeschaltet|deaktiviert|abgeklemmt|ausgebaut|stillgelegt)/i,
  /muting[^.]{0,30}(manual|force|dauerhaft|permanent)/i,
];
export function unsafeText(text) { return FORBIDDEN.some(re => re.test(text || '')); }

/** catalogue texts must themselves be clean; called at load */
export function lintCatalogue(cat) {
  const bad = [];
  for (const [id, a] of Object.entries(cat.actions)) { const t = a.text.replace(/Never[^.]*\./g, ''); if (unsafeText(t)) bad.push(id); }
  for (const [id, c] of Object.entries(cat.checks)) if (unsafeText(c.text)) bad.push(id);
  if (bad.length) throw new Error('unsafe wording in catalogue: ' + bad.join(', '));
  for (const [id, c] of Object.entries(cat.checks)) if (!['panel', 'outside', 'inside_secured'].includes(c.access)) throw new Error('check without access class: ' + id);
  for (const [id, a] of Object.entries(cat.actions)) if (!['panel', 'outside', 'inside_secured'].includes(a.access) || !a.role) throw new Error('action without access class or role: ' + id);
}

/** turn ordered items (checks/actions with .access) into operator steps with the secure/restore steps inserted */
export function buildSteps(items) {
  const steps = []; let inside = false;
  for (const it of items) {
    if (it.access === 'inside_secured' && !inside) { steps.push({ ...SECURE }); inside = true; }
    if (it.access !== 'inside_secured' && inside) { steps.push({ ...RESTORE }); inside = false; }
    steps.push(it);
  }
  if (inside) steps.push({ ...RESTORE });
  return steps;
}
/** invariant check used at runtime and in tests: throws if a plan could lead someone into an unsecured cell */
export function assertSafe(steps, role = 'operator') {
  let secured = false;
  for (const s of steps) {
    if (s.id === 'secure') { secured = true; continue; }
    if (s.id === 'restore') { secured = false; continue; }
    if (s.access === 'inside_secured' && !secured) throw new Error('SAFETY: step inside the cell without stop-and-secure: ' + s.id);
    if (s.kind === 'action' && s.role === 'technician' && role === 'operator') throw new Error('SAFETY: technician action in an operator plan: ' + s.id);
    if (s.kind !== 'safety' && unsafeText(s.text)) throw new Error('SAFETY: forbidden wording in step: ' + s.id);
  }
  if (secured) throw new Error('SAFETY: plan ends inside the cell');
  return true;
}
