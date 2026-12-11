/**
 * J-29: the Insights tab draws the boards' blocks and nothing else.
 *
 * - LST-21 / LST-93: Shape is horizontal bars with the bands' full names,
 *   inside the AI card, followed by the boards' blocks in their order.
 * - LST-22 / H5-57: no Palate Passport, Badges, "Where your favorites are"
 *   or kinds donut (Passport and Badges live on /me/stamps).
 * - LST-90: the AI off reads "AI is off" with Settings, never the red card,
 *   and the charts stay.
 * - LST-32 / LST-94: under 3 entries, the meter and (for the owner) the add;
 *   no charts.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/tier-lists/tl-1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let capabilities: { tierListInsights: boolean } | null = null;

mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, replace: () => {}, push: () => {} }),
  usePathname: () => "/tier-lists/tl-1",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/lib/feedback", () => ({ feedback: () => {} }));
mock.module("@/lib/ai/capabilities", () => ({
  useAiCapabilities: () => capabilities,
  isOffered: (caps: Record<string, boolean> | null, feature: string) =>
    caps === null || caps[feature] === true,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider } = await import("urql");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { TierListInsightsPanel } = await import("./TierListInsightsPanel");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});

const item = (i: number, band: number, primaryCategory: string | null) => ({
  id: `row-${i}`,
  band,
  name: `Place ${i}`,
  countryCode: "US",
  region: "WI",
  primaryCategory,
});
/** 12 bars (7 in the top two bands), 20 others: a standout and a kinds row. */
const places = [
  ...Array.from({ length: 7 }, (_, i) => item(i, 5, "bar")),
  ...Array.from({ length: 5 }, (_, i) => item(10 + i, 3, "bar")),
  ...Array.from({ length: 20 }, (_, i) =>
    item(20 + i, i % 2 === 0 ? 3 : 1, "cafe"),
  ),
];
const ready = {
  items: places,
  aiInsights: {
    palateProfile: "Bars come out on top.",
    archetype: "Bars on top",
    hotTake: "Fewer cafes.",
    generatedAt: "2026-11-01T10:00:00.000Z",
  },
  contentUpdatedAt: null,
  status: "READY" as const,
  failureReason: null,
  retryAt: null,
  showPlaceStats: true,
};

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  capabilities = null;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const adds: string[] = [];
const renderPanel = async (
  over: Record<string, unknown> = {},
  isOwner = true,
  extra: Record<string, unknown> = {},
) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <TooltipProvider>
          <TierListInsightsPanel
            insights={{ ...ready, ...over } as never}
            grounded={{ tierListId: "tl-1", isOwner }}
            noun="places"
            add={{ label: "Add a place", onAdd: () => adds.push("add") }}
            {...extra}
          />
        </TooltipProvider>
      </Provider>,
    ),
  );
  await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const text = () => document.body.textContent ?? "";
const headings = () =>
  Array.from(document.querySelectorAll("h3")).map((h) => h.textContent?.trim());

