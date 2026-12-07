# Social-Lists · design note (round A, part lists)

The Lists tab: your lists, other people's lists, a list page, a shared list, and adding a place,
drink or recipe to a list. This round applied the shared kit rules; nothing was redesigned.

## Revision (round A) · read first; where this and the sections below disagree, this holds

- **List card.** Title, privacy · count, the top three names (two-line clamp), the band bar. The photo strip
  draws only when the top four all have photos; no cast list does, so no strip is drawn. An empty list reads
  "Only me · Empty" with no bar.
- **Empty account.** KIT's empty state: glyph, "No lists yet", a solid "New list" in thumb reach. The header's
  "New list" keeps its place in every state (critic 6), so this one screen has two doors to the job. No "Yours 0".
- **Discover.** Needs seed (`SEED_DISC`): the cast holds no public list by someone who is not a friend, so two
  lists by cast people (Lena Okafor, Theo Lindqvist) stand in, built from cast places and beers.
- **Scrolled steps (RA-13).** `lists-more` is the index at its end (From friends, Discover). `lists-partial`
  is drawn scrolled to the failed Discover row. Offsets are in `PRE`, measured with
  `scratch/rv-lists-measure.mjs`; measure again when the index changes height.
- **Skeleton.** Two headings and cards with the settled card's lines (title, meta, names, bar).
- **Item page (`add-drink`).** "Add to a list" is the solid; the note clamps at four lines; "6.3%".
- **Place page (`add-place`).** The heart sits at the end of the "Your rank" row, labelled "Favourite" (RA-9).
  "Visited" is a place's own mark, not the drink log, so RA-14's "Check in" does not replace it.
- **People.** The other people here are the cast's accounts; the note that said so is out of the phone frame.
- **The list page inside this board is context only.** Tapping a card opens a list page that hosts this
  board's sheets (Details, Share, Delete). It has no manifest step and is the first pass's drawing. Tier-list
  is the spec for that screen; a builder never reads it from here.
- **RA-4.** No `disabled` holes; `aria-disabled` and `data-off` instead. `shared-error`'s "Try again" is live.

## What is primary

On the Lists tab, your own lists as cards. On a list page, the ranked rows. On a shared list, the
rows and one `Join` button.

## Hierarchy

1. `Lists` and `New list`.
2. A section heading with its count right after it (`Yours 5`).
3. A card: four thumbnails with their ranks, the list's name, one meta line, the band-mix bar.
4. On a list page: title, meta line, description, tabs, search, band sections, rows, dock.

## Components

- **List card.** The meta line is text only: who can see it, then the count
  (`Friends · 113 places`). Someone else's list starts with their name (`Omar Haddad · 6 beers`).
  The privacy glyph is gone from the line; the word carries it.
- **Row** (kit-rules §4): one-line name with the rank chip as its end mark, then one meta line
  (`Bar · Madison`). `Closed` is the last fact in that line, not a chip.
- **Section heading on a list page**: `Outstanding 11 · #1–11`. A shared list shows the count only.
- **Shared list byline**: the owner's name from the cast, then the count.

## States

All ten states keep their names and jobs: `lists`, `lists-empty`, `lists-loading`, `lists-offline`,
`lists-partial`, `add-place`, `add-drink`, `recipe-share`, `shared-gone`, `shared-error`. Only the
four `lists*` frames changed in the render; the other six are pixel-identical to before.

## Doors

Unchanged. A card opens its list page; `New list` opens the new-list sheet; on a list page
`Edit order` opens Arrange and `Add a place` opens the add sheet; `Join` on a shared list goes to
sign-up.

## Rejected

- Keeping the lock or people glyph beside the word: the kit's meta line is text only.
- Keeping the updated date on the card: it made the line three facts long and cut the count on long
  names. The date stays on the list page.
- Adding the Filter pill to this board's list page: the Tier-list board owns that page.

## Rules sibling boards keep

- A card or row has one meta line of plain facts joined by ` · `.
- A person's name comes first only on someone else's thing.
- Counts follow their heading; nothing is right-aligned against it.
- The name on a shared list comes from the cast's user, never typed.

## Refined (2026-12-05)

Round 6 folded the four refinements into this board; all 11 states render with their text unchanged.
Round 4 drew no lists index, so the cards follow the cellar card's rules.

