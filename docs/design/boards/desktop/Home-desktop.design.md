# Home-desktop · design note (desktop round, 2026-12-06)

This board draws Home, Me, global search and the full Activity page at 1440×900. It also draws
two things every desktop board copies: the **side rail specimen** (`rail`) and the **keys
dialog** (`keys`).

- **Values:** `review-r7/D-STANDARD.md`.
- **Phone sources:** `screens/Landing`, `areas/Shell-Home`, `areas/kit-rules`.
- **Cast:** fixture `full`, viewed as test@test.com; `home-empty` uses `first-run`.

## Round (c) (2026-12-06)

- The offline strip spans the whole content column; each column keeps its own failed row (Near's "Couldn't load places").
- Me's recap is November: on 2026-12-06 the latest recap is the last finished month. The app's "December" is the side to fix.
- Search: no chips in the popover before a query; Items 5 (Old Bourbon Whiskey, rated and not owned, is a match); no "Lists 0" tab (D5); loading keeps the All chip; nothing found has no second line.
- Activity rows: eyebrow is who and the verb; place, cellar or list after the day on the meta line.
- Open tiles with no photo: one 64 px kind glyph, no name (KIT, A142). Spinners are an arc on a faint track ring.

## Which state draws what

| State | Draws |
|---|---|
| rail | **The specimen.** Rail items at rest, hover, current, focus and pressed. Add at rest, hover and pressed. Me with a request, and as current. The tooltip after 400 ms ("Cellars · G C") and keycaps. Two headers: a cellar header (back, sort, Check in) and the search header (field focused). The live rail shows Cellars hovered, with its tooltip |
| keys | Home with the keys dialog (560): Anywhere and On Home |
| home | Two columns. Left (720): the Favorites, Want to try and Top rated chips, To finish, then Activity. Right (520): You're at, Open (3 of 34, paged) and Near |
| home-hover | The pointer over the third Activity row: `raised` fill, pointer cursor |
| home-select | The first Activity row selected by keyboard (J): 2 px `act-ink` ring |
| home-where | The where popover (340) from You're at: a listbox of 6 places, Home Cellar picked, and Search places |
| home-more | Scrolled. Compact header; Activity rows 6 to 13 and See all activity; the rest of Near and Show more |
| home-bar | At Copper Still. The place name as a link; Not here?; Rate a drink here, Scan menu, Add to a list; Near Copper Still (3) |
| home-drop | A label photo dragged over Home: the content is a drop zone, "Drop to read the label", "Into Home Cellar" |
| home-empty | First run: "Start with one item" and Add an item; "Where are you?" with At Home Cellar and Pick a place; Invite a friend |
| home-loading | Skeletons in both columns |
| home-offline | The offline strip across the content column (both columns). To finish waits for a connection; Activity and Open come from cache; Near failed, with Try again |
| me | The Me hub: profile and 4 counts, then 3 columns. Friends: Lena's request with Accept, 3 friends, Theo's "Request sent", Invite a friend. Your taste. Account, with Sign out. Me is current in the rail |
| me-signout | Sign out pressed: it signs out at once, with no confirm (RA-20); the button reads "Signing out" while it goes |
| search-pop | Home with the header field focused and the search popover (440): Search in chips, Recent with Clear, Photo and Scan, the Return and Esc hints |
| search | /search?q=whiskey: Look in tabs with counts; Items, Places, Recipes and Makers. The first item is selected and shown in the detail pane (440) |
| search-none | "Nothing called "cognac"", Add it |
| search-loading | Skeleton rows |
| search-error | "Couldn't search", Try again |
| activity | The Activity page: All, You, Friends. The grouped "You checked in 2" row is selected, and its day is open in the pane ("Today · You", 2 check-ins) |
| activity-empty | The Friends tab with nothing yet, See friends |
| activity-loading | Skeleton rows |
| activity-error | "Couldn't load activity", Try again |

**Manifest steps:** one per state.
- Every step has `viewport` desktop and owner `home`.
- Fixture: `full`, except `first-run` for `home-empty`.
- Routes: `/` for the home states, `/me` for the Me states, `/search?q=whiskey` for the search
  states.
- Rail, keys and the Activity states have no route: the app has no `/activity` page yet.

## The rail and header (copy these)

- **Rail:** 88 wide, `bg` fill, a hairline on its right.
  - Top: Home, Cellars, Add, Lists, Map.
  - Foot: Keys, then Me.
- **A rail item** is 64 tall: a 24 glyph over an 11/14 500 label.
  - Hover fills `raised`.
  - Current: the `sel` pill behind the glyph, the label at 700, `aria-current="page"`.
  - Focus: the 2 px `act-ink` ring.
  - Pressed: `sel`.
- **Add** is neutral (RA-19): a 48×40 box with a `raised` fill, a 1.5 px `ink-3` ring and an `ink`
  glyph. Hover turns it `sel`. Add sits in order between Cellars and Lists. It is not a wide
  button.
- **Me** is the 32 avatar, badged with the count of friend requests. Its name is "Me, 1 friend
  request".
- **Tooltip:** shows after 400 ms of hover, or on focus, to the right of the item. It holds the
  name, then the item's keys as keycaps ("Cellars · G C"). Only on `(hover:hover)`.
- **Header:** 76 tall.
  - Left: back (if any), then the title at 28/32 300, with a 13 meta line under it.
  - Right: the page's actions, then the 320 search field. The field is always last, and carries
    a "/" keycap.
  - Scrolled, the header compacts, with a hairline under it (`.hdr.sh`).
- **Overlays sit over the content, not the window:**
  - Dialogs (440 confirm, 560 form) and toasts (460) are centred on the content column
    (left = 88 + half the rest).
  - The detail pane is 440, full height, with a `card` fill. The content keeps its width cap and
    shifts left.

## Advanced jobs, and why each earns its place

1. **List and preview (Search, Activity).**
   - J and K move a 2 px selection through the list.
   - The 440 pane shows the selected item (its stars, its cellar, Check in), or the selected
     grouped row's day.
   - Enter goes to the full page; ⌘ Enter opens it in a new tab.

   Why: on a phone, every result costs a push and a pop. With hundreds of logs and 225 items,
   scanning a result list or a busy day is a job desktop does better. The pane answers "which
   one is it?" without losing your place. It also gives the day view, which the phone notes left
   undrawn, a home.
2. **Drop a label photo onto Home to add it.**
   - Dragging an image file over the content turns the content into a drop zone.
   - The zone carries the same context chip as ＋ ("Into Home Cellar", or "At Copper Still").
   - Dropping goes to Capture's reading step with the photo.

   Why: on a desktop the photos are already on the computer, from a phone sync or a shop page.
   Saving the file, opening ＋ and browsing for it takes three steps; a drop takes one. The
   reading pipeline (To finish) is unchanged.
3. **Keyboard first.**
   - G keys reach every rail destination; / focuses search from anywhere; N opens Add.
   - On Home: Y opens the where popover, A opens all activity, B saves a friend's item to Want to
     try.

   Why: a desktop user returns to Home many times a session, and the rail is far from the
   content. Keys make the frequent jumps free. They avoid M, F and 1–5 (L5-22).

## Job map: phone job → desktop

| Phone job (Landing, Shell-Home) | Desktop |
|---|---|
| Greeting, item count | Header title and meta |
| Me avatar with its request badge | **Moved:** to the Me item at the rail foot, same badge |
| Search field → Search | The header field (/) opens the search popover; Return goes to /search |
| Scan, Photo beside the field | **Moved:** into the search popover's foot (Photo, Scan) |
| Search focused: scope chips, Recent, Clear | The search popover |
| Search results: chips with counts, See all per kind | /search: Look in tabs, See all per section |
| Search results, Places picked | The same tabs; not drawn separately |
| Nothing found with Add it; loading; error | search-none, search-loading, search-error |
| You're at Home Cellar ⌄ → where sheet | You're at → the where popover (Y) |
| At a bar: place link, Not here?, Rate a drink here, Scan menu, Add to a list, nearest 3 | home-bar, right column |
| Location pending; location off | home-loading (skeleton); home-empty draws "Where are you?" with At Home Cellar and Pick a place |
| Favorites, Want to try, Top rated | The chips over Activity |
| To finish row (count, door) | Kept on Home, over Activity. The per-row ×, Undo and More stay on the To finish page (Add-bottle) |
| Open rail, past its best first; heart with Undo | Open: 3 tiles, paged with ‹ ›, and See all to Cellars |
| Near, ranked; Show more → Map | Near (5) and a Map link; home-more shows Show more |
| Near kind chips | **Moved:** to Map, through Show more. The right column has no room for chips and 5 rows |
| Activity: first 6 rows, See all | 8 rows (the column is taller), See all → Activity |
| A friend's bookmark → Want to try, with Undo | The same, plus B on the selected row |
| Grouped check-in → the day view | On Activity the day opens in the pane (drawn). From Home the row goes to Activity with that day open |
| Pull to refresh | **Moved:** no gesture on desktop. The page refreshes on focus, and a browser reload works |
| Offline strip; To finish waits; Near fails | home-offline |
| New person: Start with one item | home-empty, which adds "or drop a photo here" |
| No friends: an Invite a friend row | home-empty's Activity; Me's Friends |
| Full Activity: All, You, Friends; empty; loading; error | The activity states |
| Me: profile, 4 counts | The Me header row |
| Me: Lena's request, Accept, friends, Invite a friend | Me's Friends column. It adds the friends and Theo's sent request |
| Me: Accept busy | Not drawn: the same button with a spinner and aria-busy (Shell-Home "Me, accepting") |
| Me: Taste profile, Your recap, Stamps | Me's Your taste column |
| Me: Settings, Edit profile, Sign out | Me's Account column; me-signout (no confirm, RA-20) |
| ＋ → Capture with a context chip | The rail's Add (N) → Capture (Add-desktop) |
| To finish reading toast "Your wine label is read · View" | The same toast, 460, centred on the content; not drawn here |
| Tab bar | The rail |

No job was dropped. Four jobs moved, each marked above: the Me avatar, Scan and Photo, the Near
kind chips, and pull to refresh.

## Doors

- **Rail:**
  - Each item goes to its root.
  - Add goes to Capture, with the context chip.
  - Keys opens the keys dialog. Me goes to /me.
- **Header field:**
  - Focus opens the search popover; Return goes to /search?q=.
  - Esc closes the popover, then blurs the field.
- **Home:**
  - The chips go to their list pages; To finish goes to the To finish page.
  - An Activity row goes to the item or place. A grouped row goes to Activity with that day in
    the pane. See all goes to Activity.
  - You're at opens the where popover; picking a place there closes it.
  - An Open tile goes to the item, and its heart toggles, with Undo. See all (Open) goes to Open
    in Cellars.
  - A Near row goes to the place; Map goes to Map.
  - At a bar: the name goes to the place page, and Not here? opens the where popover. Rate a
    drink here and Scan menu go to Capture; Add to a list opens the list picker.
  - Dropping a photo goes to Capture's reading step.
- **Search popover:**
  - A scope chip narrows the search.
  - A recent runs it. Clear clears them, with Undo.
  - Photo opens the file picker; Scan goes to Capture, barcode mode.
- **Search page:**
  - A tab filters the results.
  - A row: a click shows it in the pane; a double-click or Enter goes to its page.
  - See all goes to that kind's list. Add it goes to Capture with the typed name.
  - In the pane:
    - Item page goes to the item.
    - Check in opens the check-in dialog; Add to a list opens the list picker.
    - The cellar row goes to that cellar; × closes the pane.
- **Activity:**
  - A tab filters the rows.
  - A grouped row opens the pane; a single row goes to its page. The pane's rows go to their
    items.
  - See friends goes to Friends.
- **Me:**
  - Lena goes to her profile; Accept accepts in place, with a toast and View.
  - A friend goes to their profile. Theo goes to his profile, where the request can be
    withdrawn.
  - Invite a friend opens the share dialog; See all goes to Friends.
  - Taste profile, Your recap, Stamps, Settings and Edit profile go to their pages. A count goes
    to its list.
  - Sign out signs out at once (RA-20) and lands on the sign-in page.

## Accessibility

| Control | Role | Name | Announces |
|---|---|---|---|
| Rail | nav "Main" | — | — |
| Rail item | link, aria-current=page on the current one | "Home", "Cellars", "Lists", "Map" | goes there |
| Add | button | "Add, into Home Cellar" / "Add, at Copper Still Cocktail Room" | opens Capture |
| Keys | button, aria-haspopup=dialog | "Keys" | opens the keys dialog |
| Me | link | "Me, 1 friend request" ("Me" with none) | goes to Me |
| Tooltip | tooltip, aria-describedby on its item | "G C" | read after the name |
| Header field | combobox, aria-expanded, aria-controls the popover | "Search items, places, lists" | opens the popover |
| Search in chips | toggle button, aria-pressed, group "Search in" | "Items" | narrows |
| Recent row | link | the query | runs it |
| Look in tabs | tab, tablist "Look in", aria-selected | "Places 3" | filters |
| Result row | option in a listbox, aria-selected; aria-activedescendant on the list | name, kind, maker | shows it in the pane |
| Detail pane | complementary, labelled by the item name | "Chattanooga Whiskey 1816 Reserve" | — |
| Close the pane | button | "Close the pane" | focus returns to the row |
| You're at | button, aria-haspopup=dialog, aria-expanded | "You're at Home Cellar. Change" | opens the popover |
| Where popover | dialog "Where are you?" holding a listbox; rows role=option, aria-selected | the place name | picks and closes |
| Activity row | link | verb, name, stars, day ("You checked in 2, Today: … Opens the day") | goes, or opens the pane |
| Friend's bookmark | button | "Save … to Want to try" | adds; Undo toast |
| Open tile heart | button, aria-pressed | "Add … to favorites" | toggles; Undo toast |
| Accept | button | "Accept Lena Okafor" | aria-busy, then "Lena Okafor is a friend" |
| Sign out | button | "Sign out" | signs out; aria-busy while "Signing out" |
| Keys dialog | dialog, aria-modal, labelled "Keys" | — | Esc closes; focus returns |
| Drop zone | the content region, with a live region | "Drop to read the label" | announced once, on drag-enter |
| Try again | button | "Try again" | aria-busy while it retries |

Glyphs, chevrons, keycaps in tooltips and badge digits are aria-hidden; their meaning is in the
control's name. Focus order: the rail, the header, the main column, then the right column (or
the pane).

