# Shell-Home · design note (round A, part home, after the revision)

## Round (c) (2026-12-06): Home's frames move to Landing

Landing owns every Home frame (A36). Home, Waiting on you, AI busy, Loading, Offline, New person
and No friends are now Landing's `refreshing`, `to-finish-pressed`, `ai-busy`, `loading`,
`offline-top`, `first-run` and `no-friends`. Until the lead moves their manifest steps, this board
keeps the seven options with the same drawing as Landing's; then they are deleted here. Shell-Home
is the shell (tab bar, ＋, avatar), Activity, Search, Me and Plus.

- **Search:** no chips before a query; the results chips are the one chip row. Items count every
  drink that matches, owned or not. Loading keeps the All chip and draws the kind chips as
  skeletons, so the list does not jump. Nothing found has no chip row and no second line.
- **Activity rows:** the eyebrow is who and the verb; the place, cellar or list moves to the meta
  line after the day ("Today · Hollow Oak Brewing").
- **Rank tiles** read "#n" (RA-19 (7)). **Spinners** are an arc on a faint track ring.
- **Selected chip:** `sel` fill, 1 px ink outline, ink text (RA-16 (1), KIT); not inverted.

## Round 8 (2026-12-06): Home states agree with Home; the shell grows a 5-slot tab bar

Tab bar: **Home · Cellars · ＋ · Lists · Map**, 64 + 34 px, the current tab on a `sel` pill with a
700 label. ＋ was the one teal fill; by the owner's ruling of 2026-12-06 it is **neutral**: same
56×44 r8 shape, `raised` fill, 1.5 px `ink-3` ring, `ink` glyph, `sel` when pressed. It opens Capture with a context chip. Me is no tab: it is the
avatar at the right of every tab root's header, badged with friend requests. The text below this
section is round 7's and stays as history; where it disagrees, this section rules.

### Which state draws what

