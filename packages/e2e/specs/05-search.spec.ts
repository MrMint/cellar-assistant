import { BASE_URL } from "../fixtures/accounts.ts";
import {
  aiCapabilities,
  createCellar,
  deleteCellars,
  ensureFriends,
  ensureNotFriends,
  friendIds,
  unique,
} from "../fixtures/data.ts";
import { deletePlace, insertPlace } from "../fixtures/db.ts";
import {
  bodyText,
  expect,
  headerSearchBox,
  searchBox,
  settleNetwork,
  test,
  visibleOnly,
  watch,
} from "../fixtures/test.ts";

/**
 * Semantic search, through the page and through the API — the page being the
 * restored production `/search` (UI parity wave 9).
 *
 * X1 wired Ollama as the local embedding provider, so this is a real
 * end-to-end path: text → `EmbeddingActor` → `halfvec(768)` → `item_vectors`.
 * When Ollama is not running the whole thing fails with *"no embedding provider
 * wired"*, and this spec says so in those words rather than reporting search as
 * broken — the two need different people.
 */

/** Is an embedding provider actually reachable right now? */
async function embeddingsAvailable(api: {
  raw: (q: string, v?: Record<string, unknown>) => Promise<any>;
}): Promise<{ ok: boolean; why: string }> {
  const data = await api.raw(
    `query { itemSearch(text: "a probe", limit: 1, first: 1) {
       __typename
       ... on ItemSearchConnection { edges { node { distance } } }
       ... on ActorError { code message }
     } }`,
  );
  // A7e made `itemSearch` a result union, so the embedding failure this probe
  // is looking for arrives as a member in `data` — reading `errors` alone
  // would report the provider as available and the skip would stop working.
  const message =
    data.errors?.[0]?.message ?? data.data?.itemSearch?.message ?? "";
  if (/embedding provider|no embedding|ollama|AI_PROVIDER/i.test(message)) {
    return { ok: false, why: message };
  }
  return { ok: message === "" && data.errors === undefined, why: message };
}

test("semantic item search returns ranked results", async ({ api }) => {
  const probe = await embeddingsAvailable(api);
  test.skip(
    !probe.ok && /embedding provider|ollama|AI_PROVIDER/i.test(probe.why),
    `no embedding provider is wired — start Ollama (\`ollama serve\`, \`ollama pull nomic-embed-text\`). Server said: ${probe.why}`,
  );
  // The embedding budget is per account and per hour, and every agent's runs
  // share test@test.com: a spent cap is the machine's state, not a defect in
  // search. The page test below still asserts the page *says* so.
  test.skip(
    !probe.ok && /per-user cap reached|BUDGET_EXCEEDED/i.test(probe.why),
    `the shared test account's embedding budget is spent for this hour. Server said: ${probe.why}`,
  );

  const data = await api.raw(
    `query { itemSearch(text: "a bold red wine", limit: 10, first: 10) {
       __typename
       ... on ItemSearchConnection {
         edges { node { distance item { __typename id name } } }
       }
       ... on ActorError { code message }
     } }`,
  );
  expect(data.errors, JSON.stringify(data.errors)).toBeUndefined();
  expect(
    data.data.itemSearch.__typename,
    JSON.stringify(data.data.itemSearch),
  ).toBe("ItemSearchConnection");

  const edges = data.data.itemSearch.edges;
  // With no answer from the embedding provider the server matches names only,
  // and no item is named "a bold red wine".
  test.skip(
    edges.length === 0,
    "nothing was ranked: either the embedding provider didn't answer, so the server matched names only, or no item has a vector. To run this, start Ollama (`ollama serve`, `ollama pull nomic-embed-text`) and seed items.",
  );

  // `distance` is a **cosine distance**, 0-2, lower is closer — so ranked means
  // monotonically non-*decreasing*. An unranked list is a defect even when
  // every row in it is relevant.
  const distances = edges.map((e: any) => e.node.distance);
  expect(
    [...distances].sort((a, b) => a - b),
    "itemSearch results are not ordered by distance",
  ).toEqual(distances);
});

