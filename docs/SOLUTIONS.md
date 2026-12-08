# How Optimus answers the three Robotics challenges

One table per challenge: each requirement from the written brief (B) and the meeting with the challenge provider (M), what answers it, where the code is, and which test proves it. Requirements that are only partly met are marked **Partly** and say what is missing. Everything runs on invented data in simulation; no robot was used.

Check any row yourself:

```bash
npm test          # 97 tests, offline, no key, no install
npm run demo      # the three challenges on one cell, in the terminal
npm run night     # challenge 3: the recorded stops replayed as night stops, with and without the solution
```

The design rule behind all three: **a language model may read text, it never decides.** Numbers, checks, rankings and programs are computed by code that is tested, every result names where it came from, and a named person releases. This is the direct answer to the brief's warning that a plausible-looking program or concept is the dangerous kind.

```mermaid
flowchart LR
  E[Customer enquiry] --> R1[Reader: fixed patterns, optional model, every value verified against the text]
  R1 --> Q{Anything missing?}
  Q -- yes --> ASK[Questions, ranked by whether the answer changes the cell]
  Q -- no --> SOLVE[Solver: robot x gripper x layout against datasheets]
  SOLVE --> ENG[[Engineer releases]]
  ENG --> CELL[(Cell record)]
  V[New part variant] --> RULES[Rules learned from existing programs]
  CELL --> RULES
  RULES --> PROG[Changed program, a reason for every change]
  PROG --> CHK[Every position: reach and working area]
  CHK --> SIM[3D view of the path]
  SIM --> TECH[[Technician releases]]
  TECH --> CELL
  S[Stop: code, step, signals] --> DIAG[Causes ranked from the stop history]
  CELL --> DIAG
  DIAG --> PLAN[Checks: quick and safe first, guard in code]
  PLAN --> OP[[Operator acts, or handover to a technician]]
  OP --> LEARN[Fix note read and learned]
  LEARN --> DIAG
```

## Challenge 1: robot programs for part variants

**Approach.** The brief says the missing piece is the logic of where each program element comes from. `variants/learn-rules.mjs` works that out from the nine existing programs: for every element it tests whether it follows the part, the gripper, the pallet or fixture, or is a house convention with no derivation, and it reproduces all nine programs from the rules it found. For a new variant, `variants/propose.mjs` applies those rules, writes the changed program, attaches the reason to every changed line, and checks every position before anyone sees it. A second cell (`trim/`) does the same for the meeting's real case: a KUKA trimming a carbon bumper.

