# Landing · design note (round A, part home, after the revision)

The six states keep their names (`home`, `bar`, `found`, `searching`, `off`, `offline`). Round A
applied the kit rules (`round-a/kit-rules.md`) to what the board already draws. The revision
answered the critic's list (`round-a/CRITIC-home.md`) and added a `scroll` prop (`top`, `near`,
`end`) so the lower two thirds of the page are in a frame (RA-13).

## States

| Prop | Option | What it shows |
|---|---|---|
| `where` | `home` | at Home Cellar: Open rail, "Rate the N", Near, Added lately, Recent activity |
| `where` | `bar` | at a place: the place hero, then Near that place |
| `gps` | `found` | **the default. It draws the same frame as `where: home`** (location known, nothing pending). It has no drawing of its own and is kept as an option |
| `gps` | `searching` | "Finding where you are", skeletons |
| `gps` | `off` | "Where are you?", "At Home Cellar" or "Pick a place" |
| `gps` | `offline` | the kit strip, the cached content, one row where Near could not load |
| `scroll` | `near` | the same page scrolled to Near's count strip, rows and "Show more", and the head of Added lately |
| `scroll` | `end` | the same page at its foot: Recent activity rows and "Show more" |

Stills hold their scroll position with a CSS snap (`.pin-near`, `.pin-end`, `.pinb`).

## What is primary

1. The field: search, Scan, Photo (unchanged, N-11).
2. Where you are: "You're at Home Cellar", or the place, or "Where are you?".
3. What is open, then what is near, then what was added, then your own recent activity.

## What changed

| Thing | Before | Now | Rule |
|---|---|---|---|
| Count beside the greeting | "27 bottles" | "27 items" | nouns: a mixed group is items |
| Field hint | "Bottles, places, lists" | "Items, places, lists" | nouns |
| Item tile text | name with the year in front; maker; type glyph and style | name, two lines high; `year · style`; maker | meta line; year is a fact |
| Item tile foot | a rate button the full width, with the heart floating above it | rate button (75 px stars and score), then the heart at the right end | heart is the foot's last mark |
| Place tile text | type glyph and distance | `type · distance` | nothing but text in a meta line |
| Filter strips | count and glyph over a word | count over a word | counts on controls |
| Activity row | name; facts; a third line with stars, score, an event glyph and the date; a fourth line for a note | name with the rank chip at its end; facts with your stars at their end; one muted line: when, then what happened | one mark a line; never more than two meta lines |
| Dates | "Nov 26, 2026" and "Today" mixed | `dateAgo` on activity, `dateFact` on facts | one date format |
| Style words | "Dark", "Black" | "Dark roast", "Black tea" | labels read alone |
| Tile width | 150 px | 160 px | the foot must hold stars, score and heart |

## What the revision changed

| Thing | Before | Now | Why |
|---|---|---|---|
| Count strip under Near | every segment dimmed to 2.28:1 (dark) and 1.90:1 (light); "0 Food" shown | ink-2 text; a kind with no places is left out | critic blocker 1. The cause was `disabled="{{x}}"`, which the runtime writes as `disabled="false"` (RA-4) |
| Item tile meta | "White wine" | "2023 · Sauvignon Blanc", from the kit's `styleFact()` on the item object | critic blocker 2. Same words as Shell-Home |
| Item tile with no photo | a bare glyph | the kit's label card: glyph and the name, two lines | critic blocker 2 |
| Offline | a full-page box: "Couldn’t load your items and places", "You’re offline", "Try again" | the kit strip "Offline · changes wait", the cached page, and one row in Near: "Couldn’t load places", "Try again" | one offline design across both boards |
| "More" under a list | "Show 12 more", "Show all 24", "See all 9" | "Show more" (ghost, grows in place); "See all" (text, goes to the list) | one form each |
| "Rate the N" | solid | ghost | adding is the page's first job, not rating |
| Quick chips while locating | beside the place name, then jumping under it | always on their own row | critic 11 |
| Greeting | smaller in some states; count hidden offline | `t-title` and the count in every state | one header |
| Place hero | 280 px plate with a ghost "Add a photo"; an "Open page" button beside "Scan menu" | 200 px plate (120 px with no photo) with "Add a photo" as a text button; the name is the door to the place page; one solid ("Rate a drink here"), one ghost ("Scan menu"), one text ("Not here?") | the kit allows one solid action; "Open page" was a second word for "Open" |
| Dimmed controls | the `disabled` attribute | a `dis` class and `aria-disabled` | RA-4 |

