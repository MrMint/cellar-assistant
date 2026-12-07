# Landing · design note (round A, part home, after the revision)

## Round (c) (2026-12-06): Landing owns every Home frame

This section rules over Round 8 below where they disagree. Notes and reasons per question:
`.builds/phase5-design/notes/c-home.md`.

| State | Draws |
|---|---|
| refreshing | `home` pulled: the refresh spinner (track ring and arc) above the greeting |
| to-finish-pressed | `home` with the To finish row pressed |
| ai-busy | To finish reading: spinner well, "Reading 4 now · 2 need you"; toast "Your wine label is read · View" |
| loading | Home skeletons |
| offline-top | The top of Home offline: strip under the field, To finish "Waits for a connection" (`offline` is the same page scrolled to Near) |
| first-run | No items: greeting, "No items yet", search, then "Start with one item" and Add an item. No You're at block and no badge: a new person has one call to action |
| no-friends | Scrolled to Activity: Near's last two rows and its Show more, your own rows, Invite a friend |

- **Spinner:** every spinner is an arc over a faint `edge` track ring, so a still reads as progress, not a "C".
- **Open tiles with no photo:** the well holds one 64 px kind glyph, no name (KIT, A142); meta stays style, then maker.
- **Bar:** "Rate a drink here" is the one solid; Scan menu is an outline; Add to a list moved to the place page.
- **Near** lists the nearest places, ranked or not. Rank tiles read "#n" (RA-19 (7)). Show more grows the list in place.
- **Scrolled frames** (`end`, `end-pressed`, `feed-loading`, `feed-error`, `no-friends`) show Near's last two rows above its Show more, so the button belongs to a list.
- **Activity rows:** the eyebrow is who and the verb ("Maya Chen checked in"); the place, cellar or list goes on the meta line after the day.
- **Where sheet:** every cellar of yours (＋ takes its "Into …" from this pick), then places near you.
- **Selected chip:** `sel` fill, 1 px ink outline, ink text (RA-16 (1)); never inverted.

## Round 8 (2026-12-06): Landing becomes Home (RA-17, RA-18, IA sketch)

The tab is **Home**. The page runs top to bottom: greeting, item count and the Me avatar with its
badge · search with Scan and Photo · You're at · Favorites, Want to try, Top rated · To finish
(only when something waits) · the Open rail, past its best first · Near · Activity. The text
below this section is round 7's and stays as history; where it disagrees, this section rules.

### Which state draws what

| State | Draws |
|---|---|
| home | The top of Home with 4 to finish waiting, at Home Cellar |
| found | Same page, nothing waiting: no To finish row |
| bar | At Copper Still. The place name is the door to its page, "Not here?" opens the where sheet, then Rate a drink here (the one solid) and Scan menu (outline), and the 3 places nearest the bar. Add to a list is on the place page (D10) |
| searching | Location pending: skeleton under "Finding where you are" |
| off | Location off: "Where are you?" with At Home Cellar and Pick a place |
| offline | The offline strip; To finish says "Waits for a connection"; the Open rail from cache; Near fails with Try again |
| near | Scrolled to Near: compact bar, kind chips, the 6 nearest places within 2 km, ranked or not (Copper Still is "Not ranked"), Show more |
| end | Page end: Show more, then Activity with See all and 6 rows |
| end-pressed | `end` with the second activity row pressed |
| feed-loading | Activity loading: skeleton rows |
| feed-error | Activity failed: disc, "Couldn't load activity", one line, outline Try again |
| where-sheet | The where sheet, full height: Your cellars (all 8, A to Z, Home Cellar picked), Near you (places by distance), Search places pinned at the foot |

Round 7's peek, place-overlay, band, remove and rate states became doors to the boards that own
those surfaces; their names live on as rows in the Doors table.

### Doors

