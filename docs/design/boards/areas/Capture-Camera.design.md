# Capture-Camera · design note (round A, part add · revised 2026-12-04)

The camera that Add (+) opens. A photo is not a form to fill. It is a **run** that goes on by itself
while the person keeps shooting. The revision gave the camera one feedback surface (the strip), one
vocabulary shared with To finish, and one plain way out.

## What is primary

The shutter. Nothing a read does ever blocks it (N-19, N-28).

## Hierarchy

1. **Viewfinder and shutter.**
2. **The strip** `.qbar`, on the bottom edge of the viewfinder, from the first photo on. Its lead
   line names the last result and carries that result's one action. Under it: one 36 px thumb per
   photo and one sum (`2 to finish`, else `n reading`, else `n added`). The sum opens the Photos
   sheet.
3. **The shoot row**, five fixed slots: `Type it` · `Photos` · shutter · `Light` · `Done`. `Done`
   is a plain button and appears with the first photo.
4. **Modes:** `Label` · `Menu` · `Recipe`.

There is no toast while the camera is open. The strip says everything a toast said.

## The rule for a read (RA-2, N-26)

| The read | What happens | Strip line |
|---|---|---|
| Sure, and the catalog holds the item | It lands. | name · `Added to Home Cellar` (or `Added · 2 bottles now`) · `Undo` |
| Sure, and the catalog does not hold it | One tap, no form. Unanswered, it waits in To finish as `New`. | name · `New · Geuze · Boon` · `Add new` |
| Matches more than one catalog item | Asks. | maker · `Which one?` · `Finish` |
| Cannot tell what it is | Asks. | name · `What is it?` · `Finish` |
| Photo cannot be read | The next photo replaces it. | `Too blurry to read` · `Shoot it again` |
| A barcode the catalog knows | A card on the viewfinder, nothing added until tapped. | (card) name · meta · `Add` or `Add one more` |

An ask opens only from the strip, the Photos sheet or To finish. It never opens by itself while the
person is shooting. The full form is never the first thing shown; its doors are `None of these` and
`Type it`, both to the Add-bottle board.

## Components

- **Strip lead line** `.qlast`: mark, name on one or two lines, one status line, one action. The
  action is text (`Undo`, `Finish`) or, for `Add new`, a 44 px ghost button, because it is the one
  tap that adds.
- **Thumbs** `.qth`, in the order asks, reading, added (the same order as the sum and the sheet).
  Told by the photo and one centred mark, never by colour alone: an ask, a failed photo and a
  photo still reading are dimmed under their mark (failed is also blurred); an added photo is
  shown in full. The thumbs are not separate targets: the whole rail opens the Photos sheet.
- **Photos sheet** `Photos 6`: one count line (`2 to finish · 2 reading · 2 added`), then rows in
  the same order. A row is photo, name, one meta line, one status word and at most one action:
  `Finish`, `Add new`, `Retake`, `Undo`. Footer: `2 earlier to finish` (door to To finish), `Done`.
- **Ask sheet** `Which one?`: my photo, what the read is sure of, the catalog's look-alikes as rows
  ending in `Add` or `Add one more`. Footer: `Finish later`, `None of these`.
- **Kind sheet** `What is it?`: six equal buttons, none selected. Footer: `Finish later`.
- **Barcode card** `.bcard`: opaque card on the viewfinder with the matched item and one solid
  action. A second code replaces the first (`Replaced <name>`); the card survives closing and
  reopening the camera (N-21, N-22).
- **No-feed page** `.vf-st`: the kit's empty state (28 px glyph, one head, one line, one solid
  action, at most one quiet text action). It follows the theme.
- **Menu prompt card**: opaque; the menu paper ends above it.

## States

Kept from before round A: `add`, `first-ask`, `starting`, `blocked`, `no-camera`, `busy`,
`slow-start`, `carried`, `not-yours`, `menu`, `menu-location-off`, `menu-not-sent`,
`menu-no-reading`, `recipe-no-reading`, `wine`.

Round A:

| State | Shows |
|---|---|
| `sure` | One sure read of a catalog item has landed: the strip names it, with `Undo`. |
| `add-new` | One sure read of a new thing: `New · Geuze · Boon` · `Add new`. (Added in the revision.) |
| `bad-photo` | One photo failed: `Too blurry to read` · `Shoot it again`. |
| `barcode` | A barcode the catalog knows: the card, `Add`. (Added in the revision.) |
| `barcode-replaced` | A second code took its place: `Replaced Ron Zacapa Centenario XO`. (Added in the revision.) |
| `queue` | Shooting with six photos on the strip, `2 to finish`. |
| `queue-sheet` | The same six as rows. |
| `needs-you` | `Which one?` for the read that matched two tequilas. |
| `ask-kind` | `What is it?` for a read with no kind. |
| `queue-done` | All six added, each row with `Undo`. |
| `queue-offline` | No connection: `Waiting to send` · `Offline`, `4 waiting`, the shutter still live. |