- **Type.** "Lists" is 34/38 light; section heads ("Yours", "From friends", "Discover") 22/26 light;
  a list card's name 24/28 light, at most two lines; meta and names 13/16. The item and place pages
  behind the Add sheet use round 4's item page: name 34/38 light, "Your rank" 20/24 light.
- **Fewer outlines.** List cards, the failed Discover row, avatars, the share preview, the bars and
  the signed-out page's boxes lose their edge; cards are `card` on `bg`, 32 between sections, 12
  between cards.
- **Controls (the round 6 control standard).** "New list", "Add to a list", "Visited", "Share",
  "Scan a menu", "Try again" and "Sign in" are no fill + 1 px `edge-2`, r6. "Directions" and the
  empty state's "New list" stay solid teal; "Try again" in a row stays a text action in `act-ink`; "Sign in"
  is an outline button in the top bar of every shared page (Q-84).
- **Fixed under the new sizes.** The cards are taller, so `lists-more` and `lists-partial` were
  measured again and now sit at the index's end (`PRE` 1013 and 847).
- **Not reachable.** The four-photo strip (120 tall) shows only when a list's top four all have
  photos; the cast has none, so no state draws it.
- **Settled rules (CONTROLS-STANDARD).** Empty-state heads are 20/24 light. On `raised`, every
  outline is `ink-3`, fields and AI-guess dashes included; a selected chip keeps its ink outline.
  Toasts keep their outline.

Generator: `.builds/boards-recast/style-explore/r6/r6-lists-build.py`.

## Revision (round 8, 2026-12-06)

- **RA-18 pins.** The Lists index pins three compact page rows above "Yours": Top rated (was More ›
  Rankings), Favorites and Want to try (were Me › Lists). 48 px rows, a glyph, the count, an ink-3
  chevron, `edge` separators inset to 52 px. They stay compact so the owner's lists still lead
  the page. Counts: Top rated sums the rated rows (190); Favorites 4 and Want to try 9 are the demo
  seed's (`FAVORITES` / `WANT_TO_TRY` for `me`). 0 on `lists-empty`, blank until the
  index is ready.
- **Segment word.** "Rankings" → "Ranked" (RA-18). Friends ranked is not here: it goes to Home's
  activity feed.
- **Index.** Title collapses to a 44 px "Lists" bar on scroll; pull to refresh (`lists-refresh`);
  list cards are links with a chevron and a pressed fill (`lists-pressed`). Cards stay cards (strips
  and band bars) rather than compact rows: flagged to the owner.
- **New list sheet.** `new-typing` (keyboard up, Create list stays in view), `new-saving` (spinner,
  `aria-busy`, "Creating"), `new-draft` (reopened with "Your draft").
- **Subject pages (L3-01, L3-02).** `add-drink` is drawn from Cellars-Pour `page`: photo hero,
  34 px title and maker line, about, "Your rating" with the public average, five large stars, the
  score and the heart, one "Your rank" panel (40×40 band tile; the row opens the band sheet, no
  chevron; "Not ranked" with an outline Add to a list). The bottle block and level gauge are not
  drawn: the cast holds no bottle of this item. `add-place` is drawn from Places-Place `page`:
  map header with the pin (opens the Map), title and kind, Your rank card with the public average,
  address card with Directions, four tiles (Want to try, which becomes Add photo once visited;
  Visited; Favorite; Share), On your lists, Menu with Scan a menu. `add-place-saved` draws the tiles
  on and the Want to try row. The recipe page keeps its hero.
- **Empty and error (§4)** use the 96 px disc.

### Doors

| Row | Goes to |
|---|---|
| Top rated pin | /top-rated · `pin-top` |
| Favorites pin | /favorites · `pin-favorites` (`pin-empty` on a first-run account) |
| Want to try pin / row | /want-to-try · `pin-want` |
| List card | the list (Tier-list) |
| Map header, address | Map · Places-Place |
| Directions | Maps, outside the app |
| Add photo | Capture-Place |
| Scan a menu | Places-Menus |
| Your rank row | band sheet (this board) |

### Accessibility

| Control | Role | Name pattern | Announces |
|---|---|---|---|
| Pin row | link | "Top rated, 190" | opens the page |
| List card | link | "name, count, updated" | opens the list |
| Rating stars | img | "Your rating 4.5 of 5" / "Not rated yet" | — |
| Heart / Favorite tile | toggle button | "Favorite" | `aria-pressed` |
| Want to try, Visited tiles | toggle button | the word | `aria-pressed` |
| Share, Add photo tiles | button | the word | opens a sheet or door |
| Your rank row | button, `aria-haspopup=dialog` | "#N in band on list. Change" | the band sheet |
| Create list | button, `aria-busy` while saving | "Create list" | "Creating" |