Avatar → Me (Shell-Home "Me"). Search field → Search. Scan → Capture, label mode. Photo → the
photo picker. "You're at" Home Cellar ⌄ → where sheet; at a bar the place name → the place page and "Not here?" → where sheet. Favorites, Want to
try, Top rated → their list pages. 4 to finish → the to-finish page (Add-bottle). Open tile →
item page; its heart toggles favorite with an Undo toast. See all (Open) → Open in Cellars. Near
row → place page; Show more → grows Near in place (Map at the head goes to the map). Activity row → the item or place page (a grouped check-in row → the day view); See all →
Activity (Shell-Home "Feed"). ＋ (neutral since the owner's ruling of 2026-12-06: `raised` fill, `ink-3` ring, `ink` glyph) → Capture with "Into Home Cellar" (or "At Copper Still").

### Accessibility

| Control | Role | Name | Announces |
|---|---|---|---|
| Me avatar | link | "Me, 1 friend request" ("Me" with none) | pushes Me |
| Search field, at rest | link | "Search items, places, lists" | pushes Search |
| Scan, Photo | button | "Scan a barcode", "Search by photo" | open the camera, the picker |
| You're at Home Cellar ⌄ | button, aria-haspopup=dialog | "You're at Home Cellar. Change" | opens the where sheet |
| You're at a place (bar) | link | "Copper Still Cocktail Room, cocktail bar, Madison, not ranked" | pushes the place |
| Not here? | button, aria-haspopup=dialog | "Not here?" | opens the where sheet |
| Shortcut chips | link | "Favorites", "Want to try", "Top rated" | push the list |
| To finish row | link | "4 to finish, reading 1 label, 2 menu matches" | pushes To finish |
| Open tile | link (cover) | name, pill, stars | pushes the item |
| Tile heart | button, aria-pressed | "Add … to favorites" / "Remove … from favorites" | toggles; Undo toast |
| Near row | link | "Number 10, The Gilded Lily, cocktail bar, 35 m, Outstanding" | pushes the place |
| Activity row | link | verb, name, stars, day ("You checked in, Kettle & Kiln Coffee, Kenya …, your stars 4, Today") | pushes item or place |
| Friend's bookmark | button | "Save … to Want to try" | adds; Undo toast |
| Where sheet | listbox "Where are you?", rows role=option, aria-selected | place name | picks and closes |
| Try again | button | "Try again" | aria-busy while it retries |

Glyphs in rows, chevrons and the badge digit are aria-hidden; their meaning is in the row's name.

### The activity feed (lead rulings, 2026-12-06)

- **Home's Activity shows the same events as the Activity page's All:** your check-ins, ratings
  and adds, and friends' check-ins, ratings and rankings, newest first. Home shows the first 6
  rows, then See all. So friends reach Home: today's first rows are you, Test Two, Maya Chen.
- **Several check-ins by one person on one day are one row,** placed at the newest of them:
  "You checked in 2 · <place>" when one place, "Test Two checked in 3" otherwise; the title lists
  the items, comma-separated, cut to one line; the lead shows the newest one's photo, or its glyph.
  Ratings and adds are not grouped.
- **Doors:** a grouped row opens **the day view**, which is the Activity page scoped to that person
  and that day (same rows, a "Today · You" header, one row per check-in). A single check-in opens
  its item. The day view is not drawn this round.
- **One trailing control still:** a grouped row has the chevron, even for a friend (no bookmark:
  which of 3 items would it save?). A friend's single row keeps the bookmark.
- A grouped row's name: "You checked in 2, Today: Kenya Nyeri Gatomboya AA, Aceh Small Holders
  Lot. Opens the day".

### Desktop (next round)

From `md` the page becomes two columns: search, You're at, shortcuts, To finish and Activity on
the left; the Open rail as a 3-up grid and Near on the right. The tab bar becomes the side rail
with Me at its foot. Not drawn this round.

### Jobs moved (say so: none dropped)

- **Drink soon** "Open" leaves Home for the Cellars index (another designer draws it).
- **Friend requests** leave Home for Me (the avatar badge counts them).
- **Your recent, Added lately, Friends ranked, From friends** fold into the one Activity list.
- **Waiting rows' dismiss ×, Undo and More actions** move one tap deeper, to the To finish page
  (Add-bottle).
- **Peek, place overlay, band and remove sheets, rate sheet**: Landing no longer draws them; each
  is a door to its owner board (Item, Place, Lists, Rate).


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

## Sweep 2 (2026-12-06)

- **NV (D21).** Billecart-Salmon Brut Rosé is the seed's non-vintage bottle: wherever this board draws its meta, it
  reads "NV" (e.g. "NV · Champagne"), never blank or "–".
  The Open rail's tile is inside the generated CAST block (`TILES.open`), edited by hand: a regeneration must emit it.