/**
 * The restored box: no visible label (an `aria-label` since N01), no submit
 * button, an animated placeholder.
 */

test("the search page on a desktop: the field, Photo, no Scan — and no quick-link chips (X01, X10)", async ({
  api,
  primary,
}) => {
  // `82450ad1:src/app/(authenticated)/search/page.tsx`. Scan and Photo (G32,
  // restored — 14-image-search drives it); no tabs, no Brands/Recipes chips:
  // the old page had none of them.
  //
  // Photo is offered only where the stack can search by image or read a
  // label (N07/D25: hide, don't refuse; L13), so ask rather than assume. With
  // both off the button must be *absent*, not merely refused when tapped.
  const { imageSearch, labelRead } = await aiCapabilities(api);
  const noise = watch(primary);
  await primary.goto("/search");
  // Recipes-Search-desktop: the page keeps its "Search" heading for a
  // screen reader; Close is the phone sheet's (m01), and the desktop has the
  // sidebar instead. The greeting is Home's.
  await expect(
    primary.getByRole("heading", { name: "Search", level: 1 }),
  ).toHaveCount(1);
  await expect(
    primary.getByRole("button", { name: "Close search" }),
  ).toBeHidden();
  // No query: the field and Recent (HOM-27) — no Look in tiles any more.
  await expect(primary.getByRole("heading", { name: "Look in" })).toHaveCount(
    0,
  );
  await expect(
    primary.getByRole("heading", { name: /^Good (morning|afternoon|evening)/ }),
  ).toHaveCount(0);
  // #980 (J-41, Home-desktop `search-pop`): from md the header's field is the
  // only search box — the page draws none of its own — and Photo and Scan
  // sit in the foot of its popover, as links (they navigate).
  const field = headerSearchBox(primary);
  await expect(field).toBeVisible();
  await expect(primary.getByRole("main").getByRole("searchbox")).toHaveCount(0);
  await field.click();
  const popover = primary.getByRole("dialog", { name: "Search" });
  await expect(popover).toBeVisible();
  await expect(popover.getByRole("link", { name: "Scan" })).toBeVisible();
  const photo = popover.getByRole("link", { name: "Photo" });
  // L13: Photo also reads a label when the stack cannot search by image
  // (X06's fallback), so it shows when either is on.
  if (imageSearch || labelRead) await expect(photo).toBeVisible();
  else await expect(photo).toHaveCount(0);
  // No kind chips before a query (#980, DSA-28).
  await expect(popover.getByRole("button", { name: /^Items\b/ })).toHaveCount(
    0,
  );
  await primary.keyboard.press("Escape");
  await expect(primary.getByRole("tab")).toHaveCount(0);
  // X01: the five chips duplicated the tabs and the Me hub, and are gone.
  await expect(
    primary.getByRole("navigation", { name: "Quick links" }),
  ).toHaveCount(0);
  expect(noise.pageErrors, "the search page threw").toEqual([]);
});

