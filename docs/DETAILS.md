# Optimus in detail

The longer notes behind the [README](../README.md): formats, the trimming cell, the optional readers, the factory simulation, and what is invented. Paths are relative to the repository root.

**Program format (RCP 1)**: our own text format, one statement per line: header with part, gripper and frames, named points, then `MOVE`/`GRIP`/`RELEASE`/`PALLET` steps. It is not a vendor language; a technician would transfer it to the controller.

**Safety guard**: in code, not in wording. No step tells anyone to enter a running cell, bridge a safety device or change a safety setting; steps inside the fence are preceded by "stop and secure first"; codes beyond operator rights go to a technician; a fix note that describes defeating a safety function is not learned and puts the cell on hold.

## Carbon trimming cell (the variant step)

The steps in the header follow the challenge order: 1 "Variant to program", 2 "Enquiry to concept", 3 "Stop to restart". Step 1 opens on a second cell, "TC1": one KUKA robot with a milling spindle that trims the intakes, holes and outer edge of a carbon front bumper on a shaped vacuum fixture. It is the scenario for the challenge "robot programs for part variants": a new variant of the part arrives, the app proposes the changed program, explains every change, checks it and a named person releases it. The palletising cell is still there behind the switch above the panel.

- `trim/cell.mjs`: cell, base part, variant presets, tool path geometry, program text (format "TRIM 1", a simplified KRL-like demo text).
- `trim/learn.mjs`: learns from the nine programs in `data/trim/corpus/` what each program element depends on (part geometry, tool, fixture, house convention). A rule is accepted when at least 85 % of the programs fit; programs that deviate are listed.
- `trim/propose.mjs`: builds the program for a variant, compares it with the released one and runs the checks (reach of every point, distance to vacuum pads, material left between cuts, cutter fits corners and holes, laminate inside the learned range, cut depth, feed, spindle speed, payload). Result: proposed, blocked, or "needs an engineer" for another part family.
- Tool path: cutting moves are split every 12 mm so straight moves follow the bent surface (check: at most 0.1 mm off it), and the travel between cuts runs along the surface at the safe height instead of straight through the fixture. Two more checks: every point of tip and wrist inside the working area (invented: 300 mm inside the fence), and the chord error.
- Nearest passing part: when a request is blocked, `nearestPassing` halves between the released part and the request until it finds the closest dimensions that pass every check, and offers them as a new proposal.
- First-run plan: only the cuts whose points changed are run at 10 % feed (invented house convention); if a value used by every cut changed, all cuts are.
- `trim/read.mjs`: reads a change request typed in plain words ("4 mm laminate, side intakes 20 mm wider, no tow hook cover") with fixed patterns; a language model, if one is available, may add edits, each accepted only when its quote is in the text and contains the number. Route `POST /api/trim/read`.
- `trim/service.mjs` and routes `GET /api/trim/state`, `POST /api/trim/propose`, `POST /api/trim/release`.
- `ui/trim3d.js`: 3D view with the tool paths (unchanged, changed, added, removed, failing).
- `node data/make-trim-corpus.mjs` writes the nine existing programs again. The house values exist only in that generator; the app has to find them from the program texts.

What is invented here: the part geometry (a stand-in for a sports car front bumper, no real part data), spindle, cutter, fixture, pads, workshop limits and the nine existing programs. The robot figures (KUKA KR 210 R2700-2, 210 kg, 2701 mm) are written from memory and are **not checked against the datasheet**; the arm lengths used for the drawing are estimates, and the 3D robot is a likeness, not KUKA CAD.

The bumper is bent in one direction only (nearly flat middle, wrapped corners), so the geometry can be computed exactly on the unrolled part and mapped onto the bend; the cutter stands square to the surface and the reach check uses the wrist position. The 3D view draws a safety fence around the cell with a locked door, a signal light and an operator panel with emergency stop. It shows the principle only: safety distances, the door interlock logic and the reach against the fence are not calculated. Not modelled: double curvature of a real bumper, joint limits and collisions, polishing, export to real KRL (the program text is KRL-like lines with X Y Z B in the fixture frame).

