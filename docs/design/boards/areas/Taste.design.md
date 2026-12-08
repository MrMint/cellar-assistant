# Taste · design note (decisions round, part 2 · revised 2026-12-07)

The taste profile page (`/taste-profile`), with its new **Your flavor** section. Before this round no
board drew the page. This board draws it as the app builds it today, plus the new section, with
four changes tasteui makes to the shipped page:

1. The cards are tonal, without the `border-edge` outlines the app draws today (the kit's "today,
   refined" amendment).
2. The Built from bars and the locked-archetype cells move from teal to ink-2. Teal means action, and
   a chart is not one.
3. Agree with friends draws one bar per friend instead of a wrapping grid of cells. The grid showed
   at most 16 cells, so 38 of 50 was drawn as 12 of 16.
4. The archetype's count line drops `· 6 kinds`, because the line under it already says `across 6
   types`. The right-hand captions are sentence case (`Styles`, `Rated`, `Within ½ star`).

User-facing words are US spelling (`Your flavor`, `flavor read`). Code identifiers keep `flavour`,
including the board's state names (`flavour-few` and the rest).

## What is primary

Your archetype, the one line that sums the person up. Your flavor comes second: it shows the
archetype's claim axis by axis.

## Blocks, top to bottom

1. **Your archetype**: title, `224 ratings`, and the line.
2. **Your flavor** (new), shown once the archetype has unlocked (10 ratings). Before that, the page
   asks for only one thing: the archetype's 10.
   - The head carries the AI mark (sparkle and `AI estimate`), but only while the selected type
     shows an estimate.
   - Below it, a strip with one segment per type the person has rated, in the kit's order (Beer ·
     Wine · Spirit · Coffee · Tea · Sake).
   - Then a panel. Its height holds the longest type (seven axes), so switching types never moves
     the page.
3. **Rated highest**: styles with the owner's gold stars. It is a reading, so it has 36 px rows and
   no hairlines.
4. **What it's built from**: rated counts by type with ink-2 bars. Each row opens Rankings for that
   type.
5. **Insights** and **Agree with friends**.

## Your flavor: a person leans, a drink has a level

- The panel opens with the line `Your 79 rated beers with a flavor read lean`, and the rows read on
  from it. The N is the person's rated items of that type that have a flavor read, and the line says
  so. It agrees with Built from: beer 79 of 79 and wine 61 of 65.
- Each row is a label, a **lean bar** and a word.
  - The bar is one hollow track with a centre tick. The fill runs from the centre toward the low or
    the high end, sized by the lean (−1 to 1). It is deliberately not the item's four cells, so a
    person never reads like a drink.
  - The word is the lexicon's level word nearest the mean, round((lean + 1) × 2). A mean over
    dozens of drinks sits near the centre, so most words are middle words, and the bar shows which
    way the person leans.

## The floor: 8 rated items of the type with a flavor read

A type below the floor keeps its segment, marked with a small dashed cell, which is the floor card's
own mark. Selecting it shows the floor card, which has no AI mark (it holds no estimate) and no
button. The floor has two causes, and each has its own words:

| Case | Drawn on | Card |
|---|---|---|
| Fewer than 8 rated | `flavour-rate`: test2, Spirit, 6 rated (Built from: Spirit 6) | 8 cells, 6 lit · `6 of 8 rated` · `Rate 2 more spirits to see your spirit lean` |
| 8 or more rated, fewer than 8 with a flavor read | `flavour-few`: test, Sake, 13 rated, 5 read (Built from: Sake 13) | 8 cells, 5 lit · `5 of your 13 sakes have a flavor read · 8 needed`. There is no "rate more": more ratings would not help. |

## States

| Step | Setup | What it shows |
|---|---|---|
| `today` | `ai off` | The page with the AI capability off: archetype, Rated highest, Built from. Your flavor is not drawn. |
| `more` | scroll to the end | Built from, Insights, Agree with friends. The last row sits above the tab bar. |
| `more-pressed` | press | The `Compare with Test Two` row pressed (raised fill, edge to edge) |
| `flavour` | — | Default. Beer selected, 7 axes |
| `flavour-wine` | tap Wine | Wine selected, 6 axes, 61 of 65 with a read |
| `flavour-few` | tap Sake | Rated enough, read too few |
| `flavour-rate` | test2, tap Spirit | Rated too few |
| `empty` | `first-run` | Locked archetype (`Rate 10 drinks to see yours`, 0 of 10, `Find drinks`) and friends empty (`Add friend`). Your flavor is hidden. |
| `loading` | — | Skeleton blocks (board only: no setup verb holds the query) |
| `error` | — | `Couldn't load your taste profile` · `Try again` (board only, for the same reason) |

## Doors

| Tap | Goes to |
|---|---|
| A type segment | Switches the panel in place, with a `tick` haptic. The route does not change. |
| A flavor row | Nothing (a reading) |
| A rated-highest row | Nothing (as today) |
| A built-from row | `/rankings`, that type only (as today) |
| Insights | `/tier-lists` (as today) |
| A friend row | `/users/<id>#compare` (as today) |
| `Find drinks` (empty) | `/search` (as today) |
| `Add friend` (empty) | `/friends` (as today) |
| `Try again` (error) | Refetches the profile |
| Back | Me |

## Accessibility

| Control | Role | Name pattern | Announcement |
|---|---|---|---|
| Type strip | `tablist` | `Flavor by type` | — |
| Type segment | `tab`, `aria-selected` | `<Type>`; a type below the floor adds the description `Not enough yet` | the panel's first line, politely |
| Panel | `tabpanel` | `<Type> flavor` | — |
| Lean rows | `list` of `listitem` (as on the item page) | `<Axis>: leans <word>` | — |
| Floor card line | `status` | the line as written | — |
| Friend row | `link` | `Compare with <name>, you agree on <agreed> of <shared>` | — |
| Built-from row | `link` | `<Type>, <n> rated, see them ranked` | — |

## Data

- **Source:** `PersonFlavourProfileDto.byType[{ type, axes[{ axis, lean −1..1 }], items }]`, exposed
  in GraphQL as `TypeFlavourLean { type, items, axes[FlavourLean { axis, label, low, high, lean }] }`.
  The floor needs the rated count per type next to `items` (the cast's typeCounts gives it), so that
  the two floor cases can be told apart.
- **Lexicon:** `packages/contracts/src/flavour.ts` on `claude/decisions-probes`, lexicon version 1,
  drawn verbatim.
- **Computed from the `full` cast with the app's own functions** (`archetypeOf`, `fallbackLine`,
  `typeCounts`, `agreementOf`, over the cast's rows dump of 2026-12-02).
  - test: `Cross-cellar explorer`, 224 ratings; Beer 79, Wine 65, Spirit 35, Coffee 18, Tea 14,
    Sake 13; friends Test Two 38 of 50, Maya Chen 35 of 37, Omar Haddad 16 of 32.
  - test2: `Cross-cellar explorer`, 50 ratings; Beer 23, Wine 14, Spirit 6, Coffee 5, Tea 2.
- **The one set of values without a fixture:** the **leans** and the **counts with a flavor read**.
  The app computes them from item profiles that no fixture holds yet. The counts are capped by the
  rated counts above, and the leans sit near the centre, as means do.

## Amendment candidates (for AMENDMENTS.md, lead's call)

- **Charts are not actions.** Where the kit's Chart pilot says "one hue (act)", the teal rule wins:
  chart marks are ink-2. That applies here to Built from, the locked-archetype cells and the
  agreement bars.

## Words

Visible words, not counting names or data: about 40 on `flavour`, about 35 on the floor states,
about 25 on `empty`, and 9 on `error`. The page ceiling is 60.

## Desktop (next round)

On md+ the page goes to two columns. The archetype goes in the left column with **Your flavor** under
it (the strip becomes a vertical list of types beside the panel). Rated highest, Built from, Insights
and Friends go in the right column. That needs a board in the desktop round; this one draws 390
only.

## Flags

- **Fixture gap, for tasteui's fixture work:** no stored profiles, so the flavor states are drawn,
  not shot. The live route has no Your flavor section yet.
- `loading` and `error` have no route: no setup verb can hold or fail the profile query.