## Keys

| Where | Key | Does |
|---|---|---|
| Anywhere | G H, G C, G L, G M | Home, Cellars, Lists, Map |
| Anywhere | G P | Me (the person) |
| Anywhere | / | Focus the header field |
| Anywhere | N | Add |
| Anywhere | ? | The keys dialog |
| Anywhere | Esc | Close what is on top: popover, dialog, pane, then the field |
| Home | J, K | Next, previous Activity row |
| Home | Enter, ⌘ Enter | Go to its page; in a new tab |
| Home | Y | Where you are |
| Home | A | All activity |
| Home | B | Save the selected friend's item to Want to try |
| Search popover | ↑ ↓, Return | Move through recents; run |
| Search page | [ ] | Previous, next Look in tab |
| Search page | J, K | Next, previous result (the pane follows) |
| Search page | Enter, ⌘ Enter | Go to its page; in a new tab |
| Activity | [ ] | Previous, next tab |
| Activity | J, K, Enter | Move; open the pane or the page |
| Me | — | Tab order only |

## Rules the other desktop boards keep

- Copy the rail and header markup, and the `.srail`, `.ri`, `.tip`, `.kc`, `.hdr` and `.dfield`
  classes, from this board's style block. Do not redraw them.
- Put your keys in your board's own keys-dialog state, as an "On <area>" column beside Anywhere.
- Place dialogs, toasts and the pane on the content column, as above.

