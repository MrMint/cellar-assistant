# Lists, desktop (1440×900)

Board: `desktop/Lists-desktop.dc.html`, prop `show`, both themes. Phone sources: `screens/Tier-list`,
`areas/Social-Lists`, `areas/Social-Placing`. The rail and the keys dialog are copied from
`desktop/Home-desktop` (`rail`, `keys`). Cast: the list "Every place I've been, ranked" (113 places,
bands 11 / 15 / 42 / 22 / 23, shared with Friends, updated Nov 30). The index cards come from
Social-Lists.

## What is primary

- **Index:** your lists. Pinned Top rated, Favorites and Want to try sit in a 280 left column, with
  a "Sections" jump list under them. Cards sit in a grid (`auto-fill, minmax(300px, 1fr)`) under
  Yours, From friends and Discover.
- **A list:** the ranked rows in one 720 column. Beside them:
  - a sticky band index (168) on the left, where a click jumps to a band;
  - a 360 side column on the right that holds Insights.
  The side column swaps to Filter, which is non-modal. A place or a compare opens as the 440
  detail pane, `card` fill, full height under the header. The list then narrows to 672 so nothing
  is covered.
- **Header (76):** title 28/32 300, then the actions (Share, More), then the 320 search field with
  its "/" keycap at the right end, as on Home.

## States (manifest steps, owner `lists-desktop`)