test("Home's collection line counts only cellars you own or co-own (G36)", async ({
  api,
  api2,
  primary,
}) => {
  const STATS = `query { me { collectionStats {
    cellarCount itemCounts { wine beer spirit coffee sake tea }
  } } }`;
  const stats = async () => (await api.query(STATS)).me.collectionStats;

  const before = await stats();
  const mine = await createCellar(api, unique("E5 Mine"), "PRIVATE");
  const theirs = await createCellar(api2, unique("E5 Theirs"), "PUBLIC");
  try {
    const after = await stats();
    // Freshness first, so "unchanged" below is not a stale read.
    expect(after.cellarCount, "your own new cellar was not counted").toBe(
      before.cellarCount + 1,
    );
    // The rewrite summed `myCellars`, which lists a stranger's PUBLIC cellar
    // too: this is the bug, measured as one cellar, not "at most 100".
    const visible = await api.query(
      `query M($id: ID!) { cellar(id: $id) { __typename } }`,
      { id: theirs },
    );
    expect(
      visible.cellar.__typename,
      "the stranger's PUBLIC cellar should be visible — or this test proves nothing",
    ).toBe("Cellar");

    // X10: the line moved with the greeting, to Home.
    await primary.goto("/");
    const total = Object.values(
      after.itemCounts as Record<string, number>,
    ).reduce((a, b) => a + b, 0);
    // Home's line is the count alone now (`home/landing.ts`, HOM-7), in bottles
    // (V3-26: what you own is bottles);
    // the cellar count it once carried is asserted through the API above,
    // and a new person's Home reads "No bottles yet", never 0.
    if (total === 0) {
      await expect(primary.getByText(/^[\d,]+ bottles?$/)).toHaveCount(0);
    } else {
      const line = `${total.toLocaleString("en-US")} ${total === 1 ? "bottle" : "bottles"}`;
      await expect(
        primary.getByText(line, { exact: true }).first(),
      ).toBeVisible();
    }
  } finally {
    await deleteCellars("primary", [mine]);
    await deleteCellars("secondary", [theirs]);
  }
});

test("typing searches on the debounce and renders sections or one empty state (X12)", async ({
  primary,
}) => {
  const noise = watch(primary);
  // The debounce is the phone's field: from md the header's field runs a
  // search on Return (#980), driven in the L1 test below.
  await primary.setViewportSize({ width: 390, height: 844 });
  await primary.goto("/search");
  // The old box has no submit button: a 300 ms debounce navigates to ?q=.
  await searchBox(primary).fill("a bold red wine");
  await primary.waitForURL(/[?&]q=a(\+|%20)bold(\+|%20)red(\+|%20)wine/);
  // X12: one page of sections, or — when nothing anywhere matched — one
  // empty state. Never a blank results area: with no embedding provider
  // every section still matches by name (D25), so "nothing" is honest.
  const sections = primary.locator("[data-search-sections]");
  const empty = primary.getByText("Nothing called “a bold red wine”");
  await expect(sections.or(empty)).toBeVisible({ timeout: 30_000 });
  await settleNetwork(primary);
  if ((await sections.count()) > 0) {
    // D10's order, whichever sections this stack's data fills.
    const order = await primary.evaluate(() =>
      [...document.querySelectorAll("[data-search-section]")].map((el) =>
        el.getAttribute("data-search-section"),
      ),
    );
    const d10 = [
      "items",
      "places",
      "lists",
      "recipes",
      "people",
      "brands",
      "cellars",
    ];
    expect(order).toEqual(d10.filter((name) => order.includes(name)));
    // Three rows a section at every width before See all (#980, DSA-30).
    for (const name of order) {
      const rows = await visibleOnly(
        primary.locator(`[data-search-section="${name}"] [data-search-row]`),
      ).count();
      expect(
        rows,
        `section ${name} shows more than three rows`,
      ).toBeLessThanOrEqual(3);
    }
  }
  expect(noise.pageErrors, "the search page threw").toEqual([]);
});

test("a named item is not padded with unrelated ones (X12)", async ({
  api,
}) => {
  // Through the API, so this holds on any stack: a phrase that names an item
  // exactly returns the items whose names match, plus near neighbours — not
  // twenty of whatever is nearest. Take a real item name off the catalog.
  const probe = await api.query(
    `query { itemSearch(text: "wine", limit: 1, first: 1) {
       __typename ... on ItemSearchConnection { edges { node { name } } }
     } }`,
  );
  const name = probe.itemSearch.edges?.[0]?.node.name as string | undefined;
  test.skip(name === undefined, "no items on this stack to search for");
  if (name === undefined) return;
  const search = async (narrow: boolean): Promise<string[]> =>
    (
      await api.query(
        `query S($text: String!, $narrow: Boolean) {
           itemSearch(text: $text, narrow: $narrow, limit: 20, first: 20) {
             __typename
             ... on ItemSearchConnection { edges { node { name } } }
           }
         }`,
        { text: name, narrow },
      )
    ).itemSearch.edges.map(
      (edge: { node: { name: string } }) => edge.node.name,
    );
  const plain = await search(false);
  const narrowed = await search(true);
  expect(narrowed, "the named item is missing").toContain(name);
  expect(narrowed.length).toBeLessThanOrEqual(plain.length);
  // Narrowing only removes: what stays is in the plain answer's order.
  expect(plain.filter((n) => narrowed.includes(n))).toEqual(narrowed);
});