## Departures from D-STANDARD

- **The where popover is 340, not 280.** Its rows carry a kind, a distance and a rank
  ("Cocktail bar · 35 m · Outstanding"), and 280 truncates them.
- **Me's key is G P,** because G M is Map in the standard's rail order. Today's app uses G M for
  Me and M for Map (`nav.ts`).

## Audits (2026-12-06, every state, both themes, 1440×900)

- **`board-shot check`, full manifest:** all steps check out.
- **Text contrast:** 42 of 46 frames have no failing pairs. Four flagged pairs are not faults:
  - The owner's gold stars (`st-f`) in light measure 3.95 to 4.32. They are aria-hidden glyphs
    and need 3:1.
  - `home-drop` light: the audit reads the zone's `color-mix()` fill as near black. The rendered
    pixel under the heading is (233,232,236), which puts the ink at about 15:1.
- **Control boundaries:**
  - **Fixed:** Sign out had no boundary. It now has an `edge-2` ring, 3.62 dark and 3.48 light.
  - **Not faults:**
    - Rank tiles carry the kit's `k-edge` ring at 40% alpha, which the audit skips; kit-rules
      measures 4.00.
    - `.tbtn` (Not here?, Clear) and the You're at button are the phone kit's text and headline
      buttons, unchanged.
    - Popovers, dialogs and the pane are surfaces, not controls.
    - Avatars sit inside their row or rail control.
  - The audit's ring parse was fixed to read the rgb part of `box-shadow`. Before the fix it
    dropped every inset ring.

