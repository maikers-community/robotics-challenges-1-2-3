# Optimus

**One record per robot cell, from the first customer enquiry to the hundredth stop.** Optimus solves Robotics challenges 1, 2 and 3 as one product on one shared factory simulation.

![Optimus demo: the live factory and the three challenges, running by itself](demo/optimus-demo.gif)

The demo run, sped up 2.5x. Full video with sound (92 s): [demo/optimus-demo-v1.mp4](demo/optimus-demo-v1.mp4). Everything shown is a simulation on invented data; no robot hardware was used.

## The problem and the answer

The three briefs describe the same risk from three sides: a program, a concept or a diagnosis that looks plausible and is wrong. So Optimus follows one rule in all three:

> **A language model may read text. It never decides.** Every number, check, ranking and program is computed by tested code, names where it came from, and is released by a named person.

| Challenge | Problem | How Optimus solves it | Code | Tests |
|---|---|---|---|---|
| **1 Variant to program** | A new part variant needs a changed robot program; the logic behind the existing programs is in people's heads | Learns the rules from nine existing programs, writes the changed program with a reason for every change, checks every position, a technician releases | `variants/` `trim/` | 26 |
| **2 Enquiry to concept** | A customer text must become a feasible cell concept, without guessed figures | Reads the stated figures, asks for what is missing, tries every robot x gripper x layout against eleven computed checks, an engineer releases | `concept/` `cell-model/` | 16 |
| **3 Stop to restart** | A cell stops at night and nobody on site knows the cause | Ranks causes from the stop history, orders checks quick and safe first, holds the safety line in code, learns from the fix note | `stops/` `night/` | 18 |

**[docs/SOLUTIONS.md](docs/SOLUTIONS.md)** goes through every requirement of the three briefs: what answers it, the file, and the test that proves it. Requirements that are only partly met are marked as such.

## Architecture

![Architecture: three challenge pipelines that read and write one cell record](docs/architecture.svg)

The three pipelines share the cell record, so a stop right after a variant release points to the exact program change. The stages are plain functions in a fixed order, not language-model agents; that is the reliability choice.

## The simulation

![The factory simulation: layup, autoclave, KUKA cell, CNC machine, bench and transport](docs/img/factory.jpg)

One simulated factory is behind every screen. The 3D cell is drawn from the cell record and the arm follows the program points; it has no physics engine and decides nothing, the checks do.

| 1 Variant to program | 2 Enquiry to concept | 3 Stop to restart |
|---|---|---|
| ![Program with computed checks, started by a named person](docs/img/challenge-1-variant.jpg) | ![Enquiry chat, questions back, five computed checks](docs/img/challenge-2-enquiry.jpg) | ![Night shift: a stop, its cause and the restart](docs/img/challenge-3-night.jpg) |
| A typed order or a part variant becomes a program with its checks. Nothing moves until a named person executes. | Customer text in, questions back, a computed concept with every check shown. | A scripted night stop in the interface; the measured table below it is computed. |

## Results

Challenge 3 asks for a with/without comparison and an open error rate. `npm run night` replays the 40 recorded stops of the demo cell as night stops, each diagnosed only from the stops before it:

| Watch interval | Fixed by the operator | Handed to a technician, rightly | Wrong fix | Standing time without | With Optimus | Saved |
|---|---|---|---|---|---|---|
| 15 min | 30 of 40 | 6 | 4 | 9,350 min | 2,859 min | 69 % |
| 30 min | 30 of 40 | 6 | 4 | 9,350 min | 3,123 min | 67 % |
| 60 min | 30 of 40 | 6 | 4 | 9,350 min | 3,562 min | 62 % |

Error rate: 4 of 34 fixes tried were wrong (11.8 %). The stop history is invented, so these numbers measure the engine against its generator, not against a plant; the assumptions are listed in [docs/SOLUTIONS.md](docs/SOLUTIONS.md#the-measured-night-requirement-11-and-13).

Two more results a reviewer can reproduce with `npm run demo`:

- **Challenge 2**, the brief's enquiry (14 kg, 8 per minute, 1.6 m): a KUKA KR 40 PA with an area vacuum gripper, 5 layers of 8, cycle 2.92 s against the 6.75 s needed. The naive case (50 kg bags at 30 per minute) is answered with "no" and the limits that would work.
- **Challenge 1**, a taller and heavier part: all 132 positions are checked; a variant that leaves the reach or working area is blocked and comes back with a computed alternative.

## Run

```bash
npm start         # http://localhost:4173, then press "Demo" in the header
npm test          # 97 tests, offline, no key, no model
npm run coverage  # the same with line coverage (95 % of lines)
npm run demo      # the three challenges on one cell, in the terminal
npm run night     # challenge 3: the night replay behind the table above
```

Node 20 or newer. No install step: the app has no dependencies (three.js for the 3D view is included in `ui/vendor/`). An API key is optional (see `.env.example`); without one everything runs on fixed rules.

## Repository

| Path | Content |
|---|---|
| `cell-model/` | the cell record, geometry (reach, working area), source of every number |
| `concept/` | enquiry reader, questions, solver, limits when infeasible, price range |
| `variants/`, `trim/` | rules learned from existing programs, program writer, position checks (palletising cell and KUKA trimming cell) |
| `stops/`, `night/` | cause ranking, check ordering, safety guard, learning from fix notes, night replay |
| `reader/` | optional Claude API or local model reader, and the checks every model answer must pass |
| `ui/` | the page: factory and cell in 3D, one tile per computed check |
| `server.mjs`, `service.mjs` | local HTTP server (127.0.0.1 only, content security policy) and the functions behind it |
| `data/` | robots, grippers, house rules, program corpus, stop history, enquiries |
| `test/` | 97 tests, including cases that must fail |
| `docs/` | [SOLUTIONS.md](docs/SOLUTIONS.md) (requirement by requirement), [DETAILS.md](docs/DETAILS.md) (formats, trimming cell, readers, data) |

## What is real and what is not

- **Computed and tested**: every check, ranking, program and the night replay.
- **From public datasheets**: payload, reach and weight of the palletising robots, gripper loads (sources in `data/`).
- **Invented for the demo**: factory layout, times, prices, house rules, the existing programs, the stop history, enquiries and names. The KUKA figures on the trimming and rail screens are from memory, not checked against datasheets.
- **Scripted**: the night shift story in the interface (alarm on the CNC machine). No agents run behind it.
- **Not solved**: no real controller, robot, CNC or ERP is connected; no vendor program export (KRL, G-code); reach is a sphere with an inner limit, not full kinematics; challenge 3 knows one machine type. The full list is at the end of [docs/SOLUTIONS.md](docs/SOLUTIONS.md#what-is-not-solved).

Optimus was written by FeroHatami. Copyright (c) 2026 FeroHatami; this repository is under the MIT licence, see [LICENSE](LICENSE). The three.js files in `ui/vendor/` are MIT-licensed by their authors.
