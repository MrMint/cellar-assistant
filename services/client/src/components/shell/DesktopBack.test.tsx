/**
 * R-525, R-526: it goes back where you came from when a page of ours is
 * behind, to its parent when none is, and is named for where it goes.
 *
 * R-499 (LB39): from `md` every page's Back is one control, a 44 round
 * outline that says where it goes.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { renderToStaticMarkup } from "react-dom/server";

GlobalRegistrator.register({ url: "http://localhost/places/p1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let backs = 0;
let pushed: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => {
      pushed.push(href);
    },
    replace: () => {},
    prefetch: () => {},
    back: () => {
      backs += 1;
    },
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { recordNavigation } = await import("@/components/app/nav-history");
const { resetLayers, useOverlayLayer } =
  await import("@/components/app/overlays/layers");
const { useUpClick } = await import("@/components/app/useBack");
const { DesktopBack } = await import("./DesktopBack");
const { AppBar } = await import("@/components/app/AppBar");
const { BrandShelf } = await import("@/components/brand/BrandShelf");
const { DesktopHeader, DesktopHeaderProvider } =
  await import("./DesktopHeader");
const { createClient, fetchExchange, Provider } = await import("urql");
const { ItemTop } = await import("@/components/item/parts/ItemTop");

function Up() {
  return (
    <a href="/tier-lists/l1" onClick={useUpClick("/tier-lists/l1")}>
      Up
    </a>
  );
}

const unanswered = createClient({
  url: "http://localhost/graphql",
  exchanges: [fetchExchange],
  fetch: () => new Promise<Response>(() => {}),
  preferGetMethod: false,
});

/** The desktop header, so what a page puts in it is drawn. */
function HeaderHost({ children }: { children: React.ReactNode }) {
  return (
    <Provider value={unanswered}>
      <DesktopHeaderProvider>
        <DesktopHeader scrollerRef={{ current: null }} />
        {children}
      </DesktopHeaderProvider>
    </Provider>
  );
}

let went: number[] = [];
window.history.go = (steps?: number) => {
  went.push(steps ?? 0);
};

function Pane() {
  useOverlayLayer(true, () => {}, { escape: true });
  return null;
}

/**
 * Clicks `node`'s link with these pages visited, the last one on screen.
 * `entries` is the browser's own history where it isn't the pages visited;
 * null is a browser that can't list it.
 */
