/**
 * The item page's bottle block (RA-14): the status on one line with one
 * Check in, the read-only level, a row per bottle with one act (Open one,
 * Steep…, Put back), the inline Finished it?, the cellar row, and the This
 * bottle sheet a row opens.
 *
 * X09: Pour is X03's Pour sheet, and it outlives the row it was opened from.
 *
 * The last pour finishes a bottle, which takes it out of `myBottles` (bottles
 * still in the cellar) on the refresh that follows. The sheet must stay
 * mounted — it goes on to the rating and the tier-list bands, and it owns the
 * finish's Undo toast — rather than go with the row, so it lives in the
 * page's `ItemActionsProvider`, above the rows.
 *
 * urql, the router and toasts are stood in for; the sheet is the real one.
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

// L02: the selected bottle's freshness reads this; Save lands in `updates`.
let queryData: unknown;
const updates: unknown[] = [];
mock.module("urql", () => ({
  useQuery: () => [{ data: queryData, fetching: false }, () => {}],
  useMutation: () => [
    {},
    async (variables: unknown) => {
      updates.push(variables);
      return {
        data: {
          updateCellarItem: { __typename: "CellarItem", id: "b-1" },
          checkIn: { __typename: "CheckIn", id: "k-1" },
          openCellarItem: { __typename: "CellarItem", id: "b-1" },
          emptyCellarItem: { __typename: "CellarItem", id: "b-1" },
          setCellarItemPercentage: undefined,
          removeItemFromCellar: { __typename: "RemovedCellarItem", id: "b-1" },
        },
      };
    },
  ],
  useClient: () => ({}),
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
const toasts: string[] = [];
mock.module("@/components/app/notify", () => ({
  notify: (message: string) => {
    toasts.push(message);
    return message;
  },
  dismissNotification: () => {},
  UNDO_TOAST_MS: 5000,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { YourBottles } = await import("./YourBottles");
const { ItemActionsProvider } = await import("./ItemActions");
const { DeleteBottleDialog } = await import("./DeleteBottleDialog");
const { PaneRefreshProvider } = await import("./parts/pane-refresh");
const { useItemActions } = await import("./ItemActions");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  queryData = undefined;
  updates.length = 0;
  toasts.length = 0;
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const open: {
  id: string;
  cellarId: string;
  cellarName: string;
  openAt: string | null;
  emptyAt: string | null;
  percentageRemaining: number;
  levelBeforeEmpty?: number | null;
} = {
  id: "b-1",
  cellarId: "c-1",
  cellarName: "Garage",
  openAt: "2026-10-01T00:00:00Z",
  emptyAt: null,
  percentageRemaining: 60,
};

const render = async (bottles: (typeof open)[], selectedId?: string) => {
  await act(async () => {
    root.render(
      <ItemActionsProvider
        subject={{ itemType: "TEA", itemId: "t-1", itemName: "Sencha" }}
        defaultBottle={null}
      >
        <YourBottles
          itemType="TEA"
          itemName="Sencha"
          bottles={bottles}
          selectedId={selectedId}
        />
      </ItemActionsProvider>,
    );
    await settle();
  });
};

const pourSheet = () =>
  [...document.querySelectorAll('[role="dialog"]')].find((el) =>
    /Pour|Steep/.test(el.textContent ?? ""),
  );
const buttonNamed = (name: string | RegExp) =>
  [...document.querySelectorAll("button")].find((b) =>
    typeof name === "string"
      ? b.textContent?.trim() === name
      : name.test(b.textContent ?? ""),
  );
const status = () =>
  document.querySelector('[data-slot="bottle-status"]')?.textContent ?? "";
const click = async (el: HTMLElement | undefined | null) => {
  assert.ok(el, "nothing to click");
  await act(async () => {
    el.click();
    await settle();
  });
};

describe("the block's status and level (RA-14, ITM-25, A11Y-14)", () => {
  test("an open bottle: its level alone, a read-only ten-cell gauge, no slider", async () => {
    await render([open]);
    assert.equal(status(), "60% left");
    const level = document.querySelector('[data-slot="bottle-level"]');
    assert.equal(level?.getAttribute("role"), "img");
    assert.equal(level?.getAttribute("aria-label"), "60% left");
    assert.equal(document.querySelector('[role="slider"]'), null);
    // ITM-26: no drinking-window card in the block.
    assert.equal(document.querySelector('[data-slot="drinking-window"]'), null);
  });

  test("no heading: the block is named, and has no Your bottles title", async () => {
    await render([open]);
    const block = document.querySelector('[data-slot="your-bottles"]');
    assert.equal(block?.getAttribute("aria-label"), "In your cellar");
    assert.equal(block?.querySelector("h2"), null);
  });
});

describe("Your bottles' Pour (X09 + X03)", () => {
  test("Steep… opens X03's sheet, which outlives the bottle leaving the list", async () => {
    await render([open]);
    // W-20: a tea is steeped.
    await click(buttonNamed("Steep…"));
    const sheet = pourSheet();
    assert.ok(sheet, "no Pour sheet");
    // X03's sheet: the glass presets, and the pour button itself.
    assert.match(sheet.textContent ?? "", /Cup/);
    assert.ok(sheet.querySelector('[data-slot="pour-submit"]'));

    // The refresh after the last pour finished it no longer lists it.
    await render([]);
    assert.ok(pourSheet(), "the Pour sheet went with the last row");
    assert.equal(document.querySelector('[data-slot="your-bottle"]'), null);
  });

  test("none (ITM-37, ITM-38): No bags, Check in stays, no rows, no sheet open", async () => {
    await render([]);
    assert.equal(status(), "No bags");
    assert.ok(buttonNamed("Check in"), "an unowned item keeps Check in");
    assert.equal(document.querySelector('[data-slot="your-bottle"]'), null);
    // F-125 / H5-150: with no cellar the act is still Add a bag; the sheet
    // it opens is the door to New cellar.
    assert.match(
      document.querySelector('[data-slot="your-bottles-empty"]')?.textContent ??
        "",
      /Add a bag/,
    );
    assert.equal(pourSheet(), undefined);
  });

  test("H5-150: with no cellar, Add a bag opens the add sheet at its New cellar door (F-125)", async () => {
    await render([]);
    const add = buttonNamed("Add a bag");
    assert.ok(add, "no Add a bag with no cellar");
    assert.equal(add.getAttribute("aria-haspopup"), "dialog");
    assert.equal(document.querySelector('a[href="/cellars"]'), null);
    await act(async () => {
      add.click();
      await settle();
    });
    const sheet = [...document.querySelectorAll('[role="dialog"]')].find((el) =>
      /No cellar yet/.test(el.textContent ?? ""),
    );
    assert.ok(sheet, "Add a bag opened no sheet");
    assert.ok(
      sheet.querySelector('a[href="/cellars/add"]'),
      "the sheet's door to New cellar",
    );
  });
});

describe("Check in (ITM-4, O-1)", () => {
  test("one solid Check in, and no second logging verb", async () => {
    await render([open, { ...open, id: "b-2", openAt: null }]);
    const buttons = [...document.querySelectorAll("button")].filter(
      (b) => b.textContent === "Check in",
    );
    assert.equal(buttons.length, 1);
    assert.equal(buttonNamed(/^Log/), undefined, "no Log… beside Check in");
  });

  test("Check in opens the Check in sheet and writes nothing yet", async () => {
    await render([open]);
    await click(buttonNamed("Check in"));
    assert.ok(document.querySelector('[role="dialog"]'), "no sheet opened");
    assert.equal(updates.length, 0);
  });
});

describe("rows and their one act (ITM-3, ITM-27, ITM-29, ITM-32)", () => {
  test("two sealed: 2 sealed, one row of 2 bags, Open one opens one with Undo", async () => {
    const sealed = { ...open, openAt: null, percentageRemaining: 100 };
    await render([sealed, { ...sealed, id: "b-2" }]);
    assert.equal(status(), "2 sealed");
    const rows = document.querySelectorAll('[data-slot="your-bottle"]');
    assert.equal(rows.length, 1);
    assert.match(rows[0]?.textContent ?? "", /2 bags/);
    assert.equal(buttonNamed("Steep…"), undefined, "no Pour on sealed");
    await click(buttonNamed("Open one"));
    assert.deepEqual(updates, [{ cellarId: "c-1", cellarItemId: "b-1" }]);
    assert.deepEqual(toasts, ["Opened Sencha"]);
  });

  test("a finished bottle stays as a row with Put back, which puts it back", async () => {
    const finished = {
      ...open,
      id: "b-9",
      emptyAt: "2026-10-02T00:00:00Z",
      percentageRemaining: 0,
      levelBeforeEmpty: 40,
    };
    await render([finished, open], "b-9");
    assert.equal(status(), "60% left", "the live bottle leads");
    await click(buttonNamed("Put back"));
    assert.deepEqual(updates.at(-1), {
      cellarId: "c-1",
      cellarItemId: "b-9",
      input: { emptyAt: null, percentageRemaining: 40 },
    });
    assert.deepEqual(toasts, ["Put back · 40% left"]);
  });

  test("Put back on a bottle poured to 0 brings a drop back, never full, and toasts (W2-14)", async () => {
    const finished = {
      ...open,
      id: "b-9",
      emptyAt: "2026-10-02T00:00:00Z",
      percentageRemaining: 0,
      levelBeforeEmpty: 0,
    };
    await render([finished]);
    await click(buttonNamed("Put back"));
    assert.deepEqual(updates, [
      {
        cellarId: "c-1",
        cellarItemId: "b-9",
        input: { emptyAt: null, percentageRemaining: 5 },
      },
    ]);
    assert.deepEqual(toasts, ["Put back · a drop left"]);
  });

  test("a row is named as the board writes it: title, sub-line, hint (W2-15, H5-89)", async () => {
    await render([
      { ...open, location: "Rack A" } as typeof open,
      {
        ...open,
        id: "b-2",
        openAt: null,
        percentageRemaining: 100,
        createdAt: "2025-10-09T12:00:00Z",
      } as typeof open,
    ]);
    const [opened, sealed] = [
      ...document.querySelectorAll('[data-slot="your-bottle"]'),
    ];
    const openedName =
      opened?.querySelector("button")?.getAttribute("aria-label") ?? "";
    assert.match(
      openedName,
      /^This bag, opened \S+ \d+(, \d{4})? · Rack A\. Dates, price, where it lives$/,
    );
    assert.doesNotMatch(openedName, / \./, "no stray ' .'");
    // The open row leads, so only it names where the bottle lives.
    assert.match(opened?.textContent ?? "", /Opened .* · Rack A/);
    assert.match(sealed?.textContent ?? "", /Added /);
    assert.doesNotMatch(sealed?.textContent ?? "", /Rack A/);
    assert.match(
      sealed?.querySelector("button")?.getAttribute("aria-label") ?? "",
      /^This bag, added Oct 9, 2025\. Dates, price, where it lives$/,
    );
  });

  test("a sealed bottle alone reads Added <date> · <location> (H5-89)", async () => {
    await render([
      {
        ...open,
        openAt: null,
        percentageRemaining: 100,
        createdAt: "2025-10-09T12:00:00Z",
        location: "Rack A",
      } as typeof open,
    ]);
    const row = document.querySelector('[data-slot="your-bottle"]');
    assert.match(row?.textContent ?? "", /Added .*2025.* · Rack A/);
  });

  test("the cellar row counts this item there and opens that shelf", async () => {
    await render([open, { ...open, id: "b-2", openAt: null }]);
    const cellar = document.querySelector<HTMLAnchorElement>(
      '[data-slot="bottle-cellar"]',
    );
    assert.equal(cellar?.getAttribute("href"), "/cellars/c-1");
    assert.match(cellar?.textContent ?? "", /Garage.*2 bags/);
  });
});

describe("Finished it? in the block (ITM-28)", () => {
  const empty = { ...open, percentageRemaining: 0 };

  test("at 0%: the status asks, Check in steps aside; Not yet keeps a drop of this bottle, with Undo", async () => {
    await render([empty]);
    assert.equal(status(), "Finished it?");
    assert.equal(buttonNamed("Check in"), undefined);
    await click(buttonNamed("Not yet"));
    assert.equal(status(), "0% left");
    assert.deepEqual(updates, [
      {
        cellarId: "c-1",
        cellarItemId: "b-1",
        input: { percentageRemaining: 5 },
      },
    ]);
    assert.deepEqual(toasts, ["Kept · a drop left"]);
  });

  test("Finished finishes that bottle, then opens How was it? (FI2-7)", async () => {
    await render([empty]);
    await click(buttonNamed("Finished"));
    assert.deepEqual(updates[0], { cellarId: "c-1", cellarItemId: "b-1" });
    assert.match(document.body.textContent ?? "", /How was it\?/);
    assert.equal(
      updates.some((u) => (u as { input?: unknown }).input !== undefined),
      false,
      "rating opens; no level is written",
    );
  });
});

const sealedRed = {
  cellar: {
    __typename: "Cellar",
    id: "c-1",
    item: {
      __typename: "CellarItem",
      id: "b-1",
      openAt: null,
      emptyAt: null,
      packagedOn: null,
      acquiredOn: "2026-01-10",
      drinkFrom: null,
      drinkUntil: null,
      priceAmount: null,
      priceCurrency: null,
      location: null,
      item: {
        __typename: "Wine",
        id: "w-1",
        type: "WINE",
        wineStyle: "RED",
        vintage: "2020-01-01",
      },
    },
  },
};

const typeInto = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

describe("This bottle (ITM-74)", () => {
  const rowButton = () =>
    document.querySelector<HTMLButtonElement>(
      '[data-slot="your-bottle"] button[aria-haspopup="dialog"]',
    );

  test("the row opens the sheet: Added, Opened, the window, the cellar row", async () => {
    queryData = sealedRed;
    await render([{ ...open, openAt: null }]);
    await click(rowButton());
    const sheet = document.querySelector('[role="dialog"]');
    assert.match(sheet?.textContent ?? "", /This bag/);
    for (const label of ["Added", "Opened", "Best from", "Best by"]) {
      assert.match(sheet?.textContent ?? "", new RegExp(label));
    }
    assert.match(sheet?.textContent ?? "", /In Garage/);
    assert.equal(
      (document.querySelector("#fresh-acquiredOn") as HTMLInputElement).value,
      "2026-01-10",
    );
    // FI2-26: the fields read as the board writes a day, or Choose.
    const days = [...document.querySelectorAll('[data-slot="day-field"]')].map(
      (el) => el.textContent?.trim(),
    );
    assert.equal(days.length, 4);
    assert.match(days[0] ?? "", /^Jan 10(, 2026)?$/);
    assert.deepEqual(days.slice(1), ["Choose", "Choose", "Choose"]);
  });

  test("Save sends only what changed", async () => {
    queryData = sealedRed;
    await render([{ ...open, openAt: null }]);
    await click(rowButton());
    const where = document.querySelector<HTMLInputElement>("#fresh-location");
    assert.ok(where, "no sheet");
    await act(async () => {
      typeInto(where, "Rack B");
      await settle();
    });
    await click(buttonNamed("Save"));
    assert.deepEqual(updates, [
      { cellarId: "c-1", cellarItemId: "b-1", input: { location: "Rack B" } },
    ]);
  });
});

describe("Delete this bottle (Cellars-Bottles 22)", () => {
  test("deleting it raises the board's Bottle deleted toast (F-153)", async () => {
    await act(async () => {
      root.render(
        <DeleteBottleDialog
          open
          onOpenChange={() => {}}
          itemType="TEA"
          itemName="Sencha"
          cellarId="c-1"
          bottleId="b-1"
          bottle={{ openAt: null, emptyAt: null, percentageRemaining: 100 }}
        />,
      );
      await settle();
    });
    const del = [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Delete",
    );
    assert.ok(del, "no Delete button");
    await act(async () => {
      del.click();
      await settle();
    });
    assert.deepEqual(updates.at(-1), { cellarId: "c-1", cellarItemId: "b-1" });
    assert.deepEqual(toasts, ["Bottle deleted"]);
  });
});

describe("Delete confirm sub-line (ITM-34)", () => {
  const sublineText = async (createdAt?: string): Promise<string | null> => {
    const { deleteSubline } = await import("./DeleteBottleDialog");
    await act(async () => {
      root.render(
        <p>
          {deleteSubline({
            openAt: null,
            emptyAt: null,
            percentageRemaining: 100,
            createdAt,
          })}
        </p>,
      );
      await settle();
    });
    return container.textContent;
  };

  test("the state and the day it was added, with the year when not this year", async () => {
    const thisYear = new Date().getFullYear();
    assert.equal(
      await sublineText(new Date(2025, 9, 9, 12).toISOString()),
      "Sealed · Oct 9, 2025",
    );
    assert.equal(
      await sublineText(new Date(thisYear, 1, 3, 12).toISOString()),
      "Sealed · Feb 3",
    );
    // No date read: the state alone, never a blank fact.
    assert.equal(await sublineText(), "Sealed");
  });
});

describe("ItemActions changed (H-105)", () => {
  test("after a pour or log, the pane re-reads through useRefreshAfterWrite", async () => {
    let paneReads = 0;
    const Probe = () => {
      const actions = useItemActions();
      return (
        <button type="button" data-testid="probe" onClick={actions?.changed}>
          go
        </button>
      );
    };
    await act(async () => {
      root.render(
        <PaneRefreshProvider
          value={() => {
            paneReads += 1;
          }}
        >
          <ItemActionsProvider
            subject={{ itemType: "TEA", itemId: "t-1", itemName: "Sencha" }}
            defaultBottle={null}
          >
            <Probe />
          </ItemActionsProvider>
        </PaneRefreshProvider>,
      );
      await settle();
    });
    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('[data-testid="probe"]')
        ?.click();
      await settle();
    });
    assert.equal(paneReads, 1);
  });
});
