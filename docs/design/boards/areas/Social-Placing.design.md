# Social-Placing · design note (round A, part lists)

Placing something on a list: the list page as you land on it, the add sheets, and the Insights tab
in every state.

## Revision (round A) · read first; where this and the sections below disagree, this holds

- **The list page here is Tier-list's drawing (RA-12).** The header, filter chips row, empty state, Insights,
  scrubber, dock and filter sheet, their css and the Insights script are marked blocks copied from
  `screens/Tier-list.dc.html` by `scratch/rv-lists-sync.mjs`. Never edit them here: edit Tier-list and run the script.
- **What this board owns.** Adding a place (search, suggestions, failed add), picking drinks from a cellar,
  the dropped link, a drinks list (beers), and Insights when the AI is off or still reading.
- **States.** Added `drink-filter`. `link` is drawn scrolled to the linked row (#12), which is ringed (`sel` fill and a 1 px inset ink ring, as Tier-list). `drink`
  has one row picked and the footer "Add 1 beer". `insights-few` is the same meter drawing as Tier-list's
  `empty-insights`. `place-failed` reads "Couldn’t add <place>" / "Nothing changed".
- **Drinks filter.** Style (five, then "more"), Country (three), Maker (two, then "N more"), Band; footer
  "Show N beers". Needs seed: a list row carries neither style nor country, so `BEER_FACTS` reads them from
  the cast's beers rows. Maker is weak in the cast (one beer per maker).
- **Doors, not copies.** On a places list here, Filter, Near me and every Insights row are doors to Tier-list
  (the door text names it). On a beers list a band bar filters this list.
- **Cellar pick row.** Count first, then maker, on one line, so the ellipsis never eats the count.
- **Rows.** No crowd rating on a ranked row (Tier-list's row has none); the "Crowd's rating" sort carries it.
- **People.** The other people on this board are the cast's accounts (Test Two, Omar Haddad, Maya Chen). The
  note that said so no longer sits inside the phone frame.
- **Scrolled step.** `PRE.link` is measured (`scratch/rv-lists-measure.mjs`); measure again when rows above change.
- **RA-4.** No `disabled` holes; `aria-disabled` and `data-off` instead.

## What is primary

On the Rankings tab, the rows, with `Add a place` (or `Add a beer`) as the one solid action. On the
Insights tab, the Shape chart.

## Hierarchy

Same as the Tier-list board: title, one meta line, tabs, search and sort, band sections, rows, dock.
The Insights tab reads top to bottom from the least to the most specific: the AI's one-line read,
the list's shape, what stands out, what to try, then the tables behind those.

## Components

- **Row** (kit-rules §4), the same markup as Tier-list. A place's meta is `Coffee shop · Chicago`;
  a drink's is its maker.
- **Scrubber** (N-30): left, 280 px, bottom-anchored, with a 48 px lane.
- **Dock** (N-31): `Filter` (place lists only), `Edit order`, and the solid add button, in an opaque
  bar. Filter and Edit order are doors to the Tier-list board.
- **Add sheet rows**: one-line name, one-line meta with the count first (`2 beers · maker`), so a
  long maker is what gets cut.
- **Insights blocks** (N-33), computed from the rows between the `nx` markers:
  - **AI read**: sparkle, `Written by AI · Nov 30`, `Rewrite`, a name and two sentences.
  - **Shape**: five columns in band colours with their counts.
  - **Standouts**: up to two tiles (`7 of 12 · Cocktail bar · In your top two bands`), each with a
    band-mix bar.
  - **Try this next**: a rail of nearby places not on the list, each with its reason
    (`Like Saint Agnes Cocktail Club, which you ranked Outstanding`).
  - **Kinds you rank highest**, **Cities you rank highest**: rows of name, count and band-mix bar,
    ordered by share in the top two bands.
  - **Added by month**: twelve bars ending at the newest add, the peak in ink.
  - **More from the AI**, then the `Your taste profile` door.

## States

| State | What it shows |
|---|---|
| `list` | The 113-place list, as on Tier-list. |
| `link` | The list opened from a link. |
| `empty` | Dashed add tile, `Nothing ranked yet`, no dock. |
| `drink` | The `Add a beer` sheet. |
| `insights` (new) | Every Insights block, populated. |
| `insights-loading` | `Reading 113 places` with a skeleton in the AI card. The charts are already drawn: they do not wait for the AI. |
| `insights-off` | `AI insights are off`, `Your charts still update`, then the charts. |
| `insights-few` (new) | `Insights start at 3 places`, a 3-step meter, a solid `Add a place`, the taste-profile door. No charts. |
| `add-error` | `Couldn't load suggestions`, `Search still works`, `Try again`. |
| `place-failed` | `Couldn't save the spot`, `Start over`, `Try again`. |

## Doors

- A Shape column: Rankings, scrolled to that band.
- A Standouts tile, a kind row, a city row: the list filtered to it (Tier-list board).
- `Show all 14`: the full kinds list in place.
- A Try this next card: the place page. `Want to try`: saves it.
- `Rewrite`: asks the AI again (the card goes to its loading state).
- `Add a place` in the too-few state: the add sheet.
- `Your taste profile`: the taste profile page.

## Honesty rules for Insights

The same as Tier-list: nothing below 3 places; a group needs 4 places to be ranked and 8 to stand
out; a standout must be 1.5 times the list's own share; a section with nothing to say is not drawn.
Added by month needs adds in 3 or more months. The AI's words are the only part not computed, and
they carry the sparkle and a date.

## Rejected

- Waiting for the AI before showing anything: the charts are facts and can show at once.
- A sentence explaining why there are no insights: the meter shows how far there is to go.
- Teal on the AI byline: teal is action only.
- Putting the full filter sheet on this board too: one board draws it, this one links to it.

## Rules sibling boards keep

- The cast block (PLACES, NEARBY, INSIGHTS) and the `nx` block are byte-identical with Tier-list.
  Change both or neither.
- Charts never wait on the AI, and the AI card is the only block with a loading state.
- A count in a heading follows the heading (`Shape 113 places`).

## Refined (2026-12-05)

Round 6 folded the four refinements into this board; all 11 states render with their text unchanged.
The list page and Insights arrive from Tier-list's `lp` block byte for byte (RA-12); this note covers
only this board's own parts.

- **The add picker.** Inside the sheet a list of rows is the sheet's own `card` tone, rows parted by
  hairlines, as in places and add. Row names 17/22 regular; the picked row is `sel` with a 2 px
  `act-ink` ring, and its tick circle is `act-ink` (`act` on `sel` is 2.48 in light). The empty
  pick circle keeps its `edge-2` outline (3.09 / 3.81 on card).
- **Which do you like more, and where it landed.** Cards lose their edge; names 18/22 light; the
  New tag is a `sel` plate; the neighbours sit on the sheet's tone parted by hairlines, with your
  row `sel` and ringed.
- **Controls (the round 6 control standard).** As Tier-list: no fill + 1 px `edge-2`, r6; selected
  `sel` + ink outline + ink words; "Add 1 beer" and "Show 4 beers" stay solid teal; "Start over" and "Try
  again" in the failed sheet are outlines (R8 §4: retries are outlines; Q-91).
- **Fixed under the new sizes.** The band head is 56 tall now, so `link` lands at `PRE` 604, with
  its first row flush under the head.
- **Settled rules (CONTROLS-STANDARD).** Empty-state heads are 20/24 light. On `raised`, every
  outline is `ink-3`, fields and AI-guess dashes included; a selected chip keeps its ink outline.
  Toasts keep their outline.

Generator: `.builds/boards-recast/style-explore/r6/r6-lists-build.py`, then `scratch/r6-lists-sync.mjs`.

## Revision (round 8, 2026-12-06)

Copies Tier-list's marked blocks (`lp:*`, `nx`, the cast lines) through
`scratch/r8-lists-sync.mjs`; never edit those blocks here.

- **List rows** are the ranked links Tier-list draws (A157, owner override, PR #941: the item's picture or the
  kind's glyph in a 48 px well, the rank a "#n" badge on its corner, the crown on #1's top edge; meta, crowd, chevron);
  `list-pressed` draws the pressed row.
- **Header** as Tier-list: Map, Share and Details in "…" (`list-menu`); search moved into the
  shared head and reveals on a pull.
- **The picker** is a listbox of option rows: the whole row toggles a checkbox (ring 1.5 px
  `ink-3`, check `on-act`). "On this list" rows are links ("#N · Band", chevron). `add-search`
  draws it with the keyboard up (336 + 44 accessory bar).
- **Failed save** retries as an outline with a spinner and `aria-busy` ("Trying again";
  `place-saving`).
- **Job moved.** The one-tap path (tap a row when nothing is picked, go straight to its band) is
  gone: pick, then "Add 1 beer". Flagged to the owner.

### Accessibility

| Control | Role | Name pattern | Announces |
|---|---|---|---|
| Picker | listbox, `aria-multiselectable` | the group head | selection count on the primary |
| Picker row | option | "name, sub" | `aria-selected` |
| On this list row | link | "name, #N in band" | opens the page |
| Retry | button, `aria-busy` while trying | "Try again" | "Trying again" |

### Desktop (next round)

The picker becomes a dialog from `md` up; the list keeps Tier-list's two panes.

## Round 8 sweep (2026-12-06) · tab bar and loose ends; this section wins where it differs

- **Tab bar (RA-18 (1)).** kit-rules' five slots, Home · Cellars · ＋ · Lists · Map, at 64 + 34. The four tabs are links; the lit one carries the `sel` pill, an ink label at 700 and `aria-current="page"` (the pill alone parts from the bar at about 1.5:1, so the label weight and `aria-current` carry the state). ＋ is neutral (owner, 2026-12-06): `raised` fill, 1.5 px `ink-3` ring, ink glyph, `sel` when pressed; it keeps its size and its "Add …" name.
- **Lit tab:** Lists, on every state. The bar is Tier-list's markup; its CSS comes over in the synced `lp` block.
- **More is gone.** The old bar's More slot was this board's only More door; it is removed with the slot. Its rows now live where RA-18 (2) puts them (Friends, Taste profile, Your recap and Stamps under Me). The Me slot is gone too: Me is the avatar on tab roots.
- **Me avatar.** Not drawn: the list page is pushed.
- **Ranks are "#n" (R8 §2).** The ranked rows' tiles and the Insights Best tiles read "#n".
- **Doors.** Home: Landing. Cellars: Cellars-Shelves. Lists: Social-Lists. Map: the Map board.

### Accessibility (tab bar)

| Control | Role | Name | Announces |
|---|---|---|---|
| Tab (Home, Cellars, Lists, Map) | link | the tab's word | "current page" on the lit tab |
| ＋ | button | "Add …" (where it adds) | opens the camera |

## Revision (c-lists, 2026-12-06)

- **Re-synced to Tier-list (RA-12).** The `lp` css, `lp-head`, `lp-bare`, `lp-ins` and `lp-filter` blocks
  were copied again; `sync DRY` reports 0 of 12 blocks differ. The sort button carries `{{sort.off}}`
  / `{{sort.tap}}` (opens Arrange on Tier-list); the empty list's quiet "Add from what you’ve tasted" is
  a door here.
- **Ring and scrubber (Q-89).** The ringed row is `sel` + a 1 px inset ink ring on both boards (teal is
  action only). The scrubber thumb sits at the first row in view on both boards, so `link`'s thumb is
  #9's position, as a scrolled Tier-list's is.
- **Errors (Q-91).** One drawing for the add flow: the glyph in the 96 px disc (`add-error`,
  `place-failed`), a 20/24 light head, and outline actions.
- **Crown (Q-108).** On the list row's picture well of the list's #1 (A157), as Tier-list; the placing cards, the landed
  header and the neighbour rows draw it as the gold pill over the `#1` chip, never on the meta line
  (sweep1).
- **Insights segment (Q-113).** Fixed width; the sort is not drawn on Insights (`insights-off`).
