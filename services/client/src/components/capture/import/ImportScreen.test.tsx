/**
 * J-44 · Add-desktop `import-map` and the type table, rendered: the file's
 * rows are checked against the catalogue, a matched row adds its item, an
 * unsure one goes to To finish as a draft (no item guessed), and the write
 * goes only into the picked cellar — never a carried id naming someone
 * else's. The table's Return moves to the next row.
 */

import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof document === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const replaced: string[] = [];
const pushes: string[] = [];
let backs = 0;
mock.module("next/navigation", () => ({
  usePathname: () => "/add/import",
  useRouter: () => ({ push() {}, replace() {}, back() {}, refresh() {} }),
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({
    push: (href: string) => pushes.push(href),
    replace: (href: string) => replaced.push(href),
    back: () => {
      backs += 1;
    },
  }),
}));
/** Whether in-app history has a page behind (F-206 sets it). */
let canBack = false;
const realHistory = await import("@/components/app/nav-history");
mock.module("@/components/app/nav-history", () => ({
  ...realHistory,
  canGoBack: () => canBack,
}));
const { takeAddReturn } = await import("../add/cold-add");
type Toast = { title: string; opts: Record<string, unknown> };
const toasts: Toast[] = [];
const realNotify = await import("@/components/app/notify");
mock.module("@/components/app/notify", () => ({
  ...realNotify,
  notify: (title: string, opts: Record<string, unknown> = {}) => {
    toasts.push({ title, opts });
  },
}));
/** How often a write asked the page to be read again. */
let refreshes = 0;
mock.module("@/hooks/useBackgroundRefresh", () => ({
  useBackgroundRefresh: () => () => {
    refreshes += 1;
  },
}));
let wide = true;
mock.module("@/hooks/useMediaQuery", () => ({
  useMediaQuery: () => wide,
  breakpointUp: () => "(min-width: 900px)",
}));

const auth = await import("@/lib/api/auth-client");
const viewer = "viewer-1";
mock.module("@/lib/api/auth-client", () => ({
  ...auth,
  useSession: () => ({
    session: { user: { id: viewer } },
    status: "ready",
    refresh: async () => {},
  }),
}));

type Vars = Record<string, unknown>;
const queries: Vars[] = [];
const mutations: Vars[] = [];
/** How many import sends to refuse before answering. */
let refuseImports = 0;
/** Bottles someone opened after they were added. */
const opened: string[] = [];
/** Drafts someone changed after the import made them. */
const changed: string[] = [];
let refuseDrafts = false;
const idsOf = (rowIndex: number, quantity: number) =>
  Array.from({ length: quantity }, (_, n) =>
    n === 0 ? `ci-${rowIndex}` : `ci-${rowIndex}-${n + 1}`,
  );
type Row = { rowIndex: number; name: string };
type Answer = {
  status: string;
  ids: string[];
  inCellar?: number;
  draftWaiting?: boolean;
};
let answer: (row: Row) => Answer = () => ({
  status: "NEW",
  ids: [],
});

// What the API answers, by operation kind. A test swaps `handlers.query` to
// hold the catalogue's answer back.
const handlers = {
  query: async (vars: Vars): Promise<unknown> => {
    queries.push(vars);
    const rows = vars.rows as Row[];
    return {
      data: {
        importMatches: {
          __typename: "ImportMatches",
          totalCount: rows.length,
          matches: {
            edges: rows.map((row) => {
              const {
                status,
                ids,
                inCellar = 0,
                draftWaiting = false,
              } = answer(row);
              return {
                node: {
                  rowIndex: row.rowIndex,
                  status,
                  inCellar,
                  draftWaiting,
                  candidates: {
                    edges: ids.map((id) => ({
                      node: {
                        itemId: id,
                        name: `Item ${id}`,
                        itemType: "WINE",
                        vintage: null,
                        score: 1,
                      },
                    })),
                  },
                },
              };
            }),
          },
        },
      },
    };
  },
  mutation: async (vars: Vars): Promise<unknown> => {
    mutations.push(vars);
    if (refuseImports > 0 && vars.input !== undefined) {
      refuseImports -= 1;
      return { data: null, errors: [{ message: "The cellar is busy" }] };
    }
    if (Array.isArray(vars.draftIds)) {
      const ids = vars.draftIds as string[];
      if (refuseDrafts) return { data: null, errors: [{ message: "No" }] };
      return {
        data: {
          takeBackImportDrafts: {
            __typename: "TakenBackImportDrafts",
            removedIds: ids.filter((id) => !changed.includes(id)),
            keptIds: ids.filter((id) => changed.includes(id)),
            missingIds: [],
          },
        },
      };
    }
    if (Array.isArray(vars.cellarItemIds)) {
      const ids = vars.cellarItemIds as string[];
      return {
        data: {
          takeBackCellarItems: {
            __typename: "TakenBackCellarItems",
            removedIds: ids.filter((id) => !opened.includes(id)),
            keptIds: ids.filter((id) => opened.includes(id)),
            missingIds: [],
          },
        },
      };
    }
    if (typeof vars.onboardingId === "string") {
      return {
        data: {
          discardDraft: {
            __typename: "ItemOnboarding",
            id: vars.onboardingId,
            status: "DISCARDED",
          },
        },
      };
    }
    const input = vars.input as {
      rows: { rowIndex: number; itemId?: string; quantity: number }[];
    };
    // As the actor answers: `added` counts bottles (a row's quantity), and
    // each row names every bottle it filed (cellar-import.ts).
    return {
      data: {
        importCellarItems: {
          __typename: "ImportCellarItemsPayload",
          added: input.rows
            .filter((r) => r.itemId !== undefined)
            .reduce((sum, r) => sum + r.quantity, 0),
          toFinish: input.rows.filter((r) => r.itemId === undefined).length,
          rows: {
            edges: input.rows.map((r) => ({
              node: {
                rowIndex: r.rowIndex,
                cellarItemId:
                  r.itemId === undefined ? null : `ci-${r.rowIndex}`,
                cellarItemIds:
                  r.itemId === undefined ? [] : idsOf(r.rowIndex, r.quantity),
                draftId: r.itemId === undefined ? `d-${r.rowIndex}` : null,
              },
            })),
          },
        },
      },
    };
  },
};

const { Client, fetchExchange } = await import("@urql/core");
// A real urql client whose fetch is the handlers above, so the screen's
// `useQuery`/`useMutation` run exactly as they do in the app.
const client = new Client({
  url: "http://test.invalid/graphql",
  preferGetMethod: false,
  exchanges: [fetchExchange],
  fetch: async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as {
      query: string;
      variables: Vars;
    };
    const handle = /^\s*mutation\b/.test(body.query)
      ? handlers.mutation
      : handlers.query;
    return new Response(JSON.stringify(await handle(body.variables)), {
      headers: { "content-type": "application/json" },
    });
  },
});

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { Provider } = await import("urql");
const { ImportScreen } = await import("./ImportScreen");

const MINE = [
  { id: "basement", name: "Basement Racks" },
  { id: "home", name: "Home Cellar", home: true },
];

const settle = async (ms = 0) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
};

const button = (name: RegExp) => {
  const found = [...document.body.querySelectorAll("button")].find((b) =>
    name.test(b.textContent ?? ""),
  );
  assert.ok(found, `no button ${name}`);
  return found;
};