| # | Requirement | Status | How | Code | Proof (test name) |
|---|---|---|---|---|---|
| 1 | Existing program + variant in, changed program out (M, B) | Done | Rules are applied to the released program; output is the full program text and a list of changes | `variants/propose.mjs`, `trim/propose.mjs` | "variant: taller and heavier part gives a changed program, each change with reason and check" |
| 2 | An orchestration built for reliability, not one model call (M) | Done, as code stages | Five stages in a fixed order: learn rules, propose, check, explain, release. They are functions, not language-model agents; that is the reliability choice | `service.mjs` | "rules are learned from the existing programs and reproduce all of them" |
| 3 | Know what each element depends on (B) | Done | Each rule carries its source: part geometry, gripper, pallet/fixture, house convention | `variants/learn-rules.mjs`, `trim/learn.mjs` | same, and "trim rules are found in the existing programs, and the hand-tuned program is reported" |
| 4 | Learn house conventions from existing programs (B) | Done | The palletising learner reproduces all nine programs and says it cannot tell when given too few. The trimming learner accepts a rule when at least 85 % of the programs fit and lists the ones that deviate | `variants/learn-rules.mjs`, `trim/learn.mjs` | "with too few programs the learner admits it cannot tell (no confident guess)" |
| 5 | Every change carries its reason (B) | Done | e.g. `pick.z 275 -> 315: part height - gripper seal compression. part height 280 -> 320 => +40` | `variants/propose.mjs` | "variant: taller and heavier part..." |
| 6 | Every position checked against reach and working area before a person sees it (B) | Done | All pick, place and travel positions on all layers and stations (132 for part B); a failing variant is blocked and gets a computed alternative | `cell-model/checks.mjs`, `cell-model/geometry.mjs` | "variant that puts positions outside reach is blocked, with a computed alternative" |
| 7 | Visual validation in simulation (M) | Done, checked by eye | 3D view drawn from the cell record; tool paths coloured unchanged, changed, added, removed, failing | `ui/trim3d.js`, `ui/scene3d.js` | not covered by automated tests |
| 8 | Human in the loop, placed deliberately (M); a technician releases (B) | Done | Three places: the proposal is shown with its checks, a named technician releases, and the first run tests only the changed cuts at 10 % feed. A blocked program cannot be released by anyone | `service.mjs`, `trim/service.mjs` | "release needs a name, refuses blocked and engineer cases, and bumps the version"; "the first run tests only the cuts whose points changed" |
| 9 | No hardware, no vendor software, a neutral text format (B) | Done | Formats "RCP 1" and "TRIM 1", documented in [DETAILS.md](DETAILS.md); parse and write back without loss | `variants/format.mjs`, `trim/cell.mjs` | "program text format: parse and write back without loss; broken text is refused" |
| 10 | Not tied to one machine (M) | **Partly** | Two cell types with different programs (palletising, KUKA trimming) and three finishing tasks on the order screen. No CNC program is generated | `variants/`, `trim/`, `ui/factory-sim.js` | both suites |

Use cases from the brief: carbon cutting with a KUKA is the trimming cell. The housing "80 mm to 92 mm" case is answered with the same kind of change on the palletising cell (part height 280 to 320 mm: grip height, approach height and pattern change, sequence and signals stay); a tray-to-fixture cell is not modelled. Surface coating appears only as a task on the order screen.

What goes beyond the brief: a blocked request comes back with the nearest part that passes every check (`nearestPassing`), a taught correction by the technician survives the next variant, and a variant outside what a rule can decide goes to an engineer instead of getting a program.

## Challenge 2: from customer enquiry to robot cell concept

**Approach.** `concept/parse-enquiry.mjs` reads the stated figures with the words they came from and nothing else. What is missing becomes a question, ranked by whether the answer would change the cell. `concept/solve.mjs` then tries every robot x gripper x layout from the data files against eleven computed checks, keeps what passes, and says for every robot it ruled out which check failed. For the brief's enquiry (14 kg, 8 per minute, 1.6 m) it returns a KUKA KR 40 PA with an area vacuum gripper, 5 layers of 8, a cycle of 2.92 s against the 6.75 s needed, and 113 to 164 k EUR (prices invented).

