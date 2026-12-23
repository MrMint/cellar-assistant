# @cellar-assistant/board-harness

The design boards are the spec. This package renders every board state and the live screen that
should match it, from one manifest, and puts the two side by side. It is ported to TypeScript from
Fettle's `tools/review-harness/` and `tools/board-manifest.ts` (node-red-config); each ported file
names its Fettle source in its first line.

It runs as TypeScript source under Node 26 (`.nvmrc`), with no build step. Playwright is pinned to
1.65.2. Don't run `playwright install` at another version, because the browser cache is shared by
every worktree.

## The manifest

The manifest lives at `docs/design/boards/manifest.json` and must hold no owner data. It is a list
of steps:

```json
{
  "steps": [
    {
      "board": "Cellar",
      "step": "Empty",
      "route": "/cellars/{cellar:me/Garage}",
      "viewport": "phone",
      "fixture": "empty-cellar",
      "setup": ["tap ~Add a bottle", "until Scan the label"],
      "user": "me"
    }
  ]
}
```

| field | meaning |
| --- | --- |
| `board` | the board's file stem (`Cellar` for `Cellar.dc.html`, found anywhere under the boards dir) |
| `step` | a value of the board's state enum: the first of `start` / `show` / `state`, or the entry's `prop` |
| `route` | the live path, or `null` for a board-only step. Placeholders: `{item:}` `{cellar:<owner>/<name>}` `{tierList:}` `{place:}` `{recipe:}` `{user:<key>}` `{scan:latest}` |
| `why` | with `route: null` only: what keeps any route from showing the step |
| `viewport` | `phone` or `desktop`. It must agree with the board's frame: a `$preview` width of 900 or more is desktop |
| `theme` | `dark` or `light` to shoot one theme only. The default is every theme the board's `theme` enum draws |
| `props` | other board props to set. Unset props stay at their defaults, and `props.width` overrides the frame width |
| `fixture` | a name from `bun run dev:fixture --list`, required on every step |
| `user` | who signs in. The default is `me`, or `test` on a fixture without `me` |
| `signedOut` | `true` to shoot with no session (a shared link a stranger opens). Takes no `user` |
| `setup` | actions run on the route before the shot (below) |
| `writes` | `true` when the setup is meant to write. An unmarked write fails the run |
| `frame` | `"full"` to grow a phone frame to an open sheet's height |
| `owner` | a stream id, for `--owner` |

Setup verbs: `tap <name>`, `hold <name>`, `fill <label> = <text>`, `select <label> = <option>`,
`down <name>` (a hold that is never released, for a pressed state), `press <key>`, `scroll <text>`, `wait <ms>`, `until <text>`, `goto <path>`, `motion reduce`,
`offline`, `camera <mode>`, `geolocation deny`, `ai off`, `ai scenario <name>`, `api hold`, `api fail`, `network offline`, `storage`, `cookie` and `choose <file>` (a file of `assets/`, as if picked in the phone's file chooser: `cellar-200.csv` is the import's). `offline` drops the next GraphQL
mutation. A name is exact, `~contains`, `/regex/`, or any of those with a `role:` prefix. A miss
names the closest name on the page.

With no `camera` setup, the page has a camera (L72): every browser board-shot launches runs
Chromium's fake media-stream device on `assets/fake-camera.y4m` (a generated still: a grey field,
a dark bottle, a pale label; never a photo), and every route context is granted `camera`. So `/add`
shows a live feed and a shutter tap captures that still. `src/fake-camera.ts` holds the flags and
the generator; `node src/fake-camera.ts --write` regenerates the file, and the suite fails while
the two differ.

The stub verbs (`src/stubs.ts`) install before the page's own scripts and reload the page, since
the app reads them at mount. Put them first in a setup, before the tap that opens the camera:

