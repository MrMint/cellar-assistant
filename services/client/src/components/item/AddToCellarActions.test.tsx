/**
 * F-125 (H5-84, Cellars-Bottles `nocellar`): with no cellar of the viewer's
 * the add sheet draws the board's empty frame — "No cellar yet", "Make one,
 * then add this." and one solid Make a cellar to New cellar — and offers no
 * add, so nothing can be written anywhere.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/beers/b1" });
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

const mutations: string[] = [];
/** F-202: the item's vintage as `ItemSummary` reads it (null: none). */
let summaryVintage: string | null = null;
const pushed: string[] = [];
// The real module under the stand-ins, so any other import still resolves.
const realUrql = await import("urql");
mock.module("urql", () => ({
  ...realUrql,
  useQuery: () => [
    {
      data:
        summaryVintage === null
          ? undefined
          : {
              item: {
                __typename: "QueryItemSuccess",
                data: { __typename: "Wine", id: "w1", vintage: summaryVintage },
              },
            },
      fetching: false,
    },
    () => {},
  ],
  useMutation: (doc: { definitions: { name?: { value: string } }[] }) => [
    { fetching: false },
    async () => {
      mutations.push(doc.definitions[0]?.name?.value ?? "");
      return {};
    },
  ],
  useClient: () => ({}),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({
    refresh: () => {},
    push: (href: string) => pushed.push(href),
    replace: () => {},
  }),
  usePathname: () => "/beers/b1",
  useSearchParams: () => new URLSearchParams(),
}));

/** What the server is sent, and what it answers to each. */
let writes: { batchId: string; quantity: number }[] = [];
let answers: unknown[] = [];
const realBatch = await import("@/components/capture/which-one/add-batch");
mock.module("@/components/capture/which-one/add-batch", () => ({
  ...realBatch,
  addBatch: async (
    _: unknown,
    input: { batchId: string; quantity: number },
  ) => {
    writes.push({ batchId: input.batchId, quantity: input.quantity });
    return answers.shift();
  },
  makeItCount: async (_: unknown, batchId: string, quantity: number) => {
    writes.push({ batchId, quantity });
    return answers.shift();
  },
  countAfterLoss: async () => counts.shift() ?? null,
}));

/** What each look after a lost answer finds; none is one that failed too. */
let counts: (number | null)[] = [];

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AddToCellarSheet } = await import("./AddToCellarActions");

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  mutations.length = 0;
  writes = [];
  answers = [];
  counts = [];
  pushed.length = 0;
  summaryVintage = null;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

const dialog = () => document.querySelector('[role="dialog"]');

describe("the add sheet with no cellar (F-125)", () => {
  test("draws No cellar yet with Make a cellar, and no add", async () => {
    await act(async () => {
      root.render(
        <AddToCellarSheet
          open
          onOpenChange={() => {}}
          itemId="b1"
          itemType="BEER"
          cellars={[]}
        />,
      );
    });
    const sheet = dialog();
    assert.ok(sheet, "no sheet");
    const text = sheet.textContent ?? "";
    assert.match(text, /No cellar yet/);
    assert.match(text, /Make one, then add this\./);
    const make = [...sheet.querySelectorAll("a")].find(
      (a) => a.textContent === "Make a cellar",
    );
    assert.equal(make?.getAttribute("href"), "/cellars/add");
    assert.doesNotMatch(text, /Add a beer|Add to Cellar/);
    assert.deepEqual(mutations, []);
  });

  test("while the cellars load it says so, not 'no cellar'", async () => {
    await act(async () => {
      root.render(
        <AddToCellarSheet
          open
          onOpenChange={() => {}}
          itemId="b1"
          itemType="BEER"
          cellars={undefined}
        />,
      );
    });
    const text = dialog()?.textContent ?? "";
    assert.match(text, /Finding your cellars/);
    assert.doesNotMatch(text, /No cellar yet/);
  });
});