## Optional reader: the Claude API

The fixed rules always read first. For wording they miss, a language model may read the text. If a Claude API key is present, the reader is the Claude API; otherwise a local model (next section) if one is running; otherwise none, and the app asks a question instead.

```
echo 'ANTHROPIC_API_KEY=...' > .env     # in this folder; the file is private, do not share or commit it
npm start                               # the header shows "Reader: Claude"
```

- Model: `claude-fable-5-2` by default; `CLAUDE_MODEL=...` picks another. `CLAUDE_OFF=1` switches the Claude reader off, `LOCAL_MODEL_OFF=1` switches every reader off (the tests do this, so they never use the network).
- What is sent to Anthropic: only the enquiry text (and typed replies) when the fixed rules left values unread, and a fix note when the fixed lexicon could not match it, together with the list of causes for that error code. Also the typed part change request of the trimming step, with the current part's cut list (ids and dimensions of the invented demo part). Nothing else from the cell record.
- What comes back is treated as untrusted: each value needs a quote that stands in the text word for word and contains the number; units are converted in code; a cause suggestion is only preselected and a person confirms it. Rejected values are shown with the reason. If the API fails or the key is refused, the app continues with the fixed rules and says so.
- The key stays in the server process; it is never sent to the browser or written to the state file. The call is plain `fetch` to the Messages API so the app keeps running without `npm install`.

## Optional local model

Without it the app behaves exactly as described above. With it, two things change:

- **Enquiry**: the fixed rules read first. Only for values they could not read, an open language model running on this machine is asked for the value, its unit and the exact words it took it from. Code then checks each answer: the quote must stand word for word in the enquiry, the number must stand in the quote, the unit must be a known one (the conversion is done in code), and the value must be plausible. Anything else is refused and shown as refused. Accepted values are marked "read by local model, quote checked" in the table, never overwrite a value the fixed rules read, and are checked again from the quote when the engineer releases.
- **Fix note**: if the rules cannot tell which cause a fix note describes, the model may suggest one of the causes of that error code, with the words from the note. A person confirms or picks another; nothing is learned from the suggestion alone.

The model selects no robot, computes no check, writes no program and ranks no cause.

```bash
LOCAL_MODEL_GGUF=/path/to/model.gguf npm run model   # llama.cpp server on 127.0.0.1:8090
npm start                                             # the header shows "local model: ..." when it is found
```

Any server with an OpenAI-compatible chat endpoint works. Settings: `LOCAL_MODEL_URL` (default `http://127.0.0.1:8090/v1`), `LOCAL_MODEL` (model name, if the server needs one), `LOCAL_MODEL_TIMEOUT_MS`, `LOCAL_MODEL_OFF=1` to switch it off. Try preset "Written loosely": without the model it asks back for almost everything, with it the concept is ready.

Tested with Qwen 27B (2-bit GGUF, 7.8 GB) on an Apple laptop: all 9 values of that preset read and accepted, about 50 seconds. A smaller model would be faster; we have not tested one.

## The factory simulation and the three challenge screens

One simulated factory is behind every screen: layup, autoclave, the KUKA cell with the robot on a floor rail and ten pieces beside it, a CNC machine, bench and rack. The timeline is pure numbers in `ui/factory-sim.js` and is rule-tested (`test/factory.test.mjs`, 21 tests); `ui/factory3d.js` and `ui/trim3d.js` only draw it.

- **Factory**: the plant running by itself.
- **1 Variant to program**, tab *Pieces on the rail*: type an order ("Sand @Table top twice"). It becomes a program with its steps and five computed checks. The robot does nothing until a named person presses Execute; in *Autonomous* a program that passes every check starts by itself, a failed check stops it in both modes. A job only starts when the cell is closed and not trimming for the whole length of the job. Tab *Bumper trimming* is the earlier trimming-program step.
- **2 Enquiry to concept**: unchanged engine, plus a strip that shows the steps it runs (Enquiry Reader, Question Writer, Cell Calculator, Cost Estimator, Engineer). These are code stages; only the reader may use a language model.
- **3 Night shift**: schedule of the machines for 22:00 to 06:00, the agents and how they are connected, and one played example: the CNC machine stops on an alarm caused by an error in the CAD file, the program is corrected to the released drawing, checked, restarted and the schedule moved.

