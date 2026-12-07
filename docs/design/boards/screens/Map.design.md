# Map · design note (round A, part places · revised)

The Map tab: the places around you, a place's card and page, search, and a tier list's map.
State prop `show`; 15 states. Map draws the map; Places-Place and Capture-Place reuse it (RA-10).

## What is primary

The map, and the names on it. Every mark says what it is without a tap (N-14, N-15, N-18), and the
drawer starts down so the map has the screen (N-17). On a place's card the one solid button is
**Rank it** when you have not ranked the place; once ranked, **Directions** is solid when the place
is 50 m or more away. In search the primary thing is the result rows; on a tier list's map it is
the ranked pins.

## Hierarchy

1. Marks and their names.
2. What lies off the screen: one row of town chips docked under the top bar (`Madison +7`, with a
   fit glyph or an arrow pointing at the town). One mechanism on every map state (S4).
3. The drawer. Peek ends on its heading: the search field and the kind chips. Half (364 px):
   `In view`, then kit place rows in one order, nearest first. Full: search.
4. The locate control, the map-look control and the map credit.

## Components

- **Colour means band, and nothing else (RA-9).** No kind colours.
- **Your ranked place:** a tag. The kit rank chip (`#10`) in its band colour, joined to a raised
  disc with the kind's glyph in neutral ink, and a small dot at the coordinate (S3).
- **Any other place:** a raised neutral disc with the kind's glyph. Tea house and whiskey bar have
  their own glyphs.
- **Badges:** a small badge on the mark for want to try (bookmark), visited (tick) and favorite (heart).
- **Photo pin:** a round photo in a ring of the band colour, the rank chip under it, named.
- **Cluster:** a count disc, ringed in the band of its best place; its label is the best place's
  name and `+N`. Clusters sit beside single pins; a place is only folded in when its mark would
  cover another.
- **Name label:** `t-pin` with a halo in the map's paper colour, one or two lines, beside the mark
  on whichever side is free. A name that would cover another mark is left out; the mark stays.
  No mark is cut by the screen edge: the resting view is inset.
- **Selected mark:** one ring in the ink colour, in both themes (W-19).
- **Basemap:** board paint (`PAINT`): paper, blocks, streets, and street names taken from the
  cast's addresses. The app keeps its tiles (N-13).
- **Map paint follows the map look, not the app theme.** Labels, halos, controls and the credit
  read `--mp-*` tokens, which switch with `.lite` (W-20).
- **Quick card:** pager (44 px bordered chevrons, `2 of 3 in view`), close; the name row is the door
  to the page; one meta line (`Cocktail bar · 118 King St · 502 m`); the verdict row (rank chip and
  band, or `Not ranked` with solid `Rank it`); Directions, full width; four labelled action tiles
  in fixed slots: Want to try (Add photo once visited), Visited, Favorite, Share. A ranked place
  shows Visited on. One order on card and page: verdict, Directions, actions.
- **Place row:** kit-rules §4. Name line ends in the rank chip; meta is `type · distance`, `Closed` last.
- **Kind chip** (add form): `.kchip`, a 20 px glyph and a `t-cap` word.
- **Filter chips:** `.fchips > .fc`, a 16 px neutral glyph and a `t-cap` word.
- **Offline:** the kit strip `Offline · changes wait`. The pill is for load errors only (S15).
- **Tier list's map (N-34):** a top bar (back, list name, count), band chips in the drawer,
  `In view n of 113 · Show list`.

## States and doors

| State | Shows | Doors |
| --- | --- | --- |
| `places` | Map, drawer at peek, town row | pin → `place`; drawer up → `list`; search field → `search`; town chip moves the map |
| `busy` | Dense downtown: every pin type, clusters beside single pins, names decluttered | as `places` |
| `list` | Drawer at half with rows | row → `place`; kind chip filters; `Mine` filters to yours |
| `place` | Quick card | name row → page in the sheet; Rank it → band sheet; tiles toggle in place (Visited has Undo); Share → the phone's share sheet; Directions → Maps; close → `places` |
| `search` | Full sheet with counted groups | row → `place`; Show on map → `search-map` |
| `search-map` | Hits as named pins, town row | Show list → `search`; pin → `place` |
| `search-none` | `No place called “ramen”` | Add a place → the add form, name filled in; Search Google Maps |
| `list-map` | A list's places at downtown scale, rank and band | back → the tier list; band chip filters; Show list; pin → `place`; town chip moves the map |
| `list-map-all` | The whole list zoomed out: clusters beside single pins | as `list-map`; a cluster zooms in |
| `list-map-loading` | Top bar with a skeleton line, no pins, skeleton drawer | back |
| `list-map-empty` | `No places on this list yet` | Add a place (solid); back |
| `photo-pins` | Photo pins with names | as `places` |
| `loading` | `Loading places` pill | none |
| `error` | `Couldn’t load places · Try again` pill | Try again |
| `offline` | Kit offline strip over the last map | none |