Empty is `add`. Loading is a reading thumb and `starting`. Error is `bad-photo`, the failed row and
the no-feed pages.

## Theme

A page with no feed and no photo follows the theme: `first-ask`, `blocked`, `no-camera`, `busy`,
`slow-start`, `menu-no-reading`, `recipe-no-reading`. The live viewfinder, a carried photo and
`starting` stay dark in both themes (owner question W-18 is still open for the live feed). Sheets
over the camera follow the theme.

## Doors

- Strip sum → Photos sheet. Strip line `Finish` → that photo's ask sheet. `Add new` → adds it.
  `Undo` → removes it.
- Photos row: `Finish` → its ask; `Retake` → the camera, the failed photo dropped; `Undo`.
- `None of these` and `Type it` → the draft sheet (Add-bottle board).
- `Finish later` → closes the sheet; the photo stays on the strip and in To finish.
- `Done` or X with asks open → the cellar, toast `Kept in To finish` (or `n kept in To finish`) ·
  `Open` → To finish (Add-bottle board, `to-finish`).
- `2 earlier to finish` → To finish.
- Title chevron → where it goes (cellar picker).

## What I rejected

- **A toast for the first photo and the strip for the rest** (the first pass). Two surfaces said one
  thing. The strip starts with photo one.
- **`Done` as the last photo's thumbnail with a badge.** It read as "open camera roll".
- **Dropping the X now that `Done` exists.** `Done` appears only after the first photo; before
  that the X is the only way out. Both stay, and both do the same thing.
- **A second draft sheet on this board** (the one `Type it` opened when the camera was opened for
  one kind, with the old blocking floor). One draft sheet, drawn on the Add-bottle board.
- **`Retake` on the strip line.** The shutter is the retake. The line says what went wrong and what
  to do.
- **Adding a new thing to the catalog without a tap.** D25 stands (RA-2).
- **A teal ring on a thumb that asks.** Teal is action only; the thumb is a status.
- **A light live viewfinder.** A viewfinder is judged against the photo.

## Rules sibling boards keep

- One vocabulary for a photo or draft, here and in To finish. Status words: `Which one?`,
  `What is it?`, `New`, `Failed`, `Reading`, `Added`. Actions: `Finish`, `Add new`, `Retake`,
  `Undo`. A catalog row ends in `Add` or `Add one more`, never `+1`.
- `n to finish` counts asks and failed photos. It never counts a photo still reading.
- The place for everything unfinished is **To finish** (RA-1).
- Reading that is not available is `isn’t set up` (`Menu reading isn’t set up`).
- Nothing preselects a kind.
- Nouns follow the kit's table: `Add to Home Cellar` until the kind is known, then
  `Add a bottle to Home Cellar`.
- A control that can be blocked takes a class (`off`) and `aria-disabled`, never the `disabled`
  attribute (RA-4).
- An empty state's action is solid when it is the page's only way forward, and a ghost button when
  the page keeps its own primary.

## Refined (2026-12-05)

Round 6 folds "today, refined" (`style-explore/STYLES-4-refined.md`) into this board, plus the owner's
mid-round rule that controls still look like controls. Look only: no state, control or word changed.

- **The viewfinder stays dark in light theme**, as before. Sheets over it and the no-feed pages follow the
  theme.
- **Type.** Sheet titles (`Photos`, `Which one?`, `What is it?`, the not-yours sheet) are 24/28 at 300, −.015em.
  Row names on the strip, the Photos sheet, catalog rows and the barcode card are 16.5/22 at 400. An
  empty state's head is 20/24 at 300. A printed menu or recipe card keeps its printed type, because it
  is part of the photograph.
- **Containers lose their outline.** The sheet top loses its edge. The toast keeps today's edge, as the
  other areas do. The Photos sheet's rows and `Which one?`'s catalog rows are one `card` panel each,
  parted by inset hairlines (`r6/CONTROLS-STANDARD.md`).
- **Controls keep a 3:1 boundary.** Ghost buttons, `Done`, the kind buttons and kind chips have a 1 px
  `edge-2` outline on bg or card. On a raised surface the outline is `ink-3`. A selected chip is a `sel` fill with a
  1 px ink outline. A thumb that asks or
  failed keeps its ring, because the ring is the status.
- **Radii.** 4 for thumbs, tags and plates; 6 for controls, pills and the mode tabs; 8 for the strip,
  the barcode card, the menu cards and panels; 16 for sheet tops. The shutter and the 44 px discs stay
  round.
- **Spacing** is on the 4-8-12-16-24-32-48 scale on the strip, the barcode card, the menu cards, rows
  and the mode row.
- **No-photo thumbs** are one tonal well with the kind glyph, with no inner box.
- The board notes (`Board note ·`, the simulated camera) keep their dashed scaffold outline. They are not
  UI.