describe("J-29 Insights", () => {
  test("LST-21: Shape is the bands' full names with their counts, in the AI card", async () => {
    await renderPanel();
    const shape = document.querySelector('[data-slot="shape"]');
    assert.ok(shape, "no Shape chart");
    const rows = Array.from(shape.querySelectorAll("li")).map((li) =>
      li.textContent?.replace(/\s+/g, " ").trim(),
    );
    assert.deepEqual(rows, [
      "Outstanding7",
      "Very good0",
      "Good15",
      "Mediocre0",
      "Bad10",
    ]);
    assert.doesNotMatch(text(), /Outst\.|V\. good|Medi\./);
    // The AI's read and Shape are one card.
    assert.ok(shape.closest("section")?.textContent?.includes("Written by AI"));
  });

  test("LST-21: the boards' blocks, in the boards' order", async () => {
    await renderPanel();
    const order = headings().filter((h) => h !== "Bars on top");
    assert.deepEqual(order, [
      "Standouts",
      "Top of each kind",
      "Try this next",
      "Kinds you rank highestIn your top two bands",
    ]);
    assert.match(text(), /7of 12Bar/);
    assert.match(text(), /Your taste profile/);
  });

  test("LST-22 / H5-57: no Passport, Badges, map or kinds donut", async () => {
    await renderPanel();
    assert.doesNotMatch(
      text(),
      /Passport|Badges|Where your favorites are|Countries|Kinds ·/i,
    );
  });

  test("LST-90: AI off is a quiet line with Settings; the charts stay", async () => {
    capabilities = { tierListInsights: false };
    await renderPanel();
    assert.match(text(), /AI is off/);
    const settings = Array.from(document.querySelectorAll("a")).find(
      (a) => a.textContent?.trim() === "Settings",
    );
    assert.equal(settings?.getAttribute("href"), "/me/settings");
    assert.ok(document.querySelector('[data-slot="shape"]'));
    assert.match(text(), /32 places/);
    assert.doesNotMatch(text(), /Written by AI|Rewrite|aren't available/);
    assert.equal(document.querySelector('[role="alert"]'), null);
  });

  test("LST-90: the server's UNAVAILABLE reads the same, not a failure card", async () => {
    await renderPanel({ status: "UNAVAILABLE", aiInsights: null });
    assert.match(text(), /AI is off/);
    assert.doesNotMatch(text(), /Insights aren't available here/);
  });

  test("LST-32 / LST-94: under 3 entries, the meter and the owner's add, no charts", async () => {
    adds.length = 0;
    await renderPanel({
      items: places.slice(0, 1),
      aiInsights: null,
      status: "NOT_ENOUGH_ENTRIES",
    });
    assert.match(text(), /Insights start at 3 places/);
    assert.match(text(), /1 of 3 places/);
    assert.equal(
      document.querySelectorAll('[data-slot="meter"] > span').length,
      3,
    );
    assert.equal(document.querySelector('[data-slot="shape"]'), null);
    const add = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Add a place",
    );
    assert.ok(add, "no Add a place");
    await act(async () => add.click());
    assert.deepEqual(adds, ["add"]);
  });

  test("F-174 / FR-20: the too-few add is outlined, never a second teal", async () => {
    await renderPanel({
      items: places.slice(0, 1),
      aiInsights: null,
      status: "NOT_ENOUGH_ENTRIES",
    });
    const add = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Add a place",
    );
    assert.ok(add, "no Add a place");
    assert.equal(add.getAttribute("data-variant"), "outline");
  });

  test("F-217: in the desktop column, the too-few state is the board's card: a progress bar, no glyph, no add", async () => {
    await renderPanel(
      {
        items: places.slice(0, 1),
        aiInsights: null,
        status: "NOT_ENOUGH_ENTRIES",
      },
      true,
      { layout: "column" },
    );
    const card = document.querySelector('[data-slot="insights-empty"]');
    assert.ok(card, "no empty card");
    assert.match(card.textContent ?? "", /Insights start at 3 places/);
    assert.match(card.textContent ?? "", /1 of 3/);
    const bar = card.querySelector('[role="progressbar"]');
    assert.ok(bar, "no progress bar");
    assert.equal(bar.getAttribute("aria-valuenow"), "1");
    assert.equal(bar.getAttribute("aria-valuemax"), "3");
    assert.equal(card.querySelector("svg"), null, "the column draws no glyph");
    assert.equal(
      Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Add a place",
      ),
      undefined,
      "the column offers no second Add a place",
    );
  });

  test("a visitor's too-few list offers no add", async () => {
    await renderPanel(
      { items: [], aiInsights: null, status: "NOT_ENOUGH_ENTRIES" },
      false,
    );
    assert.match(text(), /Insights start at 3 places/);
    assert.equal(
      Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Add a place",
      ),
      undefined,
    );
  });

  test("FI3-7 / F-95: no More from the AI card; the owner's READY card offers Rewrite", async () => {
    await renderPanel({
      aiInsights: {
        ...ready.aiInsights,
        archetypeDescription: "Bars, mostly.",
        blindSpots: "Cafes.",
        recommendation: "A wine bar.",
      },
    });
    assert.doesNotMatch(
      text(),
      /More from the AI|Hot take|To explore|A style to explore/,
    );
    assert.ok(
      Array.from(document.querySelectorAll("button")).some(
        (b) => b.textContent?.trim() === "Rewrite",
      ),
    );
  });

  test("W3-10 / F-97: a failed update under a standing read shows the read alone, with one quiet line", async () => {
    await renderPanel({ status: "FAILED", failureReason: null });
    assert.match(text(), /Bars on top/);
    assert.match(text(), /The last update didn't finish/);
    assert.doesNotMatch(text(), /Couldn't generate insights/);
    assert.equal(document.querySelector('[role="alert"]'), null);
  });
});

describe("W3-11 / F-98: the working card never outlives its polls", () => {
  test("after the last poll, the skeleton gives way to a quiet line", async () => {
    const realSetInterval = globalThis.setInterval;
    const ticks: (() => void)[] = [];
    globalThis.setInterval = ((fn: () => void) => {
      ticks.push(fn);
      return 0 as never;
    }) as never;
    try {
      await renderPanel({
        aiInsights: null,
        status: "PENDING",
        retryAt: null,
      });
      assert.ok(document.querySelector('[aria-label="Writing insights"]'));
      const tick = ticks.at(-1);
      assert.ok(tick, "no poll started");
      for (let i = 0; i <= 8; i += 1) await act(async () => tick());
      assert.equal(
        document.querySelector('[aria-label="Writing insights"]'),
        null,
      );
      assert.match(text(), /Still writing these/);
    } finally {
      globalThis.setInterval = realSetInterval;
    }
  });
});
