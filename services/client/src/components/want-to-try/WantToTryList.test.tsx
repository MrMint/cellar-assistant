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

let invalidations = 0;
mock.module("@/lib/cache/invalidate-pages", () => ({
  invalidatePages: async () => {
    invalidations += 1;
  },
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
/** Answers the list's later pages by hand; null answers nothing useful. */
let answerPage: ((body: unknown) => void) | null = null;
let holdPages = false;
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
  if (holdPages && operationName === "WantToTryList") {
    const body = await new Promise<unknown>((resolve) => {
      answerPage = resolve;
    });
    return new Response(JSON.stringify(body), {
      headers: { "content-type": "application/json" },
    });
  }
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
  invalidations = 0;
  holdPages = false;
  answerPage = null;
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

/** The page as the router keeps it: hidden, not unmounted, when you leave. */
const show = (mode: "visible" | "hidden", initialPage: typeof page) =>
  act(async () =>
    root.render(
      <Provider value={client}>
        <React.Activity mode={mode}>
          <WantToTryList initialPage={initialPage} initialFilter={null} />
        </React.Activity>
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
    await draw({ ...page, rows: [rows[1]], totalCount: 1 } as typeof page);
    await draw({ ...page });
    assert.deepEqual(links(), ["/wines/w1", "/places/p1"]);
  });

  test("R-51: Remove re-reads the pages", async () => {
    await click(button("Remove 2016 Barolo from Want to try"));
    await flush(20);
    assert.equal(invalidations, 1);
  });

  test("R-51: a page read before a second Remove does not bring its row back", async () => {
    await click(button("Remove 2016 Barolo from Want to try"));
    await click(button("Remove Cork & Barrel from Want to try"));
    await flush(20);
    // The first Remove's page, read before the second was written.
    await draw({ ...page, rows: [rows[1]], totalCount: 1 } as typeof page);
    assert.deepEqual(links(), []);
    assert.match(text(), /Nothing to try yet/);
    await draw({ ...page, rows: [], totalCount: 0 } as typeof page);
    assert.deepEqual(links(), []);
  });

  test("R-51: back from another page, a row saved again there shows", async () => {
    await show("visible", page);
    await click(button("Remove 2016 Barolo from Want to try"));
    await flush(20);
    await show("hidden", page);
    // The page read after the Remove never reached the hidden list.
    await show("visible", { ...page });
    assert.deepEqual(links(), ["/wines/w1", "/places/p1"]);
    assert.match(text(), /2 saved/);
  });
});

describe("WantToTryList: a refresh that must read later pages again (R-27)", () => {
  const FAILED = { errors: [{ message: "down" }] };
  const LAST_PAGE = {
    data: {
      me: {
        __typename: "User",
        id: "me",
        wantToTry: {
          __typename: "WantToTryConnection",
          totalCount: 1,
          pageInfo: {
            __typename: "PageInfo",
            hasNextPage: false,
            endCursor: null,
          },
          edges: [],
        },
      },
    },
  };
  /** The server's newer first page, with more after it. */
  const newer = {
    rows: [rows[1]],
    endCursor: "c1",
    hasNextPage: true,
    totalCount: 1,
  } as unknown as typeof page;

  test("a removed drink stays away while they are read, and if that fails", async () => {
    await click(button("Remove 2016 Barolo from Want to try"));
    await flush(20);
    holdPages = true;
    await draw(newer);
    await flush(5);
    assert.ok(answerPage, "the later pages are read again");
    assert.deepEqual(links(), ["/places/p1"]);
    assert.match(text(), /1 saved/);

    await act(async () => answerPage?.(FAILED));
    await flush(20);
    assert.deepEqual(links(), ["/places/p1"]);
    assert.match(text(), /1 saved/);

    const again = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Try again",
    );
    await click(again);
    await flush(5);
    await act(async () => answerPage?.(LAST_PAGE));
    await flush(20);
    assert.deepEqual(links(), ["/places/p1"]);
    assert.match(text(), /1 saved/);
  });

  test("one removed while they are read stays away when they land", async () => {
    holdPages = true;
    await draw(newer);
    await flush(5);
    await click(button("Remove Cork & Barrel from Want to try"));
    await flush(20);
    await act(async () => answerPage?.(LAST_PAGE));
    await flush(20);
    assert.deepEqual(links(), []);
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
