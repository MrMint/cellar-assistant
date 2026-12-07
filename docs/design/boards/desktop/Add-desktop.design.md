# Add-desktop · design note (desktop round, 2026-12-06)

Phone sources: `areas/Capture-Camera` (the run, the strip, the ask sheets) and `onboarding/Add-bottle`
(To finish, the draft, the shelf landing). Standard: `review-r7/D-STANDARD.md`. The rail, the header
field and the keys dialog are copied from `desktop/Home-desktop`. The shelf tile is copied from
`desktop/Cellars-desktop`, so the landing matches the shelf it lands on.

## What is primary

On a laptop the webcam can't read a label, so **Add is a 560 dialog built around a drop zone.** The
zone takes a drop, a paste (⌘ V) or "Choose photos", and "Type it" is an equal second button. Label,
Menu and Recipe are tabs. The run and the To finish rules are the phone's, unchanged:
- every photo becomes a row that reads, then asks, is added, or fails;
- whatever isn't settled stays in To finish.

## Which state draws what

| State | Draws |
|---|---|
| add | The dialog over the Home Cellar shelf: title "Add to Home Cellar ▾" (the cellar picker), Label · Menu · Recipe, the drop zone ("Drop label photos", "or paste them ⌘ V", Choose photos · Type it), then "Use the webcam" and "Import a spreadsheet" |
| add-drag | Six files dragged over the zone: the edge lights in `act-ink`, "Drop 6 photos", and a drag ghost with a 6 |
| add-run | After the drop: the zone shrinks to a strip ("Drop more, or paste"), a count "6 photos · 2 to finish · 2 reading · 2 added", then six rows, each Which one? / Failed / Reading / Added with Undo. Footer: "3 earlier to finish ›" and Done |
| add-which | Which one? inline in the dialog (back arrow): the read, Corralejo Reposado "Add", Corralejo Blanco "1 bottle in Home Cellar" "Add one more"; Finish later · None of these |
| add-webcam | The webcam, kept dark: the Zacapa read as a barcode card with Add, "Drop photos instead" and the shutter |
| add-menu | Menu tab, "Scan a menu": At Lakeside Tap House (Change), "Drop pages, photos or a PDF", two page thumbnails, "Send 2 pages" |
| add-recipe | Recipe tab, "Add a recipe": "Drop a recipe photo", Choose a photo · Paste it |
| add-offline | The run offline: "Offline · 4 waiting", rows "Waiting to send" |
| landed | The shelf after Add: "Added today 1" with Boon (New), the A to Z grid of 27 in six columns, the hover on tile 3 with the cursor drawn, and the toast "Added Boon Oude Geuze Mariage Parfait · Undo" |
| kept | The shelf after Done with two unsettled: the "5 to finish ›" row under the filters, and the toast "2 kept in To finish · View" |
| to-finish | Two panes. Left: the 720 list (5 rows, then Reading 1), with the first row selected (`ink` ring) and Boon hovered. Right: the 440 detail pane showing Which one? |
| to-finish-draft | California Square selected by keyboard (`act-ink` ring); the pane shows the draft, Name focused with "Check this", Back label · More fields, "Add a bottle" |
| to-finish-kind | Hay Loft Pils (typed) selected; the pane shows "New item", Kind "Pick one" with six kind chips, Suggest details, "Add an item" blocked with "Pick a kind first" |
| to-finish-empty | "Nothing to finish", Add an item; the rail's Add tooltip "Add N" is drawn |
| to-finish-loading | Skeleton rows and a skeleton pane |
| to-finish-error | "Couldn't load these", "Check your connection.", Try again |
| keys | The keys dialog over To finish: Anywhere; On To finish; In Add |
| bulk-drop | Advanced: twenty photos dropped. "20 photos · 4 to finish · 7 reading · 9 added"; the list scrolls inside the dialog; footer "4 to finish ›" · Done |
| bulk-queue | Advanced: To finish after the bulk drop (7, plus 7 reading); House Red is selected; the pane asks "What is it?" with the kinds on keys 1–6 and a J K hint |
| type-table | Advanced: Type it as an 880 table (Name, Kind, Year, Bottles). Five rows are matched, each with its match line; row 6 "Lindenhof" is open with its matches and "Add "Lindenhof" as new"; footer Tab / Return hints and "Add 5 to Home Cellar" |
| import-map | Advanced: Import a spreadsheet, 880. cellar-export.csv · 42 rows; "34 match · 5 new · 3 to check"; "Into Home Cellar ▾" (a picker, Q-30); a column map with the Kind menu open; eight preview rows; "8 go to To finish" and "Add 34 to Basement Racks" |

## Rail, header, overlays

- **Rail:** copied from Home-desktop. The current item is Cellars on the shelf and Home on To finish.
  To finish is reached from Home, and IA §9 puts its count beside Home.
