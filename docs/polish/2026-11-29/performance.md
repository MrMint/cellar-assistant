# Client performance and transitions audit

Tree: `3dd0a244`, worktree app-polish-pass-ff45c8, clean at start. Static read only. Nothing was run or measured, so every "what the person feels" is inferred from code, not timed.
Paths are relative to `services/client/` unless they start with `src/`.

**Limits of this audit.**
- `node_modules` is not installed in this worktree. `node_modules/next/dist/docs/` does not exist here, so I could not check Next 16.4.6 APIs against the bundled docs. Every Next flag or API recommendation below is marked **unverified** and must be checked against the bundled docs before use.
- Installed versions are from `package.json`: next 16.4.6, react 19.3.1, urql 5.0.4, graphcache ^9.0.2, motion 14.14.0, maplibre-gl ^6.19.0, @dnd-kit/*, serwist ^9.6.

## What exists (checked)

- All 76 pages declare `export const dynamic = "force-dynamic"`: `rg "export const dynamic" src/app` gives 76, matching the 76 force-dynamic hits. The `(authenticated)` layout is force-dynamic too (`src/app/(authenticated)/layout.tsx:4`).
- Pages are server components that fetch with `apiServerQuery`. Client-side urql plus graphcache (`src/lib/api/urql-client.ts:99-125`) is only used for mutations and client-only queries. It has `ssrExchange`, but no persistence or offline exchange.
- Navigation is a server round trip every time. Warm graphcache does not help route changes, and the server client is a per-request `cacheExchange` with `cache: "no-store"` (`src/lib/api/urql-server-client.ts`).
- Transitions use React `<ViewTransition>` with typed `forward`, `back` and `tab` kinds (`src/components/app/RouteTransition.tsx:46-60`, `src/app/view-transitions.css`). Back and forward types go through `onRouterTransitionStart` (`src/components/app/traverse-transition.ts:1-40`). Pointerdown prefetch is in `src/components/app/prefetch.ts:62-80`. The title morph is `MorphTitle`.
- Only 14 `loading.tsx` files exist for 84 pages (`find src/app -name loading.tsx`). Details are in finding 1.
- The service worker is `NetworkOnly` for navigations (`src/lib/pwa/runtime-caching.ts:30-34`), with `navigationPreload: true` (`src/app/sw.ts`). Precache plus `defaultCache` covers static assets, sounds are CacheFirst and map tiles are SWR.
- Images: `next/image` is configured (`next.config.mjs` `imagesConfig`: webp only, `deviceSizes [400,500,828,1080]`, `minimumCacheTTL` 518400). Font is `next/font` Inter with `display: swap` (`src/app/layout.tsx:27-31`). That is fine.

## Findings (ranked by impact/effort)

Format: impact | effort | file:line | what the person feels | suggested change.

### 1. No `loading.tsx` on most detail and secondary routes
high | S | `src/app/(authenticated)/wines/[itemId]/page.tsx:9` (force-dynamic, no loading.tsx), and the same for `spirits|beers|coffees|teas|sakes/[itemId]`, `cellars/[cellarId]/page.tsx`, `cellars/[cellarId]/*/[itemId]`, `tier-lists/page.tsx`, `tier-lists/[tierListId]`, `favorites`, `brands`, `brands/[brandId]`, `want-to-try`, `needs-details`, `rankings`, `recap`, `friends`, `users`, `recipes/groups/*`, `add/[itemType]`, `map/scans*`, and all edit pages.
- Method: a script walked every dir with `page.tsx` and looked for a `loading.tsx` in itself or an ancestor. About 55 page dirs have none (list in the script output; it covers the item detail routes listed above).
- Felt: tap a bottle in any list, which is the most common navigation, and the old page stays frozen until the server round trip finishes. `ItemPage` awaits `ItemPageQuery` and then the follow-up pagination queries before it renders anything (`src/components/item/ItemPage.tsx:41-48`, `src/components/item/parts/load-item-page.ts:48-63`). The pointerdown prefetch comment itself says it only buys a shell where a `loading.tsx` exists (`src/components/app/prefetch.ts:9-12`).
- Change: add `loading.tsx` using `LoadingShell` plus `ShellBlocks` (`src/components/app/LoadingShell.tsx:30-70`) for the item detail group, cellar detail, tier-list detail, favorites, tier-lists index and brands. A shared `ItemLoading` for the five item routes covers about 15 page dirs. This is the largest gain for the least work.

### 2. Router cache never reuses dynamic pages, so Back and tab revisits always refetch
high | S | `next.config.mjs:242-258` (`experimental` has only `serverActions`; no `staleTimes`).
- Felt: moving between tabs, or Back to a list you just left, re-runs the server render every time. Combined with all pages being force-dynamic, the app never shows an already-fetched page instantly.
- Change (**unverified**, check the bundled docs for 16.4): set `experimental.staleTimes: { dynamic: 30, static: 180 }` or the 16.x equivalent. Keep `router.refresh()` after mutations (already done in many places, e.g. `src/components/cellar/list/rate.ts:94,141`). Check that stale lists after a mutation in another tab still refresh. Pull-to-refresh already calls `router.refresh()` (`src/components/app/AppShell.tsx:97`).

### 3. Rate and favourite from a list wait for the server before any visible change
high | S | `src/components/cellar/list/rate.ts:69-96` (`favourite`), `:100-143` (`rate`).
- Felt: the heart or rating only changes after the mutation, a `reread` network-only and a full `router.refresh()` RSC re-render of the page. On a phone that is a visible lag after the tick sound.
- Contrast: `useFavorite.ts:41` and `LoveButton` already use `useOptimisticToggle` (`src/hooks/useOptimisticToggle.ts:64-81`), so the pattern exists.
- Change: apply `useOptimisticToggle` or `useOptimistic` for `favourite`. For `rate`, set the score optimistically and drop the `reread` (graphcache already holds the review). Keep `router.refresh()` as a deferred background step, not part of the success path.

### 4. `router.refresh()` as the post-mutation strategy re-renders the whole route
high | M | about 40 call sites, e.g. `src/components/item/AddToCellarActions.tsx:216,255,310`, `src/components/home/ContinueShelf.tsx:191-195`, `src/components/tier-list/TierListViewPage.tsx:243,254,266,335`, `src/components/review/AddReview.tsx:58,82` (`useRefreshAfterWrite`), `src/components/item/YourBottles.tsx:134`.
- Felt: every write, such as add to cellar, finish bottle, review or tier-list edit, triggers a full dynamic server render of the page, with the item page's multi-query load. The UI waits on that before settling. Add-to-cellar does show a toast, and Undo is wired.
- Change: for the highest-traffic writes (add to cellar, review, open or finish bottle), update local state or the urql cache first, with `useOptimistic`, and refresh in a `startTransition` in the background. Splitting server pages so only the changed section re-streams (finding 5) makes each refresh cheaper.

### 5. Item detail and most pages block on one big query with no Suspense streaming
high | M | `src/components/item/ItemPage.tsx:41-48`, `src/components/item/parts/load-item-page.ts:48-63`.
- Only 7 of 84 pages use `Suspense`: Home, search, places, recipes index, map, cellars items, map scans (rg `Suspense`). Home is the good model (`src/app/(authenticated)/(home)/page.tsx:50-90`).
- `loadItemPageData` runs `Promise.all` for brands, cellars and addable cellars only after the first query resolves. These stay one query deep unless a connection has `hasNextPage`, but the hero cannot paint until all of it returns.
- Change: split the item page so the hero and facts render from the first query, and brands, cellars, friends, reviews and recipes stream in Suspense sections, copying the Home pattern. Pair with finding 1's `loading.tsx`.

### 6. The authenticated layout awaits the auth session before anything paints
medium | S | `src/app/(authenticated)/layout.tsx:30` (`await getServerUser()`) and `src/lib/api/auth-server.ts:83-89` (`getServerSession` is `cache()`d per request only).
- Felt: on a cold open or hard reload, which is every PWA launch, the document waits on a better-auth session fetch to the auth origin before the shell streams. The 60 s token cache covers only the JWT exchange (`token-cache.ts`), not `fetchSession`.
- Change: read the viewer (name and avatar) in a Suspense-wrapped component, or pass a promise to the shell. Keep the gate in the proxy (`src/proxy.ts` already gates on the cookie). Or cache `fetchSession` in `sharedTokenCache` the same way. The redirect on a missing session must stay.

### 7. Scroll position is lost on Back for most lists
medium | S | `src/utilities/hooks.ts:60-113` (`useScrollPositionRestore`) is used only in `src/components/cellar/Cellars.tsx:169` and `src/components/tier-list/TierListsPage.tsx:183`.
- Felt: the scroller is the inner `<main data-app-scroller>` (`src/components/app/AppShell.tsx:117-135`), not the window, so Next's built-in scroll restoration does not apply. Back from an item to Favorites, Search, Rankings, Recipes or the cellar items grid lands at the top and the person loses their place.
- Change: move the restore into the shell (key `scrollTop` by pathname plus search in `sessionStorage`, restore on traverse, which `onRouterTransitionStart` already identifies). Then delete the per-page hook. Related: `readScrollPositionData` stores one path only, so nested Back chains clobber each other.

### 8. Raw `<img>` for many photos with no placeholder, sizing or optimisation
medium | M | `src/components/search/sections/ResultRow.tsx:39`, `src/components/drink-log/YourLog.tsx:394`, `src/components/recipe/RecipeGroupCard.tsx:60`, `src/components/tier-list/lists/ListCard.tsx:96`, `src/components/brand/BrandCard.tsx:91`, `src/components/item/ItemBrands.tsx:67`, `src/components/item/ItemRecipes.tsx:80`, `src/components/recipe/RecipeDetails.tsx:200`.
- 26 `next/image` uses against about 25 raw `<img>`. Only 19 of 26 `<Image>` usages show a `sizes=` within 8 lines. Some raw `<img>` are intentional (`BrandCard.tsx:5` and `ItemBrands.tsx:88` explain why: arbitrary remote logo hosts). Recent commit `fac342e6` blurred item photos in from a stored placeholder, but the lists above do not.
- Felt: list thumbnails (search results, recipe cards) load full-size files with no blur-up and no lazy decoding on some (only `BrandCard`, `ListCard` and `SharedTierListView` set `loading="lazy"`).
- Change: for search, recipes and tier lists, route through the existing image component with a stored placeholder, or at least add `loading="lazy" decoding="async"` and fixed dimensions. Check `sizes` on the 7 `<Image>` usages that lack it.

### 9. Pull-to-refresh and gestures run through React state on the scroller
medium | S | `src/components/app/AppShell.tsx:121-133`: `style={pull.pull > 0 ? { transform: ... } : undefined}`; `usePullToRefresh` (`src/components/app/overlays/gestures.ts`).
- Transform only (good, no layout), but the value is React state set per touchmove, so the whole shell re-renders on every frame of the pull. The shell holds the `RouteTransition`, tab bar and side rail.
- Change: write the transform via a ref (`scrollerRef.current.style.transform`) and only set React state at release. **Unverified** as a measured cost; check in a profile before changing.

### 10. Whole `<main>` is the view-transition subject, plus a title morph
medium | M | `src/components/app/RouteTransition.tsx:46-60`, `src/components/app/AppShell.tsx:117` (`<RouteTransition><main …>`), `src/app/view-transitions.css`.
- Felt: the browser snapshots the full scroller (large for a long list) to slide old and new pages. On an iPhone this is a full-height composited bitmap each navigation. The transition only waits for the new route, so it hides rather than adds latency, but a slow server shows a frozen old page (finding 1).
- Not a defect in the animation itself: it animates transform and opacity only (`ca-route-slide`, `ca-route-fade-*`), which is correct. No non-transform animation was found in the route layer.
- Change: nothing urgent. Fix finding 1 so the new page's shell is ready when the transition starts. Check on a real iPhone, since iOS Safari view-transition support differs (**unverified**, no device run).

### 11. Maplibre is dynamic on the map route but statically imported by the tier-list insights
medium | S | `src/components/tier-list/insights/CountryHeatmap.tsx:3-6` (`import * as maplibregl from "maplibre-gl"` plus its CSS), vs `src/components/map/core/MapView.tsx:3,13` (`dynamic(() => import(...MapLibreRenderer))`, correct).
- Felt: if `CountryHeatmap` is reached from the tier-list route without `next/dynamic`, the tier-list bundle carries maplibre. I did not trace the import chain to the route, so this is **unverified**: confirm with the bundle analyzer or `rg CountryHeatmap`.
- Change: wrap `CountryHeatmap` in `next/dynamic` with `ssr: false`. Same check for `@dnd-kit` (`src/components/tier-list/TierListView.tsx:47-55`, imported statically through `TierListViewPage.tsx:70`): load the sortable parts only in edit mode.

### 12. `motion/react` imported in 29 files with no `LazyMotion`
low | M | `rg 'from "motion/react"' src` = 29 files, no `LazyMotion` or `m.` usage anywhere.
- Felt: the full motion `motion.*` component bundle is in the shared client chunk (`src/components/providers/AppClientProviders.tsx` imports `MotionConfig` at the root).
- Change: **unverified** gain. Switch to `LazyMotion` with `domAnimation` and `m.*`, only if the bundle analyzer shows motion in the first-load JS of `/`.

### 13. `recharts` is listed but unused
low | S | `package.json` (`"recharts": "3.11.1"`), `rg recharts src` returns nothing.
- Felt: no bundle effect if it is never imported. It is install and audit weight. Remove it.

### 14. Server pages re-read the viewer repeatedly
low | S | `src/app/(authenticated)/cellars/(list)/page.tsx:42-45` runs `ViewerQuery` plus three section queries in parallel. Each is a separate GraphQL POST; `me` is also inside `ItemPageQuery` (`src/components/item/fragments.ts:279`).
- Felt: slight extra work per navigation; parallel, so not a waterfall.
- Change: put `me` in the section query, or pass the viewer id from the layout via a cached accessor (the layout already has the session user id).

### 15. `AiJobWatcher` polls from the shell on every page
low | S | `src/components/home/AiJobWatcher.tsx:72` (`requestPolicy: "network-only"` poll) mounted in `src/components/shell/AppShell.tsx` for every authenticated route.
- Felt: a background request on a timer, and a `router.refresh()` when jobs settle on Home (`:89`). I did not read the interval, so the cost is **unverified**.
- Change: pause polling when the tab is hidden (`visibilitychange`) and back off when no jobs are running. Check the existing code for this first.

### 16. Service worker caches no pages or data
low | M | `src/lib/pwa/runtime-caching.ts:30-34` (`request.mode === "navigate"` is `NetworkOnly`; comment calls offline reading "phase 2").
- Felt: a cold PWA launch on a poor connection shows the offline page rather than the last-seen Home. Home is force-dynamic and per-viewer, so caching navigations is not trivial.
- Change: leave as a product decision. A cheap step is a stale-while-revalidate cache for `/_next/image` responses, if `defaultCache` does not already cover them (**unverified**, check `@serwist/turbopack/worker`'s `defaultCache`).

### 17. `transition-all` in shared UI primitives
low | S | `src/components/ui/tabs.tsx:52`, `src/components/ui/accordion.tsx:37`, `src/components/ui/progress.tsx:24`.
- Felt: `transition-all` animates every changed property, which can include layout properties (the progress bar's width). `MakeMode.tsx:344` animates `width` on a progress bar too (reduced-motion safe).
- These are vendored shadcn files, which AGENTS.md says not to edit in feature work, so raise it as a deliberate change only. The progress bar is the only real non-transform case I found.

## Things checked that are fine

- Long lists: `VirtualGrid` (`@tanstack/react-virtual`) is used by Favorites and `CollectionSection` (`src/components/common/VirtualGrid.tsx:211`).
- Optimistic toggles exist for favourites on the item page and `useWantToTry`/`LoveButton`.
- Tab bar links and cards use `Link`, so Next prefetches them, plus the pointerdown prefetch.
- Pending state: 48 `useTransition` / `startTransition` uses; `AddReview` uses a transition for submit (`src/components/review/AddReview.tsx:77`).
- Font and theme: Inter via `next/font`, theme script in `<head>` avoids a flash.
- No third-party scripts besides Vercel `Analytics` and `SpeedInsights` (`src/app/layout.tsx`).

## Not covered

- Real timings, bundle sizes, Lighthouse and iPhone behaviour: nothing was run.
- Next 16.4.6 docs and flags (`staleTimes`, partial prerendering, `cacheComponents`, `optimizePackageImports`, `viewTransition`): `node_modules` is absent, so all unverified. `next.config.mjs` currently sets only `serverActions.bodySizeLimit` and `reactStrictMode: false`.
- Import chain of `CountryHeatmap` and `TierListView` to their routes: not traced.
- Per-component re-render hot spots (context value identity, memoised lists): not profiled. I only read `AppShell`, `ApiUrqlProvider` (memoised client, fine) and `AppClientProviders`.

## Checklist

- [x] AGENTS.md "UI and styling" and "Next.js App Router" read
- [ ] services/client/AGENTS.md and bundled Next docs: docs not present in this worktree (no `node_modules`)
- [x] view-transitions.css, RouteTransition, transition-kind, traverse-transition, prefetch, useNavigate, LoadingShell
- [x] loading.tsx coverage (14 of 84 pages directly; about 55 page dirs without any ancestor boundary)
- [x] urql client and server client
- [x] mutations and optimistic updates (rate, favourite, add to cellar, review, open)
- [x] bundle: maplibre, dnd-kit, motion, recharts
- [x] images, fonts, service worker
- [x] next.config experimental flags (unverified against docs)
- [ ] re-render profiling and device timing: not done

Counts: 17 findings; 5 high, 5 medium, 7 low. Confirmed by code read: 1, 2 (config absence), 3, 4, 5, 6, 7, 8, 13, 14, 17. Unverified in part: 2 (flag name and semantics), 9, 10, 11, 12, 15, 16.
