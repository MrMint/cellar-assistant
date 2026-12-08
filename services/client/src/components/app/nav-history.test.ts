/**
 * The nav-history tracker records a page in the commit that shows it (E-6).
 *
 * In a commit that runs a View Transition, React holds passive effects back
 * until the transition's `finished` promise settles — the whole slide. A
 * tracker in `useEffect` therefore recorded `/cellars/7` only once the slide
 * ended, and a browser Back during it read a stack whose top was still
 * `/cellars`: `popKind` said `none` and the pop played no motion. Recording
 * in a layout effect puts the page on the stack in the same commit as the
 * URL. The probe below is a later sibling's layout effect, which runs after
 * every earlier layout effect of the commit and before any passive one.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let pathname = "/cellars/7";
mock.module("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
}));

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { readNavStack, useNavHistoryTracker } = await import("./nav-history");

describe("useNavHistoryTracker", () => {
  test("the page is on the stack by the commit's layout phase", async () => {
    window.sessionStorage.setItem("ca:nav-stack", JSON.stringify(["/cellars"]));
    pathname = "/cellars/7";
    let seenInLayout: string[] = [];
    const Tracker = () => {
      useNavHistoryTracker();
      return null;
    };
    const Probe = () => {
      React.useLayoutEffect(() => {
        seenInLayout = readNavStack();
      });
      return null;
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () =>
      root.render(
        React.createElement(
          React.Fragment,
          null,
          React.createElement(Tracker),
          React.createElement(Probe),
        ),
      ),
    );
    assert.deepEqual(seenInLayout, ["/cellars", "/cellars/7"]);
    await act(async () => root.unmount());
    container.remove();
    window.sessionStorage.removeItem("ca:nav-stack");
  });
});

/**
 * WALK-2, RA-19 (8): a page pushed from a tab keeps that tab lit. The origin
 * is recorded on push, kept on Back and reload, and dropped with its page.
 */
describe("the tab a pushed page was opened from", () => {
  test("a bar tab's root lights itself, whatever came before", async () => {
    const { originTab } = await import("./nav-history");
    assert.equal(originTab("/cellars", ["/"], { "/": "home" }), "cellars");
    assert.equal(originTab("/", ["/cellars"], {}), "home");
  });

  test("a push keeps the lit tab of the page it came from", async () => {
    const { originTab } = await import("./nav-history");
    // Home's Open rail → a cellar's bottles: Home stays lit, not Cellars.
    assert.equal(originTab("/cellars/c1/items", ["/"], {}), "home");
    // The avatar on Lists → Me → Friends: Lists stays lit throughout.
    assert.equal(originTab("/me", ["/tier-lists"], {}), "lists");
    assert.equal(
      originTab("/friends", ["/tier-lists", "/me"], { "/me": "lists" }),
      "lists",
    );
  });

  test("a maker's page lights Cellars, even pushed from search (FI2-22)", async () => {
    const { originTab } = await import("./nav-history");
    // Cellars-Shelves `brand`: search → Ridge Vineyards lights Cellars.
    assert.equal(
      originTab("/makers/b1", ["/", "/search?in=brands&q=Ridge"], {
        "/search?in=brands&q=Ridge": "home",
      }),
      "cellars",
    );
    assert.equal(originTab("/makers", ["/"], {}), "cellars");
    // A page pushed from the maker keeps Cellars.
    assert.equal(
      originTab("/wines/w1", ["/search", "/makers/b1"], {
        "/search": "home",
        "/makers/b1": "cellars",
      }),
      "cellars",
    );
  });

  test("a cold open lights the route's own tab; Back keeps the record", async () => {
    const { originTab } = await import("./nav-history");
    assert.equal(originTab("/cellars/c1/items", [], {}), "cellars");
    assert.equal(originTab("/me", [], {}), "me");
    const stack = ["/", "/wines/1", "/cellars/c1/items"];
    const origins = {
      "/wines/1": "home",
      "/cellars/c1/items": "home",
    } as const;
    assert.equal(originTab("/wines/1", stack, origins), "home", "Back");
    assert.equal(originTab("/cellars/c1/items", stack, origins), "home");
  });

  test("a page popped off the stack takes its origin with it", async () => {
    const { nextNavOrigins } = await import("./nav-history");
    const next = nextNavOrigins(
      ["/", "/wines/1"],
      { "/": "home", "/wines/1": "home" },
      "/",
    );
    assert.deepEqual(next, { "/": "home" });
  });

  test("a stored origin that is not a tab is never read back", async () => {
    const { litTabFor, recordNavigation } = await import("./nav-history");
    sessionStorage.clear();
    sessionStorage.setItem("ca:nav-stack", JSON.stringify(["/", "/wines/1"]));
    sessionStorage.setItem(
      "ca:nav-origins",
      JSON.stringify({ "/wines/1": "search", "/": 7 }),
    );
    // A retired key ("search") falls back to the route, and recording the
    // next page writes back only real tabs (an item's page is Cellars',
    // FI2-27).
    assert.equal(litTabFor("/wines/1"), "cellars");
    recordNavigation("/wines/2");
    const stored = JSON.parse(sessionStorage.getItem("ca:nav-origins") ?? "{}");
    assert.deepEqual(stored, { "/wines/2": "cellars" });
    sessionStorage.clear();
  });
});

/**
 * W-3: `sessionStorage` outlives a page load, so a typed URL or a deep link
 * used to find the last visit's stack and light the tab that page was opened
 * from then. A cold load lights the route's own tab and starts a fresh stack;
 * a reload keeps its record.
 */
