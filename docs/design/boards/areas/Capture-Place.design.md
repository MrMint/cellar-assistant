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
| `resume` | A draft reopened from To finish | Add a bottle; Finish later; Edit details › (ink text with a chevron, O-4) → Cellars-Bottles |
| `resume-expired` | `This read expired` | Snap it again → the camera |
| `resume-failed` | `Couldn’t read this label` | Try again; Type it → Capture-Camera |
| `to-finish` | The cellar with its `To finish 2` row, and a board note | row → To finish · Add-bottle |
| `to-finish-empty` | The cellar with no row, and a board note | none (Add-bottle draws the empty state) |
| `photo-not-saved` | Toast `Added, photo not saved · Try again` over the live camera | Try again (retries in place) |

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

## Round 8 (2026-12-06)

R8-STANDARD applied. The camera dock is copied from Capture-Camera (L2-12, L3-18, L5-18).
- Rows: 54 status bar, 44 top row (× in a 56 slot, centred title, an empty 56 slot where Light goes, since this board has no torch), and 50 modes (Label · Menu · Recipe).
- The 96 px shoot row holds Photos · Type it · the 76 shutter · an empty slot · Done. Done is outlined after the first photo. Then the 34 inset.
- Menu mode puts the Send tray in Done's slot. Recipe relabels "Type it" as "Paste it".
- The status bar and home indicator are white over the camera.

- **Picker (L1-02, L3-12, L4-04).** A panel listbox of rows (`role="option"`, `aria-selected`).
  - Each row has a 22 px trailing radio: a 1.5 px `ink-3` ring; selected is an `act` fill with an `on-act` check and an `act-ink` edge.
  - The band word is in the meta. There is no rank chip.
  - A tap picks and closes. There is no "Use this place" footer, so the flow is unchanged.
  - `picker-pressed` (new) shows a row raised under the finger.
- **No location (L2-05).** Empty frame. "Search by name" is the solid primary; "How to turn it on" is a text button.
  - It opens `picker-location-help` (new), a steps sheet: 1 Open Settings; 2 Privacy & Security, then Location Services; 3 Safari Websites: While Using the App.
- **Empty and error (L3-19, L3-17).** The picker's none and error states use the 48-in-96 disc. Retry is an outline; `resume-failed` has an outline "Try again".
- **Which one? (L1-13).** Copied from Capture-Camera: hits with "Add one more", footer "Finish later" and "None of these". "+1" is gone.
- **Toasts (L1-17).** Words are Undo or View, plus Try again on a failure toast. Review, See why and See it became View; `photo-not-saved` keeps Try again (sweep, below).
- **Queue (L4-13).** Rows read "Photo 3 of 6, reading".
- **New place (L2-06, L1-19, L2-08).** New steps:
  - `new-place-keys`: keyboard, caret in the name.
  - `new-place-busy`: "Adding", spinner, `aria-busy`.
  - `new-place-draft`: reopened with the draft.
- **New steps:** `picker-pressed`, `picker-location-help`, `new-place-keys`, `new-place-busy`, `new-place-draft`.

**Doors**
- Picker row: picks the place and closes the sheet (pick; radio, no chevron).
- "Add a place": opens the new-place form in the same sheet.
- "Search by name": focuses the search field.
- "How to turn it on": opens the steps sheet.
- To finish row: reopens that photo's sheet (sheet).
- "Reading the menu" row: pushes the menu scan (page; chevron).
- "All to finish": pushes the To finish list.
- Toast View: pushes the bottle page.
- Shutter: takes a photo. Done: closes the camera to the cellar. Photos: opens the photo picker.

**Accessibility**

| Control | Role | Name pattern | Announces |
|---|---|---|---|
| Picker | listbox | "Where’s this menu from?" | — |
| Picker row | option, `aria-selected` | "{name}, {band}, {kind}, {distance}" | selected or not |
| Shutter | button | "Take photo" | — |
| Mode | radio in a radiogroup | Label, Menu, Recipe | selected |
| Queue row | button | "Photo {n} of {N}, {reading or failed}" | opens a dialog |
| Add and send (busy) | button, `aria-busy` | "Adding" | busy |
| Disabled submit | button, `aria-disabled` | "Add and send" | its reason, via `aria-describedby` |
| Toast | status | Undo or View | polite; pauses on focus |

