# Information architecture (round 8 study, 2026-12-06)

The owner's decisions on this study are ruling RA-18 in `RULINGS.md`; where they differ from the picks below, RA-18 wins.

# Round 8 · IA study: how the app's areas are organised and layered (2026-12-06)

A study for the owner, written before the home-area redraw. It answers RA-17 (2), (3) and (7) and
the round 7 IA findings (L2-04, L5-01, L5-03, L5-05 to L5-09, L5-19, L5-20). Nothing here is
final until the owner rules on the forks in the last section.

The sketch board is `review-r7/ia/IA-sketch.dc.html` (six states, both themes, manifest
`review-r7/ia/manifest.json`). It is a study, not a spec board: the real boards keep their own
drawings, and this only shows the model.

## The model in five lines

1. **Five slots: Home · Cellars · ＋ · Lists · Map.** Every tab is a place you go; ＋ is the one action.
2. **Me is your avatar,** top right on every tab root. It opens the Me hub as a page on the current
   tab. A badge on it counts friend requests.
3. **More is gone.** Each of its five rows goes to the area it belongs to: Recipes to Cellars, Rankings
   (renamed Top rated) to Lists, and Friends, Taste profile and Your recap to Me.
4. **One queue, To finish,** at `/to-finish`. Home shows it as one row. Friend requests leave it and go to Me.
5. **Search starts on Home and has one results page,** `/search?q=`, with a scope chip for each kind
   that has results. **＋ always opens the same camera** and brings where you are with it, as a chip.

---

## 1. Inventory

### Routes: where they live today, and where they go

| Route | Today | Proposed |
|---|---|---|
| `/` | Home, but the **Search** tab lights; two boards draw it (Shell-Home, Landing) | **Home tab.** One board: Landing, with Shell-Home's sections folded in (§8) |
| `/search`, `?q=`, `?in=`, `?barcode=`, `?image=` | Search tab; the results page is drawn nowhere (L5-03) | Home tab: the global results page (§6) |
| `/needs-details` (`?cellar=`) | "Needs details" page; Shell-Home calls it "To finish" and draws a separate "Waiting on you" page | **`/to-finish`**. The old route redirects (§5) |
| `/discoveries` | redirects to `/#waiting` | redirects to `/to-finish` |
| `/cellars`, `/cellars/add`, `/cellars/[id]`, `…/edit`, `…/items`, `…/{type}/add`, `…/{type}/[itemId]`, `…/edit` | Cellars tab (house glyph) | Cellars tab, with a shelf glyph (L5-05) |
| `/{type}/[itemId]`, `…/edit` (six kinds) | lights no tab | lights the tab you came from; a cold link lights Home |
| `/recipes` and below: `[id]`, `edit`, `make`, `new`, `ai-generator`, `groups/…`, `bar`, `bar/pantry` | More › Recipes; `also` puts it under Cellars, but `litTab` lights nothing; "Your bar" is a Cellars index segment | **Cellars tab, segment "Recipes"** (§7). `/recipes/bar` becomes the Make now section; the pantry becomes `/recipes/pantry` |
| `/brands`, `/brands/[brandId]` | from item pages and search; three names (L5-20) | **`/makers`**, `/makers/[id]`, in context, from the item page's maker line and from Search |
| `/map`, `/map/create-place`, `/map/scans`, `/map/scans/[id]`, `/places/[id]`, `…/edit` | Map tab | Map tab. A scan's matches page is also reached from To finish |
| `/tier-lists`, `/tier-lists/add`, `/[id]`, `/[id]/edit` | Lists tab | Lists tab |
| `/rankings` (page title "Top rated") | More › "Rankings"; Landing's "Rankings" chip | **Lists tab, a pinned row "Top rated"**, plus Home's shortcut. Route `/top-rated`, and the old route redirects |
| `/favorites`, `/want-to-try` | Me › Lists (code says "Loved") | **Lists tab, pinned rows**, plus Home's shortcuts |
| `/me`, `/me/settings`, `/users/edit` | Me tab | Me hub, reached from the avatar |
| `/friends`, `/users`, `/users/[id]`, `…/compare` | More › Friends and Me › People | Me › Friends |
| `/taste-profile` | More and Me | Me › Your taste |
| `/recap` | More › Your recap; Me's stamps | Me › Your taste |
| `/add`, `/add/[itemType]`, `/add/unavailable` | ＋ (the camera) | ＋, carrying context (§4) |
| `/share/*`, `/invite/*`, `/sign-in`, `/sign-up`, `/~offline` | outside the tabs | unchanged |
| `/kit` | dev only | unchanged, not in navigation |

