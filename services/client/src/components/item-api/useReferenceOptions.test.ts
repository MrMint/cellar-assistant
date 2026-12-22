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
                country: {
                  __typename: "ReferenceRowConnection",
                  edges: [
                    {
                      node: { __typename: "R", value: "FRANCE", comment: null },
                    },
                  ],
                  pageInfo: { hasNextPage: false, endCursor: null },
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
});
