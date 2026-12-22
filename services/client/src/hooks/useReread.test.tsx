/**
 * H-12: a re-read while a page refresh is pending sends one request. With
 * urql's `reexecute` in the hook's place the same steps never stop: the first
 * re-read's state update waits for the refresh, so React keeps the second's
 * and replays it on every render, and each replay starts a request whose
 * answer renders again.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import("react");
const { act, startTransition, use, useState } = React;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange, gql, mapExchange, useQuery } =
  await import("urql");
const { useReread } = await import("./useReread");
const { makeApiClient } = await import("@/lib/api/urql-client");
const { ReferenceOptionsQuery } = await import("@/lib/api/items");

const Q = gql`
  query Count($id: ID!) {
    count(id: $id)
  }
`;

/** The variables of every request the client was asked to start. */
let sent: Record<string, unknown>[] = [];
let failing = false;
let answered = 0;
globalThis.fetch = (async () => {
  if (failing) throw new Error("offline");
  answered += 1;
  return new Response(JSON.stringify({ data: { count: answered } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as unknown as typeof fetch;
const counting = mapExchange({
  onOperation: (operation) => {
    if (operation.kind !== "query") return;
    sent.push(operation.variables as Record<string, unknown>);
    // A loop never lets `act` settle: throw, so a regression fails and does
    // not hang.
    if (sent.length > 20) throw new Error("the re-read repeats without end");
  },
});

const flush = (ms = 10) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

/** The page refresh: a transition that stays pending until `land` is called. */
let page: Promise<void>;
let land: () => void;
let refresh: (() => void) | undefined;
let write: (() => void) | undefined;
let render: ((id: string) => void) | undefined;
let answers: (number | undefined)[] = [];
let rereads = new Set<unknown>();

function Refreshing({ on }: { on: boolean }) {
  if (on) use(page);
  return null;
}

function Probe() {
  const [id, setId] = useState("a");
  const [refreshing, setRefreshing] = useState(false);
  const [{ data }] = useQuery<{ count: number }>({
    query: Q,
    variables: { id },
  });
  const reread = useReread<{ count: number }, { id: string }>(Q, { id });
  rereads.add(reread);
  render = setId;
  write = () => {
    void reread().then((next) => answers.push(next?.count));
  };
  refresh = () => {
    startTransition(() => {
      setRefreshing(true);
      write?.();
    });
  };
  return (
    <>
      <output>{data?.count}</output>
      <Refreshing on={refreshing} />
    </>
  );
}

describe("useReread", () => {
  let root: ReturnType<typeof createRoot>;
  beforeEach(async () => {
    sent = [];
    answered = 0;
    answers = [];
    rereads = new Set();
    failing = false;
    page = new Promise((resolve) => {
      land = resolve;
    });
    const el = document.createElement("div");
    document.body.append(el);
    root = createRoot(el);
    const client = new Client({
      url: "http://localhost/api/graphql",
      exchanges: [counting, fetchExchange],
    });
    await act(async () =>
      root.render(
        <Provider value={client}>
          <Probe />
        </Provider>,
      ),
    );
    await flush();
    // The first read is not what these count.
    sent = [];
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = "";
  });

  test("two writes beside a pending page refresh are two requests", async () => {
    await act(async () => refresh?.());
    await flush();
    await act(async () => write?.());
    await flush(200);
    assert.equal(sent.length, 2, "one for each write");
    await act(async () => land());
    await flush();
    assert.equal(sent.length, 2, "and none when the refresh lands");
    assert.equal(document.querySelector("output")?.textContent, "3");
    assert.deepEqual(answers, [2, 3]);
  });

  test("one write that asks twice at once is one request", async () => {
    await act(async () => {
      write?.();
      write?.();
    });
    await flush();
    assert.equal(sent.length, 1);
    assert.deepEqual(answers, [2, 2]);
  });

  test("stable across renders, and it reads the latest variables", async () => {
    await act(async () => render?.("b"));
    await flush();
    await act(async () => write?.());
    await flush();
    assert.deepEqual(sent.at(-1), { id: "b" });
    assert.equal(rereads.size, 1);
  });

  test("a failed read resolves to undefined and never rejects", async () => {
    failing = true;
    await act(async () => write?.());
    await flush();
    assert.deepEqual(answers, [undefined]);
  });
});

/**
 * VE-3: the app's own client, whose cache drops the second reader's request
 * after the first one failed; the client then ignored every later re-read.
 */
describe("useReread, two mounted readers of one query", () => {
  const KINDS = [
    "country",
    "wineStyle",
    "wineVariety",
    "beerStyle",
    "spiritType",
    "coffeeCultivar",
    "sakeCategory",
    "sakeType",
    "sakeRiceVariety",
    "teaCategory",
  ];
  let down = false;
  let asked = 0;
  const readers = new Map<
    string,
    { error: boolean; loaded: boolean; again: () => Promise<unknown> }
  >();
  function Reader({ id }: { id: string }) {
    const [{ data, error }] = useQuery({
      query: ReferenceOptionsQuery,
      variables: {},
    });
    const again = useReread(ReferenceOptionsQuery, {});
    readers.set(id, {
      error: error !== undefined,
      loaded: data !== undefined,
      again,
    });
    return null;
  }
  const open = () => {
    readers.clear();
    asked = 0;
    const { client } = makeApiClient({
      fetch: (async () => {
        asked += 1;
        if (asked > 20) throw new Error("the re-read repeats without end");
        await new Promise((resolve) => setTimeout(resolve, 3));
        if (down) throw new TypeError("Failed to fetch");
        const list = {
          __typename: "ReferenceRowConnection",
          edges: [],
          pageInfo: {
            __typename: "PageInfo",
            hasNextPage: false,
            endCursor: null,
          },
        };
        return new Response(
          JSON.stringify({
            data: {
              __typename: "Query",
              ...Object.fromEntries(KINDS.map((kind) => [kind, list])),
            },
          }),
          { headers: { "content-type": "application/json" } },
        );
      }) as unknown as typeof fetch,
    });
    const root = createRoot(document.createElement("div"));
    return {
      show: async (...ids: string[]) => {
        await act(async () =>
          root.render(
            <Provider value={client}>
              {ids.map((id) => (
                <Reader key={id} id={id} />
              ))}
            </Provider>,
          ),
        );
        await flush(40);
      },
      close: () => act(async () => root.unmount()),
    };
  };
  const both = () =>
    act(async () => {
      await Promise.all(["one", "two"].map((id) => readers.get(id)?.again()));
    });

  test("a failed read, a second reader, then the connection: one request, and both have it", async () => {
    down = true;
    const page = open();
    await page.show("one");
    await page.show("one", "two");
    assert.equal(readers.get("two")?.error, true);
    down = false;
    asked = 0;
    await both();
    await flush(60);
    assert.equal(asked, 1);
    for (const id of ["one", "two"]) {
      assert.equal(readers.get(id)?.error, false);
      assert.equal(readers.get(id)?.loaded, true);
    }
    // Nothing is left waiting: the next re-read is asked too, once.
    await act(async () => void (await readers.get("one")?.again()));
    await flush(60);
    assert.equal(asked, 2);
    await page.close();
  });

  test("a read that succeeds is not asked again, by a second reader either", async () => {
    down = false;
    const page = open();
    await page.show("one");
    await page.show("one", "two");
    await flush(60);
    assert.equal(asked, 1);
    await page.close();
  });

  test("a re-read that keeps failing is one request each", async () => {
    down = true;
    const page = open();
    await page.show("one");
    await page.show("one", "two");
    asked = 0;
    await both();
    await flush(100);
    assert.equal(asked, 1);
    await page.close();
  });

  test("with no reader mounted it still asks, once", async () => {
    down = false;
    const page = open();
    await page.show("one");
    const again = readers.get("one")?.again;
    await page.show();
    asked = 0;
    assert.notEqual(await again?.(), undefined);
    assert.equal(asked, 1);
    await page.close();
  });
});
