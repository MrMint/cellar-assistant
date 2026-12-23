/**
 * R-158: Type it over several visits on a phone. A left page is hidden, not
 * unmounted (Cache Components), which `<Activity>` does here as Next does: a
 * visit that ended leaves nothing for the next one, which has the name search
 * carried in, a send of its own, and a Back that works.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) {
  GlobalRegistrator.register({ url: "http://localhost/" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = false;

let search = new URLSearchParams();
let leaves = 0;
/** Where each replace went, and whether it was the sheet's entry it took. */
let landed: [string, boolean][] = [];
const overlaid = () =>
  (window.history.state as { caOverlay?: number } | null)?.caOverlay !==
  undefined;
mock.module("next/navigation", () => ({
  usePathname: () => "/add/import",
  useRouter: () => ({ push() {}, replace() {}, back() {}, refresh() {} }),
  useSearchParams: () => search,
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({
    push() {},
    replace: (href: string) => {
      leaves += 1;
      landed.push([href, overlaid()]);
    },
    back: () => {
      leaves += 1;
    },
  }),
}));
mock.module("@/hooks/useMediaQuery", () => ({
  useMediaQuery: () => false,
  breakpointUp: () => "(min-width: 900px)",
}));
const auth = { ...(await import("@/lib/api/auth-client")) };
mock.module("@/lib/api/auth-client", () => ({
  ...auth,
  useSession: () => ({ session: { user: { id: "me" } }, status: "ready" }),
}));

const { Activity } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { ImportRoute } = await import("./ImportRoute");

