# kit-rules · design note (round A, part K)

## Phase 5 (c) round (2026-12-06)

This section rules over everything below it.

- **Lit tab (Q-16).** The lit tab's `sel` pill now carries a 1 px inset `ink` ring, the
  selection standard every chip and segment uses, and its label is 700. The pill alone parted
  from the bar at about 1.5:1, so in light it nearly vanished; the ring holds well over 3:1 in
  both themes. Every board that copies this bar takes the ring in the sweep.
- **Band scale (Q-17), kept.** The Bad end (`band-1`, salmon `#e8615a`) stays. It is the end of a
  ramp, always on a numbered tile with the band word on the meta line, never a heart's shape or a
  colour alone; the heart is `#fe0000` / `#e0001b`, a glyph. The values are the app's tokens
  (`--ca-band-*`), so a change would be a token change, not a board one.
- **Busy button (D20), new state `busy-button`.** At rest: one solid and its outline sibling. Busy:
  the primary keeps its fill and width and reads its verb in -ing after a 16 px arc in the label's
  ink (`Save` → `Saving`, `Add a bottle` → `Adding`, `Send 2 pages` → `Sending`); its siblings are
  disabled in the D15 look; `aria-busy="true"` on the primary, `aria-disabled` on the siblings.
  Disabled (D15): `raised` fill, `ink-3` words, never an opacity. Needs a manifest step (route null).
- **Rank text is `#n` (RA-19(7)).** Rank tiles read `#10`, `#86`, `#106`; `#106` drops to 13/16.
- **A cellar counts bottles (D18, L7).** Every cellar count line reads `27 bottles · 5 open`,
  whatever the kinds in it (`Coffee & Tea Drawer` is `24 bottles · 4 open`). The item page's
  `Your bottles` / `Your bags` and the nouns table keep the kind's unit.
- **What the renders show now** (replaces the stale lines in the history below):
  - `meta-bar`: back chevron, `Home Cellar` 28/32 light with `27 bottles · 5 open` under it, `Edit`
    and the Tiles/Rows switch at the right; the search field with `A–Z` sort; the `Open` chip
    (`5 Open`) and the type strip (`27 All`, `3 Beer`, `21 Wine`, `2 Spirit`, `1 Tea`), all outlined.
    Tiles are 300 px, the photo filling the tile with the caption on a fade; no-photo tiles are a
    raised well with the 64 px kind glyph and no words (D19: no "No photo" line).
  - Rows are about 64 px: a 40 px well or rank tile, a 17/22 name, one meta line, the chevron.
  - Me avatar: a 32 px disc; the badge is an `ink` disc with a `bg` digit (`1`, `9+`, or none) at its
    top right, inside a 44 × 44 target.

## Round 8 (2026-12-06): safe-area frame, row rule, tab bar, Me avatar, activity row

Every state now draws the 54 px status bar and the 134×5 home indicator; the page sits between.
The text below this section is round 7's and stays as history; where it disagrees, this section
rules.

### What changed in the round 7 states

- **meta-cards (L1-21):** the Edit button nested inside the cellar card is gone; the card is one
  link. Edit moves to the cellar page (Cellars-Shelves draws it). One tap deeper; flagged.
- **meta-rows (L1-01, L4-04, L4-05):** every row is a page link with a 16 px `ink-3` chevron. A
  ranked place leads with its 40×40 r4 rank tile (`#n`, RA-19(7)) and its meta line ends with the band
  word; round 7's `#n` chip at the end of the name is gone. Unranked places keep their glyph well.
  Separators are 1 px `edge`, inset to the text column (64 px).

### New states

