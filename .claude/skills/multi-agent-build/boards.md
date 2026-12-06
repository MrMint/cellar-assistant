# Boards: the detail behind the multi-agent-build skill

<!-- Adapted from node-red-config .claude/skills/release-build/boards.md (Fettle). -->

The board is the spec, and a brief annotates it. [SKILL.md](SKILL.md) gives the lead's phases.
This file holds the formats and procedures those phases point at, for a build whose UI work is
measured against design boards. The owner's reasons are in `docs/design/2026-12/PLAN.md`.

| Name | Path |
|---|---|
| `$BOARDS` | the boards: `docs/design/boards/{areas,screens,combined,onboarding}/`, recast on the fixture cast (no owner data), with `photos/` a link to the fixture photos. The Design canvas (https://claude.ai/artifact/B68a5ZaAq5GCRYsc2r2tNW) shows the same boards; a board edited there is copied back here in the same change. The pre-recast export in `<primary checkout>/.builds/redesign-2026-11/canvas/project/` holds owner data and is not the spec |
| The manifest | `docs/design/boards/manifest.json`, in the repo, no owner data |
| The amendments | `docs/design/boards/AMENDMENTS.md`, beside the manifest, from [`templates/AMENDMENTS.md`](templates/AMENDMENTS.md) |
| The tools | `packages/board-harness` (its [README](../../../packages/board-harness/README.md)): `board-shot`, `cast-check`, `outline-gate`, `board-tokens` |

**Privacy.** Until the recast, the boards hold the owner's production data. An agent may open them
for structure only: prop names and options, markup shape, frame sizes. Nothing from them (names,
ratings, notes, places, photos) goes into code, tests, fixtures, commits, PR text or any outside
request. Tests write their own boards. The pre-PR `boards` step never quotes a cast value for the
same reason.

## The board and its amendments

A cellar board is a **state board**: one `.dc.html` artboard whose states are the options of its
state enum, the first of `start`, `show` or `state` in the `data-props` of its
`<script type="text/x-dc" data-dc-script>` (`stateProp`, `packages/board-harness/src/board-rules.ts`).
Its theme is the `theme` enum, and its frame is `$preview`: 390×844 for a phone, 900 wide or more
for a desk. Other props stay at their defaults unless a manifest step sets them.

A board whose script answers taps and holds is **playable** in the canvas. It is binding for
gestures and motion: what a tap, a hold or a menu does and how it moves. Its states are binding for
how each one looks.

A step is a board and one of its states. Every board draws its fixture's data (§ One cast). Code
never reads a figure, name or date off a board: it computes them from the record.

Each brief step points at one board state. It adds only what a picture cannot carry: exact copy,
the data source, the states, and the honesty rules. Layout, hierarchy, components and states come
from the board. A step with a gesture adds one line of motion intent in the app's tokens
(`src/lib/motion.ts`): `Motion: hold lifts the card at gesture.liftMs and opens quick look on
spring.sheet; Done closes it on tweenOut("short").`

The board wins, with two exceptions:

1. **The owner has overridden it.**
2. **Building it shows it cannot work now.** A kit, model or platform constraint stands in the
   way, or a ruling makes it moot. The lead rules this exception without asking the owner.

Both end the same way. The lead writes the next `A<n>` entry in `AMENDMENTS.md`: the board and
state, what changes, the reason, citing the owner's override or the constraint. Then the board is
redrawn (§ Who draws a board) and republished, so the canvas stays the one source of truth. A
stream that thinks a board will not work raises an `H-` row to the lead with its evidence. It never
decides alone, and it never follows the app over the board in silence.

## Who draws a board

One role per tier; split a brief that mixes tiers before spawning it. The test for going up a tier
is whether the change alters what the screen is, or only what it shows.

- **Compose** (a first pass, a major redesign, a new pattern, what is primary or how regions are
  laid out): a `designer` at xhigh effort draws the board or the family head and
  `<Board>.design.md` beside it: the primary, the hierarchy, the components, the states, what it
  rejected and the rules siblings keep. Then one `design-critic` reads the note and a render of
  each state, and writes findings with a **Holds up** list. The designer revises once. A second
  round is the lead's call.
- **Extend** (remaining states, phone or desk variants, siblings that really differ): a
  `board-editor` (`.claude/agents/board-editor.md`, Opus at medium), from the head and its design
  note. A state it cannot draw without changing what the screen is goes under **Escalate** in its
  notes, for a designer.
- **Redraw** (a board-wins amendment, a fix after a ruling): a `board-editor`, or a designer when
  the amendment touches hierarchy.
- **Recast or propagate** (fixture data, names, a value carried across boards): a script first, run
  by a `sweeper`, which lists what needs judgement. Fettle's family sync (`board-family.mjs`, a
  three-way merge of a head into its siblings) is not ported; a head's change reaches its siblings
  by script or by the editor's hand.

