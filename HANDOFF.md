# AI Hackathon Reply, 7 Dec 2026: project hand-off

One file with the context of all sessions. Read this first, then the README of the app you open.
State as of 7 Dec 2026, about 22:00. No robot hardware was used; everything shown is simulated.

## Folders

| Path | What |
|---|---|
| `APP/robot-cell-app` | **Optimus**, the robotics app (main result). Git repo, public: https://github.com/FeroHatami/Optimus (branch `main`) |
| `APP/world-sim-agent` | Separate entry for the World-Sim challenge (Python, stand-in data only). Not in git |
| `Challenges`, `slides`, `DocPipline ` | Challenge texts, slides, document pipeline (not touched by these sessions) |

## 1. Optimus (`APP/robot-cell-app`)

One app for the three Robotics challenges on one shared factory simulation. Node, ES modules, no install, three.js vendored in `ui/vendor/`.

**Run**
- `npm start` then http://localhost:4173 (preview config `cell-passport` in `.claude/launch.json` at the project root)
- `npm test` gives 97 passing tests, all offline (`npm run coverage`, `npm run night`, `npm run demo`)
- Works without any key or model

**Screens (header)**
- **Factory**: live simulation (layup, autoclave, KUKA cell, CNC, bench, transport). Speed button 1x/2x/4x/12x.
- **1 Variant to program**: tab "Pieces on the line" (typed order, program and computed checks, a named person presses Execute or Autonomous) and tab "Bumper trimming" (carbon bumper variants: proposal, blocked cases, nearest passing part, first-run plan).
- **2 Enquiry to concept**: chat. Customer text in, questions back, computed concept (payload, reach, rate, size, price range), release by a named engineer, concept sheet. Text about pallets or cartons goes to the older palletising engine.
- **3 Night shift**: scripted night with an alarm and agents keeping it running (UI only). Old stop-to-restart screen is behind a link there.
- **Demo button**: plays all four parts by itself at 2x with a pointer and captions, about 90 s. Click again to stop.

**KUKA cell as drawn now**
- Robot stands still. Ten pieces ride a conveyor past it; each stops in front, is scanned, worked (sanding, powder coating, welding), and moves on. Camera gate before the robot.
- The fixture always shows a black carbon bumper. While the tracked bumper is at layup or in the autoclave, a stand-in is drawn (picture only, not counted).
- Simulation window fills the page height; the page itself does not scroll, only the two columns.

**Main files**
- `server.mjs`, `service.mjs`: server and JSON API. `cell-model/`, `concept/`, `variants/`, `stops/`, `trim/`: the tested engines.
- `ui/factory-sim.js`: the timeline as pure numbers (`stateAt(t)`, `OBJECTS`, `PLANT`, `jobChecks`, `operatorState`). Tested. `robot.x` still exists in the timeline but is drawn as belt movement.
- `ui/factory3d.js`: factory and conveyor (`beltLine`, forward-only belt). `ui/trim3d.js`: cell, robot, bumper, fence, tool effects (`window.T3` for debugging).
- `ui/challenges.js`: order screen and night shift. `ui/concept-rail.js` + `ui/enquiry.js`: enquiry chat for the KUKA cell. `ui/app.js`: navigation, panels, Demo runner. `ui/style.css`.
- `reader/local-model.mjs`: optional reader (Claude API if `ANTHROPIC_API_KEY` is set, else local llama-server, else none).
- `demo/`: `optimus-demo-v1.mp4` (92 s), `optimus-demo.gif` (README loop). The older `cell-passport-demo.mp4` stays local only (ignored by git).

**Added 8 Dec 2026 (repository check for the prize)**
- `docs/SOLUTIONS.md`: every requirement of the three briefs with code, test and status (some are "Partly", stated openly).
- `night/shift.mjs` + `GET /api/night` + table on the Night shift screen: recorded stops replayed as night stops, with/without downtime and error rate. Computed, on invented history.
- `server.mjs`: exports `handle`/`start`, security headers with a hashed import map, 405/413/400 answers; `test/server.test.mjs`, `test/night.test.mjs`.
- `.github/workflows/test.yml` (pushing it needs a token with the `workflow` scope), `.env.example`, wider `.gitignore`.

**Key and data flow**
- The Anthropic key is only in `APP/robot-cell-app/.env` (mode 600, in `.gitignore`, not in the repo). Never print it. Credits end 11 Dec 2026.
- Sent to Anthropic only when a key is set: enquiry text the fixed rules missed, unmatched fix notes, the typed trimming change request with the part's cut list. Every model answer is checked in code; a person confirms.
- `data/runtime/` (state file) is not in the repo.

**What is invented or unverified (say this when presenting)**
- Invented: factory layout, times, cure recipe, the ten pieces, conveyor, prices, house rules, existing programs, stop history, names, night-shift script.
- From memory, not checked against datasheets: KUKA payload and reach figures. The 3D robot is a likeness, not KUKA CAD.
- Not modelled: joint limits, collisions, double curvature, polishing, real KRL export, safety distances.
- Checks are computed, not generated; a named person releases.

**Not re-checked after the last changes**
- Full Demo run end to end; a typed order in challenge 1; the full-height window on the three challenge pages; the header fix in Chrome (checked in the built-in browser only).
- The README clip was recorded before the carbon stand-in and the full-height window.

**User preferences for this app**
- Minimal, not "AI-looking", little text, simple; fast answers.
- Presentation slot is 5 minutes; the demo must run by itself in about 2.
- Do not start a local model unless asked. Restart the server through the preview tools, not `pkill`.

**Possible next steps**
- Re-run the Demo and re-record the video and README clip with the current look.
- Check KUKA figures against datasheets.

## 2. world-sim-agent (`APP/world-sim-agent`)

- Start with its `README.md` and `PLAN.md` (section 6 lists all changes).
- Run: `python3 -m wsa.pipeline` (about 1 min, stdlib only). Tests: `python3 -W ignore -m unittest discover -s tests` (12 pass).
- Outputs: `out/memory_on/automation.py`, `out/memory_on/process_map.md`, `out/comparison.json`, `out/report.html`.
- **Nothing ran against the real a4sx World-Sim or Semvec.** All numbers come from a stand-in company and our own oracle: with memory on-time +23.9 points over 12 forks, 12 of 12 better, map 18 of 18; without memory 5 of 18, no rules.
- Added later: `wsa/live.py` (day loop, checkpoints, resume), `automation.preflight` (13 checks before hand-in).
- Blocked on the organisers: World-Sim connection (`RealWorldSimAdapter` stub), Semvec (`SemvecMemory` stub), the real `w`/`params` interface, real data formats, real KPIs. First step with access: fill the adapter and start `wsa/recorder.py`.
- Open question, unanswered: is there organiser material? Suggested drop folder `APP/world-sim-agent/organiser/`.

## Where the longer notes are

- `APP/robot-cell-app/README.md` (overview), `docs/SOLUTIONS.md` (requirement by requirement), `docs/DETAILS.md` (full detail and history).
- Session notes (may be cleaned up by the app): `~/Library/Application Support/Claude/side-session-notes/local_a425137f-3444-40a0-a890-fdeac41260fb/` with `robot-cell-app-handover.md` and `world-sim-agent-handover.md`. Their content is condensed above.