### Jobs: by area, with ids from `docs/design/2026-11/JOBS.md` (branch `B-`)

| Jobs | What they are | Proposed home | Moved? |
|---|---|---|---|
| B-001–B-006 | the tab bar, side rail, ＋, re-tap to the top and then the root, re-tap Home to search | five slots; ＋ carries context; re-tapping Home at its top focuses the field in place | same depth |
| B-007–B-028 | skip link, back, breadcrumbs, overflow, install, offline, errors, sign in and up, invites | unchanged | — |
| B-029–B-031 | greeting, count, search field | Home, top | — |
| B-032–B-034 | the AI tray: running reads, failures, Try again, dismiss | **To finish** rows; Home shows one row ("4 to finish · Reading 1 label") | **one tap deeper** |
| B-035, B-036, B-039, B-040 | menu matches to confirm, label drafts to check, finished results to open or dismiss | To finish | one tap deeper (they were rows on Home) |
| B-037, B-038 | accept a friend request; open it to see who sent it | **Me** (the avatar's badge, then the row in Me › Friends with Accept) | **one tap deeper** |
| B-041 | the toast when an AI job finishes | toast "View" opens the result, or To finish | — |
| B-042–B-044 | Open bottles: see them, pour, open the bottle | Home › Open | — |
| B-045–B-048 | Drink soon: opened past their life, sealed with an ending window | **Cellars index**, a Drink soon section above the cellar cards. Home's Open rail keeps "Past its best" tiles first | **one tap deeper** (fork F7) |
| B-049 | the empty Home | Home | — |
| B-050, B-051 | Friends ranked | **Lists › From friends** (already drawn there) | **one tap deeper** (fork F11) |
| B-052–B-056 | the friends feed, saving to Want to try, show more, invite | Home › From friends (3 rows), then the Friends page with chips (Me › Friends › Activity) | — |
| B-057–B-061 | Nearby: location ask, kind filter, open on map | Home › Near | — |
| B-062–B-065 | name, counts, stamps, recap | Me | — |
| B-066–B-071 | Me › Lists: latest tier lists, All lists, Top rated, Taste profile, Loved, Want to try | **Lists tab** (pinned: Top rated, Favorites, Want to try). Taste profile stays in Me | same depth, new place |
| B-072–B-075 | Friends with request badge, Edit profile, change name, sign out | Me | — |
| B-076–B-110 | Cellars index, cellar, shelf, adds | Cellars. B-077 "switch between Cellars and Bar" becomes "Cellars · Recipes" | renamed |
| B-111–B-192 | item page, bottles, Pour, Check in, log, edit | in context (the item page) | — |
| B-193–B-250 | capture, drafts, menus, recipe photos, place picker | ＋ (the camera); drafts in To finish | — |
| B-251–B-330 | map, place drawer, place page, create place, scans, menu lines | Map; a scan's matches are also reached from To finish | — |
| B-331–B-369 | friends, invites, profiles, compare | Me › Friends | — |
| B-370–B-380 | recap | Me › Your taste | — |
| B-381–B-386 | taste profile | Me › Your taste | — |
| B-387–B-392 | Rankings ("Top rated") and the item page's You · Friends · Everyone header | **Lists › Top rated** | same depth, renamed |
| B-393–B-477 | tier lists, arrange, add entry, placement, insights, share | Lists | — |
| B-478–B-592 | recipes, Your bar, pantry, make mode, cocktails on item pages | **Cellars › Recipes**; "Your bar" becomes the Make now section | renamed |
| B-593–B-621 | search: field, scan, photo, sections, See all, people, empty, error | Home › Search results (§6) | — |
| B-622–B-638 | brands | Makers, in context | renamed |
| B-639–B-643 | add or edit an item, Loved recipes | unchanged; Loved is Favorites | renamed |

No job is dropped. The moved jobs are flagged in §10.

---

## 2. The model: layers

| Layer | What sits there | Rule |
|---|---|---|
| **Tabs** | Home · Cellars · Lists · Map | A place you return to. Each root has a large title, a scoped search, and the Me avatar at top right |
| **＋** | the camera (Label · Menu · Recipe, Type it) | The one action. It never changes what it opens, only what it carries (§4) |
| **One level down from a tab** | a cellar; Recipes (a segment); a list; Top rated, Favorites, Want to try (pinned rows); a place; To finish; Search results | Pushed pages, with back. The tab stays lit |
| **Sections of Home** | where you are, shortcuts, To finish (one row), Open, Near, Your recent, From friends | Each section's "See all" goes to that thing's real home. Home owns no list of its own |
| **Me** | you, Your taste (Taste profile, Your recap, Stamps), Friends (requests, friends, invite), Settings, Edit profile, Sign out | A page pushed from the avatar on whatever tab you are on. Not a tab |
| **Only in context** | item pages, Makers, a scan's matches, a person's profile, compare, the pantry, make mode, share pages | Reached from the thing that names them, and from Search. Never in the tab bar or Me |

How Home relates to the tabs: Home is about **now** (where you are, what is open, what is
waiting, what you rated last). Each tab is about **all** of one kind (all cellars, all lists, all
places). That is why Home owns no lists: each of its sections is a window into a tab.

---

## 3. Names: one per area and verb

| Use | Never | Notes |
|---|---|---|
| **Home** (tab, title of `/`) | Search, Today, Landing | house glyph (L5-05) |
| **Cellars** (tab) | Cellar, Bottles | a shelf glyph, new in `icons.ts` |
| **Lists** (tab); a **list**; segment **Ranked** | tier list (in UI words), Rankings | R8 §5 |
| **Map** (tab) | — | |
| **Me** (avatar, the hub's page title for screen readers) | More, Profile | |
| **To finish** (the queue, `/to-finish`) | Waiting on you, Needs details, Working on it, AI tray, Discoveries | its in-flight part is a group headed **Reading** |
| **Top rated** (`/top-rated`) | Rankings | the word Rankings is retired |
| **Favorites** | Loved, Favourite | R8 §5 |
| **Want to try** | Saved, Bookmarks | |
| **Recipes** (the area and the Cellars segment) | Your bar, Bar | sections: **Make now**, **One bottle away**, **Your recipes**, **All recipes**; the **Pantry** page |
| **Makers** (`/makers`) | brands, Brand | R8 §5, L5-20 |
| **Taste profile**, **Your recap**, **Stamps**, **Friends**, **From friends** | Friends ranked, People | |
| **Near**, **Open**, **Drink soon**, **Your recent**, **You're at** | Nearby, Continue, Recent activity, Added lately | |
| **Search** (field, results page title) | Look in (as a title) | the scope sits in every field's hint ("Search your lists") |
| Verbs: **Rate** (stars), **Check in** (log a drink, RA-14), **Add to a list**, **Pour** (level), **Finish** (a To finish row), **Accept** (a request), **View** (a toast that navigates) | Rank it, Log, Open (except "open this bottle" on its page), Open (in a toast) | R8 §5. Add-bottle's toast "Kept in To finish · Open" becomes "· View" |

---

## 4. ＋: what it does from each place

**Rule:** ＋ always opens the same camera (Label · Menu · Recipe, with Type it, Photos and Light).
What changes is a **context chip** at the top of the camera ("At Copper Still Cocktail Room ×").
The chip says where the capture lands. One tap on its × drops it. The mode defaults to the last one
used, except on Recipes. The button's label carries the context too: "Rate or add, at Home Cellar".

Which context wins, first match:

1. A place page, or the Map's place sheet, is open → **At that place.**
2. You are inside a cellar → **Into that cellar.**
3. You are inside a list → **To that list.** A capture is checked in, then offered "Add to a list" with this list picked.
4. You are on Cellars › Recipes or a recipe → **Recipe mode**, no chip.
5. Home's "You're at" knows a place within 25 m → **At that place.**
6. Home's "You're at" is a cellar → **Into that cellar.**
7. Otherwise → no chip.

| From | Camera opens with |
|---|---|
| Home, at Copper Still (GPS) | At Copper Still Cocktail Room · Label |
| Home, at Home Cellar | Into Home Cellar · Label |
| Cellars › Basement Racks | Into Basement Racks · Label |
| Cellars › Recipes | Recipe |
| Lists › Beers, ranked | To Beers, ranked · Label |
| Map, The Gilded Lily's sheet open | At The Gilded Lily · Label. Type it also offers "Add a place" (L5-08) |
| Map, nothing open; Search; Me | rule 5, 6 or 7 |
| An item page | rule 1 to 7 from where you came; the page's own solid "Check in" stays its primary |

Drawn: IA-sketch `plus`.

---

## 5. The in-flight queue: To finish

- **One name:** To finish. **One route:** `/to-finish`, which keeps `?cellar=<id>`.
  `/needs-details`, `/discoveries` and `/#waiting` redirect there.
- **One drawing:** Add-bottle `to-finish` and its siblings (empty, loading, error). This study adds
  two row kinds to that board's table:
  - "2 menu matches to confirm · Lakeside Tap House", verb **Confirm**, which opens that scan's matches page;
  - "Recipe not read", verb **Try again**, or **Later** at the limit.
- **What it holds** (RA-11: only what blocks landing): Which one?; What is it?; New; menu matches to
  confirm; failed photos of any mode. Then a group headed **Reading 1**, which is in flight and has no verb.
- **What leaves it:** friend requests go to Me. A finished result that needs nothing is a toast with
  View, not a row.
- **Doors in (four):**
  1. Home's To finish row, shown only when there is something. Its meta is the reading count.
  2. A cellar's "n to finish" row, which opens the page filtered to that cellar.
  3. The camera's toast "Kept in To finish · View".
  4. The AI toast's View, when the result needs you.
- **Doors out:** each row's verb, and its body does the same (R8 §2). Back returns to where you came from.
- **Retired:** Home's AI tray, the "Waiting on you" block and page, the "Working on it" heading, and
  Shell-Home's status row. They become the one Home row.

---

## 6. Search: the global results page

- **In:** Home's field. Tapping it focuses it in place, with recents and scope chips (Shell-Home
  `search`, kept). Return opens `/search?q=`. Re-tapping Home at its top focuses the field. Scan and
  Photo sit at the field's end. Each other tab's field searches only that tab ("Search your lists").
- **The page:**
  - a sticky field with Clear and Cancel;
  - a scope chip row: **All**, then one chip per kind that has results, with its count;
  - sections in a fixed order (Items, Places, Lists, Recipes, People, Makers), three rows each;
  - "See all" selects that kind's chip (`?in=`).
- **Rows follow R8 §2:**
  - every result opens a page and ends in a chevron;
  - places lead with their rank tile;
  - your own items show your stars, and an open bottle shows its level.

| Scope | Row | Opens |
|---|---|---|
| Items | photo, name, `kind · maker`, your stars | the item page (your bottles on it if you hold one) |
| Places | rank tile or glyph, name, `kind · city · band` | the place page ("Show on map" is there) |
| Lists | glyph, name, `owner · count` | the list page |
| Recipes | glyph, name, `Cocktail · base` | the recipe page, or its group |
| People | avatar, name, `n friends in common`; a stranger's row ends in the verb **Add** (an action row) | the profile; a pending one opens Friends |
| Makers | glyph, name, `Maker · n items` | the maker page |

- **States:**
  - Searching: skeleton sections.
  - Nothing found: `Nothing called “q”`, with the solid **Add it**, which opens Type it with the name filled in. In the Places scope the action is **Add a place**.
  - Search down: `Search isn’t working`, with an outline **Try again**.
  - Barcode: one hit opens the item page; several open Items.
  - Photo: the results headed "From your photo".

Drawn: IA-sketch `search` ("whiskey": 3 items, 3 places, 4 recipes, 2 makers).

---

## 7. "Your bar", Recipes and Rankings

- **"Your bar" retires as a name.** It is a segment on the Cellars index next to a cellar called
  "Bar Cart & Pantry", and it means "what can I make from what I own". That question belongs to
  Recipes. So:
  - the Cellars index segment becomes **Cellars · Recipes**;
  - the Recipes page opens on **Make now** (rail), then **One bottle away**, **Your recipes** and **All recipes** (search, filters);
  - the **Pantry** is a row in Recipes' header menu, and in the Make now empty state;
  - ＋ on Recipes opens the camera in Recipe mode;
  - the item page keeps "Cocktails with this", a door into Recipes.
- **Recipes lives under Cellars** because it is made from your bottles, and `nav.ts` already lists
  `/recipes` under Cellars (`also`). Drop the `litTab` exception, so Cellars lights on every recipe page.
- **Rankings means three things today:**
  1. More's row, `/rankings`, whose page title is already "Top rated";
  2. Landing's quick chip;
  3. the tier list's first tab.

  Proposed:
  - the page is **Top rated** (`/top-rated`), a pinned row on Lists and a shortcut chip on Home;
  - the tier list's tab is **Ranked** (R8 §5);
  - the word Rankings is retired. Top rated is your ratings as one ranked list across kinds, with
    Me · Friends · Everyone, which is why it sits with Lists.

---

## 8. Home: what it holds, in order

Landing is the base (RA-17 (2)).

| # | Section | From | Notes |
|---|---|---|---|
| 1 | Greeting, count, **Me avatar** with request badge | Landing, + new | the avatar is the door to Me |
| 2 | Search field with Scan and Photo | both | focuses in place; Return → results |
| 3 | **You're at**: Home Cellar ▾ / the place hero ("Rate a drink here") / "Where are you?" | Landing | the `bar`, `off` and `searching` states stay |
| 4 | Shortcuts: **Favorites · Want to try · Top rated** | Landing (was Favorites · Rankings) | doors into Lists' pinned rows |
| 5 | **To finish**, one row: "4 to finish · Reading 1 label" | Shell-Home (Waiting on you, status row) | only when non-empty |
| 6 | **Open** rail, "Past its best" first, then "Rate the 2" | both | |
| 7 | **Near** the place or cellar (rows with rank tiles), "Map" | Landing | |
| 8 | **Your recent**: your last ratings and check-ins, 3 rows, See all | Landing (Recent activity) | "See all" → your log |
| 9 | **From friends**: 3 rows, See all | Shell-Home (Friends) | the feed's own page is under Me › Friends |

**Leaves Home:**
- Shell-Home's AI tray and Waiting on you go to To finish (§5).
- Friend requests go to Me.
- **Drink soon** goes to the top of the Cellars index.
- **Friends ranked** goes to Lists › From friends.
- **Added lately** goes to Cellars (each cellar's sort "Newest").

**Stays as a state:** New person (empty Home), Offline, Loading, the location states.

Drawn: IA-sketch `home` and `home-end`, which is scrolled and shows the compact bar keeping the avatar.

---

## 9. Desktop (for the later round)

- **The side rail** carries the same five:
  - Home, Cellars, Lists and Map as rail items;
  - ＋ as the rail's one solid button at its top ("Add", key N);
  - Me as the avatar and name at the rail's foot, with the request badge.
- **Search** moves into the page header as a wide field that opens a popover of recents and
  scopes (L5-23); Return opens the same results page.
- **Keys:** G H, G C, G L, G M and "/".
- **To finish** gets a count beside Home in the rail, instead of a Home row.
- **Home at `lg`** uses two columns:
  - left: where you are, To finish, Open;
  - right: Near, Your recent, From friends.
- **The Me hub at `md` and up** is a two-column settings-style page. Its sections become a sub-nav on the left.

---

## 10. Forks: options, picks, and what the owner decides

"Owner" marks a decision only the owner can make.

| # | Fork | Options | Pick and why |
|---|---|---|---|
| F1 · **Owner (confirm)** | Which five slots | **A** Home · Cellars · ＋ · Lists · Map. **B** Home · Lists · ＋ · Map · Cellars (the vision puts the cellar second). **C** Home · Cellars · ＋ · Lists · Me, with Map reached from Home's Near | **A.** Map is the coffee-shop moment, so it earns a slot. Me reads fine as an avatar. B's order is worth a look if the owner wants Lists nearer the thumb |
| F2 | Where Me lives | **A** avatar top right on every tab root, opening a pushed page. **B** avatar on Home only. **C** Me as a full-height sheet | **A.** One tap from any root, and a page can hold Friends and Settings deep links. A sheet cannot push |
| F3 · **Owner** | More's five rows | **A** all five as rows in Me (a literal fold). **B** each to its meaning: Recipes to Cellars, Top rated to Lists, Friends, Taste profile and Your recap to Me | **B.** The vision's "Never: a pile of features to browse". A grab-bag Me is More renamed |
| F4 · **Owner** | Recipes and "Your bar" | **A** Cellars segment "Cellars · Recipes", opening on Make now. **B** a Recipes row in Me. **C** a Recipes card at the foot of the Cellars index | **A.** One tap from a tab, next to the bottles it is made from, and the segment already exists |
| F5 · **Owner** | Rankings | **A** rename to Top rated, pinned in Lists and a Home shortcut. **B** fold it into Taste profile. **C** drop the page and make it a sort in Lists | **A.** It is a list of your ratings. B hides it two taps deep |
| F6 · **Owner** | Friend requests | **A** Me only (avatar badge, then an Accept row). **B** keep them on Home with To finish | **A.** To finish is about captures (RA-11). A social row near the top of Home was what made Home read as a feed |
| F7 · **Owner** | Drink soon | **A** move it to the Cellars index top; Open keeps "Past its best" first. **B** keep it on Home after Open | **A.** It is cellar upkeep. The vision lists "an inventory you have to keep up" under Never. The past-its-best bottles stay on Home inside Open |
| F8 | What ＋ does | **A** the same camera, with a context chip. **B** a chooser sheet that differs per tab. **C** ＋ becomes the page's own primary (Add a place on Map) | **A.** One muscle memory, no extra tap on the main moment, and context without a new screen |
| F9 | Search scopes | **A** All, plus a chip only for kinds with results, each with its count. **B** four fixed chips (All, Items, Places, Lists), as Shell-Home draws | **A.** Recipes, People and Makers are searched today (B-603) and need a scope. Hiding empty kinds keeps the row short |
| F10 | Queue name | **A** To finish (RA-1). **B** Waiting on you | **A.** RA-1 already ruled it, and the verb on every row is Finish |
| F11 · **Owner** | Friends on Home | **A** three rows at the foot, with Friends ranked moving to Lists. **B** none on Home | **A.** The owner asked for the feed to be fixed (N-10), not removed. Three rows at the foot are not a feed |
| F12 · **Owner** | Added lately | **A** move it to Cellars (sort Newest). **B** keep it on Home | **A.** Home is "your own recent ratings" (VISION). Added lately is inventory |

### Flags: jobs moved, kit gaps, doubts

**Moved one tap deeper** (no job dropped):
- the AI tray and Waiting on you rows go into To finish (B-032–B-036, B-039, B-040);
- friend requests go to Me (B-037, B-038);
- Drink soon goes to Cellars (B-045–B-048);
- Friends ranked goes to Lists (B-050, B-051);
- Landing's Added lately goes to Cellars.

**Moved at the same depth:** Me's lists go to the Lists tab (B-066–B-071).

**Renamed:** Your bar becomes Recipes · Make now; Rankings becomes Top rated; brands becomes Makers; Loved becomes Favorites.

**Not placed:** none. Open question: should cellar names be a Search scope? "whiskey" matches the
cellar "Whisky & Amaro Shelf" today, and no section shows it.

**Kit gaps:**
- a shelf glyph for Cellars;
- the avatar's count badge (drawn neutral: ink fill, bg text, since teal is action and red is hearts);
- the camera's context chip (`.ctx`);
- a compact bar on tab roots that keeps the avatar;
- Me's stat strip.

**Doubts:**
- The sketch's Me hub runs past the fold. A real board needs a `me-more` step (RA-13).
- The study draws no pressed states and no empty, error or loading states. Those belong to the home-area redraw.
- Lists' pinned rows are drawn as rows. Social-Lists' cards stay the spec for tier lists.

### Questions only the owner can answer

1. F1: are these the five, in this order?
2. F3: should More's rows go to their areas, or all into Me?
3. F4 and F5: Recipes as a Cellars segment, and "Top rated" in Lists, with "Your bar" and "Rankings" retired?
4. F6, F7, F11 and F12: may Drink soon, Added lately, Friends ranked and friend requests leave Home?
5. At home, should ＋ add the bottle to the cellar you're at ("Into Home Cellar"), or only rate it,
   with adding to a cellar as a second step?
6. Should Search find your cellars by name?

---

## The sketch board

`review-r7/ia/IA-sketch.dc.html`, manifest `review-r7/ia/manifest.json`, owner `ia`. The photos are
cast photos copied to `review-r7/ia/photos/`.

| State | Shows | Doors |
|---|---|---|
| `home` | greeting, avatar with badge 1, field, You're at Home Cellar, shortcuts, To finish row, Open rail | avatar → Me; field → search in place; chips → Lists' pinned pages; To finish row → `/to-finish`; tiles → item pages; ＋ → camera "Into Home Cellar" |
| `home-end` | scrolled: compact bar "Home" with the avatar; Near (rank tiles), Your recent, From friends | Map → Map tab; rows → place and item pages; See all → your log, Friends activity |
| `me` | back, you, counts, Your taste, Friends (Lena Okafor · Accept), Settings | back → Home; rows → their pages; Accept accepts in place (the row body opens her profile); Invite opens the share sheet |
| `search` | "whiskey", All and four scope chips, Items, Places, Recipes (Makers below) | rows → item, place, recipe and maker pages; See all → the scope; Cancel → Home |
| `lists` | Lists, New list, avatar; Top rated, Favorites, Want to try; Yours 5; From friends 3 | rows → list pages; New list → sheet |
| `plus` | camera under a white status bar, with the chip "At Copper Still Cocktail Room ×"; the context table | × closes; chip × drops the context |

**Checker:** `board-shot check` reports 6 steps check out. `board-tokens check` reports 0 differences.

**Render:** 12 frames, both themes.

**Audit** (`r8-ia-audit.ts`, in the session scratchpad):
- Field, chip and ghost outlines pass 3:1 in every state and theme. So do glyphs in rows, chips and tabs.
- Text flags:
  - The star glyphs, read as text. As glyphs they pass 3:1: unfilled 3.09 dark and 3.81 light; gold 4.32 light.
  - The compact bar's title. The audit can't read `color-mix`; the render shows ink on the light bar.
