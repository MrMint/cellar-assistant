# Finish-many: everything that needs nothing goes in with one tap

**For:** 200 new bottles. One tap takes the ones that need nothing, and a short list holds the ones
that need a person (CAPTURE-16).

**Built today:** To finish takes one draft at a time, on both widths. The import adds the rows the
catalog matched in one go and turns every new row into a draft, even when nothing is missing.

## Hierarchy

- **To finish:** 1 the panel (photos, how many, where, the button), 2 what is missing, as chips with
  counts, 3 the drafts that need a person.
- **Import:** 1 Ready, You have, Not ready, with counts, 2 the rows, 3 the button with its number and
  the cellar.

## The rules

1. **Ready is worked out, never chosen.** A draft is ready when nothing is missing (`needsOf`), it has
   a cellar, it has at most one match, and somebody stood behind its name: it was typed, imported or
   confirmed. **A photo read nobody confirmed is not ready**; its chip is Check the name.
2. **The panel says it all before the tap:** 171 new drinks, added to the catalog everyone shares, 371
   bottles for Home Cellar, 31 for Lake House Fridge, Add 402 bottles. The cellar lines are facts
   until the bottles are in; then they open the cellar.
3. **Choosing is the exception.** Every row starts ticked, grouped by cellar. The box ticks; the row
   opens the draft. Nobody ticks 171 boxes.
4. **The chips say why, in two words:** Several matches 24, No year 22, Check the name 8, No kind 6,
   No name 6, No cellar 3. They add up to the 69 that are not ready. No Ready chip: the panel is it.
5. **A pressed chip offers one pick for its rows:** kind, year (with No vintage) or cellar. It moves to
   the front, and the panel steps aside. Nothing for names, matches or no name: those are one at a
   time. For wine and spirits the kind sheet goes on to which wine or which spirit, because a missing
   style counts as No kind.
6. **The batch runs on the server** and goes on if the app closes. Leaving is safe and says so.
   Coming back finds it counting.
7. **The panel is also the progress, the failure and the Undo.** Undo stays on To finish, and in the
   cellar its lines open, until the next batch or for a day, whichever is first. It takes back only
   what nobody has touched since, and says how many stayed.
8. **Bottles you have are left out.** A row that matches a bottle in the cellar, or a draft in To
   finish, is marked with where, listed under You have, counted first over the button, and stays out
   until the one box says to add them too.
9. **The import adds complete new rows straight to the cellar.** The rest go to To finish, rows with no
   kind or no name included.
10. **Numbers on buttons are bottles.** Panels and chips count drinks, and say so.

## Doors

| Tap | Goes to |
|---|---|
| Add 402 bottles | Writes at once: `adding`, then `done` |
| Choose | `choosing` |
| Box in `choosing`; row in `choosing` | Ticks or clears; opens that draft. Clear all turns the button off |
| Stop | Ends after the page being written: `stopped` |
| Add the other 154 | Goes on from there |
| Try again | Only the 55 that failed |
| Undo | `undone`: untouched bottles out, their drafts back |
| See them | The bottles that stayed, in their cellars |
| Cellar line after the add | `landed` |
| Chip | Only that reason, first in the row; again for all |
| Year for all, Kind for all, Cellar for all; Year or Kind on a row | One pick for all its rows (`year-pick`, `kind-pick`); or for that row |
| Finish, Retake, a draft row | Its draft sheet or the camera, as today |
| Ready, You have, Not ready | Which rows the list shows; adds nothing |
| Add the 40 you have too | The button goes from 321 to 412 |
| Columns, Into Home Cellar, Change file | As today; Columns opens in place |
| 17 to finish; 40 left out | To finish; those rows, still listed, with Add |

## States