### Desktop (next round)

The index becomes a grid of cards with the pins as a left column at `md`; subject pages follow
their owners' desktop boards. Not drawn this round.

## Round 8 sweep (2026-12-06) · tab bar and loose ends; this section wins where it differs

- **Tab bar (RA-18 (1)).** kit-rules' five slots, Home · Cellars · ＋ · Lists · Map, at 64 + 34. The four tabs are links; the lit one carries the `sel` pill, an ink label at 700 and `aria-current="page"` (the pill alone parts from the bar at about 1.5:1, so the label weight and `aria-current` carry the state). ＋ is neutral (owner, 2026-12-06): `raised` fill, 1.5 px `ink-3` ring, ink glyph, `sel` when pressed; it keeps its size and its "Add …" name.
- **Lit tab:** Lists, on every tabbed state. The subject pages (`add-place`, `add-place-saved`, `add-drink`, `recipe-share`) are reached from a list here, so they keep Lists lit; the shared list (`shared-*`) still draws no tab bar.
- **More is gone.** The old bar's More slot was this board's only More door; it is removed with the slot. Its rows now live where RA-18 (2) puts them (Friends, Taste profile, Your recap and Stamps under Me). The Me slot is gone too: Me is the avatar on tab roots.
- **Me avatar** (kit-rules `me-avatar`, badge included) at the right end of the Lists index header, after New list, and at the right of the compact bar once the title scrolls away (`lists-more`, `lists-partial`). The compact bar's title stays centred and `aria-hidden`; the avatar in it is a live link. It pushes the Me page (Shell-Me).
- **Doors.** Home: Landing. Cellars: Cellars-Shelves. Lists: back to the index. Map: the Map board.
- **`add-place` re-diffed against the final Places-Place `page`.** Kept: the map-snippet hero with the pin (opens the Map), Directions as the address row's trailing button, one Your rank card, four tiles bounded by `edge-2`. Changed to match: the card heads (Your rank, On your lists, Menu) are 20/24 300 ink section heads, not 12/16 labels; "Not ranked" is body text in `ink-2` and Add to a list has no glyph; page-row chevrons are 16 px `ink-3`. The place itself is still the cast's Night Heron, not Places-Place's Copper Still, and it has no summary, so no description line is drawn.
- **`new-draft`.** The "From my ratings" switch renders off, as the draft sets it (the switch is now two branches, checked and unchecked, instead of a `checked="false"` attribute that rendered on).

### Accessibility (tab bar)

| Control | Role | Name | Announces |
|---|---|---|---|
| Tab (Home, Cellars, Lists, Map) | link | the tab's word | "current page" on the lit tab |
| ＋ | button | "Add …" (where it adds) | opens the camera |
| Me avatar | link | "Me, 1 friend request" ("Me" with none) | pushes the Me page |

## Revision (c-lists, 2026-12-06)

- **Pinned pages (D12, A133).** `pin-top`, `pin-favorites`, `pin-want`, `pin-empty`. Back and a 34 px
  title with its count; Cellars-Shelves' type strip (count over word, "All" first, a segment per kind
  present; Want to try adds Place and Recipe) filters in place; Cellars-Shelves' list rows (40×40
  thumb well, name, meta, ink-3 chevron) in one `card` panel. Top rated groups by the owner's stars
  ("5.0 ★ 21"), best first; Favorites and Want to try are newest first, ungrouped. A row opens its
  item, place or recipe page. `pin-empty` is the 96 px disc, "No favorites yet" and "Go to Cellars ›".
  Loading and error reuse Cellars-Shelves' (not drawn here).
- **Index order (Q-80).** "Yours" is last edited, newest first; the board already draws it.
- **Shared pages (Q-84).** "Sign in" lives in the header, an outline button, on `shared-gone` and
  `shared-error` alike; the body holds only the state's own action (error: Try again; gone: none).
  Both glyphs sit in the 96 px disc.
- **New list (Q-87).** Starts empty: "From my ratings" is off until the owner turns it on.
- **Saved (Q-88).** "Saved" means on Want to try, not ranked: "Your rank · Not ranked" stays true,
  and On your lists reads "Want to try · Saved today". No redraw.
