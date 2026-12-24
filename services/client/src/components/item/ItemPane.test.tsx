/**
 * F-123 (H5-40, H5-89): the desktop pane's `⋯` hands the cellar the pane
 * opened from to the item menu, so the menu's add opens on that cellar
 * (ITM-14) and not on the one used last.
 *
 * The menu is stood in for, to read the props it is given.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c-shelf/items" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type MenuProps = {
  open?: boolean;
  cellarId?: string | null;
  nextUp?: { id: string; cellarId: string; isOwner: boolean } | null;
  noun?: string;
  held?: number;
  trigger?: unknown;
  keys?: boolean;
};
const menus: MenuProps[] = [];
/** H-169's tests: the real menu, urql client and graphcache. */
let live = false;
const realMenu = { ...(await import("./parts/ItemMenu")) };
mock.module("./parts/ItemMenu", () => ({
  ...realMenu,
  ItemMenu: (props: MenuProps) => {
    menus.push(props);
    return live ? <realMenu.ItemMenu {...(props as never)} /> : null;
  },
}));
// The real module under the stand-ins, so any other import still resolves.
const realUrql = { ...(await import("urql")) };
let read: Record<string, unknown> = { data: undefined, fetching: true };
const client = {
  query: () => ({
    subscribe: (see: (answer: unknown) => void) => {
      if (read.fetching !== true) see(read);
      return { unsubscribe: () => {} };
    },
  }),
};
mock.module("urql", () => ({
  ...realUrql,
  useQuery: (args: never) =>
    // biome-ignore lint/correctness/useHookAtTopLevel: `live` holds for a whole test.
    live ? realUrql.useQuery(args) : [read, () => {}],
  // biome-ignore lint/correctness/useHookAtTopLevel: as above.
  useClient: () => (live ? realUrql.useClient() : client),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  usePathname: () => "/cellars/c-shelf/items",
  useSearchParams: () => new URLSearchParams(),
}));

const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ItemPane, ItemPaneMenu, useItemPaneSource } =
  await import("./ItemPane");
const { toast } = await import("sonner");
const { Toaster } = await import("@/components/app/Toaster");
const { makeApiClient } = await import("@/lib/api/urql-client");
const { buildSchema, graphql } = await import("graphql");
const { readFileSync } = await import("node:fs");

type Source = Parameters<typeof ItemPaneMenu>[0]["source"];
const ready = {
  state: {
    phase: "ready",
    data: {
      item: { itemId: "i-1", type: "BEER", name: "Stout", myReview: null },
      editHref: null,
      addableCellars: [
        { id: "c-home", name: "Home" },
        { id: "c-shelf", name: "Shelf" },
      ],
      bottles: [],
    },
  },
  refresh: () => {},
} as unknown as Source;

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  menus.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the pane's menu (F-123)", () => {
  test("gets the cellar the pane opened from", async () => {
    await act(async () => {
      root.render(<ItemPaneMenu source={ready} cellarId="c-shelf" />);
    });
    assert.equal(menus.at(-1)?.cellarId, "c-shelf");
  });

  test("with no cellar, none", async () => {
    await act(async () => {
      root.render(<ItemPaneMenu source={ready} />);
    });
    assert.equal(menus.at(-1)?.cellarId ?? null, null);
  });
});

