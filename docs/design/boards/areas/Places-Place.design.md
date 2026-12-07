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

## Round 8 (2026-12-06)

R8-STANDARD applied. This page is the one place page: Social-Lists `add-place` copies it (L3-02).

- **Hero (L3-10).** A map snippet with the place's pin. It is the rank tag when ranked, and a 36 px ringed disc when not.
  A photo is the hero when the place has one. Glass back and "…" sit over it.
  The `-more` and `-pressed` states scroll to the end and show the compact bar.
- **Your rank (L3-11).** One block. Ranked: a row with a rank tile and no chevron, which opens the band sheet. Unranked: "Not ranked" and a ghost "Add to a list".
  Cellars-Pour matches this.
- **Address card.** Directions is the trailing button in the address row, not a full-width bar.
- **Share off (L1-18, L4-17).** "Share opens once it’s checked" sits under the tiles, linked by `aria-describedby="pp-off-why"`.
- **On your lists.** Page rows, each `<a>` with a rank tile and a 16 px chevron (L4-01).
- **Delete (L1-10).** Removed from the review card. It lives in "…" with its ConfirmSheet; `mine-menu` (new) shows it.
- **Create (L2-06, L2-08, L2-15, L1-19).** The sheet covers the tab bar. New steps:
  - `create-keys`: keyboard 336+44, "Add here" kept above the keys.
  - `create-busy`: "Adding", spinner, `aria-busy`, at full strength.
  - `create-draft`: the sheet reopened with its draft after a drag down.
- **New steps:** `ranked`, `ranked-pressed`, `mine-menu`, `create-keys`, `create-busy`, `create-draft`.
- **Map states** copy Map round 8's geometry: map view 746, dock at bottom 98 and 684 tall, towns at top 62.

**Doors**
- "Your rank" row: opens the band sheet (sheet; no chevron).
- "Add to a list": opens the list picker sheet.
- On your lists row: pushes that list's tier list (page; chevron).
- Directions: leaves for the maps app.
- Action tiles (Visited, Want to try, Favorite, Add photo): toggle in place, with a toast offering Undo.
- "…": opens the menu sheet (Edit, Delete place → ConfirmSheet).
- Map quick card: as on Map. "Open page" pushes this page.
- Create sheet: a kind chip picks; "Add here" submits.

**Accessibility**

| Control | Role | Name pattern | Announces |
|---|---|---|---|
| Back | link | "Back" | — |
| "…" | button, `aria-haspopup="menu"` | "More for {name}" | — |
| Your rank row | button, `aria-haspopup="dialog"` | "Your rank, {band}, #{n} in {list}" | opens a dialog |
| On your lists row | link | "{list}, #{n}" | — |
| Directions | link | "Directions to {name}, {distance}" | — |
| Action tile | button, `aria-pressed` | "{word}" | pressed or not |
| Share (off) | button, `aria-disabled` | "Share" | its reason, via `aria-describedby` |
| Kind chip | radio in a radiogroup | "{kind}" | selected |
| Add here (busy) | button, `aria-busy` | "Adding" | busy |
| Toast | status | Undo or View | polite; pauses on focus |

**Desktop (next round)**
- From md up, the page sits in Map's 400 px `MapPlacePane` (L5-11).
- The create sheet becomes a dialog.
- Keys: E edit, D directions, through the KeysDialog (L5-22).

## Round 8 sweep (2026-12-06)

- **Tab bar (RA-18 (1)).** Five slots, copied from kit-rules `tab-bar`: Home · Cellars · ＋ · Lists · Map, 64 + 34 px. The lit tab has a `sel` pill behind its glyph, a 700 ink label and `aria-current="page"`; the pill parts from the bar at only about 1.5:1, so the label weight and `aria-current` carry the state. Each tab is a link.
- **＋ is neutral (owner, 2026-12-06).** Same size and shape (56×44, r8), `raised` fill, a 1.5 px `ink-3` ring, the glyph in `ink`; pressed fills `sel`. Teal on a page now means only that page's main action.
- **Lit tab.** Map is lit on every state: this board reaches the page from the map. A place opened from a list keeps Lists lit (the list boards draw that path). ＋ is named "Add, at {place}" on the page, "Add" on the map.
- **Me avatar.** The `map` states draw the Map tab root, so the avatar sits at the end of the search row after Map options, as on the Map board; hidden while a query is typed. The place page is pushed, so it has none.
- **More.** The More slot is gone; its rows live under Me (RA-18 (2)). The page's `…` (More for {name}) is unchanged.
- **Rank tiles** read "#12" in the Your-rank block, the map's quick card and the rows (R8 §2).