| # | Requirement | Status | How | Code | Proof (test name) |
|---|---|---|---|---|---|
| 1 | Input is only the customer's text (M, B) | Done | English and German free text | `concept/parse-enquiry.mjs` | "reader: takes the stated numbers and nothing else" |
| 2 | Concept: robot, gripper, layout, cycle time, safety concept, price range (B) | Done | All six, plus pallet pattern and payback | `concept/solve.mjs` | "with the customer reply: a feasible cell, every check computed and passing" |
| 3 | Stays inside one cell (M) | Done | One robot, its stations and fence | `cell-model/cell.mjs` | same |
| 4 | New cell and change to an existing cell (M) | **Partly** | New cell from the enquiry. A change to an existing cell is handled on the released cell record as a variant (challenge 1), not from an enquiry text | `service.mjs` | "one record across stages: a stop right after a variant points to the exact program change" |
| 5 | Recognise the use-case type and apply its fixed approach (M) | Done for two types | A sorter sends pallet, carton, bag and tray enquiries to the palletising approach and finishing work to the "robot on a rail" approach; each has its own fixed calculation | `ui/concept-rail.js` (`useCase`), `concept/solve.mjs` | "enquiry: a heavy tool or a rate too high is caught, palletising goes to the other approach" |
| 6 | Calculate payload, reach, cycle time against datasheets; show calculation and assumptions (B) | Done | Payload including gripper, reach to every position on every layer, cycle time from distances and axis speeds; each check shows value, limit and source | `cell-model/checks.mjs`, `data/robots.json` | "reach is checked to the top layer: a higher stack needs more, and eventually nothing reaches" |
| 7 | Ask back instead of assuming (B, M) | Done | An enquiry with almost nothing in it gets questions, no concept | `concept/parse-enquiry.mjs` | "enquiry with almost nothing in it: asks, does not guess" |
| 8 | Separate the derived from what needs an engineer (B) | Done | `engineer_items`: thin margins, surface assumptions, hygiene, figures that cannot be right | `concept/solve.mjs` | "open-top food trays: no vacuum gripper, hygiene goes to the engineer"; "numbers that cannot be right are flagged for the engineer" |
| 9 | A person decides whether it goes out (B) | Done | No name, no release | `service.mjs` | "a person releases: no name, no release" |
| 10 | A reusable baseline (M) | Done | Robots, grippers and house rules are data files; another catalogue needs no code change | `data/*.json` | whole concept suite |
| 11 | Shown so a customer can look at it (M) | Done, checked by eye | 3D cell from the record, reach chart, one tile per check | `ui/scene3d.js`, `ui/draw.js` | not covered by automated tests |

The naive failure the brief describes is tested directly: 50 kg bags at 30 per minute is answered with "no", and with the limits that would work (up to 14.5 per minute, up to 18 kg). A further test checks that making a task harder never turns an infeasible enquiry into a feasible one.

Limits: reach is a sphere around the shoulder with an inner limit, not full kinematics. Robot figures for the palletising cell come from public datasheets (`data/datasheet-verification.json` says which are confirmed); the KUKA figures on the rail-cell screen were written from memory. All prices are invented.

## Challenge 3: why did the robot cell stop

**Approach.** The brief says a chatbot on a manual is not the answer; the history is. `stops/diagnose.mjs` ranks the causes of an error code with a naive Bayes model over the recorded stops of this cell (and, with less weight, of the other cells), using what the cell reports at that moment: vacuum level, air pressure, cup age, whether the program was changed just before at this step, whether the stop repeats. Checks are ordered by access first (panel, look from outside, inside only after stop-and-secure) and then by how much the answer narrows the causes per minute. The safety line is code (`stops/safety.mjs`), not wording.

