# Capture-Scan · design note (decisions, part 1 · 2026-12-07, revised after the critic round)

The one-shutter sibling of Capture-Camera. With the photo router on (plan D.3, `CAPTURE_PHOTO_KINDS`
LABEL · MENU · RECIPE · OTHER), the person shoots anything and the app decides where the photo
goes. Capture-Camera stays exactly as it is: it is this board's `routing-off`, and every label run
here goes on along Capture-Camera's own path (`sure`, `add-new`, `needs-you`, `ask-kind`).

## What is primary

The shutter, as on Capture-Camera. Routing never blocks it: a photo being routed is a thumb on the
strip, like a photo being read.

## Hierarchy

1. **Viewfinder and shutter.**
2. **The strip**, as on Capture-Camera. A routing photo reads `Reading the photo`; a label it found
   reads `Reading the label` with the kind under it (`Beer`).
3. **The shoot row**, unchanged: `Photos` · `Type it` · shutter · `Light` · `Done`.
4. **Modes:** `Auto` · `Label` · `Menu` · `Recipe`. `Auto` leads and is lit when the router is on.
   The manual modes stay where they were, one tap away. The tab the router chose carries the
   sparkle (its name: `Menu, chosen from the photo`).

## How a photo moves

| Router answer | What happens |
|---|---|
| LABEL | A label run on the strip. `Auto` stays lit so the burst goes on. From here it is Capture-Camera: `sure`, `add-new`, `needs-you`. |
| MENU | The camera moves into `Menu`, carrying the photo as page 1. The pill reads `Looks like a menu` with the sparkle. |
| RECIPE | The camera moves into `Recipe` and the recipe read starts. Pill `Looks like a recipe`. |
| OTHER, below the 0.9 floor, or the call failed | The strip asks `What is it?` (row `Couldn’t tell`). It never opens by itself. |

Tapping another mode corrects the router. A menu page moved to `Label` or `Auto` becomes a label run.

## States

| State | Shows |
|---|---|
| `scan` | Auto lit, no photos yet. Empty is this frame. |
| `routing` | One photo on the strip: `Reading the photo`, a thin bar. Loading is this frame. |
| `to-label` | The router found a label: `Reading the label · Wine`, and the segment moves to `✦ Label`, as Menu and Recipe do. It goes on as Capture-Camera's `sure`. |
| `to-menu` | Moved into Menu, page 1 carried, `✦ Menu`. The pill `✦ Looks like a menu` carries `Not a menu?`. |
| `to-recipe` | Moved into Recipe, the recipe read running (a bar and `Writing down ingredients`, no number), `✦ Looks like a recipe` with `Not a recipe?`. The side button is `Type it`. |
| `not-menu` | The correction: `Not a menu?` opens the kind sheet, from-line `✦ Looks like a menu`, the six kinds and `Recipe`, footer `It’s a menu`. A kind sends the photo to that label read. |
| `cant-tell` | Strip: the photo with a `?` badge, `What is it?` on its own line, `✦ Couldn’t tell` below, an outlined `Finish`. The whole line opens the sheet. |
| `cant-tell-sheet` | The ask-kind sheet: `What is it?`, `✦ Couldn’t tell`, the six kinds, then `Menu` · `Recipe` (a chef's hat, so it never reads as Sake's cup). |
| `scan-burst` | Nine photos mixed: added, which-one, failed, can't-tell, reading, routing. `3 to finish`. Overflowing is this frame. |
| `scan-burst-sheet` | The same nine as Photos rows. State is a badge on the thumb (`✓` added, `!` failed, `?` to answer); added rows drop `Added` and say only `2 bottles now` when it is a +1. Norton Reserva Malbec lands here as an exact match (RA-2). Header `3 to finish`. |
| `routing-off` | Today's modes, no Auto. Identical to Capture-Camera `add`. |

Error is Capture-Camera's: `bad-photo`, the failed row, and the no-feed pages. A failed router call
is drawn as can't-tell, not as a failed read (flagged to the lead).

## Doors

- `Not a menu?` / `Not a recipe?` on the pill → `not-menu`. `It’s a menu` keeps it in Menu.

- Strip `Finish` on a can't-tell photo → the kind sheet. A kind → that label read. `Menu` → Menu
  with the photo as page 1. `Recipe` → Recipe with the photo. `Finish later` → closes; the photo
  stays on the strip and in To finish.
- Mode tab → that mode; on a routed photo it also moves the photo (above).
- Everything else as Capture-Camera's doors.

## Accessibility

| Element | Name | Notes |
|---|---|---|
| Mode tabs | `Auto`, `Label`, `Menu`, `Recipe` | A routed tab adds `, chosen from the photo`. Four tabs at 12 px padding stay 44 px tall. |
| Routing thumb | `Reading the photo` | Live region as Capture-Camera's reading thumb. |
| Kind sheet second row | `Menu`, `Recipe` | Same 44 px cells as the kinds. |

## What I rejected

- **A hidden chooser** (shoot, then a sheet asks label, menu or recipe). Every photo would ask.
- **Dropping the manual modes.** The router can be wrong or off; the modes are its correction.
- **`Scan` as the fourth tab.** It names the act, not the choice; `Auto` says the app picks.
- **Moving the camera for a label.** A burst of labels must not leave Auto.
- **A coloured routed tab.** The sparkle marks what the AI did; teal is action only.

## The critic round (2026-12-07)

- **A sparkled tab is the router's choice and still sorts the next photo.** A tab the person taps is
  theirs and does not: `to-label`, `to-menu` and `to-recipe` light `✦ Label` / `✦ Menu` /
  `✦ Recipe`, and the shutter keeps routing; a tapped `Label` stops the sorting until `Auto` is tapped again.
- **Every sort claim carries the sparkle**: `✦ Looks like a menu`, `✦ Looks like a recipe`,
  `✦ Couldn’t tell`, on the pill, the strip, the rows and the sheets.
- **Trailing actions, per platform.** Phone: teal text with a 44 × 44 hit area, or the outlined
  `Finish` on the strip's ask line. Desktop: an outlined small button. One wording per row on both,
  except the failed row's verb (`Retake` on the phone, `Replace photo` on desktop, RA-20).
- **The strip is one target when it asks:** the lead photo, its badge, the question and `Finish`.
  The thumb rail holds at most five thumbs, then `+N`. With one photo it still shows that thumb,
  except when the ask line already leads with it (`cant-tell`): the same photo is never drawn twice
  in one strip.

## Rules sibling boards keep

- Capture-Camera's vocabulary and rules, unchanged. The only new words are `Auto`,
  `Reading the photo`, `Looks like a menu`, `Looks like a recipe` and `Couldn’t tell`.
- The router never shows a number; it shows where the photo went.