| verb | what the page sees |
| --- | --- |
| `camera denied` | `getUserMedia` rejects `NotAllowedError`; `permissions.query({name: "camera"})` is `denied` |
| `camera notfound` | `getUserMedia` rejects `NotFoundError`; `enumerateDevices` lists no camera |
| `camera notreadable` | `getUserMedia` rejects `NotReadableError` (another app holds the camera) |
| `camera fake` | `getUserMedia` resolves a canvas stream (a grey frame with a bottle's outline) |
| `geolocation deny` | `getCurrentPosition` / `watchPosition` fail `PERMISSION_DENIED`; the permission reads `denied` |
| `ai off` | every `/api/graphql` answer carrying `aiCapabilities` has each flag false: the app's AI-off state (`lib/ai/capabilities.ts`). A server-rendered page that reads capabilities on the server is not reached |
| `ai scenario <name>` | no stub: the stack's scripted AI provider (`AI_PROVIDER=fixture`, L74) answers from scenario `<name>` of `services/actors/src/lib/ai/fixture-answers.json` from here on (`sure`, `add-new`, `needs-you`, `ask-kind`, `bad-photo`, `queue`, …). With no decider key the same scenario also scripts the decision seams (`fixture-decider.ts`), so photo routing, the duplicate check and flavour profiles are on: `route-label` (LABEL, wine, then the sure Norton read), `route-menu` (MENU, then the three-line menu), `route-recipe` (RECIPE; nothing read from it), `route-other` (OTHER, so the client asks), `is-this` (the Los Arcos read, one non-exact candidate, Reposado, at p 0.93), `which-one` (the same read, Blanco 0.55 before Reposado 0.35, neither sure) and `flavour-profile` (successive items profile bold, light, middling). Every step starts with no scenario, so a read without one answers "nothing here" and a decision abstains. Needs the lane booted with `AI_PROVIDER=fixture bun run dev:bootstrap`; put it before the shutter tap |
| `api hold` | every GraphQL query the page sends waits unanswered: its loading state. Mutations pass. The page reloads, so put it before any tap or `choose` |
| `api fail` | every GraphQL query the page sends answers 503: its error state. Mutations pass |
| `network offline` | the browser goes offline where it stands (no reload): the offline banner and offline sheets. End such a setup on anything but `wait`/`until`, which reload per theme |
| `storage <key> = <value>` | `localStorage[key]` is `value` (placeholders filled), then the page reloads: what the app keeps per browser, like Home's last cellar (`ca-where-last-cellar`, H5-82) |
| `cookie <name> = <value>` | a cookie on the app's origin (placeholders filled), then the page reloads: e.g. `user_location = <lat>,<lng>`, the position the map saved, so Home is at a place |

`api` reaches only what the browser fetches: a page the server renders with its data already
holds it, and its state step stays `route: null` (board only) until the page fetches in the
browser.

```json
{ "board": "Capture-Camera", "step": "busy", "route": "/add", "viewport": "phone",
  "fixture": "full", "setup": ["camera notreadable", "tap Turn on the camera"] }
```

**The fixture clock (MC-clock).** Beside `steps`, `fixtureClock` is a local ISO date-time; it
defaults to `2026-12-02T18:00:00`, the boards' day. `routes` sets the `ca-fixture-now` cookie on
every context (the client's `src/lib/clock.ts` reads it outside production) and freezes the
browser's `Date` at that instant with Playwright's `clock.setFixedTime` (timers still run). The
fixture side is `bun run dev:fixture`, which seeds with `CELLAR_FIXTURE_TODAY` set to the boards'
day by default, so the database and the browser agree on "today".

## Commands

From the package, or as the `board-shot` bin:

```bash
# Parse and check the manifest against the boards and the fixture list. Every problem carries its entry's index.
node src/board-shot.ts check  --manifest docs/design/boards/manifest.json --boards <boards dir> [--fixtures list.json]

# Render each board step in each theme into frames/, with its outline and text.
node src/board-shot.ts boards --manifest … --boards <dir> [--out .review/boards] [--board PREFIX] [--owner ID] [--scale 1|2] [--fresh]

# Shoot each step's live route into routes/: apply the fixture, sign in, fill placeholders, run the setup.
node src/board-shot.ts routes --manifest … [--base-url URL] [--no-fixture [--cast cast.json]]

# Write pairs/<code>.<slug>.png: board beside route, a row per theme.
node src/board-shot.ts pairs [--out .review/boards]
```

- **Output** (MC-shot-out) goes under `--out`, which defaults to `<worktree>/.review/boards`:
  - `frames/<code>.<slug>.<theme>.png`, plus `.outline.json` and `.text.txt` per step
  - `routes/` named the same way
  - `pairs/<code>.<slug>.png`
  - `report.json`

  `<code>` is the board's full file stem.
- **Boards** are served from the boards dir exactly as given, so a board's `./support.js` beside it
  loads. Each state is rendered without the canvas runtime: `<x-dc>` markup is filled from the
  board's own `DCLogic` script, one state and theme at a time, inside the frame `$preview` gives.
- **Fixtures.** `routes` runs `bun run dev:fixture <name>` once per fixture group, and again after a
  step wrote. It exports the cast with `bun run dev:fixture --export-cast` and resolves placeholders
  from it. `--no-fixture` uses the database as it stands, with `--cast <file>` for placeholders.
- **Sign-in** is as `packages/e2e/global-setup.ts` does it: a POST to `/api/auth/sign-in/email`
  with an `origin` header. The session is kept under `.review/board-harness/`.
- **Base URL.** The default is this worktree's web port (`bun run dev:env`'s `WEB_PORT`). With
  nothing listening there, `routes` stops and tells you to start the client with
  `bun run dev:client`, or ask the owner to run `bun run dev`. A fixture run against the shared
  client on `:3003` is refused. The harness never starts a `next` process.
- **Themes.** A route is loaded once, shot in light, switched to the dark scheme and shot again. A
  setup ending on `wait` or `until` gets one load per theme.
- **Cache.** Board frames are cached under `.review/shot-cache`, or `$BOARD_SHOT_CACHE`, keyed on
  the board file, step, theme, props, scale and harness source. `--fresh` ignores the cache. Route
  shots are never cached, because they depend on fixture state.

## QA checks

`qa` runs three headless checks over the app's routes for a verify round, ported from Fettle's
`a11y.mjs`, `vitals.mjs` and `motion.mjs --assert-sheet`. Each route in `qa-routes.json` (grammar in
`src/qa-routes.ts`) runs at phone 390×844 (touch) and desk 1280×800, in dark and light, signed in as
its user or `anon`.

```bash
cd packages/board-harness
node src/qa.ts a11y   [--tabs N]
node src/qa.ts sheet
node src/qa.ts vitals [--budget FILE] [--strict] [--runs N] [--no-throttle] [--after-ms MS]
# common: --routes FILE --route NAME[,…] --base-url URL --as USER --cast FILE
#         --only phone|desk --theme dark|light --out DIR      (`--help` on each)
node src/qa.ts a11y --base-url http://localhost:3003 --route home,cellars --only phone
```

- **a11y:** axe-core 4.14.1 (WCAG 2.0 and 2.1 A and AA, plus 2.2 AA). It also runs a Tab walk.
  A stop fails as `focus-not-painted` when the focused node paints the same as at rest: its
  outline, box-shadow, background and border, and those of its `::before` and `::after` (a
  stretched link's ring), read after the motion settles, and its three nearest ancestors paint the
  same with focus on and off (a `:focus-within` wrapper's ring). `:focus-visible` matching is not
  enough. `focus-lost` is a stop on `<body>` that is not the browser's wrap (between the last
  tabbable and the first). On phone, `touch-target` is a control whose hit area is under 44×44:
  the control and every label that activates it, probed from the middle of the area it hits, so a
  stretched `::after` covering a row counts. Chrome from elsewhere drawn over it (a tab bar, a
  sheet at its peek) is looked through. axe's `label-content-name-mismatch` is dropped where the
  name holds all the text that is not `aria-hidden`.
- **A route the app redirects** (`/discoveries`, `/needs-details`, `/brands`) is a note naming its
  target, once, and is not checked again as that target.
- **sheet:** for each `sheets` opener on a route (an opener may be a list; the first the page shows
  is tapped, for a control whose label follows state), the dialog must arrive and its entrance settle
  within 600 ms (vaul's 500 ms settle plus slack). Focus must move inside, Tab and Shift+Tab must
  stay inside, Escape must close it, and focus must return to the opener.
- **vitals:** a cold load per route and viewport, in one theme. It reads TTFB, FCP, LCP, CLS,
  long tasks and TBT, and each `taps` entry timed to its next paint (a tap with `only` at that
  viewport alone). Phone runs at CPU ×4 on Fast
  4G. Each figure is judged against `vitals-budget.json`. A route with no budget is listed, and
  fails only with `--strict`.

The base URL defaults to this worktree's web port. With nothing listening, the run stops and names
`bun run dev:client` and the shared lane's :3003. `qa` never starts a `next` process and applies no
fixture. It aborts every GraphQL mutation, so it is safe against :3003. Routes with id placeholders
need `--cast` (`bun run dev:fixture <name> --export-cast FILE`) and `--as me`. Without a cast they
are skipped, and the report says why.

Output goes under `--out` (default `<worktree>/.review/qa/<tool>/`): `report.json` and `report.md`.
Each row reads `severity · route · viewport · theme · rule · what · selector`. When the same node
fails the same rule at several viewports or themes, those findings fold into one row, at the worst
severity. Screenshots, in `shots/`, are taken for failing rows only. The run exits 1 on any blocker
or major row, 2 on bad usage, and 3 when nothing is listening.

The theme a row names is the one the page showed. An account's Appearance setting outranks the
emulated scheme, and the report notes when it did.

### What Playwright cannot show

- **Real Mobile Safari.** This is Chromium with touch emulation: no iOS keyboard, rubber-band,
  safe-area insets, standalone display mode or haptics. Use the iOS Simulator for those.
- **Tab on WebKit** skips links unless Safari's "press Tab to highlight each item" is on, so the
  walk is Chromium's.
- **A ring drawn further than three ancestors up, or by a sibling,** reads as `focus-not-painted`.
  Check the row's shot before filing it.
- **Screen readers.** axe checks names and roles, not what VoiceOver or TalkBack says.
- **Field numbers.** Vitals are lab numbers from one machine. A dev server measures the compiler,
  so judge `bun run dev:client` or the shared lane's image.
- **200% zoom and text spacing** (WCAG 1.4.4 and 1.4.12) are not automated.

## Dropped from Fettle

These pieces of Fettle's harness are not ported:

- **spec-lanes:** Fettle's per-spec stack lanes. Here the run uses this worktree's own client.
- **prod.mjs:** the production-build lane.
- **vclock:** the virtual clock. The `clock` verb is an error.
- **run-slot chunking:** splitting a run across slots.
- **`.next` clearing and the dev-server restart:** the harness never touches a `next` process (L9).
- **The health verbs:** `record`, `clock`, `device`, `fault`, `share`, and the `gestures` field.
  Each one is a check error that names itself.
- **From a11y.mjs:** the `ariaSnapshot` dumps, and the forced-colours, greyscale and
  more-contrast captures. Also `--dialog`/`--confirm`, which presses a Confirm and undoes the write
  (qa is read-only; `qa sheet` covers the focus half), and the per-stop crop shots.
- **From motion.mjs:** everything but the `--assert-sheet` arrival. That includes the gesture
  scripts, the video and contact sheets, the CDP trace and the reduced-motion travel check.
- **From vitals.mjs:** `--warm`, JS bytes, WebKit runs, and the production-build gate (prod.mjs).
- **hold-loading.mjs:** the held-stream skeleton captures. It intercepts and cuts the document
  stream, which is not cheap to port.

## Tests

```bash
bun run --filter @cellar-assistant/board-harness test   # node --test, Node 26
```

Route tests run against a static page the test serves itself. Board tests use the synthetic boards
in `test-fixtures/`, never the owner's.