| # | Requirement | Status | How | Code | Proof (test name) |
|---|---|---|---|---|---|
| 1 | Read the error: code, text, time, cell state (M, B) | Done | Code, program step, signals, counters, last program change | `stops/diagnose.mjs` (`observe`) | "ranked causes come from the history and the readings, and each carries its evidence" |
| 2 | More than one machine type (M) | **Partly** | The engine is driven by a catalogue file, but only the palletising cell has one. The CNC alarm on the Night shift screen is a scripted example | `data/stops/catalogue.json` | none for a second machine |
| 3 | Rank causes from this cell's history (B) | Done | Counts per cause here and in the fleet are shown with each cause | `stops/diagnose.mjs` (`rank`) | same as 1 |
| 4 | Checks in order, quick and safe first (B) | Done | A cause that can be put right from outside is tried before opening the cell | `stops/diagnose.mjs` (`planChecks`) | same as 1 (the "old foam and low air" case) |
| 5 | Ask for the one signal that decides (B) | Done | Expected information gain per check; the most decisive one is marked, pointless ones are skipped with the reason | `stops/diagnose.mjs` | "learning: recorded fixes change the next ranking" |
| 6 | Learn from every resolved stop, short notes, several languages (B) | Done | German and English fix notes read by a fixed lexicon: 0 misread on the 234 invented notes; a cause nobody listed can be added | `stops/notes.mjs`, `stops/learn.mjs` | "note reader: reads the invented history correctly, quarantines unsafe notes"; "learning a cause nobody had listed..." |
| 7 | Check on a schedule at night: 15, 30 or 60 minutes (M) | Done in the replay | A stop is found at the next watch tick. This is a replay of recorded stops, not a service polling a live controller | `night/shift.mjs` | "a stop is found at the next watch tick, never before it happened and never after the interval" |
| 8 | Bring the machine back and continue the job, where safe (M) | **Partly, on purpose** | Nothing is restarted without a person. In this cell every fix needs hands or a look at the station, so detection, diagnosis and instruction run alone and the restart is the operator's acknowledge. The automatic CNC restart on the Night shift screen is scripted | `night/shift.mjs`, `stops/safety.mjs` | "technician-only codes are never worked by the operator; a wrong fix is counted, not hidden" |
| 9 | Hold the safety line (B) | Done | Fix steps only from a permitted list; work inside is always wrapped in stop-and-secure and leave-and-restore; technician-only codes get no operator step; a note that describes bridging a safety device is never learned and puts the cell on hold | `stops/safety.mjs` | "every stop the catalogue knows, with every combination of readings and answers, stays inside the safety line" |
| 10 | Run in simulation (M) | Done | Factory simulation and replay | `ui/factory-sim.js`, `night/shift.mjs` | `test/factory.test.mjs` (21 tests) |
| 11 | The direct comparison, with and without (M) | Done | Same stops, both versions of the night, downtime per stop and in total | `night/shift.mjs`, `GET /api/night` | "the solution never makes a night longer, and only a correct fix shortens it" |
| 12 | On top of existing systems, runs locally without outside keys (M) | Done for local, not for ERP | No install, no key, binds to 127.0.0.1; a JSON API. No SAP or ERP connection exists | `server.mjs` | `test/server.test.mjs` |
| 13 | Report the error rate openly (M) | Done | Wrong fixes, wrong first guesses and avoidable handovers are counted and returned with the result | `night/shift.mjs` | "quality floor on the invented history..." |

### The measured night (requirement 11 and 13)

`npm run night` replays the 40 recorded stops of the demo cell whose cause is known (6 more have a fix note nobody could read and are left out). Each stop is diagnosed only from the stops before it.

| Watch interval | Fixed by the operator with the steps | Handed to a technician, rightly | Wrong fix | Standing time without | Standing time with | Saved |
|---|---|---|---|---|---|---|
| 15 min | 30 of 40 | 6 | 4 | 9,350 min | 2,859 min | 69 % |
| 30 min | 30 of 40 | 6 | 4 | 9,350 min | 3,123 min | 67 % |
| 60 min | 30 of 40 | 6 | 4 | 9,350 min | 3,562 min | 62 % |

Error rate: the first fix was wrong in 4 of 34 fixes tried (11.8 %); the first guess before any check was wrong in 45 % of stops, which is why the checks exist; the true cause was outside the first three in 1 of 40 (2.5 %); no stop was handed to a technician that an operator could have fixed.

How to read these numbers. They measure the engine against the generator that wrote the history, not against a plant. "Without" assumes the cell stands from the stop until 06:00, which is the brief's night with nobody on site who knows the cause; a plant with a skilled night operator would lose less. The time of night is derived from the stop id. A check the record holds no answer for is answered with what is usual for the true cause. A wrong fix or a handover leaves the cell standing until morning. The records of the other cells are used in full, not cut off at the replayed night.

## What is not solved

- No real controller, robot, CNC or ERP is connected. Nothing was run on hardware.
- No vendor program export (KRL, G-code). The program formats are our own.
- Reach is not full kinematics: no joint limits, singularities or collision check.
- Challenge 3 knows one machine type. The Night shift screen in the interface is a scripted demonstration; the measured replay above is the computed part.
- The 3D views and the Demo button are checked by eye, not by automated tests.
- Factory layout, times, prices, house rules, existing programs, stop history and all names are invented.