test("a scanned code is looked up server-side from ?barcode=", async ({
  primary,
}) => {
  // The old page read result rows out of ?barcode_results=<JSON>, which its
  // stub never filled; now the URL carries only the code.
  const noise = watch(primary);
  await primary.goto("/search?barcode=0000000000000");
  // F-24: a streamed segment's hidden twin can match too, for a moment.
  await expect(
    visibleOnly(primary.getByText("No drink matches this barcode")).first(),
  ).toBeVisible();
  await expect(primary.getByRole("link", { name: "Add it" })).toBeVisible();
  expect(noise.pageErrors).toEqual([]);
});

test("an old image-results link, with no photo behind it, asks for a new one (G32)", async ({
  primary,
}) => {
  await primary.goto("/search?image_no_results=true");
  await expect(
    primary.getByText("This photo search has expired"),
  ).toBeVisible();
});

test("anonymous callers are refused the brand catalog", async ({ browser }) => {
  // B3's catalog rule, from the side a signed-in test cannot see.
  const ctx = await browser.newContext();
  const res = await ctx.request.post("/api/graphql", {
    headers: {
      origin: BASE_URL,
      "content-type": "application/json",
    },
    data: {
      query: `{ brands(first: 5) {
        __typename ... on Error { message } ... on BrandConnection { edges { node { id } } }
      } }`,
    },
  });
  const body = await res.json();
  const result = body.data?.brands;
  expect(
    result?.__typename,
    `anonymous brand catalog read was not refused: ${JSON.stringify(body).slice(0, 300)}`,
  ).toBe("ForbiddenError");
  await ctx.close();
});

/* -------------------------------------------------------------------------- */
/* Discovery (UI parity G31, restored)                                         */
/* -------------------------------------------------------------------------- */

type Api = {
  query: (q: string, v?: Record<string, unknown>) => Promise<any>;
};

const viewerId = async (api: Api): Promise<string> =>
  (await api.query("query { me { id } }")).me.id;

/** A tea through `createItem` (no onboarding needed); items have no delete. */
async function createTea(api: Api, name: string): Promise<string> {
  const ref = await api.query(
    `query { referenceData(kind: TEA_CATEGORY, first: 1) {
       __typename ... on ReferenceRowConnection { edges { node { value } } }
     } }`,
  );
  const category = ref.referenceData.edges[0]?.node.value;
  expect(category, "no tea categories seeded").toBeTruthy();
  const created = await api.query(
    `mutation C($input: CreateItemInput!, $id: ID) {
       createItem(type: TEA, itemId: $id, input: $input) {
         __typename
         ... on MutationCreateItemSuccess { data { id } }
         ... on Error { message }
       }
     }`,
    { id: crypto.randomUUID(), input: { name, tea: { category } } },
  );
  expect(
    created.createItem.__typename,
    JSON.stringify(created.createItem),
  ).toBe("MutationCreateItemSuccess");
  return created.createItem.data.id;
}

async function createTierList(
  api: Api,
  name: string,
  privacy: "PRIVATE" | "FRIENDS",
): Promise<string> {
  const data = await api.query(
    `mutation T($input: CreateTierListInput!) {
       createTierList(input: $input) {
         __typename ... on TierList { id } ... on Error { message }
       }
     }`,
    // A list holds one kind (F-93): this one ranks teas.
    { input: { name, privacy, listType: "tea" } },
  );
  expect(data.createTierList.__typename, JSON.stringify(data)).toBe("TierList");
  return data.createTierList.id;
}

