/**
 * R-314: Edit item opens on this item's own maker as the server has it now,
 * never on an answer kept from another item or from before a save. The real
 * sheet, urql client and graphcache against a server that takes its time;
 * only the dialog's frame and the maker picker's list are stood in for.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const realAuth = await import("@/lib/api/auth-client");
mock.module("@/lib/api/auth-client", () => ({
  ...realAuth,
  useSession: () => ({ session: { user: { id: "ana" } }, pending: false }),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, back: () => {} }),
  usePathname: () => "/cellars/c",
  useSearchParams: () => new URLSearchParams(),
}));
// Closed, the real dialog keeps its body for its way out; this one for good.
mock.module("@/components/app/ResponsiveDialog", () => ({
  ResponsiveDialog: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));
let pickMaker: (name: string) => void = () => {};
mock.module("@/components/brand/MakerSheet", () => ({
  MakerSheet: ({
    onPick,
  }: {
    onPick: (name: string, option: null) => void;
  }) => {
    pickMaker = (name) => onPick(name, null);
    return null;
  },
}));

const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Provider } = await import("urql");
const { makeApiClient } = await import("@/lib/api/urql-client");
const { ItemEditSheet } = await import("./ItemForm");

/** Each wine's makers on the server, the primary first. */
let makers: Record<string, string[]> = {};
let brandReads = 0;
let refuse = false;
const wine = (id: string) => ({
  __typename: "Wine",
  id,
  type: "WINE",
  name: `Wine ${id}`,
  description: null,
  country: null,
  vintage: "2016-01-01",
  wineStyle: "RED",
  variety: "Merlot",
  region: "Rioja",
  alcoholContentPercentage: 13,
  vineyardDesignation: null,
  specialDesignation: null,
  barcode: null,
  createdById: "ana",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  score: { __typename: "ItemScore", average: null, count: 0 },
  unconfirmedFields: [],
  correction: {
    __typename: "ItemCorrection",
    canRereadLabel: false,
    canSuggestDetails: false,
  },
  brands: {
    __typename: "ItemBrandConnection",
    edges: (makers[id] ?? []).map((name, index) => ({
      __typename: "ItemBrandEdge",
      node: {
        __typename: "ItemBrand",
        id: `${id}-${name}`,
        isPrimary: index === 0,
        brand: { __typename: "Brand", id: name, name },
      },
    })),
  },
});
const forbidden = {
  __typename: "ForbiddenError",
  code: "FORBIDDEN",
  message: "Not yours",
  reason: null,
};
const answerTo = (query: string, v: Record<string, string>): object => {
  const linked = makers[v.itemId] ?? [];
  if (query.includes("mutation UpdateItem")) {
    return {
      updateItem: {
        __typename: "MutationUpdateItemSuccess",
        data: wine(v.itemId),
      },
    };
  }
  if (query.includes("mutation ResolveBrand")) {
    return { resolveBrand: { __typename: "Brand", id: v.name, name: v.name } };
  }
  if (query.includes("mutation ReplaceItemBrand")) {
    if (refuse) return { replaceItemBrand: forbidden };
    makers[v.itemId] = [
      v.brandId,
      ...linked.filter((b) => b !== v.brandId && b !== v.replacesBrandId),
    ];
    return {
      replaceItemBrand: {
        __typename: "ItemBrand",
        id: `${v.itemId}-${v.brandId}`,
        isPrimary: true,
      },
    };
  }
  if (query.includes("mutation UnlinkItemBrand")) {
    makers[v.itemId] = linked.filter((b) => b !== v.brandId);
    return {
      unlinkItemBrand: { __typename: "UnlinkedItemBrand", brandId: v.brandId },
    };
  }
  if (query.includes("query ItemCorrection")) brandReads += 1;
  return { item: { __typename: "QueryItemSuccess", data: wine(v.itemId) } };
};
const serve = async (_url: unknown, init?: RequestInit) => {
  const { query, variables } = JSON.parse(String(init?.body));
  // What it answers is what it held when asked.
  const data = answerTo(query, variables);
  await new Promise((resolve) => setTimeout(resolve, 30));
  return new Response(JSON.stringify({ data }), {
    headers: { "content-type": "application/json" },
  });
};

