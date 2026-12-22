# Select on the phone · design note (qa2, CELLAR-25)

Move, finish or list many bottles at once, in one cellar or across all of them.

## Today

Built for desktop only (`cellar/list/SelectBar.tsx`, `canPick = desktop && …` in `CellarList.tsx`), as RA-20 ruled. The lead lifts that here. The words, the counting and the three actions are the desktop's; the phone gets its own way in, its own bar, and a sheet where desktop has a menu.

## Hierarchy

1. The bottles, still full tiles, each with a tick box. A picked one has the ink ring and a teal tick.
2. The bar where the tab bar was: Move, Finish, Add to list.
3. The header: how many, and Select all.

## Ways in

Two, because people start from two places.

- **Arrange, then Select**: nothing ticked. Beside "Jump to a letter".
- **Hold a bottle, then Select** in quick look: that bottle is ticked. Hold keeps its one meaning, quick look, so nothing is picked by surprise.

The header has no room for it beside Edit once a cellar's name is long.

## Selecting

- A tap anywhere on a tile or row ticks it. It does not open the item. Hold still opens quick look, to check a label; its Select reads "Unselect" on a picked one.
- The heart and the row's chevron are gone while selecting, so there is nothing else to hit.
- **Counts are bottles.** A ×3 tile ticks all three. To take one of three, open the item.
- **Search, Arrange, Open and the kinds keep working.** The number, and every action, covers only what is on show and ticked (as desktop does). Ticks the filter hides come back with it.
- **Select all 69** takes everything the filter matches, loaded or not. Then the button reads Clear.
- **Ticks are what is left to do.** After Add to list the ones added are unticked, and the rest stay. After a part failure only the failed ones are ticked. When nothing is left, selecting ends.

## Doors

| Tap | To |
| --- | --- |
| ✕, or the phone's back | the list, where you were; ticks dropped |
| Move | the sheet of your cellars with their bottles; New cellar last |
| A cellar | writes at once; the bar shows progress, then the list and a toast with Undo |
| Finish | writes at once, toast with Undo |
| Add to list | the sheet: your lists by kind, and how many of the picks are rated |
| Stop | ends after the page being written; the bar says how many moved, with Undo |
| Try again | only the ones that failed |
| Undo | exactly that batch, back in its old cellars and its old locations |

## States

`none` the three actions are off · `some` · `all` a whole kind · `rows` · `way-in` · `hold` · `move-to` says how many are already there · `moving` the header's buttons are gone and Stop is the way out · `moved` · `part-failed` · `one-cellar` · `to-list` mixed kinds, unrated ones counted out · `finished`.

Moving bottles out of a rack adds the desktop's line to the toast: "5 locations are cleared, Undo restores them". Under about a second `moving` is not shown. Offline: the bar's actions are off and the offline line says why (L13).

Desktop: `SelectBar` stays. On All bottles it gains only "already there" in its menu.

Who can: your own and co-owned cellars. A cellar you can only look at has no Select. Finished has none, as on desktop.

Fixture: `full`. Missing: a way to make 3 of 57 writes fail, so `part-failed` needs a stubbed answer.

## Reused

`CellarList`, the desktop tick box and its glass disc, `ActionBar`, `BottomSheet`, the toast, `NewCellarSheet`, `useTierListActions`. `SelectBar`'s write functions move out of the component so both bars call them. New: a thin progress line in the bar.

## What the server must add

Today each bottle is its own call. 57 calls on a phone is slow, and locking the phone half way leaves half a move.

- **Move many**: bottle ids, from any of your cellars, to one cellar. In pages, with a result per bottle and one batch id.
- **Finish many**, the same way.
- **Undo a batch by its id**: old cellar, old location, old level, and only for bottles nobody has changed since.
- **All the bottle ids a filter matches**, or the filter itself as the selection, so Select all does not wait for every page.

The adding designer's Finish-many asks for the same shape (pages, a result each, a batch id). One mechanism should serve both.

## Existing screens that change

- `cellar/list/CellarList.tsx`: `canPick` without `desktop`; the header and tab bar while selecting.
- `cellar/list/ArrangeSheet.tsx`: Select in its head.
- `cellar/list/ListTile.tsx`: the box and the whole-tile tick on touch.
- `app/overlays/QuickLook.tsx`: Select beside Close, only where the list can pick.
- `app/TabBar.tsx`: hidden while selecting.

## Rejected

- Hold to start selecting: quick look is there already, and people know it.
- Drag across tiles to tick a run: it fights the scroll.
- The bar on top of the tab bar: 160 px gone, and a tab tapped by mistake loses the ticks.
- A Delete: desktop has none, and a bottle deleted by the dozen is the one thing Undo should not have to carry.
- A menu of more actions: three cover the jobs people named.

## Doubts

- Arrange is not where everyone would look for Select. If people miss it, the header's Edit could become a menu holding both.
- Add to list needs your rating to place a bottle (Social-Lists ruling 2), so on a new shelf many are left out. The sheet says how many before the tap.