/**
 * F-202 (V2-fid-20, Cellars-desktop `item-add`): a dated item's add draws the
 * board's vintage strip above Bottles — this vintage, Other vintage, NV —
 * and no "Other vintage" button beside the commit. Picking a segment never
 * leaves the dialog; only the commit does, and its words say where it goes.
 */
describe("the add sheet's vintage strip (F-202)", () => {
  const cellars = [{ id: "home", name: "Home Cellar", itemCount: 29 }];
  const sheet = async () => {
    await act(async () => {
      root.render(
        <AddToCellarSheet
          open
          onOpenChange={() => {}}
          itemId="w1"
          itemType="WINE"
          cellars={cellars}
          cellarId="home"
        />,
      );
    });
  };
  const radios = () => [
    ...(dialog()?.querySelectorAll<HTMLElement>('[role="radio"]') ?? []),
  ];
  const buttons = () => [
    ...(dialog()?.querySelectorAll<HTMLButtonElement>("button") ?? []),
  ];
  const named = (name: string) =>
    buttons().find((b) => b.textContent?.trim() === name);

  test("a dated item: 2019 / Other vintage / NV above the count, 2019 picked", async () => {
    summaryVintage = "2019-01-01";
    await sheet();
    const group = dialog()?.querySelector('[role="radiogroup"]');
    assert.equal(group?.getAttribute("aria-label"), "Vintage");
    assert.deepEqual(
      radios().map((r) => r.textContent?.trim()),
      ["2019", "Other vintage", "NV"],
    );
    assert.equal(radios()[0]?.getAttribute("aria-checked"), "true");
    // R-491: as wide as their words, not thirds, so the middle one is whole.
    assert.match(group?.className ?? "", /slot=segment\]\]:flex-auto/);
    // Above the count row, in the board's order.
    const text = dialog()?.textContent ?? "";
    assert.ok(text.indexOf("Vintage") < text.indexOf("Already open"));
    const count = dialog()?.querySelector(
      'fieldset[aria-label="How many bottles"]',
    );
    assert.ok(count && group);
    assert.ok(
      group.compareDocumentPosition(count) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    // The commit stands alone: no Other vintage button in the footer.
    const plain = buttons().filter(
      (b) =>
        b.getAttribute("role") !== "radio" &&
        b.textContent?.trim() === "Other vintage",
    );
    assert.equal(plain.length, 0);
    assert.ok(named("Add the 2019"));
  });

  test("F-258 (V3-fid-8): Cancel sits beside the commit, and closes without adding", async () => {
    summaryVintage = "2019-01-01";
    const changes: boolean[] = [];
    await act(async () => {
      root.render(
        <AddToCellarSheet
          open
          onOpenChange={(next) => changes.push(next)}
          itemId="w1"
          itemType="WINE"
          cellars={cellars}
          cellarId="home"
        />,
      );
    });
    const cancel = named("Cancel");
    const commit = named("Add the 2019");
    assert.ok(cancel, "a Cancel in the footer");
    assert.ok(commit);
    assert.equal(cancel.parentElement, commit.parentElement, "side by side");
    assert.ok(
      cancel.compareDocumentPosition(commit) & Node.DOCUMENT_POSITION_FOLLOWING,
      "Cancel, then the commit",
    );
    await act(async () => cancel.click());
    assert.deepEqual(changes, [false]);
    assert.deepEqual(pushed, [], "nothing added, nowhere sent");
  });

  test("Other vintage changes the commit, not the page; the commit opens Add", async () => {
    summaryVintage = "2019-01-01";
    await sheet();
    await act(async () => {
      radios()[1]?.click();
    });
    assert.deepEqual(pushed, [], "picking a segment never navigates");
    assert.equal(radios()[1]?.getAttribute("aria-checked"), "true");
    assert.equal(named("Add the 2019"), undefined);
    const commit = named("Find the other vintage");
    assert.ok(commit, "the commit says where it goes");
    await act(async () => commit.click());
    assert.deepEqual(pushed, ["/cellars/home/wines/add"]);
    assert.deepEqual(mutations, []);
  });

  test("NV: the commit finds the non-vintage wine", async () => {
    summaryVintage = "2019-01-01";
    await sheet();
    await act(async () => {
      radios()[2]?.click();
    });
    assert.deepEqual(pushed, []);
    assert.ok(named("Find the NV"));
  });

  test("F-243: the NV segment is read as 'NV, non-vintage'", async () => {
    summaryVintage = "2019-01-01";
    await sheet();
    assert.equal(radios()[2]?.getAttribute("aria-label"), "NV, non-vintage");
    assert.equal(radios()[2]?.textContent?.trim(), "NV");
  });

  test("an undated item draws no strip", async () => {
    await sheet();
    assert.equal(radios().length, 0);
    assert.ok(named("Add a bottle"));
  });
});