| State | Draws |
|---|---|
| tab-bar | The 5-slot bar lit as Home, Cellars, Lists and Map (Map's bar shows ＋ pressed); how ＋ is named. ＋ is neutral by the owner's ruling of 2026-12-06: `raised` fill, 1.5 px `ink-3` ring, `ink` glyph, `sel` pressed; size and shape unchanged |
| me-avatar | The avatar in a tab root's header; badge "1", "9+", none; in the compact bar |
| row-rule | Page rows (item with photo and stars, ranked place, list) with chevrons; a sheet row with none |
| row-pick | Picker rows: 22 px radio, 1.5 px `ink-3` ring, picked teal with an `on-act` check; the action row with a teal verb |
| row-pressed | Pressed rows (fill `raised`, neighbours' hairlines hidden); rank tiles at 1, 2 and 3 digits (Northpoint Café, 106, 13/16) |
| feed-row | Your activity rows (check-in, add, rank) with one pressed; friends' rows with the bookmark |

### Doors

Specimens only: a page row's door is its page, a sheet row opens its sheet, a picker row picks
and closes the sheet, an action row does its verb. Feed rows go to the item or place page; a
friend's bookmark saves to Want to try with Undo.

### Accessibility

| Control | Role | Name | Announces |
|---|---|---|---|
| Page row | link | everything the row says, rank first ("Number 10, The Gilded Lily, …") | pushes |
| Sheet row | button, aria-haspopup=dialog | its title | opens the sheet |
| Picker row | option in a listbox, aria-selected | its title | picks |
| Action row | link (cover) + verb is aria-hidden text | "2 menu matches to confirm, Lakeside Tap House. Check" | does it |
| Feed row | link (cover) + bookmark button | verb, name, stars, day | pushes |
| Tab | link, aria-current | its label | switches |
| Avatar | link | "Me, 1 friend request" | pushes Me |

### Contrast (measured from this board's tokens)

Dark / light: chevron and radio ring `ink-3` on card 7.10 / 6.93, on raised 5.70 / 5.76; check
`on-act` on `act` 6.70 / 5.71; teal verb `act-ink` on card 8.07 / 6.16, on raised 6.48 / 5.11;
badge digit `bg` on `ink` 18.94 / 16.53; rank tile digits `on-k` on k1–k5 5.67–11.45 both themes.
Neutral ＋: its ring `ink-3` on the bar (`card`) 7.10 / 6.93; glyph `ink` on `raised` and on `sel`
well over 4.5 in both themes. Rank tile boundary: dark fill on card 3.89 or more; light needs the `k-edge` ring (k3 fill alone is
1.65 on white, with the ring 4.00), so every rank tile and mini chip carries it.

### Desktop (next round)

Rows keep their anatomy on desktop; the tab bar becomes the side rail. Not drawn.


A demo board, not a screen of the app. It draws the four shared rules of `round-a/kit-rules.md` once, on the
full fixture, in both themes, so the five area designers and the owner can see them before any board changes.
`route: null` on every step. It changes no other board.

## What is primary

The **meta line**: one line of plain words, facts joined by ` · `, no glyph, chip or avatar inside it. Every
state shows it on a different subject. Everything else on the board (photos, plates, stars, chips) is the
boards' settled kit, copied unchanged from `Cellars-Shelves`.

## Hierarchy, the same on every subject

1. The name: `t-head`, ink. Two reserved lines on a tile, one line on a row or card.
2. Meta line 1: `t-cap`, ink-2.
3. Meta line 2, where there is one: `t-cap`, ink-3.
4. One mark at a line's right end, or the verdict foot on a tile. Gold only on the owner's stars; red only
   on a heart that is on; teal only on Edit and the Add labels.

## States

| State | Shows | Owner rows | Doors |
|---|---|---|---|
| `meta-cards` | Cellars index: heading with its count, four cellar cards (mixed, shared, a friend's one-type, a friend's mixed) | N-02, W-11, W-12 | card → that cellar; Edit → edit cellar; New → new cellar |
| `meta-bar` | Home Cellar: sticky bar (search, sort, Open chip, type strip) and four tiles of equal height | N-04, N-05, N-06 | back → Cellars; chip and segments filter in place; sort → sort sheet; tile → item page; heart toggles in place |
| `meta-rows` | Rows: three items, three places (two ranked, one not), two cellars, one list | N-05, W-21 | each row → its page |
| `nouns` | The noun table, every cellar's count line, the item page's "Your bottles" and "Your bags" | N-23, W-12 | none: specimen sheet |
| `labels` | Written labels from the cast's enum tables; the date table | W-13, W-21, W-24 | none: specimen sheet |

No empty, loading or error states: the board draws rules, and those states belong to each area's own boards.
`My Cellar` (empty) appears in `nouns` as `Empty`.

## Components

Settled, unchanged: `.ccard`/`.cmos`/`.cm` cellar card and mosaic, `.tile`/`.ph`/`.noph`/`.lbl` tile and plate,
`.pill`, `.foot`/`.stars`/`.hrt`, `.rowt`/`.rmain`/`.rph`/`.rtx` row, `.rk` rank chip, `.chip`/`.strip`/`.seg`
filter bar, `.field`, `.sortb`, `.sec-h`, `.ava`, `.btn`, `.tbtn`.

Added or changed by the rules (the CSS block in `kit-rules.md` §5): `.sec-h` (count follows the heading),
`.cmeta` (32 px avatar beside two meta lines), `.tx` + `.nm2` (two-line name block, two meta lines),
`.foot .hrt` (heart inside the foot), `.rl` (a row line with one mark at its end), `.chev`.

Board-only specimen classes: `.trow`, `.kv`, `.lgrid`, `.drow`, `.capn`, `.act-t`, `.pg`, `.grp`.

## What the renders showed (390×844, scale 1, each state once per theme)

- `meta-cards`, dark and light: "Yours 8" with the count beside the heading. Home Cellar reads
  "27 bottles · 5 open" (was "27 items") then "3 beers · 21 wines · 2 spirits · 1 tea"; Lake House Fridge has four name plates,
  none cut at the sides, and "With Maya Chen · 13 bottles"; Maya's Wine Rack has the 32 px avatar beside
  "Maya Chen · 6 bottles · 1 open" and "Wine". All cards are the same height. The fourth card runs under the
  fold, as a list does.
- `meta-bar`, dark and light: Open chip "5 / Open" and segments "27 All, 3 Beer, 21 Wine, 2 Spirit, 1 Tea",
  no glyphs. The four tiles are the same height: a one-line name (Petrus Oud Bruin) leaves line two empty, a
  55-character name ends in an ellipsis on line two. "2018 · Mourvèdre/M…" shows the tile's limit: the year
  stays, the long label loses its end. The heart sits at the right end of the stars row, red when on. The
  unrated tile shows empty stars, no score.
- `meta-rows`, dark and light: every name is one line; the 92-character wine name ends in an ellipsis.
  Stars sit at the right end of the meta line on rated items only. "Division Street Whiskey Club" fits beside
  "#59". Cellar rows read "52 bottles" and "24 bottles · 4 open" (D18); the list reads "Friends · 113 places".
- `nouns`, dark and light: seven table rows; ten cellar lines from "Empty" to "24 bottles · 4 open";
  "Your bottles 4" and "Your bags 2".
- `labels`, dark and light: all labels on one line each; "Jun 16, 2024" is the only date with a year.

Checker: `board-tokens check` 0 differences; `board-shot check` 5 steps check out; 10 frames rendered.

## Rejected

- **Keeping the glyph and tidying its spacing.** The glyph still repeats the word, three times per card.
- **A 20 px avatar inside the line.** Not a KIT size (32 or 44), and it is the "picture and name" the owner called unorganised.
- **Chips for type counts.** A chip is something you tap; these are facts.
- **Style before year** ("Zinfandel · 2019"). On a 145 px tile line the ellipsis would then eat the year.
- **One-line names on tiles.** One line holds 16 characters; the median item name is 24.
- **Free-wrapping names with the meta lines directly under them.** Equal height is the owner's ask (N-05), and
  lines that sit at the same height across a row are part of it.
- **Stars on a row's name line** (today's form). They take 83 px from the name, which is the thing a list is for.
- **Stored values beside the written labels on the `labels` state.** The enum values are capitals; the table is in `kit-rules.md` §3.3.

## Rules sibling boards keep

Everything in `round-a/kit-rules.md`. In short: no glyph in a meta line; facts joined by ` · `; counts through
`cellarLine` / `kindsLine` / `count`; labels through `label`; dates through `dateFact` / `dateAgo`; tile names
in a two-line block; row names on one line; one mark at a line's end; the heart in the foot.

## Data

All from `casts/full.json` and `full.rows.json`. Photos are the files `Cellars-Shelves` already uses. Nothing
needs seed. Counts, nouns, labels, ranks and dates are computed in the script; the CAST block holds only rows.

## Refined (2026-12-05)

The rules are unchanged; the specimens now wear the refined look, so the meta line is shown at its
refined size.

- **The meta line.** Still `t-cap` (13 px), now on a 16 px line with 1–2 px between lines (it was 6),
  under a large light name: cellar card names 24/28 light, tile names 18/22 light, row names 17/22
  regular. Page titles ("Cellars", "Rows", "Nouns", "Labels") 34/38 light; section heads 22/26 light,
  24 above and 12 below.
- **Cellar cards.** The mosaic is 184 px; "Edit" moved down with it. No edge.
- **Tiles.** 300 px, the photo filling the tile with the caption on a fade; no-photo items are plates.
- **Rows.** Each group is one tonal panel, rows parted by hairlines, the glyph or photo in an inset
  40 px well (the tier row).
- **Controls keep a boundary (owner rule).** Field, sort, the Open chip, the type strip and "New"
  have a 1 px `edge-2` outline; the selected segment is `sel` with an ink ring.

Generator: `style-explore/r6/home-r6-build.py`.