type Input = {
  importId: string;
  cellarId: string;
  rows: { rowIndex: number; name: string; itemId?: string }[];
};
let sends: Input[] = [];
const client = new Client({
  url: "http://test.invalid/graphql",
  preferGetMethod: false,
  exchanges: [fetchExchange],
  fetch: (async (_url: unknown, init?: RequestInit) => {
    const { query, variables } = JSON.parse(String(init?.body));
    let data: unknown = {};
    if (/importMatches/.test(query)) {
      data = {
        importMatches: {
          __typename: "ImportMatches",
          matches: {
            edges: variables.rows.map((row: { rowIndex: number }) => ({
              node: {
                rowIndex: row.rowIndex,
                status: "MATCH",
                inCellar: 0,
                draftWaiting: false,
                candidates: {
                  edges: [
                    {
                      node: {
                        itemId: `i${row.rowIndex}`,
                        name: "It",
                        itemType: "WINE",
                        vintage: null,
                        score: 1,
                      },
                    },
                  ],
                },
              },
            })),
          },
        },
      };
    } else if (/importCellarItems/.test(query)) {
      const input: Input = variables.input;
      sends.push(input);
      data = {
        importCellarItems: {
          __typename: "ImportCellarItemsPayload",
          added: input.rows.filter((row) => row.itemId !== undefined).length,
          toFinish: input.rows.filter((row) => row.itemId === undefined).length,
          rows: {
            edges: input.rows.map(({ rowIndex, itemId }) => ({
              node: {
                rowIndex,
                cellarItemId: itemId === undefined ? null : `c${rowIndex}`,
                cellarItemIds: itemId === undefined ? [] : [`c${rowIndex}`],
                draftId: itemId === undefined ? `d${rowIndex}` : null,
              },
            })),
          },
        },
      };
    }
    return new Response(JSON.stringify({ data }), {
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch,
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let root: ReturnType<typeof createRoot>;
let page: {
  name: string;
  cellar: string;
  mode: "type" | "import";
  from?: "type" | "cellar";
} = { name: "", cellar: "home", mode: "type" };
const show = async (visible = true) => {
  root.render(
    <Provider value={client}>
      <Activity mode={visible ? "visible" : "hidden"}>
        <ImportRoute
          mode={page.mode}
          cellars={[
            { id: "home", name: "Home Cellar", home: true },
            { id: "shed", name: "Shed" },
          ]}
          carriedCellarId={page.cellar}
          from={page.from}
        />
      </Activity>
    </Provider>,
  );
  await wait(400);
};
/** The page put away, then opened from search with another name. */
const away = async () => {
  search = new URLSearchParams();
  await show(false);
};
const visit = async (name: string, cellar = "home") => {
  page = { ...page, name, cellar };
  search = new URLSearchParams(name === "" ? {} : { name });
  await show();
};
const names = () =>
  [
    ...document.querySelectorAll<HTMLInputElement>('input[aria-label^="Name"]'),
  ].map((input) => input.value);
const press = async (label: RegExp) => {
  const found = [...document.querySelectorAll("button")].find((b) =>
    label.test(b.getAttribute("aria-label") ?? b.textContent ?? ""),
  );
  assert.ok(found, `no ${label}`);
  found.click();
  await wait(60);
};
const type = async (label: string, text: string) => {
  const field = document.querySelector<HTMLInputElement>(
    `input[aria-label="${label}"]`,
  );
  assert.ok(field);
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set?.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  await wait(400);
};

beforeEach(() => {
  sends = [];
  leaves = 0;
  landed = [];
  page = { name: "", cellar: "home", mode: "type" };
  sessionStorage.clear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  root.unmount();
  await wait(20);
  document.body.innerHTML = "";
});

test("added: the next visit has only the next name, its own cellar and its own send", async () => {
  await visit("Foo");
  assert.deepEqual(names(), ["Foo", ""]);
  await press(/^Add 1 to Home Cellar$/);
  await away();
  await visit("Bar", "shed");
  assert.deepEqual(names(), ["Bar", ""]);
  await press(/^Add 1 to Shed$/);
  assert.deepEqual(
    sends.map((send) => [send.cellarId, send.rows.map((row) => row.name)]),
    [
      ["home", ["Foo"]],
      ["shed", ["Bar"]],
    ],
  );
  assert.notEqual(sends[0]?.importId, sends[1]?.importId);
});

test("kept in To finish by Back: the next visit is empty, and its Back leaves", async () => {
  await visit("");
  await type("Name, row 1", "Foo");
  await press(/^Back to Add$/);
  assert.equal(sends.length, 1);
  assert.equal(leaves, 1);
  await away();
  await visit("");
  assert.deepEqual(names(), [""]);
  await press(/^Back to Add$/);
  assert.equal(leaves, 2);
  assert.equal(sends.length, 1);
});

test("closed with nothing typed: the next visit has the next name, and Back leaves", async () => {
  await visit("Foo");
  await press(/^Back to Add$/);
  await away();
  await visit("Bar");
  assert.deepEqual(names(), ["Bar", ""]);
  await press(/^Back to Add$/);
  assert.equal(leaves, 2);
});

test("left in the middle: the rows come back, with the next name after them (R-123)", async () => {
  await visit("");
  await type("Name, row 1", "Foo");
  await away();
  await visit("Bar");
  assert.deepEqual(names(), ["Foo", "Bar", ""]);
  assert.equal(sends.length, 0);
});

test("the spreadsheet import's Back works on a second visit too", async () => {
  page.mode = "import";
  await visit("");
  await press(/^Back to Add$/);
  await away();
  await visit("");
  await press(/^Back to Add$/);
  assert.equal(leaves, 2);
});

test("R-388: Type it leads to the import, whose Back is Type it, rows and all", async () => {
  await visit("");
  await type("Name, row 1", "Foo");
  await press(/^Import a spreadsheet$/);
  const [href] = landed[0] ?? [];
  assert.equal(href, "/add/import?mode=import&cellar=home&from=type");
  assert.equal(sends.length, 0);
  page = { ...page, mode: "import", from: "type" };
  await visit("");
  await press(/^Back to Type it$/);
  assert.equal(landed[1]?.[0], "/add/import?mode=type&cellar=home");
  page = { name: "", cellar: "home", mode: "type" };
  await visit("");
  assert.deepEqual(names(), ["Foo", ""]);
});

test("R-388: opened from a cellar, Back names it and goes there", async () => {
  page = { ...page, mode: "import", from: "cellar" };
  await visit("", "shed");
  await press(/^Back to Shed$/);
  assert.equal(leaves, 1);
  assert.equal(landed[0]?.[0], "/cellars/shed/items");
});

test("R-241: the shelf takes the page's own entry, so Back is not Type it again", async () => {
  await visit("Foo");
  // As the browser: the sheet's entry is over the page's, and Back pops it.
  window.history.replaceState({ caOverlay: 1 }, "");
  const real = window.history.back;
  window.history.back = () => {
    setTimeout(() => {
      window.history.replaceState(null, "");
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, 0);
  };
  try {
    await press(/^Add 1 to Home Cellar$/);
    await wait(60);
    assert.deepEqual(landed, [["/cellars/home/items?landed=c0", false]]);
    assert.equal(sends.length, 1);
  } finally {
    window.history.back = real;
  }
});