**Before you spawn.** Survey before you choose a tier: in Fettle's 2026-11-11 pass, 9 of 15 sheets
briefed as a sweep needed judgement about which figure was right. Before a polish tier fans out,
show the owner one area's content. Split agents by drawing, not by area name. Write a drawing many
boards share (a chart, a chip) before the fan-out: five designers drawing by hand give five chart
languages. Keep at most five design agents live, since a usage limit ends every live agent at once.

**The brief.** A design brief is a common file plus a part file: tables of values and the files to
write, at most six to eight items. Check every figure it states before you send it, and trace each
rule to the owner, the design direction (`docs/product/design-direction.md`) or the kit
(`docs/design/2026-11/KIT.md`); one you cannot trace is a question for the owner. Size a brief by
states times chart kinds and tell the agent its turn budget: in Fettle two designers ran to 100
turns and one editor to 200. Parallel editors never share a file.

**Rendering your own work.** An agent that looks at its own render once renders with `--scale 1`
(§ Rendering). Pairs, the gallery and the lenses keep the default 2x.

## One cast

**Every board state is drawn with its fixture's data:** the people, items, values and day that the
step's manifest `fixture` produces (`bun run dev:fixture --list`). No invented household, bottle or
rating. Where the app computes a figure from the record (a count, a rank, a band), the board shows
what the app computes, not hand arithmetic. Every state of every board has a manifest step, and
every step names a fixture.

Why: in Fettle's Shell & Today build the boards' household was five invented people and the
routes' the fixture's three. Most of every check's noise was that difference, not design: 26–37%
of the pair judge's findings. Recasting 12 steps cut the judge's data share from 31% to 14%, and
surfaced real defects the two casts had hidden. With one cast, a data difference between board and
route is a defect worth a row.

**The seed grows; the board never invents.** A designer who needs data the seed lacks adds it to
the seed: a stage under `services/actors/scripts/fixtures/stages/`, rows in its `corpus/`, a fixture
in `fixtures/registry.ts`, written through the app's own API. The board then draws what that
fixture produces. A state no fixture should ever hold (an illustration) keeps its manifest step
with a fixture for everything else, and an exempt line saying why.

**The boards follow the seed.** A seed change moves what the routes show, so it moves what the
boards should draw. Its PR runs the cast check on every manifest step before and after, lists the
boards the drift names, and redraws them in the same change. A seed change that moves no drawn
value says so.

**The cast check** (`cast-check`, `packages/board-harness/src/cast-check.ts`) reads a
`board-shot routes` run: each step's board text against the route text of every step on the same
fixture. It lists a step with no fixture, a retired name, and each time, date, number or name the
board draws that no route of its fixture shows. The pre-PR `boards` step fails a step with no
fixture, no text or a retired name; a figure or a name is listed for the lead (the board is behind
the seed, the route computes it wrong, or the region is not built yet). `cast-exempt.txt` holds the
values a board means to draw though no route shows them, one per line with its reason, and
`cast-retired.txt` the names no fixture has any more. Both hold names off the owner's boards, so
both live outside the repo (ruling L18 of the boards-cast build): pass `--exempt` / `--retired`, or
set `CELLAR_PRIVATE_DENYLIST` and keep them beside it. They are never read from beside the manifest.
With neither, the check runs without them and says so in one line (and the `boards` step's summary
says "no retired list read"), so a run that should have caught a retired name says why it could not.
A manifest step with `route: null` is board only: it is shot and listed, and neither cast-check nor
the `boards` step asks it for a pair or route text. `cast-check coverage <boards dir> --manifest <manifest>` lists the
states with no manifest step or no fixture.

