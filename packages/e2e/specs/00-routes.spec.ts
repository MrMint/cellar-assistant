import type { Page } from "@playwright/test";
import {
  bodyText,
  expect,
  expectRendered,
  settleNetwork,
  test,
  watch,
} from "../fixtures/test.ts";

/**
 * Every static route renders for a signed-in viewer.
 *
 * The cheapest defect net in the suite and the one that paid for itself
 * immediately: seven frontend groups were built in parallel against a schema
 * that moved under them, and a page that throws during render or fires an
 * invalid document fails here with no flow-specific setup at all.
 *
 * **Status codes are not enough and this spec is built around that.** A server
 * component that throws inside a streamed response still answers `200` — the
 * error surfaces later, as an uncaught error in the browser. `/recipes` is
 * exactly that shape. So each route is judged on five independent signals:
 *
 *   1. HTTP status,
 *   2. uncaught errors in the page,
 *   3. GraphQL responses carrying an `errors` array (which arrive as `200`),
 *   4. failed sub-requests,
 *   5. console errors and warnings, including unhandled promise rejections —
 *      the catch-all that notices what nothing else asserts on.
 *
 * Signal (5) used to be the Next dev overlay's issue count. That became
 * vacuous when the suite's default target became the containerized client:
 * a production build ships no `nextjs-portal`, so the probe returned 0
 * unconditionally and twenty-four route tests quietly stopped checking their
 * catch-all. The console stream is the production-observable replacement, and
 * it covers the case the overlay was there for — a diagnostic that is not a
 * thrown error, so signal (2) never sees it.
 */

/** Static routes only. Dynamic ones are covered by the flows that create rows. */
const ROUTES = [
  // X10: Home "Today".
  "/",
  "/cellars",
  "/cellars/add",
  "/add",
  // `/add/wine` is a legitimate 404: `itemTypeFromSegment` takes the plural
  // segment. Asserting the singular 404s guards the route contract itself.
  "/add/wines",
  "/search",
  "/favorites",
  "/want-to-try",
  "/map",
  "/map/create-place",
  "/recipes",
  "/recipes/ai-generator",
  // X15: New recipe — the choices, and the editor for Type.
  "/recipes/new",
  "/recipes/new?from=type",
  // X14: What can I make (G29) and the Bar pantry (D23).
  "/recipes/bar",
  "/recipes/bar/pantry",
  "/tier-lists",
  "/tier-lists/add",
  "/rankings",
  "/friends",
  "/users/edit",
];

/**
 * D7 removed the `/{type}s` index pages; `/{type}s/[id]` and its `edit` stay.
 * An old bookmark to one is an unmatched URL, which must render the in-shell
 * not-found (D24) — 404 status, the shared copy, and the tab bar still there.
 */
const REMOVED_TYPE_INDEXES = [
  "/wines",
  "/beers",
  "/spirits",
  "/coffees",
  "/sakes",
  "/teas",
];

/**
 * Collect GraphQL responses that carry an `errors` array.
 *
 * The proxy answers `200` for a document the API rejected, so this is the only
 * place a `GRAPHQL_VALIDATION_FAILED` or a resolver throw becomes visible to a
 * test. Nothing else in the stack turns it into a status code.
 */
function graphqlErrorsOn(page: Page): string[] {
  const errors: string[] = [];
  page.on("response", async (res) => {
    if (!res.url().includes("/api/graphql")) return;
    try {
      const body = await res.json();
      for (const entry of Array.isArray(body) ? body : [body]) {
        for (const err of entry?.errors ?? []) {
          errors.push(
            `${err.message}${err.path ? ` @ ${JSON.stringify(err.path)}` : ""}`,
          );
        }
      }
    } catch {
      /* not JSON — signal (4) covers it */
    }
  });
  return errors;
}

/**
 * How many issues the Next dev overlay has recorded for this page.
 *
 * **Only meaningful against `next dev`.** The suite's default target is the
 * containerized client, which runs `next start` in production mode, and a
 * production build ships no `nextjs-portal` at all — measured: zero
 * occurrences in the served HTML. So against the default this returns 0
 * unconditionally and the assertion built on it passes vacuously.
 *
 * It is kept rather than deleted because it still bites when someone points the
 * suite at a dev server with `E2E_BASE_URL`, and it costs one `evaluate`. But
 * it is no longer the fifth signal — `consoleIssues` below is, because that one
 * works in both modes.
 */
async function devOverlayIssues(page: Page): Promise<number> {
  return page.evaluate(() => {
    const root = document.querySelector("nextjs-portal")?.shadowRoot;
    if (!root) return 0;
    const badge = root.querySelector("[data-issues-count]");
    if (badge) return Number(badge.textContent?.trim() ?? "0") || 0;
    return root.querySelector(
      "[data-nextjs-dialog], nextjs-container-errors-header",
    )
      ? 1
      : 0;
  });
}

/**
 * L37 (40f): there is no brand index. `/brands` opens search with the Brands
 * section, keeping an old link's `?q=`.
 */
test("/brands redirects to search with Brands", async ({ primary }) => {
  await primary.goto("/brands?q=ale", { waitUntil: "domcontentloaded" });
  await expect(primary).toHaveURL(/\/search\?in=brands&q=ale$/);
});