let root: ReturnType<typeof createRoot>;
let show: (open: boolean) => void = () => {};
let step: (itemId: string) => void = () => {};
const Pane = () => {
  const [open, setOpen] = useState(false);
  const [itemId, setItemId] = useState("one");
  show = setOpen;
  step = setItemId;
  return (
    <>
      <i data-open={open} />
      <ItemEditSheet
        open={open}
        onOpenChange={setOpen}
        itemId={itemId}
        type="WINE"
      />
    </>
  );
};
beforeEach(async () => {
  window.sessionStorage.clear();
  makers = { one: ["ALPHA"], two: ["BETA"] };
  brandReads = 0;
  refuse = false;
  const { client } = makeApiClient({ fetch: serve as typeof fetch });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(
      <Provider value={client}>
        <Pane />
      </Provider>,
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const shownMaker = () =>
  document.querySelector('[data-slot="maker-field"]')?.textContent;
const until = async (what: string, done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i += 1) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
  assert.ok(done(), what);
};
const openEdit = async () => {
  await act(async () => show(true));
  assert.equal(shownMaker(), undefined, "no form before this opening's read");
  await until("the form", () => shownMaker() !== undefined);
};
const close = () => act(async () => show(false));
const next = (itemId: string) => act(async () => step(itemId));
const submit = () =>
  act(async () => {
    document
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
const pickAndSave = async (name: string) => {
  await act(async () => pickMaker(name));
  await submit();
  await until(
    "saved",
    () => document.querySelector('[data-open="false"]') !== null,
  );
};

test("a maker saved, then changed again on the same page: only the last is left", async () => {
  await openEdit();
  assert.equal(shownMaker(), "ALPHA");
  await pickAndSave("GAMMA");
  await openEdit();
  assert.equal(shownMaker(), "GAMMA");
  await pickAndSave("DELTA");
  assert.deepEqual(makers.one, ["DELTA"]);
});

test("a maker cleared, or a first one, is what the next opening shows", async () => {
  await openEdit();
  await pickAndSave("");
  await openEdit();
  assert.equal(shownMaker(), "No maker");
  await pickAndSave("GAMMA");
  await openEdit();
  assert.equal(shownMaker(), "GAMMA");
  await pickAndSave("DELTA");
  assert.deepEqual(makers.one, ["DELTA"]);
});

for (const [name, left] of [
  ["GAMMA", ["GAMMA"]],
  ["", []],
] as const) {
  test(`the pane's next wine opens on its own maker: ${name || "No maker"} changes that one`, async () => {
    await openEdit();
    await close();
    await next("two");
    await openEdit();
    assert.equal(shownMaker(), "BETA");
    await pickAndSave(name);
    assert.deepEqual(makers, { one: ["ALPHA"], two: [...left] });
    // And back: the first wine's own again.
    await next("one");
    await openEdit();
    assert.equal(shownMaker(), "ALPHA");
  });
}

test("closed and opened on the next wine before the first one answered", async () => {
  await act(async () => show(true));
  await close();
  await next("two");
  await openEdit();
  assert.equal(shownMaker(), "BETA");
});

test("the form stays as it is while it is open, whatever is read behind it", async () => {
  await openEdit();
  const field = document.querySelector('[data-slot="maker-field"]');
  await act(async () => pickMaker("GAMMA"));
  await act(() => new Promise((resolve) => setTimeout(resolve, 120)));
  assert.equal(document.querySelector('[data-slot="maker-field"]'), field);
  assert.equal(shownMaker(), "GAMMA");
  assert.equal(brandReads, 1);
});

test("somebody else's wine: the change is refused in words and its maker stays", async () => {
  await openEdit();
  refuse = true;
  await act(async () => pickMaker("GAMMA"));
  await submit();
  await until("the refusal", () =>
    /Only whoever added this can change its maker/.test(
      document.body.textContent ?? "",
    ),
  );
  assert.deepEqual(makers.one, ["ALPHA"]);
});