async function press(
  node: React.ReactNode,
  visited: readonly string[],
  entries: readonly string[] | null = visited,
) {
  window.sessionStorage.clear();
  resetLayers();
  window.history.replaceState(null, "", visited.at(-1));
  for (const path of visited) recordNavigation(path);
  Object.defineProperty(window, "navigation", {
    configurable: true,
    value: entries && {
      canGoBack: entries.length > 1,
      currentEntry: { index: entries.length - 1 },
      entries: () =>
        entries.map((path) => ({ url: `http://localhost${path}` })),
    },
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(node));
  const link = host.querySelector(
    "[data-slot=desktop-back], button[aria-label^=Back], a",
  );
  assert.ok(link);
  backs = 0;
  pushed = [];
  went = [];
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  await act(async () => {
    link.dispatchEvent(event);
  });
  const label = link.getAttribute("aria-label");
  await act(async () => root.unmount());
  host.remove();
  if (went.length > 0) return { label, went };
  if (pushed.length > 0) return { label, pushed };
  return { label, backs, followed: backs === 0 };
}

describe("where Back goes (R-525, R-526)", () => {
  const back = <DesktopBack href="/map" label="Back to Map" />;

  test("back to the page you came from, never named for the parent", async () => {
    const pressed = await press(back, ["/", "/want-to-try", "/places/p1"]);
    assert.deepEqual(pressed, { label: "Back", backs: 1, followed: false });
  });

  test("back to the parent by name when that is where you came from", async () => {
    const pressed = await press(back, ["/", "/map", "/places/p1"]);
    assert.deepEqual(pressed, {
      label: "Back to Map",
      backs: 1,
      followed: false,
    });
  });

  test("opened directly, it is a link to the parent", async () => {
    const pressed = await press(back, ["/places/p1"]);
    assert.deepEqual(pressed, {
      label: "Back to Map",
      backs: 0,
      followed: true,
    });
  });

  test("a link up goes back only when its page is right behind", async () => {
    const list = "/tier-lists/l1";
    assert.equal((await press(<Up />, [list, "/map"])).backs, 1);
    assert.equal((await press(<Up />, [list, "/", "/map"])).backs, 0);
  });

  test("one press leaves the page with a pane open over it (R-553, LB46)", async () => {
    const pages = ["/", "/map", "/places/p1"];
    const open = [...pages, "/places/p1"];
    assert.deepEqual(await press(back, pages, open), {
      label: "Back to Map",
      went: [-2],
    });
    // A pane whose filter wrote a second entry at the page's address.
    assert.deepEqual(
      await press(back, pages, [...open, "/places/p1?sort=name"]),
      { label: "Back to Map", went: [-3] },
    );
    const list = "/tier-lists/l1";
    assert.deepEqual(
      await press(
        <Up />,
        [list, "/map"],
        [list, "/map?list=l1", "/map?list=l1&placeId=p1"],
      ),
      { label: null, went: [-2] },
    );
  });

  test("the pane's entry is counted where the browser can't list its history", async () => {
    const withPane = (
      <>
        {back}
        <Pane />
      </>
    );
    // happy-dom keeps no history state, so the pane's entry is stood in for.
    let state: unknown = null;
    const { pushState } = window.history;
    Object.defineProperty(window.history, "state", {
      configurable: true,
      get: () => state,
    });
    window.history.pushState = (next: unknown) => {
      state = next;
    };
    try {
      assert.deepEqual(
        await press(withPane, ["/", "/map", "/places/p1"], null),
        { label: "Back", went: [-2] },
      );
    } finally {
      window.history.pushState = pushState;
      Reflect.deleteProperty(window.history, "state");
    }
  });

  test("named for the page behind, not the one the visits add up to (R-554)", async () => {
    // List, a place on it, then that place's link to the list: the visits
    // read as a Back to the list, and the browser has the place behind.
    const visited = ["/map", "/places/p1", "/tier-lists/l1", "/places/p1"];
    assert.deepEqual(await press(back, visited), {
      label: "Back",
      backs: 1,
      followed: false,
    });
    assert.equal(
      (await press(<Up />, ["/", "/tier-lists/l1", "/", "/tier-lists/l1"]))
        .backs,
      0,
    );
  });
});

describe("the app bar's Back is the same one (R-573 to R-575, LB51)", () => {
  const lists = <AppBar parent="/tier-lists" backLabel="Back to Lists" />;

  test("named for the parent only when it goes there", async () => {
    assert.deepEqual(await press(lists, ["/", "/favorites"]), {
      label: "Back",
      backs: 1,
      followed: false,
    });
    assert.deepEqual(await press(lists, ["/tier-lists", "/favorites"]), {
      label: "Back to Lists",
      backs: 1,
      followed: false,
    });
    assert.deepEqual(await press(lists, ["/favorites"]), {
      label: "Back to Lists",
      pushed: ["/tier-lists"],
    });
  });

  test("a day's view goes back to the page it is a view of", async () => {
    const day = <AppBar parent="/activity" backLabel="Back to Activity" />;
    assert.deepEqual(
      await press(day, ["/", "/activity"], ["/", "/activity", "/activity?d=1"]),
      { label: "Back to Activity", backs: 1, followed: false },
    );
  });

  const itemTop = (parent: string) => (
    <ItemTop
      {...({
        parent,
        cellarName: "Home Cellar",
        itemId: "i1",
        itemType: "WINE",
        itemName: "Barolo",
        editHref: null,
        selected: null,
        nextUp: null,
        held: [],
        addableCellars: [],
      } as unknown as Parameters<typeof ItemTop>[0])}
    />
  );
  const cellar = "/cellars/c1/items";

  for (const wide of [false, true]) {
    describe(wide ? "an item from md" : "an item on a phone", () => {
      const { matchMedia } = window;
      before(() => {
        window.matchMedia = ((query: string) => ({
          matches: wide,
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        })) as unknown as typeof window.matchMedia;
      });
      after(() => {
        window.matchMedia = matchMedia;
      });
      const named = async (node: React.ReactNode, visited: string[]) =>
        (await press(<HeaderHost>{node}</HeaderHost>, visited)).label;

      test("opened directly it is named for Home, where it goes (R-573)", async () => {
        assert.equal(await named(itemTop("/"), ["/wines/i1"]), "Back to Home");
      });
      test("a bottle's own page names its cellar, and not after Next (R-575)", async () => {
        assert.equal(
          await named(itemTop(cellar), [cellar, `${cellar}/b1`]),
          "Back to Home Cellar",
        );
        assert.equal(
          await named(itemTop(cellar), [
            cellar,
            `${cellar}/b1`,
            `${cellar}/b2`,
          ]),
          "Back",
        );
      });
    });
  }

  test("a maker's page has a real, ringed Back (R-574)", async () => {
    const maker = <BrandShelf name="Ridge" tiles={[]} total={0} />;
    assert.deepEqual(await press(maker, ["/", "/wines/w1", "/makers/m1"]), {
      label: "Back",
      backs: 1,
      followed: false,
    });
    assert.deepEqual(await press(maker, ["/makers", "/makers/m1"]), {
      label: "Back to Makers",
      backs: 1,
      followed: false,
    });
    const back = /<a\b[^>]*href="\/makers"[^>]*>/.exec(
      renderToStaticMarkup(maker),
    )?.[0];
    assert.match(back ?? "", /class="[^"]*(?<![:\w])border /);
  });
});

