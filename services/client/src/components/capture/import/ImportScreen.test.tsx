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

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const replaced: string[] = [];
let backs = 0;
mock.module("next/navigation", () => ({
  usePathname: () => "/add/import",
  useRouter: () => ({ push() {}, replace() {}, back() {}, refresh() {} }),
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({
    push() {},
    replace: (href: string) => replaced.push(href),
    back: () => {
      backs += 1;
    },
  }),
}));
mock.module("@/hooks/useMediaQuery", () => ({
  useMediaQuery: () => true,
  breakpointUp: () => "(min-width: 900px)",
}));

type Vars = Record<string, unknown>;
const queries: Vars[] = [];
const mutations: Vars[] = [];
type Row = { rowIndex: number; name: string };
let answer: (row: Row) => { status: string; ids: string[] } = () => ({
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
              const { status, ids } = answer(row);
              return {
                node: {
                  rowIndex: row.rowIndex,
                  status,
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
    const input = vars.input as {
      rows: { rowIndex: number; itemId?: string }[];
    };
    return {
      data: {
        importCellarItems: {
          __typename: "ImportCellarItemsPayload",
          added: input.rows.filter((r) => r.itemId !== undefined).length,
          toFinish: 0,
          rows: {
            edges: input.rows.map((r) => ({
              node: {
                rowIndex: r.rowIndex,
                cellarItemId:
                  r.itemId === undefined ? null : `ci-${r.rowIndex}`,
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
    queries.length = 0;
    mutations.length = 0;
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

  const load = async (text: string, name = "cellar.csv") => {
    const input =
      document.body.querySelector<HTMLInputElement>('input[type="file"]');
    assert.ok(input);
    const file = new File([text], name, { type: "text/csv" });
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
      button(/^Add 1 to Home Cellar$/).click();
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
        button(/^Add 0 to Basement Racks$/).click();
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
});