## What the app needs

- **Keys:** update `nav.ts` and `KEY_ROWS` (`overlays/app-keys.ts`) to G H, G C, G L, G M (Map),
  G P (Me), /, N and ?. Remove More (G O) and the bare M.
- **Components:**
  - `DetailPane`: 440, full height, closed by Esc and ×, focus returns to the row.
  - `SearchPopover`: a combobox with scope chips, recents, and the Photo and Scan foot.
  - The header search field with a "/" keycap.
  - `DropZone`, on the content region, carrying the Add context.
  - A 3-column Me from `lg`.
  - The rail foot: Keys, and the Me avatar with its badge.
- **Routes:** `/activity`, with `?who=me&day=YYYY-MM-DD` for the day pane; `/search?q=` as a page.
- **Endpoint:** drop to add reuses Capture's upload. It needs the photo sent with the Add context
  (cellar or place), the same as ＋.

## Not drawn

These are the phone board's controls at desktop size, each named in the Doors and the job map:
- the Accept busy state;
- the label-read toast;
- the check-in dialog from the pane;
- Search with the Places tab picked.

## Phase 5 desktop sweep (c-add)

- See all, and Near's Map, are ink navigation text with an `ink-3` chevron (O-4), not teal.
- A disabled pager button (Open's ‹) is `raised` with an `ink-3` glyph (D15), not 40% opacity.
- Rail: a pressed item fills its 56×32 pill `sel`, not the whole item (D6, as on the other desktop boards).
- Tokens: `--dng` dark, and `--act` and `--skel` light, take the app's values (5A).
