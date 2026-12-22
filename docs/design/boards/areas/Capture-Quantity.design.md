# Capture-Quantity · design note

Say how many you are adding, from every way in, with nothing extra to do for one. CAPTURE-41.
State prop `state`, 16 states, phone only. Desktop keeps its count column (Add-desktop `sheet-count`).

## What a phone can do today

| Way in | Count today |
| --- | --- |
| Item page, Add to cellar | − 1 ＋, up to 12 (`AddToCellarActions.tsx`, `MAX_BOTTLES_AT_ONCE`) |
| A draft reopened from To finish | A number field, 1 to 99 (`CountField.tsx`), "Add 3 bottles" |
| A sure photo, a barcode, Which one?, In Home Cellar already, Type it, the form | One. Six beers are six adds |
| The +1 sheet | Says "+1 bottle", offers no more |

So half of it exists. This board draws one control for all of them and the three places it is missing.

## The rule

**The row only counts. The button under it writes, and says the number.** Nothing is saved by − or ＋,
so a slipped tap costs nothing and there is one write to undo.

- At one, every button reads as it does now and no tap is added.
- After an add, the row starts at what is in. The button says the difference: "Add 5 more",
  "Take 2 back out". At no difference it is "Snap another", or "Add something else" with no photo.

## Hierarchy

The photo, then how many went in ("+1 beer"), then the row, then one solid button.

## Components

- **The count row** (new as one component, made of kit parts; replaces the item sheet's stepper and
  `CountField` on the phone). Noun · ×6 · ×12 · − · number · ＋. 52 high, targets 44 or more.
  It is always the first line of the foot, over the button that adds.
  - The noun follows the kind: Beers, Bottles, Bags. Bags has no ×6 and ×12.
  - ×6 and ×12 set the number, they do not add to it. The one that matches is filled.
  - The number is a box: tap it for the number pad. Opening the sheet never opens the pad.
  - 1 to 99. At 99 ＋ is off and the noun says "99 at most".
- **The count control on the strip**: "1 beer ▾", outlined, on the strip's second row beside Check in (Check-in-from-add).
- The strip, the +1 sheet (`SuccessSheet`), Which one?, In Home Cellar already, the form, the Add to
  cellar sheet: all as they stand, with the row put in.

## States and doors

| State | Shows | Doors |
| --- | --- | --- |
| `one` | A sure photo landed one, as today | 1 beer ▾ → `how-many`; Undo takes it out |
| `how-many` | The +1 sheet, at one | Snap another → the shutter; View beer → the item page |
| `several` | ×6 tapped | Add 5 more → writes, closes, `added` |
| `typing` | The number pad; the two outlined buttons step aside | Add 23 more |
| `most` | 99 | − only |
| `adding` | The button is busy | none |
| `failed` | One line over the button; the 6 stays | Add 5 more tries again |
| `added` | "6 beers ▾", Undo | Undo takes all six out |
| `fewer` | Six in, set to four | Take 2 back out → `added` at four |
| `photos` | Each row says its count; "12 added" counts bottles | A row → its sheet; Undo → that row's bottles |
| `which-one` | The row under the hits; the hits say "Add 6" | A hit → adds, back to the strip |
| `known` | In Home Cellar already, set to three | Add 3 more; Check in → its sheet; Not this → the form |
| `type-it` | A match says "Add 6"; "Add 6 bottles" waits for the kind of spirit | A match → adds |
| `form` | A new drink | Add 6 beers; Finish later keeps the six on the draft |
| `item` | An existing drink, from its page | Add 12 bottles |
| `no-cellar` | No row: there is no cellar for a bottle to be in | Add to catalog |

Where the +1 sheet is the ending (after the form or Type it, with no camera under it) it stays open
after the add, its title counts up, and the button is "Add something else". Over the camera it closes,
because the strip says the same thing.

With the keyboard up on the form, the row hides and the button keeps the number.

## What changes in the app

- `capture/which-one/CaptureStrip.tsx`: the count control; the sum counts bottles, not photos.
- `capture/SuccessSheet.tsx`: the row; the "Rate it when you open it" line goes, to make room.
- `capture/which-one/PhotosSheet.tsx`: an added row opens its +1 sheet. **Moved: the item page is
  one tap deeper from here**, through View beer.
- `capture/which-one/{WhichOneSheet,QuickAddSheet,BarcodeCard}.tsx`,
  `common/OnboardingWizard/{OnboardingItemForm,MatchList,TypeAheadRow}.tsx`: the row in the foot, the
  count passed always and not only for a reopened draft. The barcode card adds one, then the strip.
- `item/AddToCellarActions.tsx`: the row in place of the stepper; 12 becomes 99. "Already open" reads
  "One is already open" past one, which is what it does today.
- `capture/import/CountField.tsx`: only desktop's grid keeps it.

## What the server must answer

1. **Add N at once.** `addItemToCellar` makes one bottle. It needs `quantity` (1 to 99) or a list of
   client-made ids, all or none, and safe to send twice, so `failed` can be true and a retry cannot
   make ten.
2. **Take N out at once**, by id, all or none. A bottle opened or moved since is refused by name.
3. The strip's landing must return every bottle id it made, not one.
4. `toFinish` drafts keep `quantity` already (`SaveDraftInput`): no change.

## Rejected

- **Asking before the photo**, beside "Add to Home Cellar ▾". It would stick to the next photo and
  add six of something else.
- **＋ that saves on each tap.** Five writes, five chances to fail, and Undo would mean one of them.
- **− and ＋ on the strip.** Check in and the count already share that row at 44 px.
- **A "How many?" question after each photo.** It costs everyone a tap for the few who bought six.
- **"Add a case".** Cases are 6, 12 and 24; ×6 and ×12 are plain.

## Fixtures

`full` and `first-run` do. The steps' setup names the controls drawn here, so they run once built.
`adding` is board only.
