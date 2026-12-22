# Drink tonight · design note (qa2, FRESH-10)

Three bottles you already own that are good to drink tonight, each with the one fact that put it there.

## Today

Not built. Near it: Drink soon on Cellars (everything closing, the most urgent first, past best included), Home's Open rail, and Recipes' "Make now" row. `packages/contracts/src/shelf-life.ts` already gives the dates, by rule and not by a model (D29).

## Where it lives

One 64 px row on Home, in the same card as "4 to finish" and above Open. It opens a sheet over Home. Open and Near keep their places and start 64 px lower. The row carries the three photos, so it shows bottles before you tap it. With nothing to pick, the row is not drawn.

## Hierarchy

1. The bottle: the kit's wide tile, with its photo, name, cellar and your stars.
2. Why: one line in head size, where the wide tile's note goes.
3. Not tonight.

## The reasons, in order

One pick comes from each group in turn, then it goes round again. A bottle needs a fact below; nothing is filled in to reach three.

1. **Open and still good.** "Opened yesterday, usually good for 3 days": `openAt` and the opened window, with urgency `now` and never `past`. Soonest to close first.
2. **Sealed and closing.** "Your date: drink by Jan 16" for a date you set; "Best by Jan 16, typical for a pale ale" for the rule of thumb, which names itself. Inside the three-month horizon Drink soon uses.
3. **You like it.** "You gave it 4.5 stars": your own rating, 4 or more.

**Never picked:** a bottle past its best, open or sealed; anything skipped today; coffee and tea; anything in a cellar you do not own or co-own. Two picks are never the same item. Among equals, the longest owned comes first, so the answer is the same all evening. No AI writes or orders these, so there is no sparkle.

## Not tonight

The pick is skipped until tomorrow and the next one takes its place, in the same slot. The toast says "Skipped until tomorrow" with Undo. It changes nothing about the bottle: no rating, no list, no signal to anything else. When nothing is left the sheet says so and offers All bottles.

## Doors

| Tap | To |
| --- | --- |
| Drink tonight on Home | the sheet (a dialog from md up) |
| A pick's tile | the item's page, on that bottle; hold opens quick look. Opening or finishing it happens there |
| Not tonight | the next pick, here |
| All bottles, when nothing is left | the All bottles list |
| Drag down, or outside | Home |

## At a cellar

When Home says you are at one of your cellars, the picks come from that cellar and the sheet names it. Anywhere else they come from all of them, and each tile says which.

## States

`three` · `home` the row · `at-cellar` · `swapped` one skipped, the next in its place, Undo · `two` fewer than three: only what fits, no gap and no apology · `done` everything skipped · `nothing-fits` no row · `new-cellar` Home as it is today, with no row until something fits · `loading` the row's space is held · `desktop` the same three as a dialog.

Fixtures: `full`, and `first-run` for `new-cellar`. Missing: a fixture where only two bottles fit, and one where bottles exist and nothing fits.

If the picks fail to load, the row is not drawn. Home's other parts load on their own already.

## Reused

The row and card from Home's inbox, `BottomSheet` and `ResponsiveDialog`, `ListTile` as the wide tile, the toast. New: one glyph (the glass) for the row's disc.

## What the server must add

- **`Viewer.drinkTonight(cellarId, first)`**: up to 20 ordered candidates, so Not tonight answers at once. Each: the item, the bottle's id, its cellar, and a reason as data (`OPEN` with days open and the window; `CLOSING` with the date and `user` or `typical`; `RATED` with the score). The client writes the words.
- **Skips until tomorrow.** Per person: bottle and day, in your time zone. Device storage works for one phone, but the desktop would then show the skipped bottle again. I would keep it on the server.

Already there: `openAt`, percent left, both windows, your rating, your cellars.

## Existing screens that change

- `components/home/HomeInbox.tsx`: the row joins its card, and the card shows when either row has something.
- `components/home/HomeLayout.tsx`: no new slot.
- `components/home/drink-soon.ts`: the words for a reason, beside the ones it has.

## Rejected

- A rail of three on Home: 300 px, and Open leaves the first screen.
- A row on Cellars beside Drink soon: the question is asked at the front door, and two rows there would read as the same thing.
- One big pick at a time to swipe through: it hides the other two, and a swipe is an easy accident.
- A Drink it button on each pick: opening and finishing already live on the item's page.
- "Never suggest this": a standing rule needs a place to undo it.

## Doubts

- The full fixture has few photos among the strong picks, so two of the three show a glyph. A real cellar should look better than the board.
- Rated bottles with no date are the largest group. Longest owned first is fair but dull; the first week of real use will tell.
