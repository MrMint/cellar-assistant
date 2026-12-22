# Finish-many: everything that is ready goes in with one tap

**For:** 200 new bottles, one tap for the ones that need nothing and a short list of the ones that do (CAPTURE-16).

**Built today:** To finish takes one draft at a time, on both widths. The import adds the rows the catalog matched in one go, and turns every new row into a draft even when nothing is missing. There is no selection in To finish. The desktop `bulk-queue` state only draws a longer list.

## Hierarchy

- **To finish:** 1 the ready panel (photos, how many, where, the button), 2 what is missing as chips with counts, 3 the drafts that need a person.
- **Import:** 1 Ready or Not ready with their counts, 2 the rows, 3 the button with the number and the cellar.

## The decisions

1. **Ready is worked out, never chosen.** A draft is ready when `needsOf` returns nothing, it has a cellar, and it isn't a Which one?. No new rule for the person to learn.
2. **The panel says it all before the tap:** 171 ready, new to the catalog, 371 bottles for Home Cellar, 31 for Lake House Fridge, "Add 402 bottles". "New to the catalog" stays because one tap here makes 171 catalog entries.
3. **Choosing is the exception.** Choose opens the ready list with every row ticked, grouped by cellar; a row or a cellar's box takes it out. Nobody ticks 171 boxes. The button follows the ticks.
4. **The rest say why, in two words:** Which one?, No year, What is it?, Too blurry, No cellar. The chips narrow the list to one reason. The Ready chip lists the ready ones with their Add new, as today, so opening, fixing or discarding one stays possible.
5. **The panel is also the progress, the failure and the Undo.** It stays in one place and counts up; nothing jumps to a toast that leaves while you read it. Undo stays until the page is left.
6. **The import adds complete new rows straight to the cellar.** They no longer pass through To finish. New rows say New, and the foot counts them.
7. **Not ready can be fixed in the file's own list:** a Kind or a Year is a pick on the row, and one pick covers all rows with no kind. A fixed row moves to Ready. Whatever isn't fixed goes to To finish, no-kind rows included.
8. **Numbers on buttons are bottles.** Panels count rows only where they say ready or to finish.

## Doors

| Tap | Goes to |
|---|---|
| Add 402 bottles | Writes at once: `adding`, then `done` |
| Choose, or a cellar line before the add | `choosing` (scrolled to that cellar) |
| Row or cellar box in `choosing` | Ticks or clears. Clear all turns the button off |
| Stop | Ends after the page being written; the panel says how many went in, with Undo and the rest |
| Undo | Exactly that batch out: bottles removed, drafts back, new catalog entries gone |
| Add the other 55 | Tries only the rows that failed |
| Cellar line after the add | That cellar, Added today |
| Chip | The list, only that reason; tap again for all |
| Draft row | Its draft sheet, as today (Add-bottle) |
| Ready, Not ready | Which rows the list shows; adds nothing |
| Kind for all, Kind, Year | The picker; the rows turn ready |
| Columns, Into Home Cellar, Change file | As today |
| 17 to finish | To finish |

## States

`to-finish` (240 drafts), `choosing`, `adding`, `part-failed`, `done`, `import`, `import-not-ready`, `import-adding`, `import-part`, `import-done`, `desk-to-finish`, `desk-import`.

- None ready: no panel; To finish looks as it does today. All ready: no chips and no list under the panel.
- Offline: the strip as today, and Add is off.
- Desktop differs: the ready list sits in the pane beside the drafts, and a draft tapped on the left takes the pane, as today. The import is a table with All, Ready, Not ready.

## Rejected

- Ticking rows into a selection mode: 171 taps, and a mode.
- One "Add all" that also takes the unready ones: they would land wrong or half named.
- Sorting ready and unready together with a badge: the count and the button have nothing to hang on.
- A confirm: Undo takes back exactly the batch.
- A toast for the result: it leaves in seconds, and this Undo is worth 402 bottles.

## What changes in existing screens

- `services/client/src/components/drafts/`: the ready panel, the chips and the chooser on To finish; the desktop pane gets a ready view.
- `services/client/src/components/capture/import/`: the counts line becomes Ready and Not ready; the column list folds behind Columns; the foot and result as drawn. `plan.ts` gains "new and complete" beside match, new and check.
- Supersedes on the phone: A343 and A344 (the no-kind line and "leave out 3 with no kind"), A346's toast. A354 stays for Type it; in the import a no-kind row no longer turns the button off or stays behind.

## What the server must answer

- **Ready per draft and in total**, with the reason for the rest, across the whole queue: rows, bottles and per cellar. To finish pages today and only counts everything.
- **Confirm many:** a list of drafts, or all ready ones, in pages, with a result per draft and one batch id. Sending it again adds nothing twice.
- **Undo a batch by its id:** bottles out, drafts back, and the catalog entries it made removed unless someone else has used one since.
- **Import rows that create the item** when name, kind and what that kind needs are there; a style column for wine and spirits (today "style" maps to Kind); and a draft that has no kind.
- An import's drafts and bottles under one batch id, so its Undo covers both.

## Fixtures missing

- `to-finish-many`: 240 drafts, 171 ready in two cellars, the rest split 24, 22, 14, 6, 3 as in the chips. `drafts-waiting` holds a handful.
- A 200-row import file with 183 ready rows (122 in the catalog, 61 new), 3 with no kind, 6 with no year, 8 to check.

Every step is `route: null` until both exist. The names are the `full` cast; in the real fixture the ready drafts must be things the catalog lacks.
