/**
 * L22 · Add-desktop `add`, `add-recipe`, `add-menu`, `keys`: the 560 Add
 * dialog. Its cellar is only ever one of the viewer's own (a carried id that
 * names a friend's cellar never becomes the target), a photo from the
 * picker or a paste goes into the read for the tab, and a paste of anything
 * but an image starts nothing.
 */

import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** A ResizeObserver the test drives by hand (F-133: the held height). */
const observers: { callback: ResizeObserverCallback; targets: Element[] }[] =
  [];
class FakeResizeObserver {
  entry: { callback: ResizeObserverCallback; targets: Element[] };
  constructor(callback: ResizeObserverCallback) {
    this.entry = { callback, targets: [] };
    observers.push(this.entry);
  }
  observe(target: Element) {
    this.entry.targets.push(target);
  }
  unobserve() {}
  disconnect() {
    this.entry.targets.length = 0;
  }
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver =
  FakeResizeObserver;

const pushed: string[] = [];
/** Whether an overlay's history entry was current at each push (W-a-1). */
const overlayAtPush: boolean[] = [];
let onOverlayEntry: () => boolean = () => false;
let readCalls = 0;
type Seen = { name: string; props: Record<string, unknown> };
const seen: Seen[] = [];
const stub = (name: string) => (props: Record<string, unknown>) => {
  seen.push({ name, props });
  return null;
};

mock.module("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push() {}, replace() {}, back() {}, refresh() {} }),
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({
    push: (href: string) => {
      overlayAtPush.push(onOverlayEntry());
      pushed.push(href);
    },
    replace() {},
    back() {},
  }),
}));
mock.module("@/hooks/useMediaQuery", () => ({
  useMediaQuery: () => true,
  breakpointUp: () => "(min-width: 900px)",
}));
/** The page behind the dialog: a friend's cellar unless a test says so. */
let listed: {
  cellars: { id: string; name: string; home?: boolean }[] | null;
  failed: boolean;
  retry: () => void;
} = { cellars: null, failed: false, retry() {} };
let page: {
  cellarId?: string;
  place?: { id: string; name: string };
  onPlacePage?: true;
} = {};
/** The place Label is sure of, when it isn't the page's own. */
let sureOf: { id: string; name: string; waits: boolean } | undefined;
mock.module("./sure-place", () => ({
  SurePlaceProbe: ({
    page: own,
    onPlace,
  }: {
    page?: { id: string; name: string };
    onPlace: (place: typeof sureOf) => void;
  }) => {
    const id = own?.id ?? sureOf?.id;
    React.useEffect(() => {
      onPlace(own === undefined ? sureOf : { ...own, waits: true });
      return () => onPlace(undefined);
    }, [id]);
    return null;
  },
}));
/** The cellar visited last, before the list says it is the viewer's. */
let lastCellar: string | null = null;
/** What was picked in Home's where sheet. */
let pick: import("./where").WherePick | undefined;
mock.module("./where", () => ({
  lastCellarNow: () => lastCellar,
  useWherePick: () => pick,
  useWhereOf: () => page,
  useWhereCellarsRead: () => {
    readCalls += 1;
    return listed;
  },
}));
mock.module("@/lib/camera/library-image", () => ({
  libraryImageToDataUrl: async (file: File) => `data:image/jpeg;${file.name}`,
}));
mock.module("@/components/common/OnboardingWizard/ItemOnboarding", () => ({
  ItemOnboarding: stub("label"),
}));
mock.module("./WebcamCapture", () => ({ WebcamCapture: stub("webcam") }));
mock.module("./MenuCapture", () => ({ MenuCapture: stub("menu") }));
// addb's batch run (MC-captures): record each start and each add.
type Started = { files: string[]; cellarId: string };
const started: Started[] = [];
const added: string[][] = [];
let running: { cellarId: string; add: (files: File[]) => void } | null = null;
mock.module("./batch/useCaptures", () => ({
  useCaptures: () => ({ queue: running, snapshot: null }),
  useStartCaptures: () => (files: File[], cellarId: string) => {
    started.push({ files: files.map((f) => f.name), cellarId });
    return { cellarId };
  },
}));
const toasts: string[] = [];
type Said = {
  description?: string;
  actionLabel?: string;
  undo?: () => void;
};
let said: Said | undefined;
mock.module("@/components/app/notify", () => ({
  notify: (message: string, options: Said) => {
    toasts.push(message);
    said = options;
  },
  dismissNotification() {},
}));
mock.module("./batch/CaptureRun", () => ({ CaptureRun: stub("run") }));
mock.module("./RecipeCapture", () => ({ RecipeCapture: stub("recipe") }));

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { AddDialog, defaultAddCellar, importHref } = await import("./AddDialog");
const { endCaptures, startCaptures } = await import("./batch/registry");