| State | Draws now |
|---|---|
| Home | Home's top (as Landing "home") with pull-to-refresh |
| Waiting on you | **The To finish entry**, pressed: the job round 7 drew as a list of waiting rows is now one row to the To finish page |
| AI busy | To finish reading: spinner well, "Reading 4 now · 2 need you"; toast "Your wine label is read · View" |
| Loading | Home skeletons |
| Offline | Strip; To finish "Waits for a connection" |
| New person | No items: "Start with one item", one line, Add an item |
| No friends | Activity with your own rows only, then an Invite a friend row |
| Feed | **The full Activity page** (/activity): All · You · Friends, every kind of event, newest first; same-day check-ins grouped. Home shows this All list's first 6 rows |
| Feed, scrolled | Activity scrolled: compact bar, older days |
| Feed, empty | "Nothing from friends yet" under the Friends chip, See friends |
| Search | Search focused: Recent with Clear, keyboard. No chips before a query |
| Feed-pressed | Activity with a row pressed |
| Feed, loading · Feed, error | Activity skeleton; the error frame with Try again |
| Me | The Me hub: avatar, email, 4 counts, Friends (Lena's request with Accept, Friends, Invite a friend), Your taste (Taste profile, Your recap, Stamps) |
| Me, accepting | Accept busy: spinner, aria-busy |
| Me, scrolled | Your taste, Account (Settings, Edit profile), Sign out |
| Search results | /search?q=whiskey: All plus a chip per kind with results (Items 5, Places 3, Recipes 4, Makers 2, Cellars 1); Items, Places, Recipes. Items are every drink that matches, yours or not (Old Bourbon Whiskey is rated, not in a cellar) |
| Search results, Places | The Places chip picked: only the 3 places |
| Search results, scrolled | The All list's lower half: Recipes, Makers, Cellars |
| Search, nothing found | "Nothing called "cognac"", no chip row, Add it |
| Search, loading · Search, error | Skeleton rows; the error frame with Try again |
| Plus | ＋ opened: camera, chip "Into Home Cellar", Label · Menu · Recipe, shutter, Type it |
| Plus, at a place | Same, chip "At Copper Still Cocktail Room" |

### Doors

Tab → that tab's root (Home stays put; a second tap scrolls it to the top). ＋ → Capture, label
mode, with its context chip; the chip's × clears the context. Avatar → Me. Me: Lena → her profile;
Accept → accepts in place (a toast with View); Friends → Friends page; Invite a friend → share
sheet; Taste profile, Your recap, Stamps, Settings, Edit profile → their pages; Sign out → signs out at once,
no confirm (lead ruling D1, after RA-20). Search: a recent → its page; Clear → clears with Undo; Cancel → back to Home; a result →
its page; See all → that kind's list; Add it → Capture with the typed name. Activity: a row → item
or place; bookmark → Want to try with Undo.

### Accessibility

| Control | Role | Name | Announces |
|---|---|---|---|
| Tab | link, aria-current=page on the lit one | "Home", "Cellars", "Lists", "Map" | switches tab |
| ＋ | button | "Add, into Home Cellar" / "Add, at Copper Still Cocktail Room" | opens Capture |
| Me avatar | link | "Me, 1 friend request" | pushes Me |
| Result chips | tab in a tablist "Look in", aria-selected | "Places 3" | filters the list |
| Search field, open | searchbox | "Search items, places, lists" | types; Clear empties it |
| Recent row | link | the query | runs it |
| Lena row | link (cover) | "Lena Okafor, wants to be friends. Open profile" | pushes the profile |
| Accept | button | "Accept Lena Okafor" | aria-busy, then "Lena Okafor is a friend" |
| Invite a friend | button, aria-haspopup=dialog | "Invite a friend" | opens the share sheet |
| Activity chips | tab | "All", "You", "Friends" | filters |
| Capture modes | tab | "Label", "Menu", "Recipe" | switches mode |
| Shutter | button | "Take the photo" | captures |
| Context chip × | button | "Not at Copper Still Cocktail Room" / "Not into Home Cellar" | clears it |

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

The tab bar becomes the side rail (Home, Cellars, Lists, Map, then ＋ as a full-width button, Me
at the foot). Search results become a two-pane list and preview. Me becomes a settings-style
two-column page. Not drawn this round.

### Jobs moved

- **Friend requests** move from Home to Me (badge on the avatar). One tap deeper; RA-18 asks for it.
- **Waiting on you**: the per-row dismiss ×, Undo and More actions move to the To finish page
  (Add-bottle owns it); Home keeps the count and the door.
- **The friends feed** becomes the full Activity page; round 7's From friends and Friends ranked
  are its Friends chip.
- **Drink soon** goes to the Cellars index.


Home is the main landing page (owner row N-09). Round A redrew the friends feed (N-10), drew the
moment the search field is tapped (W-16), and applied the kit rules (`round-a/kit-rules.md`).
Scan and Photo are unchanged (N-11). The revision answered the critic's list
(`round-a/CRITIC-home.md`) and rulings RA-1, RA-4, RA-6, RA-11 and RA-13.

## What is primary

1. The field: search, Scan, Photo. It is the first thing under the greeting in every state.
2. What needs you: one status row for work in flight, then "Waiting on you".
3. Your own shelf: Open, Drink soon.
4. Friends: who ranked what, then five rows of what friends did. It is last because it is other
   people's news. Home is not a social feed; the full feed is one tap away.

## Section headings

Every section has the same frame: heading, its count right after it, and one action at the right end.

- **"See all"** is teal text at the right end of a heading. It goes to the full list.
- **"Show more"** is a full-width ghost button under a list. It grows the list in place. Home has
  none; the Friends page and Landing's lists do.
- Neither carries a count. The count is on the heading.

## Waiting on you (RA-1, RA-11)

- One **status row** above it for work in flight: "Reading your beer label", or "Working on 4 things".
  Offline it adds "Waits for a connection". It opens the Waiting on you page.
- The heading's count is the number of rows that need the person. Work in flight is not counted;
  on the page it sits under "Working on it".
- Every row's title is one line. A second line is one fact at most.
- **"N to finish"** is the door to To finish (RA-1). It counts what blocks landing: reads that ask
  "Which one?", unknown kinds, and failed label photos (RA-11). "1 photo not read" appears under it
  only when a label photo failed.
- A failed read that is not a label (a recipe) is its own row: "Recipe not read", with "Try again",
  or "Later" when the limit is reached, and a dismiss.
- A friend request is the person's name, "Wants to be friends", and a solid "Accept". It is the one
  solid button in the block, so it reads as the action from a distance.
- Home shows four rows. "See all" opens the page with all of them.

## The friends row (N-10)

The owner's complaint was wrapping, uneven spacing and marks that float. The row is now the kit's
item row, about 75 px, with the person as the first fact.

| Part | What it is |
|---|---|
| Picture | the photo; with no photo the type glyph alone (kit rule for plates under 75 px); a two-picture mosaic for several things |
| Line 1 | the name, one line, cut with an ellipsis. Its end mark is the bookmark (44 px target) |
| Line 2 | `person · when · where`, one caption line. Its end mark is the verdict: their stars, or their rank chip |

- One vocabulary, the same on the row and on the chips: **Rated** is stars, **Ranked** is the rank
  chip, **Had** and **Added** are the words in the when fact ("Had today", "Added Nov 20").
- The date follows kit rule 3.4: Today, Yesterday, "4 days ago", then the date. Never both.
- A friend's stars are ink-2, never gold. Their #1 gets a crown in ink-2.
- The rank chip sits on line 2, not at the end of the name as the kit puts it, because line 1's end
  mark is the bookmark and a line has one end mark.
- The bookmark saves the item to "Want to try" and fires a toast with Undo. Its right edge lines up
  with the stars under it. A row for several things has no bookmark.
- Several logs by one person on one day are one row: "2 drinks", "Omar Haddad · Had Nov 20".
- A friend's note, tags and the names inside a burst are no longer on the row. They are on the item.

## The Friends page (drawn as "Feed, scrolled")

Home shows five rows and "See all". The page behind it has the chips (All, Rated, Ranked, Had,
Added) stuck under its app bar, the same rows, "Show more" at the end, a loading and an error form.
This page belongs to Social-Friends, which is not in round A. It is drawn here so the feed at
volume is in a frame.

## Components

- Kit: `.tile.sm` (160 px, name two lines, two meta lines, foot with 75 px stars, score, heart),
  the label-card plate with a two-line name, `.rk` rank chip, `.stars`, `.ava` (32 px everywhere),
  `.crail` chips, `.btn`, `.tbtn`, skeletons, toast with Undo, the offline strip.
- This board: `.wl` list with `.wm` rows (Waiting on you, Friends ranked, the feed, Search
  recents all share it), `.fr` feed row (`.fmk` end mark, `.fsv` bookmark), `.pinb` scroll pin,
  the search form of `.field` (`.field.act`, caret), `.sres` results area, `.kbd` drawn keyboard
  (scaffold, not a kit component).

## States

| State | What it shows |
|---|---|
| Home | the fold: field, status row, Waiting on you (4 rows), Open rail |
| Waiting on you | the page: every row that needs the person, then "Working on it" |
| AI busy | "Working on 4 things"; a read that hit the limit ("Limit reached", "Later"); "1 photo not read" |
| Loading | skeletons |
| Offline | the kit strip "Offline · changes wait", cached content, "Waits for a connection" on the status row |
| New person | "Start with one item", "Snap its label", "Add an item" |
| No friends | a full Home (the foot is in frame) with one row where the feed would be: "Taste is better compared", "Invite" |
| Feed | the foot of Home: Friends ranked, then five friends rows and "See all" |
| Feed, scrolled | the Friends page at volume: chips, 48 rows, a row for several things, a cut long name, "Show more" |
| Feed, empty | friends, but nothing from them: one row, "Nothing yet", "See friends" |
| Search | the field is focused in place: caret, Cancel, scope chips (All, Items, Places, Lists), "Recent" with "Clear", three recent rows, the keyboard; Scan and Photo stay at the field's end |

Stills hold their scroll position with a CSS snap (`.pin-end` and `.pinb`), because the checker
draws a still page.

Reached by tap, not separate states: a chip with no rows ("Nothing here yet"); "Show more" loading
(skeleton rows); "Show more" failing ("More couldn’t be loaded", "Try again"); friends failing to
load ("Couldn’t load friends", "Try again"); typing in Search (one row, "Search for “q”", which
goes to Landing's results in the chosen scope); "Clear" (toast "Recents cleared" with Undo).

## Doors

| Tap | Goes to |
|---|---|
| The field | Search state, in place. Typing goes into the field. Return opens Landing's results. Cancel closes it |
| Scan, Photo | Capture-Camera (unchanged) |
| Status row; "See all" on Waiting on you | the Waiting on you page |
| "N to finish" | To finish · Add-bottle (RA-1) |
| Menu matches row | the menu's matches · Capture-Place |
| "Accept" | accepts in place; the row reads "Now your friend" |
| "See all" on Open, Drink soon | that list · Cellar-flow |
| "Open" on a Drink soon row | opens the sealed bottle. This is the only bare "Open" on the board |
| "See all" on Friends ranked | all tier lists · Tier-list |
| A friends row | the item page · Cellar-flow; a rank opens the list · Tier-list; a row for several things opens that person · Social-Friends |
| Bookmark | saves to Want to try; toast with Undo, or "View" |
| "See all" on Friends; "See friends" | the Friends page · Social-Friends |
| "Invite" | invite a friend · Social-Friends |
| A recent row | that item, place or list |
| Plus | "Add an item" · Capture-Camera |

## What was rejected

- The wrapping sentence ("Maya rated X 4 stars at Y 3 days ago"). It is the form the owner called terrible.
- The first pass's two-zone card (112 px, avatar strip above the thing). It was mostly air, and it
  made Home read as a social feed.
- The whole feed on Home with chips and paging. Home keeps five rows; the rest is one tap away.
- A full-width photo. Most things friends log have no photo, so most rows would be a grey plate.
- Day headings. They cost a row each and the date is already on the row.
- An AI tray that lists every running read on Home. One status row says the same in one line.
- A separate "Needs details" row and a separate draft row. Both are "to finish" (RA-1).
- A dimmed Home behind Search. Recents and scopes are more use than a scrim.
- An empty shell for someone with items and no friends. They still have a shelf.
- Sending the field to another screen before typing. That is how typed characters were lost (W-16).

## Rules sibling boards keep

1. A friends row is the kit item row with the person as the first fact. One line per text.
2. Another person's stars are ink-2. Gold is only the owner's.
3. A feed date is `dateAgo`; a fact about a thing is `dateFact`. Never both on one row.
4. Line 1's end mark is the bookmark; line 2's end mark is the verdict. The heart is the tile foot's last mark.
5. "See all" at a heading's right end goes somewhere; "Show more" under a list grows it. No counts in either.
6. Offline is the 40 px strip, the cached content, and one light row for each part that could not load.
7. Tapping a search field focuses it where it is. Scan and Photo sit at the field's end and are
   never the default action of the keyboard.
8. A rail tile is 160 px wide with 75 px stars (RA-6). A plate's name is two lines.
9. A dimmed control is a class plus `aria-disabled`, never the `disabled` attribute (RA-4).
10. An item with no style shows its type word ("Beer") as the style fact.

## Needs a seed

- Someone with items and no friends (the No friends step draws the full cast and hides the friends).
- Recent searches and opens (the Search step stands in three rows built from the cast).
- Reads that block landing, for "N to finish" (the cast's two are items missing details, which RA-11 says would not queue).
- Recent friend rows with photos, and friends with no activity (kept from the first pass).

## Refined (2026-12-05)

Round 6 folded the four refinements into this board. The shared layer is exactly the one the
round 4 reference (`style-explore/r4/refined/Shell-Home-refined.dc.html`) put on this board; all
eleven states render, with their rendered text unchanged.

- **Type.** The greeting is 32/36 light with "225 items" under it. Section heads ("Waiting on you",
  "Open", "Drink soon", "Friends ranked") are 22/26 light. Rail names 18/22 light, row names regular,
  data 13/16 tabular.
- **Photos.** Rail tiles 164×268, photo filling the tile with the caption on a fade; no-photo items
  are label plates.
- **Fewer outlines.** The waiting list, feed lists, tiles and the bar lose their edge; rows inside a
  panel are parted by hairlines.
- **Controls keep a boundary (owner rule).** Filter chips (feed, search) and ghost buttons ("Show
  more", "Rate the 14") have a 1 px `edge-2` outline; a selected chip is `sel` with an ink outline.
  The AI-guess chip keeps its dashes. Accept and Invite stay solid teal.
- **Fixed under the new sizes.** The rail plate fits a two-line name (glyph 40, gaps 8) and starts
  below "Past its best".

Generator: `style-explore/r6/home-r6-build.py`.
