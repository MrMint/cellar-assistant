# Kit: one look for every screen

Written by the `kit` designer from the settled boards (2026-11-26), saved by the lead, with the
lead's rulings at the end (they win where they differ). Boards:
`.builds/design-pass-2026-11/canvas/project/kit/Kit.dc.html` ("Kit · Look", 390 wide) and
`Kit-desktop.dc.html` ("Kit · Desktop", 1440×900); renders `render/out/kit-*`. Both pass the
board checker; text contrast is at least 4.5:1 and glyphs 3:1 in both themes.

## 1. Tokens

### Colour (dark / light → today's token)

Surfaces: bg `#111015` / `#f5f4f8` (`--ca-bg`); card `#221f2a` / `#ffffff` (`--ca-surface-1`);
raised `#332f3e` / `#ebe9f0` (`--ca-surface-2`; also the no-photo well); sel `#443f53` /
`#dedbe7` (`--ca-surface-3`, pressed and selected).

Lines: edge `#433f4d` / `#d6d3de` (`--ca-line`: fields, tiles, chips, buttons); edge-2 `#71678a`
/ `#867f99` (new: switch track, avatar ring, control outlines, toast edge; 3:1 on bg and card,
light 3.48 / 3.81: the app's value, L10, A137); hair
`#2c2936` / `#e4e2ea` (new: row dividers); rule `#3c3847` / `#e1dee7` (new: section rules); dash
`#5d5870` / `#a39db3` (new: dashed add outlines, desktop hover edge).

Text: ink `#ffffff` / `#17151c` (`--ca-ink-1`); ink-2 `#b8b5c0` / `#4a4656`; ink-3 `#aea9bd` /
`#5c576b`; glyph `#857e9f` / `#7d7791` (new: icons that are not text, 3:1 minimum).

Action: act `#70a2a9` / `#5f949b` with on-act `#111015` / `#0e0d12` (action fills: primary,
Add, switch on; replaces brass in `--ca-accent`; `--on-act` → `--ca-on-accent`). act-ink
`#8cc0c6` / `#2d6a71` (action text, links, focus ring, Undo; takes `--ca-ai`'s place). The AI is
marked by the sparkle glyph and its words, never by colour.

Gold `#d59d24` / `#a2700c`: the owner's own verdict (see rulings); light holds 3:1 on every light
surface, 3.17 on sel (the app's value, L10, A136). Heart `#fe0000` / `#e0001b`:
hearts only. Danger `#f0c5c8` / `#b3261e`: text and outline only, never solid.

Bands (both themes): k5 `#4fb469`, k4 `#9cc25a`, k3 `#e5c84a`, k2 `#ec8f3e`, k1 `#e8615a`, ink
on band `#111015` (`--ca-band-5..1`). Map "you are here" `#3d7ef0` (new).

No-photo face: the raised well; a drink shows a drawn label plate (card fill, 1 px edge, r8,
52 % × 58 %, the name inside), except on a tile, whose caption already names it: there the well holds
one 64 px kind glyph, with no name and no "No photo" words (D19: the glyph is not a control, and the caption names the item; A142); a place shows its flat kind glyph in glyph colour. Never a stock
image.

Overlays (new): scrim `rgba(8,7,12,.62)` / `rgba(23,21,28,.42)`; quick-look scrim
`rgba(8,7,12,.78)` / `rgba(23,21,28,.62)` with an 8 px backdrop blur under its counter; glass
`rgba(17,16,21,.86)` for discs on photos; toast fill `#332f3e` edge `#71678a` (dark) and
`#2a2733` (light: the toast stays dark), ink `#fff`, action `#8cc0c6`; skeleton `#3c3847` /
`#e2dfe8`. Desktop only: ring `#e6e3ee` / `#17151c` (2 px selection), sh-dlg (below).

### Type (Inter only; `t-*` replaces `type-*`; tabular figures for numbers)

| Style | Size/line, weight | Use | Today |
|---|---|---|---|
| t-score | 40/44 700, -.02em | rank numerals, big score | type-numeral-xl |
| t-title | 24/28 700, -.01em | page and hero names, section heads | large-title, title-1, title-2 |
| t-quote | 20/28 400 | the owner's note | new |
| t-head | 16/20 600 | row titles, buttons | headline |
| t-body | 16/22 400 | body, field values | body |
| t-cap | 13/17 400 | meta, toast, subtitles | footnote, callout |
| t-micro | 11/14 600, +.01em, sentence case | tab labels, tags | overline (never caps) |
| t-pin | 12/15 600 | map pins, "Open · 16%" badges | new |

### Spacing, radii, elevation

Spacing 4, 8, 12, 16, 24, 32; gutter 16, row gap 12, section gap 24 to 32; touch targets
44 × 44 or more. Radii: 2 grabber, 4 no-photo plate, 6 small badges, 7 segment, 8 fields, chips,
tiles, buttons, toast, 16 sheet tops, switch, avatar, desktop dialog, 22 the 44 px discs.
Elevation: sh-bar `0 10px 12px -10px rgba(4,3,8,.9)` / `rgba(40,36,52,.22)` (sticky bars);
sh-pop `0 12px 32px rgba(4,3,8,.6)` / `rgba(40,36,52,.18)` (sheets, toast, popover); sh-dlg
`0 20px 48px rgba(4,3,8,.7)` / `rgba(40,36,52,.24)`. Containers are tonal; nothing else casts a
shadow.

### Motion, haptics, sound

Motion as `.builds/design-pass-2026-11/motion/SPEC.md` and `lib/motion.ts`: micro 90, short 160,
medium 240, long 400 ms, exits at ⅔; springs snappy (settles ~302 ms), sheet (~350),
celebrate (~597); press .97; hold 400 ms, slop 10 px, edge 20 px committing at 35 %, fling
.5 px/ms, pull arms at 64 px, sheets dismiss past 30 %; rows arrive 8 px up, 30 ms apart, at
most 6; toast 5000 ms; skeleton after 120 ms, held 300 ms. Transform and opacity only; reduced
motion becomes a cross-fade at micro.

Haptics (Fettle): tick [10], detent [8], hold [14], undo [8,30,8], success [12,40,18], medium
[14,50,14,50,20], big [18,60,18,60,30,90,40], refuse [30,40,30]; under reduced motion success,
medium and big play as one beat.

Sound (DECISIONS 42, SPEC § Sound): press asus-kbd-soft (press and release), primary
asus-kbd-medium, toggle and success asus-kbd-space; volume 0.3, pitch ±0.05.

## 2. Components (settled; sizes at 390)

- **Tab bar** (Cellar-flow → TabBar): 64 tall; Cellars, Search, Map, Lists, More as glyph over a
  t-micro label; Add as a teal pill; Me as a 32 avatar. Current = ink and weight; press .97;
  tick on change. Never hides on scroll.
- **Top bar and discs** (item page, Landing → AppBar, IconButton): 44 glass discs over photos
  (back, menu); plain icon buttons on surfaces; always an aria-label.
- **Search field** (Cellar-flow → new): 44 tall, r8, edge, glyph at 12; focus ring act-ink;
  clear button while typing; a no-match state.
- **Sort button and sheet** (Cellar-flow → SortChip + BottomSheet): 44 tall, glyph plus the
  current order in words; sheet "Arrange" with "Jump to a letter", groups Name A to Z / By maker
  / By style / Shelves and Newest / Latest activity / My rating best / Not rated yet / Least left;
  a check on the current one; detent on choose.
- **Count strip** (→ new): 44, r8, edge; "240 bottles · A–Z", "· 12 match" when filtered.
- **Cellar tile** (→ new): card, 1 px edge, r8, square photo, name t-head (two lines then
  ellipsis), maker t-cap, foot of stars and score or "Not rated"; wide tile spans two columns
  with the note in t-quote; no-photo plate; "Open · 16%" badge; press .97.
- **Place row** (Map, Landing → ListRow): 56 minimum, 54 thumb, name, kind · distance, public
  rating at right.
- **Rank chip and band bar** (Tier-list → new): filled chip "#n"; band bar in k5..k1; the band
  sheet; move toast "Moved to Very Good · #27 · Cafe Blue" with Undo; detent at each band
  boundary in the scrubber.
- **Stars** (→ Score, RatingInput): owner's gold, half steps, tabular score, tap to rate;
  empty outline in glyph colour; public "4.7 (240)" in ink-3 with the people glyph, never gold;
  tick per star.
- **Heart**: 44 target, outline in glyph, filled in heart; celebrate spring and success.
- **Buttons** (→ ActionBar, buttons): 44, r8, t-head. Primary act fill (one per screen);
  secondary edge outline; quiet act-ink text; destructive only inside a confirm, outlined in
  danger with a trash glyph beside "Keep it". Press .97; disabled as in §4 (A68).
- **Chips** (→ FilterChip): 44, r8, edge-2 outline; on = sel fill, 1 px ink outline, ink text, never
  inverted (RA-16(1)); see the boundary table below.
- **Toast with Undo** (→ notify): 48 minimum, r8, one line (ellipsis), Undo in act; 16 from the
  sides, 76 from the bottom or 12 above an open sheet; pauses while a quick look is open; one at
  a time; undo haptic.
- **Bottom sheet** (→ BottomSheet): r16 tops, 36 × 4 grabber, max 788, sh-pop; closes on drag
  past 30 %, scrim tap, Esc; sheet spring.
- **Quick look** (Motion study → new): full-bleed card over its scrim; photo, name, meta, stars,
  Open page; places add Directions on its own row; counter "3 of 240" on a blurred disc; swipe
  for next; Esc or X closes; opens on a 400 ms hold with the hold haptic.
- **Page hero** (item page → Page): 300 photo, glass discs, name t-title below.
- **History row** (→ new): 32 glyph disc, the event ("Checked in", "Rated 4.0"), date t-cap.
- **Skeleton** (→ LoadingShell), **empty state** (glyph, title, one action) and **error state**
  (what happened, one way out) (→ EmptyState).

## 3. Pilots (accepted by the lead, see rulings)

- **Settings list:** profile row (32 avatar, "Edit profile"); Appearance segmented Dark / Light
  / Phone (42 tall, r7); **Sound and haptics**: Sounds switch (default on, "Follows the
  iPhone's silent switch") and Haptics On / Off as segments (a switch would tick on iPhone even
  with haptics off); Use my location (switch); Who sees your cellars (value row); Sign out.
  Switch 52 × 32, r16, off = sel with edge-2, on = act; toggle sound and tick. Rows 44 minimum.
  The switch sits inside its row, and the whole row (44 or more) is the one target and the label:
  no separate label box, no 32-high hit area (A148, A11Y-10).
- **Form:** text field 44 r8; picker opening a sheet; number with unit (accepts a comma); field
  in error with danger text below, keeping its value; a read-from-the-label field with the
  sparkle and "From the label" (→ AIDraftField).
- **Person row and avatar:** initials on raised with an edge-2 ring, 32 or 44; never a real
  person's photo; demo seed names.
- **Activity feed item:** check-in, rating, new #1 (with the crown); avatar, one line, time.
- **Chart:** the owner's stars histogram in one hue (act), 4 px rounded bar ends, 2 px gaps,
  value labels in ink-2; one trend line 2 px with a tap crosshair; one axis, no legend.
- **Stat tile:** one t-score number, a t-cap label, an optional delta in words.
- **Share sheet with QR:** QR, link, Copy ("Link copied"), Share. (The board's QR is a stand-in.)
- **Sign-in:** email, password, primary Sign in, quiet links; wrong password shows danger text
  under the field; no photos before sign-in.
- **Confirm sheet:** "Delete A Song of Fire?", "Its rating, note and history go too.", Keep it
  and an outlined Delete (→ ConfirmSheet; desktop ResponsiveDialog at 440).
- **Permission request:** ask in our words first, then the phone asks; denied shows the way to
  Settings; never a dead end (the map works without location).
- **Offline:** a 40 strip "Offline · changes wait"; changes queue; clears to "Back online".
- **Desktop** (Kit-desktop): 88 rail replacing the tab bar (64 items; Add a neutral 48 × 44 box:
  `raised` fill, 1.5 px `ink-3` ring, `ink` glyph, `sel` on hover and pressed (RA-19, RA-20); other
  items hover `raised` with a `dash` ring and press `sel` (D6); tooltip with its key after 400 ms); 76 header with title, 320 search ("/") and sort; grid
  columns `max(2, ⌊(width+16)/200⌋)`, gap 16; hover brightens the edge to dash and scales the
  photo 1.03; selected = 2 px ring (act-ink when moved by keyboard); 440 pane replacing the quick
  look; 280 popover at its control replacing a sheet; 440 dialog replacing a confirm sheet; toast
  centred over the list, 460 wide. Keys: J/K or arrows, Enter, Esc, 1–5 rate, ⌫ clear rating,
  / search, T tiles or rows, M map, F favourite, O open page, ? keys.

## 4. Rules

- **Word ceilings** (visible words, not names or data): list screen 40, page 60, sheet 25,
  confirm 15, empty 12, error 15, toast 8 plus Undo, setting label 2 to 4 with a subtitle of at
  most 6, button 1 or 2. When a state needs a sentence, draw the state instead.
- **Never moves:** the tab bar or rail; a list's sticky top bar; the owner's stars on a tile;
  the tier list's scrubber (left). Destructive is never first or primary.
- **Touch:** 44 × 44, 10 px slop on holds; a glyph is never a control's only label.
- **Contrast:** text 4.5:1, glyphs and boundaries 3:1, on every surface, both themes; gold is
  never text alone.
- **Sheet or page:** a sheet chooses, confirms, or holds a short form (6 fields or fewer) and
  returns to where you were; a page has its own history, can be linked or shared, or is longer.
  Desktop: a sheet becomes a popover at its control, a confirm becomes a dialog.
- **Quick look:** peek without losing your place (hold 400 ms, or the photo in a dense grid);
  Open page is always one tap away; on desktop it is the pane.
- **Toast or confirm:** confirm only when Undo cannot bring back something the owner made
  (deleting a bottle with its rating, note and history; deleting a list). Everything else acts
  at once with Undo. One toast at a time.
- **Esc and back** close what is on top: quick look, sheet, dialog, popover, pane.
- **Empty and error wording:** say what is missing in the person's own terms and the one action
  ("No bottle matches “q”" · Clear search); errors say what happened and the one way out, no
  apology, no code; offline: changes wait, nothing is lost.
- **Sound** only for what the person touches or holds; on iPhone it carries the hold, band
  boundaries and pull arming; follows the silent switch; Sounds on by default.
- **Haptics** is a two-segment choice; reduced motion plays celebrations as one beat.
- **Formatting:** narrow no-break space before units ("1.2 mi"); tabular figures; sentence case.

## 5. Conflicts between settled boards, and the picks

1. Gold: the crown and trophies are gold too → gold means the owner's own verdict (ruled below).
2. Motion constants: Cellar-flow drifts from SPEC → SPEC and `lib/motion.ts` win.
3. Press scale .95 to .98 → .97.
4. No-photo face → drawn label plate for drinks, kind glyph for places.
5. Destructive confirm: one board drew solid danger → outlined danger with "Keep it", everywhere
   (stricter than AGENTS.md; drop the solid variant).
6. Chip radius: the map drew pills → r8 everywhere.
7. Place-row thumb → the tier list's 54.
8. Field border: two greys → one edge token.
9. Toast 4000 vs 5000 → 5000.
10. Action colour: README says brass → teal (DECISIONS 40a); brass is retired.
11. Typeface: AGENTS.md says Fraunces for hero names; every settled board draws Inter → Inter.
12. Refinements: quick-look counter on a blur; Directions on its own row in the place quick look.

## 6. Flags from the designer

- Profile edit today is the name only; the pilot says "Name and picture" (the picture is new work).
- The QR is a stand-in, not a real encoding.
- Light values are proposed; no settled board drew light.
- Keys T and M are listed but not wired on the board.
- New tokens for `globals.css` and `tokens.ts`: ring, sh-dlg, here, glyph, hair, rule, dash,
  edge-2, the overlays.
- No primitive yet for: switch, tile, quick look, pane, popover, kbd and tooltip, history row,
  chart, stat tile, permission request, offline strip.

## Lead's rulings on the kit (2026-11-26, DECISIONS 43)

1. **Accepted**, pilots included, as the look every area board draws in. Area designers use the
   kit's parts as drawn; a part the kit lacks is drawn in its language and listed in the
   designer's report.
2. **Gold** means the owner's own verdict: their stars, the crown on their #1, their own
   trophies and stamps. Never another person's, never the public rating, never text alone.
3. **Light theme:** the values stand as proposed; area boards are drawn in dark (the default)
   only. Light is checked per area in the review round by contrast audit, not drawn by hand.
4. **Inter only** and **teal action**: `AGENTS.md`, `design-direction.md` and the primitives'
   README are updated to match at hand-off, not now.
5. **Word ceilings** stand as proposed; the critic checks them.
6. **Profile picture:** yes, as new work (an initials avatar until one is set; still never a
   photo of another person on any board).

## Kit amendments from the fix round (lead, 2026-11-26)

Phone kit: segments 44 high in a 46 strip; view buttons 44×44; field inputs and the clear button 44;
muted text on a selected surface is ink-2; tea and sake glyphs join the kind glyphs, in the order
Beer, Wine, Spirit, Coffee, Tea, Sake (kinds with none hidden); keys live on the app element, never
the document, and focus returns to the open sheet or the app; the People pilot has Test Two as a
friend and a request with outlined Accept and quiet Decline; text buttons at least 44 wide, with a
quiet ink-2 variant for "Finish later", "Not this" and unlink; every rank is a filled band chip and
the owner's #1 alone wears the gold crown (trophies retired); a toast over a sheet sits 12 above it,
or 12 from the top when the sheet is taller than 70 % of the screen; the band sheet's header names
the rank, band and list; unrated tiles show empty stars only; a disabled control is the same control
at 40 % opacity (superseded by A68: see the boundary table and §4); board notes are a dashed "Board note · …" box.
Desktop kit: text buttons 44×44 (toast Undo included); keys on the app element; tile foot always
draws stars, the score only when rated; a crumbs row of 44-tall text buttons; dialogs centre on the
content column; rating hit areas 44×44.
Shared rulings are kept in `.builds/design-pass-2026-11/areas/CROSS-LOT.md`, which the hand-off
folds into this file.
No-photo plate (settles a contradiction above): at 75 px and up the plate carries the drink's name
(r8); below 75 px it carries the kind glyph (r4); both sit on the raised well with no border.
Recipe face: a label plate with a tumbler glyph and the recipe's name (same sizes and rule as the
drink plate).
Small plates (under 75 px): the kind glyph is 50 % of the plate.
Board scaffold and small parts adopted from the area boards: the dashed "Board note · …" box (board
mechanics only, never product UI); a "Sample" tag on sample people's rows; the Me badge (an `ink` count
with `bg` digits, never a colour, at the avatar's top right and clear of its letter; the avatar's
target is 44 × 44 though the disc is 32; aria "Me, n friend requests"; A145).

## Kit amendment: "today, refined" (lead, 2026-12-05)

The owner kept the 2026-11 look and adopted four refinements from the style exploration
(`.builds/boards-recast/style-explore/`, round 4 Track A). These are binding on every board in
`docs/design/boards/`. They replace the rows above that they contradict.

**What stays the same.** Palette, teal for action, gold for the owner's verdict, Inter, dark by
default, and the layouts.

**Type.** Inter loads at weights 200 to 700. Weights 200 and 300 are for text at 18 px and up only.
Row names stay at 400 so long lists scan.

| Role | Size/line, weight |
|---|---|
| Page title (Cellars, Lists, greeting) | 34/38 300, −.022em |
| Screen title (a cellar, a list, a place header) | 28/32 300 |
| Item and place name on its page | 34/38 300, −.025em |
| Score | 64/60 200, −.04em |
| Owner's note | 21/30 300 |
| Cellar card and list card name | 24/28 300 |
| Tile name (on the photo) | 18/22 300 |
| Section head (Yours, Waiting on you, Your log) | 20/24 300, or 22/26 300 on index pages |
| Band head (tier list) | 24/28 300, with a 4×20 band mark |
| Sheet title | 24/28 300, −.015em |
| Empty, error and permission head | 20/24 300 |
| Row name | 16.5–17/22 400 |
| Buttons and controls | 16/20 500 |
| Data (meta, counts, dates) | 13/16 400, tabular; 1–2 px between meta lines |
| Micro labels | 11/14 500 |

**Photos.**
- A shelf tile is 300 px tall and the photo fills it. Name, meta, stars and the heart sit on a fade
  at its foot. The fade is `#111015` at .9 and .62, and the caption inks are today's dark inks in
  both themes. Badges ("Open · 50%", "In your cellars", "Finished") sit top-left.
- A Home rail tile is 160×268.
- A cellar card's mosaic is 184 px tall.
- Text on a photo must pass against a pure white photo.

**No photo.**
- In a mosaic and on a rail, an item with no photo is a tonal well with its name between two short
  rules, like a label plate.
- A no-photo shelf tile is a well with one 64 px glyph and no words (D19), with the caption at its foot.
- The item page's empty slot is a 72×96 portrait plate, with "Add photo" in act-ink.

**Outlines come off containers only.** Cards, tiles, rows, panels, bars, sheets and plates are told
apart by tone and space. A list of rows is one panel, either a `card` on the page or the sheet
surface itself, with rows parted by `inset 0 1px 0 hair`. Toasts keep their outline for now.

**Controls keep a boundary** (owner, 2026-12-05: "buttons still look and feel like buttons").
Every tappable control has a fill or an outline at 3:1 or more against what it sits on.

| Control | Style |
|---|---|
| Primary | solid `act`, unchanged |
| Ghost, sort, chip, stepper, dock button | no fill, 1 px `edge-2`, radius 6 |
| Segmented strip, view switch | `edge-2` around the group (r6); segments r4 |
| Selected chip | `sel` fill, 1 px ink outline, ink text; never inverted (RA-16(1)), and the same on every board in both themes (A38) |
| Selected segment | `sel` fill, 1 px inset ink ring, ink text; a count inside uses ink-2 |
| Field | `card` fill, 1 px `edge-2` |
| AI guess | dashed `dash` |
| On `raised`, or over camera glass | the outline or the dash is `ink-3`, because `edge-2` is 2.48:1 there |
| Map controls (town chips, status pill, locate) | `--mp-ctl-edge`, which follows the map's look, not the theme |
| Text action | `act-ink`; anything tappable that isn't a control is set in act-ink |
| Pressed | fill `raised`; a selected control stays `sel` |
| Disabled | opacity stays 1: the edge (`edge` token) and the glyph dim to 40%, the words are `ink-3` (7.1 / 5.7 on card / raised dark, 6.9 / 5.8 light); a disabled solid button takes the `raised` fill (A68) |

**Shape.** Radius 4 for plates, badges, rank chips and segments; 6 for controls; 8 for cards, tiles
and panels; 16 for sheet tops. The 44 px discs stay round. No pills for controls, no rims, no glow.
This replaces the radii listed under "Spacing, radii, elevation".

**Spacing.** One scale: 4 8 12 16 24 32 48. Gutter 16. Page titles get 24 above and 16 below.
Sections are 32 apart on Home and index pages, and blocks are 24 apart on the item page.

**Board tokens.** Every board declares, in its token block:

- `--x-fade`, `--x-fade2` and the `--x-o*` caption inks;
- `--s1`…`--s7` (spacing);
- `--r-s`, `--r-m`, `--r-l`, `--r-sheet` (radii);
- `--w-thin`, `--w-light`, `--w-reg`, `--w-med` (weights).

The app has no constants for these yet. Phase 4 adds them to `globals.css` and `tokens.ts`, and
updates the `t-*` utilities to the table above.

## Kit amendment: round 8 (rows, safe areas, states; lead, 2026-12-06)

Binding on every board in `docs/design/boards/`. The owner's decisions behind it are RA-17 to RA-19 in `docs/design/boards/RULINGS.md`. The tab bar is Home · Cellars · ＋ · Lists · Map with a neutral ＋ (RA-18, RA-19); kit-rules draws it.

Every area designer in round 8 uses these exact values, so that 15 boards stay one app. If a value here doesn't work on your board, say so in your report. Don't invent your own. Ruling RA-17 (in `docs/design/boards/RULINGS.md`) carries the owner's decisions behind this standard.

### 1. Frame: safe areas (L2-01, L2-13)
- **The frame stays 390×844.** Everything below sits inside it.
- **Status bar, 54 px, top, on every state:**
  - "9:41" at the left: 17/22, weight 600, tabular.
  - Signal, Wi-Fi and battery glyphs at the right, drawn as simple shapes.
  - Colour is ink in both themes. Over the camera viewfinder or a dark photo hero, it is white.
  - No background of its own: it sits over the page. A sticky bar starts under it.
- **Home indicator, 34 px bottom inset:**
  - A 134×5 bar, radius 3, centred, 8 px from the bottom.
  - Ink colour, white over the camera.
  - The tab bar becomes 64 + 34 px. Its labels stay in the top 64.
  - A sheet's or dock's primary button sits above the inset.
- **Camera:** × and the title move below the status bar. Nothing goes under the Dynamic Island area (x 127–263, y 11–48).

### 2. Rows (RA-17 §1)
- **A row that opens a page:**
  - Trailing chevron: lucide `chevron-right`, 16 px, stroke 1.75, `ink-3`. It sits 12 px after any trailing data, with 16 px right padding.
  - The whole row is the target.
  - In markup it is `<a href="#">`. Drop label suffixes like ", open page".
- **A row that opens a sheet or card:** no chevron. In markup it is `<button aria-haspopup="dialog">`.
- **A picker row:**
  - Trailing radio, 22 px: a 1.5 px `ink-3` ring (`edge-2` measured 2.83:1 on card in dark, so it fails). Selected is an `act` fill with a 12 px check in `on-act` (a white check on teal was 2.83:1 in dark).
  - Multi-select uses a 22 px r6 checkbox in the same colours.
  - In markup the rows sit in `role="listbox"`, and each row is `role="option"` with `aria-selected`.
  - No rank chip on picker rows.
- **An action row (To finish):** keeps its trailing teal verb. Tapping the row body does the same as the verb. Write that in the notes.
- **Pressed:**
  - The full row fills `raised`, and the hairlines either side of it are hidden.
  - Every board that has a list draws one pressed state, named `<state>-pressed` (for example `ranked-pressed`), with its own manifest step.
- **Separators:** 1 px in the `edge` token, inset to the start of the text column. The row padding stays as it is. The thumbnail column runs as a clean rail.
- **Thumbnails:** use the real photo where the cast has one. A glyph well is the fallback only.
- **Ranked lists** (tier list, Social-Placing, Map rows with ranks, Landing `end`):
  - The rank leads as a 40×40 tile, r4. It uses the existing rank-chip fill and ink for its band.
  - The tile reads "#12" in tabular 15/18 600. Three digits ("#113") drop to 13/16. Write it as "#n" everywhere: in tiles, chips and text. The tile replaces the glyph well.
  - The kind word stays in the meta line.
  - The chevron goes at the end.
  - Wherever rows from several bands mix, the band word joins the meta line (L4-04).
  - The rank tile or chip is a label, never a separate target (L1-03).
- **Long names wrap to two lines before they truncate** (L4-03). The row grows. A feed row, which
  already carries a verb line above the name, keeps the name to one line with an ellipsis (A147).
- **One trailing control at most per row** (L1-03). The bookmark stays; the rank or stars move to the left of the meta line. Everywhere else the owner's stars sit at the end of the meta line, the one mark at a line's end (A144).

### 3. States every list or form board adds where it applies
- `*-pressed` (§2).
- **Busy button:** the label is replaced by a 16 px spinner in the button's ink. The control stays at full strength with `aria-busy`. One state per board that submits (L1-19).
- **Keyboard up:** draw the iOS keyboard at 336 px plus a 44 px accessory bar. The sheet rises, so the active field and its primary sit above the keyboard. Return keys are Next, Done or Search. Numeric fields use `inputmode` numeric or decimal (L2-06).
- **Compact bar on scroll:**
  - 44 px tall under the status bar, filled `bg` at 92% with backdrop blur.
  - A 44 px back button and the inline title, 17/22 500, ellipsized.
  - One state per page that scrolls past its title (L2-07).
- **A sheet reopened with its draft** (L2-08), where a sheet takes typed input.

### 4. Empty, error, disabled, toast
- **Empty state:**
  - A 48 px glyph in a 96 px `card` disc, centred optically in the top half.
  - Head 20/24 300, one line of body at most.
  - One action. A way forward is solid primary; a retry is an outline (L3-17, L3-19).
- **Error:** the same frame. "Try again" is an outline.
- **Disabled:** the control keeps opacity 1; its edge (`edge` token) and glyph dim to 40%, its words are set in `ink-3` (4.5:1 or more on card and raised, both themes), and a disabled solid button takes the `raised` fill (A68). Every disabled control carries a reason, as visible caption text or as an `aria-describedby` line in the notes (L1-18, L4-17).
- **Toast words:** Undo or View, plus "Try again" on a failure toast, where retrying is the expected action. A toast that navigates says View (L1-04, L1-17).
- **Toast behaviour (notes):** it pauses while focused or hovered. A move toast's Undo stays available from the item's menu for a while (L4-07).

### 5. Words and taps
- **"Open"** is only for "open this bottle", and only on the bottle's own page. Rows never carry a state-changing button. Drink soon rows go to the bottle page (RA-17 §8).
- **One verb for ranking:** "Add to a list". The tier list's sort button shows the current order as a noun ("By rank ▾", "Nearest ▾"). The list segment is "Ranked" (L5-06, L1-12).
- **"Favorite"**, US spelling, everywhere.
- **"Maker"** everywhere: routes, titles, sort options (L5-20).
- **Camera words:** Label · Menu · Recipe, and "Type it". Capture-Camera owns the camera dock, and every other camera copies it (L2-12, L3-18).
- **Unrated items show no stars on tiles and rows** (L3-14). The item page keeps the rating input.
- **"Open Settings" is never a primary.** Use the alternative ("Use a photo", "Search by name") as the primary, plus a quiet "How to turn it on" that opens a short steps sheet (L2-05).

### 6. Notes (every `.design.md` you touch)
- **Doors:** add a "Doors" line for every row type: what a tap does, and whether it pushes a page, opens a sheet or picks.
- **Accessibility:** add a short "Accessibility" table with control, role, name pattern and what it announces (L4-15).
- **Desktop:** don't draw it this round, but note anything you notice for the desktop round under "Desktop (next round)".

### Out of scope in round 8
- Moving the scrubber (RA-17 §4).
- High-contrast modes (RA-17 §6).
- Desktop layouts (later round).
- The tab bar and Home were settled after this standard was written: RA-18 and RA-19, drawn on kit-rules.
- Token changes to light gold, the danger ink, or `edge-2`: taken. Light gold and light `edge-2` are the app's values above (L10, A136, A137); the dark danger ink becomes `#ff8a80` and the light act fill darkens to hold 3:1 on sel when the app's token job lands them (O-9), and boards take it from `board-tokens`, never by hand.
