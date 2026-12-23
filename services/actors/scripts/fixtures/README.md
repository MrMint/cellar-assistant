# Fixtures: `bun run dev:fixture`

`bun run dev:fixture <name>` puts **this worktree's** stack (the per-worktree lane,
`bun run dev:bootstrap`) into a named, repeatable data state. After the first apply of a name it
takes seconds.

```bash
bun run dev:fixture --list                 # every fixture with its one line
bun run dev:fixture --list --json          # [{ name, line, users }], for tools
bun run dev:fixture full                   # apply (snapshot if there is one)
bun run dev:fixture full --rebuild         # apply from scratch, ignoring snapshots
bun run dev:fixture demo --export-cast cast.json   # and write what the app shows
CELLAR_FIXTURE_TODAY=2026-11-30 bun run dev:fixture full
CELLAR_FIXTURE_SNAPSHOTS=0 bun run dev:fixture full   # neither read nor write snapshots
```

It **replaces this stack's database**, sessions included: sign in again afterwards. It never
touches the shared `cellar-stack` lane.

## Fixtures

| Name | What it is |
|---|---|
| `first-run` | `dev:seed` alone: the `test` and `test2` accounts (no starter cellar yet, H-6) |
| `demo` | exactly what `dev:seed:demo` makes today |
| `full` | `demo` plus `scale` plus `recast` (an empty brand and list, closed, rejected and addressless places, a waiting and a failed menu scan), and the boards' cast: the six stand-in label photos, item descriptions, two To finish drafts, a failed label read, a read that named no kind and a Which one? read (H5C-tofinish-3), and makers linked to three of the viewer's places; 5B's: review notes rewritten as plain strings the client reads (the demo seed writes `{ text }`), a photo on each of the top four places of "Every place I've been, ranked" (LST-49), and the failed menu scan at Hollow Oak Brewing, apart from the waiting one at Lakeside Tap House (H-46), seven public place lists by Lena and Theo (not friends) so /tier-lists has Discover and its Show more (H5-70), and READY insights on "Every place I've been, ranked" so the panel shows without an AI call (H5-74). The demo seed's "Whiskey Sour" and "Rye Whiskey Highball" give `/search?q=whiskey` a Recipes section: without embeddings, recipe search matches names only (H5-54) |
| `empty-cellar` | `full` plus one named empty cellar |
| `ridge-sealed` | `full` with Ridge's opened bottle sealed again: Ridge has no open bottle, so it offers `Open one` (Cellars-Bottles open-bottle) |
| `ridge-empty` | `full` with Ridge's opened bottle at 0%: the bottle block asks "Finished it?" (Cellars-Bottles finish-ask) |
| `home-no-friends` | `full` with every friendship and friend request removed: Home's "No friends" state (A37) |
| `friends-quiet` | `first-run` with `test` and `test2` friends and nothing logged: an empty friends feed (A39) |
| `drafts-waiting` | `first-run` plus saved drafts and one item that needs details |
| `two-cellars-empty` | `first-run` with two named cellars and no bottle: All bottles' `empty` |
| `to-finish-many` | `test` with 240 drafts of the cast's drinks: 171 ready, 24 with several matches, 22 with no year, 8 whose name to check, 6 with no kind, 6 with no name, 3 with no cellar (`corpus/many.ts` `MANY_COUNTS`, held by `many.test.ts`) |
| `to-finish-none-ready` | the same without the 171 ready ones |
| `import-many` | the catalog and cellar that `packages/board-harness/assets/cellar-200.csv` reads against: 200 rows, some new, some already owned, some not ready (`IMPORT_COUNTS`). The file is generated: `node corpus/many-csv.ts`; a board step picks it with `choose cellar-200.csv` |
| `batch-running`, `batch-stopped`, `batch-part-failed`, `batch-done` | `to-finish-many` after Add all, as a later visit finds it: 311 of 402 bottles in and still going (it stays there: nothing runs it), stopped at 248, over with 55 failed, or all in with four poured since. What went in did so through the API, so Undo, Add the other 154 and Try again work. It began at 3:12 PM on the fixture's day, and its Undo never runs out |
| `batch-import-part` | `import-many` after its file's import: 214 of 321 bottles in, 107 failed |
| `cellars-at-places` | `full` with Lake House Fridge at a place of its own (43.0921,-89.4631) and Home Cellar at one about 10 m from Copper Still Cocktail Room (43.0762,-89.3849). The other places the add boards need are on `full` already: Lakeside Tap House, saved with no cellar near (43.0731,-89.391), and Lantern Row Cocktail Bar, somebody else's (43.0749,-89.3816). Drink tonight picks by the server's clock, so the canning dates of Lake House Fridge's beers count back from the day it is applied, and are renewed each time its snapshot is restored (`lib/closing.ts`) |
| `tonight-skips`, `tonight-one`, `tonight-all-skipped` | `cellars-at-places` with all but two, or all but one, of Lake House Fridge's drinks skipped for Drink tonight, or every cellar's drinks skipped (a cellar with none left shows the other cellars' picks) |
| `tonight-nothing` | `test` with bottles in Home Cellar, none of which Drink tonight may pick |

The registry is `registry.ts`. A fixture is `dev:seed`, then its `base` fixture's runs, then its
own; each run is a stage, `stages/<stage>.ts`, spawned as `node stages/<stage>.ts [args]` (the
contract is in `types.ts`).

## What an apply does

1. Stops this stack's dapr apps. Infra stays up. The apps always stop: actors cache aggregates for
   up to `ACTOR_IDLE_TIMEOUT` and hold pool connections, so a database swapped under them would be
   served stale.
2. **First apply of a key:** resets the database with `packages/db/baseline/build.sh` and
   `db:migrate` (never `db:clone`, which copies another stack's data); starts the apps and waits;
   `dev:seed`; the fixture's stages in order; waits (bounded, `CELLAR_FIXTURE_OUTBOX_TIMEOUT`
   seconds, default 180) until no outbox job **the stages enqueued** is due or delivering (see
   "The outbox" below). Then, apps stopped, it saves
   the database as a template database `cellar_fx_<key>` in this stack's Postgres and copies the
   objects the `files` rows name, with the stack's MinIO credentials, to
   `.stack/fixture-snapshots/<key>/`, and starts the apps again.
   On `cellars-at-places` this took 182 s (measured 2026-12-22): 126 s of it is `demo-seed.ts`
   making its items one at a time and waiting for the outbox after each. A stage that makes many
   things waits once, at the end, as `scale.ts` does (that took it from 64 s to 12 s).
3. **Later apply of the same key:** recreates the database from the template, puts the objects
   back, starts the apps and waits.
4. With `--export-cast <path>`, writes the cast (below).

It prints each part and how long it took.

## The outbox

Before the stages run, the apply notes the newest outbox `seq`; it then waits only on jobs after
it, the ones the stages enqueued. Jobs from before (dev:seed's) are not waited on. A job that
fails and is rescheduled for later does not hold the wait either. Afterwards it prints a `WARN`
naming every job still retrying or dead, which the fixture (and its snapshot) holds unfinished.

Sign-up enqueues `CellarActor.createStarter` for the id better-auth minted; `seed.ts` then moves
the account to its fixed id (`seed-accounts.ts`), and moves the job with it, so `dev:seed` ends
with both accounts' starter cellars made (it waits for them). Before that fix (hand-off H-6) the
job failed its foreign key on every retry and every apply printed a `WARN` for it. Jobs that
need the AI provider (vectors, insights, place review) retry when no provider is running.

## The snapshot key

A hash of: the fixture name, `CELLAR_FIXTURE_TODAY`, every file under this folder (tests and this
README aside), `scripts/demo-seed*.ts`, `scripts/seed.ts`, `scripts/seed-accounts.ts`, `scripts/reference-data.json`, and the
migration ledger head (the newest migration in `packages/db/migrations`).

**Limit:** `services/actors/src` is not in the key. If you change how the app writes (an actor's
defaults, a trigger, a projection), a snapshot taken before still restores the old data. Apply
with `--rebuild` after such a change.

A snapshot needs both halves: the template database and the folder. A `dev:down --volumes` drops
the template, and the next apply rebuilds.

## Today

Every stage runs with `CELLAR_FIXTURE_TODAY` (ISO date, refused when later than today) and writes
dates relative to it: `demo-seed.ts` counts back from its noon (UTC), and `settleDates` settles
ratings and lists into the days before it. `bun run dev:fixture` defaults it to **2026-12-02, the
boards' day** (`scripts/stack/stack.sh`), the same day `board-shot routes` freezes the browser
clock on (the manifest's `fixtureClock`) and sets the client's `ca-fixture-now` cookie for
(`services/client/src/lib/clock.ts`). `node run.ts` run directly still defaults to the local date. A snapshot is reused only on the same today,
since the key holds it.

## The cast (`--export-cast`)

JSON in the MC-cast shape: `{ fixture, today, users, cellars, items, ratings, tierLists, places,
recipes, counts }`, read back through the GraphQL API as each fixture user, so it is what the app
shows them, not what a stage meant to write. `owner` and `user` fields carry the fixture user's
key (`me`, `test`, …). `cellars[].bottleCount` is `Cellar.itemCount`, the bottles still in the cellar (finished ones excluded, CEL-18). A wine whose vintage is answered non-vintage carries `nv: true` and no `vintage` (H-54). Scans carry their `status` (`pending`, `failed`, `completed`, …), so a
board of one scan state can pick its scan; `recast`'s scan ids are also stable across applies
(hashed from `scan:waiting` and `scan:failed`). Items are those in the users' cellars and tier lists; ratings are each
user's own review score on those items (the API has no "my reviews" list); places are the users'
place interactions.

## Tests

- `registry.test.ts`: the registry composes, and importing every stage's info makes no network
  call, spawns nothing and opens no database.
- `snapshot.test.ts`: the key changes with a corpus file, TODAY and the ledger head, and not
  with tests or this README.
- `live.test.ts`: applies each fixture twice with `--rebuild` and compares the casts with ids
  mapped to names. It resets this worktree's database, so it runs only under
  `CELLAR_FIXTURE_LIVE_TEST=1` (`CELLAR_FIXTURE_LIVE_ONLY=first-run,demo` narrows it):

  ```bash
  cd services/actors && CELLAR_FIXTURE_LIVE_TEST=1 bun run --bun vitest run scripts/fixtures/live.test.ts
  ```
