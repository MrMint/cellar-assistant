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
- **Barcode card** `.bcard`: opaque card on the viewfinder with the matched item and one outlined
  `Add` (the live shutter adds it too, so the shutter stays the one solid). A second code replaces the first (`Replaced <name>`); the card survives closing and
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
  UI, and the stills hide them.

## Round 8 (2026-12-06)

Round 8 applies `review-r7/R8-STANDARD.md` to every state and fixes the findings that name this board.
No state, job, control or word is removed. Where a word changed, the old word's job is kept and noted
below.

### The one camera dock (R8 §5, L2-12, L3-18)

This board owns the dock. Capture-Place copies it, and Add-bottle uses it as it is.

- **Top row:** X at the top left, the title (the cellar picker) in the middle, `Light` at the top right.
  Where the device has no torch, an empty slot holds the place, so the title never moves.
- **Shoot row:** `Photos` and `Type it` sit left of the shutter, and `Done` sits right of it. `Done`
  appears with the first photo.
- Every control has a word under its glyph and a fixed place. Nothing in the dock moves between states.
- The status bar and the home indicator are white over the live camera. Over a sheet or a no-feed page,
  they are ink.

### New states

| state | what it draws |
|---|---|
| `blocked-help` | The `Turn on the camera` steps sheet, opened by `How to turn it on`. It has three steps and `Done` (L2-05). |
| `queue-sheet-pressed` | The Photos sheet with its first row held: a raised fill, and the hairlines either side hidden (R8 §2, L1-05). |
| `add-new-busy` | The strip's `Add new` in flight: a 16 px spinner in place of the label, with `aria-busy` (R8 §3, L1-19). |
| `pick-cellar` | The title's cellar picker as picker rows with a trailing radio, in a `listbox` (R8 §2). |

### Words changed, and why

- **Blocked camera.** The lead is now `Use a photo`; `How to turn it on` opens the steps sheet. A web app
  cannot open the phone's Settings, so `Open Settings` was a dead door (L2-05). The body still says
  `Turn it on in Settings to scan.`
- **Retries are outlines.** `Try again` on `busy` and `slow` is a ghost button: a retry is an outline,
  and a way forward is solid (R8 §4).
- **Recipe card.** `Open Recipes` becomes `Write a recipe`, because "Open" is only for opening a bottle
  (R8 §5). The door is the same: the recipe editor, with the card read in.
- **Toasts** say `View` where they used to say `See it` or `Open` (L1-04, L1-17). Undo stays Undo.
- **Photos sheet rows** read as "Photo 3 of 6, reading" to a screen reader (L4-13).

### Doors, per row type (R8 §2)

- **Page row** (a photo added, on the Photos sheet): an `<a>` to the item's page. The 16 px ink-3
  chevron is on the strip's added card.
- **Sheet row** (a photo that asks, on the Photos sheet): a button with `aria-haspopup="dialog"` and no
  chevron. It opens `Which one?` or `What is it?`.
- **Picker row** (`pick-cellar`): `role="option"` with a trailing 22 px radio. The tap picks and closes.
- **Action row** (the strip's `Add new`, `Add it`, `Retry`): the teal verb is the action. The card's body
  opens the draft, and the verb adds (RA-17 §8). See the owner question in the report.

### Empty and error frames (R8 §4)

The no-feed pages (`no-camera`, `blocked`, `busy`, `slow`) use the kit's empty frame. Each has a 48 px
glyph in a 96 px card disc, a head at 20/24 and weight 300, one line of body, and one action. A way
forward is solid; a retry is an outline.

### Accessibility

| control | role and name | notes |
|---|---|---|
| Shutter | button, `Take the photo` (`Shoot this page` for a menu) | dimmed by class, never `disabled`: a `raised` disc in an `ink-3` ring, never an opacity (D15) |
| `Light` | button, `aria-pressed` | top right; absent with no torch |
| `Photos` | button, `Choose from your photos` | opens the system picker |
| `Type it` | button | opens the search sheet; it is `Paste it` in recipe mode |
| `Done` | button | appears with the first photo |
| Title | button, "<cellar>, change where it goes", `aria-haspopup="listbox"` | opens `pick-cellar` |
| Picker rows | `option`, `aria-selected` | in a `listbox` labelled `Add to` |
| Photos sheet rows | button; `aria-haspopup` on rows that ask | label "Photo n of m, status" |
| Busy `Add new` | button, `aria-busy="true"` | the label stays in the tree; the spinner is hidden from it |
| Status bar, home indicator | `aria-hidden` | drawing only |

Contrast was audited on every state in both themes. Text is at least 4.5:1, and glyphs and boundaries
are at least 3:1. The picker's unselected radio ring is 1.5 px `ink-3`, per R8-STANDARD §2 as revised in
round 8: 7.1:1 on card in dark, 6.9:1 in light. The selected radio's check is `on-act` ink on the act fill
(6.7:1 dark, 5.7:1 light). The audit's 2.83:1 was a white check on the dark act fill.

### Browser limits (L2-18)

- **iOS file picker.** `Photos` opens iOS's own menu (Photo Library, Take Photo, Choose File), not the
  library directly. The board draws the result, not that menu.
- **Torch.** Some Safari and Firefox tracks have no torch control. `Light` is then absent, and its slot
  stays empty.
- **Paste.** iOS shows its own Paste bubble before a web page can read the clipboard, so `Paste it` in
  recipe mode costs a second tap there.
- **Settings.** A web app cannot open Settings; this is why `blocked-help` exists.

### Desktop (next round) (L5-16)

From `md` up, the camera becomes a 560 px dialog:
- a drop zone that also takes a paste;
- `Choose photos` as the lead, and `Type it` beside it;
- the modes (bottle, menu, recipe, barcode) as tabs across the top;
- the Photos list inline under the drop zone, not in a sheet.

The live viewfinder appears only where a webcam is granted. Not drawn this round.

### Scrolled stills

A board cannot hold a scroll position in a render, so a scrolled state is drawn as a still with a
static offset class on the scroller. The live app scrolls.

## Round 8 sweep (2026-12-06)

- **Tab bar (RA-18 (1)).** Five slots, copied from kit-rules `tab-bar`: Home · Cellars · ＋ · Lists · Map, 64 + 34 px. The lit tab has a `sel` pill behind its glyph, a 700 ink label and `aria-current="page"`; the pill parts from the bar at only about 1.5:1, so the label weight and `aria-current` carry the state. Each tab is a link.
- **＋ is neutral (owner, 2026-12-06).** Same size and shape (56×44, r8), `raised` fill, a 1.5 px `ink-3` ring, the glyph in `ink`; pressed fills `sel`. Teal on a page now means only that page's main action.
- **Lit tab.** The camera states draw no tab bar. The only bar on this board is the cellar page behind the camera (`not-yours`, and after the camera closes): Cellars is lit. ＋ is named "Add, into Home Cellar" ("Add" on Maya's cellar).
- **More and Me.** The More and Me slots are gone. More's rows moved to their areas (RA-18 (2)); Me is the avatar on a tab root. The cellar page is pushed, so it has no avatar.

## Phase 5 (c) round (2026-12-06)

- **Dimmed shutter.** `starting`, `menu-not-sent` and `no-camera` draw the shutter as a round
  `raised` disc in a 3 px `ink-3` ring (D15: never an opacity). The shared `.off` pill rule had
  been padding it into a tall oval.
- **Tokens.** `--dng` (dark), `--act` and `--skel` (light) take the app's values.

