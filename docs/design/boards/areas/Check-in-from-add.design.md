# Check-in-from-add: say you're drinking it, from ＋

**For:** a beer in your hand at a bar, checked in from the photo, with no bottle going anywhere (FRESH-11).

**Built today:** ＋ knows a place (the second line of its title) and uses it only to send a menu. Every
ending of a photo is a cellar. The check-in sheet and its offers are built, and the sheet already takes
a starting place (`defaultPlace`, used by a menu's lines).

## The rule

Once the drink is known, the strip's second row has two buttons: **Check in left, Add right, always.**
Only the fill moves. After a check-in its spot stays empty, so a second tap there does nothing.

| | At home, in a shop, or anywhere the app isn't sure | At a bar, café or restaurant the app is sure of |
|---|---|---|
| Sure match | Lands in the cellar as today. The row reads Check in, then the count | **Waits.** Check in is solid, Add outlined |
| New drink | Add new is solid, Check in outlined | Check in is solid, Add new outlined |
| Which one? | A row adds, as today | A row says which one, then the strip asks |

**Sure means one of two things:** a place picked by hand in Home's Where are you? sheet, or one of your
own places within 25 m of a position read in this visit. Never a saved position, never a place page ＋
was opened from, and never when a cellar of yours that has a place is as near. "Not at a place" turns
it off. **Sure is exactly when the title's second line names the place,** so it shows before the photo.

**After one Add, the rest of the visit lands as at home.** Someone who buys one bottle there is buying.
What waited before still waits.

The title stays "Add to Home Cellar ▾" (L3). It names where Add goes; it is not a mode.

## Hierarchy

1 the photo, 2 the drink's name, 3 the solid button, 4 the other button, 5 the other photos, from the
second one on.

## Drinks that wait

- The rail counts them: **"2 to answer"**. Each is dim with a ? on the rail, and "Not saved yet" in Photos.
- In Photos they come first. A waiting row opens its two buttons in place; one is open at a time.
  Done is outlined while any wait.
- **Done leaves at once.** The page underneath says "2 in To finish", with Finish them. No confirm.

## What the check-in sheet has filled in

- **The drink**, with the photo at the head.
- **The photo you took**, as "1 photo". Tap to change or remove it.
- **The place, only when the title named it**, written over "Friends see this, its place and who was
  there". Otherwise Where is empty and offers the places near you, nearest first. This widens A287.
- **Now**, or the photo's time when the drink is finished later from To finish.
- Never stars or words. No field takes focus.

A drink the catalog doesn't have checks in too. The sheet says "New to the catalog"; its button makes
the entry and the check-in, and no bottle. Cancel makes nothing. If the read lacks something the kind
needs, the form comes first.

**In Home Cellar already and the form are drawn on Capture-Quantity** (`known`, `form`, `form-place`),
with Check in and the count row together.

## Doors

| Tap | Goes to |
|---|---|
| Check in (strip, Photos, form, In Home Cellar already) | The check-in sheet; nothing is saved yet |
| Add, Add new | Into the cellar at once, then the strip as at home |
| Check in (sheet) | Writes, back to the camera: `place-done` or `home-done` |
| Cancel, or outside | Closes; what was written is kept for this drink (L7) |
| Undo after a check-in | The check-in only. At a bar the strip asks again; at home the bottle stays |
| Undo after an add | The bottle only |
| Rate it 4; Open it | The toast's second action today (A285): your rating; the bottle opens |
| 1 beer ▾ | How many (Capture-Quantity) |
| Where | Places near you, search, or Not at a place (`unsaved-where`) |
| The rail | `photos` |
| A waiting row | Its two buttons, in place |
| Done | Where ＋ was tapped; what waits goes to To finish with its place and photo |
| Finish them | To finish |

## States

| State | What it draws |
|---|---|
| `home`, `home-sheet`, `home-done` | It lands; Check in over an empty Where; then Open it on the lead line and Check in's spot empty |
| `next-door` | At home with a saved bar as near: it lands, and no bar is named. Also "Not at a place" |
| `unsaved`, `unsaved-where` | At a bar that isn't one of yours: it lands, Undo and Check in are there; Where offers the bar |
| `place`, `place-sheet`, `saving`, `failed` | It waits; the place is filled in; Checking in; Try again |
| `place-done` | A pin and the stars given, not a tick: a check-in, no bottle. Add is still offered |
| `waiting`, `photos`, `done-waiting` | Two waiting; their buttons; where they went |
| `place-added` | The photo after an Add: it landed |
| `which-one`, `new`, `new-sheet` | A row answers which; Add new; New to the catalog |
| `no-cellar` | Nothing to add to, so Check in stands alone. A new drink keeps Add new, outlined |
| `offline`, `offline-sheet` | The photo waits as today and asks once read; the connection dropped after the read, and what was written stays |

- Under 380 wide the stars leave the strip and the photo button loses its words, so the place reads in full.
- No desktop state: the Add dialog's card gains the same two buttons in the same order.

## Settled by the lead (the owner may still overrule)

1. **A sure match waits at a bar**, only where the app truly knows you are there.
2. **The place is filled in** from a position read in this visit within 25 m, or a place picked by hand;
   otherwise it is offered, empty.

## What changes in the app

- `capture/where.ts`: for Label, the place counts only as above: 25 m in place of 150, no cookie
  position, no `placeId` from the page. Menu keeps today's place. **Moved: ＋ from a place's page no
  longer names that place on Label.**
- `capture/which-one/CaptureStrip.tsx`, `strip.ts`: the second row, no rail for one photo, the sum's words.
- `capture/batch/CaptureRun.tsx`, `settle.ts`: a sure match waits; one Add ends that for the visit.
- `capture/which-one/{WhichOneSheet,PhotosSheet}.tsx`: as drawn.
- `components/drink-log/LogDrinkSheet.tsx`: the drink at its head when opened from ＋, a starting photo
  beside the starting place, Where as wide as its place's name.
- The check-in's result shows on the strip and not in a toast, because the camera is still open.
- The page under ＋ shows the To finish toast after Done.

## Server work

1. **A check-in for a drink the catalog lacks:** the entry and the check-in together, or neither. Undo
   removes both, unless somebody else uses the entry; then it stays.
2. **The read's photo as the check-in's photo**, with no second upload.
3. **A draft that remembers its place and its photo's time**, so finishing it later can check in there.
4. **The place's kind** in what ＋ already asks for: today an id and a name. A shop behaves like home.
5. **Which of the person's cellars have a place, and where**, in the same answer.

## Fixtures missing

- A fresh position in `full`: `place` and its steps use `geolocation` at Lakeside Tap House and need it
  to be one of the person's places and no cellar's place nearer. `next-door` needs a cellar with a place
  within 25 m of a saved bar; `unsaved` needs a bar in the catalog that isn't theirs.
- A scenario that answers several photos in a row, for `waiting`, `photos`, `done-waiting` and
  `place-added`. They and the two above are `route: null` until then. `saving` is board only.

## Rejected

- A Check in mode beside Label, Menu, Recipe: a choice before the photo, and wrong half the time.
- "Check in" in the title's menu: it hides the verb and makes the next Add go nowhere.
- Waiting wherever a bar is within 150 m: every bottle of a case at home would ask.
- Landing in the cellar at a bar the app is sure of: a bottle nobody has, to be undone.
- A check-in that saves itself at a bar: friends would see it.
- One Check in button on a waiting row in Photos: bottles bought at a taproom would need two screens each.
- A confirm on Done: nothing is lost.
