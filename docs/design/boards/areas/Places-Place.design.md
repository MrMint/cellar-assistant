# Places-Place · design note (round A, part places)

A place: its page, its quick card over the map, the menu scan, and the add-a-place forms.
State prop `start`; 20 states, all kept.

## What is primary

On the page and on the quick card: **Rank it**, solid, while you have not ranked the place (S7).
Once ranked, **Directions** is solid when the place is 50 m or more away. On a place you made that
is under review, Directions is solid and `Rank it` is a ghost door to the list; when it was
rejected, **Fix it** is the one solid button. A closed place has no Directions.

## Hierarchy (page, N-16)

1. A plain sticky bar: back and More. In the map's sheet the grab handle sits inside it.
2. The kit hero photo, only when the place has one (`photo`). No empty plate.
3. The whole name (`t-title`, never cut), then one meta line of kinds, ending `· Closed` for a
   closed place (kit-rules §1.2). No `Closed for good` box.
4. The offline strip, the summary, the review card (a place you made).
5. **Your rank**: the big kit chip and band; or `Not ranked` with `Rank it`.
6. **Directions**, full width.
7. Four action tiles in fixed slots: Want to try (Add photo once visited or yours), Visited,
   Favorite, Share. A ranked place shows Visited on. Share is off until a place is approved.
8. Address card (`Madison, WI · 502 m`). AI suggestions. On your lists. Menu, only when there is
   a menu or a scan to offer. Footer.

One order on page and card: verdict, Directions, actions.

## Components

- **Your rank card:** `rk big k{band} t-title num`, band word, `'of ' + count(TOTAL, PLACE)`. Tap:
  the band sheet. Unranked: `Not ranked`, with `Add to a list` as the teal text door.
- **Action tiles** (`.qacts > .qa`): glyph over label, equal widths, each at least 44 px tall.
  On: the tile takes the selected surface and its glyph goes to ink; the label stays. Love is the
  only one whose glyph turns the heart red and fills. A place you made has three (no Want to try).
- **Address card:** street, then `Madison, WI · 502 m from Home Cellar`. Tap: the map at this place.
- **On your lists:** list name with the kit rank chip at the end of the line; sub
  `Very Good · added Nov 24` through `facts()` and `dateFact()`.
- **Menu card:** the heading's count follows the heading (`Menu 11`); `From your scan · Nov 24`.
  Empty: `No menu yet` and `Scan a menu`.
- **Quick card (W-19):** nav row (`‹ 2 of 3 in view › ×`), an optional photo strip, the name,
  one meta line (`Cocktail bar · 118 King St · 502 m`, `Closed` last), the verdict row, the four
  labelled actions, Directions and Open page. 334 px tall; 48 more for a place you made.
- **Map marks:** the Map board's language. Your ranked place is its rank chip, another place is a
  kind disc with its glyph, a cluster is a count disc ringed in its best place's band, and every
  mark is named. The add-a-place spot keeps its tail, so it reads as "here", not as a place.
- **Dock rows:** kit place rows, 56 px; heading `In view 3` or `Found 3`.

## States

| State | Shows |
| --- | --- |
| `page` | Unranked place, no menu, no photo: fits one screen |
| `sample` | `Menu 11`, `From your scan · Nov 24`, the menu's lines |
| `closed` | `Closed for good` note; no Directions |
| `mine` | Review card `Under review` (Edit, Delete); three actions; suggested kinds |
| `rejected` | `Not approved` (Fix it, Delete) |
| `offline` | Strip under the title |
| `noscan` | Menu card without the scan button |
| `scan-slow` | `Reading the menu · Stop`, steps, `Taking longer than usual · Check again` |
| `scan-failed` | `Couldn’t read that menu · Try again` |
| `map` | Named marks, dock collapsed |
| `link` | Quick card on a selected place, pin centred in the map left above the card |
| `drawer-load` | Card nav and skeleton |
| `drawer-error` | `Couldn’t load this place · Try again` |
| `gone` | Toast above the collapsed dock |
| `create` | Add form, pins dimmed, spot marker |
| `details`, `details-noaddr` | The details forms, unchanged |

Doors: back → where you came from; More → the place's menu; rank card → band sheet or the tier
list; Directions → Maps; Share → link copied; address → the map; Scan a menu → the camera;
Add a photo → the camera; a list row → that list at this place; card nav → the previous or next
place in view; Open page → `page`.

