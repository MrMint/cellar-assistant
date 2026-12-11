# Tier-list · design note (round A, part lists)

The tier list page: one list of ranked places, its filter, and its Insights tab.

## Revision (round A) · read first; where this and the sections below disagree, this holds

- **One drawing per screen (RA-12).** This board owns the list page. Its marked blocks are copied byte for byte
  into Social-Placing by `scratch/rv-lists-sync.mjs`: css `/* lp:begin */ … /* lp:end */`; template
  `<!-- lp-X:begin --> … <!-- lp-X:end -->` for `head`, `frow`, `bare`, `ins`, `scrub`, `dock`, `filter`; script
  `// nx:begin … // nx:end`. The script also fails when the `PLACES`, `NEARBY` or `INSIGHTS` cast lines differ.
  Edit a marked block here, run the script, re-render both boards. Never edit a marked block in Social-Placing.
- **Header.** The title wraps to two lines and is never cut. Meta is privacy · count; the count drops at zero.
  The description moved into Details. Tools: Map, Share, Details.
- **Search row.** Search and "Rank", which opens the Arrange sheet (Ranking, Nearest, By city, Crowd's rating).
  "Edit order" is a row in that sheet and is hidden while a filter is on.
- **Scrubber.** A 6 px rail in full band colour, one segment per band sized by its count, notches at band
  starts, and a 24 px thumb at the reader's position. It shows when the ranked list has more than 8 rows. The
  32 px lane stays while a filter is on, so rows never shift. `scrubbing` is the held state: the bubble reads
  "#41 · Good · #27–68" and the row's name, and the title bar stays pinned (search reveals itself only on a pull at the top). A press on the rail jumps to that band.
- **Dock.** Filter (with a count), Near me, Add a place (the one solid). Near me is one tap: this list within
  2 km (RA-3: m and km). With location off, `filter-off` draws "Use my location" in the Near me group.
- **Filter sheet.** Near me, Place type (kit-rules `LABELS`, RA-5), City, State, Band. Footer: an outline "Done" until a filter is set, then the solid "Show N places" (Q-107); "Clear".
- **Empty.** KIT's empty state, once: glyph, "Nothing ranked yet", "Add a place" (solid), and under it the
  quiet outline "Add from what you’ve tasted", which opens the Add sheet on the owner's ratings (D14, Q-70).
- **Insights.** Shape is the hero: the AI byline with Rewrite, the AI title, one sentence, and five band bars.
  A bar opens Rankings filtered to that band. Then Standouts (tiles), Top of each kind (rows; the crown only on
  the list's #1; "Show all N" filters Rankings), Try this next ("Same kind, same town": three rows, "Like
  <place>", a bookmark), Kinds and Cities under "In your top two bands" with the measure printed (% and "n of
  m"), Added by month, and a row to the taste profile. Minimums are in `NX_MIN` (page 3, group 4, standout 8,
  lift 1.5); a section below its minimum is not drawn. An empty list opens Insights on the meter
  (`empty-insights`, RA-7): "Insights start at 3 places".
- **Scrolled steps (RA-13).** `scrubbing`, `insights-2`, `insights-3` and `insights-4` are drawn pre-scrolled:
  a zero-height `.pre` spacer takes a negative top margin from the `PRE` table. The offsets are measured with
  `scratch/rv-lists-measure.mjs` and must be measured again whenever anything above them changes height. The
  live board turns the offset into a real scroll on mount.
- **States added.** `scrubbing`, `arrange`, `filter-off`, `insights-2`, `insights-3`, `insights-4`,
  `empty-insights`. No state is an alias: each enum value draws what its name says.
- **RA-4.** No `disabled` holes. An off control carries `aria-disabled` and `data-off` (dimmed in css); the
  build must also ignore its tap.
- **Words.** Band names stay as ruled (RA-8). The filter group and tiles say "Band". The heart is "Favourite" (RA-9).
- **Needs seed.** The AI read (`NX_READ`), the Try-this-next pairs (`nxTry`), a device position, and a places
  list that spans more than one country (the cast's places are all in one, so no Country group is drawn).
- **Rejected in revision.** Renamed bands (RA-8). A Country group on a one-country list. A highlighted
  "this month" bar (it read as a selection). "Hot take" (it restated the chart). A crown on every kind's best
  (the crown means the list's #1 and nothing else).

## What is primary

The ranked rows. Everything else serves reading them (headings, scrubber), narrowing them (search,
sort, Filter) or changing them (Edit order, Add a place). On the Insights tab the primary thing is
the Shape chart: how the list's own places fall across the five bands.

## Hierarchy

1. Title, then one meta line (`Friends · 113 places`), then the list's description.
2. Rankings | Insights tabs, with Map, Share, Details beside them.
3. Search and the sort button.
4. Band sections. A heading is the band word, then its count and rank range as `t-cap` text right
   after it (`Outstanding 11 · #1–11`).
5. Rows lead with the item's picture, with the rank as a "#n" badge on its corner (A157), then the
   name and one meta line (`Cocktail bar · Madison`; a distance replaces the city when the phone has
   a position).
6. The dock, a 56 px bar of its own between the list and the tab bar.

## Components

- **Row** (A157, owner override, PR #941): `.rpic` then `.rtx`. The row leads with the item's
  picture, a 48 px square well (`.rwell`, `r-s`, the photo `object-fit: cover`); with no photo, the
  kind's glyph (24 px, stroke 1.5, `glyph`) on `raised`. The rank is a "#n" badge (`.rbadge`) on the
  well's bottom-right corner, 6 px out: 20 px tall, `t-micro` tabular, the band fill with `on-band` ink
  and the band edge, and a 2 px `card`-coloured outline so it reads on any photo (`raised` on a
  pressed row, `sel` on a picked one). Unrated: `raised` fill, `ink-2`, an `edge-2` ring. The crown
  marks the owner's #1 in gold, centred on the well's top edge, inside the 64 px row (Q-108). Rows
  are 64 px; the separators start at 72 px. No glyph or chip in the meta line. Insights' "best" rows
  keep their 40 px rank tile, as the app's Insights does.
- **Scrubber** (N-30). Left edge, 280 px tall, bottom-anchored 132 px above the screen bottom, so the
  whole rail sits in the lower half (about y 435 to 715). It has a 48 px lane, so rows never run
  under it. It shows only when the list has more than 20 rows. `scrub: right` still renders.
- **Dock** (N-31). An opaque bar with a hairline top; the list ends at its top edge, so no row is
  ever under a button. Three pills, 44 px tall: `Filter` (outline, left), `Edit order` (outline),
  `Add a place` (the one solid teal). It no longer hides on scroll.
- **Filter sheet** (N-32). Groups of chips, each chip with its count from the rows: Near you
  (within 2 km, within 10 km), Place type (six, then `8 more`), City, Region, Band. The title
  carries a live count (`12 of 113 places`). `Clear` top right; the footer is an outline `Done` until a filter is set, then the solid `Show N places`.
- **Filtered strip.** Under search: `6 of 113`, then one removable chip per filter. The dock's
  Filter pill is filled and carries the count (`Filter 3`).
- **Insights blocks** (N-33), in this order: the AI read, Shape, Standouts, You and the crowd,
  Kinds you rank highest, Cities you rank highest, Added by month, More from the AI. All but the AI
  read are computed from the list's rows by `nxFacts` and laid out by `nxView` (between the `nx`
  markers; the same bytes as Social-Placing).

## States

| State | What it shows |
|---|---|
| `ranked` | 113 places, scrubber low on the left, the dock. |
| `loading` | Skeleton rows and a skeleton rail; tabs and tools dimmed; no dock. |
| `empty` | Dashed `Add a place` tile, `Nothing ranked yet`; no dock; Insights dimmed. |
| `error` | `Couldn't load this list`, `You're offline`, `Try again`. |
| `scrub` prop `left` / `right` | Not a state: the scrubber on each side. Left is the rule (RA-17). |
| `filter` (new) | The Filter sheet open with Cocktail bar picked. |
| `filtered` (new) | Within 2 km, Pub and Cocktail bar: 6 of 113, in their bands, with list ranks kept (#2, #8, #10 ...). `Edit order` is off while a filter is on. |
| `filter-none` (new) | Restaurant and Outstanding: `0 of 113`, `No places match`, `Clear filters`. |
| `insights` (new) | The Insights tab, populated. |

Insights loading, AI off and too-few are drawn on Social-Placing (`insights-loading`,
`insights-off`, `insights-few`); the blocks are the same.

## Doors

- Filter pill: opens the Filter sheet. A chip toggles and the count updates. `Done` closes to the
  filtered list. `Clear` and `Clear filters` drop every filter. A strip chip's × drops that one.
- `8 more`: shows every place type. `Use my location` (shown when there is no position): asks for it.
- Edit order: Arrange. Add a place: the add sheet.
- Insights: a Shape column opens Rankings showing only that band. A Standouts tile, a kind row or a
  city row opens Rankings filtered to it. `Show all 14` opens the full kinds list. `Rewrite` asks
  the AI again.

## Honesty rules for Insights

- Nothing is drawn below 3 places. A kind or city needs 4 places to be ranked, and 8 to be a
  standout.
- A standout is the strongest group at 1.5 times the list's own share (top two bands, or bottom
  band). If none clears that, the section is not drawn.
- The crowd chart is drawn only with 3 or more places that have a crowd rating. The fixture has
  none, so it is hidden here.
- The AI read is marked by the sparkle and `Written by AI · <date>`, in ink, not teal.

## Rejected

- Moving the scrubber to the right for the thumb: KIT says it never moves.
- Floating buttons over the list: the owner's complaint in N-31.
- A filter row of chips above the list at all times: it costs a row of height on every visit.
- A map or a "taste score" in Insights: the rows do not support either.
- Kinds and cities as tappable word chips (the old design): no sense of how each one ranks.

## Rules sibling boards keep

- Place meta is `type · city`, or `type · distance` with a position, and `Closed` last.
- Place types are sentence case, from `label('place_type', ...)` (W-21).
- A ranked row leads with the item's picture (or the kind's glyph), the rank a "#n" badge on its
  corner (A157); a name line has no end mark. A heading's count follows the heading.
- The scrubber is left, low, and only above 20 rows.
- The dock is a bar, never floating; one solid button in it.
- The PLACES/NEARBY/INSIGHTS cast block and the `nx` block stay byte-identical with Social-Placing.

## Refined (2026-12-05)

Round 6 folded the four refinements into this board. The list page is round 4's tier-list section
(`style-explore/r4/refined/`) to the pixel; all 17 states render with their text unchanged. Every
rule sits inside the `lp` block, so Social-Placing's list page carries it byte for byte (RA-12).

- **Type.** The list title is 28/32 light; band heads 24/28 light with a 4×20 band mark; row names
  17/22 regular; data 13/16 tabular. Insights heads are 20/24 light, standout numbers thin.
- **One tonal panel per band.** A band's rows are one `card` panel (r8), parted by hairlines; row
  thumbs are 40×40 r4 wells. A picked or arrived-at row is ringed inside its panel: `sel` fill and a 1 px inset ink ring (the selection standard; teal stays action, Q-89).
- **Fewer outlines.** Rows, panels, Insights cards, the bar, the dock and the sheet's top lose
  their edge; sheets keep 16 top corners and a light 24/28 title.
- **Controls (the round 6 control standard).** Ghost, Rank, dock buttons, chips, the view switch and
  the Rankings/Insights strip are no fill + 1 px `edge-2`, r6; segments r4. Selected is `sel`, an
  ink outline (a 1 px inset ink ring on a segment) and ink words; pressed is `raised`. "Add a
  place" and "Show N places" (once a filter is set) stay solid teal; a control on `raised` is outlined in `ink-3`.
- **Fixed under the new sizes.** The pre-scrolled steps still land where they did.
- **Settled rules (CONTROLS-STANDARD).** Empty-state heads are 20/24 light. On `raised`, every
  outline is `ink-3`, fields and AI-guess dashes included; a selected chip keeps its ink outline.
  Toasts keep their outline.

Generator: `.builds/boards-recast/style-explore/r6/r6-lists-build.py`, then `scratch/r6-lists-sync.mjs`.

## Revision (round 8, 2026-12-06)

Applies R8-STANDARD and RA-12 (this board owns the list screens; Social-Placing copies its marked
blocks byte for byte). RA-17 keeps the scrubber where it is; only its bottom moved 132 → 166 to
clear the home inset.

- **Frame (§1).** 54 px status bar, 34 px home indicator, 64+34 tab bar. Skip links: "Skip to the
  list actions" (the dock) and "Skip to the tabs".
- **Ranked rows (§2).** The 48 px picture well with its "#n" corner badge (A157; see Components), a two-line name, the meta line with the
  band word, an ink-3 chevron; 1 px `edge` separators inset to the text column (72 px). Pressed is a
  full-row `raised` fill with the hairlines hidden (`ranked-pressed`). "Top of each kind" keeps the
  40 px rank tile of Insights. "Try this next" rows are links; the bookmark is their one trailing control.
- **Header (L3-07).** Map, Share and Details live in "…" (`list-menu`). The title collapses to a
  44 px bar (opaque `bg`, hairline under) on scroll; it is what stays pinned during a scrub (Q-73). Search reveals itself on a pull at the top.
- **Sort (L1-12).** The button is named by its order: "By rank ▾". Arrange options are radio
  picker rows under `role=listbox`.
- **Edit order (L1-09).** Always shown in Arrange; disabled while filters are on, with its reason
  as a visible caption ("Clear the filters to change the order"). Edit bar: "Drag ≡ or tap a place
  to move it". `edit-order`, `edit-moving`, `moved` (the move toast with Undo).
- **Empty and error (§4).** 96 px disc, 48 px glyph, a 20/24 light head, one action; retries are
  outlines. Discs on a sheet sit on `raised`.
- **Pickers.** Unselected ring 1.5 px `ink-3`; selected is an `act` fill with an `on-act` check
  and a 1 px `act-ink` ring (lead corrections, round 8).
- **Disabled reasons (L4-17).** "…" and the Insights segment point at "Waits for the list to load".

### Accessibility

| Control | Role | Name pattern | Announces |
|---|---|---|---|
| Ranked row | link | "#N name, band, meta" | opens the item or place page |
| "…" | button, `aria-haspopup=menu` | "More for this list" | Map, Share, Details |
| Sort | button | "Order: by rank. Change" | the Arrange sheet |
| Arrange option | option in listbox "Arrange by" | option name | `aria-selected` |
| Edit order | button, `aria-disabled` when filtered | "Edit order" | the caption by `aria-describedby` |
| Scrubber | slider | "Jump to a band" | the band word while dragging |

### Desktop (next round)

The list becomes a two-pane layout at `md`: list on the left, the quick look on the right;
"…" items become header buttons. Not drawn this round.

## Round 8 sweep (2026-12-06) · tab bar and loose ends; this section wins where it differs

- **Tab bar (RA-18 (1)).** kit-rules' five slots, Home · Cellars · ＋ · Lists · Map, at 64 + 34. The four tabs are links; the lit one carries the `sel` pill, an ink label at 700 and `aria-current="page"` (the pill alone parts from the bar at about 1.5:1, so the label weight and `aria-current` carry the state). ＋ is neutral (owner, 2026-12-06): `raised` fill, 1.5 px `ink-3` ring, ink glyph, `sel` when pressed; it keeps its size and its "Add …" name.
- **Lit tab:** Lists, on every state (the list page is pushed from the Lists index). The tab bar sits outside the synced blocks; Social-Placing draws the same markup, and the bar's CSS sits inside `lp`, so the sync carries it.
- **More is gone.** The old bar's More slot was this board's only More door; it is removed with the slot. Its rows now live where RA-18 (2) puts them (Friends, Taste profile, Your recap and Stamps under Me). The Me slot is gone too: Me is the avatar on tab roots.
- **Me avatar.** Not drawn: the list page is pushed. Social-Lists draws it on the Lists index.
- **Ranks are "#n" everywhere (R8 §2).** The rank badges on the list rows (A157) and the rank tiles on Insights' Best rows read "#12", not "12"; three digits keep the 13/16 size on the tiles.
- **Doors.** Home: Home. Cellars: Cellars. Lists: closes the page back to the Lists index. Map: the Map.

### Accessibility (tab bar)

| Control | Role | Name | Announces |
|---|---|---|---|
| Tab (Home, Cellars, Lists, Map) | link | the tab's word | "current page" on the lit tab |
| ＋ | button | "Add …" (where it adds) | opens the camera |

## Revision (c-lists, 2026-12-06)

- **`search-results` (new, Q-75).** The query "tap": 8 matches across their bands with list ranks kept
  (#9, #32, #55 ...); no scrubber at 8 rows or fewer. `search` stays the revealed, empty field.
- **Crown (Q-108).** On the picture well's top edge (A157), never the meta line; see Components.
- **Large text (Q-79, L9).** Tab labels never drop: 16/18, centred, wrapping to two lines; the bar is
  76 + 34 px. A glyph is never a control's only label.
- **Filter footer (Q-107).** `filter-off` draws "Done" (outline); a set filter makes it "Show N places".
- **Quick look (Q-111).** With no position, the location line is dropped and Directions stands alone,
  start-aligned; the distance line returns when the phone has a position.
- **Rankings/Insights segment (Q-113).** Fixed width on both tabs; the sort button is not drawn on
  Insights (its space is kept) or on an empty list.
- **Empty (D14, Q-70).** The quiet second path "Add from what you’ve tasted"; see Behaviour.
- **Pushed place page.** Its preview carries the pin, not a kind glyph (A115).
- **Band chips.** `.fchip .dot` is a 4×16 band bar (D13), inside the `lp` block, so Social-Placing has it.
- **Gutter (Q-68).** The dock keeps the 16 px gutter; Add a place ends at 374 (A122).
