import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { referenceFetching, useReferenceOptions } =
  await import("./useReferenceOptions");

const { makeApiClient } = await import("@/lib/api/urql-client");

describe("referenceFetching — the country list is not complete at 100", () => {
  const idle = { fetching: false, fetchingMore: false };

  test("the render where page one lands, before page two reports fetching", () => {
    assert.equal(
      referenceFetching({ ...idle, nextCursor: "c100", moreArrived: false }),
      true,
    );
  });

  test("done once page two has arrived (or failed)", () => {
    assert.equal(
      referenceFetching({ ...idle, nextCursor: "c100", moreArrived: true }),
      false,
    );
  });

  test("done when there is no second page", () => {
    assert.equal(
      referenceFetching({ ...idle, nextCursor: null, moreArrived: false }),
      false,
    );
  });

  test("either query's own fetching still counts", () => {
    assert.equal(
      referenceFetching({
        fetching: true,
        fetchingMore: false,
        nextCursor: null,
        moreArrived: false,
      }),
      true,
    );
    assert.equal(
      referenceFetching({
        fetching: false,
        fetchingMore: true,
        nextCursor: "c100",
        moreArrived: true,
      }),
      true,
    );
  });
});

describe("V1-5: a form opened offline", () => {
  let asked = 0;
  let down = true;
  let refuse = false;
  globalThis.fetch = (async () => {
    asked += 1;
    if (down) throw new TypeError("Failed to fetch");
    return new Response(
      JSON.stringify(
        refuse
          ? { errors: [{ message: "no" }] }
          : {
              data: {
                __typename: "Query",
                ...Object.fromEntries(
                  [
                    "wineStyle",
                    "wineVariety",
                    "beerStyle",
                    "spiritType",
                    "coffeeCultivar",
                    "sakeCategory",
                    "sakeType",
                    "sakeRiceVariety",
                    "teaCategory",
                  ].map((kind) => [
                    kind,
                    {
                      __typename: "ReferenceRowConnection",
                      edges: [],
                      pageInfo: {
                        __typename: "PageInfo",
                        hasNextPage: false,
                        endCursor: null,
                      },
                    },
                  ]),
                ),
                country: {
                  __typename: "ReferenceRowConnection",
                  edges: [
                    {
                      __typename: "ReferenceRowEdge",
                      node: {
                        __typename: "ReferenceRow",
                        value: "FRANCE",
                        comment: null,
                      },
                    },
                  ],
                  pageInfo: {
                    __typename: "PageInfo",
                    hasNextPage: false,
                    endCursor: null,
                  },
                },
              },
            },
      ),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as unknown as typeof fetch;
  const connection = async (online: boolean) => {
    down = !online;
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => online,
    });
    await act(async () => {
      window.dispatchEvent(new Event(online ? "online" : "offline"));
      await new Promise((r) => setTimeout(r, 20));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  };
  const open = async () => {
    let seen: ReturnType<typeof useReferenceOptions> | undefined;
    const Probe = () => {
      seen = useReferenceOptions();
      return null;
    };
    const client = new Client({
      url: "http://localhost/api/graphql",
      exchanges: [fetchExchange],
      preferGetMethod: false,
    });
    const root = createRoot(document.createElement("div"));
    await act(async () => {
      root.render(
        createElement(Provider, { value: client }, createElement(Probe)),
      );
      await new Promise((r) => setTimeout(r, 20));
    });
    return {
      now: () => seen,
      close: () => act(async () => root.unmount()),
    };
  };

  test("its lists are read once it is back online", async () => {
    refuse = false;
    await connection(false);
    const form = await open();
    assert.equal(form.now()?.countries.length, 0);
    assert.ok(form.now()?.error);
    await connection(true);
    assert.deepEqual(
      form.now()?.countries.map((c) => c.value),
      ["FRANCE"],
    );
    assert.equal(form.now()?.error, undefined);
    await form.close();
  });

  test("a server that keeps refusing is asked once per connection", async () => {
    refuse = true;
    await connection(false);
    const form = await open();
    asked = 0;
    await connection(true);
    assert.equal(asked, 1);
    await form.close();
  });

  // VE-3: Type and Country each hold the hook. Country stays while the kind
  // (and so Type) changes. The app's own client: its cache is what lost the
  // request.
  const openKinds = async () => {
    const seen = new Map<string, ReturnType<typeof useReferenceOptions>>();
    const Probe = ({ id }: { id: string }) => {
      seen.set(id, useReferenceOptions());
      return null;
    };
    const { client } = makeApiClient({
      fetch: ((...args: Parameters<typeof fetch>) =>
        globalThis.fetch(...args)) as typeof fetch,
    });
    const root = createRoot(document.createElement("div"));
    const pick = async (kind: string) => {
      await act(async () => {
        root.render(
          createElement(
            Provider,
            { value: client },
            createElement(Probe, { key: "country", id: "country" }),
            createElement(Probe, { key: kind, id: "type" }),
          ),
        );
        await new Promise((r) => setTimeout(r, 60));
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
    };
    return { pick, seen, close: () => act(async () => root.unmount()) };
  };

  test("VE-3: read once it is back online, after the kind was changed offline", async () => {
    refuse = false;
    await connection(false);
    const form = await openKinds();
    await form.pick("wine");
    await form.pick("spirit");
    assert.ok(form.seen.get("type")?.error);
    asked = 0;
    await connection(true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    assert.equal(asked, 1);
    for (const id of ["country", "type"]) {
      assert.equal(form.seen.get(id)?.error, undefined);
      assert.equal(form.seen.get(id)?.countries.length, 1);
    }
    await form.close();
  });

  test("VE-3: picking a kind asks for a list the server refused", async () => {
    refuse = true;
    await connection(true);
    const form = await openKinds();
    await form.pick("wine");
    assert.ok(form.seen.get("type")?.error);
    refuse = false;
    await form.pick("spirit");
    assert.equal(form.seen.get("type")?.error, undefined);
    assert.equal(form.seen.get("country")?.countries.length, 1);
    await form.close();
  });
});