async function rank(api: Api, tierListId: string, teaId: string) {
  const added = await api.query(
    `mutation A($id: ID!, $input: AddTierListItemInput!) {
       addTierListItem(tierListId: $id, input: $input) {
         __typename ... on Error { message }
       }
     }`,
    { id: tierListId, input: { entry: { id: teaId, type: "TEA" }, band: 4 } },
  );
  expect(added.addTierListItem.__typename, JSON.stringify(added)).toBe(
    "TierListItem",
  );
}

test("Home's Friends feed shows a friend's review and their FRIENDS list — never their PRIVATE one (X10)", async ({
  api,
  api2,
  primary,
}) => {
  // The old feed took `$userIds` from the browser and showed a friend's
  // PRIVATE tier list, name and all. `me.recentActivity` decides both
  // server-side; this pins the two halves the user can see.
  const [me, friend] = await Promise.all([viewerId(api), viewerId(api2)]);
  // Leave the accounts as this found them: 03-friends starts from "not
  // friends", and a friendship left behind here races its removal there.
  const wereFriends = (await friendIds(api)).includes(friend);
  await ensureFriends(api, api2, me, friend);

  const teaName = unique("E5 Feed Tea");
  const secretName = unique("E5 Secret List");
  const sharedName = unique("E5 Shared List");
  const teaId = await createTea(api2, teaName);
  const review = await api2.query(
    `mutation R($itemId: ID!) {
       addItemReview(itemId: $itemId, type: TEA, input: { score: 4.5, text: { body: "E5 feed review" } }) {
         __typename ... on Error { message }
       }
     }`,
    { itemId: teaId },
  );
  expect(review.addItemReview.__typename, JSON.stringify(review)).toBe(
    "ItemReview",
  );
  const secret = await createTierList(api2, secretName, "PRIVATE");
  const shared = await createTierList(api2, sharedName, "FRIENDS");
  try {
    await rank(api2, secret, teaId);
    await rank(api2, shared, teaId);

    // Through the API: the PRIVATE list contributes no entry at all — in
    // the old feed's field, and in Home's paged friends-only one.
    const recent = await api.query(
      `query { me { recentActivity(kinds: [TIER_LISTED, REVIEWED], limit: 20, first: 40) {
         edges { node { tierListItem { tierListId } } }
       } } }`,
    );
    expect(
      recent.me.recentActivity.edges.map(
        (e: any) => e.node.tierListItem?.tierListId,
      ),
      "a friend's PRIVATE list leaked into recentActivity",
    ).not.toContain(secret);
    const feed = await api.query(
      `query { me { friendsFeed(kinds: [TIER_LISTED, REVIEWED], first: 50) {
         edges { node { kind user { id } item { id }
           tierListItem { tierListId tierList { name } } } }
       } } }`,
    );
    const nodes = feed.me.friendsFeed.edges.map((e: any) => e.node);
    expect(
      nodes.every((n: any) => n.user?.id !== me),
      "the friends feed listed the viewer's own activity",
    ).toBe(true);
    const listIds = nodes.map((n: any) => n.tierListItem?.tierListId);
    expect(listIds, "the friend's FRIENDS list is missing").toContain(shared);
    expect(listIds, "a friend's PRIVATE list leaked").not.toContain(secret);
    expect(JSON.stringify(feed)).not.toContain(secretName);
    expect(
      nodes.some(
        (n: any) =>
          n.kind === "REVIEWED" &&
          n.user?.id === friend &&
          n.item?.id === teaId,
      ),
      "the friend's review is missing from the feed",
    ).toBe(true);

    // Through the page: Home's feed, in sentences (X10). It is the mixed
    // feed titled "Activity" now, friends' rows under its All chip
    // (phase 5A feed: /activity and Home read the mixed feed, O-5 chips).
    const noise = watch(primary);
    await primary.goto("/");
    const friends = primary.getByRole("region", {
      name: "Activity",
      exact: true,
    });
    await expect(friends).toBeVisible({ timeout: 20_000 });
    // homefeed (#842): one row per person per day, a list item that says
    // who did what ("Test Two rated"), its stars as an image.
    const rated = friends
      .getByRole("listitem")
      .filter({ hasText: teaName })
      .filter({
        has: primary.getByRole("img", { name: "Rated 4.5 out of 5" }),
      });
    await expect(rated.first()).toContainText(/\brated/);
    // A friend's ratings on one day fold into one row ("rated 3"), and the
    // shared account rates in other specs too (m07 runs beside this one), so
    // the review may be one name in a fold. A row of one links the item.
    const folded = /\brated\s?\d/.test(
      (await rated.first().textContent()) ?? "",
    );
    if (!folded) {
      await expect(rated.first().getByRole("link")).toHaveAttribute(
        "href",
        `/teas/${teaId}`,
      );
    }
    // The ranked row names the rank and the FRIENDS list it is in.
    const ranked = friends
      .getByRole("listitem")
      .filter({ hasText: teaName })
      .filter({ hasText: sharedName });
    await expect(ranked.first()).toContainText("#1");
    expect(await bodyText(primary)).not.toContain(secretName);
    expect(noise.pageErrors, "Home threw").toEqual([]);
  } finally {
    for (const id of [secret, shared]) {
      await api2.query(
        `mutation D($id: ID!) { deleteTierList(tierListId: $id) { __typename } }`,
        { id },
      );
    }
    if (!wereFriends) await ensureNotFriends(api, friend);
  }
});

