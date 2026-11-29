# Touch and iPhone audit of services/client/src

Tree: HEAD 3dd0a244, branch claude/app-polish-pass-ff45c8. `git status --porcelain` at session start showed 6 modified rating files (RatingInput.tsx, interactive.test.tsx, rating-input.test.tsx, rating.test.ts, rating.ts, useStarRatingInput.ts). RatingInput drag-to-rate is a known gap and is skipped.
Method: grep plus reading code ranges. Nothing was run, so no device was tested. "Unverified" means I read the code but the behaviour depends on a browser I could not run. All paths are under `services/client/src/`.
Line numbers are approximate to the nearest range read, because part of the reading predates a context compaction.

Format: severity | file:line | what breaks on which device | suggested fix

## Ranked findings

### High

1. high | components/app/BottomSheet.tsx:397 | The `touch-none-select` utility (globals.css:456-460: `-webkit-touch-callout:none; user-select:none`) sits on the whole sheet container. On iOS Safari, `-webkit-user-select:none` on an ancestor of an `<input>` or `<textarea>` makes the field unfocusable or uneditable in some iOS versions, and blocks text selection, caret placement and paste inside every sheet form. Sheets that hold forms: the drink-log, companion, tier-list and place forms. | Move the utility to the drag handle only. Or add `select-text` (`user-select:text`) on `input, textarea, [contenteditable]` inside the sheet. This is the most likely cause of "can't type in the sheet" reports.

2. high | app/globals.css (no `touch-action` rule anywhere; only the `@custom-variant dark` is defined) and app/layout.tsx:51-53 (viewport allows `userScalable` and `maximumScale: 5`) | There is no `touch-action: manipulation` on html, buttons or links. iOS Safari still applies double-tap-to-zoom on non-form elements. Rapid taps on stepper buttons, rating stars, RecapDeck tap zones and tab bar items zoom the page, and in the PWA this leaves the layout zoomed with no easy way back. | Add `html{touch-action:manipulation}` to globals.css. Keep pinch-zoom for accessibility. Do not set `userScalable:false`.

3. high | components/ui/button-variants.ts:42-51 | Size variants fall below the 44px rule (AGENTS.md "touch targets at least 44x44"): `sm` is h-9 (36px), `xs` and `icon-xs` are 24px, `icon-sm` is 36px, with no hit-area extension. Wherever these are used on touch they are mis-tapped on a phone, and 24px targets are very hard to hit. | Add a pseudo-element hit area (`after:absolute after:-inset-2.5`) to the small sizes, or raise them under `@media (pointer:coarse)`. Then grep the callers that use `size="sm|xs|icon-sm|icon-xs"` inside sheets and rows.

4. high | components/app/overlays/gestures.ts:~175-248 (`usePullToRefresh`), wired in components/app/AppShell.tsx:90-100 | Standalone-PWA only. A passive:false `touchmove` plus `preventDefault` is attached at the shell level. If the touch starts at scrollTop 0 on a screen that contains a horizontal carousel or slider (Scrubber, PourLevel, RecapDeck, tier-list drag), any downward component of the drag starts the refresh pull and cancels or fights the component's own drag. Needs a bail-out when the touch begins inside a gesture owner. | Skip the pull when the touch target is inside `[data-no-ptr]`, an input, a `touch-none` element or an open overlay. Test on the installed PWA. Unverified on device.

5. high | components/app/overlays/gestures.ts:62-151 (`useEdgeSwipeBack`) | Standalone-PWA only (a standalone PWA has no browser back swipe, so the app supplies one). It claims touches that start in the left edge zone and calls `preventDefault`. The Scrubber, carousel and horizontal list drags that begin near the left edge are hijacked into a "back" navigation, and on a page with unsaved form state back drops it with no confirm. | Exclude touches whose target is inside a horizontal-scroll or `touch-none` region. Consider requiring horizontal velocity and distance thresholds that are larger than the scrubber's. Unverified on device.

### Medium

6. med | components/drink-log/CompanionPicker.tsx:90; components/tier-list/TierListForm.tsx:212; components/capture/TypePicker.tsx:42 | Horizontal `overflow-x` scrollers. When they sit inside a vaul BottomSheet, a horizontal swipe can start the sheet's vertical drag (vaul drags from any non-scrollable region), and diagonal swipes dismiss the sheet. AGENTS.md says to add `data-vaul-no-drag` for this. | Add `data-vaul-no-drag` to each scroller container. Unverified because I did not confirm that each one is rendered inside a sheet.

7. med | components/map/places/PlaceDetailsDrawer.tsx:218-290 and 431-443 | A custom drawer with BOTH touch and mouse drag handlers (so a synthesized mouse event after touchend can double-fire). The handle has `py-3` (about 29px tall), below 44px, and its hover affordance only shows with `group-hover`. Height is derived from `window.innerHeight` at 130-160, which on iOS includes or excludes the URL bar depending on moment, so the sheet jumps when the toolbar collapses. Child scrollers stop propagation at 369-371 and 412-414, which is fine, but the drag has no `touch-action: none` on the handle, so the page can scroll while dragging. | Switch to pointer events with `setPointerCapture` and `touch-none` on the handle. Make the handle at least 44px tall. Use `dvh` or `visualViewport` for sizing.

8. med | components/tier-list/TierListView.tsx:280-295 and 553-563 | Drag handle is `w-9` (36px wide), below 44px. The dnd-kit setup registers Pointer, Touch and Keyboard sensors together. Pointer and Touch sensors both active on iOS can double-start a drag or leave an activation-delay conflict with scrolling. | Use PointerSensor with an activation `delay` and `tolerance` (or TouchSensor alone on touch), widen the handle to 44px, and keep `touch-none` on the handle only. Unverified on device.

