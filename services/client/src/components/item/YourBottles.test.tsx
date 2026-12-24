/**
 * F-267 (V3-fid-12, Home-desktop `search`): in the search pane's lead the
 * bottle block reads "In your cellars" first, with its rows, and the bottle
 * state (percent left, its level) after them. The item page keeps its order.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/teas/t-1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

/** Each write sent: its operation and input. */
const writes: [string, unknown][] = [];
let refuseAfter = Number.POSITIVE_INFINITY;
let refusal = "FORBIDDEN";
/** The level the server says a bottle has after a write that names none. */
let keptLevel = 40;
const toasts: { message: string; undo?: () => void }[] = [];
mock.module("@/components/app/notify", () => ({
  UNDO_TOAST_MS: 5000,
  dismissNotification: () => {},
  notify: (message: string, options?: { undo?: () => void }) => {
    toasts.push({ message, undo: options?.undo });
  },
}));
let queryData: unknown;
/** Reads made again, past the ones a page opens with. */
let reads = 0;
mock.module("urql", () => ({
  createRequest: () => ({ key: 1 }),
  useQuery: ({ pause }: { pause?: boolean }) => [
    { data: pause === true ? undefined : queryData, fetching: false },
    () => {},
  ],
  useMutation: (doc: unknown) => [
    {},
    async (vars: { input?: unknown }) => {
      const op =
        (doc as { definitions?: { name?: { value?: string } }[] })
          .definitions?.[0]?.name?.value ?? "";
      writes.push([op, vars.input]);
      const bottle =
        writes.length > refuseAfter
          ? { __typename: "RefusedError", message: "no", code: refusal }
          : {
              __typename: "CellarItem",
              id: "b-1",
              percentageRemaining:
                (vars.input as { percentageRemaining?: number } | undefined)
                  ?.percentageRemaining ?? keptLevel,
            };
      return { data: { updateCellarItem: bottle, emptyCellarItem: bottle } };
    },
  ],
  useClient: () => ({
    // What `useReread` asks of it.
    operations$: () => {},
    createRequestOperation: () => ({ key: 1 }),
    reexecuteOperation: () => {},
    query: () => ({
      toPromise: async () => {
        reads += 1;
        return { data: undefined };
      },
      subscribe: (see: (answer: object) => void) => {
        see({});
        return { unsubscribe: () => {} };
      },
    }),
  }),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({
    refresh: () => {},
    push: () => {},
    replace: () => {},
    prefetch: () => {},
    back: () => {},
  }),
  usePathname: () => "/teas/t-1",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { YourBottles } = await import("./YourBottles");
const { ItemActionsProvider } = await import("./ItemActions");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const open = {
  id: "b-1",
  cellarId: "c-1",
  cellarName: "Garage",
  openAt: "2026-10-01T00:00:00Z",
  emptyAt: null,
  percentageRemaining: 60,
};

const render = async (cellarsFirst: boolean) => {
  await act(async () => {
    root.render(
      <ItemActionsProvider
        subject={{ itemType: "TEA", itemId: "t-1", itemName: "Sencha" }}
        defaultBottle={null}
      >
        <YourBottles
          itemType="TEA"
          itemName="Sencha"
          bottles={[open]}
          hideCheckIn={cellarsFirst}
          cellarsFirst={cellarsFirst}
        />
      </ItemActionsProvider>,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
};

/** The block's parts in document order. */
const order = () =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '[data-slot="your-bottles"] :is(h3, [data-slot="bottle-status"], [data-slot="bottle-level"], [data-slot="your-bottle"])',
    ),
  ].map((el) => (el.tagName === "H3" ? "heading" : (el.dataset.slot ?? "")));

describe("the search pane's bottle block (F-267)", () => {
  test("In your cellars and its rows come before the bottle state", async () => {
    await render(true);
    const heading = document.querySelector('[data-slot="your-bottles"] h3');
    assert.equal(heading?.textContent, "In your cellars");
    assert.deepEqual(order(), [
      "heading",
      "your-bottle",
      "bottle-status",
      "bottle-level",
    ]);
  });

  test("the item page keeps its order: the state, then the rows, no heading", async () => {
    await render(false);
    assert.deepEqual(order(), ["bottle-status", "bottle-level", "your-bottle"]);
  });
});

describe("the pane's bottle acts (F-270, Cellars-desktop shelf-pane)", () => {
  const renderPane = async (paired: boolean) => {
    await act(async () => {
      root.render(
        <ItemActionsProvider
          subject={{ itemType: "TEA", itemId: "t-1", itemName: "Sencha" }}
          defaultBottle={null}
        >
          <YourBottles
            itemType="TEA"
            itemName="Sencha"
            bottles={[open]}
            paired={paired}
          />
        </ItemActionsProvider>,
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };
  const labels = (el: Element | null) =>
    [...(el?.querySelectorAll("button") ?? [])].map((b) =>
      (b.textContent ?? "").trim(),
    );

  test("Check in and the lead bottle's act sit side by side under the level", async () => {
    await renderPane(true);
    const status = document.querySelector('[data-slot="bottle-status"]');
    assert.deepEqual(labels(status?.parentElement ?? null), []);
    const acts = document.querySelector('[data-slot="bottle-acts"]');
    assert.deepEqual(labels(acts), ["Check in", "Steep…"]);
    const level = document.querySelector('[data-slot="bottle-level"]');
    assert.ok(
      level !== null &&
        acts !== null &&
        level.compareDocumentPosition(acts) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    // One act per bottle: the row no longer repeats it.
    const row = document.querySelector('[data-slot="your-bottle"]');
    assert.ok(!labels(row).includes("Steep…"));
  });

  test("the item page keeps Check in beside the % left line", async () => {
    await renderPane(false);
    const status = document.querySelector('[data-slot="bottle-status"]');
    assert.deepEqual(labels(status?.parentElement ?? null), ["Check in"]);
    assert.equal(document.querySelector('[data-slot="bottle-acts"]'), null);
  });
});

describe("R-399: more of it than the page reads", () => {
  test("the status and the cellar say what the server counted", async () => {
    queryData = {
      item: {
        __typename: "QueryItemSuccess",
        data: {
          __typename: "Beer",
          id: "t-1",
          myBottleCounts: {
            edges: [{ node: { cellarId: "c-1", sealed: 56, open: 0 } }],
          },
        },
      },
    };
    const fifty = Array.from({ length: 50 }, (_, n) => ({
      ...open,
      id: `b-${n}`,
      openAt: null,
      percentageRemaining: 100,
    }));
    await act(async () => {
      root.render(
        <ItemActionsProvider
          subject={{ itemType: "BEER", itemId: "t-1", itemName: "Geuze" }}
          defaultBottle={null}
        >
          <YourBottles
            itemType="BEER"
            itemName="Geuze"
            bottles={fifty}
            total={56}
          />
        </ItemActionsProvider>,
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    queryData = undefined;
    const text = (slot: string) =>
      document.querySelector(`[data-slot="${slot}"]`)?.textContent ?? "";
    assert.equal(text("bottle-status"), "56 sealed");
    assert.match(text("bottle-cellar"), /56 beers/);
    assert.match(text("your-bottles"), /Showing the first 50 of 56 beers/);
    assert.doesNotMatch(text("your-bottles"), /\b50 beers/);
  });

  test("R-424: one moved to another cellar has them counted again", async () => {
    const show = (cellarId: string) =>
      act(async () => {
        root.render(
          <ItemActionsProvider
            subject={{ itemType: "BEER", itemId: "t-1", itemName: "Geuze" }}
            defaultBottle={null}
          >
            <YourBottles
              itemType="BEER"
              itemName="Geuze"
              bottles={[{ ...open, cellarId }]}
              total={56}
            />
          </ItemActionsProvider>,
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    await show("c-1");
    reads = 0;
    await show("c-1");
    assert.equal(reads, 0);
    await show("c-2");
    assert.equal(reads, 1);
  });
});

describe("This bottle, one of several (V1-34)", () => {
  const openRow = async (bottles: (typeof open)[]) => {
    await act(async () => {
      root.render(
        <ItemActionsProvider
          subject={{ itemType: "TEA", itemId: "t-1", itemName: "Sencha" }}
          defaultBottle={null}
        >
          <YourBottles itemType="TEA" itemName="Sencha" bottles={bottles} />
        </ItemActionsProvider>,
      );
    });
    await act(async () => {
      document
        .querySelector<HTMLButtonElement>(
          '[data-slot="your-bottle"] button[aria-haspopup="dialog"]',
        )
        ?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    return document.querySelector('[role="dialog"]')?.textContent ?? "";
  };

  test("says it changes this one and not the others still held", async () => {
    const others = ["b-2", "b-3"].map((id) => ({ ...open, id }));
    const finished = {
      ...open,
      id: "b-4",
      emptyAt: "2026-10-02T00:00:00Z",
    } as unknown as typeof open;
    assert.match(
      await openRow([open, ...others, finished]),
      /Changes this one, not your other 2 bags\./,
    );
  });
  test("holding one, it says nothing of others", async () => {
    const text = await openRow([open]);
    assert.match(text, /This bag/);
    assert.doesNotMatch(text, /not your other/);
  });
});

describe("Undo of Put back (R-13)", () => {
  const finished = {
    ...open,
    openAt: null,
    emptyAt: "2026-05-11T18:00:00.000Z",
    percentageRemaining: 0,
    levelBeforeEmpty: 40,
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  const putBackThenUndo = async (
    refusedFrom?: number,
    bottle: Omit<typeof finished, "openAt"> & {
      openAt: string | null;
    } = finished,
  ) => {
    writes.length = 0;
    toasts.length = 0;
    refuseAfter = refusedFrom ?? Number.POSITIVE_INFINITY;
    await act(async () => {
      root.render(
        <ItemActionsProvider
          subject={{ itemType: "TEA", itemId: "t-1", itemName: "Sencha" }}
          defaultBottle={null}
        >
          <YourBottles
            itemType="TEA"
            itemName="Sencha"
            bottles={[bottle]}
            selectedId="b-1"
          />
        </ItemActionsProvider>,
      );
      await settle();
    });
    await act(async () => {
      [...document.querySelectorAll("button")]
        .find((b) => /Put back/.test(b.textContent ?? ""))
        ?.click();
      await settle();
    });
    await act(async () => {
      toasts[0]?.undo?.();
      await settle();
    });
    refuseAfter = Number.POSITIVE_INFINITY;
  };

  test("finishes it on the day it was finished, sealed or not as it was", async () => {
    await putBackThenUndo();
    assert.deepEqual(writes, [
      ["UpdateCellarItem", { emptyAt: null }],
      ["EmptyCellarItem", undefined],
      [
        "UpdateCellarItem",
        { emptyAt: finished.emptyAt, percentageRemaining: 0, openAt: null },
      ],
    ]);
    assert.equal(toasts.at(-1)?.message, "Change undone");
  });

  test("VP-2: it comes back at the level the server kept, not the one this page read", async () => {
    keptLevel = 25;
    try {
      await putBackThenUndo();
      assert.deepEqual(writes[0], ["UpdateCellarItem", { emptyAt: null }]);
      assert.equal(toasts[0]?.message, "Put back · 25% left");
    } finally {
      keptLevel = 40;
    }
  });

  test("R-278: finished while sealed, it comes back sealed, and says so", async () => {
    keptLevel = 100;
    try {
      await putBackThenUndo(undefined, {
        ...finished,
        openAt: finished.emptyAt,
      });
      assert.deepEqual(writes, [
        ["UpdateCellarItem", { emptyAt: null, openAt: null }],
        ["EmptyCellarItem", undefined],
        [
          "UpdateCellarItem",
          {
            emptyAt: finished.emptyAt,
            percentageRemaining: 0,
            openAt: finished.emptyAt,
          },
        ],
      ]);
      assert.equal(toasts[0]?.message, "Put back · sealed");
    } finally {
      keptLevel = 40;
    }
  });

  test("R-278: one that was open keeps the day it was opened", async () => {
    await putBackThenUndo(undefined, {
      ...finished,
      openAt: "2026-05-01T18:00:00.000Z",
    });
    assert.deepEqual(writes[0], ["UpdateCellarItem", { emptyAt: null }]);
    assert.deepEqual(writes[2], [
      "UpdateCellarItem",
      { emptyAt: finished.emptyAt, percentageRemaining: 0 },
    ]);
    assert.equal(toasts[0]?.message, "Put back · 40% left");
  });

  test("VP-2: a refused Put back (not yours) writes nothing more and says so", async () => {
    await putBackThenUndo(0);
    assert.equal(writes.length, 1);
    assert.match(toasts[0]?.message ?? "", /^Couldn’t put this .* back$/);
  });

  test("XC-1: put back by somebody else already, it says so and offers no Undo", async () => {
    refusal = "CONFLICT";
    try {
      await putBackThenUndo(0);
      assert.deepEqual(writes, [["UpdateCellarItem", { emptyAt: null }]]);
      assert.equal(toasts[0]?.message, "Already put back");
      assert.equal(toasts[0]?.undo, undefined);
    } finally {
      refusal = "FORBIDDEN";
    }
  });

  test("a refused Undo writes no date and says so; a lost date is said too", async () => {
    await putBackThenUndo(1);
    assert.equal(writes.length, 2);
    assert.equal(toasts.at(-1)?.message, "Couldn’t undo that");
    await putBackThenUndo(2);
    assert.equal(toasts.at(-1)?.message, "Finished again, but dated today");
  });
});

describe("VA-2: when to drink several bottles", () => {
  const sealed = (id: string, drinkUntil: string, location?: string) => ({
    id,
    cellarId: "c-1",
    cellarName: "Garage",
    openAt: null,
    emptyAt: null,
    percentageRemaining: 100,
    createdAt: "2026-10-01T00:00:00Z",
    drinkUntil,
    location: location ?? null,
  });
  const draw = async (bottles: ReturnType<typeof sealed>[]) => {
    await act(async () => {
      root.render(
        <YourBottles
          itemId="w-1"
          itemType="WINE"
          itemName="Barolo"
          bottles={bottles}
          freshness={{
            type: "WINE",
            style: "RED",
            form: null,
            vintageYear: null,
          }}
        />,
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const lines = [
      ...document.querySelectorAll<HTMLElement>('[data-slot="bottle-window"]'),
    ];
    return lines.map((line) => [
      line.closest('[data-slot="your-bottle"]') === null ? "block" : "row",
      line.textContent,
    ]);
  };

  test("different dates: each row says its own, the block picks none", async () => {
    const lines = await draw([
      sealed("b-1", "2031-06-30", "Rack B, row 3"),
      sealed("b-2", "2032-01-31"),
      sealed("b-3", "2032-01-31"),
    ]);
    assert.deepEqual(lines, [
      ["row", "Drink by Jun 2031, your date"],
      ["row", "Drink by Jan 2032, your date"],
    ]);
    const names = [
      ...document.querySelectorAll('[data-slot="your-bottle"] > button'),
    ].map((button) => button.getAttribute("aria-label") ?? "");
    assert.match(names[0] ?? "", /Drink by Jun 2031/);
  });

  test("bottles that differ only in their date do not share a row", async () => {
    const lines = await draw([
      sealed("b-1", "2031-06-30"),
      sealed("b-2", "2032-01-31"),
    ]);
    assert.equal(lines.length, 2);
  });

  test("one date for all is said once, in the block", async () => {
    assert.deepEqual(
      await draw([sealed("b-1", "2031-06-30"), sealed("b-2", "2031-06-30")]),
      [["block", "Drink by Jun 2031, your date"]],
    );
  });
});

/**
 * T1: Drink tonight's link lands here with `?act=pour` (`drinkHref`). An open
 * bottle has Pour up at once; a sealed one waits for the tap, which writes.
 */
describe("a link that asks for the pour (?act=pour)", () => {
  const land = async (
    bottle: Omit<typeof open, "openAt"> & { openAt: string | null },
    search: string,
    selectedId: string | null = bottle.id,
  ) => {
    window.history.replaceState({ page: 1 }, "", `/teas/t-1${search}`);
    writes.length = 0;
    await act(async () => {
      root.render(
        <ItemActionsProvider
          subject={{ itemType: "TEA", itemId: "t-1", itemName: "Sencha" }}
          defaultBottle={null}
        >
          <YourBottles
            itemId="t-1"
            itemType="TEA"
            itemName="Sencha"
            bottles={[bottle]}
            selectedId={selectedId}
          />
        </ItemActionsProvider>,
      );
    });
    // The effect runs as `act` ends; what it asks for waits for the history.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
  };
  const pourUp = () => document.querySelector('[role="dialog"]') !== null;

  test("a sealed bottle: Open one has the focus, and nothing is written", async () => {
    await land(
      { ...open, openAt: null, percentageRemaining: 100 },
      "?act=pour",
    );
    assert.ok(!pourUp());
    assert.equal(document.activeElement?.textContent, "Open one");
    assert.equal(window.location.search, "");
    assert.deepEqual(writes, []);
  });

  test("without the request, or a bottle in the address, nothing opens", async () => {
    await land(open, "");
    assert.ok(!pourUp());
    await land(open, "?act=pour", null);
    assert.ok(!pourUp());
  });

  test("an open bottle: Pour is up, and the address no longer asks", async () => {
    await land(open, "?act=pour&from=home");
    assert.ok(pourUp());
    assert.equal(window.location.search, "?from=home");
    assert.deepEqual(writes, []);
  });
});