## What I rejected

- **Kind colours on pins.** Two colour codes on one map read as noise; Food red read as danger.
- **Names only on tap** (N-34), and names on every mark regardless of overlap.
- **A drawer that opens at half** (N-17). It is still a state (`list`).
- **Glyph-only actions on the card** (W-19) and a kebab for Share.
- **Chip counts on the kind chips** (W-2). The heading count says it once.
- **A separate screen for a list's map.** Same map, a bar and band chips.
- **Two ways to show what is off screen.** The top pill and the edge chips became one docked row.

## Rules sibling boards keep

1. Every mark has a name unless the name would cover another mark.
2. Colour on a map is band colour. Kind is a neutral glyph on a raised disc.
3. A ranked place is its rank chip with the kind disc and an anchor dot.
4. A cluster is a count disc ringed in its best place's band, named for that place.
5. Counts on the map count places, clustered or not (W-2).
6. A place's actions carry labels, in four fixed slots. The heart's word is `Favorite`.
7. Paint drawn on the map follows the map look; chrome off the map follows the app theme.
8. Place types go through `label('place_type', …)` (RA-5); distances are m/km (RA-3).
9. No `disabled="{{x}}"`: a class and `aria-disabled` (RA-4).

## Known leftovers

- `busy` shows no street names (the marks take the room).
- `photo-pins`: a label's side is chosen by collision, so sides differ.
- `list`: one name sits partly under the map credit.

## Refined (2026-12-05)

Round 6 applies "Today, refined" (`STYLES-4-refined.md`). It changes the look only: every state, control and word stays.
Places-Place and Capture-Place carry the same shared layer (RA-10).

- **Type.** Section heads ("Places near you", list and group heads) are 20/24 300 in ink. The quick card's name is 28/32 300,
  and a sheet title is 24/28 300. Row names are 17/22 400. Data stays small and tabular.
- **Outlines off containers.** The bar, the place sheet, the dock, cards, rows and notes lose their outlines and are told apart by tone and space.
  In-dock page cards are the dock's own tone, so no control sits on raised.
- **Controls keep a boundary** (owner rule). Ghost buttons, filter chips, `More`, the quick card's action tiles and the pager are drawn with no fill and a 1 px edge-2 outline:
  3.09 on card in dark, and 3.48 or more in light. A selected chip or tile (Visited, Mine) takes the sel fill and an ink outline.
  Primary buttons stay solid teal.
- **Map controls.** Town chips, the status pill and the locate disc take `--mp-ctl-edge`, which is edge-2 for the map look:
  3.25 on dark map paper and 3.32 on lite paper.
- **Shape and space.** Radii are 4 for plates, badges and rank chips, 6 for controls, 8 for cards and 16 for sheet tops.
  Card padding is 16 with a 12 gap, and page sections are 24 apart.
- **New tokens** go in the token block: `--s1..--s7`, `--r-s/m/l/sheet`, `--w-thin..--w-med`, the `--x-*` photo inks and `--mp-ctl-edge`.
- **One control standard** (`r6/CONTROLS-STANDARD.md`): selected words are ink. A control fills raised while pressed, and a selected one stays sel.
  A run of place rows is one panel parted by hairlines. On the dock and in a sheet that panel is the card surface itself.
  No control sits on raised, so edge-2 serves everywhere.

## Round 8 (2026-12-06)

R8-STANDARD applied. Places-Place and Capture-Place copy this board's map (RA-10).

- **Frame.** 54 px status bar, a 64+34 tab bar and a 134×5 home indicator. The map view runs 746 tall, and the dock's bottom sits at 98.
  Toasts sit 34 higher than before.
- **Place rows** open the quick card in the same sheet (RA-17). They have no chevron and are `button aria-haspopup="dialog"`.
  The row leads with a 40×40 rank tile, and the meta starts with the band word (L4-04). The tile is not a separate target (L1-03).
  Rows grow from a 56 px minimum, so a long name wraps.
- **`list-pressed`** (new step): the row pressed is raised, and its hairlines are hidden.
- **Pins (L4-12).** A bare dot's 44 px target never overlaps another mark's. Marks whose targets would overlap join a count disc, and the layout runs again, up to four passes.
  Where targets still meet, a tap goes to the mark whose centre is nearest.