**Desktop (next round)**
- The camera stays phone-only. On desktop, Photos (file pick) is the primary, and the picker is a dialog.

## Round 8 sweep (2026-12-06)

- **Tab bar (RA-18 (1)).** Five slots, copied from kit-rules `tab-bar`: Home · Cellars · ＋ · Lists · Map, 64 + 34 px. The lit tab has a `sel` pill behind its glyph, a 700 ink label and `aria-current="page"`; the pill parts from the bar at only about 1.5:1, so the label weight and `aria-current` carry the state. Each tab is a link.
- **＋ is neutral (owner, 2026-12-06).** Same size and shape (56×44, r8), `raised` fill, a 1.5 px `ink-3` ring, the glyph in `ink`; pressed fills `sel`. Teal on a page now means only that page's main action.
- **Lit tab.** The camera states draw no tab bar. The bar shows only on the cellar page behind the camera (`new-place-draft`, `to-finish`, `to-finish-empty`): Cellars is lit. ＋ is named "Add, into Home Cellar".
- **More and Me.** The More and Me slots are gone; Me is the avatar on a tab root. The cellar page is pushed, so it has no avatar.
- **Failure toast.** `photo-not-saved` says `Added, photo not saved · Try again`. Try again retries the upload in place and ends in `Photo saved` (lead ruling, R8 §4 amended). This replaces round 8's View.

## Phase 5 (c) round (2026-12-06)

This section overrides anything above that disagrees. It replaces these older lines: "`quick-add*`: the `+1 bottle`
button", the `quick-add` and `quick-add-looks` rows (`+1 bottle`, `+1`), the `Cocktail bar · Here` example, the dedupe
radius, `Back label` in the draft's controls, the in-flight sheet's row titles, the `to-finish` and `to-finish-empty`
rows, and "Full form".

- **One add-a-place form (Q-102).** `new-place*` and Places-Place `create` share their parts in one order: title and its
  control, a pin line with the pin glyph, the name field ("Name of the place", no separate label), "Already on the
  map?", the six kinds, "More kinds", the address row with "More details", the hint (centred), the primary at full
  width. They differ only where the truth does: here the control is a back chevron (the form is a step inside the
  picker sheet), the pin line says "Pinned · ±12 m" (no map to drag), and the primary is "Add and send" (adding also
  sends the menu). "Full form" is gone: "More details" opens the same details form. The address is the nearest cast
  address within 180 m of the pin, as Places-Place's lookup: 350 E Johnson St (The Gilded Lily is 35 m away).
- **Disabled "Add and send"** is the raised fill with ink-3 words (D15, A68), never 40 % opacity.
- **"Already on the map?" rows have no chevron (D9):** a tap picks that place and closes the sheet. The nearby check
  counts your own pending place (D8), within 2 km, three at most.
- **Which one? (quick-add, quick-add-looks).** The verb is "Add one more"; "+1" and "+1 bottle" are gone (L1-13).
- **Distances.** No place in the cast is under 25 m from where you stand, so no row reads `Here`; The Gilded Lily reads
  35 m.
- **Back label** lives in the details form (Cellars-Bottles), not in the reopened draft.
- **In-flight rows** are titled "Reading the label" and "Reading the menu".
- **To finish (D7).** `to-finish` draws the cellar's To finish row only ("2 to finish", what waits, chevron); the To
  finish page is Add-bottle's `to-finish` (RA-1: one place). The manifest pairs this step with `/to-finish`, as
  Add-bottle's. `to-finish-empty` draws the cellar header with no row; the empty cellar is Cellars-Shelves'.
- **Needs details folds into To finish and the bottle page (Q-103).** There is no Needs details list. What blocks a
  bottle from landing (Which one?, an unknown kind, a failed photo) is a To finish row; a missing optional field (style,
  strength, vintage) is asked on that bottle's page, in its check card. RA-1 and RA-11 make To finish the one place for
  anything in flight; a second backlog beside it would split that. Job moved: working through many bottles' missing
  fields in one pass (flagged for the lead).
- **No map pins on this board,** so A65's rank-tag rule has nothing to change here.