A seed PR's drift report. cast-check compares a board's frame text with its route's, so each
`--out` needs both: shoot `boards` into it first, then `routes` into the same `--out` (`routes`
merges into the report `boards` wrote). With `routes` alone every step is a `no-text` row and the
two runs compare nothing.

```bash
H=packages/board-harness/src/board-shot.ts
M=docs/design/boards/manifest.json
# before the seed change (on the base): the baseline
node $H boards --manifest $M --boards $BOARDS --out .review/cast-before
node $H routes --manifest $M --boards $BOARDS --out .review/cast-before
node packages/board-harness/src/cast-check.ts .review/cast-before/report.json
# after it: the rows the baseline did not have are the boards the change moved
node $H boards --manifest $M --boards $BOARDS --out .review/cast-after   # or copy frames/ from cast-before
node $H routes --manifest $M --boards $BOARDS --out .review/cast-after
node packages/board-harness/src/cast-check.ts .review/cast-after/report.json --baseline .review/cast-before/cast.json
```

## The manifest

One entry per board step, in `docs/design/boards/manifest.json`. Its fields, the setup verbs and
the placeholders are in the [board-harness README](../../../packages/board-harness/README.md)
§ The manifest; `board-shot check` validates it against the boards and the fixture list.

```json
{ "steps": [ { "board": "Cellar", "step": "Empty", "route": "/cellars/{cellar:me/Garage}",
               "viewport": "phone", "fixture": "empty-cellar",
               "setup": ["tap ~Add a bottle", "until Scan the label"], "owner": "S2" } ] }
```

- `step` is the state's name exactly as the enum's `options` spell it.
- `fixture` is required. `routes` applies it (`bun run dev:fixture <name>`) before shooting.
- `owner` is the one UI stream that owns how that screen looks (§ Screen ownership).
- A brief names its manifest with `@boards <manifest>` (one per brief); the slicer writes it into
  the brief's check file, and the pre-PR check then runs its `boards` step.

The lead extends the manifest every build. It outlives the build, which is what lets a verify
round re-shoot earlier builds' steps.

## The tokens

A board pastes the app's motion and palette as constants (`const DUR = …`, `.app{--bg:…}`).
`board-tokens` keeps them on the app's values:

```bash
node packages/board-harness/src/board-tokens.ts write $BOARDS/board-tokens.js   # generate
node packages/board-harness/src/board-tokens.ts check $BOARDS                     # list differences
```

`write` reads `src/lib/motion.ts`, `src/lib/tokens.ts`, `src/lib/feedback` and both themes of
`src/app/globals.css`, and writes one classic script declaring `BOARD_TOKENS` in the boards' own
names and units (ms; `card` for `surface-1`). `check` lists every constant a board declares that
`BOARD_TOKENS` holds with a different value. It lists and never fails (ruling L22) until the
phase-3 recast moves the boards onto the generated module. To change a value, change the app's
source and regenerate; never fix a board's copy by hand.

## Rendering

```bash
H=packages/board-harness/src/board-shot.ts; M=docs/design/boards/manifest.json
node $H check  --manifest $M --boards $BOARDS
node $H boards --manifest $M --boards $BOARDS --board Cellar --scale 1   # one board, 1x, for your own look
node $H routes --manifest $M                                            # the live screens, after fixture and setup
node $H pairs                                                           # board beside route, a row per theme
```

Output goes under `.review/boards/`: `frames/`, `routes/`, `pairs/` and `report.json`. A state is
rendered without the canvas runtime: the board's own `DCLogic` script fills its markup, one state
and theme at a time. `--scale 1` costs an agent about a third of the context of a 2x frame, which is
what an agent checking its own drawing wants. A lead looks at a contact sheet of four or five
renders, not at each PNG.