/**
 * R-342: an add refreshes the page under the sheet, which hands it the same
 * cellars in a new array. What went in, its batch and the number stay.
 */
describe("the add sheet while its cellars are read again (R-342)", () => {
  const list = (...ids: string[]) =>
    ids.map((id) => ({ id, name: `${id} cellar`, itemCount: 1 }));
  const draw = (
    cellars: ReturnType<typeof list> | undefined,
    { open = true, cellarId = "home" as string | null } = {},
  ) =>
    act(async () => {
      root.render(
        <AddToCellarSheet
          open={open}
          onOpenChange={() => {}}
          itemId="b1"
          itemType="BEER"
          cellars={cellars}
          cellarId={cellarId}
        />,
      );
    });
  const press = async (name: string) => {
    const found = [
      ...(dialog()?.querySelectorAll<HTMLButtonElement>("button") ?? []),
    ].find((b) => b.textContent?.trim() === name);
    assert.ok(found, `no "${name}" in: ${dialog()?.textContent}`);
    await act(async () => found.click());
  };
  const text = () => dialog()?.textContent ?? "";

  test("a lost answer and another number: Make it n, never a second set", async () => {
    await draw(list("home"));
    answers = [
      { ok: false, error: { code: "NETWORK", reason: null } },
      {
        ok: true,
        data: { id: "batch", bottlesDone: 1, cellars: [] },
      },
      { ok: true, data: { id: "batch", bottlesDone: 6, cellars: [] } },
    ];
    await press("Add a beer");
    await draw(list("home"));
    await press("6");
    await press("Add 6 beers");
    await draw(list("home"));
    assert.match(text(), /went into home cellar the first time/);
    await press("Make it 6");
    assert.equal(writes.length, 3);
    assert.equal(writes[1]?.batchId, writes[0]?.batchId);
    assert.deepEqual(writes[2], { batchId: "batch", quantity: 6 });
  });

  test("R-422: Make it n whose answer is lost says no number until it is counted", async () => {
    const lost = { ok: false, error: { code: "TRANSPORT", reason: null } };
    await draw(list("home"));
    answers = [
      { ok: true, data: { id: "batch", bottlesDone: 1, cellars: [] } },
      lost,
      lost,
    ];
    await press("6");
    await press("Add 6 beers");
    assert.match(text(), /1 beer went into home cellar the first time/);
    // It went through: the look finds six, and there is nothing left to do.
    counts = [4];
    await press("Make it 6");
    assert.match(text(), /4 beers went into home cellar/);
    counts = [null];
    await press("Make it 6");
    assert.match(text(), /Checking how many are in home cellar/);
    assert.doesNotMatch(text(), /4 beers went/);
  });

  test("a cellar that is gone can't be added to; opening again starts over", async () => {
    await draw(list("home", "lake"));
    await press("6");
    await draw(list("lake"));
    assert.match(text(), /lake cellar/);
    assert.match(text(), /Add 6 beers/);
    await draw(list("home", "lake"), { open: false });
    await draw(list("home", "lake"));
    assert.match(text(), /home cellar/);
    assert.match(text(), /Add a beer/);
  });

  test("cellars that come after it opened: the page's is picked", async () => {
    await draw(undefined);
    await draw(list("lake", "home"));
    assert.match(text(), /home cellar/);
  });
});
