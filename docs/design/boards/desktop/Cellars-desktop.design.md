# Cellars · desktop

Desktop round, 2026-12-06. 1440×900, dark first, both themes. Standard: `review-r7/D-STANDARD.md`. The rail,
header, keys dialog, toast, dialog frame and detail pane are copied from `Home-desktop` (its `rail` and `keys`
states), at its values. Phone sources: Cellars-Shelves, Cellar-flow, Cellars-Bottles, Cellars-Pour.
Data: fixture `full` as test@test.com (`first-run` for `index-empty`, `empty-cellar` for `shelf-empty`), from those
boards' casts. Static stills, one per state, written by the generator (`rd-cellars-build.py`, scratch).

## States (27)

| Step | What it shows |
|---|---|
| index | Cellars index: title, Cellars · Recipes segment, New cellar, search. Drink soon (79) as one panel of three with See all as ink text and a chevron (O-4), Yours (8) in four columns in last-activity order, From friends (2) below the fold |
| index-hover | Pointer on Home Cellar: card fill `raised`, photos at 1.03 |
| index-loading | Skeletons for Drink soon and eight cards |
| index-error | "Couldn’t load your cellars", outline Try again |
| index-empty | first-run: the starter My Cellar (made at sign-up) as one "Empty" card under Yours 1, then "Nothing in My Cellar yet" and a solid Add an item; New cellar stays outlined in the header (Q-32) |
| index-new | New cellar dialog (560): Name focused, Who sees it (Friends), Co-owners None; Make cellar disabled with its reason |
| shelf | Home Cellar as tiles, six columns (D-STANDARD formula), filter bar: Open, kind strip with counts, Select, Arrange (A–Z), Tiles / Table |
| shelf-hover | Pointer on the first tile: photo at 1.03 |
| shelf-arrange | Arrange popover (280) under A–Z: Show, Group, Sort as one single choice (picks on tap), Jump to a letter |
| shelf-pane | Space on the focused tile: the 440 pane (photo, name, stars, level, Check in, Pour…, Open the page); grid reflows to four columns; keyboard ring `act-ink` |
| shelf-loading | Skeleton filter bar and tiles |
| shelf-empty | empty-cellar, Gift Closet: "Nothing in Gift Closet yet", solid Add an item |
| shelf-error | "Couldn’t load Home Cellar", outline Try again |
| keys | Keys dialog: Anywhere (Home's list) and On this page (the shelf's keys, H Favorite last) |
| select | Multi-select: the bulk bar replaces the filter bar; four tiles ticked (ink ring); every tile shows its checkbox |
| select-move | Move to… menu: the other seven cellars with counts, New cellar… |
| select-moved | Four moved: 23 bottles, Wine 17, toast "Moved 4 to Basement Racks · Undo" |
| table | Table view, sorted by Added (newest first, `aria-sort`); columns Name, Kind, Vintage, Maker, Rating, Left, Added; row hover |
| table-edit | Inline rating on Vietti (unrated): five-star editor in the cell at 3.5, focus ring `act-ink` |
| item | Ridge Lytton Springs in two columns: left 400 (photo plate, title, maker, your rating and heart, note, bottle card with Check in, Open one, the cellar row); right 720 (description, facts, Your rank, Your log, Friends and everyone) |
| item-checkin | Check in dialog (560) |
| item-bottle | This bottle dialog (560): dates, where it lives, price, move to another cellar |
| item-add | Add to cellar dialog (560): cellar, vintage, bottles stepper, Already open, Add the 2019 |
| item-pour | After Open one: Pour popover under Pour…: 80% left · pouring 150 ml, gauge with the two cells being poured outlined, four amounts, Pour 150 ml |
| item-menu | More menu (popover) with key hints; Delete this bottle in danger text |
| item-band | Band popover on the rank row: five bands with counts, Exact position…, Remove from list |
| item-loading | Two-column skeleton |

Hover, focus and pressed for the rail are Home-desktop's (`rail` state) and are not repeated here.

## Advanced jobs (three of four)

