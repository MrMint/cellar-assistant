# Drink tonight · design note (qa2, FRESH-10)

Three bottles you already own that are good to drink tonight, each with the one fact that put it there.

## Today

Not built. Near it: Drink soon on Cellars (everything closing, past best included), Home's Open rail, and Recipes' "Make now" row. `packages/contracts/src/shelf-life.ts` already gives the dates, by rule and not by a model (D29).

## Where it lives

One 64 px row on Home, right under Where are you? It leads with the first pick's photo and name: "Cloudy Bay Sauvignon Blanc", under it "Drink tonight, and 2 more". So Home answers before you tap. The three shortcuts stand between it and "4 to finish", so the two never read as one sentence. The row opens a sheet; from md up, a dialog.

## Hierarchy

1. The bottle: the kit's wide tile, with its photo, name, cellar and your stars.
2. Why, in three lines at most.
3. Drink this, then the quieter Not tonight.

## The rule

The board runs this rule on the fixture's own bottles, so what it draws is what the rule returns. The code is in `Drink-tonight.dc.html` (`reasonOf`, `candidates`, `fill`, `threePicks`, `swapped`) and can be ported as it is.

**A bottle is out** when it is past its best, open or sealed; when its window has not opened yet; when it is coffee or tea; when its item was skipped today; or when it is in a cellar you do not own or co-own.

**A bottle needs one reason.** The first that holds is its reason:

| | Reason | Holds when | Order inside it |
| --- | --- | --- | --- |
| 1 | Open | open, inside its opened window, with 14 days or fewer left | fewest days left |
| 2 | Closing | sealed, and its date is within 91 days (Drink soon's three months) | soonest date |
| 3 | Top rated | your own rating is 4 or more | highest rating |

**Ties**, in this order: higher rating, longest owned, name.

**One bottle per item.** An open bottle stands for its item before a sealed one; then the earlier reason.

**Three picks.** The first comes from Open, the second from Closing, the third from Top rated. When a reason has none left, the next reason gives the pick. When the first two are the same kind, the third is another kind if any fits, from any reason. Nothing is filled in to reach three.

**Not tonight.** The other two stay where they are. The slot takes the next bottle of the same reason, then of the next reason.

On `full` at 2026-12-02: 74 items fit (4 open, 31 closing, 39 top rated). The picks are Cloudy Bay Sauvignon Blanc, Saison Dupont, Black Heron Straight Rye.

## The words

| Reason | Words |
| --- | --- |
| Open | "Open for 4 days, best within 3 to 5" · "Open since yesterday, best within 1 to 3" · "Opened today, best within 1 to 3" |
| Closing, your date | "Drink by Jan 16, the date you set" |
| Closing, the usual window | "Usually best by Dec 4 for beer" |
| Top rated | "Top rated, and yours for almost 2 years" |

The rating's words give the time you have had it, because the stars are on the tile. The badge says only what decides the evening: "Open · 40%", "1 of 2" for one of several, or "1 of 2 · Open · 40%". No AI writes or orders these, so there is no sparkle.

## Not tonight

The item is skipped until 5 am, in your time zone. The line under the title says "Skipped until tomorrow", with Undo at its right; nothing covers the sheet. Undo brings back the pick in its slot. The line stays until the next skip or until the sheet closes. A skip changes nothing about the bottle.

When all are skipped the sheet offers Show them again, then All bottles. Home's row stays and says "All skipped until tomorrow", so the way back is not lost.

## At a cellar

Picks come from every cellar of yours at the place of the one you are at. With no place on that cellar, or when you are nowhere, they come from all your cellars. The title names the place only when it leaves some of your cellars out. When one cellar is left, its tiles show the rack, or the maker when there is no rack.

## Doors

| Tap | To |
| --- | --- |
| The row on Home | the sheet, or the dialog |
| A card, or Drink this, on an open bottle | the item's page on that bottle, with Pour up (board Cellars-Pour, `pour`) |
| A card, or Drink this, on a sealed bottle | the item's page on that bottle, with Open one in view (board Cellars-Bottles, `page`) |
| Not tonight | the next pick, here |
| Show them again | today's skips are gone; the first three |
| All bottles | the All bottles list |
| Drag down, outside, or Close | Home |

Nothing is written until the person taps on the item's page.

## States

`three` · `home` · `home-one` one pick left · `home-skipped` · `at-cellar` one cellar at its place · `swapped` · `two` · `done` · `nothing-fits` no row · `new-cellar` · `loading` · `desktop`.

If the picks fail to load, the row is not drawn. Offline it shows the last picks it had.

## Server work

- `Viewer.drinkTonight(cellarId, first)`: the ordered candidates, 20 at a time, so Not tonight answers at once. Each: the item, the bottle, its cellar, how many of it are there, percent left, and the reason as data: `OPEN` (days open, window), `CLOSING` (date, `user` or `typical`, the kind it is typical for), `RATED` (rating, date you got it). The client writes the words.
- The place filter: the cellars that share the given cellar's place.
- Skips: person, item, and the day they end, on the server so the phone and the desktop agree. Add, take back one, take back all.

Already there: `openAt`, percent left, both windows, your rating, your cellars, a cellar's place.

## Fixtures missing

- `at-cellar`, `two`, `done`, `home-one`, `home-skipped`: a cellar with a place. No cellar in `full` has one, so the board treats Lake House Fridge as alone at its place.
- `two`, `home-one`, `home-skipped`, `done`: skips already made today.
- `nothing-fits`: bottles, but none with a reason.
- Photos on the picks. Few strong bottles in `full` have one, so all three here are glyphs.

## Existing screens that change

- Home: `components/home/HomeLayout.tsx` (a slot between `where` and `chips`, and at the right on desktop) and a new section beside `HomeInbox.tsx`.
- `components/home/drink-soon.ts`: the words, beside the ones it has.
- The item's page: a link that opens on one bottle with Pour up.

## Rejected

- A rail of three on Home: 300 px, and Open leaves the first screen.
- A row on Cellars beside Drink soon: the question is asked at the front door, and two rows there would read as the same thing.
- One big pick at a time to swipe through: it hides the other two, and a swipe is an easy accident.
- "Never suggest this": a standing rule needs a place to undo it.

## Doubts

- Top rated with ties broken by time owned gives the same third bottle every night until it is drunk or skipped.
- 39 of 74 candidates are there for their stars alone. Skipping through them all takes many taps; nobody should need to.
