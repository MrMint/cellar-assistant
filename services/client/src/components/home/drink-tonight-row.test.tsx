/**
 * Drink tonight on Home: the row and its sheet, over a server that keeps the
 * skips. "Not tonight" swaps one drink and Undo puts it back; a failed write
 * says so and changes nothing; a picked cellar's own picks take the row.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useServerInsertedHTML: () => {},
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
const toasts: string[] = [];
mock.module("@/components/app/notify", () => ({
  UNDO_TOAST_MS: 5000,
  dismissNotification: () => {},
  notify: (message: string) => toasts.push(message),
}));
let refreshes = 0;
mock.module("@/hooks/useBackgroundRefresh", () => ({
  refreshPages: () => {},
  useBackgroundRefresh: () => () => {
    refreshes += 1;
  },
}));
let picked: { kind: "cellar"; id: string; at: number } | undefined;
mock.module("@/components/capture/where", () => ({
  useWherePick: () => picked,
  useWhereCellars: () => [
    { id: "c-1", name: "Home Cellar", place: null },
    { id: "c-2", name: "Lake House Fridge", place: null },
  ],
}));

const { act, Activity } = await import("react");
const { createRoot, hydrateRoot } = await import("react-dom/client");
const { renderToString } = await import("react-dom/server");
const { Client, Provider, fetchExchange } = await import("urql");
const { DrinkTonight, DrinkTonightHere } = await import("./DrinkTonight");
const { threePicks, tonightAnswer } = await import("./drink-tonight");

type Reason = "OPEN" | "CLOSING" | "RATED";
type Row = { id: string; reason: Reason; type: string; cellar: string };
const ALL: Row[] = [
  { id: "Cloudy", reason: "OPEN", type: "WINE", cellar: "c-1" },
  { id: "Saison", reason: "CLOSING", type: "BEER", cellar: "c-2" },
  { id: "Rye", reason: "RATED", type: "SPIRIT", cellar: "c-1" },
  { id: "Barolo", reason: "RATED", type: "WINE", cellar: "c-1" },
];
const TYPENAME: Record<string, string> = {
  WINE: "Wine",
  BEER: "Beer",
  SPIRIT: "Spirit",
};
const node = ({ id, reason, type, cellar }: Row) => ({
  __typename: "DrinkTonightPick",
  reason,
  sameHere: 1,
  openDays: reason === "OPEN" ? 4 : null,
  openLifeFromDays: reason === "OPEN" ? 3 : null,
  openLifeUntilDays: reason === "OPEN" ? 5 : null,
  until: reason === "CLOSING" ? "2026-12-04" : null,
  untilSource: reason === "CLOSING" ? "TYPICAL" : null,
  typicalFor: reason === "CLOSING" ? "beer" : null,
  rating: 4.5,
  gotOn: "2024-12-30",
  cellar: {
    __typename: "Cellar",
    id: cellar,
    name: cellar === "c-1" ? "Home Cellar" : "Lake House Fridge",
  },
  bottle: {
    __typename: "CellarItem",
    id: `b-${id}`,
    cellarId: cellar,
    location: cellar === "c-2" ? "Door shelf" : null,
    openAt: reason === "OPEN" ? "2026-11-28T00:00:00Z" : null,
    emptyAt: null,
    percentageRemaining: reason === "OPEN" ? 40 : 100,
    createdAt: "2024-12-30T00:00:00Z",
    displayImage: null,
    item: {
      __typename: TYPENAME[type],
      id,
      type,
      name: id,
      country: null,
      isFavorite: false,
      favoriteCount: 0,
      myReview: null,
      score: null,
      images: { edges: [] },
      brands: { edges: [] },
    },
  },
});

/** The server: what fits, less what is put away. */
let server: Row[] = ALL;
let skips = new Set<string>();
let refuse = false;
let asked: (string | null)[] = [];
/** How long a read takes to answer, and whether it does. */
let slow = 0;
let offline = false;
/** How long a write takes to answer. */
let slowWrite = 0;
/** Writes answered: each drops the picks, and a read still out with them. */
let written = 0;
let zones: string[] = [];
const sent: string[] = [];
const answerFor = (cellarId: string | null) => ({
  me: {
    __typename: "Me",
    id: "me",
    drinkTonight: {
      __typename: "DrinkTonight",
      skipped: skips.size,
      picks: {
        edges: server
          .filter(
            ({ id, cellar }) =>
              !skips.has(id) && (cellarId === null || cellar === cellarId),
          )
          .map((row) => ({ node: node(row) })),
      },
    },
  },
});
const client = new Client({
  url: "http://localhost/graphql",
  exchanges: [fetchExchange],
  preferGetMethod: false,
  fetch: (async (_url: unknown, init?: RequestInit) => {
    const { query, variables } = JSON.parse(String(init?.body)) as {
      query: string;
      variables: {
        timeZone?: string;
        cellarId?: string | null;
        item?: { id: string };
      };
    };
    const reply = (data: unknown) =>
      new Response(JSON.stringify({ data }), {
        headers: { "content-type": "application/json" },
      });
    if (query.includes("query DrinkTonight")) {
      asked.push(variables.cellarId ?? null);
      zones.push(variables.timeZone ?? "");
      const before = written;
      if (slow > 0) await new Promise((resolve) => setTimeout(resolve, slow));
      if (written !== before) return reply(null);
      if (offline) throw new TypeError("offline");
      return reply(answerFor(variables.cellarId ?? null));
    }
    const id = variables.item?.id ?? "";
    const name = /mutation (\w+)/.exec(query)?.[1] ?? "";
    sent.push(`${name} ${id}`.trim());
    if (slowWrite > 0) {
      await new Promise((resolve) => setTimeout(resolve, slowWrite));
    }
    if (refuse) {
      return reply({
        answer: { __typename: "RefusedError", code: "FORBIDDEN", message: "" },
      });
    }
    if (name === "SkipTonight") skips.add(id);
    else if (name === "UnskipTonight") skips.delete(id);
    else skips.clear();
    written += 1;
    return reply({
      answer: { __typename: "TonightSkips", skipped: skips.size },
    });
  }) as typeof fetch,
});

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
let width = 390;
window.matchMedia = ((query: string) => ({
  matches: width >= Number(/min-width:\s*([\d.]+)/.exec(query)?.[1] ?? 9999),
  media: query,
  addEventListener: () => {},
  removeEventListener: () => {},
})) as unknown as typeof window.matchMedia;

