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