test("Home's Nearby Places renders from the geolocation cookie, nearest first (X10)", async ({
  primary,
}) => {
  // Somewhere with nothing else nearby (open Atlantic), so the strip's six
  // are exactly ours; a fresh point per run so reruns do not collide.
  const lat = 10 + Math.random();
  const lng = -30 + Math.random();
  const near = { id: crypto.randomUUID(), name: unique("E5 Near Bar") };
  const far = { id: crypto.randomUUID(), name: unique("E5 Far Bar") };
  insertPlace({ ...near, lng: lng + 0.001, lat, category: "wine_bar" });
  insertPlace({ ...far, lng: lng + 0.01, lat: lat + 0.01, category: "bar" });
  try {
    await primary
      .context()
      .addCookies([
        { name: "user_location", value: `${lat},${lng}`, url: BASE_URL },
      ]);
    const noise = watch(primary);
    await primary.goto("/");
    // Landing's head: "Near you" with its count, kind chips, a Map link.
    const nearby = primary.getByRole("region", { name: /^Near\b/ });
    await expect(nearby).toBeVisible();
    const cards = nearby.getByRole("listitem");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText(near.name);
    await expect(cards.nth(0)).toContainText("Wine bar");
    // Miles: a device starts in its locale's units (START-26, #1137), and this
    // browser is en-US. About 110 m; a narrow no-break space or a plain one.
    await expect(cards.nth(0)).toContainText(/\b0\.1[\u202f ]mi\b/);
    // A row opens the place page (FR-14's door, Landing).
    await expect(cards.nth(0).getByRole("link")).toHaveAttribute(
      "href",
      `/places/${near.id}`,
    );
    await expect(cards.nth(1)).toContainText(far.name);
    await expect(nearby.getByRole("link", { name: "Map" })).toHaveAttribute(
      "href",
      "/map",
    );
    expect(noise.pageErrors, "Home threw").toEqual([]);
  } finally {
    await deletePlace(near.id);
    await deletePlace(far.id);
  }
});

