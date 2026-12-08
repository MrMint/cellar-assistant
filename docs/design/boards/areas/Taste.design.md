# Taste · design note (decisions round, part 2 · 2026-12-07)

The taste profile page (`/taste-profile`), redrawn with its new **Your flavour** section. Before this
round no board drew the page. This board draws it as the app builds it today, plus the new section,
with the containers tonal per the kit's "today, refined" amendment. The app's current `border-edge`
outlines are not drawn.

## What is primary

Your archetype, the one line that sums the person up. Your flavour comes second: it is where the
archetype's claim is shown axis by axis.

## Blocks, top to bottom

1. **Your archetype**: title, `224 ratings · 6 kinds`, and the line.
2. **Your flavour** (new): head with the AI mark (sparkle and `AI estimate`), then a 6-segment strip
   in the order Beer · Wine · Spirit · Coffee · Tea · Sake (the order of the person's ratings by
   type), then a card:
   - a line `From 71 rated beers`;
   - one row per axis, in the same grid as the item section (label, five-cell meter, word);
   - a meter that fills **continuously** from the person's lean: L = (lean + 1) × 2 on the 0–4
     scale, so it lights L + 1 cells with the last one partly filled. The word is the lexicon's
     word for round(L). A lean of 0 reads as the middle word, not as "no data".
3. **Rated highest**: styles with their averages.
4. **What it's built from**: rated counts by type, with bars as the app draws them.
5. **Insights** and **Agree with friends**: below the fold, unchanged.

## The 8-item floor

A type's flavour shows only when the person has at least **8 rated items of that type that have
profiles**. Below the floor, the segment stays in the strip (tappable, so the person can see what is
missing), and the card shows 8 cells with N lit, `5 of 8`, and `Rate 3 more sakes to see this`. It
has no button: rating happens on an item page, not here. (Owner question 3.)

With no type at the floor, the whole section is the empty card `Rate 8 of one kind to see its
flavour`.

## States

| Step | Setup | What it shows |
|---|---|---|
| `today` | `ai off` | The page as it ships now (archetype, rated highest, built from). With the AI capability off, Your flavour is not drawn. |
| `more` | scroll | Built from, Insights, Agree with friends |
| `more-pressed` | press | The `Compare with Test Two` row pressed (raised fill, edge to edge) |
| `flavour` | — | Default. Beer selected, 7 axes |
| `flavour-wine` | tap Wine | Wine selected, 6 axes |
| `flavour-few` | tap Sake | Sake below the floor: 5 of 8 |
| `empty` | `first-run` | Locked archetype (`Rate 10 drinks to see yours`, 0 of 10, `Find drinks`), the flavour empty card, and friends empty (`Add friend`) |
| `loading` | — | Skeleton blocks |
| `error` | — | `Couldn't load your taste profile` · `Try again` |

## Doors

| Tap | Goes to |
|---|---|
| A type segment | Switches the card to that type in place, with a `tick` haptic. The route does not change. |
| A flavour row | Nothing (a reading, not a control) |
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
| Type strip | `tablist`, labelled `Flavour by type` | — | — |
| Type segment | `tab`, `aria-selected` | `<Type>` | the card's line, `From 60 rated wines`, politely |
| Card | `tabpanel` | labelled by the selected tab | — |
| Axis row | `img` within `listitem` | `<Axis>: leans <word>` | — |
| Below-floor card | `status` | `<N> of 8 rated <plural>. Rate <8−N> more to see this.` | — |
| Friend row | `link` | `Compare with <name>, <agree> of <shared> agree` | — |
| Built-from row | `link` | `<Type>, <n> rated, see them ranked` | — |

## Data

- **Source:** `PersonFlavourProfileDto.byType[{ type, axes[{ axis, lean −1..1 }], items }]`, exposed
  in GraphQL as `TypeFlavourLean { type, items, axes[FlavourLean { axis, label, low, high, lean }] }`.
- **Lexicon:** `packages/contracts/src/flavour.ts` on `claude/decisions-probes`, lexicon version 1,
  with axis names and level words drawn verbatim.
- **Computed from the `full` cast with the app's own functions** (`archetypeOf`, `fallbackLine`,
  `typeCounts`, `agreementOf`, run over the cast's rows dump of 2026-12-02): the archetype
  `Cross-cellar explorer`, 224 ratings, 6 kinds; the line; Rated highest (Mezcal 4.8, Saison 4.5,
  India pale ale 4.4, Namazake 4.3); Built from (Beer 79, Wine 65, Spirit 35, Coffee 18, Tea 14,
  Sake 13); and friends (Test Two 38 of 50, Maya Chen 35 of 37, Omar Haddad 16 of 32).
- **The one set of values without a fixture:** the flavour **leans** and the **profiled-item counts**
  (Beer 71, Wine 60, Spirit 31, Coffee 16, Tea 12, Sake 5). The app computes them from item
  profiles that no fixture holds yet. They are plausible values chosen below each type's rated
  count, with Sake set below the floor on purpose.

## Words

Visible words, not counting names or data: about 45 on `flavour`, about 30 on `empty`, and 9 on
`error`. The page ceiling is 60.

## Desktop (next round)

On md+ the page goes to two columns. The archetype goes in the left column with **Your flavour**
under it (the strip becomes a vertical list of types beside the card, which leaves room for every
axis without the strip). Rated highest, Built from, Insights and Friends go in the right column.
That needs a board in the desktop round. This one draws 390 only.

## Flags

- No route shots: the local stack was down, so the cast figures came from the app's functions run
  over the rows dump, not from a live page.
- Built-from bars stay teal, as the app draws them. That breaks "teal means action" (they are not
  controls). The flavour meters use ink-2. Either the bars move to ink-2 as well, or the app keeps
  its exception. Flagged rather than changed, because changing them is outside this part.
- `Rate 3 more sakes` assumes every newly rated item gets a profile. If profiling lags rating, the
  count can say 3 and still need 4.