What is not real here:
- **The night shift story (alarm 4062 on the CNC) is a scripted demonstration in the interface.** No agents run behind it. The table "Measured on the recorded stops" below it is computed: `night/shift.mjs` replays the recorded stops of the palletising cell with the stop engine (see [docs/SOLUTIONS.md](SOLUTIONS.md)). Schedule, alarm 4062, program O1311 and the measurements are invented.
- The typed order is read by fixed rules in the browser (`readCommand` in `ui/challenges.js`), not by a language model, and is not stored on the server.
- Layout, times, cure recipe, the ten pieces and their tasks are invented. Tool change is not modelled; sanding, coating and welding are shown as effects at the tool tip.
- The earlier stop-to-restart step still exists (link at the bottom of the night shift screen) but is no longer in the top navigation.

## Which data is real and which is invented

- **From public datasheets**: payload, reach, repeatability and weight of the robots; rated loads and sizes of the grippers (sources are named in `data/robots.json` and `data/grippers.json`).
- **Estimated by us** (marked as such in the data): shoulder height, inner reach limit, axis speeds used for cycle time.
- **Invented for the demo**: prices and payback, the house rules and safety margins, the nine existing programs the rules are learned from, the stop catalogue, the 180 days of stop history, all enquiries and names.

## Limits

- Reach is a sphere around the shoulder with an inner limit, not full kinematics: no wrist orientation, no singularities, no collision check. Cycle time is a motion estimate, not a controller simulation.
- A concept is a pre-check. Risk assessment and final feasibility stay with an engineer, and the page says so.
- The enquiry reader handles English and German texts of the kind in `data/enquiries/`; unusual wording leads to a question rather than a guess (or, with the local model on, to a model-read value that is verified against the text).
- Two cell types: palletising (all three steps) and carbon trimming (variant step only). The enquiry and stop steps always use the palletising cell.

## Enquiry for the KUKA cell and the Demo button

- **Name**: the app is called Optimus everywhere it is shown (title, header, README, server log). The preview config id `cell-passport` is unchanged.
- **Challenge 2 now runs on the KUKA cell**: `ui/concept-rail.js` (pure, tested) reads the customer's text, asks for missing figures, and computes payload, reach, rate, cell length and width and a price range for one robot on a rail. `ui/enquiry.js` is the chat-style screen: text in, questions back, agent strip (Use-case Sorter, Enquiry Reader, Question Writer, Cell Calculator, Cost Estimator, Engineer), release by a named person, concept sheet as output. Text about pallets or cartons is sorted to the earlier palletising engine, so two use-case types run in one system.
- **Demo button** (header): plays factory, challenge 1, 2 and 3 on its own at 2x, with a caption at the bottom, about 90 seconds. Click again to stop. It uses the same functions as the buttons; the release in the demo is signed "Demo presenter".
- **Not real**: no language model on the new enquiry screen (fixed rules). KUKA payload and reach are from memory, not checked against datasheets. Tool masses, clearances, process speeds and all prices are invented. The 3D view stays the simulated reference cell and is not redrawn to the enquiry. The release of this concept is kept in the browser tab only, not in the state file.
- Tests: `npm test` (5 of them for this enquiry screen).

## Conveyor line in the KUKA cell
- The finishing pieces now ride a conveyor past a fixed robot (camera gate, piece stops in front, scan, work, moves on). Drawn in `ui/factory3d.js` (`beltLine`, forward-only belt) and `ui/trim3d.js`; the tested timeline is unchanged (`robot.x` is no longer drawn as rail travel). Invented layout.
- Bumper drawn as carbon twill (bigger weave, clear coat).
- Demo button runs by itself with a pointer and highlighted section (about 90 s); compact station labels; bigger simulation window.
- Not re-checked after this change: full Demo run end to end, operator job from challenge 1.
