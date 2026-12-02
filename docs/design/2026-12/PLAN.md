# Boards as the spec: one cast, a manifest, then reconcile (plan, 2026-12)

Status: **draft for the owner's go.** Nothing here is built. Written 2026-12-02 on `a1ade119`
(main, release 1.3.1).

## Why

The 2026-11 redesign shipped (PR #749), then a polish pass (#761). The app and the boards now
disagree in places, and in some places both need work. The owner's model is that **the boards (plus
the docs beside them) are the spec**. Every feature starts as a board, the app is built toward it,
and the app is measured against the boards on every build. When building shows that a board is
wrong, the board is amended and redrawn; the board is never dropped.

Today that loop can't run, for three reasons:

1. **The boards and the app run on different data.** Of the board rows in `BOARD-LIST.md`, 60 are
   drawn on the owner's own production data and 18 on the owner's places. 32 use the demo seed and
   51 show only the app frame. A local stack has either `dev:seed` (two nearly empty accounts) or
   `dev:seed:demo`. The demo seed has 58 items, 63 bottles, 7 places, about 36 tier-list entries,
   11 recipes and no item photos. The owner's data has about 240 bottles, 190 ratings, a 113-place
   tier list and 124 photos. Two things follow:
   - A side-by-side mostly shows data differences.
   - The owner's data can't go in git, CI or an agent's stack, so no agent can measure against
     those boards.

   Fettle measured the cost of this: with two casts, 26 to 37% of the pair judge's findings were
   data differences, not design differences (node-red-config `.claude/skills/release-build/boards.md`
   § One cast).
2. **No board is tied to a route, a state or a data state.** The 40 boards hold about 380 states
   (their `start`/`show` tweaks). Nothing records which route, setup and data each state stands for.
3. **No build measured the app against the boards.** The redesign build's verify round had code,
   walk and suite lenses but no fidelity lens. Each board also hand-copies its own motion and timing
   constants (`DUR`, `TIME`, `HAPTIC`), which can drift from `src/lib/motion.ts` with nothing noticing.

Fettle (node-red-config, `health-app`) solved all three, and its boards use the same `.dc.html`
format as ours. This plan ports that machinery and then runs Fettle's "Phase 0: re-baseline"
across the whole app.

## Rules this plan adopts (from Fettle, adapted)

- **The board is the spec.** Where the app departs from a board, either the app changes or an
  amendment (`AMENDMENTS.md`, `A<n>`, with its reason) records the departure and the board is
  redrawn. A stream that thinks a board won't work raises a row with evidence; it never decides
  alone.
- **One cast.** Every board state is drawn on the data its named fixture produces: the same people,
  items, numbers and day. A data difference between a board and its route is then a defect worth a
  row.
- **The seed grows; the board never invents.** A designer who needs data the seed lacks adds it to
  the seed (a fixture stage, written through the app's own API), and the board draws what that
  produces. A seed change that moves drawn values redraws those boards in the same change.
- **Privacy.** The owner's data may shape the cast only as statistics (counts, band sizes, name
  lengths, the mix of types, the share of items with photos or notes). No row, name, note, place or
  photo is copied. The boards drawn on owner data are recast, and the owner-data copies stay
  gitignored and are retired.

## Phases

Each phase ends at an owner checkpoint. Agent roles are from `.claude/agents/`; designers run at
Opus xhigh (memory: design-pass-method), and everything mechanical runs on cheaper models.

### Phase 1: port the board machinery

Delivers, in this repo (tools in `tools/review-harness/` or beside it, rules in the
`multi-agent-build` skill as a new `boards.md`):

- **Manifest grammar and checker**: one entry per board state, with `board`, `step`, `route`,
  `viewport`, `theme`, `fixture`, `setup` (actions that reach the state) and `owner`
  (port `tools/board-manifest.ts`).
- **`board-shot.mjs`**: renders board states and the matching routes into pairs at the manifest's
  viewport, in both themes (port it with `dc-board.mjs`; our boards already load `support.js` and
  `DCLogic`).
- **Cast check**: flags any name, number or date a board draws that its fixture's route doesn't
  show, plus states with no fixture (port `cast-check.mjs`, with `cast-exempt.txt`).
- **Outline gate**: compares each board state's regions, headings and controls, in order, with the
  route's accessibility tree, treating data as patterns (port `tools/outline-gate.ts`).
- **One token source for boards**: generate a `board-tokens` module from `src/lib/motion.ts` and
  `globals.css`, and have the boards load it instead of their pasted constants. A check fails on
  any token a board declares that the source doesn't.
- **`AMENDMENTS.md`, a `board-editor` role** (a cheaper tier for redraws that don't change what a
  screen is) **and a Fidelity lens** in the build skill's verify round.

Agents: 2 `stream-builder`s (shooting and gates; tokens and skill docs) and 1 `reviewer`.
Acceptance: each tool's own tests, and a dry run on one board with a hand-written manifest entry.

### Phase 2: the cast (`bun run dev:fixture <name>`)

Delivers:

- **A synthetic cast shaped like the owner's data**: one main person plus friends, about 240
  bottles across the six types, about 190 ratings, two tier lists (one of 113 places with bands of
  11, 15, 42, 22 and 23), drink logs over a year, recipes, drafts and menu scans. Names and notes
  are realistic in length and in their long tail (long producer names, empty notes, missing
  vintages).
