# Check-in-from-add: say you're drinking it, from ＋

**For:** a beer in your hand at a bar, checked in from the photo, with no bottle going anywhere (FRESH-11).

**Built today:** ＋ knows the place (the second line of its title) and does nothing with it but send a menu. Every ending of a photo is a cellar. The check-in sheet, its toast and its offers are built, and it already takes a starting place (`defaultPlace`, used by a menu's lines).

## The rule

Once the drink is known, two buttons sit on the strip's second row: **Check in left, Add right, always.** Only the fill moves.

| | At home, or a shop | At a bar, café or restaurant |
|---|---|---|
| Sure match | Lands in the cellar as today. The row reads Check in, then the count | **Waits.** Check in is solid, Add outlined |
| New drink | Add new is solid, Check in outlined | Check in is solid, Add new outlined |
| Which one? | A row adds, as today | A row says which one, then the strip asks |

"At a bar" is exactly when the title's second line says so, so the change is visible before the photo. A place filed as a shop behaves like home: people buy there. "Not at a place" (A313) turns it off.

The title stays "Add to Home Cellar ▾" (L3). It names where Add goes, and it is not a mode.

## Hierarchy

1 the photo, 2 the drink's name, 3 the solid button, 4 the other button, 5 the other photos.

## What the check-in sheet has filled in

- **The drink**, with the photo at the head. From an item page the page itself says this; over a camera nothing does.
- **The photo you took**, as "1 photo". Tap to change or remove it.
- **The place**, when the title's second line named it, written in full, over "Friends see this, its place and who was there". This widens A287, which never fills it in: there nothing had named the place yet. At home Where stays empty.
- **Now**, or the photo's time when the drink is finished later from To finish.
- Never stars or words. No field takes focus.

## A drink the catalog doesn't have

Check in works on it too. The sheet says "New to the catalog". Saving makes the catalog entry and the check-in, and no bottle. Cancel makes nothing. If the read lacks something the kind needs, the form comes first, with Check in in its foot beside Finish later and Add.

## Doors

| Tap | Goes to |
|---|---|
| Check in (strip, form, In Home Cellar already, a Photos row) | The check-in sheet; nothing is saved yet |
| Add, Add new | Into the cellar at once, then `home`'s strip |
| Check in (sheet) | Writes, back to the camera: `place-done` or `home-done` |
| Cancel, or outside | Closes; what was written is kept for this drink (L7) |
| Undo after a check-in | The check-in only. At a bar the strip asks again; at home the bottle stays |
| Undo after an add | The bottle only |
| Use as my rating, Open it | As the toast's second action today (A285) |
| 1 beer ▾ | How many (Capture-Quantity) |
| Photos row | The row back on the strip with both buttons; its button checks in |
| Done with one still asking | Where ＋ was tapped; the drink waits in To finish with its place and photo |

## States

`home`, `home-sheet`, `home-done`, `place`, `place-sheet`, `saving`, `failed`, `place-done`, `photos`, `which-one`, `known`, `new`, `new-sheet`, `form`, `offline`, `offline-sheet`.

- `offline`: the photo waits as today, and asks once it is read. A drink that isn't known can't be checked in. `offline-sheet`: the connection dropped after the read; what was written stays.
- With no cellar, Check in is solid everywhere, and Add reads as it does today.
- No desktop state: the Add dialog's card gains the same two buttons in the same order.

## Rejected

- A Check in mode beside Label, Menu, Recipe: a choice before the photo, and wrong half the time.
- "Check in" in the title's menu: it hides the verb and makes the next Add go nowhere.
- Landing in the cellar at a bar, with Check in after: a bottle nobody has, to be undone.
- A check-in that saves itself at a bar: friends would see it.
- "Check in instead" at home, taking the bottle back: two acts in one tap (L11).
- Swapping the two buttons' places by context: thumbs learn a position.

## What changes in existing screens

- `services/client/src/components/capture/which-one/CaptureStrip.tsx`: the second row. After either act, the same row offers the other one.
- `capture/batch/CaptureRun.tsx` and `settle.ts`: a sure match waits when the place is one people drink at.
- `capture/which-one/{WhichOneSheet,QuickAddSheet,BarcodeCard,PhotosSheet}.tsx` and the form's foot: as drawn. **Moved: Not this goes up beside the title** on In Home Cellar already.
- `components/drink-log/LogDrinkSheet.tsx`: the drink at its head when opened from ＋, a starting photo beside the starting place, and Where as wide as its place's name.
- The check-in's result shows on the strip instead of a toast, because the camera is still open.
- `Capture-Quantity` is redrawn with the same strip and In Home Cellar already.

## What the server must answer

- A check-in for a drink that isn't in the catalog yet: make the entry and the check-in together, or neither. Undo removes both, unless someone has used the entry since.
- The photo from the read as the check-in's photo, without a second upload.
- A draft that remembers its place, so finishing it later can still check in there.
- The place's kind in what ＋ already asks for. Today it gets an id and a name.

## Fixtures

`full` has everything. `saving` is board only.
