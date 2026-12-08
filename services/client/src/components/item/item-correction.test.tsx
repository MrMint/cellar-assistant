/**
 * X19 / D8 in the browser (happy-dom): the edit form's AI helpers only
 * *propose* — a suggestion is a chip under its field, the field is untouched
 * until the chip is tapped, and a used value carries the field's AI mark —
 * the wine vintage takes a year or the NV chip, and the item page's
 * "Wrong maker? Change it" opens the maker sheet, where a tap sets the maker
 * and the one it already has writes nothing.
 *
 * The client is real (urql + `fetchExchange`) over a stubbed `fetch` that
 * answers by operation name and records what was sent.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ApiFailure } from "@/lib/api/result";

GlobalRegistrator.register({ url: "http://localhost/wines/w1/edit" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const pushed: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => pushed.push(href),
    refresh: () => {},
    back: () => {},
  }),
  usePathname: () => "/wines/w1/edit",
  useSearchParams: () => new URLSearchParams(),
}));

window.matchMedia = ((query: string) => {
  const min = /min-width:\s*(\d+)px/.exec(query);
  return {
    matches: min !== null && 390 >= Number(min[1]),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
}) as typeof window.matchMedia;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { createClient, fetchExchange, Provider } = await import("urql");
const { ItemForm } = await import("./ItemForm");
const { ChangeBrand } = await import("./ChangeBrand");
const { useBrandChange } = await import("./brand-change");
const { correctionOutcome, correctionSummary } = await import(
  "./ItemCorrectionPanel"
);

const CAPABILITIES = {
  semanticSearch: true,
  imageSearch: false,
  labelRead: true,
  menuScan: true,
  recipePhoto: true,
  tierListInsights: true,
  detailSuggestions: true,
};

type Sent = { operationName?: string; variables: Record<string, unknown> };

const clientAnswering = (answers: Record<string, unknown>) => {
  const sent: Sent[] = [];
  const client = createClient({
    url: "http://api.test/graphql",
    exchanges: [fetchExchange],
    // Queries as POST too, so the stub reads every operation from the body.
    preferGetMethod: false,
    fetch: (async (_input: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Sent & { query: string };
      const name =
        body.operationName ??
        /(?:query|mutation)\s+(\w+)/.exec(body.query)?.[1];
      sent.push({ operationName: name, variables: body.variables });
      const data =
        name === "AiCapabilities"
          ? {
              me: {
                __typename: "Viewer",
                id: "u1",
                aiCapabilities: CAPABILITIES,
              },
            }
          : (answers[name ?? ""] ?? {});
      return new Response(JSON.stringify({ data }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch,
  });
  return { client, sent };
};

let container: HTMLElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

const mount = async (node: React.ReactNode) => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root?.render(node));
  await flush(20);
};

const flush = async (ms = 0) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};

const button = (name: string | RegExp) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
    typeof name === "string"
      ? (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name
      : name.test(b.getAttribute("aria-label") ?? b.textContent ?? ""),
  );

const click = async (element: HTMLElement | undefined) => {
  assert.ok(element, "element to click");
  await act(async () => element.click());
  await flush(30);
};

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  container = null;
  document.body.innerHTML = "";
});

const wineForm = (client: ReturnType<typeof createClient>) => (
  <Provider value={client}>
    <ItemForm
      id="w1"
      type="WINE"
      defaultValues={{
        name: "Lytton Springs",
        description: "",
        country: "",
        // No reference options load in this test, so a picker value would
        // not survive the first render; the text and year fields carry it.
        attributes: { vintage: "2016-01-01", region: "" },
      }}
      onSavedHref="/wines/w1"
      brand={{ brandId: "b1", name: "Ridge" }}
      correction={{ canRereadLabel: false, canSuggestDetails: true }}
    />
  </Provider>
);

describe("the edit form's correction loop (X19)", () => {
  test("only the helpers this item supports are offered", async () => {
    const { client } = clientAnswering({});
    await mount(wineForm(client));
    assert.ok(button("Suggest details"), "Suggest details is offered");
    assert.equal(button("Re-read label"), undefined, "no label kept");
    // The maker is the form's Maker row now, starting from the item's.
    const maker = document.querySelector<HTMLButtonElement>(
      '[data-slot="maker-field"]',
    );
    assert.equal(maker?.textContent?.trim(), "Ridge");
  });

  test("a suggestion is a chip — the field changes only when it is tapped", async () => {
    const { client, sent } = clientAnswering({
      SuggestItemDetails: {
        suggestItemDetails: {
          __typename: "ItemDetailSuggestions",
          abstained: false,
          note: "Ridge Lytton Springs.",
          defaults: { wine: { region: "Dry Creek Valley" } },
        },
      },
    });
    await mount(wineForm(client));
    await click(button("Suggest details"));

    const call = sent.find((s) => s.operationName === "SuggestItemDetails");
    assert.ok(call, "the suggestion pass ran");
    assert.deepEqual(call.variables.input, {
      name: "Lytton Springs",
      brandName: "Ridge",
      country: null,
      attributes: { vintage: "2016-01-01" },
    });

    const region = document.querySelector<HTMLInputElement>(
      'input[name="attributes.region"]',
    );
    assert.equal(region?.value, "", "nothing applied by itself");
    const chip = button("Use suggested Region: Dry Creek Valley");
    assert.ok(chip, "the chip names the field and the value");
    assert.match(document.body.textContent ?? "", /1 suggestion below/);

    await click(chip);
    assert.equal(
      document.querySelector<HTMLInputElement>(
        'input[name="attributes.region"]',
      )?.value,
      "Dry Creek Valley",
    );
    assert.equal(button("Use suggested Region: Dry Creek Valley"), undefined);
    assert.ok(
      document.querySelector('[data-ai-draft="suggested"]'),
      "a used suggestion carries the AI mark",
    );
  });

  test("an abstention suggests nothing, and says so", async () => {
    const { client } = clientAnswering({
      SuggestItemDetails: {
        suggestItemDetails: {
          __typename: "ItemDetailSuggestions",
          abstained: true,
          note: "I do not know this wine.",
          defaults: {},
        },
      },
    });
    await mount(wineForm(client));
    await click(button("Suggest details"));
    assert.match(document.body.textContent ?? "", /Not sure what this is/);
    assert.equal(document.querySelector('[data-slot="ai-proposal"]'), null);
  });

  test("the vintage is a year or the NV chip", async () => {
    const { client } = clientAnswering({});
    await mount(wineForm(client));
    const nv = button("NV");
    assert.equal(nv?.getAttribute("aria-pressed"), "false");
    await click(nv);
    assert.equal(button("NV")?.getAttribute("aria-pressed"), "true");
    const year = document.querySelector<HTMLInputElement>(
      'input[name="attributes.vintage"]',
    );
    assert.ok(year?.disabled, "the year gives way to NV");
    assert.equal(year?.value, "");
  });
});

const checkForm = (
  client: ReturnType<typeof createClient>,
  unconfirmed: readonly string[],
) => (
  <Provider value={client}>
    <ItemForm
      id="w1"
      type="WINE"
      defaultValues={{
        name: "Lytton Springs",
        description: "",
        country: "",
        attributes: { vintage: "2016-01-01", region: "Dry Creek Valley" },
      }}
      onSavedHref="/wines/w1"
      brand={{ brandId: "b1", name: "Ridge" }}
      unconfirmed={unconfirmed}
    />
  </Provider>
);

const marked = (): string[] =>
  [...document.querySelectorAll("[data-check-path]")].map(
    (el) => el.getAttribute("data-check-path") ?? "",
  );

const typeInto = async (input: HTMLInputElement | null, value: string) => {
  assert.ok(input, "input to type into");
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush(30);
};

describe('"Check this" on the label read’s guesses (C3, CROSS-LOT)', () => {
  test("marks each shown field in unconfirmedFields, in form order, with the count beside Save", async () => {
    const { client } = clientAnswering({});
    // `style` is not a field this form shows by that name; `brandName`
    // is the Maker row, last on the page (F-103); unknown names are ignored.
    await mount(checkForm(client, ["region", "brandName", "name", "nope"]));
    assert.deepEqual(marked(), ["name", "attributes.region", "brandName"]);
    assert.equal(
      document.querySelectorAll('[data-slot="check-tag"]').length,
      3,
    );
    assert.equal(
      button("Review 3 guesses")?.textContent?.trim(),
      "Review 3 guesses",
      "ITM-84: the button names its act",
    );
    assert.ok(button("Save"), "Save keeps its verb");
  });

  test("editing a marked field clears its mark, and editing it back does not bring it back", async () => {
    const { client } = clientAnswering({});
    await mount(checkForm(client, ["name", "region"]));
    const name = document.querySelector<HTMLInputElement>(
      '[data-check-path="name"] input',
    );
    await typeInto(name, "Lytton Springs Zin");
    assert.deepEqual(marked(), ["attributes.region"]);
    assert.ok(button("Review 1 guess"));

    await typeInto(
      document.querySelector<HTMLInputElement>('input[name="name"]'),
      "Lytton Springs",
    );
    assert.deepEqual(marked(), ["attributes.region"], "stays cleared");
  });

  test("Looks right confirms a field without changing it", async () => {
    const { client } = clientAnswering({});
    await mount(checkForm(client, ["region"]));
    await click(button("Region looks right"));
    assert.deepEqual(marked(), []);
    assert.equal(button(/^Review \d+ guess/), undefined, "no counter left");
    assert.equal(
      document.querySelector<HTMLInputElement>(
        'input[name="attributes.region"]',
      )?.value,
      "Dry Creek Valley",
    );
  });

  test("Save sends the guesses settled here as confirmedFields, in the server's words (F-162, H-128)", async () => {
    const { client, sent } = clientAnswering({
      UpdateItem: {
        updateItem: {
          __typename: "MutationUpdateItemSuccess",
          data: { __typename: "Beer", id: "b1" },
        },
      },
    });
    // A beer: no required select, so Save goes through with no options read.
    await mount(
      <Provider value={client}>
        <ItemForm
          id="b1"
          type="BEER"
          defaultValues={{
            name: "Pliny",
            description: "",
            country: "",
            attributes: { alcoholContentPercentage: "8" },
          }}
          onSavedHref="/beers/b1"
          unconfirmed={["alcohol_content_percentage", "name", "country"]}
        />
      </Provider>,
    );
    await click(button("Strength looks right"));
    await typeInto(
      document.querySelector<HTMLInputElement>('input[name="name"]'),
      "Pliny the Elder",
    );
    await click(button("Save"));
    await flush(30);
    const update = sent.find((op) => op.operationName === "UpdateItem");
    assert.ok(update, "no updateItem sent");
    assert.deepEqual(
      [...((update.variables.confirmedFields as string[]) ?? [])].sort(),
      ["alcohol_content_percentage", "name"],
      "country was never touched, so it is not sent",
    );
  });

  test("nothing to check: no marks and no counter", async () => {
    const { client } = clientAnswering({});
    await mount(checkForm(client, []));
    assert.deepEqual(marked(), []);
    assert.equal(button(/^Review \d+ guess/), undefined);
  });
});

describe("Wrong maker? Change it (D8, CEL-53, CEL-55)", () => {
  const brandNode = (id: string, name: string) => ({
    __typename: "Brand",
    id,
    name,
    brandType: null,
    firstItemType: null,
    description: null,
    logoUrl: null,
    parentBrandId: null,
    itemCount: 1,
  });
  const makerAnswers = (extra: Record<string, unknown> = {}) => ({
    BrandsList: {
      brands: {
        __typename: "BrandConnection",
        totalCount: 2,
        pageInfo: { hasNextPage: false, endCursor: null },
        edges: [
          { cursor: "c1", node: brandNode("b9", "Hoshizora Shuzo") },
          { cursor: "c2", node: brandNode("b1", "Ridge") },
        ],
      },
    },
    BrandsSearch: {
      brandSearch: {
        __typename: "BrandSearchConnection",
        totalCount: 0,
        pageInfo: { hasNextPage: false, endCursor: null },
        edges: [],
      },
    },
    ...extra,
  });
  const ridge = { brandId: "b1", name: "Ridge" };
  const mountChange = async (client: ReturnType<typeof createClient>) => {
    await mount(
      <Provider value={client}>
        <ChangeBrand
          type="WINE"
          itemId="w1"
          itemName="Lytton Springs"
          shown={ridge}
        />
      </Provider>,
    );
    await click(button("Wrong maker? Change it"));
    await flush(60);
  };
  const optionNames = () =>
    [...document.querySelectorAll('[role="listbox"] [role="option"]')].map(
      (o) => [o.textContent?.trim(), o.getAttribute("aria-selected")],
    );
  const writes = (sent: Sent[]) =>
    sent.filter((op) =>
      ["ResolveBrand", "ReplaceItemBrand", "UnlinkItemBrand"].includes(
        op.operationName ?? "",
      ),
    );

  test("the row opens the Maker sheet: No maker, the item's maker selected, then the rest", async () => {
    const { client } = clientAnswering(makerAnswers());
    await mountChange(client);
    const dialog = document.querySelector('[role="dialog"]');
    assert.match(dialog?.textContent ?? "", /Maker/);
    assert.match(dialog?.textContent ?? "", /Lytton Springs/);
    assert.equal(
      document.querySelector('[role="listbox"]')?.getAttribute("aria-label"),
      "Makers",
    );
    assert.deepEqual(optionNames(), [
      ["No maker", "false"],
      ["Ridge", "true"],
      ["Hoshizora Shuzo", "false"],
    ]);
    assert.ok(
      document.querySelector('input[aria-label="Search or add a maker"]'),
    );
    assert.equal(button("Save brand"), undefined, "a tap sets it; no Save");
  });

  test("tapping the maker it already has writes nothing", async () => {
    const { client, sent } = clientAnswering(makerAnswers());
    await mountChange(client);
    await click(button("Ridge"));
    assert.deepEqual(writes(sent), []);
  });

  test("tapping another maker replaces this item's maker, from the shown one", async () => {
    const { client, sent } = clientAnswering(
      makerAnswers({
        ResolveBrand: {
          resolveBrand: {
            __typename: "Brand",
            id: "b9",
            name: "Hoshizora Shuzo",
          },
        },
        ReplaceItemBrand: {
          replaceItemBrand: {
            __typename: "ItemBrand",
            id: "l9",
            isPrimary: true,
          },
        },
      }),
    );
    await mountChange(client);
    await click(button("Hoshizora Shuzo"));
    const replace = sent.find((op) => op.operationName === "ReplaceItemBrand");
    assert.equal(replace?.variables.itemId, "w1");
    assert.equal(replace?.variables.type, "WINE");
    assert.equal(replace?.variables.brandId, "b9");
    assert.equal(replace?.variables.replacesBrandId, "b1");
  });

  test("a refused change says so in the sheet, which stays open", async () => {
    const { client } = clientAnswering(
      makerAnswers({
        ResolveBrand: {
          resolveBrand: {
            __typename: "Brand",
            id: "b9",
            name: "Hoshizora Shuzo",
          },
        },
        ReplaceItemBrand: {
          replaceItemBrand: {
            __typename: "ActorError",
            code: "FORBIDDEN",
            reason: null,
            retryAt: null,
            message: "not yours",
          },
        },
      }),
    );
    await mountChange(client);
    await click(button("Hoshizora Shuzo"));
    assert.equal(
      document.querySelector('[role="alert"]')?.textContent,
      "Only whoever added this can change its maker.",
    );
    assert.ok(document.querySelector('[role="listbox"]'));
  });

  test("a query no maker matches offers Add “<query>”, which makes it", async () => {
    const { client, sent } = clientAnswering(makerAnswers());
    await mountChange(client);
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-label="Search or add a maker"]',
    );
    assert.ok(input);
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )?.set;
    await act(async () => {
      setter?.call(input, "Thornapple");
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    await flush(400);
    const add = button("Add “Thornapple”");
    assert.ok(add, "the Add row");
    await click(add);
    const resolve = sent.find((op) => op.operationName === "ResolveBrand");
    assert.equal(resolve?.variables.name, "Thornapple");
  });

  test("an item with no maker offers to add one", async () => {
    const { client } = clientAnswering({});
    await mount(
      <Provider value={client}>
        <ChangeBrand type="WINE" itemId="w1" itemName="X" shown={null} />
      </Provider>,
    );
    assert.ok(button("Add the maker"));
  });
});

describe("the Maker row of the edit surfaces (F-104, F-105, FI2-17)", () => {
  const brandNode = (id: string, name: string) => ({
    __typename: "Brand",
    id,
    name,
    brandType: null,
    firstItemType: null,
    description: null,
    logoUrl: null,
    parentBrandId: null,
    itemCount: 1,
  });
  const answers = {
    BrandsList: {
      brands: {
        __typename: "BrandConnection",
        totalCount: 2,
        pageInfo: { hasNextPage: false, endCursor: null },
        edges: [
          { cursor: "c1", node: brandNode("b9", "Hoshizora Shuzo") },
          { cursor: "c2", node: brandNode("b1", "Ridge") },
        ],
      },
    },
    UpdateItem: {
      updateItem: {
        __typename: "MutationUpdateItemSuccess",
        data: { __typename: "Beer", id: "beer1" },
      },
    },
    ResolveBrand: {
      resolveBrand: { __typename: "Brand", id: "b9", name: "Hoshizora Shuzo" },
    },
    ReplaceItemBrand: {
      replaceItemBrand: { __typename: "ItemBrand", id: "l9", isPrimary: true },
    },
  };
  const brandWrites = (sent: Sent[]) =>
    sent.filter((op) =>
      ["ResolveBrand", "ReplaceItemBrand", "UnlinkItemBrand"].includes(
        op.operationName ?? "",
      ),
    );
  // A beer: no required select, so Save goes through with no options read.
  const beerForm = (
    client: ReturnType<typeof createClient>,
    surface: "page" | "sheet",
  ) => (
    <Provider value={client}>
      <ItemForm
        id="beer1"
        type="BEER"
        surface={surface}
        defaultValues={{
          name: "Pliny",
          description: "",
          country: "",
          attributes: { alcoholContentPercentage: "8" },
        }}
        onSaved={() => {}}
        brand={{ brandId: "b1", name: "Ridge" }}
        correction={{ canRereadLabel: true, canSuggestDetails: true }}
        unconfirmed={["name"]}
      />
    </Provider>
  );
  const labels = () =>
    [...document.querySelectorAll("label")].map((l) =>
      l.textContent?.replace("*", "").trim(),
    );

  test("the field is labelled Maker, never the type's word (Winery)", async () => {
    const { client } = clientAnswering({});
    await mount(beerForm(client, "page"));
    assert.ok(labels().includes("Maker"));
    assert.ok(!labels().some((l) => /Winery|Brewery|Brand/.test(l ?? "")));
  });

  test("a pick only fills the row; Save writes it to this item, from the shown maker", async () => {
    const { client, sent } = clientAnswering(answers);
    await mount(beerForm(client, "page"));
    const field = () =>
      document.querySelector<HTMLButtonElement>('[data-slot="maker-field"]');
    await click(field() ?? undefined);
    await flush(60);
    assert.ok(document.querySelector('[role="listbox"]'), "the Maker sheet");
    await click(button("Hoshizora Shuzo"));
    assert.deepEqual(brandWrites(sent), [], "a pick writes nothing yet");
    assert.equal(field()?.textContent?.trim(), "Hoshizora Shuzo");

    await click(button("Save"));
    await flush(60);
    const update = sent.find((op) => op.operationName === "UpdateItem");
    assert.equal(update?.variables.itemId, "beer1");
    const replace = sent.find((op) => op.operationName === "ReplaceItemBrand");
    assert.ok(replace, "the maker is written on Save");
    // The edited item, never another: the write names this item and the
    // maker it showed (replaceItemBrand refuses anyone but the creator).
    assert.equal(replace.variables.itemId, "beer1");
    assert.equal(replace.variables.type, "BEER");
    assert.equal(replace.variables.brandId, "b9");
    assert.equal(replace.variables.replacesBrandId, "b1");
  });

  test("picking the maker it shows writes no maker change", async () => {
    const { client, sent } = clientAnswering(answers);
    await mount(beerForm(client, "page"));
    await click(
      document.querySelector<HTMLButtonElement>('[data-slot="maker-field"]') ??
        undefined,
    );
    await flush(60);
    await click(button("Ridge"));
    await click(button("Save"));
    await flush(60);
    assert.deepEqual(brandWrites(sent), []);
  });

  test("the sheet (Cellar-flow edit): Name, Maker, Style, Strength % · Year, Country; no helpers or guesses", async () => {
    const { client } = clientAnswering({});
    await mount(beerForm(client, "sheet"));
    assert.deepEqual(labels(), [
      "Name",
      "Maker",
      "Style",
      "Strength %",
      "Year",
      "Country",
    ]);
    assert.equal(button("Suggest details"), undefined);
    assert.equal(button("Re-read label"), undefined);
    assert.deepEqual(marked(), [], "the sheet asks about no guesses");
    assert.equal(
      document.querySelectorAll('[data-slot="item-form-pair"]').length,
      1,
      "Strength and Year side by side",
    );
  });

  test("the page (Cellars-Pour edit): helpers on top, Vintage · Strength side by side, Maker last, the dock on the tab bar", async () => {
    const { client } = clientAnswering({});
    await mount(beerForm(client, "page"));
    assert.deepEqual(labels(), [
      "Name",
      "Description",
      "Vintage",
      "Strength",
      "Style",
      "IBU",
      "Country",
      "Maker",
    ]);
    assert.ok(button("Suggest details"));
    const pair = document.querySelector('[data-slot="item-form-pair"]');
    assert.match(pair?.textContent ?? "", /Vintage.*Strength.*% ABV/);
    const dock = document.querySelector('[data-slot="item-form-footer"]');
    assert.match(dock?.className ?? "", /\bbottom-0\b/);
    assert.doesNotMatch(dock?.className ?? "", /tabbar/);
  });
});

describe("the brand change and its Undo (D8)", () => {
  const replaceAnswers = {
    ResolveBrand: {
      resolveBrand: { __typename: "Brand", id: "b2", name: "Lytton" },
    },
    ReplaceItemBrand: {
      replaceItemBrand: { __typename: "ItemBrand", id: "l2", isPrimary: true },
    },
  };
  const ridge = { brandId: "b1", name: "Ridge" };

  const changerFor = async (
    client: ReturnType<typeof createClient>,
    linked: readonly string[],
  ) => {
    const box: { changer?: ReturnType<typeof useBrandChange> } = {};
    const Probe = () => {
      box.changer = useBrandChange("WINE", "w1", linked);
      return null;
    };
    await mount(
      <Provider value={client}>
        <Probe />
      </Provider>,
    );
    assert.ok(box.changer);
    return box.changer;
  };

  const replaced = (sent: Sent[]) =>
    sent
      .filter((op) => op.operationName === "ReplaceItemBrand")
      .map((op) => [op.variables.brandId, op.variables.replacesBrandId]);

  test("Undo of a brand the item already carried demotes it — it keeps the link", async () => {
    const { client, sent } = clientAnswering(replaceAnswers);
    const changer = await changerFor(client, ["b1", "b2"]);
    let change: Awaited<ReturnType<typeof changer.change>> | undefined;
    await act(async () => {
      change = await changer.change(ridge, "Lytton");
    });
    assert.ok(change?.ok && change.changed);
    assert.equal(change.toWasLinked, true);
    await act(async () => {
      if (change?.ok && change.changed) await changer.undo(change);
    });
    // The change swaps b1 out for b2; the Undo puts b1 back as primary and
    // names nothing to unlink, so b2 is demoted to the link it was.
    assert.deepEqual(replaced(sent), [
      ["b2", "b1"],
      ["b1", null],
    ]);
  });

  test("Undo of a brand new to the item unlinks it again", async () => {
    const { client, sent } = clientAnswering(replaceAnswers);
    const changer = await changerFor(client, ["b1"]);
    let change: Awaited<ReturnType<typeof changer.change>> | undefined;
    await act(async () => {
      change = await changer.change(ridge, "Lytton");
    });
    assert.ok(change?.ok && change.changed);
    assert.equal(change.toWasLinked, false);
    await act(async () => {
      if (change?.ok && change.changed) await changer.undo(change);
    });
    assert.deepEqual(replaced(sent), [
      ["b2", "b1"],
      ["b1", "b2"],
    ]);
  });

  test("clearing unlinks the brand that was shown — and a retried clear is a success, not a NotFound", async () => {
    const { client, sent } = clientAnswering({
      ...replaceAnswers,
      // The server's answer is the same whether the link was there or a
      // first, lost attempt already removed it (`unlinkBrand` is idempotent).
      UnlinkItemBrand: {
        unlinkItemBrand: { __typename: "UnlinkedItemBrand", brandId: "b1" },
      },
    });
    const changer = await changerFor(client, ["b1"]);
    const results: Awaited<ReturnType<typeof changer.change>>[] = [];
    await act(async () => {
      results.push(await changer.change(ridge, "  "));
      // The edit form's Save again, after "The brand wasn't changed. Try
      // again.": the page still shows Ridge, so it asks for the same unlink.
      results.push(await changer.change(ridge, ""));
    });
    for (const result of results) {
      assert.ok(result.ok && result.changed);
      assert.equal(result.to, null);
      assert.deepEqual(result.from, ridge);
    }
    assert.deepEqual(
      sent
        .filter((op) => op.operationName === "UnlinkItemBrand")
        .map((op) => op.variables),
      [
        { type: "WINE", itemId: "w1", brandId: "b1" },
        { type: "WINE", itemId: "w1", brandId: "b1" },
      ],
    );
    assert.deepEqual(replaced(sent), [], "a clear never replaces");

    // Undo of the clear: Ridge back as the primary, nothing named to unlink.
    const [cleared] = results;
    await act(async () => {
      if (cleared?.ok && cleared.changed) await changer.undo(cleared);
    });
    assert.deepEqual(replaced(sent), [["b1", null]]);
  });

  test("clearing an item that shows no brand sends nothing", async () => {
    const { client, sent } = clientAnswering({});
    const changer = await changerFor(client, []);
    let result: Awaited<ReturnType<typeof changer.change>> | undefined;
    await act(async () => {
      result = await changer.change(null, "");
    });
    assert.deepEqual(result, { ok: true, changed: false });
    assert.deepEqual(sent, []);
  });
});

describe("correctionOutcome", () => {
  const failure = (
    code: ApiFailure["code"],
    reason: ApiFailure["reason"] = null,
  ): ApiFailure => ({
    __typename: "ValidationError",
    code,
    reason,
    message: "operator text, never shown",
    retryAt: null,
  });

  test("never sends the person for a new photo or new search words", () => {
    for (const kind of ["label", "suggested"] as const) {
      for (const error of [
        failure("VALIDATION", "NOTHING_READ"),
        failure("CONFLICT", "NOTHING_READ"),
        failure("VALIDATION"),
      ]) {
        const outcome = correctionOutcome(kind, error);
        assert.doesNotMatch(outcome.message, /photo\b.*shot|different words/);
      }
    }
    assert.match(
      correctionOutcome("suggested", failure("VALIDATION", "NOTHING_READ"))
        .message,
      /product's full name/,
    );
  });

  test("keeps aiOutcome's words for limits and an absent provider", () => {
    assert.match(
      correctionOutcome("suggested", failure("CONFLICT", "AI_UNCONFIGURED"))
        .title,
      /Not available/,
    );
  });
});

describe("correctionSummary", () => {
  test("says what came back, in words", () => {
    assert.equal(
      correctionSummary({ kind: "label", offered: 0, unusable: 0 }),
      "The label agrees with what's here.",
    );
    assert.equal(
      correctionSummary({ kind: "label", offered: 2, unusable: 1 }),
      "The label says something different for 2 fields — tap one below to use it. 1 value couldn't be used here.",
    );
    assert.equal(
      correctionSummary({ kind: "suggested", offered: 3, unusable: 0 }),
      "3 suggestions below — check each before you use it.",
    );
    assert.match(
      correctionSummary({
        kind: "suggested",
        offered: 0,
        unusable: 0,
        abstained: true,
      }),
      /^Not sure what this is/,
    );
  });
});
