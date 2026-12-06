# Capture-Place · design note (round A, part places · revised)

Capture's place steps: picking where you are, adding a place, quick add, what is still in flight,
and reopening a draft. State prop `start`; 15 states, all kept.

**To finish is one place, drawn on Add-bottle (RA-1, RA-11).** This board no longer draws that page.
It keeps the doors to it and the sheets a To finish row opens.

## What is primary

- `picker*`: the nearest place, the first row.
- `new-place*`: `Add and send`; after a failed save, `Try again`. Dim only while name or kind is missing.
- `quick-add*`: the `+1 bottle` button.
- `background`: the failed row's `Try again`.
- `resume`: `Add a bottle`. `resume-expired`: `Snap it again`. `resume-failed`: `Try again`.
- `to-finish`: the `To finish` row on the cellar.

## Components

- **Place row** (Map's row, kit-rules §4), 56 px: name line ending in the rank chip
  (`rk k{band} t-head num`) for a place you ranked, then `type · distance`
  (`Cocktail bar · Here`, `Brewery · 279 m`). `Here` is the distance under 25 m.
- **Kind chip** (Map's `.kchip`): a 20 px glyph and a `t-cap` word.
- **Who sees a new place:** `Only you see it until it’s checked`, the same sentence as Places-Place.
- **Quick add hit:** name, then the kit meta line `year · style · maker`
  (`2006 · Red wine · Bodega Norton`). No `×1`: the title says where it already is.
- **In-flight sheet** (`background`), titled `To finish`: a row is a title and a status line
  (`Too blurry` / `Failed · Just now`; `Reading` / `Just now`). A failed row has `Try again` and a
  dismiss; it has no chevron. Foot: `All to finish`.
- **Draft, reopened:** the read and one tap. Photo, name, where it goes, `Read from the label`,
  the kind chips, `Edit details`, then `Finish later` and `Add a bottle`. No form (RA-2).
- **Disabled look:** class `is-off` with `aria-disabled` (RA-4). The offline strip keeps the kit's `.off`.
- **Counts** through `count(n, pair)`; an empty cellar reads `Empty`.

## States

| State | Shows | Doors |
| --- | --- | --- |
| `picker` | Map's rows with rank chips, `Add a place` at the foot | row → sends the menu from that place |
| `picker-no-location` | `Location is off · Search by name · Open Settings` | Settings; Add a place |
| `picker-offline` | Kit offline strip over the rows | as `picker` |
| `new-place` | Empty form, primary dim | Full form → Places-Place `create` |
| `new-place-no-fix` | `No location, so no pin`, primary `Place the pin` | → Places-Place `create`, to pin |
| `new-place-failed` | Filled form, `Not added`, solid `Try again` | Try again |
| `quick-add` | `In Home Cellar already`, one hit, year chip | `+1 bottle`; Not this → the draft |
| `quick-add-looks` | `Which Tequila Corralejo bottle?`, two hits | `+1`; None, it’s new → the draft |
| `background` | The in-flight sheet over the camera | Try again; dismiss; menu row → Places-Menus; All to finish → Add-bottle |
| `resume` | A draft reopened from To finish | Add a bottle; Finish later; Edit details → Cellars-Bottles |
| `resume-expired` | `This read expired` | Snap it again → the camera |
| `resume-failed` | `Couldn’t read this label` | Try again; Type it → Capture-Camera |
| `to-finish` | The cellar with its `To finish 2` row, and a board note | row → To finish · Add-bottle |
| `to-finish-empty` | The cellar with no row, and a board note | none (Add-bottle draws the empty state) |
| `photo-not-saved` | Toast `Added, photo not saved · Retry` over the live camera | Retry |

## Jobs moved

- The **Needs details page** and its **finish-one-bottle sheet** are gone. What blocks landing is
  a row in To finish (Add-bottle); a missing optional field is asked on the bottle page's check card.
- The draft's **name, maker, style, strength, origin and barcode fields** moved behind `Edit details`.
- `Open it` on a failed row: the row had two ways to open; `Try again` and dismiss remain.

## Refined (2026-12-05)

Round 6 applies "Today, refined" (`STYLES-4-refined.md`). It changes the look only: all 15 states keep every control and word.
The shared layer is identical to Map's (RA-10).

- **Type.** Sheet titles ("Where's this menu from?", "Add a place", "Which … bottle?") are 24/28 300. The bottle name on the draft is 28/32 300.
  Section heads ("Near you", "To finish") are 20/24 300 in ink, and picker and hit rows are 17/22 400.
- **Outlines off containers.** Sheets, the To finish rows and the picker's rows are tone and space. Hit rows have no fill of their own,
  so `+1` sits on the sheet's card and is outlined at 3:1.
- **Controls keep a boundary.** Kind chips, the year chip, `+1`, Open Settings, Add a place, Back label and the fields all have an edge-2 outline.
  A selected kind or year takes the sel fill and an ink outline. Try again, Add a bottle, +1 bottle and Snap it again stay solid teal.
- **The camera** is a keep-dark subtree. Its side controls and mode switch take the 6 radius. The shutter and the discs stay round,
  and the carry tray's ghost sits on glass.
- **Shape.** The kind glyph wells are the 4 plate, and the error stripe's end is 6.
- **One control standard** (`r6/CONTROLS-STANDARD.md`): selected words are ink. A control fills raised while pressed, and a selected one stays sel.
  A run of place rows is one panel parted by hairlines. On the dock and in a sheet that panel is the card surface itself.
  No control sits on raised, so edge-2 serves everywhere.
