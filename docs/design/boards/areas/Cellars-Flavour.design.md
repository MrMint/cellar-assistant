# Cellars-Flavour · design note (decisions round, part 2 · revised 2026-12-07)

The item page's new **Flavor** section: what the model reads the drink as, axis by axis. The board
draws the Cellars-Bottles item page scrolled to the section. Nothing else on that page changes, and
the Cellars-Bottles board itself is not edited. User-facing words are US spelling (`Flavor`); code
identifiers keep `flavour` (`FLAVOUR_*`, `flavourProfiles`, the board's file name).

## Where it sits

Your log → Seen at → **Flavor** → About. Flavor is a description of the drink, so it sits next to
About, after the person's own log. (Owner question 1 asks whether it belongs higher.)

## The section

- **Head:** `Flavor` (section head, 20/24 weight 300). On the right is the AI mark: the sparkle and
  `AI estimate`, or `Reading flavor` while the read is out. It is ink-2 and uses no colour.
- **A reading, not a list of controls.** The section is a tonal card with 32 px rows: no hairlines,
  no chevrons, no press state (RA-17 keeps the hairline row for things you tap).
- **One row per axis** of the item's type, in the lexicon's order. Each row is a grid of 96 px label,
  64 px meter and the level word.
  - The **meter** has four cells, and level *k* lights *k* of them. Level 0 lights none, so `No
    roast` shows four empty cells, and level 4 lights all four. Lit cells are filled ink-2. Unlit
    cells are hollow, with a 1 px ring in the glyph ink (3:1 on the card in both themes). The meter
    is not teal, because it is not an action, and not gold, because it is not the owner's verdict.
  - The **level word** is the lexicon's word for that level, and it is the reading: the meter only
    repeats it. The longest words fit on one line in the word column. `beer-long` draws the worst
    case: `Very highly carbonated` and `Mouth-puckering sour`, with four level-0 rows on the same
    drink.
- **Unknown axis** (the top level has p < 0.4, so the level is `null`): the row stays, with no cells
  and a dashed line where the meter would be, and `Not known` in ink-3. Every item of a type keeps
  the same shape, and a gap reads as a gap. About one axis in five is unknown on real items, so
  `partial` is the common case. The partial states null axes that a label would not settle: body and
  fizz on the IPA, acidity and oak on the Zinfandel.
- **No profile** (none generated yet), a **failed read**, or the **AI capability off**: the section
  is not drawn, and About follows Seen at. A missing estimate is not news on an item page.

## States

| Step | What it shows |
|---|---|
| `beer-full` | Pliny the Elder, all 7 beer axes known (roast and sourness at level 0: no cells lit) |
| `beer-partial` | Pliny, `Body` and `Fizz` unknown |
| `beer-none` | Pliny, no profile, so no section |
| `beer-loading` | `✦ Reading flavor` in the head. Each row keeps its real label (the lexicon knows them before the read), with one skeleton bar across meter and word. |
| `beer-long` | Boon Oude Geuze Mariage Parfait: the longest level words and four level-0 rows |
| `wine-full` | Ridge Lytton Springs, all 6 wine axes known |
| `wine-partial` | Ridge, `Acidity` and `Oak` unknown |
| `wine-none` | Ridge, no profile, so no section |

An error is drawn as `none`, because the section hides in both cases.

## Doors

| Tap | Goes to |
|---|---|
| A flavor row | Nothing. The rows are a reading, not controls. |
| `AI estimate` | Nothing in this round. (Owner question 2 asks whether a person can correct an estimate.) |
| Back (compact bar) | The list the item was opened from |
| Your log row | The item's log (unchanged, Cellars-Bottles) |
| Scan a menu | The camera in Menu mode (unchanged) |
| Edit details | The item edit form (unchanged) |

## Accessibility

| Control | Role | Name pattern | Announcement |
|---|---|---|---|
| Section | `region`, labelled by its head | `Flavor` | — |
| Rows | `list` of `listitem` | `<Axis>: <level word>` (no "n of 4": the word is the reading) | — |
| Unknown row | `listitem` | `<Axis>: not known` | — |
| Loading | `aria-busy="true"` on the list | `<Axis>` per row | `Reading flavor`, once, politely |

The Taste board's person rows use the same `list` / `listitem` roles.

## Data

- **Source:** `ItemFlavourProfileDto` (`packages/contracts`). Each axis has a level of 0–4 or
  `null`, read by the section's own query (plan L44). The page query does not wait for it.
- **Lexicon:** `packages/contracts/src/flavour.ts` on `claude/decisions-probes`, lexicon version 1.
  Axis names and level words are drawn verbatim. Beer: Bitterness, Sweetness, Body, Roast,
  Hoppiness, Sourness, Fizz. Wine: Sweetness, Acidity, Body, Tannin, Fruitiness, Oak.
- **The one value without a fixture:** the flavor **levels** are model output that the app
  computes. No fixture holds item profiles, so the levels drawn here are plausible values chosen
  for each drink. The item names, facts and log lines come from the `full` cast.

## Words

Visible words, not counting names or data: about 30 on full and partial, and about 20 on none. The
page ceiling is 60.

## Desktop (next round)

No separate board. On md+ the item page's two columns keep the same order, and Flavor goes in the
right column above About.

## Flags

- **Fixture gap, for tasteui's fixture work:** no fixture holds flavor profiles, so the partial and
  none states are drawn on the same items as full. The route shots of the Flavor states show the
  app as it ships, with no section yet.
- **Lexicon spelling:** sake's `Savouriness` / `savoury` words are British. The lexicon is final,
  and no board state draws sake yet, but RA-9 says the shipped words should be `Savoriness` /
  `savory`.