for (const route of ROUTES) {
  test(`renders ${route}`, async ({ primary }) => {
    const noise = watch(primary);
    const gqlErrors = graphqlErrorsOn(primary);

    const response = await primary.goto(route, {
      waitUntil: "domcontentloaded",
    });

    // Client components fetch after hydration; give the first round trip a
    // chance to land before judging the page.
    await settleNetwork(primary);

    expect(response?.status(), `${route}: HTTP status`).toBeLessThan(400);

    // The authenticated layout redirects to /sign-in when the session did not
    // resolve. Landing there is a failure of this route, not of sign-in.
    expect(
      new URL(primary.url()).pathname,
      `${route}: bounced to sign-in`,
    ).not.toBe("/sign-in");

    expect(noise.pageErrors, `${route}: uncaught errors`).toEqual([]);
    expect(gqlErrors, `${route}: GraphQL errors`).toEqual([]);
    expect(
      noise.failedRequests.filter((r) => !r.includes("/_next/")),
      `${route}: failed sub-requests`,
    ).toEqual([]);

    // A page that renders its own error copy is not "working" either.
    //
    // "Failed to load" used to be in this list bare, and it made this test
    // fail on a page that was working perfectly: once E3 let a menu scan be
    // created for real, `/map/scans` listed one whose stored `processingError`
    // was the AI provider's own sentence — "Failed to load image or audio
    // file" — and a substring search over `bodyText` cannot tell the app's
    // error copy from an error the app is correctly *displaying*. So the
    // pattern now names the app's own boundary copy (`error.tsx`'s "Failed to
    // load cellar items", and the two generic shells), which is what this
    // signal was ever about. Data is not a page failure.
    const text = await bodyText(primary);
    expect(text, `${route}: rendered an error message`).not.toMatch(
      /Something went wrong|Unexpected error|Application error|Failed to load [a-z ]*(items|page|data)\b/i,
    );

    await expectRendered(primary, route);

    // Signal (5), the catch-all. This replaces the Next dev overlay's issue
    // count, which is vacuous against a production build (see
    // `devOverlayIssues`). `watch()` collects console errors and warnings plus
    // the unhandled rejections `fixtures/test.ts` forwards into the console,
    // already filtered through IGNORED — so this is the production-observable
    // equivalent of what the overlay used to notice: the diagnostics nothing
    // else asserts on. Signal (2) catches *thrown* errors; a React hydration
    // warning, a failed image, or a rejected promise is only visible here.
    expect(noise.console, `${route}: console errors/warnings`).toEqual([]);

    // Still asserted, but only informative against a dev server.
    expect(
      await devOverlayIssues(primary),
      `${route}: Next dev overlay issues (dev server only)`,
    ).toBe(0);
  });
}

for (const route of REMOVED_TYPE_INDEXES) {
  test(`${route} is gone, and says so inside the shell`, async ({
    primary,
  }) => {
    const res = await primary.goto(route);
    expect(res?.status()).toBe(404);
    await expect(
      primary.getByRole("heading", {
        name: "Can't open this page",
      }),
    ).toBeVisible();
    await expect(primary.getByRole("link", { name: "Go home" })).toBeVisible();
    // The shell, not a bare framework page: the tab bar's Cellars link is
    // still there. (The bar renders twice, one per breakpoint; only one is
    // visible.)
    await expect(
      primary.locator('a[href="/cellars"]:visible').first(),
    ).toBeVisible();
  });
}

/**
 * Signed-in pages that look a row up and find nothing (missing, or not the
 * viewer's to see — one answer, D24). Under Cache Components the static
 * shell's first byte fixes the status at 200, so these answer the shared
 * not-found page with a `noindex` tag rather than a 404 status (owner's call,
 * 2026-11-29: the instant shell for every signed-in route is worth more than
 * the status on a private page; the public share and invite links keep real
 * 404s through `src/proxy.ts`).
 */
const MISSING_ROWS = ["/cellars/00000000-0000-4000-8000-000000000000/items"];

for (const route of MISSING_ROWS) {
  test(`${route} is the shared not-found page, not indexed`, async ({
    primary,
  }) => {
    const res = await primary.goto(route);
    expect(res?.status()).toBeLessThan(500);
    await expect(
      primary.locator('meta[name="robots"][content*="noindex"]').first(),
    ).toBeAttached();
    await expect(
      primary.getByRole("heading", {
        name: "Can't open this page",
      }),
    ).toBeVisible();
  });
}

/**
 * A place that is gone (or not the viewer's to see) lands on the map with a
 * toast saying so (Places-Place `gone`, PLC-55), not the shared not-found
 * page: a place link's reader wants the map, and the link is replaced.
 */
test("a gone place's link lands on the map with a toast", async ({
  primary,
}) => {
  await primary.goto("/places/00000000-0000-4000-8000-000000000000");
  await expect(primary).toHaveURL(/\/map(\?|$)/);
  await expect(
    primary.getByText("That place isn’t on the map anymore"),
  ).toBeVisible();
});

test("an unknown item-type segment is a 404, not a broken wizard", async ({
  primary,
}) => {
  const res = await primary.goto("/add/wine");
  expect(res?.status()).toBe(404);
});

test("an anonymous viewer is redirected away from a protected route", async ({
  browser,
}) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/cellars");
  await expect(page).toHaveURL(/\/sign-in/);
  await ctx.close();
});