1. **Multi-select with a bulk bar (move, finish, add to a list)** (`select`, `select-move`, `select-moved`). Upkeep is
   batch work: moving a case to the basement or finishing a party's empties takes 4–12 trips through the phone's
   bottle sheet. X, Shift-click and ⌘A make it one pass. Move is undone from the toast, so there is no confirm.
2. **Table with sortable columns and inline rating** (`table`, `table-edit`). At a desk the owner compares
   (vintage, maker, what's left, what's old) and catches up on unrated bottles. Only the rating is editable in
   place, because it is the owner's own verdict and needs no form. Catalog fields (vintage, maker) stay on the
   page's Edit details: see the owner questions.
3. **List with a 440 detail pane** (`shelf-pane`). Replaces the phone's hold-to-peek and the old quick look; the
   app already has `DesktopPane`. Space peeks, arrows walk the shelf with the pane open, Enter opens the page.

Not drawn: **drag bottles between cellars**. Bulk Move does the same job with the keyboard and with undo; a drag
needs every target cellar on screen, which the shelf does not show.

## Job map (phone job → desktop)

| Phone job (board · step) | Desktop |
|---|---|
| See my cellars, open one (Shelves · index) | index grid; a card is a link (⌘-click opens a new tab) |
| Drink soon, See all (Shelves · index, RA-18/19) | index, top panel; See all opens a filtered cellar list (not drawn: see needs seed) |
| Cellars · Recipes (RA-18) | header segment; Recipes opens on Make now (Recipes area) |
| New cellar, keyboard, busy (Shelves · add, add-keyboard, add-busy) | `index-new` dialog; busy is the primary as a spinner, as on phone |
| Edit / delete a cellar, refused (Shelves · edit, edit-refused) | shelf header Edit → the same form as a 560 dialog; Delete inside it as text, its confirm a 440 dialog. Not drawn |
| Share a cellar, share code (Bottles · share, share-code) | shelf header Share → 440 dialog. Not drawn |
| Friend's cellar (Shelves · friend; index friends) | From friends cards → a read-only shelf (no Select, no Edit) |
| Browse a shelf, filter by kind / open (Shelves · shelf; Cellar-flow · shelf) | `shelf` filter bar |
| Arrange: finished, by maker, sort (Shelves · arrange, by-maker, finished) | `shelf-arrange` popover; By maker groups the grid and the table under maker heads |
| Shelf as rows (Cellar-flow · list) | `table` |
| Search a cellar, no match, elsewhere (Shelves · no-match, elsewhere) | header field "Search Home Cellar" ( / ); no-match and elsewhere draw as on phone inside the content column |
| Makers, maker page, new maker (Shelves · brand*, maker*) | reached from an item's Maker link and from search; phone layouts at 720. Not drawn |
| Quick look / hold to peek (Cellar-flow · item, item-more) | `shelf-pane` |
| Item page (Pour · page, page-more; Bottles · page, wine, many) | `item`, two columns |
| Check in / log a drink, draft, busy (Pour · log, log-*) | `item-checkin` dialog |
| Rate after the last pour (Pour · rate) | the same Check in dialog, opened by the pour that empties the bottle |
| This bottle: dates, price, where, move (Bottles · bottle row) | `item-bottle` dialog |
| Open one, Pour…, last pour, finish ask (Bottles · open-bottle, finish-ask; Pour · pour, last-pour) | `item-pour` popover; the last pour asks "Finished it?" inside the popover |
| Tea Steep…, coffee Brew…, beer no verb (Pour · tea; RA-19) | same row, the verb changes; the popover holds the steeps or brews |
| Add another / rebuy, other vintage (Bottles · add, wine, rebuy) | `item-add` dialog; toast "Added · Undo" |
| Your rank, band, removed (Pour · band, band-removed) | `item-band` popover; removal toasts with Undo |
| Your log, edit an entry (Pour · your-log) | right column; an entry opens the Check in dialog, filled |
| Friends and everyone (Pour · friends) | right column rows → the ratings page |
| Freshness / drinking window (Pour · freshness, freshness-error) | This bottle dialog (Drink from / until) |
| Item menu: add to a list, share, add photo, edit details, delete (Bottles · menu, delete) | `item-menu`; Delete confirms in a 440 dialog (solid danger only there) |
| Photo, denied, failed, help (Bottles · photo*) | Add photo plate; the camera stays full-window (Bottles' desktop note); denied and failed as dialogs |
| Edit details, check (Pour · edit, edit-check) | its own page at 720, unchanged |
| Visitor view (Pour · visitor) | the same two columns without the bottle card and rank |
| No bottles, no cellar, cellar list errors (Bottles · none, nocellar, cellars-*) | the bottle card reads "No wines" with Add a wine; the cellar picker in Add to cellar shows its own loading, error and none |
| Recipe draft / private (Bottles · recipe-*) | right column, below the log, as on phone |
| Loading / error of page and bottles (Pour · loading; Bottles · bottles-*) | `item-loading`; a bottle-card error keeps the left column and retries in place |

Moved deeper on desktop: none. Unplaced: none. Placed but not drawn: the edit, delete and share cellar dialogs,
makers, no-match, the finish ask, photo errors (listed above).

## Doors

| Control | Goes to |
|---|---|
| Rail | Home-desktop's doors |
| Cellars · Recipes | Recipes, Make now |
| New cellar | `index-new` |
| Drink soon row / See all | the item page / a cellar list filtered to drink soon |
| Cellar card | its shelf (`shelf`); a friend's card → their shelf, read-only |
| Back (shelf) | Cellars index; (item) the cellar it was opened from |
| Share / Edit (shelf) | share dialog / edit-cellar dialog |
| Open, kind strip | filter in place |
| Select | `select` |
| A–Z | `shelf-arrange` |
| Tiles / Table | `shelf` / `table` |
| Tile, table row | the item page (link; ⌘-click opens a new tab); Space → `shelf-pane` |
| Heart on a tile | toggles Favorite in place |
| Rating cell | `table-edit` |
| Move to… / Finish / Add to a list | `select-move` / finishes with an Undo toast / the list picker (Social-Lists) |
| Pane: prev, next, expand, close, Check in, Pour…, Open the page | walk the shelf / page / close / `item-checkin` / `item-pour` / page |
| Add photo plate | camera (full-window) |
| Maker link | maker page |
| Your rating / note | `item-checkin` |
| Check in | `item-checkin` |
| Bottle row / Open one / Pour… | `item-bottle` / opens, with toast "Opened · Undo" / `item-pour` |
| Cellar row | that shelf |
| Rank row | `item-band` |
| Log entry | Check in dialog, filled |
| Friends / Everyone | ratings page |
| More | `item-menu` |

## Accessibility

| Element | Role | Name | Notes |
|---|---|---|---|
| Cellars · Recipes | tablist / tab | "Cellars", "Recipes" | aria-selected |
| Cellar card | link | "Home Cellar, 27 bottles · 5 open" | mosaic aria-hidden |
| Drink soon row | link in list | "<name>, Sealed · ended Jan 2011" | |
| Kind strip | radiogroup / radio | "Wine, 21" | count over label |
| Open | button, aria-pressed | "Open only, 5" | |
| Tiles / Table | radiogroup | "Tiles", "Table" | |
| Tile | link (cover) + buttons | "<name>, Open · 50%, 4.5 stars" | heart and checkbox sit above the cover, not inside it |
| Tile checkbox | checkbox | "Select <name>" | glass disc, box ring `on-glass` |
| Bulk bar | toolbar | "4 selected" | the count is live |
| Move to… / More | button, aria-haspopup=menu, aria-expanded | | menu / menuitem |
| Arrange, Pour, band | button, aria-haspopup=dialog | | the popover is a non-modal dialog; Esc closes it and focus returns |
| Arrange / Pour / band options | radio | label | single choice picks on tap |
| Table header | columnheader with button | "Added" | aria-sort on the sorted column only |
| Rating cell editor | slider 0–5 | "Your rating for <name>" | ←/→ half a star, Enter saves, Esc cancels |
| Pane | complementary | the item's name | prev, next, expand and close are labelled |
| Dialogs | dialog, aria-modal | title | focus trapped, Esc closes |
| Make cellar (disabled) | button, aria-disabled | | aria-describedby the reason "Add a name first" |
| Bottle row | button, aria-haspopup=dialog | "2 bottles, added Oct 9, 2025, Rack A, row 2. Dates, price, where it lives" | |
| Toast | status | | Undo button |
| Pointer | aria-hidden | | board scaffold, not part of the app |

## Keys

Global keys are Home-desktop's: G H, G C, G L, G M, G P, /, N (Add), ?, Esc. No single M, F or 1–5 (L5-22). A G chord wins: H within 1 s of G is Home; H alone is Favorite (Q-39).

| Page | Key | Does |
|---|---|---|
| Index | J / K, arrows | next / previous card |
| | Enter, ⌘ Enter | open / in a new tab |
| | Shift N | New cellar |
| | R | Recipes |
| | D | Drink soon, See all |
| Shelf | J / K, arrows | next / previous tile or row |
| | Enter, ⌘ Enter | the item's page / a new tab |
| | Space | peek in the pane (again closes it) |
| | X, Shift-click, ⌘ A | select, select a run, select all |
| | Esc | close the pane, then clear the selection |
| | T | tiles or table |
| | S | Arrange |
| | E | Edit the cellar |
| Table | Enter on Rating | edit; ←/→ half a star, Backspace clears, Esc cancels |
| Item | C | Check in |
| | P | Pour… (Steep…, Brew…) or Open one |
| | B | This bottle |
| | A | Add another |
| | L | Add to a list |
| | H | Favorite |
| | . | More |
| | R | rate |
| | Esc | back |

## Kit gaps and notes

- **Table** is new to the kit: header 44, rows 60, `card` fill, `edge` separators, the sorted column in ink with an
  arrow. Tables run the full content width (1288), past the 720 list cap; a Cellar column appears only in a
  cross-cellar list (Drink soon's See all).
- **Bulk bar** is new: it takes the filter bar's place (one bar, never two), `card` fill.
- **Checkbox on a photo** sits on a 32 glass disc so its ring reads on any photo.
- **Pour gauge preview**: the cells being poured are outlined `act-ink`, the rest filled `ink-2`.
- Popovers carry a 1 px `edge` ring besides `sh-pop`, so they part from same-fill content in the light theme.
- Index cards: mosaic 132 high at four columns, so From friends starts above the fold.
- Drink soon is a full-width panel of three cells at the top of the index, not the phone note's narrow three-row
  panel: at 1288 wide, three rows stacked would leave two thirds of the line empty.

## Needs seed

- Drink windows: only three Drink soon rows exist in the casts, so See all's list is not drawn.
- The Ridge description is placeholder copy (NEEDS_SEED in Cellars-Pour).

## Phase 5 (c) round (c-add)

- **Q-31 order:** Yours is most recent activity first (the app's rule: newest of created, item change, check-in).
  The cards are redrawn in the fixture's activity order: Garage Beer Fridge, Coffee & Tea Drawer, Home Cellar, Bar Cart
  & Pantry, Lake House Fridge, Basement Racks, Whisky & Amaro Shelf, My Cellar. The co-owner line "With Maya Chen"
  stays; the app is the one missing it.
- **Q-32 index-empty:** sign-up makes a private My Cellar, so first-run is one empty card plus a solid Add an item.
  "No cellar yet" could never show.
- **Q-33 photos:** the board had invented photos on Home Cellar items. They are no-photo plates now (D19: glyph only).
  The five real ones stay: Corralejo Blanco, Draught Pils, Norton, Petrus, Viña Don Francisco.
- **Q-35 pour:** it stays a popover anchored on the bottle row. It is a small choice with Undo, the bottle stays in
  view, and the phone's sheet becomes the desktop's popover by the overlay rule. The step needs an opened Ridge bottle
  in `full`.
- **D18:** every count line reads bottles. **D15:** a disabled button is `raised` with an `ink-3` label (Make cellar
  in index-new). **Rail:** Add box 48×44, hover `raised` plus a dash ring, pressed `sel` (D6).

## Sweep 2 (2026-12-06)

- **NV (D21).** Billecart-Salmon Brut Rosé is the seed's non-vintage bottle: wherever this board draws its meta, it
  reads "NV" (e.g. "NV · Champagne"), never blank or "–".
  The table's Vintage cell reads "NV" and the pane's meta "NV · Champagne · Billecart-Salmon".