describe("a cold load", () => {
  const land = (path: string) => window.history.replaceState(null, "", path);

  test("only the landing page, and never the stack's top, is cold", async () => {
    const { isColdLoad } = await import("./nav-history");
    assert.equal(isColdLoad("/to-finish", ["/tier-lists"], "/to-finish"), true);
    assert.equal(isColdLoad("/me", ["/tier-lists", "/me"], "/me"), false);
    assert.equal(isColdLoad("/to-finish", ["/tier-lists"], null), false);
    assert.equal(isColdLoad("/to-finish", ["/tier-lists"], "/"), false);
    // Loaded from the stack's top: a full-document push, not a cold load.
    assert.equal(
      isColdLoad("/nope", ["/", "/cellars"], "/nope", "/cellars"),
      false,
    );
    // From anywhere else (another page, another site) it is still cold.
    assert.equal(isColdLoad("/nope", ["/", "/cellars"], "/nope", "/"), true);
  });

  test("CEL-50: a dead link opened from Cellars, which Next loads as a new document, keeps Cellars lit", async () => {
    const {
      litTabFor,
      readNavStack,
      recordNavigation,
      setDocumentRecordedForTests,
    } = await import("./nav-history");
    sessionStorage.clear();
    sessionStorage.setItem("ca:nav-stack", JSON.stringify(["/", "/cellars"]));
    sessionStorage.setItem(
      "ca:nav-origins",
      JSON.stringify({ "/": "home", "/cellars": "cellars" }),
    );
    const referrer = Object.getOwnPropertyDescriptor(document, "referrer");
    Object.defineProperty(document, "referrer", {
      configurable: true,
      get: () => `${window.location.origin}/cellars`,
    });
    try {
      setDocumentRecordedForTests(false);
      land("/nope-nothing");
      assert.equal(litTabFor("/nope-nothing"), "cellars");
      recordNavigation("/nope-nothing");
      assert.deepEqual(readNavStack(), ["/", "/cellars", "/nope-nothing"]);
      assert.equal(litTabFor("/nope-nothing"), "cellars");
    } finally {
      if (referrer) Object.defineProperty(document, "referrer", referrer);
      else Reflect.deleteProperty(document, "referrer");
      sessionStorage.clear();
      land("/");
    }
  });

  test("/tier-lists, then type /to-finish: Home is lit and the stack starts over", async () => {
    const {
      litTabFor,
      readNavStack,
      recordNavigation,
      setDocumentRecordedForTests,
    } = await import("./nav-history");
    sessionStorage.clear();
    sessionStorage.setItem(
      "ca:nav-stack",
      JSON.stringify(["/", "/tier-lists"]),
    );
    sessionStorage.setItem(
      "ca:nav-origins",
      JSON.stringify({ "/": "home", "/tier-lists": "lists" }),
    );
    setDocumentRecordedForTests(false);
    land("/to-finish");
    assert.equal(litTabFor("/to-finish"), "home", "lit before the record");
    recordNavigation("/to-finish");
    assert.deepEqual(readNavStack(), ["/to-finish"]);
    assert.equal(litTabFor("/to-finish"), "home", "lit after the record");
    assert.deepEqual(
      JSON.parse(sessionStorage.getItem("ca:nav-origins") ?? "{}"),
      { "/to-finish": "home" },
    );
    // A push inside the same document keeps the origin (WALK-2).
    land("/wines/1");
    assert.equal(litTabFor("/wines/1"), "home");
    sessionStorage.clear();
    land("/");
  });

  test("a cold /me lights Me (the phone bar shows Home for it); a reload keeps its origin", async () => {
    const {
      litTabFor,
      readNavStack,
      recordNavigation,
      setDocumentRecordedForTests,
    } = await import("./nav-history");
    sessionStorage.clear();
    sessionStorage.setItem("ca:nav-stack", JSON.stringify(["/tier-lists"]));
    sessionStorage.setItem(
      "ca:nav-origins",
      JSON.stringify({ "/tier-lists": "lists" }),
    );
    setDocumentRecordedForTests(false);
    land("/me");
    assert.equal(litTabFor("/me"), "me");

    sessionStorage.setItem(
      "ca:nav-stack",
      JSON.stringify(["/tier-lists", "/me"]),
    );
    sessionStorage.setItem(
      "ca:nav-origins",
      JSON.stringify({ "/tier-lists": "lists", "/me": "lists" }),
    );
    assert.equal(litTabFor("/me"), "lists", "a reload keeps Lists lit");
    recordNavigation("/me");
    assert.deepEqual(readNavStack(), ["/tier-lists", "/me"]);
    sessionStorage.clear();
    land("/");
  });
});

describe("a list's map lights Lists (H5-93)", () => {
  test("/map?list= is the list's page; the bare /map is Map's root", async () => {
    const { listMapTab } = await import("./nav-history");
    assert.equal(listMapTab("/map", "?list=l1"), "lists");
    assert.equal(listMapTab("/map", ""), undefined);
    assert.equal(listMapTab("/map", "?list="), undefined);
    assert.equal(listMapTab("/places/p1", "?list=l1"), undefined);
  });

  test("the bar reads it: opened from Home, a list's map still lights Lists", async () => {
    const { useLitTab, setDocumentRecordedForTests } = await import(
      "./nav-history"
    );
    sessionStorage.clear();
    sessionStorage.setItem("ca:nav-stack", JSON.stringify(["/"]));
    setDocumentRecordedForTests(true);
    window.history.replaceState(null, "", "/map?list=l1");
    let lit: string | undefined;
    const Probe = () => {
      lit = useLitTab("/map");
      return null;
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(React.createElement(Probe)));
    assert.equal(lit, "lists");

    await act(async () => {
      window.history.replaceState(null, "", "/map");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    assert.equal(lit, "map");
    await act(async () => root.unmount());
    container.remove();
    sessionStorage.clear();
    window.history.replaceState(null, "", "/");
  });
});