({ onOverlayEntry } = await import("@/components/app/overlays/layers"));
const { resetLayers } = await import("@/components/app/overlays/layers");
const { usePageKeyGroups } = await import("@/components/app/overlays/app-keys");

/** Waits out the overlay's Back (popstate) and its settle fallback. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 450));
  });

const MINE = [
  { id: "basement", name: "Basement Racks" },
  { id: "home", name: "Home Cellar", home: true },
];

describe("defaultAddCellar", () => {
  test("a carried id that is not the viewer's own is never the target", () => {
    assert.equal(defaultAddCellar(MINE, "friends-cellar"), "home");
  });
  test("the cellar you are in, when it is yours", () => {
    assert.equal(defaultAddCellar(MINE, "basement"), "basement");
  });
  test("the home cellar, else the first, else none (FR-27)", () => {
    assert.equal(defaultAddCellar(MINE, undefined), "home");
    assert.equal(defaultAddCellar([MINE[0]], undefined), "basement");
    assert.equal(defaultAddCellar([], "friends-cellar"), null);
  });
});

describe("helpers", () => {
  test("importHref carries the mode and the cellar", () => {
    assert.equal(
      importHref("type", "home"),
      "/add/import?mode=type&cellar=home",
    );
    assert.equal(importHref("import", null), "/add/import?mode=import");
  });
});

describe("AddDialog", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    pushed.length = 0;
    overlayAtPush.length = 0;
    resetLayers();
    seen.length = 0;
    readCalls = 0;
    listed = { cellars: null, failed: false, retry() {} };
    toasts.length = 0;
    page = { cellarId: "friends-cellar" };
    sureOf = undefined;
    lastCellar = null;
    pick = undefined;
    started.length = 0;
    added.length = 0;
    running = null;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.innerHTML = "";
  });

  const render = async (props: Partial<Parameters<typeof AddDialog>[0]>) => {
    await act(async () => {
      root.render(
        <AddDialog open onOpenChange={() => {}} cellars={MINE} {...props} />,
      );
    });
  };
  const dialog = () => document.querySelector("[data-slot=add-dialog]");
  const text = () => dialog()?.textContent ?? "";
  const button = (name: string) =>
    [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === name,
    );

  test("draws the board's add state, titled with the home cellar", async () => {
    await render({});
    assert.match(text(), /Add to Home Cellar/);
    const tabs = [...document.querySelectorAll("[role=tab]")].map(
      (t) => t.textContent,
    );
    assert.deepEqual(tabs, ["Label", "Menu", "Recipe"]);
    for (const words of [
      "Drop label photos",
      "Choose photos",
      "Type it",
      "Use the webcam",
      "Import a spreadsheet",
    ]) {
      assert.match(text(), new RegExp(words));
    }
    // DSA-38: no "this device" / "your phone" copy.
    assert.doesNotMatch(text(), /this device|leaves your phone/i);
    // The cellars came with the props (the hook still runs, unused).
    assert.ok(readCalls > 0);
  });

  test("F-133: the dialog holds its tallest height, so Label · Menu · Recipe never jump", async () => {
    await render({});
    const box = document.querySelector<HTMLElement>(
      '[data-slot="dialog-content"]',
    );
    assert.ok(box, "no dialog content");
    const resize = async (height: number) => {
      // F-178: the hold reads the layout box (`offsetHeight`), never the rect.
      Object.defineProperty(box, "offsetHeight", {
        configurable: true,
        get: () => height,
      });
      await act(async () => {
        for (const o of observers) {
          if (o.targets.includes(box))
            o.callback([] as ResizeObserverEntry[], {} as ResizeObserver);
        }
      });
    };
    await resize(520);
    assert.match(box.style.minHeight, /\b520px/);
    await resize(494);
    assert.match(box.style.minHeight, /\b520px/, "shrank on a tab switch");
  });

  test("F-133 (A88, O-4): webcam and import are ink navigation with a 3:1 outline", async () => {
    await render({});
    for (const name of ["Use the webcam", "Import a spreadsheet"]) {
      const link = button(name);
      assert.ok(link, name);
      const cls = link.className.split(/\s+/);
      assert.ok(cls.includes("border-edge-2"), `${name}: no 3:1 outline`);
      assert.ok(cls.includes("text-ink"), `${name}: not ink`);
      assert.ok(!cls.includes("text-act-ink"), `${name}: teal`);
    }
    // Outlined, they line up with the zone instead of hanging 8 px past it.
    const row = document.querySelector("[data-slot=add-dialog-links]");
    assert.ok(row, "no links row");
    assert.doesNotMatch(row.className, /(^|\s)-m[xb]-/);
  });

  const choose = async (files: File[]) => {
    const input = dialog()?.querySelector(
      "input[type=file]",
    ) as HTMLInputElement;
    Object.defineProperty(input, "files", { value: files, configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  test("chosen photos run into the title's cellar, never a friend's", async () => {
    await render({});
    await choose([
      new File(["x"], "a.jpg", { type: "image/jpeg" }),
      new File(["x"], "notes.csv", { type: "text/csv" }),
      new File(["x"], "b.jpg", { type: "image/jpeg" }),
    ]);
    // H5C-adda-1: every image, one run, the home cellar; the CSV stays out.
    assert.deepEqual(started, [
      { files: ["a.jpg", "b.jpg"], cellarId: "home" },
    ]);
  });

  describe("V1-8 (L3): Don't add to a cellar", () => {
    const pickNone = async () => {
      await act(async () => {
        document
          .querySelector<HTMLButtonElement>('[aria-label$="change cellar"]')
          ?.click();
      });
      const options = [
        ...document.querySelectorAll<HTMLElement>("[role=option]"),
      ];
      assert.match(options.at(-1)?.textContent ?? "", /Don.t add to a cellar/);
      await act(async () => options.at(-1)?.click());
    };

    test("the title says so, and a photo is read into no cellar, not the home one", async () => {
      await render({});
      await pickNone();
      assert.match(text(), /Add to the catalog/);
      await choose([new File(["x"], "a.jpg", { type: "image/jpeg" })]);
      assert.deepEqual(started, []);
      const form = seen.findLast((s) => s.name === "label");
      assert.equal(form?.props.initialPhoto, "data:image/jpeg;a.jpg");
      assert.equal(form?.props.cellarId, undefined);
      assert.equal(
        form?.props.cellars,
        undefined,
        "given cellars, the form would pick the home one",
      );
    });

    test("Type it and the spreadsheet ask for a cellar; neither picks one", async () => {
      await render({ cellars: [MINE[0]] });
      await pickNone();
      for (const words of ["Type it", "Import a spreadsheet"]) {
        await act(async () => button(words)?.click());
      }
      await settle();
      assert.deepEqual(pushed, []);
      assert.deepEqual(toasts, ["Pick a cellar first", "Pick a cellar first"]);
    });

    test("the next opening starts at a cellar again", async () => {
      await render({});
      await pickNone();
      await render({ open: false });
      await render({ open: true });
      assert.match(text(), /Add to Home Cellar/);
    });
  });

  test("CAPTURE-24: a file that isn't a photo is said, chosen or pasted", async () => {
    await render({});
    const pdf = new File(["x"], "menu.pdf", { type: "application/pdf" });
    await choose([pdf]);
    assert.deepEqual(started, []);
    assert.match(toasts[0] ?? "", /^This file isn't a photo/);
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files: [pdf] } });
    await act(async () => {
      dialog()?.dispatchEvent(event);
    });
    assert.equal(toasts.length, 2);
  });

  test("with a run going for this cellar, the dialog draws it and adds to it", async () => {
    running = {
      cellarId: "home",
      add: (files) => added.push(files.map((f) => f.name)),
    };
    await render({});
    const run = seen.findLast((s) => s.name === "run");
    assert.ok(run, "the run mounts in the dialog");
    assert.equal(run.props.cellarName, "Home Cellar");
    assert.doesNotMatch(text(), /Drop label photos/);
  });

  // Before R-512's, whose photo never lands and so holds the page.
  describe("R-565: photos picked before the cellar list answers", () => {
    const jpg = (name: string) => new File(["x"], name, { type: "image/jpeg" });
    /** The page is asked about before it goes. */
    const asks = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const show = (
      list: Partial<typeof listed>,
      props: Partial<Parameters<typeof AddDialog>[0]> = {},
    ) => {
      listed = { ...listed, ...list };
      return render({ cellars: undefined, ...props });
    };

    test("all of them wait, in order, then go as one run", async () => {
      await show({});
      await choose([jpg("a.jpg"), jpg("b.jpg")]);
      await choose([jpg("c.jpg")]);
      assert.deepEqual(started, []);
      assert.equal(
        seen.findLast((s) => s.name === "label"),
        undefined,
        "no form that waits for a press",
      );
      assert.match(text(), /3 photos are waiting/);
      assert.ok(asks(), "closing the page would lose them");
      await show({ cellars: MINE });
      assert.deepEqual(started, [
        { files: ["a.jpg", "b.jpg", "c.jpg"], cellarId: "home" },
      ]);
      assert.doesNotMatch(text(), /waiting/);
      assert.equal(asks(), false);
    });

    test("a list that fails says so, keeps them and asks again", async () => {
      let retries = 0;
      const retry = () => {
        retries += 1;
      };
      await show({});
      await choose([jpg("a.jpg")]);
      await show({ cellars: [], failed: true, retry });
      assert.match(text(), /Couldn.t load your cellars1 photo is waiting/);
      assert.deepEqual(started, []);
      await act(async () => button("Try again")?.click());
      assert.equal(retries, 1);
      await show({ cellars: MINE, failed: false });
      assert.deepEqual(started, [{ files: ["a.jpg"], cellarId: "home" }]);
    });

    test("with no cellar at all, the form takes one and says so", async () => {
      await show({});
      await choose([jpg("a.jpg"), jpg("b.jpg")]);
      await show({ cellars: [] });
      assert.deepEqual(started, []);
      assert.equal(
        seen.findLast((s) => s.name === "label")?.props.initialPhoto,
        "data:image/jpeg;a.jpg",
      );
      assert.deepEqual(toasts, ["Only the first photo is used"]);
      assert.equal(said?.description, "Make a cellar to add several at once.");
    });

    test("closed meanwhile, it says so, and they still go", async () => {
      await show({});
      await choose([jpg("a.jpg")]);
      await show({}, { open: false });
      assert.deepEqual(toasts, ["Saving the photo"]);
      assert.ok(asks());
      let retries = 0;
      const retry = () => {
        retries += 1;
      };
      await show({ cellars: [], failed: true, retry }, { open: false });
      assert.equal(toasts.at(-1), "The photo isn’t saved yet");
      assert.equal(said?.actionLabel, "Try again");
      said?.undo?.();
      assert.equal(retries, 1);
      await show({ cellars: MINE, failed: false }, { open: false });
      assert.deepEqual(started, [{ files: ["a.jpg"], cellarId: "home" }]);
    });

    test("closed with no cellar to go to, Add opens again with it", async () => {
      await show({});
      await choose([jpg("a.jpg")]);
      let opened = false;
      const onOpenChange = (open: boolean) => {
        opened = open;
      };
      await show({ cellars: [] }, { open: false, onOpenChange });
      assert.equal(said?.actionLabel, "Open Add");
      said?.undo?.();
      assert.equal(opened, true);
      await show({});
      assert.equal(
        seen.findLast((s) => s.name === "label")?.props.initialPhoto,
        "data:image/jpeg;a.jpg",
      );
    });

    describe("R-587 (LB53): for the cellar Add stood for when chosen", () => {
      const basement = [{ files: ["a.jpg"], cellarId: "basement" }];

      test("a carried one, though closing Add drops it", async () => {
        page = {};
        await show({}, { cellar: "basement" });
        await choose([jpg("a.jpg")]);
        await show({}, { open: false });
        await show({ cellars: MINE }, { open: false });
        assert.deepEqual(started, basement);
      });

      test("the page's, though the person has walked to another", async () => {
        page = { cellarId: "basement" };
        await show({});
        await choose([jpg("a.jpg")]);
        page = { cellarId: "home" };
        await show({ cellars: MINE }, { open: false });
        assert.deepEqual(started, basement);
      });

      test("the last one visited, not known to be theirs until then", async () => {
        page = {};
        lastCellar = "basement";
        await show({});
        await choose([jpg("a.jpg")]);
        lastCellar = "home";
        page = { cellarId: "home" };
        await show({ cellars: MINE }, { open: false });
        assert.deepEqual(started, basement);
      });

      test("Add open by then shows that run, not the page's cellar", async () => {
        page = { cellarId: "basement" };
        await show({});
        await choose([jpg("a.jpg")]);
        await show({}, { open: false });
        page = { cellarId: "home" };
        await show({}, { open: true });
        await show({ cellars: MINE });
        assert.deepEqual(started, basement);
        assert.match(text(), /Add to Basement Racks/);
      });

      test("chosen for two cellars, each goes to its own", async () => {
        page = { cellarId: "basement" };
        await show({});
        await choose([jpg("a.jpg")]);
        page = { cellarId: "home" };
        await show({});
        await choose([jpg("b.jpg"), jpg("c.jpg")]);
        await show({ cellars: MINE });
        assert.deepEqual(started, [
          ...basement,
          { files: ["b.jpg", "c.jpg"], cellarId: "home" },
        ]);
        // R-601: the run shown is home's; the other photo is accounted for.
        assert.deepEqual(toasts, ["1 photo is going to Basement Racks"]);
      });

      test("one that turns out not to be theirs is the home cellar", async () => {
        page = { cellarId: "friends-cellar" };
        await show({});
        await choose([jpg("a.jpg")]);
        await show({ cellars: MINE });
        assert.deepEqual(started, [{ files: ["a.jpg"], cellarId: "home" }]);
      });
    });

    describe("R-620: dropped on Home, they go where its where-block says", () => {
      const at = Date.now();
      const bar = { id: "p1", name: "Bar" };
      for (const [why, picked, place, into] of [
        [
          "the cellar picked",
          { kind: "cellar", id: "office", at },
          undefined,
          "office",
        ],
        [
          "a cellar picked, near a place",
          { kind: "cellar", id: "office", at },
          bar,
          "office",
        ],
        ["Not at a place", { kind: "none", at }, undefined, "home"],
        ["a place picked", { kind: "place", ...bar, at }, undefined, "home"],
        ["near a place, nothing picked", undefined, bar, "home"],
        ["nothing picked", undefined, undefined, "beach"],
        [
          "a picked cellar no longer theirs",
          { kind: "cellar", id: "gone", at },
          undefined,
          "beach",
        ],
      ] as const) {
        test(why, async () => {
          page = place === undefined ? {} : { place };
          lastCellar = "beach";
          pick = picked;
          const start = { files: [jpg("a.jpg")] };
          await show({}, { start });
          pick = undefined;
          await show(
            {
              cellars: [
                ...MINE,
                { id: "office", name: "Office" },
                { id: "beach", name: "Beach House" },
              ],
            },
            { start },
          );
          assert.deepEqual(started, [{ files: ["a.jpg"], cellarId: into }]);
        });
      }

      test("chosen in Add itself, they are for the cellar it stands for", async () => {
        page = {};
        lastCellar = "basement";
        pick = { kind: "none", at };
        await show({});
        await choose([jpg("a.jpg")]);
        await show({ cellars: MINE });
        assert.deepEqual(started, [{ files: ["a.jpg"], cellarId: "basement" }]);
      });
    });

    test("on another tab, the run starts and the tab stays", async () => {
      await show({});
      await choose([jpg("a.jpg")]);
      await act(async () => button("Menu")?.click());
      await show({ cellars: MINE });
      assert.deepEqual(started, [{ files: ["a.jpg"], cellarId: "home" }]);
      assert.match(text(), /Drop a menu page/);
    });
  });

  test("R-512: closed with a photo still going, it says so; shown again, not", async () => {
    await render({});
    startCaptures([new File(["x"], "a.jpg", { type: "image/jpeg" })], "home", {
      capture: () => new Promise(() => {}),
      undo: async () => {},
    });
    const before = toasts.length;
    await render({ open: false });
    assert.deepEqual(toasts.slice(before), ["Saving the photo"]);
    await render({ open: true });
    assert.equal(toasts.length, before + 1);
    // Done says it itself.
    endCaptures();
    await render({ open: false });
    assert.equal(toasts.length, before + 1);
  });

  test("a run for another cellar is not this dialog's", async () => {
    running = {
      cellarId: "basement",
      add: (files) => added.push(files.map((f) => f.name)),
    };
    await render({});
    assert.equal(
      seen.findLast((s) => s.name === "run"),
      undefined,
    );
    await choose([new File(["x"], "c.jpg", { type: "image/jpeg" })]);
    assert.deepEqual(added, []);
    assert.deepEqual(started, [{ files: ["c.jpg"], cellarId: "home" }]);
  });

  test("a paste of an image starts the read; any other paste does not", async () => {
    await render({});
    const paste = (files: File[]) => {
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: { files } });
      dialog()?.dispatchEvent(event);
    };
    await act(async () => {
      paste([new File(["x"], "notes.txt", { type: "text/plain" })]);
    });
    assert.deepEqual(started, []);
    await act(async () => {
      paste([new File(["x"], "shot.png", { type: "image/png" })]);
    });
    assert.deepEqual(started, [{ files: ["shot.png"], cellarId: "home" }]);
  });

  test("Recipe: Add a recipe, its zone, no webcam or import (A84, DSA-44)", async () => {
    await render({});
    await act(async () => {
      button("Recipe")?.click();
    });
    assert.match(text(), /Add a recipe/);
    assert.match(text(), /Drop a recipe photo/);
    assert.match(text(), /Choose a photo/);
    assert.match(text(), /Paste it/);
    assert.doesNotMatch(text(), /Use the webcam|Import a spreadsheet/);
  });

  test("H-46: a short window scrolls the body, so the title and X stay", async () => {
    await render({});
    const scroller = dialog()?.querySelector(".overflow-y-auto.min-h-0");
    assert.ok(scroller, "the body scrolls");
    assert.match(
      scroller.parentElement?.className ?? "",
      /max-h-\[calc\(85dvh/,
    );
    assert.doesNotMatch(scroller.textContent ?? "", /Add to/);
  });

  test("Menu: Scan a menu", async () => {
    await render({});
    await act(async () => {
      button("Menu")?.click();
    });
    assert.match(text(), /Scan a menu/);
    assert.match(text(), /Drop a menu page/);
    // R-494: the one button is centred under its words.
    const row = button("Choose a photo")?.parentElement?.className ?? "";
    assert.match(row, /justify-items-center/);
    assert.doesNotMatch(row, /grid-cols-2/);
  });

  test("T opens Type it, into the title's cellar", async () => {
    await render({});
    await act(async () => {
      dialog()?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "t", bubbles: true }),
      );
    });
    await settle();
    assert.deepEqual(pushed, ["/add/import?mode=type&cellar=home"]);
  });

  test("DESK-1: each opening starts at the page's cellar; a picked one holds only while open", async () => {
    page = { cellarId: "basement" };
    await render({});
    assert.match(text(), /Add to Basement Racks/);
    await render({ open: false });
    page = { cellarId: "home" };
    await render({ open: true });
    assert.match(text(), /Add to Home Cellar/);
    // Picked by hand: it stays, whatever draws the dialog again.
    await act(async () => {
      [...document.querySelectorAll("button")]
        .find((b) => /Home Cellar/.test(b.textContent ?? ""))
        ?.click();
    });
    await act(async () => {
      [...document.querySelectorAll<HTMLElement>("[role=option]")]
        .find((o) => /Basement Racks/.test(o.textContent ?? ""))
        ?.click();
    });
    await render({ open: true, cellars: [...MINE] });
    assert.match(text(), /Add to Basement Racks/);
    await render({ open: false });
    await render({ open: true });
    assert.match(text(), /Add to Home Cellar/);
  });

  test("Check in: a guessed place names nothing on Label, and Menu still gets it", async () => {
    page = { place: { id: "p1", name: "Cork & Barrel" } };
    await render({});
    assert.doesNotMatch(text(), /At /);
    await act(async () => button("Menu")?.click());
    await choose([new File(["x"], "a.jpg", { type: "image/jpeg" })]);
    const menu = seen.findLast((s) => s.name === "menu");
    assert.deepEqual(menu?.props.place, page.place);
  });

  test("Check in: a sure place is the form's, for the check-in, and nothing waits", async () => {
    sureOf = { id: "p2", name: "Lakeside Tap House", waits: true };
    await render({});
    assert.match(text(), /At Lakeside Tap House/);
    await act(async () => button("Use the webcam")?.click());
    const cam = seen.findLast((s) => s.name === "webcam");
    const onShot = cam?.props.onShot as ((shot: string) => void) | undefined;
    await act(async () => onShot?.("data:image/jpeg;cam"));
    const form = seen.findLast((s) => s.name === "label");
    assert.equal(form?.props.initialPhoto, "data:image/jpeg;cam");
    // R-440: the webcam's photo has a time of its own.
    const takenAt = String(form?.props.initialPhotoTakenAt);
    assert.ok(Math.abs(Date.now() - Date.parse(takenAt)) < 60_000, takenAt);
    assert.deepEqual(form?.props.contextPlace, {
      id: "p2",
      name: "Lakeside Tap House",
    });
    assert.equal(form?.props.waits, undefined);
  });

  test("V1-9: opened over a place's own page, it says the place", async () => {
    page = { place: { id: "p1", name: "Cork & Barrel" }, onPlacePage: true };
    await render({});
    assert.match(text(), /Add to Home Cellar/);
    assert.match(text(), /At Cork & Barrel/);
    page = {};
    await render({ open: false });
    await render({ open: true });
    assert.doesNotMatch(text(), /At /);
  });

  test("DESK-1: off a cellar's page, a run still going keeps its own cellar", async () => {
    page = {};
    running = { cellarId: "basement", add: () => {} };
    await render({});
    assert.match(text(), /Add to Basement Racks/);
    assert.ok(seen.findLast((s) => s.name === "run"));
  });

  /** A run for Basement Racks, stopped with its photo unsent. */
  const stopped = async () => {
    const file = new File(["x"], "a.jpg", { type: "image/jpeg" });
    const run = startCaptures([file], "basement", {
      capture: async () => ({
        kind: "stop",
        title: "The label reader isn't answering",
        detail: "The rest wait here.",
      }),
      undo: async () => {},
    });
    await run.idle();
    running = run as unknown as typeof running;
    return run;
  };
  test("R-595: Add shows a run stopped with photos unsent, whatever cellar was visited last", async () => {
    const run = await stopped();
    page = { cellarId: "home" };
    await render({});
    assert.match(text(), /Add to Basement Racks/);
    assert.ok(seen.findLast((s) => s.name === "run"));
    run.drop();
    endCaptures(run);
  });

  test("R-595: a run just started is shown before one that stopped", async () => {
    const run = await stopped();
    const next = startCaptures(
      [new File(["x"], "b.jpg", { type: "image/jpeg" })],
      "home",
      { capture: () => new Promise(() => {}), undo: async () => {} },
    );
    running = next as unknown as typeof running;
    page = { cellarId: "home" };
    await render({});
    assert.match(text(), /Add to Home Cellar/);
    for (const one of [run, next]) {
      one.drop();
      endCaptures(one);
    }
  });

  test("R-595: opened for a named cellar, Add stands for that one", async () => {
    const run = await stopped();
    await render({ cellar: "home" });
    assert.match(text(), /Add to Home Cellar/);
    run.drop();
    endCaptures(run);
  });

  /** The dialog as the shell holds it: closing really closes it. */
  function Held(props: Partial<Parameters<typeof AddDialog>[0]>) {
    const [open, setOpen] = React.useState(true);
    return (
      <AddDialog open={open} onOpenChange={setOpen} cellars={MINE} {...props} />
    );
  }

  for (const words of ["Type it", "Import a spreadsheet"]) {
    test(`W-a-1: "${words}" goes once the dialog's history entry is gone`, async () => {
      await act(async () => {
        root.render(<Held />);
      });
      await settle();
      assert.equal(onOverlayEntry(), true, "the open dialog holds an entry");
      await act(async () => {
        button(words)?.click();
      });
      await settle();
      assert.equal(pushed.length, 1);
      assert.match(
        pushed[0] ?? "",
        /^\/add\/import\?mode=(type|import)&cellar=home$/,
      );
      // Pushed over the dialog's own entry, the push was turned into a
      // replace and the dialog's Back then popped it (W-a-1).
      assert.deepEqual(overlayAtPush, [false]);
    });
  }

  test("CAPTURE-8: Paste it opens the recipe paste page once the dialog's entry is gone", async () => {
    await act(async () => {
      root.render(<Held />);
    });
    await settle();
    await act(async () => button("Recipe")?.click());
    await act(async () => button("Paste it")?.click());
    await settle();
    assert.deepEqual(pushed, ["/recipes/new?from=paste"]);
    assert.deepEqual(overlayAtPush, [false]);
  });

  for (const [words, mode] of [
    ["Type it", "type"],
    ["Import a spreadsheet", "import"],
  ] as const) {
    test(`F-205: "${words}" opens imports' dialog over this page, not the route`, async () => {
      const asked: unknown[] = [];
      await act(async () => {
        root.render(<Held onImport={(start) => asked.push(start)} />);
      });
      await settle();
      await act(async () => {
        button(words)?.click();
      });
      await settle();
      assert.deepEqual(pushed, [], "no /add/import push");
      assert.deepEqual(asked, [{ mode, cellar: "home" }]);
      assert.equal(onOverlayEntry(), false, "Add's entry came off first");
    });
  }

  test("a carried cellar of the viewer's own is the title's (F-10)", async () => {
    await render({ cellar: "basement" });
    assert.match(text(), /Add to Basement Racks/);
  });

  test("a carried cellar that is not the viewer's is never the target", async () => {
    await render({ cellar: "friends-cellar" });
    assert.match(text(), /Add to Home Cellar/);
  });

  test("C-add-9: T and Cmd O from a popover outside the dialog do nothing", async () => {
    await render({});
    // The cellar popover portals out of the dialog; React still bubbles its
    // keys to the dialog's handler.
    const trigger = [...document.querySelectorAll("button")].find((b) =>
      /Home Cellar/.test(b.textContent ?? ""),
    );
    await act(async () => {
      trigger?.click();
    });
    const inside = dialog();
    const popover = document.querySelector(
      "[role=listbox][aria-label=Cellar] [role=option]",
    ) as HTMLElement | null;
    assert.ok(popover, "the cellar popover is open");
    assert.equal(inside?.contains(popover), false, "outside the dialog");
    let chose = 0;
    const input = inside?.querySelector("input[type=file]") as HTMLInputElement;
    input.click = () => {
      chose += 1;
    };
    await act(async () => {
      popover.dispatchEvent(
        new KeyboardEvent("keydown", { key: "t", bubbles: true }),
      );
      popover.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "o",
          metaKey: true,
          bubbles: true,
        }),
      );
    });
    await settle();
    assert.deepEqual(pushed, []);
    assert.equal(chose, 0);
  });

  test("opened with files, it goes straight to the run", async () => {
    const photo = new File(["x"], "drop.jpg", { type: "image/jpeg" });
    await render({ start: { files: [photo] } });
    assert.deepEqual(started, [{ files: ["drop.jpg"], cellarId: "home" }]);
  });

  test("a recipe photo is still read one at a time, not batched", async () => {
    await render({});
    await act(async () => {
      button("Recipe")?.click();
    });
    await choose([new File(["x"], "r.jpg", { type: "image/jpeg" })]);
    assert.deepEqual(started, []);
    assert.equal(
      seen.findLast((s) => s.name === "recipe")?.props.initialPhoto,
      "data:image/jpeg;r.jpg",
    );
  });

  test("F-226 (FR-15): the keys sheet lists In Add only while Add is open", async () => {
    let titles: string[] = [];
    const Probe = () => {
      titles = usePageKeyGroups().map((group) => group.title);
      return null;
    };
    const draw = async (open: boolean) => {
      await act(async () => {
        root.render(
          <>
            <AddDialog open={open} onOpenChange={() => {}} cellars={MINE} />
            <Probe />
          </>,
        );
      });
    };
    await draw(false);
    assert.deepEqual(titles, []);
    await draw(true);
    assert.deepEqual(titles, ["In Add"]);
  });
});