## What I rejected

- **The 320 px photo plate with "Add a photo" in it.** It pushed the name and every action below
  the fold for a photo no place in the fixture has. Add a photo is now a row at the foot.
- **A heart in the title corner.** A glyph with no label, far from the thumb; it is now `Love` in
  the action row.
- **Directions as a small button inside the address card.** It is the most likely tap on the page.
- **A solid Open page on the card.** The card already shows what the page would; the job at a
  card is going there.
- **A "Closed for good" pill beside the name.** It fought the rank chip for the end of the line.
- **Counts on the dock's kind chips** (W-2).

## Rules sibling boards keep

1. A place's page has one solid button. It is Directions, and a closed place has none.
2. A place's actions always carry labels (W-19), in this order: Want to try, Visited, Love, Share.
3. No empty photo plate. A place without a photo starts at its name.
4. Your rank is the kit chip; it is never typed. `TOTAL` is the sum of the band counts.
5. Place types pass through `catWord()` → `label('place_type', …)`: sentence case (W-21).
6. The map's locate control and credit follow the theme (W-20).
7. Dates are `dateFact(iso, TODAY)`; meta lines are `facts([...])`.

## Revision (round A)

This section overrides anything above that disagrees.

- **The map is Map's (RA-10).** The same `paint()`, pins, labels, user dot, chips, locate control
  and town row, copied unchanged. This board keeps a closer zoom (1.743 × 2.112 m per px, a
  720 × 900 frame), because the add-a-place pin, the address lookup and the form strip measure in it.
- **Colour means band only (RA-9).** The `--pc-*` kind colours are gone. The heart's word is `Favorite`.
- **Quick card:** Map's card. The name row is the door to the page; `Open page` is gone.
- **Add forms (B1, RA-4):** the primary is solid once name and kind are set, and dim (class `off`,
  `aria-disabled`) only on the empty form. The offline strip's class is now `offl`.
- **Who sees a new place:** `Only you see it until it’s checked`, the same sentence as Capture-Place.
- **Place types** go through `label('place_type', …)`; the local `CAT_WORD` is gone (RA-5).
- **No `from Home Cellar`** beside the distance (S5).

New states:

| State | Shows |
| --- | --- |
| `photo` | The page with a photo in the kit hero. The photo is a stand-in; a board note says so |
| `sample-more` | `sample` scrolled to its foot: the menu card, `All 11 lines` (RA-13) |
| `mine-more` | `mine` scrolled to its foot: suggested kinds, menu, `Added by you` (RA-13) |

Jobs moved: `Open page` → the name row; `Add to a list` → `Rank it` (the band sheet; on a place of
your own, a door to the list); the `Add a photo` row → slot 1 once visited, and the More sheet;
the `Closed for good` box → the meta line; Share on an unapproved place → off.

## Refined (2026-12-05)

Round 6 applies "Today, refined" (`STYLES-4-refined.md`). It changes the look only: all 20 states keep every control and word.
The shared layer is identical to Map's (RA-10).

- **Type.** The place's name is 34/38 300, the same as the item page's name. Card heads ("Your rank", "Menu", "Under review") are 20/24 300 in ink.
  The add-a-place sheet title is 24/28 300, and menu line names are 17/22 400.
- **Outlines off containers.** Cards, the address card, the review and rejection boxes, the menu lines and the action bar are now tone only.
  The action bar keeps its dock shadow.
- **Controls keep a boundary.** Directions (ghost), the four action tiles, Edit and Delete, Scan a menu, All 11 lines, the kind chips and the suggested-kind chip all have an edge-2 outline.
  A selected tile or kind (Visited, Coffee, Cocktail bar) takes the sel fill and an ink outline.
  Rank it, Directions on your own place, Fix it and Add here stay solid teal.
  Text links ("More kinds", "More details", "Stop", "Try again") keep the action ink.
- **Space.** The page body is 24 apart, and the title block is 4 apart. Radii come from the 4/6/8/16 scale.
- `page` still reaches Menu and the Google credit inside 844.
- **One control standard** (`r6/CONTROLS-STANDARD.md`): selected words are ink. A control fills raised while pressed, and a selected one stays sel.
  A run of place rows is one panel parted by hairlines. On the dock and in a sheet that panel is the card surface itself.
  No control sits on raised, so edge-2 serves everywhere.