describe("ImportScreen", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    replaced.length = 0;
    backs = 0;
    canBack = false;
    takeAddReturn();
    queries.length = 0;
    mutations.length = 0;
    toasts.length = 0;
    refuseImports = 0;
    refreshes = 0;
    opened.length = 0;
    changed.length = 0;
    refuseDrafts = false;
    sessionStorage.clear();
    wide = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
  });

  const render = (mode: "type" | "import", carried?: string) =>
    act(() =>
      root.render(
        <Provider value={client as never}>
          <ImportScreen mode={mode} cellars={MINE} carriedCellarId={carried} />
        </Provider>,
      ),
    );

  const load = async (text: string | Uint8Array, name = "cellar.csv") => {
    const input =
      document.body.querySelector<HTMLInputElement>('input[type="file"]');
    assert.ok(input);
    const file = new File([text as BlobPart], name, { type: "text/csv" });
    Object.defineProperty(input, "files", {
      value: [file],
      configurable: true,
    });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle(10);
  };

  test("a carried friend's cellar is not the target: the write goes to home", async () => {
    answer = (row) =>
      row.name === "Alpha"
        ? { status: "MATCH", ids: ["a"] }
        : row.name === "Beta"
          ? { status: "CHECK", ids: ["b1", "b2"] }
          : { status: "NEW", ids: [] };
    render("import", "friends-cellar");
    await load("Wine,Type,Qty\nAlpha,Red,2\nBeta,Red,1\nGamma,Red,3\n");

    assert.match(
      document.body.textContent ?? "",
      /1 match · 1 new · 1 to check/,
    );
    assert.match(document.body.textContent ?? "", /Into Home Cellar/);
    assert.equal(queries[0]?.cellarId, "home");

    await act(async () => {
      button(/^Add 2 to Home Cellar$/).click();
    });
    await settle();

    assert.equal(mutations.length, 1);
    const input = mutations[0]?.input as {
      cellarId: string;
      importId: string;
      rows: { rowIndex: number; itemId?: string; quantity: number }[];
    };
    assert.equal(input.cellarId, "home");
    assert.deepEqual(
      input.rows.map((r) => [r.rowIndex, r.itemId ?? null, r.quantity]),
      [
        [0, "a", 2],
        // CHECK: a draft, never its first candidate.
        [1, null, 1],
        [2, null, 3],
      ],
    );
    assert.deepEqual(replaced, ["/cellars/home/items?landed=ci-0"]);
  });

  test("F-39: a sheet over the per-call cap is said before it is sent", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("import", "home");
    const rows = Array.from({ length: 12 }, (_, i) => `Wine ${i},Red,99`);
    await load(`Wine,Type,Qty\n${rows.join("\n")}\n`);
    assert.match(
      document.body.textContent ?? "",
      /1,188 bottles is more than 1,000 in one go, so they go in as 2 sends/,
    );
    assert.equal(mutations.length, 0);
    await act(async () => {
      button(/^Add 1188 to Home Cellar$/).click();
    });
    await settle();
    const sent = mutations.map((m) =>
      (m.input as { rows: { quantity: number }[] }).rows.reduce(
        (sum, r) => sum + r.quantity,
        0,
      ),
    );
    assert.deepEqual(sent, [990, 198]);
  });

  test("nothing is written while the catalogue has not answered", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("import", "basement");
    const original = handlers.query;
    let release: () => void = () => {};
    handlers.query = (vars) =>
      new Promise((resolve) => {
        release = () => resolve(original(vars));
      });
    try {
      await load("Name\nAlpha\n");
      await act(async () => {
        button(/^Add to Basement Racks$/).click();
      });
      assert.equal(mutations.length, 0);
    } finally {
      handlers.query = original;
      release();
      await settle();
    }
  });

  test("type table: a typed name is matched, Return moves to the next row, Add writes it", async () => {
    answer = (row) =>
      row.name === "Alpha"
        ? { status: "MATCH", ids: ["a"] }
        : { status: "NEW", ids: [] };
    render("type", "basement");
    const first = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Name, row 1"]',
    );
    assert.ok(first);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(first, "Alpha");
      first.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle(300);
    assert.match(document.body.textContent ?? "", /Item a · Wine/);

    await act(async () => {
      first.focus();
      first.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    await settle();
    // Return took the highlighted match and went on to row 2.
    assert.equal(
      document.activeElement?.getAttribute("aria-label"),
      "Name, row 2",
    );

    await act(async () => {
      button(/^Add 1 to Basement Racks$/).click();
    });
    await settle();
    const input = mutations[0]?.input as {
      cellarId: string;
      rows: { itemId?: string }[];
    };
    assert.equal(input.cellarId, "basement");
    assert.deepEqual(
      input.rows.map((r) => r.itemId),
      ["a"],
    );
  });

  test("type table: Escape closes the match list, not the dialog", async () => {
    answer = () => ({ status: "CHECK", ids: ["b1", "b2"] });
    render("type", "basement");
    const first = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Name, row 1"]',
    );
    assert.ok(first);
    await act(async () => {
      first.focus();
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(first, "Beta");
      first.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle(300);
    assert.ok(document.body.querySelector('[role="listbox"]'));
    assert.equal(
      document.body.querySelectorAll('[role="option"]').length,
      3,
      "two matches and Add as new",
    );
    await act(async () => {
      first.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    await settle();
    assert.equal(document.body.querySelector('[role="listbox"]'), null);
    assert.ok(document.body.contains(first));
    assert.equal(backs, 0);
    assert.equal(replaced.length, 0);
  });

  const typeInto = async (input: HTMLInputElement, text: string) => {
    await act(async () => {
      input.focus();
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle(300);
  };
  const nameCell = (row: number) => {
    const found = document.body.querySelector<HTMLInputElement>(
      `input[aria-label="Name, row ${row}"]`,
    );
    assert.ok(found, `no name cell ${row}`);
    return found;
  };
  const press = async (target: Element, key: string) => {
    await act(async () => {
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    });
    await settle();
  };
  const importIds = () =>
    mutations
      .map((m) => (m.input as { importId?: string } | undefined)?.importId)
      .filter((id) => id !== undefined);

  test("F-28: a new cellar after a refused send starts a new import", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("import", "home");
    await load("Name\nAlpha\n");
    refuseImports = 1;
    await act(async () => {
      button(/^Add 1 to Home Cellar$/).click();
    });
    await settle();
    assert.match(
      document.body.textContent ?? "",
      /The cellar is busy|Try again|couldn/i,
    );

    const picker = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label$="change cellar"]',
    );
    assert.ok(picker);
    await act(async () => {
      picker.click();
    });
    await settle();
    const basement = [
      ...document.body.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((o) => /Basement Racks/.test(o.textContent ?? ""));
    assert.ok(basement);
    await act(async () => {
      basement.click();
    });
    await settle(10);
    await act(async () => {
      button(/^Add 1 to Basement Racks$/).click();
    });
    await settle();
    const ids = importIds();
    assert.equal(ids.length, 2);
    assert.notEqual(ids[0], ids[1], "the second cellar gets its own import");
  });

  test("R-159: a new column map after a send is the same import, so no row that landed is added twice", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("import", "home");
    await load("Name,Notes\nAlpha,x\n");
    refuseImports = 1;
    await act(async () => {
      button(/^Add 1 to Home Cellar$/).click();
    });
    await settle();
    const notes = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label^="Column 2"]',
    );
    assert.ok(notes);
    await press(notes, "Enter");
    const year = [
      ...document.body.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
    ].find((o) => /^Year/.test(o.textContent ?? ""));
    assert.ok(year, "the column menu opened");
    await act(async () => {
      year.click();
    });
    await settle(10);
    await act(async () => {
      button(/^Add 1 to Home Cellar$/).click();
    });
    await settle();
    const ids = importIds();
    assert.equal(ids.length, 2);
    assert.equal(ids[0], ids[1], "rows keep the id they were sent with");
  });

  /** The catalogue with no connection: `first` answers, then it fails. */
  const offline = async (run: () => Promise<void>) => {
    const real = handlers.query;
    const go = (online: boolean) =>
      act(async () => {
        Object.defineProperty(navigator, "onLine", {
          configurable: true,
          get: () => online,
        });
        window.dispatchEvent(new Event(online ? "online" : "offline"));
      });
    handlers.query = async (vars) => {
      if (navigator.onLine) return real(vars);
      queries.push(vars);
      throw new TypeError("Failed to fetch");
    };
    try {
      await go(false);
      await run();
      await go(true);
      await settle(30);
    } finally {
      handlers.query = real;
      await go(true);
    }
  };

  test("VI-3, VI-6: a check that failed offline says so, and is asked once more on reconnect", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("import", "home");
    await offline(async () => {
      await load("Name\nAlpha\n");
      const text = document.body.textContent ?? "";
      assert.match(text, /Couldn’t check these against the catalog\./);
      assert.match(text, /Not checked/);
      button(/^Try again$/);
      assert.equal(queries.length, 1);
    });
    assert.equal(queries.length, 2);
    assert.match(document.body.textContent ?? "", /1 match/);
    button(/^Add 1 to Home Cellar$/);
  });

  test("VI-3: Try again asks by hand", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("import", "home");
    const real = handlers.query;
    handlers.query = async (vars) => {
      queries.push(vars);
      return { data: null, errors: [{ message: "No" }] };
    };
    await load("Name\nAlpha\n");
    await settle(30);
    assert.equal(queries.length, 2, "one retry, no loop");
    handlers.query = real;
    await act(async () => button(/^Try again$/).click());
    await settle(30);
    button(/^Add 1 to Home Cellar$/);
  });

  test("VI-3: Type it says its check failed, and asks again on reconnect", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("type", "home");
    await offline(async () => {
      await act(async () => {
        const field = nameCell(1);
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set?.call(field, "Alpha");
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await settle(300);
      assert.match(document.body.textContent ?? "", /Couldn’t check these/);
    });
    button(/^Add 1 to Home Cellar$/);
  });

  test("VI-4: a Windows-1252 file keeps its accents", async () => {
    render("import", "home");
    await load(
      Uint8Array.from("Name,Maker\nCh\xe2teau Margaux,Ch\xe2teau\n", (c) =>
        c.charCodeAt(0),
      ),
    );
    assert.deepEqual(
      queries.flatMap(({ rows }) => (rows as Row[]).map(({ name }) => name)),
      ["Château Margaux"],
    );
    assert.doesNotMatch(document.body.textContent ?? "", /\ufffd/);
  });

  test("VH-8: on a phone a tea or coffee row counts bags", async () => {
    answer = () => ({ status: "NEW", ids: [] });
    wide = false;
    render("import", "home");
    await load(
      "Name,Kind,Bottles\nSencha,Tea,2\nKochere,Coffee,1\nMuga,Wine,2\n",
    );
    const text = document.body.textContent ?? "";
    assert.match(text, /Tea · 2 bags/);
    assert.match(text, /Coffee · 1 bag(?!s)/);
    assert.match(text, /Wine · 2 bottles/);
  });

  test("F-29: every column menu is a 44 px target", async () => {
    render("import", "home");
    await load("Name,Notes\nAlpha,x\n");
    const heads = [
      ...document.body.querySelectorAll<HTMLButtonElement>(
        'button[aria-label^="Column "]',
      ),
    ];
    assert.equal(heads.length, 2);
    for (const head of heads) {
      assert.match(head.className, /\bh-11\b/);
      assert.doesNotMatch(head.className, /\bh-10\b/);
    }
  });

  test("F-30: the toast counts what the button counted, and offers Undo", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("import", "home");
    await load("Name,Qty\nAlpha,1\nBeta,1\n");
    await act(async () => {
      button(/^Add 2 to Home Cellar$/).click();
    });
    await settle();
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0]?.title, "Added 2 to Home Cellar");
    const undo = toasts[0]?.opts.undo as (() => void) | undefined;
    assert.ok(undo, "the toast offers Undo");
    assert.equal(toasts[0]?.opts.actionLabel ?? "Undo", "Undo");
    mutations.length = 0;
    await act(async () => {
      undo();
    });
    await settle(10);
    assert.deepEqual(mutations, [
      { cellarId: "home", cellarItemIds: ["ci-0", "ci-1"] },
    ]);
  });

  test("CAPTURE-15: rows of several bottles come back out whole, but for one opened since, and the page is read again", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("import", "home");
    await load("Name,Qty\nAlpha,2\nBeta,1\n");
    await act(async () => {
      button(/^Add 3 to Home Cellar$/).click();
    });
    await settle();
    assert.equal(toasts[0]?.title, "Added 3 to Home Cellar");
    opened.push("ci-0-2");
    mutations.length = 0;
    const before = refreshes;
    await act(async () =>
      (toasts[0]?.opts.undo as (() => void) | undefined)?.(),
    );
    await settle(10);
    assert.deepEqual(mutations, [
      { cellarId: "home", cellarItemIds: ["ci-0", "ci-0-2", "ci-1"] },
    ]);
    assert.equal(
      toasts[1]?.title,
      "Took back 2. 1 has been opened or logged, so it stayed.",
    );
    assert.equal(refreshes, before + 1, "the shelf and its counts re-read");
  });

  const previewed = () =>
    [
      ...document.body.querySelectorAll(
        '[aria-label^="Preview of"] tbody tr, ul[aria-label^="Preview of"] > li',
      ),
    ].map((row) => row.textContent ?? "");

  test("CAPTURE-14, CAPTURE-17: every row is shown, the ones to check first, a doubtful count among them", async () => {
    answer = (row) =>
      row.name === "Unsure"
        ? { status: "CHECK", ids: ["b1", "b2"] }
        : { status: "MATCH", ids: ["a"] };
    render("import", "home");
    const plain = Array.from({ length: 12 }, (_, i) => `Wine ${i},1`);
    await load(
      `Name,Qty\n${plain.join("\n")}\nCase,5000\nUnsure,1\nVague,lots\n`,
    );
    const rows = previewed();
    assert.equal(rows.length, 15);
    assert.match(rows[0] ?? "", /^Case5000Adds 99Check bottles$/);
    assert.match(rows[1] ?? "", /^Unsure1Which one\?$/);
    assert.match(rows[2] ?? "", /^VaguelotsAdds 1Check bottles$/);
    assert.match(rows[3] ?? "", /^Wine 01Matches$/);
    // 12 + 99 + 1: what will land, in bottles.
    button(/^Add 112 to Home Cellar$/);
  });

  const undo = async () => {
    const [toast] = toasts;
    mutations.length = 0;
    await act(async () => (toast?.opts.undo as (() => void) | undefined)?.());
    await settle(10);
  };

  test("VF-3: Undo takes the drafts back too, and says which stayed", async () => {
    answer = (row) =>
      row.name === "Alpha"
        ? { status: "MATCH", ids: ["a"] }
        : { status: "NEW", ids: [] };
    render("import", "home");
    await load(
      "Name,Qty,Kind\nAlpha,3,\nBeta,1,Red\nGamma,1,Red\nDelta,1,Red\n",
    );
    await act(async () => button(/^Add 3 to Home Cellar$/).click());
    await settle();
    changed.push("d-2");
    await undo();
    assert.deepEqual(mutations, [
      { cellarId: "home", cellarItemIds: ["ci-0", "ci-0-2", "ci-0-3"] },
      { draftIds: ["d-1", "d-2", "d-3"] },
    ]);
    assert.equal(
      toasts[1]?.title,
      "Took back 3 bottles and 2 drafts. 1 draft has been changed or finished, so it stayed.",
    );
  });

  test("VF-3: an import of drafts alone has Undo, and View; a refusal says where they are", async () => {
    render("import", "home");
    await load("Name,Kind\nBeta,Red\n");
    await act(async () => button(/^Send 1 to To finish$/).click());
    await settle();
    assert.equal(
      (toasts[0]?.opts.secondAction as { label: string } | undefined)?.label,
      "View",
    );
    refuseDrafts = true;
    await undo();
    assert.deepEqual(mutations, [{ draftIds: ["d-0"] }]);
    assert.equal(toasts[1]?.title, "Couldn’t take the drafts back");
    assert.match(String(toasts[1]?.opts.description), /To finish/);
  });

  const choose = async (label: RegExp, value: string) => {
    const select = [
      ...document.body.querySelectorAll<HTMLSelectElement>("select"),
    ].find((one) => label.test(one.getAttribute("aria-label") ?? ""));
    assert.ok(select, `no select ${label}`);
    await act(async () => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  test("VF-1: rows with no kind are counted, marked and left out with a word, until they get one", async () => {
    answer = (row) =>
      row.name === "Alpha"
        ? { status: "MATCH", ids: ["a"] }
        : { status: "NEW", ids: [] };
    for (const phone of [false, true]) {
      wide = !phone;
      render("import", "home");
      await load(
        "Name,Kind\nAlpha,\nBeta,Red\nGamma,Kombucha\nDelta,\nEpsilon,\n,Red\n",
      );
      const text = document.body.textContent ?? "";
      assert.match(text, /1 match · 1 new · 0 to check · 3 with no kind/);
      assert.match(
        text,
        /3 rows have no kind this app knows, so they are left out/,
      );
      assert.equal(
        previewed().filter((words) => words.includes("No kind")).length,
        3,
      );
      button(/^Add 1 to Home Cellar, leave out 3 with no kind$/);
    }
    const order = previewed().map((words) => words.slice(0, 5));
    await choose(/^Kind for every row/, "TEA");
    await choose(/^Kind for Gamma, row 4$/, "BEER");
    await choose(/^Kind for Epsilon, row 6$/, "");
    assert.deepEqual(
      previewed().map((words) => words.slice(0, 5)),
      order,
      "no row moves as its kind is picked",
    );
    assert.match(
      document.body.textContent ?? "",
      /1 match · 3 new · 0 to check · 1 with no kind/,
    );
    mutations.length = 0;
    toasts.length = 0;
    await act(async () =>
      button(/^Add 1 to Home Cellar, leave out 1 with no kind$/).click(),
    );
    await settle();
    const sent = mutations[0]?.input as {
      rows: { rowIndex: number; itemType: string }[];
    };
    assert.deepEqual(
      sent.rows.map((row) => [row.rowIndex, row.itemType]),
      [
        [0, "WINE"],
        [1, "WINE"],
        [2, "BEER"],
        [3, "TEA"],
      ],
    );
    assert.equal(
      toasts[0]?.opts.description,
      "3 kept in To finish · 1 left out with no kind · 1 left out with no name",
    );
  });

  test("VF-1: a file with no kind in it adds nothing, and says what to do", async () => {
    render("import", "home");
    await load("Name\nBeta\n");
    const add = button(/^Add to Home Cellar$/);
    assert.equal(add.getAttribute("aria-disabled"), "true");
    assert.match(
      document.body.querySelector("#import-commit-why")?.textContent ?? "",
      /Pick a kind/,
    );
    await choose(/^Kind for every row/, "WINE");
    button(/^Send 1 to To finish$/);
  });

  test("VF-2, R-121: the maker goes with a new row, and an unsure row asks Which one?", async () => {
    answer = (row) =>
      row.name === "Unsure"
        ? { status: "CHECK", ids: ["b1"] }
        : { status: "NEW", ids: [] };
    render("import", "home");
    await load("Name,Maker,Kind\nBeta,Ridge,Red\nUnsure,,\n");
    await act(async () => button(/^Send 2 to To finish$/).click());
    await settle();
    const sent = mutations[0]?.input as { rows: Vars[] };
    assert.deepEqual(sent.rows, [
      {
        rowIndex: 0,
        itemType: "WINE",
        name: "Beta",
        maker: "Ridge",
        quantity: 1,
      },
      { rowIndex: 1, name: "Unsure", quantity: 1, askWhichOne: true },
    ]);
  });

  test("VF-5: what is already there is said, on its row and in the summary, and asked again next time", async () => {
    answer = (row) =>
      row.name === "Alpha"
        ? { status: "MATCH", ids: ["a"], inCellar: 7 }
        : { status: "NEW", ids: [], draftWaiting: true };
    render("import", "home");
    await load("Name,Kind\nAlpha,\nBeta,Red\n");
    assert.match(
      document.body.textContent ?? "",
      /1 already in Home Cellar · 1 already in To finish/,
    );
    const rows = previewed();
    assert.match(rows[0] ?? "", /NewIn To finish already$/);
    assert.match(rows[1] ?? "", /Matches7 in this cellar$/);
    // Said, not stopped.
    button(/^Add 1 to Home Cellar$/);
    const before = queries.length;
    act(() => root.unmount());
    root = createRoot(host);
    render("import", "home");
    await load("Name,Kind\nAlpha,\nBeta,Red\n");
    assert.equal(queries.length, before + 1);
  });

  test("R-84: to check counts the rows marked, a year it can't read among them", async () => {
    answer = (row) =>
      row.name === "Unsure"
        ? { status: "CHECK", ids: ["b"] }
        : { status: "MATCH", ids: ["a"] };
    render("import", "home");
    await load(
      "Name,Year,Qty\nAlpha,2019,1\nBeta,20199,1\nGamma,2019/2020,1\nCase,NV,5000\nUnsure,20,lots\n",
    );
    const marked = previewed().filter((words) => /Check|Which one/.test(words));
    assert.equal(marked.length, 4);
    assert.match(
      document.body.textContent ?? "",
      /1 match · 0 new · 4 to check/,
    );
    assert.match(marked[0] ?? "", /^Beta20199Year left out1Check year$/);
    assert.match(marked[1] ?? "", /^Gamma2019\/2020Reads as 20191Check year$/);
  });

  test("VF-7, R-122: neither end is squeezed by the rows, and the cellar button clears the X", async () => {
    render("type", "home");
    const [head, foot] = ["header", "footer"].map((tag) =>
      document.body.querySelector(`[data-slot="import-screen"] ${tag}`),
    );
    assert.match(head?.className ?? "", /\bshrink-0\b.*\bpr-18\b/);
    assert.match(foot?.className ?? "", /\bshrink-0\b/);
  });

  test("CAPTURE-20: a phone maps columns in a list and stacks each row", async () => {
    wide = false;
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("import", "home");
    await load("Wine,Maker,Qty\nAlpha,Ridge,2\n");
    assert.equal(document.body.querySelector("table"), null);
    assert.equal(
      document.body.querySelectorAll('ul[aria-label="Columns"] > li').length,
      3,
    );
    assert.deepEqual(previewed(), ["AlphaRidge · 2 bottlesMatches"]);
    button(/^Add 2 to Home Cellar$/);
  });

  test("CAPTURE-18: a semicolon file is read by its columns", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("import", "home");
    await load('Name;Qty;"Notes, mine"\nAlpha, late;2;x\n');
    assert.match(previewed()[0] ?? "", /^Alpha, late2x/);
    button(/^Add 2 to Home Cellar$/);
  });

  test("CAPTURE-19: a file that isn't text is named, with what to do", async () => {
    render("import", "home");
    await load("PK\u0003\u0004zip", "cellar.xlsx");
    assert.match(
      document.body.textContent ?? "",
      /cellar\.xlsx is an Excel file\. Save it as CSV first\./,
    );
    await load("%PDF-1.7", "cellar.pdf");
    assert.match(
      document.body.textContent ?? "",
      /cellar\.pdf is a PDF\. .*save that as CSV first\./,
    );
    // A workbook under the wrong name is told by how it starts.
    await load("PK\u0003\u0004zip", "cellar.csv");
    assert.match(document.body.textContent ?? "", /cellar\.csv is an Excel/);
  });

  test("V1-30: Type it says which cellar it adds to, and can change it", async () => {
    render("type", "basement");
    assert.ok(
      document.body.querySelector(
        'header button[aria-label="Add to Basement Racks, change cellar"]',
      ),
    );
  });

  test("F-62, R-159: a send that failed part-way, a row filled in since, a resend: the new row goes in a page of its own, so both land", async () => {
    answer = (row) =>
      row.name === "Alpha"
        ? { status: "MATCH", ids: ["a"] }
        : row.name === "Gamma"
          ? { status: "MATCH", ids: ["g"] }
          : { status: "NEW", ids: [] };
    // The actor's page-level replay (FR-10): the first send writes its
    // matched rows' bottles and then fails (a draft would not open); a page
    // holding any row it has writes nothing and names only the held rows.
    const held = new Map<string, Set<number>>();
    const real = handlers.mutation;
    handlers.mutation = async (vars) => {
      mutations.push(vars);
      const input = vars.input as {
        importId: string;
        rows: { rowIndex: number; itemId?: string; quantity: number }[];
      };
      const before = held.get(input.importId);
      if (before === undefined) {
        held.set(
          input.importId,
          new Set(
            input.rows
              .filter((r) => r.itemId !== undefined)
              .map((r) => r.rowIndex),
          ),
        );
        return { data: null, errors: [{ message: "A draft didn’t open" }] };
      }
      if (!input.rows.some((r) => before.has(r.rowIndex)))
        for (const r of input.rows) before.add(r.rowIndex);
      return {
        data: {
          importCellarItems: {
            __typename: "ImportCellarItemsPayload",
            added: input.rows
              .filter((r) => before.has(r.rowIndex))
              .reduce((sum, r) => sum + r.quantity, 0),
            toFinish: 0,
            rows: {
              edges: input.rows.map((r) => ({
                node: {
                  rowIndex: r.rowIndex,
                  cellarItemId: before.has(r.rowIndex)
                    ? `ci-${r.rowIndex}`
                    : null,
                  cellarItemIds: before.has(r.rowIndex)
                    ? idsOf(r.rowIndex, r.quantity)
                    : [],
                  draftId: r.itemId === undefined ? `d-${r.rowIndex}` : null,
                },
              })),
            },
          },
        },
      };
    };
    try {
      render("type", "basement");
      const type = async (label: string, text: string) => {
        const field = document.body.querySelector<HTMLInputElement>(
          `input[aria-label="${label}"]`,
        );
        assert.ok(field, `no ${label}`);
        await act(async () => {
          Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "value",
          )?.set?.call(field, text);
          field.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await settle(300);
        await act(async () => {
          field.focus();
          field.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
          );
        });
        await settle();
      };
      await type("Name, row 1", "Alpha");
      await act(async () => {
        button(/^Add 1 to Basement Racks$/).click();
      });
      await settle();
      assert.match(document.body.textContent ?? "", /Try again/);
      assert.equal(toasts.length, 0);

      // The person fills in row 2, picks its match, and sends again.
      await type("Name, row 2", "Gamma");
      await act(async () => {
        button(/^Add 2 to Basement Racks$/).click();
      });
      await settle();
      const ids = importIds();
      assert.equal(ids.length, 3);
      assert.equal(new Set(ids).size, 1, "the resend is the same import");
      assert.equal(toasts.length, 1);
      assert.equal(toasts[0]?.title, "Added 2 to Basement Racks");
      assert.equal(toasts[0]?.opts.description, undefined);
      // Undo takes back both.
      const undo = toasts[0]?.opts.undo as (() => void) | undefined;
      assert.ok(undo);
      mutations.length = 0;
      await act(async () => {
        undo();
      });
      await settle(10);
      assert.deepEqual(mutations, [
        { cellarId: "basement", cellarItemIds: ["ci-0", "ci-1"] },
      ]);
    } finally {
      handlers.mutation = real;
    }
  });

  test("F-75: a resent row the cellar holds a bottle for, now unmatched, is said not added, not kept in To finish", async () => {
    answer = (row) =>
      row.name === "Alpha"
        ? { status: "MATCH", ids: ["a"] }
        : { status: "NEW", ids: [] };
    // The actor's answer to a replay whose row 1 was sent matched before:
    // its bottle is held, so it opens no draft and names neither.
    const real = handlers.mutation;
    handlers.mutation = async (vars) => {
      mutations.push(vars);
      return {
        data: {
          importCellarItems: {
            __typename: "ImportCellarItemsPayload",
            added: 1,
            toFinish: 0,
            rows: {
              edges: [
                {
                  node: {
                    rowIndex: 0,
                    cellarItemId: "ci-0",
                    cellarItemIds: ["ci-0"],
                    draftId: null,
                  },
                },
                {
                  node: {
                    rowIndex: 1,
                    cellarItemId: null,
                    cellarItemIds: [],
                    draftId: null,
                  },
                },
              ],
            },
          },
        },
      };
    };
    try {
      render("import", "home");
      await load("Name,Type\nAlpha,Red\nGamma,Red\n");
      await act(async () => {
        button(/^Add 1 to Home Cellar$/).click();
      });
      await settle();
      assert.equal(toasts[0]?.title, "Added 1 to Home Cellar");
      const description = String(toasts[0]?.opts.description);
      assert.match(
        description,
        /1 row wasn’t added: this sheet was already sent\. Add it by hand\./,
      );
      assert.doesNotMatch(description, /To finish/);
    } finally {
      handlers.mutation = real;
    }
  });

  test("F-33: the file chip draws the board's document glyph", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("import", "home");
    await load("Name\nAlpha\n");
    assert.ok(
      document.body.querySelector("svg.lucide-file-text"),
      "the file chip draws the document glyph",
    );
  });

  test("FR-12: with adds the commit counts them, as the board draws it", async () => {
    answer = (row) =>
      row.name === "Alpha"
        ? { status: "MATCH", ids: ["a"] }
        : { status: "NEW", ids: [] };
    render("import", "home");
    await load("Name,Type\nAlpha,Red\nGamma,Red\n");
    button(/^Add 1 to Home Cellar$/);
    assert.match(document.body.textContent ?? "", /1 goes to To finish/);
  });

  test("FR-12: an empty type table never says Add 0", async () => {
    render("type", "home");
    await settle();
    const words = [...document.body.querySelectorAll("button")].map(
      (b) => b.textContent ?? "",
    );
    assert.equal(
      words.some((w) => /^Add 0\b/.test(w)),
      false,
      words.join(" | "),
    );
    assert.ok(words.some((w) => /^Add to Home Cellar$/.test(w)));
  });

  test("FR-12: with nothing to add the commit says where the rows go", async () => {
    answer = () => ({ status: "NEW", ids: [] });
    render("import", "home");
    await load("Name,Type\nGamma,Red\nDelta,Red\n");
    button(/^Send 2 to To finish$/);
    assert.equal(
      [...document.body.querySelectorAll("button")].some((b) =>
        /^Add 0\b/.test(b.textContent ?? ""),
      ),
      false,
    );
  });

  describe("V2-1: closing Type it keeps what was typed", () => {
    const outside = () =>
      act(async () => {
        const scrim =
          document.body.querySelector('[data-slot="dialog-overlay"]') ??
          document.body;
        scrim.dispatchEvent(
          new PointerEvent("pointerdown", { bubbles: true, button: 0 }),
        );
        scrim.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    const click = (selector: string) =>
      act(async () => {
        const found =
          document.body.querySelector<HTMLButtonElement>(selector) ?? null;
        assert.ok(found, `no ${selector}`);
        found.click();
      });
    const kept = () =>
      (
        (mutations[0]?.input ?? {}) as {
          cellarId: string;
          rows: {
            name: string;
            itemId?: string;
            itemType?: string;
            quantity: number;
          }[];
        }
      ).rows.map((r) => [r.name, r.itemId, r.itemType, r.quantity]);
    const typeTwo = async () => {
      answer = (row) =>
        row.name === "Alpha"
          ? { status: "MATCH", ids: ["a"] }
          : { status: "NEW", ids: [] };
      render("type", "basement");
      await typeInto(nameCell(1), "Alpha");
      await typeInto(nameCell(2), "Nobody's");
      const bottles = document.body.querySelector<HTMLInputElement>(
        'input[aria-label="Bottles, row 2"]',
      );
      assert.ok(bottles);
      await typeInto(bottles, "3");
      if (document.body.querySelector('[role="listbox"]') !== null) {
        await press(bottles, "Escape");
      }
    };

    for (const [how, close] of [
      ["its Back arrow", () => click('button[aria-label="Back to Add"]')],
      ["an outside click", outside],
      ["X", () => click('button[data-slot="dialog-close"]')],
      ["Escape", () => press(nameCell(1), "Escape")],
    ] as const) {
      test(`${how}: both rows go to To finish in the picked cellar, a match and one with no kind too`, async () => {
        await typeTwo();
        await close();
        // A second press while it saves keeps nothing twice.
        if (how === "its Back arrow") {
          await click('button[aria-label="Back to Add"]');
        }
        await settle(20);
        assert.equal(mutations.length, 1);
        assert.equal(
          ((mutations[0]?.input ?? {}) as { cellarId: string }).cellarId,
          "basement",
        );
        assert.deepEqual(kept(), [
          ["Alpha", undefined, "WINE", 1],
          ["Nobody's", undefined, undefined, 3],
        ]);
        assert.equal(backs + replaced.length, 1);
        assert.equal(toasts[0]?.title, "Kept 2 in To finish");
        assert.equal(toasts[0]?.opts.actionLabel, "Discard");
        assert.equal(refreshes, 1);
        mutations.length = 0;
        await act(async () =>
          (toasts[0]?.opts.undo as (() => void) | undefined)?.(),
        );
        await settle(10);
        assert.deepEqual(mutations.map((m) => m.onboardingId).sort(), [
          "d-0",
          "d-1",
        ]);
      });
    }

    test("when they can't be kept the table stays and says so; closing again leaves", async () => {
      await typeTwo();
      refuseImports = 1;
      await outside();
      await settle(20);
      assert.equal(backs + replaced.length, 0);
      assert.equal(nameCell(1).value, "Alpha");
      assert.match(
        document.body.textContent ?? "",
        /Not saved\. Close again to leave without it\./,
      );
      await outside();
      await settle(20);
      assert.equal(backs + replaced.length, 1);
      assert.equal(mutations.length, 1);
    });
  });

  test("F-134: with nothing typed, Back leaves at once", async () => {
    render("type", "basement");
    const back = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Back to Add"]',
    );
    assert.ok(back);
    await act(async () => {
      back.click();
    });
    await settle();
    assert.equal(backs + replaced.length, 1);
  });

  describe("F-205 (V2-fid-31): over a page, leaving closes the dialog there", () => {
    const renderHeld = (leaves: boolean[], name?: string) =>
      act(() =>
        root.render(
          <Provider value={client as never}>
            <ImportScreen
              mode="type"
              cellars={MINE}
              carriedCellarId="basement"
              {...(name === undefined ? {} : { carriedName: name })}
              onLeave={(toAdd) => leaves.push(toAdd)}
            />
          </Provider>,
        ),
      );

    test("Back to Add asks the shell once, and steps through no history", async () => {
      canBack = true;
      const leaves: boolean[] = [];
      renderHeld(leaves);
      await settle();
      const back = document.body.querySelector<HTMLButtonElement>(
        'button[aria-label="Back to Add"]',
      );
      assert.ok(back);
      await act(async () => {
        back.click();
      });
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      await settle();
      assert.deepEqual(leaves, [true]);
      assert.equal(backs + replaced.length, 0);
      assert.equal(
        takeAddReturn(),
        null,
        "the shell, not the URL, reopens Add",
      );
    });

    test("DESK-2: a landed table closes the dialog, then goes to its shelf", async () => {
      answer = () => ({ status: "MATCH", ids: ["a"] });
      pushes.length = 0;
      const leaves: boolean[] = [];
      renderHeld(leaves);
      await typeInto(nameCell(1), "Alpha");
      await settle(300);
      await press(nameCell(1), "Enter");
      await settle();
      await act(async () => button(/^Add 1 to Basement Racks$/).click());
      await settle();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 450));
      });
      assert.deepEqual(leaves, [false]);
      assert.equal(pushes.length, 1);
      assert.equal(pushes[0], "/cellars/basement/items?landed=ci-0");
    });

    test("Type it takes the carried name into row 1", async () => {
      const leaves: boolean[] = [];
      renderHeld(leaves, "Rioja Alta");
      await settle();
      assert.equal(nameCell(1)?.value, "Rioja Alta");
    });
  });

  describe("F-206 (V2-b-11): leaving steps back once, to the page Add was over", () => {
    const steps: number[] = [];
    const realGo = window.history.go;
    beforeEach(() => {
      steps.length = 0;
      canBack = true;
      window.history.go = ((delta?: number) => {
        steps.push(delta ?? 0);
      }) as History["go"];
    });
    afterEach(() => {
      window.history.go = realGo;
    });
    /** The popstate a traversal lands with; the dialog's layer hears it. */
    const land = () =>
      act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

    test("Back to Add: one traversal over the dialog's entry and the page, then Add again", async () => {
      render("type", "basement");
      await settle();
      const back = document.body.querySelector<HTMLButtonElement>(
        'button[aria-label="Back to Add"]',
      );
      assert.ok(back);
      await act(async () => {
        back.click();
      });
      await settle();
      await land();
      await land();
      await settle();
      assert.deepEqual(steps, [-2]);
      assert.equal(backs + replaced.length, 0, "left again on landing");
      assert.deepEqual(takeAddReturn(), { cellar: "basement" });
    });

    test("Esc with rows typed: the same one step, and Add stays closed", async () => {
      answer = () => ({ status: "NEW", ids: [] });
      render("type", "basement");
      await typeInto(nameCell(1), "Alpha");
      if (document.body.querySelector('[role="listbox"]') !== null) {
        await press(nameCell(1), "Escape");
      }
      await press(nameCell(1), "Escape");
      await settle(20);
      await land();
      await land();
      await settle();
      assert.deepEqual(steps, [-2]);
      assert.equal(backs + replaced.length, 0);
      assert.equal(takeAddReturn(), null);
    });

    test("the browser's back (the dialog's entry already popped) steps once more, once", async () => {
      render("type", "basement");
      await settle();
      // The browser popped the dialog's entry: the page's own is current.
      window.history.replaceState(null, "");
      await land();
      await land();
      await settle();
      assert.deepEqual(steps, []);
      assert.equal(backs, 1);
      assert.equal(takeAddReturn(), null);
    });
  });

  /** The server as it is, but for the sends `fails` picks. */
  const failing = (fails: (vars: Vars) => boolean, landsAnyway = false) => {
    const real = handlers.mutation;
    handlers.mutation = async (vars) => {
      if (vars.input === undefined || !fails(vars)) return real(vars);
      if (landsAnyway) await real(vars);
      else mutations.push(vars);
      return { data: null, errors: [{ message: "Failed to fetch" }] };
    };
    return () => {
      handlers.mutation = real;
    };
  };
  const click = (name: RegExp) => act(async () => button(name).click());
  const page = () => document.body.textContent ?? "";
  const sentRows = () =>
    mutations
      .filter((m) => m.input !== undefined)
      .map((m) => {
        const input = m.input as {
          importId: string;
          rows: { rowIndex: number }[];
        };
        return {
          importId: input.importId,
          first: input.rows[0]?.rowIndex,
          rows: input.rows.length,
        };
      });

  describe("R-240: a send that stops part-way", () => {
    const sheet = `Name\n${Array.from({ length: 250 }, (_, i) => `Wine ${i}`).join("\n")}\n`;
    let down = true;
    let restore = () => {};
    beforeEach(async () => {
      answer = () => ({ status: "MATCH", ids: ["a"] });
      down = true;
      restore = failing(
        (vars) =>
          down &&
          (vars.input as { rows: Row[] }).rows.some((r) => r.rowIndex >= 100),
      );
      render("import", "home");
      await load(sheet);
      await click(/^Add 250 to Home Cellar$/);
      await settle(20);
    });
    afterEach(() => restore());

    test("says what is in and what is left, and the button counts only the rest", async () => {
      assert.match(
        page(),
        /100 bottles are in Home Cellar\. Still to add: 150 bottles\./,
      );
      button(/^Add 150 to Home Cellar$/);
      button(/^Undo$/);
      down = false;
      await click(/^Add 150 to Home Cellar$/);
      await settle(20);
      assert.equal(toasts[0]?.title, "Added 250 to Home Cellar");
      assert.equal(new Set(sentRows().map((s) => s.importId)).size, 1);
    });

    test("Undo takes back the ones in, and all of them can be added again", async () => {
      await click(/^Undo$/);
      await settle(20);
      assert.equal(toasts.at(-1)?.title, "Took back 100.");
      assert.doesNotMatch(page(), /are in Home Cellar/);
      const [first, stopped] = sentRows();
      mutations.length = 0;
      down = false;
      await click(/^Add 250 to Home Cellar$/);
      await settle(20);
      const again = sentRows();
      assert.deepEqual(
        again.map((s) => [s.first, s.rows]),
        [
          [0, 100],
          [100, 100],
          [200, 50],
        ],
      );
      // The cellar would call the undone page a repeat under its first id;
      // the page that may have landed keeps its own, so it lands once.
      assert.notEqual(again[0]?.importId, first?.importId);
      assert.equal(again[1]?.importId, stopped?.importId);
      assert.equal(toasts.at(-1)?.title, "Added 250 to Home Cellar");
    });

    test("with one of them opened since, Undo leaves the rest of its page a repeat", async () => {
      opened.push("ci-3");
      await click(/^Undo$/);
      await settle(20);
      mutations.length = 0;
      down = false;
      await click(/^Add 250 to Home Cellar$/);
      await settle(20);
      assert.equal(new Set(sentRows().map((s) => s.importId)).size, 1);
    });

    test("leaving says it too, and its Undo takes them back", async () => {
      await act(async () => {
        document.body
          .querySelector<HTMLButtonElement>('button[aria-label="Back to Add"]')
          ?.click();
      });
      await settle();
      const said = toasts.at(-1);
      assert.equal(said?.title, "Added 100 to Home Cellar");
      assert.equal(said?.opts.description, "The other 150 weren’t confirmed.");
      mutations.length = 0;
      await act(async () => (said?.opts.undo as (() => void) | undefined)?.());
      await settle(10);
      assert.equal(
        ((mutations[0]?.cellarItemIds ?? []) as string[]).length,
        100,
      );
      assert.equal(mutations[0]?.cellarId, "home");
    });

    const goBack = () =>
      act(async () => {
        document.body
          .querySelector<HTMLButtonElement>('button[aria-label="Back to Add"]')
          ?.click();
      });

    test("R-257: after Undo, the page nobody answered for is still said, here and on leaving", async () => {
      await click(/^Undo$/);
      await settle(20);
      const words =
        /150 weren’t confirmed\. Some may be in Home Cellar already\./;
      assert.match(page(), words);
      await goBack();
      await settle();
      assert.equal(toasts.at(-1)?.title, "150 weren’t confirmed");
      assert.equal(
        toasts.at(-1)?.opts.description,
        "Some may be in Home Cellar already.",
      );
    });

    test("R-257: another try that lands settles them", async () => {
      await click(/^Undo$/);
      await settle(20);
      down = false;
      await click(/^Add 250 to Home Cellar$/);
      await settle(20);
      assert.doesNotMatch(
        toasts.map((toast) => toast.title).join(),
        /weren’t confirmed/,
      );
    });

    test("another file says it before its own import starts", async () => {
      await load("Name\nAlpha\n");
      assert.equal(toasts.at(-1)?.title, "Added 100 to Home Cellar");
      button(/^Add 1 to Home Cellar$/);
    });
  });

  describe("R-256: a file left while it is sending", () => {
    const sheet = `Name\n${Array.from({ length: 250 }, (_, i) => `Wine ${i}`).join("\n")}\n`;
    const first = (vars: Vars) =>
      (vars.input as { rows: Row[] }).rows[0]?.rowIndex ?? 0;
    /** Sends the sheet, leaves while page 1 is held, then lets it go. */
    const leaveMidSend = async (fails: (vars: Vars) => boolean) => {
      answer = () => ({ status: "MATCH", ids: ["a"] });
      const restore = failing(fails);
      const answered = handlers.mutation;
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      handlers.mutation = async (vars) => {
        if (vars.input !== undefined) await held;
        return answered(vars);
      };
      try {
        render("import", "home");
        await load(sheet);
        await click(/^Add 250 to Home Cellar$/);
        await act(async () => {
          document.body
            .querySelector<HTMLButtonElement>(
              'button[aria-label="Back to Add"]',
            )
            ?.click();
        });
        await settle();
        assert.deepEqual(replaced, ["/cellars/home/items"]);
        assert.deepEqual(toasts, []);
        act(() => root.render(null));
        release();
        await settle(30);
      } finally {
        restore();
      }
    };

    test("stopped part-way: says what went in, and Undo takes that back", async () => {
      await leaveMidSend((vars) => first(vars) >= 100);
      const [said] = toasts;
      assert.equal(toasts.length, 1);
      assert.equal(said?.title, "Added 100 to Home Cellar");
      assert.equal(said?.opts.description, "The other 150 weren’t confirmed.");
      mutations.length = 0;
      await act(async () => (said?.opts.undo as (() => void) | undefined)?.());
      await settle(10);
      assert.equal(mutations[0]?.cellarId, "home");
      assert.equal(
        ((mutations[0]?.cellarItemIds ?? []) as string[]).length,
        100,
      );
      // R-257: the page nobody answered for wasn't taken back.
      assert.equal(toasts.at(-1)?.title, "150 weren’t confirmed");
    });

    test("nothing answered: says none of it is sure, and reads the shelf again", async () => {
      refreshes = 0;
      await leaveMidSend(() => true);
      assert.equal(refreshes, 1);
      assert.deepEqual(
        toasts.map((toast) => toast.title),
        ["250 weren’t confirmed"],
      );
    });

    test("all of it in: says so once, and leaves the person where they went", async () => {
      await leaveMidSend(() => false);
      assert.deepEqual(
        toasts.map((toast) => toast.title),
        ["Added 250 to Home Cellar"],
      );
      assert.deepEqual(replaced, ["/cellars/home/items"]);
    });
  });

  describe("XB-1: every row's answer was lost", () => {
    test("leaving says they may be in, reads the page behind again, and the same file says what is there", async () => {
      answer = () => ({ status: "MATCH", ids: ["a"] });
      const restore = failing(() => true);
      try {
        render("import", "home");
        await load("Name\nAlpha\nBeta\n");
        refreshes = 0;
        await click(/^Add 2 to Home Cellar$/);
        await settle(10);
        assert.match(page(), /The import didn’t go through\. Try again\./);
        assert.equal(refreshes, 1);
        await act(async () => {
          document.body
            .querySelector<HTMLButtonElement>(
              'button[aria-label="Back to Add"]',
            )
            ?.click();
        });
        await settle();
      } finally {
        restore();
      }
      assert.deepEqual(
        toasts.map(({ title, opts }) => [title, opts.description]),
        [["2 weren’t confirmed", "Some may be in Home Cellar already."]],
      );
      assert.equal(refreshes, 2);
      // They were in after all: the file asks, and says so before it adds.
      answer = () => ({ status: "MATCH", ids: ["a"], inCellar: 1 });
      act(() => root.unmount());
      root = createRoot(host);
      render("import", "home");
      await load("Name\nAlpha\nBeta\n");
      assert.match(page(), /2 already in Home Cellar/);
    });

    test("Try again that lands settles them: nothing more is said on leaving", async () => {
      answer = () => ({ status: "MATCH", ids: ["a"] });
      const restore = failing(() => true);
      try {
        render("import", "home");
        await load("Name\nAlpha\n");
        await click(/^Add 1 to Home Cellar$/);
        await settle(10);
      } finally {
        restore();
      }
      await click(/^Add 1 to Home Cellar$/);
      await settle(10);
      assert.deepEqual(
        toasts.map((toast) => toast.title),
        ["Added 1 to Home Cellar"],
      );
    });
  });

  describe("R-242: closing Type it after an answer was lost", () => {
    const lose = async () => {
      answer = () => ({ status: "MATCH", ids: ["a"] });
      render("type", "home");
      await typeInto(nameCell(1), "Alpha");
      await settle(300);
      await press(nameCell(1), "Escape");
      await click(/^Add 1 to Home Cellar$/);
      await settle(10);
    };
    const back = async () => {
      await act(async () => {
        document.body
          .querySelector<HTMLButtonElement>('button[aria-label="Back to Add"]')
          ?.click();
      });
      await settle(20);
    };

    test("what landed is said, and nothing is kept in To finish", async () => {
      const real = handlers.mutation;
      let sends = 0;
      // The bottle went in; its answer didn't come. The next send is the
      // actor's replay: row 0 is held, so it opens no draft.
      handlers.mutation = async (vars) => {
        if (vars.input === undefined) return real(vars);
        sends += 1;
        mutations.push(vars);
        return sends === 1
          ? { data: null, errors: [{ message: "Failed to fetch" }] }
          : {
              data: {
                importCellarItems: {
                  __typename: "ImportCellarItemsPayload",
                  added: 0,
                  toFinish: 0,
                  rows: {
                    edges: [
                      {
                        node: {
                          rowIndex: 0,
                          cellarItemId: null,
                          cellarItemIds: [],
                          draftId: null,
                        },
                      },
                    ],
                  },
                },
              },
            };
      };
      try {
        await lose();
        await back();
        assert.equal(new Set(sentRows().map((s) => s.importId)).size, 1);
        assert.deepEqual(
          toasts.map((t) => t.title),
          ["Already in Home Cellar"],
        );
        assert.equal(backs + replaced.length, 1);
      } finally {
        handlers.mutation = real;
      }
    });

    test("with no answer again: says some may be in, and the rows stay in Type it", async () => {
      const restore = failing(() => true);
      try {
        await lose();
        await back();
        assert.match(page(), /Some may be in Home Cellar already/);
        assert.equal(backs + replaced.length, 0);
        await back();
        assert.equal(backs + replaced.length, 1);
        assert.equal(toasts.length, 0);
        const kept = Object.values({ ...sessionStorage }).join();
        assert.match(kept, /Alpha/);
        assert.match(kept, new RegExp(sentRows()[0]?.importId ?? "none"));
      } finally {
        restore();
      }
    });
  });

  describe("R-244: a name over 500 characters", () => {
    const long = "x".repeat(501);
    beforeEach(() => {
      answer = () => ({ status: "MATCH", ids: ["a"] });
    });

    test("in a file: its own row number, left out, and the rest go in", async () => {
      render("import", "home");
      await load(`Name\nAlpha\n\n${long}\nBeta\n`);
      assert.match(page(), /The name in row 4 is over 500 characters/);
      assert.match(page(), /Name too long/);
      assert.deepEqual(
        ((queries.at(-1)?.rows ?? []) as Row[]).map((r) => r.name),
        ["Alpha", "Beta"],
      );
      await click(/^Add 2 to Home Cellar, leave out 1 with a long name$/);
      await settle();
      assert.equal(toasts[0]?.title, "Added 2 to Home Cellar");
      assert.match(
        String(toasts[0]?.opts.description),
        /1 left out with a name over 500 characters/,
      );
    });

    test("in a file: Back leaves at once, nothing of it is kept here", async () => {
      render("import", "home");
      await load(`Name\nAlpha\n${long}\n`);
      await act(async () => {
        document.body
          .querySelector<HTMLButtonElement>('button[aria-label="Back to Add"]')
          ?.click();
      });
      await settle();
      assert.equal(backs + replaced.length, 1);
    });

    test("typed: said on its field, the other row goes in, and Close warns first", async () => {
      render("type", "home");
      await typeInto(nameCell(1), "Alpha");
      await typeInto(nameCell(2), long);
      await settle(300);
      assert.equal(nameCell(2).getAttribute("aria-invalid"), "true");
      assert.match(page(), /Over 500 characters\. Shorten it/);
      button(/^Add 1 to Home Cellar, leave out 1 with a long name$/);
      const back = async () => {
        await act(async () => {
          document.body
            .querySelector<HTMLButtonElement>(
              'button[aria-label="Back to Add"]',
            )
            ?.click();
        });
        await settle(20);
      };
      await back();
      assert.match(page(), /The name in row 2 is over 500 characters/);
      assert.equal(mutations.length, 0);
      await back();
      assert.equal(toasts[0]?.title, "Kept in To finish");
      assert.equal(backs + replaced.length, 1);
    });

    test("a refusal is never the server's own words", async () => {
      const real = handlers.query;
      handlers.query = async () => ({
        data: {
          importMatches: {
            __typename: "ValidationError",
            code: "VALIDATION",
            message: "row 0: name must be at most 500 characters",
          },
        },
      });
      try {
        render("import", "home");
        await load("Name\nAlpha\n");
        assert.doesNotMatch(page(), /row 0/);
        assert.match(page(), /Couldn’t check these against the catalog/);
      } finally {
        handlers.query = real;
      }
    });
  });

  /** The browser's Back: the entry comes off, then the page hears of it. */
  const browserBack = async () => {
    await act(async () => {
      window.history.replaceState(null, "");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await settle(20);
  };
  const chevron = async () => {
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('button[aria-label="Back to Add"]')
        ?.click();
    });
    await settle(20);
  };
  const onEntry = () =>
    (window.history.state as { caOverlay?: unknown } | null)?.caOverlay !==
    undefined;

  describe("R-268: the browser's Back after one that was refused", () => {
    beforeEach(() => {
      wide = false;
      answer = () => ({ status: "MATCH", ids: ["a"] });
    });

    test("a long name: the next Back finds the sheet, and closes it as the chevron does", async () => {
      render("type", "home");
      await typeInto(nameCell(1), "Alpha");
      await typeInto(nameCell(2), "x".repeat(501));
      await browserBack();
      assert.match(page(), /The name in row 2 is over 500 characters/);
      assert.equal(onEntry(), true);
      await browserBack();
      assert.equal(toasts[0]?.title, "Kept in To finish");
      assert.equal(toasts[0]?.opts.actionLabel, "Discard");
      assert.equal(backs + replaced.length, 1);
    });

    test("offline: refused twice over, each Back still finds the sheet", async () => {
      render("type", "home");
      await typeInto(nameCell(1), "Alpha");
      refuseImports = 2;
      await browserBack();
      assert.match(page(), /Not saved\. Close again/);
      assert.equal(onEntry(), true);
      await typeInto(nameCell(1), "Alpha two");
      await browserBack();
      assert.match(page(), /Couldn’t check what was added/);
      assert.equal(onEntry(), true);
      await browserBack();
      assert.equal(backs + replaced.length, 1);
    });
  });

  test("R-270: the long name's words go once it is shortened, and come back for another", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render("type", "home");
    await typeInto(nameCell(1), "x".repeat(501));
    await press(nameCell(1), "Escape");
    const words = /The name in row 1 is over 500 characters/;
    assert.match(page(), words);
    await typeInto(nameCell(1), "Alpha");
    assert.doesNotMatch(page(), words);
    assert.equal(backs + replaced.length, 0);
  });

  describe("R-271: closed after a part-way send", () => {
    /** 101 rows typed before: the first page of 100 lands, the last doesn't. */
    const closeAfterPart = async ({
      draft = false,
      only,
    }: { draft?: boolean; only?: "drafts" } = {}) => {
      answer = ({ rowIndex }) =>
        only === "drafts" || (draft && rowIndex === 1)
          ? { status: "NEW", ids: [] }
          : { status: "MATCH", ids: ["a"] };
      sessionStorage.setItem(
        `ca.draft:${viewer}:import-table`,
        JSON.stringify({
          rows: Array.from({ length: 101 }, (_, i) => ({
            key: i,
            name: `Wine ${i}`,
            kind: "WINE",
            year: "",
            qty: "1",
          })),
          cellarId: "home",
          importId: "import-1",
          sentIn: [],
        }),
      );
      const real = handlers.mutation;
      let refused = false;
      handlers.mutation = async (vars) => {
        const rows = (vars.input as { rows: Row[] } | undefined)?.rows;
        if (rows === undefined) return real(vars);
        if (rows[0]?.rowIndex === 100 && !refused) {
          refused = true;
          return { data: null, errors: [{ message: "busy" }] };
        }
        if (rows[0]?.rowIndex !== 0 || !refused) return real(vars);
        // The first page again: the cellar has it, opens no draft, and names
        // the one it opened the first time.
        return {
          data: {
            importCellarItems: {
              __typename: "ImportCellarItemsPayload",
              added: 0,
              toFinish: 0,
              rows: {
                edges: only
                  ? rows.map(({ rowIndex }) => ({
                      node: {
                        rowIndex,
                        cellarItemId: null,
                        cellarItemIds: [],
                        draftId: `d-${rowIndex}`,
                      },
                    }))
                  : draft
                    ? [
                        {
                          node: {
                            rowIndex: 1,
                            cellarItemId: null,
                            cellarItemIds: [],
                            draftId: "d-1",
                          },
                        },
                      ]
                    : [],
              },
            },
          },
        };
      };
      try {
        render("type", "home");
        await settle(350);
        await click(
          only
            ? /101/
            : draft
              ? /^Add 100 to Home/
              : /^Add 101 to Home Cellar$/,
        );
        await settle(20);
        assert.match(
          page(),
          only
            ? /To finish/
            : draft
              ? /99 bottles are in Home Cellar/
              : /100 bottles are in Home Cellar/,
        );
        toasts.length = 0;
        await chevron();
      } finally {
        handlers.mutation = real;
      }
    };
    const second = () =>
      toasts.at(-1)?.opts.secondAction as
        { label: string; onClick: () => void } | undefined;
    const undo = async () => {
      const act1 = toasts.at(-1)?.opts.undo as (() => void) | undefined;
      await act(async () => act1?.());
      await settle(20);
    };

    test("one toast says both, with both acts", async () => {
      await closeAfterPart();
      assert.equal(toasts.length, 1);
      assert.equal(toasts[0]?.title, "Added 100 to Home Cellar");
      assert.equal(toasts[0]?.opts.description, "Kept in To finish.");
      assert.equal(second()?.label, "Discard");
    });

    test("Undo first: the bottles go, and Discard is still offered", async () => {
      await closeAfterPart();
      mutations.length = 0;
      await undo();
      assert.equal(mutations[0]?.cellarId, "home");
      assert.equal(
        ((mutations[0]?.cellarItemIds ?? []) as string[]).length,
        100,
      );
      assert.match(String(toasts.at(-1)?.title), /^Took back 100/);
      assert.equal(toasts.at(-1)?.opts.actionLabel, "Discard");
      mutations.length = 0;
      await undo();
      assert.deepEqual(
        mutations.map((m) => m.onboardingId),
        ["d-100"],
      );
    });

    test("a draft the first send opened goes with Undo, and is not counted as kept after", async () => {
      await closeAfterPart({ draft: true });
      assert.equal(toasts[0]?.opts.description, "Kept 2 in To finish.");
      mutations.length = 0;
      await undo();
      assert.deepEqual(
        mutations.flatMap((m) => (m.draftIds as string[] | undefined) ?? []),
        ["d-1"],
      );
      assert.equal(toasts.at(-1)?.opts.description, "Kept in To finish.");
      mutations.length = 0;
      await undo();
      assert.deepEqual(
        mutations.map((m) => m.onboardingId),
        ["d-100"],
      );
    });

    test("nor is it taken back again once Discard has removed it", async () => {
      await closeAfterPart({ draft: true });
      await act(async () => second()?.onClick());
      await settle(20);
      mutations.length = 0;
      await undo();
      assert.equal(
        mutations.some((m) => m.draftIds !== undefined),
        false,
      );
      assert.match(String(toasts.at(-1)?.title), /^Took back 99/);
    });

    test("R-282: only drafts landed: Discard takes them all, and leaves nothing to undo", async () => {
      await closeAfterPart({ only: "drafts" });
      assert.equal(toasts[0]?.title, "100 in To finish");
      mutations.length = 0;
      await act(async () => second()?.onClick());
      await settle(20);
      assert.equal(new Set(mutations.map((m) => m.onboardingId)).size, 101);
      assert.equal(toasts.at(-1)?.title, "101 drafts discarded");
      assert.equal(toasts.at(-1)?.opts.description, undefined);
      assert.equal(toasts.at(-1)?.opts.undo, undefined);
    });

    test("Discard first: the draft goes, and Undo is still offered, with no Discard after", async () => {
      await closeAfterPart();
      mutations.length = 0;
      await act(async () => second()?.onClick());
      await settle(20);
      assert.deepEqual(
        mutations.map((m) => m.onboardingId),
        ["d-100"],
      );
      assert.equal(toasts.at(-1)?.title, "Draft discarded");
      assert.equal(
        toasts.at(-1)?.opts.description,
        "Added 100 to Home Cellar.",
      );
      await undo();
      assert.match(String(toasts.at(-1)?.title), /^Took back 100/);
      assert.equal(toasts.at(-1)?.opts.undo, undefined);
    });
  });

  describe("R-269: the session ends while Type it is open", () => {
    const realFetch = globalThis.fetch;
    const realQuery = handlers.query;
    const assign = window.location.assign;
    const went: string[] = [];
    let session: unknown = null;
    beforeEach(() => {
      went.length = 0;
      window.location.assign = (href: string | URL) => {
        went.push(String(href));
      };
      globalThis.fetch = (async () =>
        new Response(JSON.stringify(session), {
          headers: { "content-type": "application/json" },
        })) as unknown as typeof fetch;
      handlers.query = async () => ({
        data: {
          importMatches: {
            __typename: "NotFoundError",
            code: "NOT_FOUND",
            message: "No such cellar",
          },
        },
      });
    });
    afterEach(() => {
      globalThis.fetch = realFetch;
      handlers.query = realQuery;
      window.location.assign = assign;
      session = null;
    });

    for (const width of ["phone", "desktop"]) {
      test(`${width}: it says so, and Sign in comes back to Type it with the rows kept`, async () => {
        wide = width === "desktop";
        render("type", "home");
        await typeInto(nameCell(1), "Alpha");
        await settle(300);
        assert.match(page(), /You’re signed out\. Sign in again\./);
        assert.doesNotMatch(page(), /can’t add to this cellar|Try again/);
        await click(/^Sign in$/);
        assert.deepEqual(went, [
          `/sign-in?returnTo=${encodeURIComponent("/add/import?mode=type&cellar=home")}`,
        ]);
        assert.match(Object.values({ ...sessionStorage }).join(), /Alpha/);
      });
    }

    test("closing keeps the rows in Type it, and says why once", async () => {
      const real = handlers.mutation;
      handlers.mutation = async () => ({
        data: {
          importCellarItems: {
            __typename: "NotFoundError",
            code: "NOT_FOUND",
            reason: "SIGNED_OUT",
            message: "signed out",
          },
        },
      });
      try {
        render("type", "home");
        await typeInto(nameCell(1), "Alpha");
        await settle(300);
        for (const _ of [1, 2]) {
          await chevron();
          assert.equal(page().split("You’re signed out").length, 2);
        }
      } finally {
        handlers.mutation = real;
      }
      assert.equal(backs + replaced.length, 1);
      assert.match(Object.values({ ...sessionStorage }).join(), /Alpha/);
    });

    test("signed in, a cellar that is no longer theirs still says that", async () => {
      session = { user: { id: viewer }, session: {} };
      render("type", "home");
      await typeInto(nameCell(1), "Alpha");
      await settle(300);
      assert.match(page(), /You can’t add to this cellar any more/);
      button(/^Try again$/);
    });
  });
});
