/**
 * F-8 (FR-1, WALK-B-4): a saved thing comes off Want to try from the list.
 * Each row offers Remove; the row goes once the server has it, the count and
 * the strip follow, and the toast's Undo saves it back, row and all.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/want-to-try" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/want-to-try",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("next/image", () => ({
  default: (props: { alt: string }) => <span data-alt={props.alt} />,
}));

type Toast = { message: string; undo?: () => void; tone?: string };
const toasts: Toast[] = [];
mock.module("@/components/app/notify", () => ({
  UNDO_TOAST_MS: 5000,
  notify: (message: string, options: Omit<Toast, "message"> = {}) => {
    toasts.push({ message, ...options });
    return toasts.length;
  },
}));

type Sent = { operationName: string; variables: Record<string, unknown> };
const sent: Sent[] = [];
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const body = JSON.parse(String(init?.body ?? "{}")) as {
    query?: string;
    operationName?: string;
    variables?: Record<string, unknown>;
  };
  const operationName =
    body.operationName ??
    /(?:mutation|query)\s+(\w+)/.exec(body.query ?? "")?.[1] ??
    "";
  const variables = body.variables ?? {};
  sent.push({ operationName, variables });
  const data =
    operationName === "SetWantToTry"
      ? {
          setWantToTry: {
            __typename: "SetWantToTryPayload",
            wantToTry: variables.wantToTry,
            changed: true,
          },
        }
      : {};
  return new Response(JSON.stringify({ data }), {
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { WantToTryList } = await import("./WantToTryList");

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  requestPolicy: "network-only",
  preferGetMethod: false,
});

const WINE = { kind: "ITEM", itemType: "WINE", itemId: "w1" } as const;
const rows = [
  {
    key: "wine:w1",
    target: WINE,
    title: "2016 Barolo",
    description: "Wine · Italy",
    href: "/wines/w1",
    imageUrl: null,
    imagePlaceholder: null,
    itemType: "WINE" as const,
    savedAt: "2026-10-08T03:00:00.000Z",
  },
  {
    key: "place:p1",
    target: { kind: "PLACE", placeId: "p1" } as const,
    title: "Cork & Barrel",
    description: "Wine Bar · Madison",
    href: "/places/p1",
    imageUrl: null,
    imagePlaceholder: null,
    itemType: null,
    savedAt: "2026-10-08T02:00:00.000Z",
  },
];
const page = {
  rows,
  endCursor: null,
  hasNextPage: false,
  totalCount: rows.length,
};

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const flush = async (ms = 0) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};
const click = async (el: Element | null | undefined) => {
  assert.ok(el, "element to click exists");
  await act(async () => {
    (el as HTMLElement).click();
  });
};
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.getAttribute("aria-label") === label,
  );
const links = () =>
  [...document.querySelectorAll('[data-slot="pinned-row"] a')].map((a) =>
    a.getAttribute("href"),
  );
const text = () => document.body.textContent ?? "";

beforeEach(async () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  sent.length = 0;
  toasts.length = 0;
  await act(async () =>
    root.render(
      <Provider value={client}>
        <WantToTryList initialPage={page} initialFilter={null} />
      </Provider>,
    ),
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const draw = (initialPage: typeof page) =>
  act(async () =>
    root.render(
      <Provider value={client}>
        <WantToTryList initialPage={initialPage} initialFilter={null} />
      </Provider>,
    ),
  );

describe("WantToTryList: a refreshed page (R-9)", () => {
  test("a drink added elsewhere is there when you come back", async () => {
    await draw({ ...page, rows: [rows[1]], totalCount: 1 } as typeof page);
    assert.deepEqual(links(), ["/places/p1"]);
    await draw({ ...page });
    assert.deepEqual(links(), ["/wines/w1", "/places/p1"]);
    assert.match(text(), /2 saved/);
  });

  test("a row removed here and saved again elsewhere shows", async () => {
    await click(button("Remove 2016 Barolo from Want to try"));
    await flush(20);
    assert.deepEqual(links(), ["/places/p1"]);
    await draw({ ...page });
    assert.deepEqual(links(), ["/wines/w1", "/places/p1"]);
  });
});

describe("WantToTryList: Remove (F-8, FR-1)", () => {
  test("each row offers Remove, named for what it takes off", () => {
    assert.ok(button("Remove 2016 Barolo from Want to try"));
    assert.ok(button("Remove Cork & Barrel from Want to try"));
  });

  test("Remove takes it off: one write, the row goes, with Undo", async () => {
    await click(button("Remove 2016 Barolo from Want to try"));
    await flush(20);
    const writes = sent.filter((s) => s.operationName === "SetWantToTry");
    assert.equal(writes.length, 1);
    assert.equal(writes[0]?.variables.wantToTry, false);
    assert.deepEqual(writes[0]?.variables.target, {
      itemType: "WINE",
      itemId: "w1",
    });
    assert.deepEqual(links(), ["/places/p1"]);
    assert.match(text(), /1 saved/);
    const toast = toasts.at(-1);
    assert.match(toast?.message ?? "", /2016 Barolo/);
    assert.equal(typeof toast?.undo, "function");
  });

  test("Undo saves it back, and the row returns", async () => {
    await click(button("Remove 2016 Barolo from Want to try"));
    await flush(20);
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(20);
    const writes = sent.filter((s) => s.operationName === "SetWantToTry");
    assert.deepEqual(
      writes.map((s) => s.variables.wantToTry),
      [false, true],
    );
    assert.deepEqual(links(), ["/wines/w1", "/places/p1"]);
    assert.match(text(), /2 saved/);
  });
});
