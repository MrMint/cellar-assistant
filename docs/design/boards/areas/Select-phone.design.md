# Select on the phone · design note (qa2, CELLAR-25)

Move, list or finish many bottles at once, in one cellar or across all of them.

## Today

Built for desktop only (`cellar/list/SelectBar.tsx`, `canPick = desktop && …` in `CellarList.tsx`), as RA-20 ruled. RA-20 is lifted for Select on the phone.

## Hierarchy

1. The bottles, still full tiles, each with a tick box. A picked one has the ink ring and a filled box.
2. The bar where the tab bar was. Its numbers are what the tap will write.
3. The header: how many are ticked, and Select all.

## Ways in

- **Select, in the header's right corner.** Nothing is ticked.
- **Hold a bottle, then Select** in quick look: that bottle is ticked. Hold keeps its one meaning.

In one cellar, Select takes Edit's place and Edit moves into the ⋯ menu beside it. The name wraps to two lines beside the pair; over 26 characters the pair goes to the line below, as Edit does today (A312). Select is no longer in Arrange.

## Selecting

- A tap anywhere on a tile or row ticks it. The heart and the chevron are gone, so there is nothing else to hit. Hold still opens quick look; its button reads Unselect on a ticked bottle.
- **Counts are bottles.** A ×3 tile ticks all three. To take one of three, open the item.
- **Ticks belong to bottles.** Select all 69 ticks the 69 on show at that moment, loaded or not, and nothing that shows up later. Search, Arrange, Open and the kinds keep working and change no tick.
- **Every action acts on every ticked bottle**, on show or not, and its number is that count. When some are hidden the line under the count says so: "3 shown here", "none shown here".
- Select all adds what is on show to what is ticked. When all on show are ticked it reads Clear, which drops every tick.
- **With nothing ticked the bar is one button**, Select all 69. The first tick puts the three actions there.
- **The bar:** Move 69, Add to list, then a wider gap, then Finish 69. No confirm.
- Scrolled, the head is one line: ✕, "4 selected", Select all.

## The result

It stands on the bar with its Undo, not in a toast. It stays until it is closed or the next batch starts. Leave the list and come back within a day, and every list the batch touched shows it again.

| After | Line one | Line two |
| --- | --- | --- |
| Move | Moved 57 to Lake House Fridge | 12 already there · 5 locations cleared |
| Finish | Finished 4 | |
| Add to list | Added 2 to Wine shelf | 1 not rated |
| Put back | Put back 4 | |
| Undo | 55 back where they were | 2 stayed, poured or moved since |

Line two is only drawn when there is something to say. Undo takes back only bottles nobody has touched since, to their old cellar, location and level. Finish-many follows the same rule.

## Doors

| Tap | To |
| --- | --- |
| ✕ in the header, or the phone's back | the list, where you were; the ticks are dropped, the result stays |
| Move | the sheet of your cellars; New cellar last |
| A cellar | writes at once: `moving`, then `moved` |
| Finish | writes at once: `finished` |
| Add to list | the sheet: your lists by kind, and how many go in |
| A list | writes at once; selecting ends, as on desktop |
| Stop | ends after the page being written: `stopped` |
| Try again | only the ones that failed |
| Undo | that batch: `undone` |
| ✕ on the result | closes it; its Undo is gone |
| ⋯ | Edit cellar |

## States

`way-in` · `way-in-cellar` a long name · `menu` · `hold` · `none` · `some` · `all` · `other-kind` 69 beers ticked, wine on show · `scrolled` · `rows` · `narrow` 360 wide · `move-to` · `moving` the rest is dimmed, Stop is the way out · `moved` · `stopped` only the ones not moved, still ticked · `part-failed` only the three · `undone` · `moved-racks` locations cleared · `one-cellar` · `to-list` · `finished` · `finished-view` the diary, with Put back.

Under about a second `moving` is not shown. If the server gives a short reason for a failure, it goes under "3 didn't move". Finish and Put back use the same progress, stop and part-failed states with their own word.

Reused, not drawn: offline (the bar's buttons are off and the offline line says why, L13); Unselect in quick look; New cellar.

Who can: your own and co-owned cellars. A cellar you can only look at has no Select.

Desktop keeps its `SelectBar`, and takes the numbers, the order, the gap, "Add to list" without dots, the result with its Undo, and Select in Finished.

## Server work

Shared with Finish-many: one batch mechanism for all of them.

- **Move many, finish many, put back many**: bottle ids from any of your cellars, in pages, with a result per bottle and one batch id. Sending a page again changes nothing twice.
- **Undo a batch by its id**: old cellar, location and level, only for bottles untouched since; it answers how many stayed.
- **The last batch per list, for a day**, so the result can return on any device.
- **The bottle ids a filter matches now**, so Select all does not wait for every page.
- The level a bottle had before it was finished, for Put back.

## Fixtures missing

- `part-failed`: 3 of 57 writes that fail.
- `stopped`, `moving`: writes slow enough to stop.
- `undone`: a batch with two bottles moved again since.
- `moved`, `moved-racks`, `finished`: a finished batch from today.

## Existing screens that change

- `cellar/list/CellarList.tsx`: `canPick` without `desktop`; the header with Select and ⋯; ticks held by bottle id.
- `cellar/list/ListTile.tsx`: the box and the whole-tile tick on touch.
- `cellar/list/SelectBar.tsx`: its write functions move out so both bars call them.
- `cellar/FinishedDiary.tsx`: a tick box in place of the chevron while selecting.
- `app/overlays/QuickLook.tsx`: Select beside Close, only where the list can pick; "15 of 170" goes.
- `app/TabBar.tsx`: hidden while selecting.
- The tick box, light theme: an unticked box is a light disc.

## Rejected

- Hold to start selecting: quick look is there already, and people know it.
- Drag across tiles to tick a run: it fights the scroll.
- The bar on top of the tab bar: 160 px gone, and a tab tapped by mistake loses the ticks.
- A toast for the result: it leaves in seconds, and this Undo is worth 69 bottles.
- A Delete: desktop has none, and Undo should not have to carry it.

## Doubts

- ⋯ holds one thing, Edit cellar. If nothing joins it, one more tap for Edit is the price of Select in the corner.
- ✕ on the result stands 6 px from Undo and ends it. Both are 44 px or more.
- Add to list needs your rating to place a bottle (Social-Lists ruling 2), so on a new shelf many are left out. The sheet says how many before the tap.
