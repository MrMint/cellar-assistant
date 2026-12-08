# Cellars-Flavour · design note (decisions round, part 2 · 2026-12-07)

The item page's new **Flavour** section: what the model reads the drink as, axis by axis. The board
draws the Cellars-Bottles item page scrolled to the section. Nothing else on that page changes, and
the Cellars-Bottles board itself is not edited.

## Where it sits

Your log → Seen at → **Flavour** → About. Flavour is a description of the drink, so it sits next to
About, after the person's own log. (Owner question 1 asks whether it belongs higher.)

## The section

- **Head:** `Flavour` (section head, 20/24 weight 300). On the right is the AI mark: the sparkle and
  `AI estimate`, in ink-2. Like every AI mark, it uses no colour.
- **One row per axis** of the item's type, in the lexicon's order. Each row is a grid of 92 px label,
  meter and 132 px level word.
  - The **meter** has five cells and lights cells 0..level. Lit cells are ink-2 and unlit cells are
    `sel`. It is not teal, because the meter is not an action. It is not gold, because the reading
    is not the owner's verdict.
  - The **level word** is the lexicon's word for that level (for example `Very hoppy` or `Dry`).
    The word says the reading, so colour is never needed to read it.
- **Unknown axis** (the top level has p < 0.4, so the level is `null`): the row stays, with dashed
  empty cells and `Not known` in ink-3. Every item of a type therefore has the same shape, and a
  gap reads as a gap, not a missing feature. On real items about one axis in five is unknown, so
  `partial` is the common case, not the edge case.
- **No profile** (none generated yet), a **failed read**, or the **AI capability off**: the section
  is not drawn. About follows Seen at directly. A missing estimate is not news on an item page.

## States

| Step | What it shows |
|---|---|
| `beer-full` | Pliny the Elder, all 7 beer axes known |
| `beer-partial` | Pliny, `Roast` and `Fizz` unknown |
| `beer-none` | Pliny, no profile, so no section |
| `beer-loading` | skeleton meters under the real axis labels (the labels come from the lexicon, so they are known before the read) |
| `wine-full` | Ridge Lytton Springs, all 6 wine axes known |
| `wine-partial` | Ridge, `Tannin` and `Oak` unknown |
| `wine-none` | Ridge, no profile, so no section |

Error is drawn as `none`, because the section hides in both cases.

## Doors

| Tap | Goes to |
|---|---|
| A flavour row | Nothing. The rows are a reading, not controls, so there is no press state. |
| `AI estimate` | Nothing in this round. (Owner question 2 asks whether a person can correct an estimate.) |
| Back (compact bar) | The list the item was opened from |
| Your log row | The item's log sheet (unchanged, Cellars-Bottles) |
| Scan a menu | The camera in Menu mode (unchanged) |
| Edit details | The item edit form (unchanged) |

## Accessibility

| Control | Role | Name pattern | Announcement |
|---|---|---|---|
| Section | `region` with `aria-labelledby` the head | `Flavour, AI estimate` | — |
| Flavour row | `img` (the meter) within a `listitem` | `<Axis>: <level word>, <level+1> of 5` | — |
| Unknown row | `listitem` | `<Axis>: not known` | — |
| Loading | `aria-busy="true"` on the section | — | `Loading flavour` once, politely |

## Data

- **Source:** `ItemFlavourProfileDto` (`packages/contracts`). Each axis has a level of 0–4 or
  `null`, read by the section's own query (plan L44). The page query does not wait for it.
- **Lexicon:** `packages/contracts/src/flavour.ts` on `claude/decisions-probes`, lexicon version 1.
  Beer: Bitterness, Sweetness, Body, Roast, Hoppiness, Sourness, Fizz. Wine: Sweetness, Acidity,
  Body, Tannin, Fruitiness, Oak. The axis names and level words are drawn verbatim.
- **The one value without a fixture:** the flavour **levels** are model output that the app
  computes. No fixture holds item profiles, so the levels drawn here are plausible values chosen
  for each drink (Pliny bitterness 3, hoppiness 4, roast 0; Ridge sweetness 1, fruitiness 4). The
  item names, facts and log lines come from the `full` cast.

## Words

Visible words on the page, not counting names or data: about 30 for full and partial, and about 20
for none. The page ceiling is 60.

## Desktop (next round)

No separate board. On md+ the item page's two columns keep the same order, and Flavour goes in the
right column above About.

## Flags

- Partial and none are drawn on the same two items as full, because no fixture holds profiles. The
  cast needs an item with a stored profile (and one with nulls) before these steps can be shot
  against a route.
- No route shots: the local stack was down. Only the board side has been rendered.
