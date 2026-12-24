/**
 * DSA-13 (Home-desktop `activity`, `home-select`): from `md` the Activity
 * rows are a list with a selection (MC-sel). On `/activity` J/K move, Enter
 * opens the 440 pane on the row (a grouped row's day), O goes to its page,
 * and a click on a grouped row opens the pane rather than leaving. On Home,
 * Enter goes to the page and B saves only a friend's unsaved item.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/activity" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const pushed: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    replace: () => {},
    push: (href: string) => pushed.push(href),
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/activity",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("next/image", () => ({
  default: ({ src, onError }: { src: string; onError?: () => void }) => (
    // biome-ignore lint/performance/noImgElement: next/image's stand-in.
    <img src={src} alt="" onError={onError} />
  ),
}));
mock.module("@/hooks/useMediaQuery", () => ({
  useMediaQuery: () => true,
  breakpointUp: (key: string) => `(min-width: ${key})`,
  breakpointDown: (key: string) => `(max-width: ${key})`,
}));

const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;
const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { Client, Provider } = await import("urql");
const { fetchExchange } = await import("@urql/core");
const { handleAppKey, usePageKeyGroups } =
  await import("@/components/app/overlays/app-keys");
const { resetLayers } = await import("@/components/app/overlays/layers");
const { ActivityFeed, FriendsFeed, saveSelectedRow, stepChip } =
  await import("./FriendsFeed");
const { groupRows, feedEntriesFromNodes } = await import("./feed");
type FeedNode = import("./feed").FeedNode;

const VIEWER = { __typename: "UserProfile", id: "v", displayName: "Me" };
const SAM = { __typename: "UserProfile", id: "sam", displayName: "Sam" };
const NOW = Date.now();
let serial = 0;
const node = (
  user: typeof SAM,
  minutesAgo: number,
  kind: "CHECKED_IN" | "REVIEWED",
  name: string,
  saved = false,
): FeedNode => {
  serial += 1;
  return {
    __typename: "ActivityEntry",
    id: `e${serial}`,
    kind,
    occurredAt: new Date(NOW - minutesAgo * 60_000).toISOString(),
    rank: null,
    cellarItemId: null,
    user: { ...user, avatarUrl: null },
    item: {
      __typename: "Beer",
      id: `i-${name}`,
      type: "BEER",
      name,
      isWantToTry: saved,
      images: { edges: [] },
    },
    place: null,
    review:
      kind === "REVIEWED"
        ? { __typename: "ItemReview", id: `r${serial}`, score: 4, text: null }
        : null,
    tierListItem: null,
    cellar: null,
    checkIn:
      kind === "CHECKED_IN"
        ? {
            __typename: "ItemCheckIn",
            id: `k${serial}`,
            score: 4,
            note: null,
            tags: [],
            companionIds: [],
            place: {
              __typename: "Place",
              id: "p1",
              name: "Old Mill",
              displayName: null,
            },
            companions: { edges: [] },
            recipe: null,
          }
        : null,
  } as unknown as FeedNode;
};

// Newest first: my day of two check-ins (one grouped row), then Sam's rating.
const NODES = [
  node(VIEWER, 1, "CHECKED_IN", "Alpha"),
  node(VIEWER, 2, "CHECKED_IN", "Bravo"),
  node(SAM, 3, "REVIEWED", "Charlie"),
];

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const mount = async (element: React.ReactNode) => {
  await act(async () => {
    root.render(<Provider value={client}>{element}</Provider>);
  });
};
const press = async (key: string) => {
  await act(async () => {
    handleAppKey(
      {
        key,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        target: document.body,
        preventDefault: () => {},
      },
      { navigate: () => {}, openKeys: () => {}, focusSearch: () => false },
      { armed: false },
    );
  });
};
const selected = () =>
  Array.from(host.querySelectorAll("[data-feed-row][data-selected]"));
const pane = () => host.querySelector('[data-slot="desktop-pane"]');

beforeEach(() => {
  resetLayers();
  pushed.length = 0;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  resetLayers();
});

const activity = () => (
  <ActivityFeed
    initialNodes={NODES}
    initialCursor={null}
    initialHasMore={false}
    viewerId="v"
  />
);

describe("R-408: Home's Activity follows what was done", () => {
  const home = (nodes: FeedNode[]) => (
    <FriendsFeed
      initialNodes={nodes}
      initialCursor={null}
      initialHasMore={false}
      friendCount={1}
      viewerId="v"
    />
  );
  const newer = () => [node(VIEWER, 0, "REVIEWED", "Delta"), ...NODES];
  const first = () => host.querySelector("[data-feed-row]")?.textContent ?? "";

  test("the page read again brings the new row", async () => {
    await mount(home(NODES));
    assert.match(first(), /You checked in 2/);
    await mount(home(newer()));
    assert.match(first(), /Delta/);
  });

  test("You is read again itself; back on All, its own read stands", async () => {
    const asked: string[] = [];
    const real = client.executeQuery;
    client.executeQuery = ((operation: { variables: { authors: string } }) => {
      asked.push(operation.variables.authors);
      return real.call(client, operation as never);
    }) as typeof client.executeQuery;
    try {
      const chip = async (name: string) => {
        const found = [...host.querySelectorAll("button")].find(
          (one) => one.textContent === name,
        );
        assert.ok(found, name);
        await act(async () => found.click());
      };
      await mount(home(NODES));
      await chip("You");
      asked.length = 0;
      await mount(home(newer()));
      assert.deepEqual(asked, ["VIEWER"]);
      await chip("All");
      assert.deepEqual(asked, ["VIEWER", "ALL"]);
      assert.doesNotMatch(first(), /Delta/, "the older page came over it");
    } finally {
      client.executeQuery = real;
    }
  });

  describe("R-522: what was done on another device", () => {
    let reads = 0;
    let answer: FeedNode[] = [];
    const real = client.query;
    beforeEach(() => {
      reads = 0;
      client.query = (() => ({
        toPromise: async () => {
          reads += 1;
          return {
            data: {
              me: {
                friendsFeed: {
                  edges: answer.map((each) => ({ node: each })),
                  pageInfo: { endCursor: null, hasNextPage: false },
                },
              },
            },
          };
        },
      })) as unknown as typeof client.query;
    });
    afterEach(() => {
      client.query = real;
    });
    const wait = (ms = 20) =>
      act(async () => {
        await new Promise((done) => setTimeout(done, ms));
      });
    const kept = (mode: "visible" | "hidden") =>
      mount(<React.Activity mode={mode}>{home(NODES)}</React.Activity>);

    test("Home shown again reads the feed again", async () => {
      answer = newer();
      await kept("visible");
      await wait();
      assert.equal(reads, 0, "the page has just been read");
      await kept("hidden");
      await kept("visible");
      await wait();
      assert.equal(reads, 1);
      assert.match(first(), /Delta/);
      // Not again within a few seconds.
      await kept("hidden");
      await kept("visible");
      await wait();
      assert.equal(reads, 1);
    });

    test("so does the app coming back to the front, once", async () => {
      answer = newer();
      await mount(home(NODES));
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("focus"));
      });
      await wait();
      assert.equal(reads, 1);
      assert.match(first(), /Delta/);
    });

    test("the page read since stands, and the same rows change nothing", async () => {
      answer = [...NODES];
      const nodes = [...NODES];
      await mount(home(nodes));
      const row = host.querySelector("[data-feed-row]");
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
        await new Promise((done) => setTimeout(done, 20));
      });
      assert.equal(host.querySelector("[data-feed-row]"), row);
      await mount(home(newer()));
      assert.match(first(), /Delta/);
    });
  });

  /** A first page that folds to one row, and Sam's days behind it. */
  const folded = async (
    then: (mountAgain: () => Promise<void>) => Promise<void>,
    second: () => Promise<unknown>,
  ) => {
    const day = Array.from({ length: 20 }, (_, i) =>
      node(VIEWER, 0, "CHECKED_IN", `P${i}`),
    );
    const page2 = Array.from({ length: 12 }, (_, i) =>
      node(
        { ...SAM, id: `s${i}`, displayName: `Sam${i}` },
        60 * 48 + i,
        "REVIEWED",
        `Q${i}`,
      ),
    );
    const answer = {
      data: {
        me: {
          friendsFeed: {
            edges: page2.map((each) => ({ node: each })),
            pageInfo: { endCursor: "c2", hasNextPage: false },
          },
        },
      },
    };
    const real = client.query;
    let reads = 0;
    client.query = (() => ({
      toPromise: () => {
        reads += 1;
        return reads === 1 ? Promise.resolve(answer) : second();
      },
    })) as unknown as typeof client.query;
    const show = () =>
      mount(
        <FriendsFeed
          initialNodes={[...day]}
          initialCursor="c1"
          initialHasMore
          friendCount={1}
          viewerId="v"
        />,
      );
    try {
      await show();
      await act(async () => {});
      await then(show);
      assert.equal(reads, 2, "the second page is read again");
    } finally {
      client.query = real;
    }
  };
  const count = () => host.querySelectorAll("[data-feed-row]").length;

  test("R-429: rows from its later pages stand while they are read again", async () => {
    await folded(
      async (again) => {
        const rows = count();
        assert.ok(rows > 1);
        for (let n = 0; n < 5; n += 1) await press("j");
        const picked = selected()[0]?.textContent;
        assert.ok(picked);
        await again();
        assert.equal(count(), rows);
        assert.equal(selected()[0]?.textContent, picked);
      },
      () => new Promise(() => {}),
    );
  });

  test("R-429: and when that read fails", async () => {
    await folded(
      async (again) => {
        const rows = count();
        await again();
        await act(async () => {});
        assert.equal(count(), rows);
      },
      () => Promise.reject(new Error("offline")),
    );
  });

  test("scrolled into it, nothing moves until its head is back", async () => {
    await mount(home(NODES));
    let top = -80;
    const section = host.querySelector("section");
    assert.ok(section);
    section.getBoundingClientRect = () => ({ top }) as DOMRect;
    await mount(home(newer()));
    assert.match(first(), /You checked in 2/);
    top = 20;
    await act(async () => {
      window.dispatchEvent(new Event("scroll"));
    });
    assert.match(first(), /Delta/);
  });
});

