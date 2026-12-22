/**
 * DSA-55 · the type table's keys and lines, rendered inside the import
 * dialog: Return only writes a match that answers the row as typed (F-23),
 * the first listed until the arrows move it (V1-16); Escape keeps typed rows
 * in To finish (F-24, V2-1);
 * each row's line belongs to its own name cell (F-25); a row left unanswered
 * is said, in the row and the footer (F-26); `?name=` fills row 1 (F-131).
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

let search = new URLSearchParams();
let leaves = 0;
mock.module("next/navigation", () => ({
  usePathname: () => "/add/import",
  useRouter: () => ({ push() {}, replace() {}, back() {}, refresh() {} }),
  useSearchParams: () => search,
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({
    push() {},
    replace: () => {
      leaves += 1;
    },
    back: () => {
      leaves += 1;
    },
  }),
}));
mock.module("@/hooks/useMediaQuery", () => ({
  useMediaQuery: () => true,
  breakpointUp: () => "(min-width: 900px)",
}));

const auth = await import("@/lib/api/auth-client");
let viewer = "viewer-1";
mock.module("@/lib/api/auth-client", () => ({
  ...auth,
  useSession: () => ({
    session: { user: { id: viewer } },
    status: "ready",
    refresh: async () => {},
  }),
}));

type Vars = Record<string, unknown>;
type Row = { rowIndex: number; name: string };
let answer: (row: Row) => { status: string; ids: string[] } = () => ({
  status: "NEW",
  ids: [],
});
const mutations: Vars[] = [];

const { Client, fetchExchange } = await import("@urql/core");
const client = new Client({
  url: "http://test.invalid/graphql",
  preferGetMethod: false,
  exchanges: [fetchExchange],
  fetch: async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as {
      query: string;
      variables: Vars;
    };
    if (/^\s*mutation\b/.test(body.query)) {
      mutations.push(body.variables);
      const input = body.variables.input as
        { rows: { rowIndex: number }[] } | undefined;
      const data =
        input === undefined
          ? null
          : {
              importCellarItems: {
                __typename: "ImportCellarItemsPayload",
                added: 0,
                toFinish: input.rows.length,
                rows: {
                  edges: input.rows.map(({ rowIndex }) => ({
                    node: {
                      rowIndex,
                      cellarItemId: null,
                      cellarItemIds: [],
                      draftId: `d-${rowIndex}`,
                    },
                  })),
                },
              },
            };
      return new Response(JSON.stringify({ data }), {
        headers: { "content-type": "application/json" },
      });
    }
    const rows = body.variables.rows as Row[];
    const data = {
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
    };
    return new Response(JSON.stringify({ data }), {
      headers: { "content-type": "application/json" },
    });
  },
});

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { Provider } = await import("urql");
const { ImportScreen } = await import("./ImportScreen");

const MINE = [{ id: "home", name: "Home Cellar", home: true }];

const settle = async (ms = 0) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
};

const nameCell = (n: number) => {
  const input = document.body.querySelector<HTMLInputElement>(
    `input[aria-label="Name, row ${n}"]`,
  );
  assert.ok(input, `no name cell for row ${n}`);
  return input;
};

const type = async (input: HTMLInputElement, text: string) => {
  await act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const press = async (target: Element, key: string) => {
  await act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
};

const commitButton = () => {
  const found = [...document.body.querySelectorAll("footer button")].at(-1);
  assert.ok(found, "no commit button");
  return found.textContent ?? "";
};

const footerText = () =>
  document.body.querySelector("footer")?.textContent ?? "";

describe("TypeTable", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    search = new URLSearchParams();
    leaves = 0;
    mutations.length = 0;
    viewer = "viewer-1";
    sessionStorage.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
  });

  const render = () =>
    act(() =>
      root.render(
        <Provider value={client as never}>
          <ImportScreen mode="type" cellars={MINE} carriedCellarId="home" />
        </Provider>,
      ),
    );

  /** The page gone and opened again: nothing of the table is left in memory. */
  const reload = async () => {
    act(() => root.unmount());
    root = createRoot(host);
    await render();
    await settle(20);
  };

  test("R-123: typed rows are there again after a reload, for that person only, and go on with the same send", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    await render();
    await settle(20);
    await type(nameCell(1), "Quillmarsh");
    await reload();
    assert.equal(nameCell(1).value, "Quillmarsh");
    assert.equal(nameCell(2).value, "", "and an empty row to type into");
    await type(nameCell(2), "Ashcombe");
    await reload();
    assert.deepEqual(
      [1, 2, 3].map((n) => nameCell(n).value),
      ["Quillmarsh", "Ashcombe", ""],
    );
    viewer = "viewer-2";
    await reload();
    assert.equal(nameCell(1).value, "", "never another person's");
    viewer = "viewer-1";
    await reload();
    assert.equal(nameCell(1).value, "Quillmarsh");
  });

  test("R-123: signing out forgets them, and so does adding them", async () => {
    const { forgetKeptDrafts } = await import("@/lib/drafts/use-kept-draft");
    answer = () => ({ status: "NEW", ids: [] });
    await render();
    await settle(20);
    await type(nameCell(1), "Quillmarsh");
    act(() => root.unmount());
    root = createRoot(host);
    forgetKeptDrafts();
    await render();
    await settle(20);
    assert.equal(nameCell(1).value, "");

    // Closing keeps the rows in To finish, so the table starts empty again.
    await type(nameCell(1), "Quillmarsh");
    await settle(300);
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[aria-label="Back to Add"]')
        ?.click();
    });
    await settle(20);
    assert.equal(mutations.length, 1);
    await reload();
    assert.equal(nameCell(1).value, "");
  });

  test("F-253: Type it opens with focus on the first Name cell", async () => {
    await render();
    await settle(20);
    assert.equal(document.activeElement, nameCell(1));
  });

  test("F-23: Return right after retyping does not write the old name's match", async () => {
    answer = (row) =>
      row.name === "Alpha"
        ? { status: "MATCH", ids: ["a"] }
        : { status: "NEW", ids: [] };
    render();
    const first = nameCell(1);
    await type(first, "Alpha");
    await settle(300);
    assert.match(document.body.textContent ?? "", /Item a · Wine/);
    // Retype and press Return before the catalogue has answered "Zed".
    await type(first, "Zed");
    await press(first, "Enter");
    await settle(300);
    assert.doesNotMatch(document.body.textContent ?? "", /Item a · Wine/);
    assert.doesNotMatch(commitButton(), /^Add 1/);
  });

  test("V1-16: Return on a half-typed name takes the first match listed, or the one the arrows chose", async () => {
    answer = () => ({ status: "CHECK", ids: ["b1", "b2"] });
    render();
    const first = nameCell(1);
    await type(first, "Beta");
    await settle(300);
    assert.ok(document.body.querySelector('[role="listbox"]'));
    // The first match is shown as the one Return takes.
    assert.equal(
      document.body
        .querySelector('[role="option"][aria-selected="true"]')
        ?.textContent?.includes("Item b1"),
      true,
    );
    await press(first, "Enter");
    await settle();
    assert.match(document.body.textContent ?? "", /Item b1 · Wine/);
    assert.match(commitButton(), /^Add 1 to Home Cellar$/);

    const second = nameCell(2);
    await type(second, "Bet");
    await settle(300);
    await press(second, "ArrowDown");
    await press(second, "Enter");
    await settle();
    assert.match(document.body.textContent ?? "", /Item b2 · Wine/);
    assert.match(commitButton(), /^Add 2 to Home Cellar$/);
  });

  test("V1-16: an exact name fills its kind", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render();
    await type(nameCell(1), "Alpha");
    await settle(300);
    const kind = document.body.querySelector<HTMLSelectElement>(
      'select[aria-label="Kind, row 1"]',
    );
    assert.equal(kind?.value, "WINE");
  });

  test("CAPTURE-14, V1-31: Bottles are counted, and one out of range says what it adds", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render();
    await type(nameCell(1), "Alpha");
    await settle(300);
    const bottles = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Bottles, row 1"]',
    );
    assert.ok(bottles);
    await type(bottles, "4");
    assert.match(commitButton(), /^Add 4 to Home Cellar$/);
    assert.doesNotMatch(document.body.textContent ?? "", /Check bottles/);
    await type(bottles, "5000");
    assert.match(document.body.textContent ?? "", /Check bottles: adds 99/);
    assert.equal(bottles.getAttribute("aria-invalid"), "true");
    assert.match(commitButton(), /^Add 99 to Home Cellar$/);
  });

  test("F-24, V2-1: Escape keeps typed rows in To finish, then leaves", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render();
    await type(nameCell(1), "Alpha");
    await settle(300);
    await press(nameCell(1), "Enter");
    await settle();
    const second = nameCell(2);
    assert.equal(document.activeElement, second);
    await press(second, "Escape");
    await settle();
    await settle(20);
    const kept = mutations[0]?.input as {
      cellarId: string;
      rows: { name: string; itemId?: string; itemType?: string }[];
    };
    assert.equal(kept.cellarId, "home");
    assert.deepEqual(
      kept.rows.map((r) => [r.name, r.itemId, r.itemType]),
      [["Item a", undefined, "WINE"]],
    );
    assert.equal(leaves, 1);
  });

  test("F-24: with nothing typed, one Escape leaves", async () => {
    render();
    await press(nameCell(1), "Escape");
    await settle();
    assert.equal(leaves, 1);
  });

  test("F-237: below sm each entry stacks; Name and its line span the row", async () => {
    answer = () => ({ status: "NEW", ids: [] });
    render();
    await type(nameCell(1), "Alpha");
    await settle(300);
    const cls = (el: Element | null | undefined) =>
      (el?.getAttribute("class") ?? "").split(/\s+/);
    const table = document.body.querySelector('table[aria-label="Type it"]');
    assert.ok(table);
    // Desktop keeps its fixed table; phones drop table layout for blocks.
    assert.ok(cls(table).includes("table-fixed"));
    assert.ok(cls(table).includes("max-sm:block"));
    assert.ok(cls(table.querySelector("thead")).includes("max-sm:sr-only"));
    const row = nameCell(1).closest("tr");
    assert.ok(cls(row).includes("max-sm:grid"), "a phone row is a grid");
    assert.ok(
      cls(nameCell(1).closest("td")).includes("max-sm:col-span-3"),
      "Name spans the phone row, so it and its status never crush",
    );
    // Kind, Year and Bottles share the line under it.
    for (const word of ["Kind", "Year", "Bottles"]) {
      const td = document.body
        .querySelector(`[aria-label="${word}, row 1"]`)
        ?.closest("td");
      assert.ok(td, `no ${word} cell`);
      assert.ok(!cls(td).includes("max-sm:col-span-3"));
    }
    // The footer's key hints step aside on a phone, so the count and the
    // commit button fit at 390.
    const keys = document.body.querySelector('[data-slot="type-keys"]');
    assert.ok(keys, "the key hints are drawn from sm up");
    assert.ok(cls(keys).includes("max-sm:hidden"));
  });

  test("F-25: a row's line describes its own name cell", async () => {
    answer = () => ({ status: "MATCH", ids: ["a"] });
    render();
    const first = nameCell(1);
    await type(first, "Alpha");
    await settle(300);
    const ids = first.getAttribute("aria-describedby") ?? "";
    assert.ok(ids !== "", "name cell has no description");
    const line = ids
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    assert.match(line, /Item a · Wine/);
  });

  test("F-26: a row Tabbed past unanswered is said in the row and the footer", async () => {
    answer = () => ({ status: "NEW", ids: [] });
    render();
    const first = nameCell(1);
    await type(first, "Pilsner Urq");
    await settle(300);
    await act(async () => first.blur());
    await settle();
    assert.match(
      document.getElementById(first.getAttribute("aria-describedby") ?? "-")
        ?.textContent ?? "",
      /No match/,
    );
    assert.match(footerText(), /1 needs a kind/);
  });

  test("R-160, VI-5: the button never offers to leave a row out; it is off, and says which row", async () => {
    answer = (row) =>
      row.name === "Muga"
        ? { status: "MATCH", ids: ["muga"] }
        : { status: "NEW", ids: [] };
    await render();
    await type(nameCell(1), "Muga");
    await press(nameCell(1), "Enter");
    await type(nameCell(2), "Homemade");
    await settle(320);
    const button = [
      ...document.body.querySelectorAll<HTMLButtonElement>("footer button"),
    ].at(-1);
    assert.equal(button?.textContent, "Add 1 to Home Cellar");
    assert.equal(button?.getAttribute("aria-disabled"), "true");
    const why = button?.getAttribute("aria-describedby") ?? "";
    assert.equal(
      document.getElementById(why)?.textContent,
      "Pick a kind for row 2",
    );
    await act(async () => button?.click());
    assert.equal(mutations.length, 0);
  });

  test("F-131: ?name= fills row 1", async () => {
    search = new URLSearchParams("name=Barolo");
    render();
    await settle();
    assert.equal(nameCell(1).value, "Barolo");
    assert.equal(nameCell(2).value, "");
  });
});
