import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
/** every test file works on its own state file, never on the demo state */
export function freshState(name) { const f = path.join(os.tmpdir(), `cellpassport-${name}-${process.pid}.json`); fs.rmSync(f, { force: true }); process.env.CELL_STATE = f; return f; }
export const enq = f => fs.readFileSync(new URL('../data/enquiries/' + f, import.meta.url), 'utf8');