const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const served = () => {
  const answer = tonightAnswer(
    answerFor(null) as never,
    Date.parse("2026-12-02T20:00:00Z"),
    "UTC",
  );
  assert.ok(answer);
  return { ...answer, bottles: threePicks(answer.bottles) };
};
const draw = async (first = served()) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <DrinkTonight first={first} />
      </Provider>,
    ),
  );
  await settle();
};
const row = () =>
  document.querySelector<HTMLElement>('[data-slot="drink-tonight-row"]');
const sheet = () => document.querySelector('[role="dialog"]');
const button = (name: string) => {
  const found = [...document.querySelectorAll<HTMLElement>("button, a")].find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent) === name,
  );
  assert.ok(found, `no "${name}"`);
  return found;
};
const tap = async (el: HTMLElement | null) => {
  assert.ok(el);
  await act(async () => el.click());
  await settle();
};
const up = () =>
  [...document.querySelectorAll('[data-slot="tonight-pick"] h3')].map(
    (el) => el.textContent,
  );
const status = () =>
  document.querySelector('[role="dialog"] [role="status"]')?.textContent;
/** Past the wait that a second tap in the same place is held to. */
const later = () => settle(420);

beforeEach(() => {
  server = ALL;
  skips = new Set();
  refuse = false;
  asked = [];
  slow = 0;
  offline = false;
  slowWrite = 0;
  zones = [];
  sent.length = 0;
  toasts.length = 0;
  refreshes = 0;
  picked = undefined;
  width = 390;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("the row", () => {
  test("leads with the first pick, and says how many more", async () => {
    await draw();
    assert.equal(
      row()?.getAttribute("aria-label"),
      "Drink tonight, and 2 more: Cloudy",
    );
    assert.equal(row()?.textContent, "CloudyDrink tonight, and 2 more");
    // Every cellar's picks are the server's: nothing is read again here.
    assert.deepEqual(asked, []);
  });

  test("everything put away: it stays, as the way back", async () => {
    skips = new Set(ALL.map(({ id }) => id));
    await draw();
    assert.equal(
      row()?.getAttribute("aria-label"),
      "Drink tonight, all skipped until tomorrow",
    );
  });

  test("a picked cellar's own picks take its place", async () => {
    picked = { kind: "cellar", id: "c-2", at: 0 };
    await draw();
    assert.deepEqual(asked, ["c-2"]);
    assert.equal(row()?.getAttribute("aria-label"), "Drink tonight: Saison");
    await tap(row());
    assert.equal(status(), "Lake House Fridge");
    // One cellar in play: the tile says where in it.
    assert.match(sheet()?.textContent ?? "", /Door shelf/);
  });

  test("nothing fits at the picked cellar: every cellar's picks stand (T2)", async () => {
    server = ALL.filter(({ cellar }) => cellar === "c-1");
    picked = { kind: "cellar", id: "c-2", at: 0 };
    await draw();
    assert.match(row()?.getAttribute("aria-label") ?? "", /: Cloudy$/);
    await tap(row());
    assert.equal(status(), "");
  });

  test("nothing fits there and one is put away: the rest still stand (R-351)", async () => {
    server = ALL.filter(({ cellar }) => cellar === "c-1");
    skips = new Set(["Cloudy"]);
    picked = { kind: "cellar", id: "c-2", at: 0 };
    await draw();
    assert.equal(
      row()?.getAttribute("aria-label"),
      "Drink tonight, and 1 more: Rye",
    );
    skips = new Set(ALL.map(({ id }) => id));
    await draw(served());
    assert.equal(
      row()?.getAttribute("aria-label"),
      "Drink tonight, all skipped until tomorrow",
    );
  });
});

describe("the day is the browser's (R-352)", () => {
  const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const ELSEWHERE = "Pacific/Kiritimati";
  type First = ReturnType<typeof served> | null;
  const tree = (first: First, zone: string | null) => (
    <Provider value={client}>
      <DrinkTonightHere first={first} zone={zone} />
    </Provider>
  );
  const show = async (first: First, zone: string | null) => {
    await act(async () => root.render(tree(first, zone)));
  };
  const pending = () => container.querySelector("[data-tonight-pending]");
  /** The very first visit: the server's HTML, then the browser over it. */
  const arrive = async () => {
    await act(async () => root.unmount());
    container.innerHTML = renderToString(tree(null, null));
    assert.ok(pending(), "what is under the row must wait");
    await act(async () => {
      root = hydrateRoot(container, tree(null, null));
    });
  };

  test("the first visit: nothing is drawn, or under it, until the answer", async () => {
    await arrive();
    await settle();
    assert.equal(pending(), null);
    assert.match(row()?.getAttribute("aria-label") ?? "", /: Cloudy$/);
    assert.deepEqual(zones, [HERE]);
    // Once the cookie is told, the server's own answer takes over the same row.
    const before = row();
    await show(served(), HERE);
    await settle();
    assert.equal(row(), before);
    assert.equal(zones.length, 1);
  });

  test("the first visit, nothing fits: no row, and no hold left", async () => {
    server = [];
    await arrive();
    await settle();
    assert.equal(container.innerHTML, "");
  });

  test("back on Home with no answer, or a late one: the row stays (R-372)", async () => {
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>{tree(null, null)}</Activity>
    );
    const comeBack = async (ms: number) => {
      await act(async () => root.render(page("hidden")));
      await act(async () => root.render(page("visible")));
      await settle(ms);
    };
    await act(async () => root.render(page("visible")));
    await settle();
    assert.match(row()?.getAttribute("aria-label") ?? "", /: Cloudy$/);
    offline = true;
    await comeBack(40);
    assert.equal(asked.length, 2);
    assert.match(row()?.getAttribute("aria-label") ?? "", /: Cloudy$/);
    offline = false;
    slow = 2300;
    await comeBack(2400);
    assert.match(row()?.getAttribute("aria-label") ?? "", /: Cloudy$/);
    // One that does answer is the day's, a day with nothing included.
    slow = 0;
    server = ALL.slice(1);
    await comeBack(40);
    assert.match(row()?.getAttribute("aria-label") ?? "", /: Saison$/);
    server = [];
    await comeBack(40);
    assert.equal(row(), null);
  });

  test("the right zone: nothing is read again", async () => {
    await show(served(), HERE);
    await settle();
    assert.deepEqual(asked, []);
  });

  test("another zone: the row drawn takes the right day's drink in place", async () => {
    const first = served();
    server = ALL.slice(1);
    await show(first, ELSEWHERE);
    const before = row();
    await settle();
    assert.equal(row(), before);
    assert.match(before?.getAttribute("aria-label") ?? "", /: Saison$/);
    assert.deepEqual(zones, [HERE]);
  });

  test("another zone where nothing fits: the row stays", async () => {
    const first = served();
    server = [];
    await show(first, ELSEWHERE);
    await settle();
    assert.match(row()?.getAttribute("aria-label") ?? "", /: Cloudy$/);
  });
});

describe("the sheet", () => {
  test("each drink says why, and both its links open its page with the pour in view", async () => {
    await draw();
    await tap(row());
    assert.deepEqual(up(), ["Cloudy", "Saison", "Rye"]);
    const card = button("Cloudy, Open for 4 days, best within 3 to 5");
    const drink = button("Drink this, Cloudy");
    // In the flow it would take a grid cell, and push the words under the tile.
    assert.ok(card.classList.contains("absolute"));
    assert.match(card.getAttribute("href") ?? "", /b-Cloudy\?act=pour$/);
    assert.equal(drink.getAttribute("href"), card.getAttribute("href"));
    button("Saison, Usually best by Dec 4 for beer");
    assert.deepEqual(sent, []);
  });

  test("Not tonight swaps that one; Undo puts it back in its place", async () => {
    await draw();
    await tap(row());
    await tap(button("Not tonight, Cloudy"));
    assert.deepEqual(up(), ["Barolo", "Saison", "Rye"]);
    assert.equal(status(), "Skipped until tomorrow");
    assert.deepEqual([...skips], ["Cloudy"]);
    // The row under it follows, for when the sheet closes.
    assert.match(row()?.getAttribute("aria-label") ?? "", /: Barolo$/);
    await tap(button("Undo"));
    assert.deepEqual(up(), ["Cloudy", "Saison", "Rye"]);
    assert.equal(status(), "");
    assert.deepEqual(sent, ["SkipTonight Cloudy", "UnskipTonight Cloudy"]);
    assert.ok(sheet()?.contains(document.activeElement));
  });

  test("a quick second tap in the same place skips nothing more", async () => {
    await draw();
    await tap(row());
    await tap(button("Not tonight, Cloudy"));
    await tap(button("Not tonight, Barolo"));
    assert.deepEqual([...skips], ["Cloudy"]);
    assert.deepEqual(up(), ["Barolo", "Saison", "Rye"]);
    // Straight after Undo it is no second tap.
    await tap(button("Undo"));
    await tap(button("Not tonight, Cloudy"));
    assert.deepEqual([...skips], ["Cloudy"]);
    assert.deepEqual(up(), ["Barolo", "Saison", "Rye"]);
  });

  test("a skip that fails says so, and the drink is back", async () => {
    await draw();
    await tap(row());
    refuse = true;
    await tap(button("Not tonight, Cloudy"));
    assert.deepEqual(up(), ["Cloudy", "Saison", "Rye"]);
    assert.equal(status(), "");
    assert.deepEqual(toasts, ["Couldn't skip Cloudy. Try again."]);
  });

  test("an Undo that fails keeps its button", async () => {
    await draw();
    await tap(row());
    await tap(button("Not tonight, Cloudy"));
    refuse = true;
    await tap(button("Undo"));
    assert.deepEqual(up(), ["Barolo", "Saison", "Rye"]);
    assert.equal(status(), "Skipped until tomorrow");
    assert.deepEqual(toasts, ["Couldn't bring back Cloudy. Try again."]);
    refuse = false;
    await tap(button("Undo"));
    assert.deepEqual(up(), ["Cloudy", "Saison", "Rye"]);
    assert.equal(skips.size, 0);
  });

  test("the last one skipped: Show them again brings all back", async () => {
    server = ALL.slice(0, 2);
    await draw();
    await tap(row());
    await tap(button("Not tonight, Cloudy"));
    await later();
    await tap(button("Not tonight, Saison"));
    assert.match(sheet()?.textContent ?? "", /Nothing else tonight/);
    assert.equal(button("All bottles").getAttribute("href"), "/cellars/all");
    assert.ok(sheet()?.contains(document.activeElement));
    await tap(button("Show them again"));
    assert.deepEqual(up(), ["Cloudy", "Saison"]);
    assert.equal(skips.size, 0);
  });

  test("the last at the picked cellar skipped: the others' come up, and Undo goes back (R-351)", async () => {
    picked = { kind: "cellar", id: "c-2", at: 0 };
    await draw();
    await tap(row());
    assert.deepEqual(up(), ["Saison"]);
    await tap(button("Not tonight, Saison"));
    assert.deepEqual(up(), ["Cloudy", "Rye", "Barolo"]);
    assert.equal(status(), "Skipped until tomorrow");
    await tap(button("Undo"));
    assert.deepEqual(up(), ["Saison"]);
    assert.equal(status(), "Lake House Fridge");
    assert.equal(skips.size, 0);
  });

  test("R-496: nothing left anywhere: the picked cellar is still named", async () => {
    server = ALL.filter(({ cellar }) => cellar === "c-2");
    picked = { kind: "cellar", id: "c-2", at: 0 };
    await draw();
    await tap(row());
    await tap(button("Not tonight, Saison"));
    await settle(200);
    assert.match(sheet()?.textContent ?? "", /Nothing else tonight/);
    assert.equal(status(), "Lake House Fridge · Skipped until tomorrow");
    await act(async () => root.unmount());
    root = createRoot(container);
    await draw();
    await tap(row());
    await settle(200);
    assert.equal(status(), "Lake House Fridge");
  });

  for (const [order, write, read] of [
    ["the skip answers first", 0, 100],
    ["the read would answer first", 100, 0],
  ] as const) {
    test(`the last at the picked cellar, ${order}: the others' come up (R-403)`, async () => {
      picked = { kind: "cellar", id: "c-2", at: 0 };
      await draw();
      await tap(row());
      slowWrite = write;
      slow = read;
      await tap(button("Not tonight, Saison"));
      assert.doesNotMatch(sheet()?.textContent ?? "", /Nothing else tonight/);
      await settle(400);
      assert.deepEqual(up(), ["Cloudy", "Rye", "Barolo"]);
    });
  }

  test("skipped while the sheet's own read is out: the next still comes up (R-403)", async () => {
    await draw();
    slow = 60;
    await tap(row());
    await tap(button("Not tonight, Cloudy"));
    await settle(200);
    assert.deepEqual(up(), ["Saison", "Rye", "Barolo"]);
  });

  describe("the others are still being read (R-371)", () => {
    const skipTheLast = async () => {
      picked = { kind: "cellar", id: "c-2", at: 0 };
      await draw();
      await tap(row());
      slow = 100;
    };

    for (const wait of [20, 150]) {
      test(`Undo ${wait} ms after the skip brings it back up, for good`, async () => {
        await skipTheLast();
        await act(async () => button("Not tonight, Saison").click());
        await settle(wait);
        await tap(button("Undo"));
        assert.deepEqual(up(), ["Saison"]);
        await settle(300);
        assert.deepEqual(up(), ["Saison"]);
        assert.equal(status(), "Lake House Fridge");
        assert.equal(skips.size, 0);
      });
    }

    test("a skip that fails goes back the same way", async () => {
      await skipTheLast();
      refuse = true;
      await tap(button("Not tonight, Saison"));
      await settle(300);
      assert.deepEqual(up(), ["Saison"]);
      assert.equal(status(), "Lake House Fridge");
    });

    test("an Undo that fails reads the others again", async () => {
      await skipTheLast();
      await tap(button("Not tonight, Saison"));
      refuse = true;
      await tap(button("Undo"));
      await settle(300);
      assert.deepEqual(up(), ["Cloudy", "Rye", "Barolo"]);
      assert.equal(status(), "Skipped until tomorrow");
    });
  });

  test("closing after a skip refreshes Home; only looking does not", async () => {
    await draw();
    const first = served();
    await draw(first);
    await tap(row());
    await act(async () =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    await settle();
    assert.equal(refreshes, 0);
    await tap(row());
    await tap(button("Not tonight, Cloudy"));
    await act(async () =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    await settle();
    assert.equal(refreshes, 1);
  });

  test("from md it is a dialog of three columns, with Undo in its head", async () => {
    width = 1440;
    await draw();
    await tap(row());
    assert.equal(
      document.querySelector('[data-slot="dialog-content"]')?.contains(sheet()),
      true,
    );
    assert.ok(
      document.querySelector('[data-slot="drink-tonight"] ul.grid-cols-3'),
    );
    await tap(button("Not tonight, Saison"));
    assert.deepEqual(up(), ["Cloudy", "Barolo", "Rye"]);
    await tap(button("Undo"));
    assert.deepEqual(up(), ["Cloudy", "Saison", "Rye"]);
  });
});