**Routes need a client on this worktree's stack** (ruling L9): `bun run dev:client`, or the owner's
own `bun run dev`. `routes` refuses the shared client on `:3003` unless `--no-fixture`, because that
client reads the shared database, not the fixture you applied. No agent starts a host `next`
process.

The pre-PR check's `boards` step never shoots. It reads `.review/boards/report.json` (or
`--boards-report`), runs `cast-check` and `outline-gate` over it, and writes
`.review/boards-check/`. So a stream shoots its own steps (`boards`, `routes`, `pairs`) before the
check, and the PR carries one pair per owned step.

## Phase 0: re-baseline

Before you write briefs, shoot every board step the build touches beside the base branch at the
same state: the manifest's route, viewport, fixture and setup. Sort each difference:

- **(a) The board is stale.** An earlier build changed the screen for a reason that still holds.
  Write an amendment and redraw the board.
- **(b) The app must change.** That becomes build work, in a brief.
- **(c) Both are weak.** A design question, for a designer round before the build.

Give every board state the build touches a manifest step with a fixture. A redesign has a jobs map:
every job placed or named cut (SKILL.md § 1, the surveyor's inventory).

## Screen ownership

Every board step has exactly one UI stream that owns how the screen looks, including how other
streams' parts are composed on it. That stream merges last for its screen. The parts it needs from
others are `H-` rows.

## The UI stream's inner loop

For each owned step: render the board state, shoot the route, compare, build, then shoot again.
This is the UI's version of red first. The PR carries one pair per owned step, and each difference
is marked "matches" or "differs: <ruling or amendment id>".

## The outline gate

Pixel diffs mean nothing against mock data, so the gate compares structure. `board-shot` writes
each step's outline from the board markup, and `routes` writes the route's with the same extractor:
labelled regions, headings and controls, in order. `outline-gate` compares them. A name is fixed
copy when it holds no digit and `services/client/src` says it verbatim; anything else is data and
matches any item of its role. A fixed region, heading or control the route lacks, or draws out of
order, fails the pre-PR `boards` step. One the build means to change goes in
`.review/outline-explained.json` (`[{ role, name, reason }]`) with its amendment or ruling id.

## The Fidelity lens

A `verifier` in the verify round, with the build's manifest steps. It shoots every step
(`boards`, `routes`, `pairs`) on the integration branch's stack and looks at each pair, both
themes. Where a gesture or a motion is in question, it checks the route against the playable by
hand. A divergence that no ruling or amendment explains is a defect; it is major when a person
would not recognise the board. The same lens re-shoots earlier builds' manifest steps, which
catches visual drift.

## The owner's gallery

When the verify lenses start, publish one gallery artifact: a board-vs-build pair for every step
in the build, light and dark. It is the owner's one acceptance for the build. The fix round does
not wait for it: comments that arrive become `F-` rows in one late bucket. The pairs show the
boards, so the gallery stays private to the owner until the recast.

The owner edits boards on the shared canvas by hand. Read back every board you will overwrite right
before each publish, and merge onto what you read. Touch only your own entries, and republish only
files whose bytes changed.

## Not ported from Fettle

- **Gesture specs** (`spec-extract`, `gesture-spec`, the `gestures` manifest field): a gesture is
  checked by hand against the playable.
- **Snapshots against main** (`spec-snapshot`): phase 0's re-baseline is the only board-vs-main
  pass.
- **Fettle's health-only setup verbs** (`record`, `clock`, `device`, `fault`, `share`): each is a
  manifest error that names itself.
- **Family sync** (`board-family.mjs`): a head's change reaches its siblings by script or by hand.
- **Step boards** (the numbered-step canvases): cellar's boards are all state boards.
- **The pair judge and the wave pass's `--lanes`**: the Fidelity lens looks at the pairs itself, and
  `routes` runs on this worktree's one stack.
