# Primary flows

The jobs people open Cellar Assistant for, ranked by how often a person does them, so a QA "Walk" agent can test every flow a change touches, from each of its ways in.

This file was written by reading code, docs and e2e specs. **Nothing here was run.** Every claim cites a path; anything inferred is marked **(inferred)**, anything not confirmed is marked **unconfirmed** with how to confirm it.

| Field | Value |
| --- | --- |
| Tree | `git rev-parse --short HEAD` = `f6486535`; `git status --porcelain` = ` M .claude/skills/multi-agent-build/SKILL.md` (one unrelated modified file) |
| Node / load | Not measured: no run was made (code reading only). |
| Branch | `claude/qa-port` |
| Written | 2026-12-10 |
| Nav source | `services/client/src/components/app/nav.ts` |
| Not used as a source | `docs/product/ux-inventory-2026-10.md` is pre-redesign (says `/` redirects to `/search`, four-icon nav). Do not trust it for navigation. |

## Keeping it current

- A route, tab or sheet change: re-read `nav.ts` and the page file named in the flow, update "Ways in".
- A new e2e spec: update the coverage table at the end.
- The board manifest (`docs/design/boards/manifest.json`) and `docs/design/boards/AMENDMENTS.md` were empty at this tree (per `AGENTS.md` and `docs/design/2026-12/PLAN.md`), so no flow here is paired to a board step. Confirm with `cat docs/design/boards/manifest.json`.

## The shell, once, for every flow

- Phone (390x844): tab bar Home, Cellars, plus, Lists, Map. Me is the avatar at the top right of each tab root, opening `/me`. From `md` (900) up a SideRail replaces the tab bar, Me at its foot (`nav.ts`; `AGENTS.md` "UI and styling").
- Tabs also light these routes: Home lights `/search`, `/to-finish`, `/needs-details`, `/activity` (its root tap goes to `/search`); Cellars lights `/recipes`, `/makers`, `/brands`; Lists lights `/rankings`, `/top-rated`, `/favorites`, `/want-to-try`; Map lights `/places` (`nav.ts`).
- Desktop keys: G H, G C, G L, G M.
- `/discoveries` and `/map/scans` redirect to Home's inbox (X10) (`services/client/src/app/(authenticated)/` route list; e2e `09-menu-scan.spec.ts`).
- Removed on purpose: `/wines`, `/beers`, `/spirits`, `/coffees`, `/sakes`, `/teas` indexes render the in-shell not-found (404) (`packages/e2e/specs/00-routes.spec.ts`). `/tier-lists/add` redirects to `/tier-lists?new=1` (`app/(authenticated)/tier-lists/add/page.tsx`).

## Seeded users, fixtures and AI, once

- Accounts: `test@test.com` (id `760a436d-...`, name "Test") and `test2@test.com` (name "Test Two"), password `123456789` (`packages/e2e/fixtures/accounts.ts`). Per-worktree: `bun run dev:bootstrap` then `bun run dev:fixture <name>`; the shared lane (:3003) is what e2e uses (`AGENTS.md`).
- Fixtures (`services/actors/scripts/fixtures/README.md`): `first-run`, `demo`, `full` (default cast), `empty-cellar`, `ridge-sealed`, `ridge-empty`, `home-no-friends`, `friends-quiet`, `drafts-waiting`. Applying one replaces the worktree database, so sign in again. It never touches the shared lane. `bun run dev:fixture --list` prints names.
- `full` includes To finish drafts, a failed label read, a Hollow Oak failed scan and a Lakeside Tap House waiting scan, seven public lists by Lena and Theo, READY insights on "Every place I've been, ranked", and the recipes "Whiskey Sour" and "Rye Whiskey Highball" (for `/search?q=whiskey`). `CELLAR_FIXTURE_TODAY` pins the clock.
- AI seams (`services/actors/README.md` lines 13-27, `MODEL_SEAMS`): Embedder, InsightsGenerator, ItemDefaultsProvider (label read), ItemSuggestionsProvider ("Suggest details"), MenuExtractionProvider / MenuMatchVerifier, RecipePhotoExtractor, PlaceReviewer, FlavourTagSuggester, FlavourProfileActor, duplicate check, ImageEmbedder (photo search), TastePhraser, photo router `classifyCapturePhoto`.
- `AI_PROVIDER` unset: nothing is installed and each seam throws an error naming itself (`services/actors/src/lib/ai/config.ts` around line 446; README around line 53). Decision-only seams (`photo_decision`, `label_decision`, flavour profiles, photo router) additionally need `GOOGLE_AI_API_KEY` and answer `AI_UNCONFIGURED` without it. The duplicate check falls back to name closeness and throws nothing. Photo search answers `IMAGE_SEARCH_UNAVAILABLE` unless the provider is `vertex-ai`, `google-ai` or a llama-server. The per-worktree lane defaults `AI_PROVIDER` to `ollama` (`export_passthrough`), so "unset" there is not unset.
- Client side (`services/client/src/lib/ai/capabilities.ts`, schema `AiCapabilities` in `packages/schema/schema.graphql` ~line 270): `viewer.aiCapabilities` has `detailSuggestions`, `duplicateCheck`, `flavourProfiles`, `imageSearch`, `labelRead`, `menuScan` and the photo-router flag. A flag is false only when the provider genuinely cannot; until the answer arrives, or if it fails, features stay offered and the server refuses with a reason the outcome mapper (`lib/ai/outcome`) turns into words. So with AI off a Walk should expect an honest sentence, never a crash or a silent fallback.

