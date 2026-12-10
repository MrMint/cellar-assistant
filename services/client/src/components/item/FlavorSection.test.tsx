/**
 * The item page's Flavor section (board Cellars-Flavour): full, partial (some
 * axes unknown), loading, and the states that draw nothing (no profile, every
 * axis unknown).
 */
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, fetchExchange, Provider } from "urql";
import { itemFlavourRows } from "@/components/taste/flavour-lines";
import { textOf } from "@/test-support/markup";
import { FlavorPanel, FlavorSection } from "./FlavorSection";

GlobalRegistrator.register({ url: "http://localhost/beers/b1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const PLINY = [
  { axis: "bitterness", level: 3 },
  { axis: "sweetness", level: 1 },
  { axis: "body", level: 2 },
  { axis: "roast", level: 0 },
  { axis: "hoppy", level: 4 },
  { axis: "sourness", level: 0 },
  { axis: "fizz", level: 2 },
];

const drawn = (axes: { axis: string; level: number | null }[] | null) => {
  const rows = itemFlavourRows("BEER", axes);
  return rows === null
    ? null
    : renderToStaticMarkup(
        <FlavorPanel type="BEER" state={{ kind: "rows", rows }} />,
      );
};

const lit = (html: string) => (html.match(/data-lit="true"/g) ?? []).length;

describe("FlavorSection", () => {
  test("full: a row per beer axis in lexicon order, the level's word, the AI mark", () => {
    const html = drawn(PLINY) ?? "";
    const text = textOf(html);
    assert.ok(text.includes("Flavor"));
    assert.ok(text.includes("AI estimate"));
    assert.equal((html.match(/<li\b/g) ?? []).length, 7);
    assert.match(html, /aria-label="Bitterness: Very bitter"/);
    assert.match(html, /aria-label="Roast: No roast"/);
    assert.match(html, /aria-label="Hoppiness: Bursting with hops"/);
    // level k lights k cells: 3 + 1 + 2 + 0 + 4 + 0 + 2
    assert.equal(lit(html), 12);
    assert.ok(text.indexOf("Bitterness") < text.indexOf("Fizz"));
    assert.ok(!text.includes("%"));
  });

  test("level 0 lights no cell, level 4 all four", () => {
    const html =
      drawn([
        { axis: "roast", level: 0 },
        { axis: "hoppy", level: 4 },
      ]) ?? "";
    const roast = html.slice(html.indexOf("Roast: No roast"));
    const roastRow = roast.slice(0, roast.indexOf("</li>"));
    assert.equal(lit(roastRow), 0);
    const hops = html.slice(html.indexOf("Hoppiness: Bursting"));
    assert.equal(lit(hops.slice(0, hops.indexOf("</li>"))), 4);
  });

  test("partial: an unknown axis keeps its row, with Not known and no cells", () => {
    const html =
      drawn(
        PLINY.map((a) =>
          a.axis === "body" || a.axis === "fizz" ? { ...a, level: null } : a,
        ),
      ) ?? "";
    assert.equal((html.match(/<li\b/g) ?? []).length, 7);
    assert.match(html, /aria-label="Body: not known"/);
    assert.match(html, /aria-label="Fizz: not known"/);
    assert.equal((textOf(html).match(/Not known/g) ?? []).length, 2);
    assert.equal((html.match(/data-known="false"/g) ?? []).length, 2);
  });

  test("an axis the profile does not name reads as unknown", () => {
    const html = drawn(PLINY.filter((a) => a.axis !== "sourness")) ?? "";
    assert.match(html, /aria-label="Sourness: not known"/);
  });

  test("null: no profile draws nothing; every axis unknown draws nothing", () => {
    assert.equal(drawn(null), null);
    assert.equal(drawn(PLINY.map((a) => ({ ...a, level: null }))), null);
  });

  test("loading: Reading flavor, each row's real label over one skeleton bar, busy", () => {
    const html = renderToStaticMarkup(
      <FlavorPanel type="WINE" state={{ kind: "loading" }} />,
    );
    const text = textOf(html);
    assert.ok(text.includes("Reading flavor"));
    assert.ok(!text.includes("AI estimate"));
    assert.match(html, /aria-busy="true"/);
    for (const label of ["Sweetness", "Acidity", "Body", "Tannin", "Oak"]) {
      assert.ok(text.includes(label), label);
    }
    assert.equal((html.match(/data-slot="flavor-skeleton"/g) ?? []).length, 6);
  });

  test("never teal: no action colour on a reading", () => {
    const html = drawn(PLINY) ?? "";
    assert.ok(!/\bbg-act\b|\btext-act\b|bg-primary/.test(html));
  });
});

describe("FlavorSection: the gate and the query (F-13, CC-8)", () => {
  let asked: string[] = [];
  let container: HTMLElement | null = null;
  let root: ReturnType<typeof createRoot> | null = null;

  const mount = async ({
    flavourProfiles,
    profile,
  }: {
    flavourProfiles: boolean;
    profile: unknown;
  }) => {
    asked = [];
    globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        operationName?: string;
        query?: string;
      };
      const name =
        body.operationName ??
        /(?:query)\s+(\w+)/.exec(body.query ?? "")?.[1] ??
        "";
      asked.push(name);
      const data =
        name === "AiCapabilities"
          ? {
              me: {
                __typename: "Viewer",
                id: "me",
                aiCapabilities: {
                  __typename: "AiCapabilities",
                  semanticSearch: false,
                  imageSearch: false,
                  labelRead: false,
                  menuScan: false,
                  recipePhoto: false,
                  tierListInsights: false,
                  detailSuggestions: false,
                  photoRouting: false,
                  flavourProfiles,
                  duplicateCheck: false,
                },
              },
            }
          : {
              item: {
                __typename: "QueryItemSuccess",
                data: { __typename: "Beer", id: "b1", flavourProfile: profile },
              },
            };
      return new Response(JSON.stringify({ data }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const client = new Client({
      url: "http://localhost/api/graphql",
      exchanges: [fetchExchange],
      preferGetMethod: false,
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    const mounted = createRoot(container);
    root = mounted;
    await act(async () =>
      mounted.render(
        <Provider value={client}>
          <FlavorSection item={{ itemId: "b1", type: "BEER" }} />
        </Provider>,
      ),
    );
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 5));
      });
    }
    return container.textContent ?? "";
  };

  afterEach(async () => {
    const mounted = root;
    if (mounted !== null) await act(async () => mounted.unmount());
    container?.remove();
    root = null;
  });

  const profileOf = (axes: typeof PLINY) => ({
    __typename: "FlavourProfile",
    lexiconVersion: 1,
    axes: {
      __typename: "FlavourAxisConnection",
      edges: axes.map((node) => ({
        __typename: "FlavourAxisEdge",
        node: { __typename: "FlavourAxis", ...node },
      })),
    },
  });

  test("the capability on and a profile: the section draws", async () => {
    const text = await mount({
      flavourProfiles: true,
      profile: profileOf(PLINY),
    });
    assert.ok(text.includes("Flavor"), text);
    assert.ok(asked.includes("ItemFlavour"));
  });

  test("the capability off: nothing, even with a profile stored", async () => {
    // Until the capabilities answer, a feature counts as offered (the
    // module's rule); once they say off, the section goes.
    const text = await mount({
      flavourProfiles: false,
      profile: profileOf(PLINY),
    });
    assert.equal(text, "");
  });

  test("the capability on, a null profile: nothing", async () => {
    const text = await mount({ flavourProfiles: true, profile: null });
    assert.ok(asked.includes("ItemFlavour"));
    assert.equal(text, "");
  });
});