test("the search sheet and Home draw their box and field once the app runs (L1)", async ({
  primary,
}) => {
  // The app needs JavaScript (L1, decisions.md "Search"): `/search`'s
  // `loading.tsx` shell is what streams first, and without scripts nothing
  // replaces it, so this no longer asserts a no-JS page. What still holds is
  // the rule the no-JS spec guarded: AnimateIn's `opacity:0` once kept the box
  // hidden until hydration, so the live box must rest fully visible, and it
  // takes typing. The greeting is the viewer's clock (X01, observation 6).
  const noise = watch(primary);
  await primary.goto("/search");
  // From md the header's field is the box (#980), and Return runs it.
  const box = headerSearchBox(primary);
  await expect(box).toBeVisible();
  const restingOpacity = () =>
    box.evaluate((el) => {
      let node: Element | null = el;
      let min = 1;
      while (node) {
        min = Math.min(min, Number(getComputedStyle(node).opacity));
        node = node.parentElement;
      }
      return min;
    });
  await expect
    .poll(restingOpacity, {
      message: "the search box stays hidden after hydration",
      timeout: 5_000,
    })
    .toBe(1);
  await box.fill("gin");
  await box.press("Enter");
  await expect(primary).toHaveURL(/\/search\?q=gin/);
  await primary.goto("/");
  // Home's field is the header's from md (#980); the phone's link is driven
  // by the Back test below.
  await expect(headerSearchBox(primary)).toBeVisible();
  await expect.poll(restingOpacity, { timeout: 5_000 }).toBe(1);
  expect(noise.pageErrors, "the search page or Home threw").toEqual([]);
});

test("Back from the search sheet returns to the page you came from (leftovers 9, FR-2)", async ({
  primary,
}) => {
  // FR-2: the Close control is gone (the tab bar shows on /search), so what
  // is left of leftovers 9 is that Back leaves the sheet for the page that
  // opened it, and stays out of /search.
  await primary.setViewportSize({ width: 390, height: 844 });
  await primary.goto("/");
  await primary
    .getByRole("link", { name: "Search items, places, lists" })
    .click();
  await expect(primary).toHaveURL(/\/search/);
  await expect(
    primary.getByRole("button", { name: "Close search" }),
  ).toHaveCount(0);
  await expect(searchBox(primary)).toBeVisible();
  await primary.goBack();
  await primary.waitForLoadState("domcontentloaded");
  await expect(primary).not.toHaveURL(/\/search/);
  await expect(primary).toHaveURL(/\/$/);
});

test("a text search has a Makers section, its rows into /makers (D1, D10, L19)", async ({
  api,
  primary,
}) => {
  // Brands left the nav (D1): search is one way in. Take a real brand off the
  // index rather than assuming one exists by name on this stack.
  const data = await api.query(
    `query { brands(first: 1) {
       __typename ... on BrandConnection { edges { node { id name } } }
     } }`,
  );
  const brand = data.brands.edges?.[0]?.node as
    { id: string; name: string } | undefined;
  test.skip(brand === undefined, "no brands on this stack to search for");
  if (brand === undefined) return;

  const noise = watch(primary);
  await primary.goto(`/search?q=${encodeURIComponent(brand.name)}`);
  // Brands are makers now (L19, CEL-51, F-20): the section is titled
  // "Makers" and a row opens `/makers/<id>`.
  // J-33: each kind is a region named by its header ("Makers 1").
  const brands = primary.getByRole("region", { name: /^Makers\b/ });
  await expect(brands.getByRole("heading", { name: /^Makers\b/ })).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    visibleOnly(brands.locator(`a[href="/makers/${brand.id}"]`)).first(),
  ).toBeVisible();
  expect(noise.pageErrors, "the search page threw").toEqual([]);

  // `/brands?q=` is a redirect into search with the term already typed
  // (`app/(authenticated)/brands/page.tsx`).
  await primary.goto(`/brands?q=${encodeURIComponent(brand.name)}`);
  // From md the header's field holds the words (#980).
  await expect(headerSearchBox(primary)).toHaveValue(brand.name);
});