- **Empty and error.** `search-none` and `list-map-empty` use the empty frame: a 48 glyph in a 96 disc, and one solid way forward.
  The `error` pill's "Try again" is an outline (L3-17). The verb is "Add to a list" (L5-06).

**Doors**
- Place row (list, search): opens the quick card in the same sheet.
- Search hit pin, place pin: opens the quick card.
- Count disc: zooms in to the group.
- Town chip: moves the map. It is not a page.
- Quick card "Your rank" row (rank tile, no chevron): opens the band sheet.
- "Add to a list": opens the list picker sheet.
- Quick card "Open page": pushes Places-Place.
- Directions: leaves for the maps app.

**Accessibility**

| Control | Role | Name pattern | Announces |
|---|---|---|---|
| Place row | button, `aria-haspopup="dialog"` | "{name}, {band}, #{rank}, {kind}, {distance}" | opens a dialog |
| Pin | button | "{name}, {band}" | opens a dialog |
| Count disc | button | "{best name} and {N} more, zoom in" | — |
| Town chip | button | "{town}, {N} places, move map" | — |
| Status pill Try again | button | "Try again" | busy while loading (`aria-busy`) |
| Search field | searchbox | "Search places" | result count, via a polite live region |
| Toast | status | words only: Undo or View | polite; Undo pauses on focus (L4-07) |

**Desktop (next round)** (L5-02, L5-11, L5-22)
- From md up: a fixed 400 px left panel, with the place in a `MapPlacePane` and no "Show list".
- Hovering a row and hovering its pin highlight each other. `list-map` gets the same.
- Keys go in a per-screen KeysDialog. M, the digits 1–5 and F collide, so the globals become G-prefixed.

## Round 8 sweep (2026-12-06)

- **Tab bar (RA-18 (1)).** Five slots, copied from kit-rules `tab-bar`: Home · Cellars · ＋ · Lists · Map, 64 + 34 px. The lit tab has a `sel` pill behind its glyph, a 700 ink label and `aria-current="page"`; the pill parts from the bar at only about 1.5:1, so the label weight and `aria-current` carry the state. Each tab is a link.
- **＋ is neutral (owner, 2026-12-06).** Same size and shape (56×44, r8), `raised` fill, a 1.5 px `ink-3` ring, the glyph in `ink`; pressed fills `sel`. Teal on a page now means only that page's main action.
- **Lit tab.** Map is lit on the map. On a tier list's map (`list-map*`, reached from a list, back goes to the list) Lists stays lit.
- **Me avatar (RA-18 (1)).** The map is a tab root, so it carries kit-rules `me-avatar` with its badge ("Me, 1 friend request"). The map has no header, so the avatar sits at the right end of the drawer's search row, after Map options: the drawer is the map's header, and there it stays reachable at every drawer height. At the top right of the screen it would collide with the town chips and the error pill, and the full drawer would cover it. It hides while a query is typed (the back arrow takes the slot's place) and on a list's map, which is a pushed page. Tap pushes the Me page.
- **More.** The More slot is gone; its rows live under Me (RA-18 (2)). "More for this place" (the place's `…` menu) is unchanged.
- **Rank tiles** read "#12" (R8 §2); the pin chips already did.

## Phase 5 (c) round (2026-12-06)

This section overrides anything above that disagrees ("Rank it" in "What is primary" and in the `place` doors).

- **The quick card carries the verdict (Q-97).** Ranked: the rank row (tile, band, "of 113 · Every place I've been,
  ranked"), which opens the band sheet. Not ranked: "Not ranked" and a solid "Add to a list" (D10, the one-solid table in
  Places-Place's note). "Your rank" on the card is that row; the card has no other list control.
- **The rank line names its list (O-2):** "of 113 · Every place I've been, ranked", on the card and the in-sheet page.
- **"Add a place" on an empty list's map (Q-98)** opens that list's add sheet (search your places and the map, then
  place it), the same door as the tier list's "Add a place". It never opens the new-place form: the heading over it says
  the list is empty, so the job is filling the list. A place not on the map yet is one step further, from the add sheet.
  The label stays "Add a place", matching the tier list's empty state for the same list.
- **Town chips** take the locate disc's 2 px paper rim outside their ring (A74), so the ring holds 3:1 over roads, park
  and water. The row is 3 px taller each way (`margin-top:-3px`), so the rim is not clipped and the chips do not move.