| State | What it draws |
|---|---|
| `to-finish` | 240 drinks, 171 of them new and ready |
| `choosing` | 169 of 171, two cleared; Add 389 bottles |
| `adding`, `back` | 226 of 402; then 311 after leaving and coming back. Home's To finish row says "Adding 311 of 402" with its spinner |
| `stopped` | 248 in; Undo, or Add the other 154 |
| `part-failed` | 347 in; 55 didn't go in; Undo, or Try again |
| `done` | 402 in; the cellar lines open; 69 drinks left |
| `later` | The same day: one line with its Undo |
| `landed` | Home Cellar, with Added today and the same line. What went elsewhere is named |
| `undone` | 398 out, 4 stayed. The panel is back with 169 drinks |
| `no-year`, `year-pick`, `picked` | One pick for 22; the panel grows by 22; the toast has Undo |
| `none-ready` | No panel |
| `offline` | Today's strip; Add is off |
| `import` | 143 ready, 40 you have, 17 not ready |
| `import-have` | Each row says where it is already |
| `import-not-ready`, `kind-pick` | Grouped by reason, one pick each |
| `import-columns` | Opens by itself when a match was a guess; that column says Check this |
| `import-adding`, `import-part` | The setup is gone; the panel and what is left. Stop is as on To finish |
| `import-done` | 321 in, 17 to finish, 40 left out |
| `desk-to-finish`, `desk-import` | The chooser sits in the pane beside the drafts; the import is a table with its columns' picks in the heads |

- All ready: no chips and no list under the panel.
- No kind and No cellar work as `no-year` does.
- Under 360 wide, names take two lines and the date gives way.

## Settled by the lead (the owner may still overrule)

- **One tap may add many new drinks to the catalog everyone shares**, for typed and imported names and
  names somebody confirmed. Never for a photo read nobody looked at.

## What changes in the app

- `components/drafts/`: the panel, chips, one pick for many, and the chooser. The desktop pane gets the
  chooser. `needs.ts`: Check the name counts as missing until confirmed; its words become the chips'.
- Home's `ToFinishRow.tsx`: "Adding 311 of 402" while a batch runs.
- `CellarList.tsx`: the batch line over Added today.
- `components/capture/import/`: `SheetImport.tsx` gets the three tabs, the box, the foot and the panel;
  the column list folds behind Columns on the phone. `plan.ts` gains "new and complete" and "you have
  it" beside match and check. `take-back.ts` gives way to the server's Undo.
- Supersedes on the phone: A343 and A344 (the no-kind line, "leave out 3 with no kind") and A346's
  toast. A354 stays for Type it; in the import a no-kind row no longer turns the button off.

## Server work

The batch is the one Select-phone's move and finish use: one id, one result per bottle, "N of M" as it
runs, Stop after the page being written, and Undo by id.

1. **Ready and why not**, across the whole queue: drinks, bottles and bottles per cellar, and a count
   per reason. To finish pages today and only counts everything.
2. **Confirm many:** all ready drafts, or all but a list, as a job that goes on with the app closed. It
   can be read again from any device, stopped, resumed, and sent twice without adding twice.
3. **Undo a batch by id:** only bottles nobody has poured, moved, finished or edited since. It answers
   how many stayed and which. A draft comes back with the bottles that came out. A catalog drink the
   batch made goes too, unless somebody else uses it; then it stays, silently.
4. **The last batch**, for a day or until the next: its count, its cellars, whether it runs.
5. **Set the kind, style, year or cellar of many drafts at once**, with an undo.
6. **Import rows that create the drink** when nothing is missing; a style column (today "style" maps
   to Kind); and drafts with no kind or no name.
7. **"You have it" per row:** how many in this cellar, or a draft in To finish.
8. An import's bottles and drafts under one batch id, so its Undo covers both.

## Fixtures missing

- `to-finish-many`: 240 drafts, 171 ready in two cellars (371 and 31 bottles), the rest 24, 22, 8, 6, 6
  and 3 as in the chips. The ready ones must be drinks the catalog lacks. `drafts-waiting` has a handful.
- A batch from earlier today with 4 of its bottles poured or moved, and one stopped halfway.
- A 200-row file: 143 ready (59 new), 40 that match 38 bottles in Home Cellar and 2 drafts, and 17 not
  ready, with one column whose match is a guess.

Every step is `route: null` until they exist.

## Rejected

- Ticking rows into a selection: 171 taps.
- One Add for all 240: the unready ones would land wrong or half named.
- A mark on every import row: "In the catalog" on 84 rows says nothing. The phone marks New only.
- A box on each row you have: one box for the 40; the few exceptions are added from Left out.
- A confirm, or a toast for the result: a toast leaves in seconds, and this Undo is worth 402 bottles.