describe("/activity from md: list and preview (DSA-13)", () => {
  test("J selects the first row, then the next; K goes back", async () => {
    await mount(activity());
    assert.equal(selected().length, 0);
    await press("j");
    assert.equal(selected().length, 1);
    assert.match(selected()[0]?.textContent ?? "", /You checked in 2/);
    await press("j");
    assert.match(selected()[0]?.textContent ?? "", /Sam rated/);
    await press("k");
    assert.match(selected()[0]?.textContent ?? "", /You checked in 2/);
    assert.equal(pushed.length, 0, "moving never leaves the page");
  });

  test("Enter opens the grouped row's day in the pane; Escape closes it", async () => {
    await mount(activity());
    await press("j");
    await press("Enter");
    const open = pane();
    assert.ok(open !== null, "the pane opened");
    assert.match(open.textContent ?? "", /2 check-ins/);
    assert.match(open.textContent ?? "", /Alpha/);
    assert.match(open.textContent ?? "", /Bravo/);
    assert.equal(pushed.length, 0);
    await press("Escape");
    assert.equal(pane(), null);
    assert.equal(selected().length, 1, "the first Escape keeps the selection");
    await press("Escape");
    assert.equal(selected().length, 0);
  });

  test("a day's pane takes the slim head: no 320 photo, the day in the head (F-63, H5C-homeb-1)", async () => {
    await mount(activity());
    await press("j");
    await press("Enter");
    const open = pane();
    assert.ok(open !== null, "the pane opened");
    const head = open.querySelector('[data-slot="pane-head"]');
    assert.ok(head !== null, "the slim head");
    assert.match(head.textContent ?? "", /Today · You/);
    assert.equal(open.querySelector(".h-80"), null, "no photo head");
  });

  test("a single row's pane offers Want to try and a link to its page (F-64, W-a-13)", async () => {
    await mount(activity());
    await press("j");
    await press("j");
    await press("Enter");
    const open = pane();
    assert.ok(open !== null, "the pane opened");
    const body = open.querySelector('[data-slot="activity-pane-actions"]');
    assert.ok(body !== null, "the pane's actions");
    const save = Array.from(body.querySelectorAll("button")).find((b) =>
      /Want to try/.test(b.textContent ?? ""),
    );
    assert.ok(save, "Want to try, in words");
    const link = body.querySelector<HTMLAnchorElement>("a[href]");
    assert.equal(link?.getAttribute("href"), "/beers/i-Charlie");
    assert.match(link?.textContent ?? "", /Open page/);
  });

  test("O goes to the selected row's page", async () => {
    await mount(activity());
    await press("j");
    await press("j");
    await press("o");
    assert.deepEqual(pushed, ["/beers/i-Charlie"]);
  });

  test("a click on a grouped row opens the pane and does not leave", async () => {
    await mount(activity());
    const link = host.querySelector<HTMLAnchorElement>(
      "[data-feed-row] a[data-slot=link]",
    );
    assert.ok(link !== null);
    await act(async () => {
      link.click();
    });
    assert.ok(pane() !== null);
    assert.equal(selected().length, 1);
    assert.equal(pushed.length, 0);
  });

  test("a page folded to one row reads on by itself, and stops when it fails (FRESH-25)", async () => {
    let reads = 0;
    const failing = new Client({
      url: "http://test.invalid/graphql",
      exchanges: [fetchExchange],
      preferGetMethod: false,
      fetch: (async () => {
        reads += 1;
        return new Response("no", { status: 500 });
      }) as unknown as typeof fetch,
    });
    await act(async () => {
      root.render(
        <Provider value={failing}>
          <ActivityFeed
            initialNodes={NODES.slice(0, 2)}
            initialCursor="c"
            initialHasMore
            viewerId="v"
          />
        </Provider>,
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    assert.equal(reads, 1);
  });

  test("[ and ] step the whose chips, held at the ends", () => {
    assert.equal(stepChip("All", 1), "You");
    assert.equal(stepChip("You", 1), "Friends");
    assert.equal(stepChip("Friends", 1), "Friends");
    assert.equal(stepChip("All", -1), "All");
  });

  test("one chip row: the whose chips and the kinds folded into it (F-196, FR-17)", async () => {
    await mount(activity());
    const rows = host.querySelectorAll("fieldset");
    assert.equal(rows.length, 1, "one chip row, not two");
    const names = Array.from(rows[0]?.querySelectorAll("button") ?? []).map(
      (b) => b.textContent,
    );
    assert.deepEqual(names, [
      "All",
      "You",
      "Friends",
      "Rated",
      "Ranked",
      "Checked in",
      "Added",
    ]);
  });

  test("a kind chip narrows the whose chip's feed and a second press clears it", async () => {
    await mount(activity());
    const chip = (name: string) =>
      Array.from(host.querySelectorAll("fieldset button")).find(
        (b) => b.textContent === name,
      ) as HTMLButtonElement | undefined;
    const pressed = () =>
      Array.from(host.querySelectorAll("fieldset button"))
        .filter((b) => b.getAttribute("aria-pressed") === "true")
        .map((b) => b.textContent);
    assert.deepEqual(pressed(), ["All"]);
    await act(async () => chip("Checked in")?.click());
    assert.deepEqual(pressed(), ["All", "Checked in"]);
    await act(async () => chip("You")?.click());
    assert.deepEqual(pressed(), ["You", "Checked in"]);
    await act(async () => chip("Checked in")?.click());
    assert.deepEqual(pressed(), ["You"]);
  });

  test("a friend's day pane offers Want to try on each row, as the phone does (F-195, V2-a-1)", async () => {
    await mount(
      <ActivityFeed
        initialNodes={[
          node(SAM, 1, "CHECKED_IN", "Delta"),
          node(SAM, 2, "CHECKED_IN", "Echo"),
        ]}
        initialCursor={null}
        initialHasMore={false}
        viewerId="v"
      />,
    );
    await press("j");
    await press("Enter");
    const open = pane();
    assert.ok(open !== null, "the day pane opened");
    const saves = Array.from(open.querySelectorAll("li button"))
      .map((b) => b.getAttribute("aria-label") ?? "")
      .filter((label) => /Want to try/.test(label));
    assert.deepEqual(saves, ["Want to try Delta", "Want to try Echo"]);
  });

  test("my own day pane offers no Want to try (nothing to save)", async () => {
    await mount(activity());
    await press("j");
    await press("Enter");
    const open = pane();
    assert.ok(open !== null);
    const saves = Array.from(open.querySelectorAll("li button")).filter((b) =>
      /Want to try/.test(b.getAttribute("aria-label") ?? ""),
    );
    assert.equal(saves.length, 0);
  });

  test("VJ-6: a photo that does not load is the kind's glyph", async () => {
    const row = node(SAM, 1, "REVIEWED", "Delta") as unknown as {
      item: { images: unknown };
    };
    row.item.images = {
      edges: [
        {
          node: {
            placeholder: null,
            file: { url: "http://localhost/gone.jpg" },
          },
        },
      ],
    };
    await mount(
      <ActivityFeed
        initialNodes={[row as unknown as FeedNode]}
        initialCursor={null}
        initialHasMore={false}
        viewerId="v"
      />,
    );
    const image = host.querySelector("img");
    assert.ok(image);
    await act(async () => {
      image.dispatchEvent(new Event("error"));
    });
    assert.equal(host.querySelector("img"), null);
    assert.ok(host.querySelector('[data-thumb="BEER"]'));
  });

  test("a photo-less single row's pane takes the slim head, no placeholder discs (F-197, FR-8)", async () => {
    await mount(activity());
    await press("j");
    await press("j");
    await press("Enter");
    const open = pane();
    assert.ok(open !== null, "the pane opened");
    assert.equal(open.querySelector(".h-80"), null, "no 320 photo head");
    assert.ok(open.querySelector('[data-slot="pane-head"]'), "the slim head");
  });
});

describe("Home from md: J/K and the keys (home-select)", () => {
  const home = () => (
    <FriendsFeed
      initialNodes={NODES}
      initialCursor={null}
      initialHasMore={false}
      friendCount={1}
      viewerId="v"
    />
  );

  test("Enter goes to the row's page: no pane on Home", async () => {
    await mount(home());
    await press("j");
    await press("Enter");
    assert.equal(pane(), null);
    assert.equal(pushed.length, 1);
    assert.match(pushed[0] ?? "", /^\/activity\?person=v&day=/);
  });

  test("F-264, FR-2: the keys sheet says Enter opens the page, no pane", async () => {
    let groups: readonly {
      title: string;
      rows: readonly { keys: string; does: string }[];
    }[] = [];
    const Probe = () => {
      groups = usePageKeyGroups();
      return null;
    };
    await mount(
      <>
        {home()}
        <Probe />
      </>,
    );
    const rows = groups.flatMap((group) => group.rows);
    const enter = rows.filter((row) => row.keys === "Enter");
    assert.deepEqual(
      enter.map((row) => row.does),
      ["Open the page"],
    );
    assert.equal(
      rows.some((row) => /pane/i.test(row.does)),
      false,
      "Home has no pane, so no row names one",
    );
  });

  test("A goes to all activity; See all activity sits under the rows", async () => {
    await mount(home());
    await press("a");
    assert.deepEqual(pushed, ["/activity"]);
    assert.ok(host.querySelector('[data-slot="see-all-activity"]') !== null);
  });
});

describe("B saves only a friend's unsaved item (no wrong write)", () => {
  const rowsOf = (nodes: FeedNode[]) =>
    groupRows(feedEntriesFromNodes(nodes, "v"));
  const listWith = (id: string, pressed: string | null) => {
    const list = document.createElement("div");
    const li = document.createElement("li");
    li.setAttribute("data-feed-row", id);
    const button = document.createElement("button");
    if (pressed !== null) button.setAttribute("aria-pressed", pressed);
    let clicks = 0;
    button.addEventListener("click", () => {
      clicks += 1;
    });
    li.appendChild(button);
    list.appendChild(li);
    return { list, clicks: () => clicks };
  };

  test("a friend's unsaved item: B presses its bookmark once", () => {
    const [row] = rowsOf([node(SAM, 1, "REVIEWED", "Delta")]);
    assert.ok(row !== undefined);
    const { list, clicks } = listWith(row.id, "false");
    assert.equal(saveSelectedRow(list, row), true);
    assert.equal(clicks(), 1);
  });

  test("an item already saved: B never takes it off the list", () => {
    const [row] = rowsOf([node(SAM, 1, "REVIEWED", "Echo", true)]);
    assert.ok(row !== undefined);
    const { list, clicks } = listWith(row.id, "true");
    assert.equal(saveSelectedRow(list, row), false);
    assert.equal(clicks(), 0);
  });

  test("my own row, or a grouped day: no bookmark, no write", () => {
    const [mine] = rowsOf([node(VIEWER, 1, "REVIEWED", "Foxtrot")]);
    const [day] = rowsOf([
      node(SAM, 1, "CHECKED_IN", "Golf"),
      node(SAM, 2, "CHECKED_IN", "Hotel"),
    ]);
    for (const row of [mine, day]) {
      assert.ok(row !== undefined);
      // Even with a stray pressed-able button in its row.
      const { list, clicks } = listWith(row.id, "false");
      assert.equal(saveSelectedRow(list, row), false);
      assert.equal(clicks(), 0);
    }
    assert.equal(saveSelectedRow(null, undefined), false);
  });
});