- **Photos for the cast** (the source is the owner's decision, Q1 below), loaded through the app's
  real upload path.
- **Named fixtures**, one per situation the boards draw: `full` (the default), `first-run`,
  `empty-cellar`, `drafts-waiting`, `limit-reached`, `friend-private` and so on, taken from the
  boards' state lists. Each one resets the worktree's database and builds its state through the
  GraphQL API as each user, as `demo-seed.ts` already does. The handful of writes the API lacks
  (place approval and so on) stay direct, as they are today.
- **A fixed clock**, so "this week" and "drink soon" stay put; the redesign boards pin a `TODAY`.
- **Snapshots**: the first apply of a fixture saves a template database, and later applies clone it
  (Fettle: about 1 s against 23 s; cellar already clones templates for tests).

This builds on `services/actors/scripts/demo-seed*.ts`, and the demo seed becomes the `full`
fixture's base. Agents: 2 `stream-builder`s (the corpus and its photos; the fixture runner and its
snapshots) and 1 `reviewer`. Acceptance: every fixture applies twice to the same state, the e2e
suite still passes on `full`, and the shape statistics match the targets above.

**Owner checkpoint:** the owner opens the app on `full` on their phone and says whether it feels
like their cellar.

### Phase 3: the manifest and the recast

- A `surveyor` drafts the manifest: all about 380 board states, each with a route, a setup, a
  fixture and a viewport. The `Old-*` boards are reference only and excluded. The coverage check
  lists any state with no fixture.
- **Recast**: replace each board's inline data with what its fixture produces. Fettle's rule is "a
  script first": generate a cast module from the fixtures and have the boards read from it, with a
  `sweeper` for the substitutions and a list of what needs judgement. A `board-editor` handles the
  states where the new data shows the design badly, and escalates to a `designer` (with one
  `design-critic` round) only where the data changes what the screen is.
- The cast check passes on every manifest step.

**Owner checkpoint:** the recast boards in the canvas. They'll look different because the data is
different, and the owner confirms the design still reads as the one they approved.

### Phase 4: reconcile (Fettle's re-baseline, across the whole app)

- **Pairs**: `board-shot.mjs` for every manifest step on `origin/main` with its fixture loaded,
  phone at 390×844 and desktop at 1440, both themes. That's on the order of 760 pairs; a `verifier`
  runs the shoot.
- **Triage per area**: one critic per area (8 areas, Opus) sorts each difference:
  - **(a) Board is stale**: the app found something better. Write an amendment and redraw the
    board.
  - **(b) App must change**: becomes a fix row.
  - **(c) Both are weak**: a design question for a designer round.
- **Lenses a still board can't show**, run at the same time, each with its own scope:
  - **Walk**: the top tasks from `JOBS.md` end to end, counting taps, on `full`.
  - **States**: empty, loading, error, offline and long text, each through its fixture.
  - **Parity**: the open "Gone" and "Harder to reach" rows in `PARITY-MAIN-BRANCH.md`.
  - **Accessibility**: contrast and target size, measured.
  - **Motion and feel on the owner's iPhone**: the owner does this one, with a short checklist,
    since haptics and PWA feel can't be measured headless.
- **The owner's gallery**: one private artifact with a board-and-app pair for every step, the
  critic's verdict on each, and the ledger. The owner rules the (a)/(b) calls they disagree with
  and answers the (c) questions.

### Phase 5: close the gap and keep it closed

- (b) rows become a `multi-agent-build` fix build, sized per the skill (about 9 rows a bucket).
- (a) rows become amendments plus `board-editor` redraws. (c) rows become a small design round,
  one screen per designer, starting from the current board and a shot of the app.
- From here on, every UI build includes: the cast check and outline gate in the pre-PR check for
  UI streams, a Fidelity lens in its verify round, and the gallery as the owner's acceptance. The
  boards stay the target the agents climb toward.

## Questions for the owner

1. **Photos for the cast.** Options:
   - Openly licensed bottle and label photos (Wikimedia Commons and similar), kept with an
     attribution file.
   - Generated images.
   - Photos the owner takes of their own bottles, which become the cast's and are committed as
     such.

   Recommended: openly licensed photos. They look real, which is what the design is judged on, and
   they're safe to commit.
2. **Recast style.** Should boards read their data from a generated cast module, so they always
   follow the seed, or keep inline data that's rewritten once? Recommended: the generated module.
   It is what keeps the cast check green as the seed grows.
3. **Scope of Phase 4.** All 40 boards at once, or the five screens the owner cares most about
   first (item page, cellar list, tier list, map, landing), then the rest?

## Sizing (agents, not dollars; measure with `node tools/agent-spend.ts` after each phase)

| Phase | Top tier | Cheaper |
|---|---|---|
| 1 Machinery | 0 | 2 stream-builders, 1 reviewer |
| 2 Cast | 0 | 2 stream-builders, 1 reviewer |
| 3 Manifest, recast | designers only on escalation | 1 surveyor, 1 sweeper, board-editors per area |
| 4 Reconcile | 8 area critics | 1 shoot verifier, walk/states/parity/a11y verifiers |
| 5 Fix | design round sized from (c) | fix build sized from (b) |

Phases 1 and 2 are independent and can run at the same time. Phase 3 needs both, and Phase 4
needs Phase 3.

## Sources

- Fettle: node-red-config `.claude/skills/release-build/SKILL.md` and `boards.md` (board is the
  spec, one cast, manifest, outline gate, Fidelity lens, owner's gallery, Phase 0 re-baseline);
  `infra/stacks/health/health-app/dev/fixtures.ts` (named fixtures and snapshots);
  `docs/history/2026-10-31-design-fidelity-tooling-research.md` (one token source, gesture specs,
  structural gates); `docs/history/2026-11-18-verify-stage-redesign.md` (what checking cost and
  what found defects).
- Here: `docs/design/2026-11/HANDOFF.md`, `BOARD-LIST.md` (data source per board row), `PARITY-MAIN-BRANCH.md`,
  `DECISIONS.md` row 17 (boards on the owner's data); the boards in the primary checkout's
  `.builds/redesign-2026-11/canvas/project/` (40 files, gitignored, hold owner data).