## Phase 5 (c) round (2026-12-06)

This section overrides anything above that disagrees. Older lines it replaces: "What is primary" (Rank it), rule 1 of
"Rules sibling boards keep", the `link` and `noscan` rows of the first States table, and `All 11 lines`.

**One solid button (D10).** Page and quick card follow one table:

| The place | The one solid |
|---|---|
| Not ranked | "Add to a list" (page and card alike) |
| Ranked, 50 m or more away | Directions |
| Ranked, under 50 m | none |
| Closed | none; "Add to a list" if it is not ranked |
| Yours, under review | Directions ("Add to a list" is a ghost door to the list) |
| Yours, not approved | Fix it |

**The quick card carries the verdict (Q-97).** Ranked: the rank row (tile, band, "of 113 · Every place I've been, ranked"),
which opens the band sheet. Not ranked: "Not ranked" and a solid "Add to a list". The rank line names the list it
reports (O-2), on the card and the page.

**A shared link lands on the page (Q-101).** `link` is now the page opened from a link: there is no history, so the back
control is a "‹ Map" pill that opens the map at the place. The page already carries the map in its hero, and a link's
reader wants the whole place, not a third of the screen. The quick card the link used to open is kept as `card`
(Copper Still, not ranked, solid "Add to a list").

**A menu scan is a section of the page (Q-99, O-7).** The Menu card shows the scan's top lines, "From your scan · Nov 24"
as plain meta, and one door: "See the whole menu", a page row with a chevron. That page is the scan's own page (the
app's `/map/scans/{id}`): title "Menu", sub "Lakeside Tap House · Your scan Nov 24", every line by group, "Scan another".
Reading, slow and failed scans show in the section (`scan-slow`, `scan-failed`); "Menu read · View" opens the whole
menu. The old "From your scan" door (to a scan result page) is gone: the whole menu is that page.

**`noscan` draws no Menu card.** With no menu and no way to scan, a "No menu yet" card would be a dead end with nothing
to press. The Menu card shows only when there is a menu or a scan to offer.

**One add-a-place form (Q-102).** `create` and Capture-Place `new-place` share their parts in one order: title and its
control, a pin line with the pin glyph, the name, "Already on the map?", the six kinds, "More kinds", the address row
with "More details", the hint, the primary. They differ only where the truth does: here the control is × (the sheet's
root) and the pin line says "Drag the map to set the spot"; the primary is "Add here". The sheet is 32 px taller
(DOCK.add 500, 642 with a match). With the keyboard up, "More kinds" hides with the address row.

**Town chips** take the locate disc's 2 px paper rim outside their ring, so the ring holds 3:1 over any paint. The row
is 3 px taller each way so the rim is not clipped.

**Board notes cut.** The "Board note · sample place and menu" lines are gone: Lakeside Tap House and its scan are cast.

**New step:** `card` (board-only).

**Doors (changed)**
- "Add to a list": the list picker sheet; on an unranked place it is the solid button.
- "See the whole menu", "Menu read · View": the whole-menu page.
- "‹ Map" (from a link): the map at this place.
- "More kinds": the kinds sheet. "More details": the details form.

## Sweep 2 (2026-12-06): the crown (D23)

- **The owner's #1 wears the crown on its rank tile (D23, Q-108), as on Tier-list.** Wherever this board draws a rank
  tile (the Your-rank row, the On-your-lists row, the quick card, the dock's rows) and the place is #1 on "Every place
  I've been, ranked", a gold crown sits on a pill of the row's own fill, centred on the tile's top edge; the pill takes
  `raised` while the row is pressed. Never on the meta line, never on a map pin: a pin is a photo and its "#n" chip
  stays plain.
- **New step:** `ranked-top`: the page of the fixture's #1 (Outstanding, first: Clark Street Roasters). The board reads
  it from the cast (`TOP`), so a regeneration keeps it.
