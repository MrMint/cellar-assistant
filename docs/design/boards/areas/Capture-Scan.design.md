# Capture-Scan · design note (decisions, part 1 · 2026-12-07)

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
| `to-label` | The router found a label: `Reading the label · Wine`. It goes on as Capture-Camera's `sure`. |
| `to-menu` | Moved into Menu, page 1 carried, `Looks like a menu`, Menu tab with the sparkle. |
| `to-recipe` | Moved into Recipe, the recipe read running, `Looks like a recipe`. |
| `cant-tell` | Strip: `What is it?` · `Finish`. |
| `cant-tell-sheet` | The ask-kind sheet with `Couldn’t tell from the photo`, the six kinds, then `Menu` · `Recipe`. |
| `scan-burst` | Nine photos mixed: added, which-one, failed, can't-tell, reading, routing. `3 to finish`. Overflowing is this frame. |
| `scan-burst-sheet` | The same nine as Photos rows. |
| `routing-off` | Today's modes, no Auto. Identical to Capture-Camera `add`. |

Error is Capture-Camera's: `bad-photo`, the failed row, and the no-feed pages. A failed router call
is drawn as can't-tell, not as a failed read (flagged to the lead).

## Doors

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

## Rules sibling boards keep

- Capture-Camera's vocabulary and rules, unchanged. The only new words are `Auto`,
  `Reading the photo`, `Looks like a menu`, `Looks like a recipe` and `Couldn’t tell`.
- The router never shows a number; it shows where the photo went.