- **Home count badge: removed (A87, RA-20).** The rail carries no count; To finish is reached from
  Home's row and the shelf's "n to finish" row. The lines below are history.
  Before: the To finish count sat on Home's glyph. It reads 3 before a run, 5 during
  one, 7 after the bulk drop and 2 on landed. It is hidden when the count is zero, and on the error
  and loading states. The accessible name is "Home, 5 to finish".
- **Header:** 76 tall. Back, the title 28/32 300 and the meta line, then the page's controls, then the
  320 field with "/" last. On the shelf the controls are A to Z and Tiles/Rows; on To finish, the
  cellar scope "Home Cellar ▾".
- **Dialog:** 560, centred on the content column (x 88–1440), with the scrim over everything. The two
  table jobs are 880 (see Departures).
- **Toast:** 460, centred on the content column, 24 from the bottom.
- **Detail pane:** 440 and `card`, under the header, on the right. The 720 list keeps its place at the
  left.

## Advanced jobs, and why each earns its place

1. **Bulk drop, then keyboard through the queue** (bulk-drop, bulk-queue). Desktop is where a
   person has a folder of label photos, from a phone roll, a merchant or an inventory day. The
   phone adds one bottle per shutter press; a drop of twenty is one gesture. The reads land in the
   same To finish list, and J/K plus 1–6 settle them without the mouse. That turns "photos in a
   folder" from a chore into a five-minute job. Nothing new is invented: the run, the rows and the
   asks are the phone's.
2. **Type it as a table** (type-table). The typed path on the phone is one item per form. At a desk
   with a receipt or a list, people type many at once. A table with Tab between cells, Return for a
   new row, and the catalog match under each name is the fastest honest shape for that. A matched
   row adds straight away; an unmatched one goes to To finish as "What is it?", as on the phone.
3. **Import a spreadsheet** (import-map). Collectors who arrive from another app or a spreadsheet
   have hundreds of rows. Without import, onboarding a real cellar means typing every bottle. The
   column map plus the same three outcomes (match, New, Which one?) reuse To finish for anything
   uncertain, so import never guesses silently.

I left these out: a two-up "compare reads" view (it adds nothing over the pane), and drag-to-reorder
To finish (the order is time, and nobody asked).

## Job map: phone job → desktop place

| Phone job (Capture-Camera, Add-bottle) | Desktop place |
|---|---|
| Shutter: shoot a label | Drop, paste, Choose photos (add); the webcam is one tap deeper (add-webcam) |
| Strip of shots and the Photos sheet | The run list inline in the dialog (add-run, bulk-drop) |
| Which one? / What is it? ask sheets | Inline Which one? in the dialog (add-which); To finish's pane (to-finish, to-finish-kind) |
| Barcode read | The webcam's barcode card (add-webcam). A dropped photo with a barcode reads the same way |
| Light (torch) | Not on desktop: no torch. **Moved: dropped for this platform** |
| Cellar picker (context chip) | The dialog title "Add to Home Cellar ▾" |
| Type it | "Type it", an equal button in the zone; on desktop it opens the table (type-table) |
| Menu mode: place, pages, Send | Menu tab (add-menu); "Drop pages, photos or a PDF" |
| Recipe mode: Snap, Paste it | Recipe tab (add-recipe) |
| No camera / camera blocked | Not a state: the drop zone works without a camera. The webcam's permission states are **not drawn** |
| Offline: shots wait | add-offline, "Waiting to send" |
| Toast "Added … · Undo" / "n kept in To finish · View" | landed / kept, 460 centred |
| Landing: Added today, the New tile | landed |
| To finish row → its verb (Finish, Add new, Retake; "Replace photo" on desktop, A89) | The same verbs on the rows; selecting a row opens it in the pane |
| Draft sheet: fields, Check this, Back label, More fields | The pane (to-finish-draft). The full form stays on the item page through More fields |
| "Add a bottle" / "Add an item" blocked until the kind is known | Same, with the reason "Pick a kind first" (to-finish-kind) |
| Finish later | In the dialog's Which one?. In the pane it isn't needed, because moving to another row keeps this one. **Moved** |
| Retake | "Replace photo" on desktop (A89): it opens the file picker |
| Per-row ×, Undo, More on To finish | Kept on the To finish page as on the phone; not drawn here (Home-desktop says the same) |

No job was silently dropped. Torch is gone for want of hardware. Finish later in the pane and
Retake's meaning are flagged.

## Doors

- **Rail:** Home, Cellars, Lists, Map and Me leave this board. Add opens the dialog (state add). Keys
  opens the keys dialog.
