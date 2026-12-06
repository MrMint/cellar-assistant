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
  empty state's "New list" stay solid teal; "Try again" in a row and "Sign in" in the top bar stay
  text actions in `act-ink`.
- **Fixed under the new sizes.** The cards are taller, so `lists-more` and `lists-partial` were
  measured again and now sit at the index's end (`PRE` 780 and 602).
- **Not reachable.** The four-photo strip (120 tall) shows only when a list's top four all have
  photos; the cast has none, so no state draws it.
- **Settled rules (CONTROLS-STANDARD).** Empty-state heads are 20/24 light. On `raised`, every
  outline is `ink-3`, fields and AI-guess dashes included; a selected chip keeps its ink outline.
  Toasts keep their outline.

Generator: `.builds/boards-recast/style-explore/r6/r6-lists-build.py`.
