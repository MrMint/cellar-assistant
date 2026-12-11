# Map-desktop · design note (desktop round, 2026-12-06)

This board draws Map, a place, and Add a place at 1440×900, dark first.

- **Layout:** a 400 left panel holds search, chips, the in-view list and the place card. The map fills the rest. The pane for a place is 440 and opens over the map's left edge (the app's `MapPlacePane`). The full page sits in a 720 column.
- **Values:** `review-r7/D-STANDARD.md`.
- **Shared pieces:** the rail and the keys dialog are copied from `Home-desktop` (`rail`, `keys`).
- **Map:** the paint, pins, labels, clusters and town chips are the phone Map board's own code, reused (RA-10). On the map, colour means band only (RA-9).
- **Phone sources:** `screens/Map`, `areas/Places-Place`, `areas/Capture-Place`.
- **Cast:** fixture `full`. The map has 121 places: 36 in Madison and 28 each in Milwaukee, Chicago and Minneapolis. 113 of them are ranked.

## Which state draws what

| State | Draws |
|---|---|
| places | `/map`. The panel shows Map with List and Table, search with "/", the kind chips, "In view 23" and Nearest. The map is at street scale with town chips (Madison +14, Milwaukee 28 …), zoom and my location |
| row-hover | The pointer is on Lucky Penny Lounge's row: the row fills `raised` and its pin lights (ink ring, scaled up) |
| pin-hover | The pointer is on Yahara River Brewing's pin: the pin lights and its row fills `raised` |
| busy | Downtown at the wide scale, with clusters of 13, 9, 6 and 6, and "In view 37" |
| place | Badger Lantern Pub in the pane (it replaces the phone's quick card). The header has previous and next, "3 of 14 in view", Open the page, "…" and Close. The pane shows: rank #8 Outstanding of 113; Directions (solid); Add photo, Visited (on), Favorite, Share; the summary; the address; On your lists; Menu (none yet, Add a menu photo); the Google credit. The row is selected (`sel` and a 2 px ring), the pin is lit, and the town chips move right of the pane |
| sort-open | The 280 sort popover under the Nearest button: Nearest (picked), By rank (hover), Name, Recently added |
| search | "bar": Places 42, split into In view (10) and Beyond this view. The map shows hits only, and the town chips count hits |
| search-none | "ramen": "No place called "ramen"", Add a place (solid), Search Google Maps |
| loading | Skeleton rows, and "Loading places" on the map |
| error | "Couldn't load places", Try again (outline) |
| offline | "Offline · changes wait" strip; the list and map come from cache |
| list-map | The map for a list (Lists is lit in the rail): back, "Every place I've been, ranked", "Friends · 113 places", band chips, "In view 29 of 113" by rank, then "Elsewhere on this list". The map is at the wide scale |
| list-map-empty | "Empty list" (Private): "No places on this list yet", Add a place |
| table | **Advanced 1.** The panel widens to 760 with columns #, Name, Kind, Band, Distance, Added, sorted by rank (↑). The pointer is on The Driftless Dram. The map is 592 |
| plan-select | **Advanced 2a.** Three places picked (⌘-click or X): checkboxes on the rows, the picked pins ringed, and a foot bar with "3 picked", Clear, Plan a route (solid), Add to a list |
| plan | **Advanced 2b.** The Plan panel: stops 1 The Gilded Lily → 2 Badger Lantern Pub → 3 Lucky Penny Lounge, with legs of 360 m and 260 m (620 m in all), each removable. "⌘ Click a place to add it". Directions (solid), Share, Save as list. The map shows numbered stop badges and a dashed line; the other pins are quiet |
| keys | The keys dialog (560, copied from Home): Anywhere and On a place on the left, On Map on the right |
| page | `/places/{place:Lakeside Tap House}`, the full page in the 720 column. The header has Map, "…" and the 320 field. The page shows: a hero map strip; the name at 34/38; Beer bar and the summary; the Your rank card (Not ranked, Add to a list) beside the Address card (Directions, solid); Want to try, Visited, Favorite, Share; the Menu card (11 lines, From your scan · Nov 24, New photo) |
| page-more | Scrolled. The header is stuck with the title, and the rest of the menu shows: Draft, then Bottles, with each line's reason (In Lake House Fridge, You rated it 4, Check the match, Not in the catalog) (RA-13) |
| add | Add a place (560 dialog, centred on the content column). It holds a map strip with the new pin ("Drag the map to move the pin"); Name (focused); the kind chips; More kinds; the address, More details; "Only you see it until it's checked"; Cancel; Add here at 40% with "Name it to add it" |
| add-found | "Copper Still" typed. "Already on the map?" shows Copper Still Cocktail Room 40 m from the pin, and "It's a new place". The hint reads "Pick a kind to add it" |
| add-busy | Night Heron Mezcaleria with Bar and Cocktail bar. The address is open (27 S Park St, Madison, WI, 53715). "Nothing like it nearby". Add here is busy ("Adding", a spinner, `aria-busy`) |

**Manifest steps:** one per state.
- Every step has `viewport` desktop, fixture `full` and owner `map-desktop`.
- `places` has route `/map`.
- `page` has route `/places/{place:Lakeside Tap House}` and `writes`.
- The rest are board-only. They are hover, popover and selection states, or need a setup the app lacks on desktop.

## Advanced jobs, and why each earns its place

1. **A dense table with sorting** (`table`, T).
   - On a phone, comparing 30 places means scrolling cards one at a time. A desk has room for rank, kind, band, distance and date in columns.
   - Clicking a column sorts by it.
   - It is the same panel widened, not a new page, so the map stays beside it and row hover still lights the pin.
2. **Plan a night out** (`plan-select`, `plan`; X or ⌘-click).
   - Picking three bars and walking between them is a real evening, and it needs a big map and a pointer.
   - The plan only draws what we know: straight distances in m and km (RA-3), no invented walking times.
   - Directions hands the stops to the maps app as waypoints. Share sends a link. Save as list makes a list from the stops, using the lists that already exist.
3. **Compare is not drawn.** Places differ on few fields: rank, band, kind and distance. The table already lines those up side by side, so a compare view would repeat it.

## Job map: phone job → where it lives on desktop

| Phone job (board · state) | Desktop |
|---|---|
| Map · places, busy | `places`, `busy`: the panel list is always open, so there is no "Show list" (L5-11) |
| Map · loading, error, offline | `loading`, `error`, `offline` |
| Map · list, list-pressed | The panel list: `places`, `row-hover` |
| Map · place (quick card) | `place`: the pane replaces the card. The page opens from the pane (O) |
| Map · search, search-none | `search`, `search-none`. The chips stay above the results |
| Map · search-map | Merged into `search`: list and map show together |
| Map · list-map, list-map-all, -loading, -empty | `list-map` (it opens at the wide scale, so the town chips are list-map-all), `list-map-empty`. list-map-loading reuses `loading` in the list frame (not drawn twice) |
| Map · photo-pins | Not drawn. The cast has no place photos on the map. The engine draws the photo pin form unchanged when one exists. **Flag** |
| Map · clusters, towns | `busy` and every map state |
| Places-Place · page, ranked, sample | `place` (ranked, in the pane), `page` (unranked, with a scan) |
| Places-Place · ranked-pressed | The rank row in the pane opens the band popover (R). The popover is not drawn. **Flag** |
| Places-Place · closed | The meta line says "Closed" (row and pane) and there is no Directions. A closed place is not drawn as its own state. **Flag** |
| Places-Place · mine, mine-menu, rejected | "…" in the pane and page header: Edit (E), Report, Delete. Delete gets a 440 confirm. These are not drawn. **Flag** |
| Places-Place · noscan, scan-slow, scan-failed | The Menu block: "No menu yet, Add a menu photo" (`place`). On desktop the photo comes from a file picker. Slow and failed scans keep the phone's words in the Menu card. Not drawn. **Flag** |
| Places-Place · map, link, drawer-load, drawer-error | The hero strip opens the map at the place. Copy link is C. Drawer states: the pane uses the panel's loading and error frames |
| Places-Place · gone | A toast, "That place is gone", then back to the map |
| Places-Place · create, create-keys, -busy, -draft, details, details-noaddr | `add`, `add-found`, `add-busy`. With no address the dialog keeps "More details" closed and the pin decides. A draft keeps its fields if the dialog closes |
| Places-Place · photo, sample-more, mine-more | The page hero and `page-more` |
| Capture-Place · picker, quick-add, new-place* | Add a place opens from the Add rail item, N, A on the map, "Add a place" in empty states, or a right-click on the map. The camera stays phone-only; desktop picks photos from a file. The picker dialog is the Add board's |
| Capture-Place · background, resume*, to-finish*, photo-not-saved | Home's To finish row and the Add board. **Not on this board; moved** |

## Doors

| Control | Goes to |
|---|---|
| Rail items | Home, Cellars, Add (the Add dialog, at the map), Lists, Map (current); Keys opens `keys`; Me |
| List / Table | `places` ↔ `table` |
| Search field ("/") | `search`, typing filters both list and map |
| Kind and band chips | Filter the list and the map together |
| Nearest | `sort-open` |
| A row (button, `aria-controls` the pane) | `place`. ⌘-click picks it (`plan-select`) |
| A pin | `place`. A cluster zooms in; a town chip moves the map |
| Zoom ± and locate | Zoom; back to you |
| Pane ‹ › | The previous and next place in view (K, J) |
| Pane Open the page | `page` (O) |
| Pane rank row | The band popover (R) |
| Directions | The maps app (D) |
| Visited, Want to try, Favorite | Toggle with Undo (V, W, H) |
| Share | Copy link or share (C) |
| On your lists row | The list, at this place |
| Plan a route | `plan`; Clear empties the picks; Add to a list opens the list picker |
| Plan's Directions, Share, Save as list | The maps app with waypoints; a link to the stops; a New list holding the stops |
| Page back "Map" | The map at this place |
| Menu line | The matched item, or the match check |
| Add here | Adds the place, then shows it in the pane with "Added" in a toast |

## Accessibility

| Element | Treatment |
|---|---|
| Panel | `aside` labelled "Places" (or the list's name); the list head counts are text |
| Rows | Buttons with `aria-controls="place-pane"`; the open one has `aria-current="true"`; picks say "picked" or "not picked" |
| Map | `region` "Map". Each pin is a button whose label reads name, band, #rank and distance. Clusters read "n places"; "You are here" is an image |
| Pane | A `section` labelled by the place. ‹ › and Close carry `aria-keyshortcuts`; the position is `aria-live="polite"` |
| Sort | A button with `aria-haspopup="listbox"` and `aria-expanded`, opening a listbox with `aria-selected` options |
| Table | `role=table`; the # header has `aria-sort="ascending"` |
| Plan | An ordered list; each stop is a draggable item with a labelled remove button |
| Dialogs | `aria-modal`, labelled by the title. Add here uses `aria-disabled` plus a reason in `aria-describedby` (RA-4), and `aria-busy` while adding |
| Contrast | The `rd-map-audit` run gave 0 text and 0 glyph faults in both themes. Control boundaries pass except where there is no boundary by design: bare icon buttons, text buttons, segment items inside an outlined segment, and the rail Add's inset ring, which the audit does not read |
| Focus | 2 px inset `act-ink` ring; the selected row adds a 2 px `--ring` |

## Keys

| Key | Does |
|---|---|
| G H, G C, G L, G M, G P | Home, Cellars, Lists, Map, Me |
| / | Search places |
| N | Add |
| ? | Keys |
| Esc | Close what is on top (the pane, a popover, the picks) |
| J, K | Next and previous place in view |
| Enter | Open in the pane |
| O | Open its page |
| X | Pick for a plan (⌘-click does the same) |
| T | List or table |
| S | Sort |
| + − | Zoom |
| L | Go to my location |
| A | Add a place here (at the map's centre) |
| D, V, W, H, R, C, E | On a place: Directions, Visited, Want to try, Favorite, Add to a list, Copy link, Edit your own place |

F, M and 1–5 are not used (D-STANDARD). H for Favorite only fires when not part of a G chord; a G chord wins within 1 s.

## Departures and open questions

- **Search in the panel:** search sits in the panel, not at the header's right end, because Map has no 76 header across the content. The panel heads the left column (L5-11).
- **The pane:** it sits over the map beside the panel rather than shifting the content left, as `MapPlacePane` does today.
- **Plan:** whether a plan should be saved as its own thing, or only shared and saved as a list. An owner question.

## Phase 5 (c) round (2026-12-06)

- **Cast (replaces the line above).** The map has 121 places: 36 with a Madison address, Fennel Street Coffee Cart
  (no address; it sits in Madison's view), and 28 each in Milwaukee, Chicago and Minneapolis (A108). So Madison's view
  holds 37: In view 23 + Madison +14.
- **A plan is not a saved thing (Q-37).** It keeps its picks for the session: the Plan panel's back ("Back to the
  picks") returns to `plan-select` with the picks kept, and only Clear drops them (with Undo, as every reversible
  drop). To keep a plan, Save as list (a list keeps its order) or Share (a link to the stops). A separate saved-plan
  object would be a fourth kind of collection beside lists, pins and To finish, for a job a list already does.
- **H stays Favorite (Q-39).** Cellars-desktop uses H for Favorite too: one key for one job across the app. A G chord
  wins within 1 s; outside it, H toggles Favorite with an Undo toast, so a late H after G costs one Undo. Bare L
  (locate) and C (copy link) sit beside G L and G C the same way and change nothing. F stays unused (L5-22).
- **The address follows the pin (Q-40).** In `add-found` the address row keeps 350 E Johnson St, Madison, WI: the
  field the person did not touch does not change. The match is offered in "Already on the map?"; picking it opens that
  place instead, and nothing is written into the form. The match row has no chevron (D9: it opens no page).
- **Disabled "Add here"** is the raised fill with ink-3 words (D15), not 40 % opacity.
- **`list-map-empty` "Add a place"** opens the list's add sheet, as on the phone (Map Q-98), never the new-place dialog.
- **Town chips** take a 2 px paper rim outside the ring (A74).

## mapperf (2026-12-11): marks by zoom, colour by kind

The map draws its marks as `screens/Map.design.md` § mapperf says (L17–L19; A168, A169): clusters to z12, kind dots
with named pins at z13–15, pins first from z16, your places larger with a band ring and rank chip. Same sizes, tokens
and contrast rules. New states, as on the phone: `zoomed-out` (a `region` scene fitted to the map the panel leaves),
`street`, `coffee`, `coffee-out`, `too-many`. In `too-many` the panel still lists In view (none) and "Yours beyond
this view": In view is its own request, and it is drawn answering.