## How to read a flow

| Line | Meaning |
| --- | --- |
| Job | What the person is trying to do, in their words. |
| Frequency | Rank by how often (inferred from the product shape, not from analytics; no usage data was read). |
| Ways in | Every route or control that starts the flow. |
| Path | Steps and what "done" looks like on screen. |
| Writes / Undo | What it changes, and how it is reversed. |
| AI | Seams touched, and behaviour with `AI_PROVIDER` unset. |
| Phone vs desk | Differences. |
| Needs | Account and fixture. |
| E2E | Spec(s), or "no e2e coverage". |

---

## F1. Sign in, stay in, sign out

**Job:** "Let me in and take me back to what I was doing."
**Frequency:** every session.

- **Ways in:** `/sign-in` (any unauthenticated request to an `(authenticated)` page is expected to land here, with a `returnTo`; **inferred** from `app/sign-in/page.tsx` redirecting a signed-in viewer to `returnTo` via `sanitizeReturnTo`); `/sign-up`; a friend invite link `/invite/[token]` (signed-out sees the invite, then signs in and returns, see F11); a share page "Sign in" door (m06-share).
- **Path:** the password form (`components/auth/SignInApiClient.tsx`; mode from `readPasswordMode()`), plus social buttons (`SocialButtons.tsx`). Done: lands on `/` (Home) or the sanitised `returnTo`. Sign out is on the Me hub (`components/user/MeHub.tsx`).
- **Writes / Undo:** a better-auth session cookie. Undo: sign out. Sign-up creates an account (do not do this against the shared lane; the two seeded accounts are the shared resource).
- **AI:** none.
- **Phone vs desk:** same form. Desktop shows the SideRail after sign-in.
- **Needs:** `test@test.com` / `123456789`. `first-run` fixture for a brand-new account (empty Home, "Start with one item").
- **E2E:** `01-sign-in.spec.ts`; `00-preflight.spec.ts`; `mobile/m06-shell-first-run` (brand-new account). Sign-up and the sign-out button: **no e2e coverage found** (grep for `sign-up` in specs found only `00-routes`'s mention; unconfirmed beyond that, confirm with `grep -rn "sign-out\|Sign out" packages/e2e/specs`).

## F2. Find something (search)

**Job:** "Where is that bottle / that place / that recipe?"
**Frequency:** several times a day.

- **Ways in:** Home search field (`/`, with Scan and Photo buttons); Home tab root tap goes to `/search`; `/search?q=<text>`; `/search?barcode=<code>`; `/search?image=<fileId>`; `/search?in=<section>`; desktop shell header search; Home `home-drop` (drag a photo onto the window adds, it does not search, see F3).
- **Path:** text search is universal search (X12): sections for your bottles, items, places, recipes, people and brands, three rows each with "See all" (`?in=`) (`app/(authenticated)/search/page.tsx` header). Recent (last things you opened from a search, with Clear) shows with an empty field. Barcode and photo search upload or look up and show server results (`ServerBarcodeResults`, `ServerImageResults`); an expired `?image=` shows `ExpiredImageSearch`. Done: result rows, each opening its page.
- **Writes / Undo:** only the Recent list (Clear). No destructive write.
- **AI:** semantic search needs the Embedder; photo search needs the ImageEmbedder (`imageSearch` capability; hidden when known unavailable). Unset: text search is expected to still return keyword matches **(inferred, unconfirmed: confirm by running `/search?q=whiskey` with `AI_PROVIDER` unset)**; photo search answers `IMAGE_SEARCH_UNAVAILABLE`.
- **Phone vs desk:** the page keeps the tab bar on phone (FR-2); no Close button, its h1 is screen-reader only (F-103).
- **Needs:** `full` fixture (`/search?q=whiskey` returns the two recipes).
- **E2E:** `05-search.spec.ts` (semantic search, Home collection line, debounce, barcode, expired `?image=`); `14-image-search.spec.ts`; `mobile/m01` (search focus), `m12-universal-search`.

## F3. Add a bottle by snapping a label

**Job:** "I just bought this; get it into my cellar without typing."
**Frequency:** several times a week.

- **Ways in:**
  - plus tab (phone) or the shell Add control (desk) opening `/add`.
  - `/add?mode=bottle|menu|recipe`, `?type=`, `?draft=`, `?photo=`, `?place=`, `?back=1`, `?retry=`, `?replaces=`, `?cellar=` (`components/capture/CaptureSurface.tsx`).
  - Pinned cellar: `/cellars/[id]/{type}s/add` and `/cellars/[id]/items/add`; `/cellars/add` is create-a-cellar, not this.
  - `/add/[itemType]` (plural segment, `/add/wines`; the singular 404s on purpose, `00-routes`), `/add/import`, `/add/unavailable`.
  - Home Scan and Photo buttons; Home drag-drop of a photo (`home-drop`); To finish rows resuming a draft (F13).
- **Path:** camera opens on `/add`; mode row Bottle, Menu, Recipe (last mode remembered). A photo is uploaded by presigned PUT, the label is read, a draft is created. If the type is not clear, KindSheet asks "Which one?". Done: SuccessSheet "+1 bottle" with Snap another, Open it now, and Undo.
- **Writes / Undo:** creates an item (and a bottle in the chosen cellar) plus an uploaded image. Undo on SuccessSheet removes the bottle only (the catalog item stays, **inferred** from the sheet's copy; confirm in `m06-capture`). A failed read leaves a To finish row (F13).
- **AI:** ItemDefaultsProvider (label read), the photo router `classifyCapturePhoto` (below 0.9 confidence returns null and the client asks via KindSheet), duplicate check ("Is this already in your cellar?"), FlavourProfiles. Unset: `labelRead` goes false only if known; the label read otherwise fails with an honest reason and the photo is kept as a draft to finish by hand (`04b-onboard-camera` "honest read"). The duplicate check falls back to name closeness.
- **Phone vs desk:** below `md` `/add` is the full-screen camera (`PhoneOnly`); from `md` up a cold `/add` is the Add dialog over the page behind it (L22) and must not start the camera; `/add` carrying work (draft, retake, retry, photo) draws the capture surface at any width. Desk uses `WebcamCapture` or file choose.
- **Needs:** `empty-cellar` or `full`; `test@test.com`; a fake camera (the e2e config provides one).
- **E2E:** `04-onboard-item`, `04b-onboard-camera`, `13-bottle-camera`, `12-item-images`; mobile `m02` (camera fallback), `m06-capture`, `m07-global-capture`. Desktop Add dialog and `/add/import`: **no e2e coverage found (unconfirmed; grep `add/import` in specs).**

## F4. Pour, check in, rate, note a drink

**Job:** "I'm drinking this now; log it, give it stars, remember what I thought."
**Frequency:** several times a week.

- **Ways in:** an item page `/wines/[itemId]` (and `/beers`, `/spirits`, `/coffees`, `/sakes`, `/teas`); a bottle URL (same page with a bottle selected); Home "Open" rail; Cellars bottle cards; search results; Success sheet "Open it now"; menu lines "I'm having this" (F7).
- **Path:** one item page for all six types (`components/item/ItemPage.tsx`, `ItemActions.tsx`). Log a drink sheet (`components/drink-log/LogDrinkSheet.tsx`: stars, note with optional AI draft field, companions, place, photo, date). Pour sheet (`components/pour/PourSheet.tsx`: opens the bottle, logs, and sets the level). Taste header shows Your rating, Friends and Everyone averages (`components/item/TasteHeader.tsx`); reviews list (`ItemReviews.tsx`). Done: a toast with Undo, a new row under "Your log", bottle level updated.
- **Writes / Undo:** a drink log entry, a review (`AddItemReview`/`UpdateItemReview`), a bottle level change, possibly an opened state. Undo toast removes the log entry (`DeleteDrinkLog`); the log outlives its bottle (`11-items`). A stale Undo is handled (`m06-retries-and-stale-undo`).
- **AI:** note draft field (`AIDraftField`) uses a model; FlavourTagSuggester and flavour profile on the item page. Unset: the draft button errors with a sentence; the log itself still saves.
- **Phone vs desk:** sheets are BottomSheets on phone and Dialogs from `md` (`ResponsiveDialog`).
- **Needs:** `full` (bottles with friends who rated); `test2@test.com` for the Friends average.
- **E2E:** `11-items` (Pour, log outlives bottle), `15-drink-log`; mobile `m06-drink-log`, `m07-pour`, `m07-item-page`, `m06-retries-and-stale-undo`.

## F5. Browse the cellar, open a bottle

**Job:** "What do I have, and what should I open soon?"
**Frequency:** several times a week.

- **Ways in:** Cellars tab `/cellars` (index); `/cellars/[cellarId]` (cellar home), `/cellars/[cellarId]/items`; `/cellars/drink-soon`; Home Open and Near rails; Lists pinned rows.
- **Path:** index of cellar cards, a cellar's items grid with filter/arrange/jump sheets (`components/cellar/list/*`, `CellarItemsFilter`), bottle cards (`BottleCard`) opening the item page (F4). Done: the grid renders with counts; filter chips narrow it; "search elsewhere" offers a wider search when a cellar search finds nothing (`CellarSearchElsewhere`).
- **Writes / Undo:** none in browsing. Create/edit a cellar (name, privacy, co-owners) is F12.
- **AI:** none (a semantic filter may use the Embedder, **inferred**).
- **Phone vs desk:** grid columns change at breakpoints; virtualised list on phone **(inferred from `virtualTotal.ts`)**.
- **Needs:** `full`, or `empty-cellar` / `ridge-sealed` / `ridge-empty` for empty and sealed shelves.
- **E2E:** `02-cellars`, `03-friends` (`/cellars` index); mobile `m06-bottle-cards`, `m07-cellar-home`, `m06-loading-shells`.

## F6. Tier lists: view, reorder, place an entry

**Job:** "Rank my favourites and move things up or down."
**Frequency:** weekly.

- **Ways in:** Lists tab `/tier-lists`; `/tier-lists/[id]`; New list sheet `/tier-lists?new=1` (also `/tier-lists/add`); `/rankings`; `/top-rated`; Home chips; the item page "Add to a list" (bar ⋯ menu); public `/share/tier-lists/[tierListId]`.
- **Path:** the list is read-only until Edit order. Dock: Add entry, Move up/down, Move to band, Done (`components/tier-list/TierListViewPage.tsx` header). A new entry lands in the band set by its own rating. "Compare to place it" is pairwise (`m11-pairwise`). Insights tab; Show on map. Done: order persisted, band headers show the rank.
- **Writes / Undo:** `ReorderBand`, add/remove entry; the toast Undo steps the server-side `TierList.editHistory` (`UndoTierListEdit`); desk has cmd-Z redo. Sharing sets visibility (Only me / Friends / Everyone).
- **AI:** InsightsGenerator (Insights tab). Unset: insights show an error state; ordering is unaffected.
- **Phone vs desk:** phone uses Move up/down and Move to band (no drag); desk adds drag between bands (`07-tier-lists`), cmd-Z.
- **Needs:** `full` (seven public lists by Lena and Theo; READY insights on "Every place I've been, ranked").
- **E2E:** `07-tier-lists` (create, add entries, drag between bands, stranger cannot read private, Top rated scopes, Yours vs Discover); mobile `m06-tier-list-arrange`, `m06-tier-list-without-typing`, `m11-pairwise`, `m06-share`.

## F7. Scan a menu at a restaurant

**Job:** "I'm at a bar; tell me what on this menu I'd like or have."
**Frequency:** a few times a month.

- **Ways in:** plus then Menu mode (the "At ...?" menu from anywhere, `m07-global-capture`); a place page `/places/[placeId]` "Scan a menu" sheet (Take a photo / Choose a photo, `components/map/scanning/MenuScanner.tsx`); Home "You're at" card; `/map/scans/[scanId]` and Home's inbox for the result.
- **Path:** presigned upload, `createMenuScan` with `placeHint`, polled status, "Menu read" with a View door to `/map/scans/[scanId]`. Menu lines screen: "I'm having this" (logs a drink, F4), Not this + Undo, an unmatched line becomes a draft (`components/menu-lines`).
- **Writes / Undo:** a scan row, menu lines, matches; "I'm having this" writes a log; Not this has an Undo toast. Failed and waiting scans surface in Home's inbox and To finish (F13).
- **AI:** MenuExtractionProvider, MenuMatchVerifier (`menuScan` capability). Unset: the scan fails with a reason; the fixture's Hollow Oak failed scan is the shape to expect.
- **Phone vs desk:** camera on phone; file choose on desk.
- **Needs:** `full` (Hollow Oak failed scan, Lakeside Tap House waiting scan).
- **E2E:** `09-menu-scan`; mobile `m07-menu-lines`, `m07-global-capture`, `m06-place-under-review`.

## F8. Places and the map

**Job:** "Where have I drunk this, and what is near me?"
**Frequency:** weekly.

- **Ways in:** Map tab `/map`; `/places/[placeId]` (and `/edit`); `/map/create-place`; Home Near; the "At ...?" menu; a tier list's Show on map.
- **Path:** map canvas with panel/pins on desk (`MapDeskProvider`), a place page, create place (D28: a new place is under review before others see it, `m06-place-under-review`). Geolocation cached in a cookie (`getGeolocationFromCookie`).
- **Writes / Undo:** creates or edits a place (daily cap of 25 places per user per day on the shared account, per `AGENTS.md`; the e2e creates a place per run and cleans up nothing).
- **AI:** PlaceReviewer. Unset: the review fails honestly and the place stays under review **(inferred)**.
- **Phone vs desk:** attribution and sheets differ (`m04` map attribution); desk has a side pane.
- **Needs:** `full`; location permission, or a cached geolocation cookie.
- **E2E:** `06-map-places`; mobile `m04`, `m06-place-under-review`, `m15-seen-at`.

## F9. Lists you keep: want to try, favourites, top rated

**Job:** "Remember what I want to try and show me my best."
**Frequency:** weekly.

- **Ways in:** Lists tab pinned rows; `/want-to-try`, `/favorites`, `/top-rated`; Home chips; a heart or Want to try control on any item page.
- **Path:** toggle heart or Want to try on an item (F4 page); open the list; rows open the item. Done: the item appears or disappears in the list.
- **Writes / Undo:** toggles; reversible by toggling again, plus an Undo toast where one shows **(inferred; confirm in `15-want-to-try`)**.
- **AI:** none.
- **Needs:** `full`.
- **E2E:** `15-want-to-try`, `00-routes` (`/favorites`, `/want-to-try`); mobile `m06-want-to-try`.

## F10. Recipes: browse, make, create

**Job:** "What can I make with what I have, and walk me through it."
**Frequency:** weekly.

- **Ways in:** Cellars tab lights `/recipes`; `/recipes/[id]`; `/recipes/[id]/make`; `/recipes/bar` (What can I make) and `/recipes/bar/pantry`; `/recipes/new` (`?from=photo|paste|type`); `/recipes/ai-generator`; `/recipes/groups/[id]` and `/versions`; plus tab Recipe mode; public `/share/recipes/[recipeId]`.
- **Path:** recipe page, Make mode (`components/make/MakePage.tsx`) then Made it. The Bar shows recipe availability from the pantry. The composer creates a recipe private-first (`m06-recipe-editor`).
- **Writes / Undo:** a recipe, votes, versions, a made-it log (Undo toast, `m10-make`), pantry items.
- **AI:** RecipePhotoExtractor (From photo), the AI generator. Unset: both error with a reason; Type and Paste work.
- **Needs:** `full` (Whiskey Sour, Rye Whiskey Highball).
- **E2E:** `08-recipes`; `00-routes` (`/recipes`, `/recipes/new`, `/recipes/bar`, `/recipes/bar/pantry`, `/recipes/ai-generator`); mobile `m06-bar`, `m06-recipe-editor`, `m10-make`.

## F11. Friends, invites and sharing

**Job:** "Add my friend, see what they drink, send them a list."
**Frequency:** a few times a month.

- **Ways in:** Me hub then Friends `/friends`; `/users` and `/users/[userId]` (and `/compare`); Home activity `/activity`; invite link `/invite/[token]` (and `/invite/unavailable`); list share sheet (`components/share/ListShareSheet`); public `/share/items/[segment]/[itemId]`, `/share/recipes/[recipeId]`, `/share/tier-lists/[tierListId]`, `/share/unavailable`.
- **Path:** request, accept, see their cellars subject to the visibility rule; open an invite while signed out, sign in, return to accept (`m06-share`); `/invite/[token]` does a blocking read so a reset or unknown link is a real 404 (`app/invite/[token]/page.tsx`).
- **Writes / Undo:** friend requests and accepts; invite links; list visibility. Un-friend and reset-link: **unconfirmed** (read `components/friend/Friends.tsx`).
- **AI:** none.
- **Needs:** both seeded accounts; `friends-quiet`, `home-no-friends` for empty states.
- **E2E:** `03-friends`; `00-routes` (`/friends`); mobile `m06-share`; `m21-axe`. `/users/[userId]/compare` and the activity feed: **no e2e coverage found (unconfirmed)**.

## F12. Create and edit a cellar

**Job:** "Set up a cellar, decide who can see it."
**Frequency:** rare after first run.

- **Ways in:** Cellars tab then add; `/cellars/add`; `/cellars/[cellarId]/edit`; first-run Home "Start with one item".
- **Path:** form for name, privacy (default is in Settings, F14), co-owners (`CoOwnerPicker`). Done: lands on the new cellar's page, with the empty shelf (`EmptyShelf`).
- **Writes / Undo:** a cellar row; delete (ConfirmSheet) **(inferred)**.
- **AI:** none.
- **Needs:** any account; `empty-cellar`.
- **E2E:** `02-cellars` (create, privacy, empty page); `00-routes` (`/cellars/add`).

## F13. Finish what is waiting (To finish)

**Job:** "I snapped it quickly; now fill in what's missing."
**Frequency:** weekly, after F3 or F7.

- **Ways in:** Home "To finish" row (only when something waits); `/to-finish` (`?cellar=<id>` narrows); `/needs-details` redirects to it; a cellar's `ToFinishRow`.
- **Path:** drafts and failed label reads, newest first, each with its reason; open a draft to finish in the capture surface (`?draft=`), retry a failed read (`?retry=`), replace (`?replaces=`). Pending menu matches list beside the drafts on the all-cellars view (L73).
- **Writes / Undo:** finishing converts a draft to an item/bottle (F3 SuccessSheet Undo); discard asks confirmation **(inferred)**.
- **AI:** retry uses the label read; "Suggest details" uses ItemSuggestionsProvider. Unset: the retry fails with the same honest reason.
- **Needs:** `drafts-waiting` or `full`.
- **E2E:** mobile `m22-needs-details`; `04b-onboard-camera`. Desktop: none found.

## F14. Me, settings, taste

**Job:** "Change how it looks and behaves, see my taste and recap."
**Frequency:** occasional.

- **Ways in:** avatar top right of each tab root (phone) or the SideRail foot (desk) to `/me`; the Me hub gear to `/me/settings`; `/me/stamps`; `/taste-profile`; `/recap`; `/users/edit` (Edit profile); Install the app row.
- **Path:** Me hub (`components/user/MeHub.tsx`): stat strip, Friends, taste, Account, Sign out. Settings (`components/user/SettingsView.tsx`): appearance Dark / Light / Phone (desk label "System"), units Kilometers / Miles, haptics On/Off, sounds, default cellar privacy. Done: the theme flips at once (`data-theme` on `<html>`).
- **Writes / Undo:** local preference (theme, feedback) and profile settings; reversible by choosing the other option.
- **AI:** TastePhraser (taste profile wording), FlavourProfiles (flavour lean). Unset: the taste page shows numbers without the phrased line **(inferred)**.
- **Phone vs desk:** the Me entry point differs (avatar vs rail); haptics apply to phones only.
- **Needs:** `full` for a populated taste profile and recap.
- **E2E:** `00-routes` (`/users/edit`); mobile `m06-me-hub`, `m13-taste`, `m14-recap`, `m03` nav labels. Settings page controls and `/me/stamps`: **no e2e coverage found (unconfirmed; grep `settings` returned no spec hits)**.

---

## Coverage table (flow x e2e spec)

Specs under `packages/e2e/specs/` (desk, 00-15) and `packages/e2e/specs/mobile/` (m01-m22, 390x844 unless noted). Source: filename and header reads, not runs.

| Flow | Desk spec | Mobile spec |
| --- | --- | --- |
| F1 Sign in | 00-preflight, 01-sign-in | m06-shell-first-run |
| F2 Find | 05-search, 14-image-search | m01, m12-universal-search |
| F3 Add a bottle | 04-onboard-item, 04b-onboard-camera, 12-item-images, 13-bottle-camera | m02, m06-capture, m07-global-capture |
| F4 Pour / log / rate | 11-items, 15-drink-log | m06-drink-log, m07-pour, m07-item-page, m06-retries-and-stale-undo |
| F5 Browse cellar | 02-cellars, 03-friends | m06-bottle-cards, m07-cellar-home, m06-loading-shells |
| F6 Tier lists | 07-tier-lists | m06-tier-list-arrange, m06-tier-list-without-typing, m11-pairwise |
| F7 Menu scan | 09-menu-scan | m07-menu-lines, m07-global-capture |
| F8 Places / map | 06-map-places | m04, m06-place-under-review, m15-seen-at |
| F9 Want to try, favourites | 15-want-to-try | m06-want-to-try |
| F10 Recipes | 08-recipes | m06-bar, m06-recipe-editor, m10-make |
| F11 Friends, share | 03-friends | m06-share |
| F12 Cellar create | 02-cellars | none |
| F13 To finish | (04b partly) | m22-needs-details |
| F14 Me, settings | 00-routes (`/users/edit` only) | m06-me-hub, m13-taste, m14-recap |

Cross-cutting: `00-routes` (every static route renders), `10-graphcache`, `15-catalog-correction` and mobile `m06-catalog-correction` (Edit details, NV wine, maker row, AI helpers offered only where they can work), `m03`, `m05`, `m08`, `m09`, `m21-axe`, `visual/`.

## Flows or paths with no e2e coverage found

All of these are **unconfirmed absences**: confirm each with `grep -rln "<term>" packages/e2e/specs`.

- F1: sign-up, sign-out.
- F3: the desktop Add dialog, `/add/import`.
- F11: `/users/[userId]/compare`, the activity feed `/activity`, invite reset.
- F12: no mobile coverage.
- F13: desktop To finish.
- F14: Settings page controls (theme, units, haptics, privacy default), `/me/stamps`.
- Not given a flow: `/makers`, `/brands` pages, `/kit`, `/~offline`, Home drag-drop `home-drop`, the recap and taste profile beyond the mobile specs.

## Findings for the lead to rule on

1. `docs/product/ux-inventory-2026-10.md` is stale against the redesigned nav; this file does not use it. Decide whether to mark it archived.
2. With `AI_PROVIDER` unset, text search keeps working only if keyword fallback exists; this was not confirmed (F2). A Walk should check it.
3. Fourteen flows are listed; eight have no mobile or no desk spec for at least one path (list above).
4. The shared-lane Walk cannot sign up or exercise place creation freely (25/day cap; two shared accounts); decide which flows run only on a per-worktree lane with a fixture.
5. The design board manifest and AMENDMENTS were empty at this tree, so no flow is paired to a board step.

## Checklist

| Item | Status |
| --- | --- |
| F1 Sign in | covered |
| F2 Find | covered |
| F3 Add a bottle | covered |
| F4 Pour, log, rate | covered |
| F5 Browse cellar | covered |
| F6 Tier lists | covered |
| F7 Menu scan | covered |
| F8 Places, map | covered |
| F9 Want to try, favourites | covered |
| F10 Recipes | covered |
| F11 Friends, share | covered, friend component internals not read |
| F12 Cellar create | covered |
| F13 To finish | covered |
| F14 Me, settings | covered, `/recap` and `/taste-profile` links from Me **unconfirmed** |
| Coverage table | done |
| No-coverage list | done |

Counts: 14 flows written, 14 covered (2 with noted unconfirmed parts); 0 run; unconfirmed items marked inline: about 14.