## The activity row

It is the thing's own row with one line added.

- Line 1: the name. A ranked place ends in its rank chip (your #1 has the gold crown).
- Line 2: the row's usual facts (`year · style · maker`, or `type · city`). A rating ends in your stars, in gold.
- Line 3, muted: `when · what happened`. "Nov 26 · “Needs another year.”", "Nov 24 · Good",
  "3 days ago · Added to Home Cellar", "Nov 20 · Taken off Every place I've been, ranked".

Every row is 84 px. A note no longer adds a line.

## Components

Kit: `.tile.sm`, `.stars`, `.rk`, `.pill` on a photo, `.strip` and `.seg`, `.ar` row, `.btn`, `.tbtn`,
skeletons. New here: `.frate` (the rate button inside a tile foot).

## Doors

Unchanged. The tile foot keeps both of its jobs: the stars open the rating sheet, the heart toggles
a favorite. The plus reads "Rate a drink, or add an item".

## What was rejected

- Keeping the year in a wine's name. It is cut first when the name is long; as the first fact it is never cut.
- Keeping the score beside the stars on an activity row. The stars already show halves, and the
  number pushed the facts off the line.
- A separate line for a note. It made rows two heights.
- Dropping the type from the place tile when the glyph went. With a photo there would be no type at all.

## Rules sibling boards keep

0. Offline is the 40 px strip, the cached content, and one light row for each part that could not load.
1. An activity row is the thing's row plus one muted line: when, then what happened.
2. The mark at the end of line 1 is a rank chip; at the end of line 2 it is the owner's stars.
3. A tile foot can hold a rate button, but the heart stays the last mark.
4. An item with no style shows its type word as the style fact.

## Not done

- Search result rows still put stars, rank, average and the "Open · 40%" tag on a third line
  (`.rmeta`). They are reached by typing, not by a state, so they were not rendered or redrawn.
- The peek sheet over a place keeps its solid "Open page" button. It is that sheet's one action.
- The quick chip reads "Favorites", as `kit-rules.md` spells it. Ruling RA-9 writes "Favourite".
  One spelling has to be picked for the app.

## The cast

The cast block's item rows now hold the kit's item object at index 4 (`{t, style, variety | type |
category | roast}`), written by `scratch/rv-home-Landing.mjs`. `styleFact()` reads it. 60 of the
61 wines have a variety.

## Refined (2026-12-05)

Round 6 folded the four refinements (`style-explore/STYLES-4-refined.md`) into this board. The look
changed; no state, control or word did (the rendered text of all eight states is unchanged).

- **Type.** The greeting is 32/36 light on its own line, with "27 items" under it. "Home Cellar"
  and the place name are 28/32 light. Section heads are 22/26 light. Tile names on the rails are 18/22
  light; row names (Near, Recent activity) are 17/22 regular; data stays 13/16, tabular.
- **Photos.** Rail tiles are 164×268. A photo fills its tile and the caption rides the fade at its
  foot; "Open · 40%" moves to the top-left. An item with no photo is a label plate (glyph, the name
  between two short rules); a place with no photo is one 64 px glyph in the well.
- **Fewer outlines.** Tiles, rows, the place card, the offline row, the bar and the tab bar lose
  their edge. Near and Recent activity are each one tonal panel, rows parted by hairlines, with the
  photo or glyph in an inset well (40 px on Near, 56 px on activity rows).
- **Controls keep a boundary (owner rule).** The field, the ghost buttons ("Rate the 2", "Show
  more", "Scan menu"), the quick chips and the count strips have a 1 px `edge-2` outline (3:1 or
  more). A selected segment is `sel` with an ink ring. "Rate a drink here" stays solid teal.
- **Spacing.** Sections are 32 apart, a head has 12 under it; radii 4/6/8/16.
- **Fixed under the new sizes.** On a rail tile the plate's glyph is 40 px and the gaps 8, so a
  two-line name fits; under a pill the plate starts below it.

Generator: `style-explore/r6/home-r6-build.py`.
