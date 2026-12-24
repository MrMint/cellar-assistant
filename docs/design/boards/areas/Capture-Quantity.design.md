# Capture-Quantity · design note

Say how many you are adding, from every way in, with nothing extra to do for one. CAPTURE-41.
State prop `state`, 19 states, phone only. Desktop keeps its count column (Add-desktop `sheet-count`).

**This board also owns two screens Check-in-from-add uses:** In Home Cellar already (`known`) and the
form (`form`, `form-place`, `no-cellar`), with the count row and Check in together.

## What a phone can do today

| Way in | Count today |
| --- | --- |
| Item page, Add to cellar | − 1 ＋, up to 12 (`AddToCellarActions.tsx`, `MAX_BOTTLES_AT_ONCE`) |
| A draft reopened from To finish | A number field, 1 to 99 (`CountField.tsx`), "Add 3 bottles" |
| A sure photo, a barcode, Which one?, In Home Cellar already, Type it, the form | One. Six beers are six adds |
| The +1 sheet | Says "+1 bottle", offers no more |

## The rule

**The row only counts. One button under it writes, and it repeats the row's number.**

- Before an add: "Add a beer", "Add 6 beers". After one: "Make it 6", "Make it 4". Never "5 more".
- The sheet's title is what is in: "1 beer added". It changes only after a write.
- **While the row differs from the title, the sheet shows Cancel and that one button**, and nothing
  else. When they agree, there is no solid button at all: Undo, View beer and Snap another are outlined.
- Taking bottles out is outlined, never solid.
- Nothing moves while you count: the row, the line under it and the button keep their places.

## The count row

`6 · 12 … − · number · ＋`, 44 high, over the button. No noun: the button says it. Every kind has the
same row, bags too.

- 6 and 12 set the number. The one that matches is filled.
- **Why 6 and not ×6.** Both were rendered at 390 and at 320. Beside a box that reads 6, "×6" looks
  like a sum (6 times 6). A plain 6 beside a 6 reads as the same number, and the fill ties them.
- The number is a box: tap it for the number pad. Opening the sheet never opens the pad.
- 1 to 99. The line under the row speaks only when it must: "99 at most", "1 at least", "Couldn't
  save. Try again." Its space is always kept.
- At 320 the row is 252 wide in 288. Every state holds at 320, 360 and 390.

## Hierarchy

How many are in, the drink, the row, one button.

## States and doors

| State | Shows | Doors |
| --- | --- | --- |
| `one` | The first photo landed one. No rail yet, so the strip is as tall as today's | 1 beer ▾ → `how-many`; Undo takes it out; Check in → its sheet; the name → Photos |
| `how-many` | One in, nothing to save | Snap another → the shutter; View beer → the item page; Undo |
| `several` | 6 tapped, one in | Make it 6 → writes, closes, `added`; Cancel, or closing → still one |
| `typing` | The number pad | Make it 24 |
| `typing-empty` | The number emptied, or 0 | The button waits for a number; Cancel |
| `most` | 99; a third digit does nothing | − only |
| `adding` | The button is busy, Cancel is off | none |
| `failed` | One line under the row; the 6 stays | Make it 6 tries again |
| `added` | A later photo, so the rail is there: "12 added" counts bottles | Undo takes all six out; the rail → Photos |
| `fewer` | Six in, set to four | Make it 4 → takes two out |
| `photos` | Each row says its count | A row → its sheet; Undo → that row's bottles; Finish → Which one? |
| `which-one` | The hits say "Add 6" | A hit → adds, back to the strip |
| `known` | Check in and Not this sit with the drink, over the row | Add 3 bottles; Check in → its sheet, no count; Not this → the form |
| `type-it` | A match says "Add 6"; the buttons wait for the kind of spirit | A match → adds |
| `form` | A new drink: Finish later and Check in over the row | Add 6 beers; Check in → its sheet, no count; Finish later keeps the six on the draft |
| `form-place` | The same at a bar: only the fill moves, to Check in | The same |
| `form-added` | No camera under it, so the sheet stays and its title counts up. Typed, so no photo | Add something else → a blank form; View beer; Undo |
| `item` | An existing drink, from its page | Add 12 bottles |
| `no-cellar` | No row: there is no cellar for a bottle to be in. Check in leads | Add to catalog |

- `known` at a bar: the fill moves to Check in, as on the form.
- With the keyboard up on the form, the row hides and the button keeps its number.

## What changes in the app

- `capture/which-one/CaptureStrip.tsx`: the count control; no rail until the second photo; the sum
  counts bottles, not photos.
- `capture/SuccessSheet.tsx`: title, row and buttons as drawn; the "Rate it when you open it" line goes.
- `capture/which-one/PhotosSheet.tsx`: an added row opens its sheet. **Moved: the item page is one tap
  deeper from here**, through View beer.
- `capture/which-one/{WhichOneSheet,QuickAddSheet,BarcodeCard}.tsx`,
  `common/OnboardingWizard/{OnboardingItemForm,MatchList,TypeAheadRow}.tsx`: the row in the foot, the
  count passed always and not only for a reopened draft. **Moved: Not this and Check in go up to the
  drink** on In Home Cellar already. The barcode card adds one, then the strip.
- `item/AddToCellarActions.tsx`: the row in place of the stepper; 12 becomes 99. "Already open" reads
  "One is already open" past one, which is what it does today.
- `capture/import/CountField.tsx`: only desktop's grid keeps it.
- `add/` camera foot: at 320 the shutter covers "Type it" on the old grid; the columns give way.

## Server work

1. **Add N at once.** `addItemToCellar` makes one bottle. It needs `quantity` (1 to 99) or a list of
   client-made ids, all or none, and safe to send twice, so a retry cannot make ten.
2. **Set how many this add put in** (Make it 6, Make it 4): add the difference, or take the newest
   untouched ones out, all or none.
3. **Undo by batch id**, the same one Finish-many and Select-phone use: only bottles nobody has poured
   or moved since come out, and the answer says how many stayed.
4. The strip's landing returns the batch id and every bottle id it made.

`toFinish` drafts keep `quantity` already (`SaveDraftInput`): no change.

## Fixtures missing

None: `full` and `first-run` do. `adding` is board only. The steps name the controls drawn here, so
they run once built. `added`, `fewer` and `photos` draw a haul of five photos and their setup takes
one: a scenario that answers several photos in a row would close that.

## Rejected

- **A noun in the row.** At 320 there is no room, and the button says it better.
- **"Add 5 more".** The row said 6 and the button 5.
- **Asking before the photo**, beside "Add to Home Cellar ▾". It would stick to the next photo.
- **＋ that saves on each tap.** Five writes, five chances to fail, and Undo would mean one of them.
- **− and ＋ on the strip.** Check in and the count already share that row at 44 px.
- **One joined stepper box.** It groups well, but the app's stepper is two discs and a box everywhere.