- **Dialog title ▾:** the cellar picker, a 280 popover; not drawn.
- **Choose photos:** the OS file picker. Drop or paste goes to add-run.
- **Type it:** type-table. **Use the webcam:** add-webcam. **Import a spreadsheet:** import-map.
- **Run rows:**
  - Finish opens add-which.
  - Replace photo opens the file picker.
  - Undo removes the add and the row says "Undone".
  - "3 earlier to finish ›" goes to to-finish.
  - Done closes the dialog and lands on the shelf: landed if everything was settled, kept if not.
- **Which one?:**
  - Add adds it (toast).
  - Add one more adds a bottle to the one in Home Cellar.
  - None of these goes to the draft.
  - Finish later keeps the row and closes.
- **Webcam:** the shutter shoots; Add on the barcode card adds; "Drop photos instead" returns to add.
- **Menu:** Change opens the place picker (Map's); Send 2 pages starts the menu read (the Menu board).
- **Shelf:**
  - A tile goes to the item page.
  - The heart toggles the favourite.
  - The "5 to finish" row goes to to-finish.
  - Toast View goes to to-finish; Undo removes the add.
- **To finish:**
  - Selecting a row shows it in the pane, and Return does the row's verb.
  - Back goes to Home Cellar; the scope ▾ opens the cellar popover.
  - Pane Add / Add one more adds it and selects the next row.
  - "Add a bottle" adds the draft.
  - Back label opens the back-label read.
  - More fields goes to the item edit page.
  - Suggest details runs the AI suggestion.
- **Type it table:**
  - Choosing a match fills the row.
  - "Add "Lindenhof" as new" keeps the name and moves to Kind.
  - "Add 5 to Home Cellar" adds the matched rows and sends the rest to To finish.
- **Import:**
  - Change file opens the picker.
  - A column button opens its menu.
  - "Into Home Cellar ▾" picks the cellar (it defaults to the cellar behind the dialog); "Add 34 to Home Cellar" adds the matches; the 8 others go to To finish.

## Accessibility

| Control | Role | Name | Announces |
|---|---|---|---|
| Rail Add | button, aria-haspopup=dialog, aria-keyshortcuts=N | "Add, into Home Cellar" | opens the dialog |
| Rail Home | link | "Home" (no count, A87) | — |
| Dialog | dialog, aria-modal | "Add to Home Cellar" / "Which one?" / "Type it" / "Import a spreadsheet" / "Keys" | focus to the zone |
| Title ▾ | button, aria-haspopup=listbox | "Add to Home Cellar, change cellar" | — |
| Tabs | tablist, tab aria-selected | "Label", "Menu", "Recipe" | — |
| Drop zone | button (opens the picker), and a drop target | "Drop label photos, or choose photos" | on drag-enter, a live region says "Drop 6 photos" once |
| Paste | handled on the dialog | — | "6 photos pasted" (live) |
| Run list | list, with a polite live region for the count | each row: name, status | "Added Ron Zacapa Centenario XO", "Too blurry to read" |
| Row verb | button | "Finish Tequila Corralejo", "Replace photo, too blurry to read", "Undo adding Norton Reserva Malbec" | — |
| Blocked primary | button, aria-disabled (class off) | "Add an item", described by "Pick a kind first" | — |
| To finish list | list; the selected row aria-current | row name and status | the pane is a labelled region, "Which one? Tequila Corralejo" |
| Kind chips | radiogroup "Kind"; radio with aria-keyshortcuts 1–6 | "Beer" … "Sake" | — |
| Type table | grid; cells are inputs; the name cell is a combobox with listbox | "Row 6 name" | "3 matches" |
| Column map | button aria-haspopup=listbox, option aria-selected | "Column 4 is Kind" | — |
| Webcam | region "Webcam"; shutter button | "Take the photo" | barcode read is announced |
| Toast | status | "Added Boon Oude Geuze Mariage Parfait" | Undo is a button inside it |
| Tile | a cover link; heart a toggle | "Boon Oude Geuze Mariage Parfait, New" / "Favorite …" | — |

Focus is a 2px inset `act-ink` ring. Row selection is a 2px ring: `act-ink` when moved by keyboard
(to-finish-draft), `ink` when clicked (to-finish).

## Keys

| Where | Key | Does |
|---|---|---|
| Anywhere | G H, G C, G L, G M, G P | Home, Cellars, Lists, Map, Me |
| Anywhere | / | The header field |
| Anywhere | N | Add (the dialog) |
| Anywhere | ? | Keys |
| Anywhere | Esc | Close what is on top |
| Add dialog | ⌘ V | Paste photos (anywhere on the dialog) |
| Add dialog | ⌘ O | Choose photos |
| Add dialog | T | Type it |
| To finish | J, K | Next, previous row (the pane follows) |
| To finish | Enter | The row's verb |
| To finish | 1–6 | Pick a kind, or the nth match |
| To finish | ⌘ Enter | Add it (the pane's primary) |
| Type it table | Tab, Shift Tab, Return | Next cell, previous cell, new row |

No collisions: Add's keys only fire with the dialog open, and To finish's only on that page. T does
nothing on the tier list's M, F or 1–5, because it is scoped to the dialog. The tier list's 1–5
and To finish's 1–6 never share a page.

## Departures from D-STANDARD

- **Type it and Import are 880, not 560.** They are tables. At 560, a Name column plus Kind, Year and
  Bottles leaves about 220 for names like "Ayinger Celebrator Doppelbock".
- **The cellar picker is in the dialog title.** On the phone it is a chip; a title button keeps the
  context visible without another row.
- **"Use the webcam" and "Import a spreadsheet" are ink navigation text with a chevron under the zone** (A88, O-4: they open another view). They are
  actions, but the zone and its two buttons are the job.

## Audits (2026-12-06, every state, both themes, 1440×900)

- The render audit (`rd-add-audit.ts`, adapted from `r8/r8-add-audit.ts`) checks:
  - text at 4.5:1 (3:1 at 24 px and up);
  - glyphs at 3:1;
  - control boundaries at 3:1, now reading inset box-shadow rings too.
- It covered all 21 states in both themes: **0 faults**. Two were fixed on the way:
  - The hovered glyph well read 2.63, `glyph` on `sel`; the glyph now uses `ink-3` on hover.
  - The Add box's ring read as missing because the audit ignored inset shadows; the audit was fixed.
- `board-shot check` on the full manifest: see the hand-back.

## What the app needs

- **Components:**
  - `DropZone`: drop, paste and choose, with a live region. It is shared with Home's drop.
  - `AddDialog`: a 560 ResponsiveDialog with the tabs and the run list.
  - `ToFinishSplit`: the list plus a 440 pane, with J/K and 1–6.
  - `TypeTable`: a grid of inputs plus a combobox per name.
  - `ColumnMap`: header menus.
  - `WebcamCapture`: getUserMedia plus barcode.
- **Keys:** N, ⌘ V, ⌘ O and T in the dialog; J, K, Enter, 1–6 and ⌘ Enter on To finish. Add them to
  the keys map in `nav.ts`.
- **Endpoints:**
  - **Batch upload:** today Capture uploads one shot at a time. Twenty files need concurrent
    presigned uploads and a queue the client can watch.
  - **Bulk add for the table:** many items in one mutation, returning which matched and which went
    to To finish.
  - **Spreadsheet import:** parse the CSV or XLSX, map the columns, match each row against the
    catalog, then add or queue each one. Its rows need an "imported" source on the draft.
  - **To finish count:** a field the rail can subscribe to.

## Not drawn

- The webcam's permission prompt, blocked and no-camera states.
- The cellar picker popover.
- Undo inside a run row after the toast has gone.
- An import that fails to parse.
- A drop of a non-image file.

## Questions for the owner

1. Does **Retake** keep its word on desktop, where it opens the file picker? "Replace photo" is the
   honest verb; the phone word keeps one vocabulary.
2. Is **Recipe's "Snap a recipe"** the right title on desktop, where nobody snaps? "Add a recipe"?
3. **Import into which cellar:** should the import let the person choose a cellar per row, or one
   cellar per file (as drawn)?
4. The phone boards disagree on the earlier-to-finish count: Capture-Camera says 2, Add-bottle 3.
   This board uses 3.
5. Should the rail's **To finish count** on Home exist at all (IA §9 implies it), or only the row on
   Home?

## Phase 5 (c) round (2026-12-06)

This section rules over the questions above; 1, 2 and 5 were settled by A89, A84 and A87.

- **Kinds on 1–6 in the queue (Q-29), kept.** A digit picks the nth choice in view: the nth star
  on an item page, the nth band on a list, the nth kind or match in To finish's pane. Each chip
  draws its digit, so the key is never hidden, and no page holds two digit scales at once. Letters
  were worse: Spirit and Sake share S, and K is already "previous".
- **Import goes into the cellar behind it (Q-30).** "Into Home Cellar ▾" is an outlined picker
  button (aria-haspopup listbox), defaulting to the cellar the dialog sits over, the same rule as
  the dialog title "Add to Home Cellar ▾". The primary follows it: "Add 34 to Home Cellar". One
  cellar per file; per-row cellars stay out (question 3).
- **Disabled primary (D15):** `raised` fill and `ink-3` words, never an opacity.
- **Count line (D18):** "27 bottles · 5 open".
- **Typed match on desktop.** `to-finish-kind` draws Hay Loft Pils asking its kind. By the phone's
  Q-19 rule, a typed name the catalog holds once leads with the match; this pane is the state after
  "It’s a different drink" (or a name with no match). Not redrawn; see the c-add notes.