9. med | app/~offline/page.tsx, app/global-error.tsx, components/shell/BoundaryError.tsx | PWA dead ends. In a standalone PWA there is no browser chrome, so an error or offline page without an in-app "Try again" and "Go home" control leaves the person stuck until they kill the app. I did not confirm each page's controls. | Check each page offers a Retry (reload) and a link to `/`. Unverified: confirm by reading those three files fully, or by loading `/~offline` in a standalone PWA.

10. med | components/recap/RecapDeck.tsx:~248-262 and 373-376 | The swipe is built on pointer events but has no `touch-action: pan-y` on the swiping element and no `pointercancel` handler. On iOS the browser claims the touch for scrolling mid-gesture and the deck never gets the up event, which leaves it in a half-dragged state. The tap zones also suffer from double-tap zoom (finding 2). | Add `touch-pan-y` on the deck, handle `pointercancel` as a release, and use `setPointerCapture`.

11. med | components/search/ClientSearchInterface.tsx:255 and 272; components/map/places/GooglePlaceSearch.tsx:141; components/brand/BrandPicker.tsx:205, 223, 250 | `onMouseDown={preventDefault}` is used to keep input focus when tapping a result. Touch browsers fire mouse events only after touchend, and on iOS `preventDefault` on `mousedown` does not reliably stop the blur. The input can blur and the keyboard dismiss before the click lands, so the first tap on a result is lost or the list closes. | Use `onPointerDown` with `preventDefault`, or select on `onPointerUp`/`onClick` and delay closing on blur. Unverified on device.

12. med | components/app/overlays/useHoldToPeek.ts, used in components/cellar/list/ListTile.tsx:82 and 154 | Peek exists only through press-and-hold. There is no tap or keyboard alternative for the same information, and a long press on iOS can also fire the system callout or context menu unless `-webkit-touch-callout:none` is set on the tile. | Confirm the peeked content is reachable by tapping through to the item. Add `touch-none-select` or the callout rule to the hold target.

### Low

13. low | components/map/places/PlaceDetailsContent.tsx:255-292 | `window.open(..., "_blank")` for directions and website, `window.open("tel:", "_self")` for call. All are called synchronously inside the click handler, so popup blocking does not apply. `handleShare` calls `navigator.share` straight from the click (iOS requires a user gesture) and falls back to the clipboard. Fine as written. In the standalone PWA `_blank` opens an in-app browser view, which is acceptable. | No change needed. Optionally prefer `<a href>` for tel and maps links.

14. low | components/app/overlays/ShareSheet.tsx:43 and 129 | `copyLink` awaits `clipboard.writeText` inside a click, which iOS allows; `navigator.share` is called directly from the select handler. `useCanShare` is SSR-safe. Fine. | No change needed.

15. low | components/capture/CaptureCamera.tsx:190-207 | The `<video>` has `playsInline`, which is what iOS needs for inline capture. Fine. | Not re-checked: permission-denied copy and the PWA camera prompt (unverified).

## Checked and fine (read, no defect found)

- Inputs, textarea and select have `font-size:max(16px,1em)` (globals.css ~490-497), so iOS focus-zoom does not trigger.
- Tap highlight is cleared on html (globals.css:480).
- Tailwind v4 `hover:` is wrapped in `@media (hover:hover)`, so there is no sticky hover on touch. A grep for `group-hover:opacity` and `opacity-0` found no hover-only reveal of controls.
- Root layout uses `h-dvh w-screen` with safe-area padding (app/layout.tsx:~113), and BottomSheet uses dvh (94dvh and 90dvh) plus safe-area padding at BottomSheet.tsx:398.
- Viewport has `viewportFit: cover` and allows pinch-zoom (app/layout.tsx:51-53).
- Scrubber (components/app/parts/Scrubber.tsx:126-141) and PourLevel (components/pour/PourLevel.tsx:180-217) use pointer events with touch handling that looks correct.
- MapDock (components/map/core/MapDock.tsx:~100-125) looked fine.
- No `window.prompt`, `confirm` or `alert` calls were found by grep.

## Not examined (unverified, worth a follow-up)

- Capture and add pages' back control in the PWA.
- Share and invite pages' navigation.
- RichTextEditor toolbar target sizes.
- `datetime-local` and date input width and appearance on iOS.
- Keyboard-with-fixed-element behaviour (ActionBar and sheets over the iOS keyboard); only the dvh sizing was confirmed.

## Coverage checklist

| Category | Status |
|---|---|
| Hover-only affordances | covered (none found) |
| Mouse-only handlers | covered (finding 11, 7) |
| Drag, sensors, touch-action, vaul no-drag | covered (findings 6, 7, 8, 10) |
| iOS font-size under 16px | covered (fine) |
| 100vh vs dvh | covered (fine, except finding 7) |
| Safe-area | covered (fine) |
| Keyboard with fixed elements | partly covered (not examined above) |
| Overscroll and pull-to-refresh | covered (finding 4) |
| Tap highlight, user-select | covered (finding 1; tap highlight fine) |
| inputmode and enterkeyhint | not covered |
| File and camera | partly covered (finding 15) |
| Date inputs | not covered |
| Sticky, backdrop-filter | not covered |
| Scroll lock | not covered |
| Double-tap zoom | covered (finding 2) |
| PWA back navigation | covered (findings 5, 9) |
| Viewport meta | covered (fine) |
| Touch targets under 44px | covered (findings 3, 7, 8) |
| Gestures with no tap alternative | covered (finding 12) |
| Keyboard-only or right-click-only actions | partly covered (no right-click-only action found by grep) |

Counts: 15 findings (5 high, 7 med, 3 low); of those, 2 are low "fine as written" notes (13, 14), plus 1 low (15). Categories: 12 covered or partly covered, 4 not covered, 3 partly.