describe("the pane's menu on a desk (R-543)", () => {
  const was = window.matchMedia;
  afterEach(() => {
    window.matchMedia = was;
  });
  const screenIs = (desk: boolean) => {
    window.matchMedia = ((query: string) => ({
      matches: desk && query.includes("min-width"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  };

  test("is a menu at its button from md, and takes no keys from the shelf", async () => {
    screenIs(true);
    await act(async () => {
      root.render(<ItemPaneMenu source={ready} />);
    });
    assert.ok(menus.at(-1)?.trigger);
    assert.equal(menus.at(-1)?.keys, false);
  });

  test("on a phone it is the sheet", async () => {
    screenIs(false);
    await act(async () => {
      root.render(<ItemPaneMenu source={ready} />);
    });
    assert.ok(menus.at(-1)?.trigger === undefined);
  });
});

describe("the pane's menu has Delete (H5-179)", () => {
  const holding = {
    ...ready,
    state: {
      phase: "ready",
      data: {
        ...(ready.state as { data: object }).data,
        bottles: [
          {
            id: "b-done",
            cellarId: "c-shelf",
            cellarName: "Shelf",
            openAt: "2026-01-01T00:00:00Z",
            emptyAt: "2026-02-01T00:00:00Z",
            percentageRemaining: 0,
          },
          {
            id: "b-1",
            cellarId: "c-shelf",
            cellarName: "Shelf",
            openAt: null,
            emptyAt: null,
            percentageRemaining: 100,
            createdAt: "2025-10-09T00:00:00Z",
          },
        ],
      },
    },
  } as unknown as Source;

  test("hands the menu the next-up bottle and the kind's noun", async () => {
    await act(async () => {
      root.render(<ItemPaneMenu source={holding} cellarId="c-shelf" />);
    });
    const props = menus.at(-1);
    assert.equal(props?.nextUp?.id, "b-1");
    assert.equal(props?.nextUp?.isOwner, true);
    assert.equal(props?.noun, "beer");
    // A finished bottle is not one you hold.
    assert.equal(props?.held, 1);
  });

  test("with no bottle of yours, no Delete", async () => {
    await act(async () => {
      root.render(<ItemPaneMenu source={ready} />);
    });
    assert.equal(menus.at(-1)?.nextUp ?? null, null);
  });
});

describe("a drink that didn't open in the pane (XB-3)", () => {
  const refused = (me: object | null) => ({
    fetching: false,
    data: {
      me,
      item: {
        __typename: "NotFoundError",
        message: "No such item.",
        code: "NOT_FOUND",
      },
    },
  });
  const show = async (answer: Record<string, unknown>) => {
    read = answer;
    await act(async () => {
      root.render(<ItemPane itemId="i-1" itemType="BEER" />);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    return host.textContent ?? "";
  };

  test("signed out: says so, with Sign in and nothing from the server", async () => {
    const text = await show(refused(null));
    assert.match(text, /signed out/i);
    assert.doesNotMatch(text, /No such item|Open the full page/);
    assert.ok(
      [...host.querySelectorAll("button")].some(
        (b) => b.textContent === "Sign in",
      ),
    );
  });

  test("signed in: the refusal and the way to its page, no Sign in", async () => {
    const text = await show(refused({ id: "ana" }));
    assert.match(text, /Can’t open this drink/);
    assert.match(text, /Open the full page/);
    assert.doesNotMatch(text, /Sign in/);
  });
});

/**
 * H-169: Next, then every action before the next bottle's answer lands. The
 * server answers from the schema: what `rows` says, and empty for the rest.
 */
describe("the pane's Next (H-169)", () => {
  const schema = buildSchema(
    readFileSync(
      new URL("../../../../../packages/schema/schema.graphql", import.meta.url),
      "utf8",
    ),
  );
  type Row = Record<string, unknown>;
  const names: Record<string, string> = { one: "Ale", two: "Bock" };
  /** Bottles finished on another device. */
  let finished: string[] = [];
  /** A wine can be poured from; a beer can't (H-174). */
  let kind: "BEER" | "WINE" = "BEER";
  let openAt: string | null = null;
  /** What a write answers; refused without it. */
  let takes: ((query: string, v: Row) => Row) | null = null;
  const beer = (id: string): Row => {
    const bottle: Row = {
      __typename: "CellarItem",
      id: `bottle-${id}`,
      cellarId: "c",
      percentageRemaining: 100,
      openAt,
      emptyAt: finished.includes(id) ? "2026-12-01T00:00:00Z" : null,
      cellar: {
        __typename: "Cellar",
        id: "c",
        name: "Home",
        createdById: "me",
      },
    };
    return {
      __typename: kind === "WINE" ? "Wine" : "Beer",
      id,
      type: kind,
      name: names[id],
      createdById: "me",
      score: { __typename: "ItemScore", average: null, count: 0 },
      myReview: {
        __typename: "ItemReview",
        id: `review-${id}`,
        itemId: id,
        itemType: kind,
        score: 4,
        userId: "me",
      },
      myBottles: {
        totalCount: 1,
        pageInfo: { hasNextPage: false },
        edges: [{ cursor: "1", node: bottle }],
      },
    };
  };
  // The page asks with `$itemId`, its sections with `$id` or `$itemId`, and
  // all three must get the same beer: one answer naming another would replace
  // the bottle in the cache. Only `StrayQuery`, with neither, gets another.
  const itemAsked = (v: Row) => String(v.itemId ?? v.id ?? "stray");
  const roots = (v: Row): Row => ({
    me: { __typename: "Me", id: "me" },
    myCellars: {
      __typename: "CellarConnection",
      pageInfo: { hasNextPage: false },
      edges: [
        {
          cursor: "1",
          node: {
            __typename: "Cellar",
            id: "c",
            name: "Home",
            createdById: "me",
          },
        },
      ],
    },
    item: { __typename: "QueryItemSuccess", data: beer(itemAsked(v)) },
  });
  const wrote: string[] = [];
  /** The page's reads: sent, and answered. */
  let asked = 0;
  let came = 0;
  const StrayQuery = `query Stray {
    item(id: "one", type: BEER) {
      __typename
      ... on QueryItemSuccess { data { __typename id } }
    }
  }`;
  let slow = 0;
  /** Reads wait for this: a test that must act before an answer holds it. */
  let gate = Promise.resolve();
  const holdAnswers = () => {
    let open = () => {};
    gate = new Promise<void>((resolve) => (open = resolve));
    return open;
  };
  let down = false;
  const serve = async (_url: unknown, init?: RequestInit) => {
    const { query, variables = {} } = JSON.parse(String(init?.body));
    const isWrite = query.trimStart().startsWith("mutation");
    if (isWrite) wrote.push(JSON.stringify(variables));
    const isPage = query.includes("query ItemPage(");
    if (isPage) asked += 1;
    const answer = isWrite
      ? takes === null
        ? { data: null, errors: [{ message: "no" }] }
        : { data: takes(query, variables) }
      : await graphql({
          schema,
          source: query,
          variableValues: variables,
          rootValue: roots(variables),
          typeResolver: (value) => (value as { __typename: string }).__typename,
          fieldResolver: (from, _args, _ctx, info) => {
            const held = (from as Row)[info.fieldName];
            if (held !== undefined) return held;
            const type = String(info.returnType);
            if (!type.endsWith("!")) return null;
            if (type.startsWith("[")) return [];
            const bare = type.slice(0, -1);
            if (bare.endsWith("Connection") || bare === "PageInfo")
              return { __typename: bare, edges: [], totalCount: 0 };
            return (
              { Boolean: false, Int: 0, Float: 0, ID: "x", String: "x" }[
                bare
              ] ??
              (/Date/.test(bare)
                ? "2026-01-01T00:00:00Z"
                : { __typename: bare, id: "x" })
            );
          },
        });
    if (!isWrite) {
      await new Promise((resolve) => setTimeout(resolve, slow));
      await gate;
    }
    if (down) throw new TypeError("Failed to fetch");
    if (isPage) came += 1;
    return new Response(JSON.stringify(answer), {
      headers: { "content-type": "application/json" },
    });
  };

  let api: ReturnType<typeof makeApiClient>["client"];
  let step: (id: string) => void = () => {};
  const Pane = () => {
    const [id, setId] = useState("one");
    step = setId;
    const source = useItemPaneSource(id, kind);
    return (
      <>
        <ItemPaneMenu source={source} cellarId="c" />
        <ItemPane itemId={id} itemType={kind} cellarId="c" source={source} />
      </>
    );
  };
  const wait = (ms: number) =>
    act(() => new Promise((resolve) => setTimeout(resolve, ms)));
  const until = async (what: string, done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i += 1) await wait(10);
    assert.ok(done(), `${what}: ${document.body.textContent}`);
  };
  const pane = () => document.querySelector('[data-testid="item-pane"]');
  const more = () =>
    document.querySelector<HTMLButtonElement>('[aria-label="More actions"]');
  /** What a tap can reach: `inert` takes a part out, as a browser does. */
  const reachable = () =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].filter(
      (one) => !one.disabled && one.closest("[inert]") === null,
    );
  const press = (one: HTMLElement | null | undefined) =>
    act(async () => {
      assert.ok(one);
      one.click();
    });
  const next = (id: string) => act(async () => step(id));
  const menuRow = (words: RegExp) =>
    reachable().find((one) => words.test(one.textContent ?? ""));

  beforeEach(async () => {
    live = true;
    slow = 0;
    gate = Promise.resolve();
    down = false;
    finished = [];
    kind = "BEER";
    openAt = null;
    takes = null;
    wrote.length = 0;
    ({ client: api } = makeApiClient({ fetch: serve as typeof fetch }));
    await act(async () =>
      root.render(
        <realUrql.Provider value={api}>
          <Pane />
        </realUrql.Provider>,
      ),
    );
    await until("the first bottle", () => more()?.disabled === false);
    assert.match(pane()?.textContent ?? "", /Ale/);
  });
  afterEach(() => {
    live = false;
  });

  const tapEverything = async () => {
    for (const one of reachable()) if (one.isConnected) await press(one);
    for (const row of reachable()) if (row.isConnected) await press(row);
    await wait(20);
  };

  test("the bottle on screen can be acted on, and its write names it", async () => {
    await press(more());
    await until("the menu", () => menuRow(/Mark finished/) !== undefined);
    await press(menuRow(/Mark finished/));
    await until("the write", () => wrote.length > 0);
    assert.match(wrote[0] ?? "", /bottle-one/);
  });

  test("a bottle not read before: nothing of the last one is there to tap", async () => {
    slow = 300;
    await next("two");
    assert.doesNotMatch(pane()?.textContent ?? "", /Ale/);
    assert.equal(more()?.disabled, true);
    await tapEverything();
    assert.deepEqual(wrote, []);
    await until("the next bottle", () => more()?.disabled === false);
    assert.match(pane()?.textContent ?? "", /Bock/);
    await press(more());
    await until("the menu", () => menuRow(/Mark finished/) !== undefined);
    await press(menuRow(/Mark finished/));
    await until("the write", () => wrote.length > 0);
    assert.match(wrote.join(), /bottle-two/);
    assert.doesNotMatch(wrote.join(), /one/);
  });

  test("a bottle read before is there at once, off until the server has answered", async () => {
    await next("two");
    await until("the next bottle", () => more()?.disabled === false);
    finished = ["one"];
    names.one = "Ale, renamed";
    const answer = holdAnswers();
    try {
      await next("one");
      await wait(20);
      assert.match(pane()?.textContent ?? "", /Ale/);
      assert.doesNotMatch(pane()?.textContent ?? "", /renamed/);
      assert.equal(more()?.disabled, true);
      await tapEverything();
      assert.deepEqual(wrote, []);
      answer();
      await until("the answer", () => more()?.disabled === false);
      assert.match(pane()?.textContent ?? "", /renamed/);
      assert.equal(document.querySelector("[inert]"), null);
    } finally {
      names.one = "Ale";
    }
  });

  test("the server's answer turns the bottle on, even gone stale before it is drawn", async () => {
    await next("two");
    await until("the next bottle", () => more()?.disabled === false);
    await wait(50);
    asked = 0;
    came = 0;
    const answer = holdAnswers();
    names.one = "Ale, renamed";
    try {
      await next("one");
      assert.equal(more()?.disabled, true);
      // One `act`, so React draws only what is left at its end. The bottle's
      // answer lands; then one that puts a beer the cache hasn't read under
      // the same `item(…)`. Graphcache runs the page's read again, finds it
      // short and lets it go, so its last result stays `stale` for good.
      await act(async () => {
        answer();
        while (came === 0) await new Promise((done) => setTimeout(done, 5));
        await new Promise((done) => setTimeout(done, 50));
        assert.equal(more()?.disabled, true);
        await api.query(StrayQuery, {}, { requestPolicy: "network-only" });
      });
      await until("the answer", () => more()?.disabled === false);
      assert.match(pane()?.textContent ?? "", /renamed/);
      assert.equal(document.querySelector("[inert]"), null);
      // The pane listens for the answer; it doesn't ask for a second one.
      assert.equal(asked, 1);
    } finally {
      names.one = "Ale";
    }
  });

  /** H-173: every control of the body is drawn off, and only its look. */
  const drawnOff = () =>
    document
      .querySelector('[data-testid="item-pane"] [inert]')
      ?.className.includes("opacity-40") === true;

  test("a quick answer never shows the wait; a long one draws the controls off", async () => {
    await next("two");
    await until("the next bottle", () => more()?.disabled === false);
    const answer = holdAnswers();
    await next("one");
    await wait(100);
    assert.match(pane()?.textContent ?? "", /Ale/);
    assert.equal(more()?.disabled, true, "off at once");
    assert.match(more()?.className ?? "", /disabled:opacity-100/);
    assert.equal(drawnOff(), false);
    await wait(600);
    assert.equal(drawnOff(), true);
    assert.doesNotMatch(more()?.className ?? "", /disabled:opacity-100/);
    answer();
    await until("the answer", () => more()?.disabled === false);
    assert.equal(drawnOff(), false);
    assert.doesNotMatch(pane()?.innerHTML ?? "", /aria-busy/);
  });

  test("an open menu does not come up again on the next bottle", async () => {
    await press(more());
    await until("the menu", () => menuRow(/Mark finished/) !== undefined);
    await next("two");
    await until("the next bottle", () => more()?.disabled === false);
    await wait(50);
    assert.equal(menus.at(-1)?.open, false);
  });

  describe("a pour's Rate it, once the pane has moved on (H-174)", () => {
    const rateIt = () =>
      [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) =>
        /Rate it: /.test(one.textContent ?? ""),
      );
    const undo = () =>
      [...document.querySelectorAll<HTMLButtonElement>("button")].find(
        (one) => one.textContent === "Undo",
      );
    const show = (pane: boolean) =>
      act(async () =>
        root.render(
          <realUrql.Provider value={api}>
            {pane && <Pane />}
            <Toaster />
          </realUrql.Provider>,
        ),
      );
    /** Pour from the first wine, and wait for its toast. */
    const pour = async () => {
      await act(async () => {
        toast.dismiss();
        root.render(null);
      });
      kind = "WINE";
      openAt = "2026-12-01T00:00:00Z";
      takes = (query, v) =>
        query.includes("mutation LogDrink")
          ? {
              logDrink: {
                __typename: "LoggedDrinkPayload",
                drinkerCount: 1,
                entryIds: [v.id],
                entry: {
                  __typename: "ItemCheckIn",
                  id: v.id,
                  createdAt: "2026-12-02T00:00:00Z",
                  score: null,
                  note: null,
                  tags: [],
                  isMine: true,
                  canRemove: true,
                  fromCellar: true,
                  userId: "me",
                  createdById: "me",
                  companionIds: [],
                  user: null,
                  companions: {
                    __typename: "UserProfileConnection",
                    edges: [],
                  },
                  place: null,
                  photo: null,
                },
              },
            }
          : {
              setCellarItemPercentage: {
                __typename: "CellarItem",
                id: v.cellarItemId,
                percentageRemaining: v.percentageRemaining,
                openAt,
                emptyAt: null,
                cellarId: "c",
                createdAt: "2026-01-01T00:00:00Z",
                createdBy: "me",
                displayImageId: null,
                distance: null,
                sourceType: "MANUAL",
                item: {
                  __typename: "Wine",
                  id: "one",
                  type: "WINE",
                  name: "Ale",
                  description: null,
                  country: null,
                  score: { __typename: "ItemScore", average: null, count: 0 },
                },
              },
            };
      ({ client: api } = makeApiClient({ fetch: serve as typeof fetch }));
      await show(true);
      await until("the wine", () => menuRow(/^Pour/) !== undefined);
      await press(menuRow(/^Pour/));
      await until("the pour", () => menuRow(/^Pour \d+ ml/) !== undefined);
      await press(menuRow(/^Pour \d+ ml/));
      await until("the toast", () => rateIt() !== undefined);
    };

    test("after Next it opens for the wine that was poured", async () => {
      await pour();
      await next("two");
      await until("the next wine", () => more()?.disabled === false);
      assert.match(pane()?.textContent ?? "", /Bock/);
      await press(rateIt());
      await until("the check-in", () =>
        /Ale/.test(
          document.querySelector('[role="dialog"]')?.textContent ?? "",
        ),
      );
    });

    test("with the pane closed it can't open, so only Undo is left", async () => {
      await pour();
      await show(false);
      await wait(20);
      assert.equal(rateIt(), undefined);
      assert.ok(undo());
    });
  });

  test("a next bottle that can't be read says so, with no bottle's actions", async () => {
    down = true;
    await next("two");
    await until("the reason", () =>
      /Can’t open this drink/.test(pane()?.textContent ?? ""),
    );
    assert.equal(more()?.disabled, true);
    assert.doesNotMatch(pane()?.textContent ?? "", /Ale/);
  });
});