describe("the desktop Back (R-499)", () => {
  test("a round, outlined link, 44 square, named for where it goes", () => {
    const html = renderToStaticMarkup(
      <DesktopBack href="/tier-lists" label="Back to Lists" />,
    );
    assert.match(html, /^<a\b[^>]*href="\/tier-lists"/);
    assert.match(html, /aria-label="Back to Lists"/);
    const cls = (/class="([^"]*)"/.exec(html)?.[1] ?? "").split(/\s+/);
    assert.ok(cls.includes("rounded-full"), cls.join(" "));
    assert.ok(cls.includes("border"), cls.join(" "));
    assert.ok(cls.includes("size-11"), cls.join(" "));
  });

  test("every page that puts a Back in the desktop header uses it", () => {
    const src = fileURLToPath(new URL("../../", import.meta.url));
    const others = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((path) => /\.tsx$/.test(path) && !/\.test\.tsx$/.test(path))
      .filter((path) => {
        const text = readFileSync(`${src}${path}`, "utf8");
        return (
          text.includes("<DesktopHeaderContent") &&
          /\bback=\{/.test(text) &&
          !text.includes("<DesktopBack")
        );
      });
    assert.deepEqual(others, []);
  });

  test("a dialog's own Back is round and outlined from md too (R-508)", () => {
    const read = (path: string) =>
      readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    assert.match(
      read("capture/import/ImportFrame.tsx"),
      /outlined = wide \|\| desktop;[\s\S]*variant=\{outlined \? "outline"[\s\S]*outlined && "[^"]*rounded-full/,
    );
    assert.match(
      read("capture/AddDialog.tsx"),
      /<IconButton\s+variant="outline"\s+aria-label="Back"/,
    );
    assert.match(
      read("tier-list/AddEntryModal.tsx"),
      /md:rounded-full md:border md:border-edge-2/,
    );
  });
});