| Step | What it shows | Route |
|---|---|---|
| index | Pins, Sections, and Yours 5, From friends 3, Discover 2 | `/tier-lists` |
| index-hover | Pointer on the "Madison drinking spots" card, with a `raised` fill | — |
| index-loading | Pins without counts; card skeletons | — |
| index-empty | "No lists yet", New list; the pins read 0 | `/tier-lists` (first-run) |
| index-error | "Couldn't load your lists", You're offline, Try again; the pins show without counts (Q-41) | — |
| new-list | 560 dialog: kind, name, description, who can see it, "From my ratings", then Create list (⌘↩) | — |
| ranked | Default list page with the Insights column | `/tier-lists/{tierList:Every place}` |
| ranked-hover | Pointer on #4, with a `raised` row fill | — |
| loading | Skeleton rows, band index and Insights; Edit order off ("Waits for the list to load") | — |
| empty | "Nothing ranked yet", Add a place; side meter "Insights start at 3 places" | `/tier-lists/{tierList:Empty list}` |
| error | "Couldn't load this list", You're offline, Try again; the column positions hold | — |
| arrange | Order popover: By rank / Nearest / By city / Crowd's rating | — |
| list-menu | More: View on the map, Details, Delete list | — |
| filter | Filter panel; Cocktail bar gives 12 of 113; Edit order off with "Clear filters to edit the order" | — |
| filter-none | Restaurant + Outstanding gives 0 of 113: "No places match", Clear filters | — |
| pane | #5 North Loop Brewing in the 440 pane (Map's pane: no hero, rank, Directions solid, Add photo · Visited · Favorite · Share, summary, address); the row ringed; the page's Add a place drops to an outline while the pane is open (Q-44) | — |
| edit-order | Edit order: Undo, Redo (off), Add a place, Done; keycap strip; #8 has the keyboard ring | — |
| edit-dragging | #8 lifted; its hole is dashed; the drop slot sits under #13; the ghost reads "#13 · Very Good"; Very Good is targeted in the band index | — |
| moved | #8 Badger Lantern Pub now at #13 Very Good, ringed; the toast reads "moved to #13 · Very Good" with Undo | — |
| compare | ⌘-click picks #2 and #3; the Compare pane (the same 440 pane frame) has Swap them (Q-45, O-10) | — |
| add-place | 560 dialog with search and "Near you · not on this list"; 2 picked, Add 2 places | — |
| add-pair | "Which do you like more?": Copper Still vs #2 Saint Agnes, Outstanding, 2 of 4 | — |
| keys | Keys dialog (Home's shape): Anywhere + In Edit order / On this list | — |

## Advanced jobs (three), and why

1. **Edit order by mouse drag and by keyboard** (Alt ↑/↓; Alt ⇧ ↑/↓ for the top or end of the
   band; 5–1 for a band; Delete; ⌘Z / ⇧⌘Z). A list of 113 is the reason this area exists. On a
   phone a long move is many small drags. On desktop it is one drag with a visible destination
   (the band index lights the target band), or one key. Keys B-417 and B-422 already exist in the
   app, desktop only.
2. **The 440 place pane** (Space, J/K to walk the list). Most visits to a list are "what was that
   place?". The pane answers that without leaving the rank, and J/K turns the list into something
   you can read through.
3. **Compare two** (⌘-click two rows, or C). This is the desktop form of "Which do you like
   more?". Placing a new place asks it pairwise (add-pair, B-435 to B-444). Compare lets you ask
   it of two places already ranked, side by side, and Swap them settles it in one click.

Not drawn: comparing a list against a friend's version of it. It would need data the app does not
have.

## Doors

- **Rail:** Home, Cellars, Add (into Home Cellar), Lists (current), Map; Keys opens the keys
  dialog; Me goes to `/me`.
- **Index:**
  - A pin opens `/rankings` (Top rated), `/favorites` or `/want-to-try`.
  - Sections jumps to its section.
  - A card opens `/tier-lists/[id]`.
  - New list (C) opens the new-list dialog, and Create list lands on the new list.
- **List header:**
  - Back returns to `/tier-lists`.
  - Share opens the share dialog, or the "make it shareable" notice.
  - More opens the menu:
    - View on the map goes to `/map?list=`.
    - Details opens a 560 form dialog (rename, description, privacy).
    - Delete list opens a 440 confirm.
- **Rows:**
  - A click or Enter opens the place page.
  - Space opens the place pane.
  - ⌘-click selects a row; with two selected, the Compare pane opens.
- **Band index:** a click jumps to that band. In Edit order, a click drops the picked place there.
- **Toolbar:**
  - Order opens the popover.
  - Filter (X) toggles the panel.
  - Near me sorts by distance.
  - Edit order (E) enters edit mode.
  - Add a place (A) opens the add dialog. Picking a place whose band is taken leads to the pair
    dialog.
- **Pane:**
  - Previous and Next walk the list.
  - Open page.
  - Directions (solid, D) opens maps.
  - The tiles: Add photo, Visited, Favorite, Share. Want to try stays on the place page and its key W.
  - Close (Esc).
- **Insights:**
  - A Shape bar filters the list to that band.
  - A Standout opens a filtered list.
  - Try this next opens the place; the bookmark saves it to Want to try.
  - Rewrite asks the AI again.
- **Toast:** Undo.

## Keys

Global keys are as in Home-desktop: G H, G C, G L, G M, G P, /, N, ?, Esc.

| Where | Key | Does |
|---|---|---|
| Index | C | New list |
| Index | / | Search lists |
| List | J / K | Next, previous row |
| List | Enter | Go to its page |
| List | Space | Place pane |
| List | [ / ] | Band before, after |
| List | S | Order popover |
| List | X | Filter panel |
| List | I | Show or hide Insights |
| List | E | Edit order |
| List | A | Add a place |
| List | ⌘-click | Pick a row |
| List | C | Compare the two picked |
| Edit order | Alt ↑ / ↓ | Move up, down |
| Edit order | Alt ⇧ ↑ / ↓ | Top, end of the band |
| Edit order | 5 … 1 | Move to that band (5 is Outstanding) |
| Edit order | Delete | Remove (with an Undo toast) |
| Edit order | ⌘Z / ⇧⌘Z | Undo, redo |
| Edit order | Esc | Done |
| Pair dialog | ← / → | Pick that one |
| Pair dialog | = | About the same |
| Pair dialog | S | Skip |

Collisions, checked against L5-22:

- F and M are not used on this page.
- 1–5 act only inside Edit order, where nothing else listens for digits.

## Accessibility

| Part | Role and name | Notes |
|---|---|---|
| Rail | `nav "Main"`; Lists has `aria-current="page"` | Copied from Home; Keys is `aria-haspopup="dialog"` |
| Band index | `nav "Jump to a band"`; the current band has `aria-current="location"` | Each link names the band and its count. In Edit order it also names its key |
| Rows | Links named "#5 North Loop Brewing, Outstanding, Brewery, Minneapolis" | The rank badge is text; the band colour is never the only cue (the section header names the band) |
| Edit rows | `listitem`, `aria-roledescription="sortable"`, `tabindex=0` | A move is announced politely: "Badger Lantern Pub, #13, Very Good" |
| Toolbar | `toolbar "List actions"` / `"Edit order"` | A disabled control stays focusable, `aria-disabled`, with its reason in `aria-describedby` |
| Order popover | `listbox`, options `aria-selected` | |
| More | `menu` / `menuitem`; Delete opens a confirm | |
| Filter | A non-modal region; chips are toggles (`aria-pressed`) | The count "12 of 113" updates in place |
| Place pane, Compare | `section` named by the place / "Compare 2 places" | Esc closes; focus returns to the row |
| Dialogs | `dialog`, `aria-modal`, labelled | 560 forms; the keys dialog is 560 and centred on the content area |
| Pair dialog | The two cards are buttons with `aria-keyshortcuts` ArrowLeft / ArrowRight | Progress is "2 of 4" in text |
| AI read | Sparkle glyph and the words "Written by AI · Nov 30" | No colour marks the AI |
| Toast | `status` | 460, centred on the content area, bottom 24 |

## Job map (phone to desktop)

| Jobs | Phone | Desktop |
|---|---|---|
| B-393 to B-398, B-401 and B-402 | Lists tab, sections, cards, New list | Index (pins, Sections, card grid), new-list dialog, index-empty |
| B-399, B-400 | More per section, scroll restore | The grid shows every card; scroll restore is behaviour (not drawn) |
| B-387 to B-391 | Top rated | Top rated pin → `/rankings` (drawn in its own area) |
| B-403 to B-405 | New list page | new-list dialog: kind, name, description, who can see it, the "From my ratings" switch, Create list |
| B-406, B-408, B-409 | Banded list, open entry, `?item=` deep link | ranked; the row opens the page; a deep link lands with the row ringed and the pane open (pane) |
| B-407 | Owner / my / public rating per entry | **Moved deeper:** the place pane, not the row (not drawn on the pane) |
| B-410 | Rankings and Insights tabs | No tabs: Insights is the side column; I hides it |
| B-411 to B-413, B-457 to B-459 | Map, Share, Edit page, Delete | More menu (map, Details dialog, Delete confirm), header Share. Details and the confirm are not drawn (same form as phone, in a 560 dialog / 440 confirm) |
| B-414 | Empty list's add | empty |
| B-415 to B-425 | Arrange mode, drag, keys, remove, undo/redo, Done | edit-order, edit-dragging, moved; the remove-undo toast has the same shape as moved |
| B-426 to B-434 | Add entry sheet | add-place (search, picks, "Add 2 places"). **Not drawn:** the item-list sections (From your cellars, Tasted not ranked, Friends ranked highly) and "show more"; a place list shows "Near you · not on this list" instead |
| B-435 to B-444 | Pairwise placement | add-pair (B-436 to B-439). **Not drawn:** landed (B-440), undo (B-441), direct place (B-442), retry (B-443) |
| B-445 to B-456 | Insights | Side column: AI read, Shape, Standouts, Try this next, kinds; loading skeleton; empty meter. **Not drawn:** AI-unavailable notice (B-451), passport / heatmap / donut as separate charts (B-446 to B-448; the kinds mix stands in for them) |
| B-460 to B-463 | Add to a list from an item or place | Lives with the item and place pages, not here |
| B-464 to B-477 | Share pages | Signed-out share pages, not this board |

## Needs seed

- Counts for the Favorites (8) and Want to try (10) pins, and Top rated (190).
- Places near Madison that are not on the list, with kinds, for add-place.
- A stored AI read for the list, for Insights.
- A second list with 0 entries ("Empty list").
- A first-run account with no lists.

## What the app would need

- **SideRail as drawn on Home-desktop.** Today `SideRail.tsx` has a Keys button, a teal Add and
  More.
- **Keys:** a page-scope key layer (J/K, [ ], S, X, I, E, A, C, Space) that defers to text fields
  and dialogs. Edit order keys: Alt-arrows, 5–1, Delete. Pair-dialog keys. Each key shows in the
  keys dialog's "On this list" column.
- **Sticky band index** with jump-to and a drop target. dnd-kit's `TierBoardDnd` needs a droppable
  per band entry.
- **Detail pane (440)**, shared with Map (`MapPlacePane`), opened from a list row with J/K.
- **Compare pane:** multi-select rows (⌘-click), Swap them as one undoable edit.
- **Filter side panel:** non-modal; kinds, city, state, band and distance facets. The facets need
  counts from the list query.
- **Desktop pairwise dialog:** `PairwisePlacement` in a 560 dialog with keyboard picks.
- **Endpoints:** none new beyond facet counts and nearby-not-on-list (places by distance, excluding
  the list's entries).

## Phase 5 (c) round (c-add)

- **Q-41 index-error:** the pins show without counts. Their names are fixed and need no server, so the column holds its
  place. A count pill beside "Couldn't load your lists" read as still loading.
- **Q-44 pane:** there is one place pane (J2), and Map-desktop's version wins. Directions is solid, under the rank, with
  no hero; Add photo is the first tile. While the pane is open, the page's Add a place is an outline, so the screen keeps
  one solid (as in Add-bottle Q-18).
- **Q-45 compare:** compare-two stays, desktop only (O-10). It opens in the same 440 pane frame.
- **Q-47 add-place:** places you have marked Visited but not ranked lead. They belong on "every place I've been", like
  "Tasted, not ranked" on an item list. Near you · not on this list follows. It picks many and confirms with "Add 2
  places" (RA-19(5)), then each pick is placed pairwise in turn. `full` has no visited-unranked places, so the step
  shows Near you only (seed ask for the lead).
- **Crown (Q-108, c-lists):** the owner's #1 crown sits centred on the picture well's top edge (Tier-list's
  `rpcrown`, A157), never on the meta line.
- **Rows (A157, owner override, PR #941):** as Tier-list's rows: the item's picture leads, a 48 px well (the kind's
  glyph on `raised` when there is no photo; `sel` on a hovered or selected row, whose fill is `raised`), with the rank
  as a "#n" badge in the band fill on its bottom-right corner and a 2 px card-coloured outline. Rows are 64 px, the
  app's row, so the pre-scrolled steps' geometry (`ROW`) and the drag ghost follow; separators start at 70 px. The
  drag ghost (`edit-dragging`) shows the same tile. The place pane's rank row and Compare keep the 40 px rank tile:
  they are a rank readout, not a list row.
- **D15:** disabled controls are `raised` with an `ink-3` label (loading: Edit order, Add a place); no opacity left.
  **Rail:** Add box 48×44, hover `raised` plus a dash ring, pressed `sel` (D6).
