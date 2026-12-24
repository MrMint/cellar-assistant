/**
 * The overlay primitives' own rules: QR is real encoding on the white plate
 * (L14), Esc and back close what is on top and only that (KIT § 4), the
 * app's keys, and a toast that pauses under a quick look and resumes with
 * the time it had left (KIT § 2).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Raised = { message: string; duration?: number; id?: string | number };
const raised: Raised[] = [];
const sonnerToast = Object.assign(
  (message: string, options: { duration?: number; id?: string | number }) => {
    raised.push({ message, duration: options.duration, id: options.id });
    return options.id ?? "t";
  },
  {
    success: (m: string, o: { duration?: number; id?: string }) =>
      sonnerToast(m, o),
    error: (m: string, o: { duration?: number; id?: string }) =>
      sonnerToast(m, o),
    loading: (m: string, o: { duration?: number; id?: string }) =>
      sonnerToast(m, o),
    dismiss: () => {},
  },
);
mock.module("sonner", () => ({ toast: sonnerToast, Toaster: () => null }));

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { renderToStaticMarkup } = await import("react-dom/server");
const { encode } = await import("uqr");
const { QrCode, qrMatrix, qrPath } = await import("./QrCode");
const { closeTopOnEscape, openLayers, resetLayers, useOverlayLayer } =
  await import("./layers");
const {
  handleAppKey,
  ANYWHERE_KEYS,
  CHORD_WINDOW_MS,
  addPageKeys,
  openAddOr,
  useAppKey,
  useProvideAddAction,
} = await import("./app-keys");
const { KeysList } = await import("./KeysDialog");
const { ShareSheetBody } = await import("./ShareSheet");
const { notify, pauseToasts, dismissNotification } = await import("../notify");
const { tallSheetOpen } = await import("../Toaster");
const { SHEET_INSET_PROPERTY, SHEET_OPEN_ATTRIBUTE } =
  await import("../BottomSheet");

describe("QR code", () => {
  const url = "https://cellar.example/lists/demo-reds";

  test("the matrix is uqr's own encoding of the input", () => {
    const expected = encode(url, { ecc: "M", border: 0 }).data;
    assert.deepEqual(qrMatrix(url), expected);
    // Version 3 at M holds this URL: 29 modules square.
    assert.equal(qrMatrix(url).length, 29);
  });

  test("the path draws exactly the dark modules", () => {
    const matrix = qrMatrix(url);
    const dark = matrix.flat().filter(Boolean).length;
    assert.equal(qrPath(matrix).match(/M/g)?.length, dark);
    assert.equal(qrPath([[true, false]]), "M0 0h1v1h-1z");
  });

  test("the SVG renders on the white plate in black", () => {
    const html = renderToStaticMarkup(
      <QrCode value={url} label="QR code for this list" />,
    );
    const host = document.createElement("div");
    host.innerHTML = html;
    const plate = host.querySelector('[data-slot="qr-plate"]');
    assert.ok(plate);
    assert.match(plate.className, /\bbg-white\b/);
    assert.match(plate.className, /\btext-black\b/);
    const svg = plate.querySelector("svg");
    assert.equal(svg?.getAttribute("role"), "img");
    assert.equal(svg?.getAttribute("aria-label"), "QR code for this list");
    assert.equal(svg?.getAttribute("viewBox"), "0 0 29 29");
    assert.equal(
      svg?.querySelector("path")?.getAttribute("d"),
      qrPath(qrMatrix(url)),
    );
  });
});

describe("overlay layers", () => {
  let container: HTMLElement;
  let root: ReturnType<typeof createRoot>;
  const closed: string[] = [];

  function Layer({
    name,
    open,
    escape: esc,
  }: {
    name: string;
    open: boolean;
    escape?: boolean;
  }) {
    useOverlayLayer(open, () => closed.push(name), { escape: esc });
    return null;
  }

  beforeEach(() => {
    resetLayers();
    closed.length = 0;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = "";
  });

  test("Esc closes only the top layer, and only one that answers Esc", async () => {
    await act(async () =>
      root.render(
        <>
          <Layer name="pane" open escape />
          <Layer name="look" open escape />
        </>,
      ),
    );
    assert.equal(openLayers(), 2);
    assert.equal(closeTopOnEscape(), true);
    assert.deepEqual(closed, ["look"]);

    // A Radix layer on top answers its own Esc: nothing here closes.
    await act(async () =>
      root.render(
        <>
          <Layer name="pane" open escape />
          <Layer name="look" open escape />
          <Layer name="sheet" open />
        </>,
      ),
    );
    closed.length = 0;
    assert.equal(closeTopOnEscape(), false);
    assert.deepEqual(closed, []);
  });

  test("back closes the top layer", async () => {
    await act(async () =>
      root.render(
        <>
          <Layer name="pane" open escape />
          <Layer name="sheet" open />
        </>,
      ),
    );
    assert.ok(
      (window.history.state as Record<string, unknown>)?.caOverlay,
      "opening pushed an entry",
    );
    window.dispatchEvent(new PopStateEvent("popstate"));
    assert.deepEqual(closed, ["sheet"]);
  });

  test("closing by other means takes our entry back off, and that pop closes nothing", async () => {
    await act(async () => root.render(<Layer name="sheet" open />));
    const before = window.history.length;
    let backs = 0;
    const realBack = window.history.back.bind(window.history);
    window.history.back = () => {
      backs += 1;
      realBack();
    };
    await act(async () => root.render(<Layer name="sheet" open={false} />));
    window.history.back = realBack;
    assert.equal(backs, 1);
    assert.equal(openLayers(), 0);
    window.dispatchEvent(new PopStateEvent("popstate"));
    assert.deepEqual(closed, []);
    assert.ok(window.history.length >= before - 1);
  });
});

describe("app keys", () => {
  const calls: string[] = [];
  const actions = {
    navigate: (href: string) => calls.push(`go ${href}`),
    openKeys: () => calls.push("keys"),
    focusSearch: () => false,
  };
  const key = (k: string, target: EventTarget | null = document.body) => ({
    key: k,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    target,
    preventDefault: () => {},
  });

  beforeEach(() => {
    calls.length = 0;
    resetLayers();
  });

  test("G chords go to their tab (RA-20); G O, More's, is gone", () => {
    const chord = { armed: false };
    assert.equal(handleAppKey(key("g"), actions, chord), true);
    assert.equal(handleAppKey(key("l"), actions, chord), true);
    handleAppKey(key("G"), actions, chord);
    handleAppKey(key("c"), actions, chord);
    handleAppKey(key("g"), actions, chord);
    assert.equal(handleAppKey(key("o"), actions, chord), false);
    for (const k of ["h", "m", "p"]) {
      handleAppKey(key("g"), actions, chord);
      handleAppKey(key(k), actions, chord);
    }
    assert.deepEqual(calls, [
      "go /tier-lists",
      "go /cellars",
      "go /",
      "go /map",
      "go /me",
    ]);
  });

  test("single keys: / search, ? keys, N add; M is not Map (DSA-3)", () => {
    const chord = { armed: false };
    for (const k of ["/", "?", "n"]) handleAppKey(key(k), actions, chord);
    assert.equal(handleAppKey(key("M"), actions, chord), false);
    assert.deepEqual(calls, ["go /search", "keys", "go /add"]);
  });

  test("a G chord's second key counts within a second, and not after", () => {
    const chord = { armed: false };
    handleAppKey(key("g"), actions, chord, 1000);
    assert.equal(
      handleAppKey(key("c"), actions, chord, 1000 + CHORD_WINDOW_MS),
      true,
    );
    handleAppKey(key("g"), actions, chord, 5000);
    // Too late: N is Add again, not a chord's miss.
    handleAppKey(key("n"), actions, chord, 5001 + CHORD_WINDOW_MS);
    assert.deepEqual(calls, ["go /cellars", "go /add"]);
  });

  test("Q-39: G H goes Home over a screen's H, which H alone still reaches", async () => {
    const pressed: string[] = [];
    function Screen() {
      useAppKey("h", () => pressed.push("favorite"));
      useAppKey("g", () => pressed.push("screen g"));
      return null;
    }
    const host = document.createElement("div");
    const root = createRoot(host);
    await React.act(async () => root.render(<Screen />));
    const chord = { armed: false };
    handleAppKey(key("h"), actions, chord, 0);
    handleAppKey(key("g"), actions, chord, 10);
    handleAppKey(key("h"), actions, chord, 20);
    handleAppKey(key("g"), actions, chord, 30);
    handleAppKey(key("h"), actions, chord, 31 + CHORD_WINDOW_MS);
    await React.act(async () => root.unmount());
    assert.deepEqual(pressed, ["favorite", "favorite"]);
    assert.deepEqual(calls, ["go /"]);
  });

  test("keys typed into a field or a dialog are left alone", () => {
    const chord = { armed: false };
    const input = document.createElement("input");
    document.body.appendChild(input);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const inside = document.createElement("button");
    dialog.appendChild(inside);
    document.body.appendChild(dialog);
    assert.equal(handleAppKey(key("n", input), actions, chord), false);
    assert.equal(handleAppKey(key("?", inside), actions, chord), false);
    assert.deepEqual(calls, []);
    document.body.innerHTML = "";
  });

  test("a focused box, radio or button isn't typing, and keeps its own keys (R-411)", async () => {
    const heard: string[] = [];
    const Screen = () => {
      for (const k of ["Escape", "x", " ", "Enter", "ArrowDown"])
        // biome-ignore lint/correctness/useHookAtTopLevel: a fixed list
        useAppKey(k, () => {
          heard.push(k);
        });
      return null;
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<Screen />));
    const hearing = (type: string, k: string) => {
      const input = document.createElement("input");
      input.type = type;
      host.after(input);
      heard.length = 0;
      handleAppKey(key(k, input), actions, { armed: false });
      input.remove();
      return heard.length > 0;
    };
    for (const type of ["checkbox", "radio", "button"]) {
      assert.ok(hearing(type, "Escape"), `${type}: Escape`);
      assert.ok(hearing(type, "x"), `${type}: X`);
      assert.ok(!hearing(type, " "), `${type}: Space is its own`);
      assert.ok(!hearing(type, "Enter"), `${type}: Enter is its own`);
      assert.equal(hearing(type, "ArrowDown"), type !== "radio");
    }
    for (const type of ["text", "search", "number", "range"])
      assert.ok(!hearing(type, "x"), `${type} is typed in`);
    await act(async () => root.unmount());
    host.remove();
  });

  test("a modified key is the browser's", () => {
    const chord = { armed: false };
    assert.equal(
      handleAppKey({ ...key("n"), metaKey: true }, actions, chord),
      false,
    );
  });

  test("H5-203: an Escape a sheet prevented does not also close the pane beneath", async () => {
    const closed: string[] = [];
    function Pane() {
      useOverlayLayer(true, () => closed.push("pane"), { escape: true });
      return null;
    }
    const host = document.createElement("div");
    const root = createRoot(host);
    await React.act(async () => root.render(<Pane />));
    const chord = { armed: false };
    assert.equal(
      handleAppKey(
        { ...key("Escape"), defaultPrevented: true },
        actions,
        chord,
      ),
      false,
    );
    assert.deepEqual(closed, []);
    assert.equal(handleAppKey(key("Escape"), actions, chord), true);
    assert.deepEqual(closed, ["pane"]);
    await React.act(async () => root.unmount());
  });

  test("G-19: with no layer open, Escape reaches the screen's own Escape", async () => {
    const pressed: string[] = [];
    function Screen() {
      useAppKey("Escape", () => pressed.push("clear"));
      return null;
    }
    const host = document.createElement("div");
    const root = createRoot(host);
    await React.act(async () => root.render(<Screen />));
    const chord = { armed: false };
    assert.equal(handleAppKey(key("Escape"), actions, chord), true);
    const input = document.createElement("input");
    document.body.appendChild(input);
    assert.equal(handleAppKey(key("Escape", input), actions, chord), false);
    await React.act(async () => root.unmount());
    assert.equal(handleAppKey(key("Escape"), actions, chord), false);
    assert.deepEqual(pressed, ["clear"]);
    document.body.innerHTML = "";
  });

  test("MC-add: N calls the provided openAdd, and /add once it is gone", async () => {
    const added: string[] = [];
    function Shell() {
      useProvideAddAction((options) => added.push(options?.mode ?? "add"));
      return null;
    }
    const host = document.createElement("div");
    const root = createRoot(host);
    await React.act(async () => root.render(<Shell />));
    const chord = { armed: false };
    assert.equal(handleAppKey(key("n"), actions, chord), true);
    openAddOr(actions.navigate, { mode: "import" });
    await React.act(async () => root.unmount());
    handleAppKey(key("n"), actions, chord);
    assert.deepEqual(added, ["add", "import"]);
    assert.deepEqual(calls, ["go /add"]);
  });
});

describe("toasts", () => {
  beforeEach(() => {
    raised.length = 0;
  });

  test("a quick look pauses the toast and hands back the time it had left", async () => {
    const id = notify("Removed from Home Cellar", { undo: () => {} });
    const shown = raised.at(-1)?.duration ?? 0;
    assert.ok(shown > 0);
    await new Promise((r) => setTimeout(r, 30));
    const resume = pauseToasts();
    assert.equal(raised.at(-1)?.duration, Number.POSITIVE_INFINITY);
    assert.equal(raised.at(-1)?.id, id);
    // Time spent paused does not count.
    await new Promise((r) => setTimeout(r, 30));
    resume();
    const left = raised.at(-1)?.duration ?? 0;
    assert.ok(left < shown && left > shown - 1000, `left ${left} of ${shown}`);
    // Resuming twice does nothing more.
    const count = raised.length;
    resume();
    assert.equal(raised.length, count);
    dismissNotification(id);
  });

  test("pauses nest: the toast resumes after the last one ends", () => {
    const id = notify("Saved", { undo: () => {} });
    const a = pauseToasts();
    const b = pauseToasts();
    const count = raised.length;
    a();
    assert.equal(raised.length, count, "still paused");
    b();
    assert.equal(raised.length, count + 1);
    dismissNotification(id);
  });

  test("a sheet past 70% of the screen sends the toast to the top", () => {
    const root = document.createElement("div");
    assert.equal(tallSheetOpen(root, 800), false);
    root.setAttribute(SHEET_OPEN_ATTRIBUTE, "");
    root.style.setProperty(SHEET_INSET_PROPERTY, "400px");
    assert.equal(tallSheetOpen(root, 800), false);
    root.style.setProperty(SHEET_INSET_PROPERTY, "600px");
    assert.equal(tallSheetOpen(root, 800), true);
  });
});

describe("fix-b23 rows", () => {
  test("H-92: the kit switch starts from the theme on screen", async () => {
    const { onScreenKitTheme } = await import("../kit-gallery");
    document.documentElement.dataset.theme = "light";
    assert.equal(onScreenKitTheme(), "light");
    document.documentElement.dataset.theme = "dark";
    assert.equal(onScreenKitTheme(), "dark");
    delete document.documentElement.dataset.theme;
  });

  test("WALK-33: Anywhere is the RA-20 keys, in the boards' order", () => {
    assert.deepEqual(
      ANYWHERE_KEYS.rows.map((r) => `${r.keys} ${r.does}`),
      [
        "G H Home",
        "G C Cellars",
        "G L Lists",
        "G M Map",
        "G P Me",
        "/ Search",
        "N Add",
        "? Keys",
        "Esc Close what is on top",
      ],
    );
  });

  test("DSA-3: the keys dialog adds the screen's groups beside Anywhere", () => {
    const alone = renderToStaticMarkup(<KeysList />);
    assert.match(alone, /Anywhere/);
    assert.doesNotMatch(alone, /On this page/);
    const off = addPageKeys({
      title: "",
      rows: [{ keys: "⌫", does: "Clear the selection" }],
    });
    const listed = renderToStaticMarkup(
      <KeysList
        groups={[
          {
            title: "On Home",
            rows: [{ keys: "J K", does: "Next, previous row" }],
          },
          { title: "", rows: [{ keys: "⌫", does: "Clear the selection" }] },
        ]}
      />,
    );
    off();
    assert.match(listed, /On Home.*Next, previous row/);
    assert.match(listed, /On this page.*Clear the selection/);
  });

  test("F-8: a sheet open but not yet measured sends the toast to the top", () => {
    const root = document.createElement("div");
    root.setAttribute(SHEET_OPEN_ATTRIBUTE, "");
    assert.equal(tallSheetOpen(root, 800), true);
  });

  test("F-174 / H-104: ShareSheetBody draws an optional preview and footer", () => {
    const html = renderToStaticMarkup(
      React.createElement(ShareSheetBody, {
        title: "Spring",
        url: "https://example.test/x",
        preview: React.createElement("p", null, "PREVIEW-SLOT"),
        footer: React.createElement("li", null, "FOOTER-SLOT"),
      }),
    );
    assert.ok(html.indexOf("PREVIEW-SLOT") < html.indexOf("Copy link"));
    assert.ok(html.indexOf("FOOTER-SLOT") > html.indexOf("Copy link"));
    const bare = renderToStaticMarkup(
      React.createElement(ShareSheetBody, {
        title: "Spring",
        url: "https://example.test/x",
      }),
    );
    assert.doesNotMatch(bare, /SLOT/);
  });
});

describe("F-173: the glyphs the later rows swap in", () => {
  test("icons exports them", async () => {
    const icons = await import("../icons");
    for (const name of [
      "Unlink",
      "Keyboard",
      "Flashlight",
      "ArrowUp",
      "ArrowDown",
      "Download",
      "CalendarDays",
    ]) {
      assert.ok(name in icons, name);
    }
  });
});

describe("F-47: the photo-tone AppBar", () => {
  test("the title is sr-only inside a flex-1 spacer, so ⋯ stays right", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../AppBar.tsx", import.meta.url), "utf8");
    assert.match(
      src,
      /<div className="min-w-0 flex-1">\s*<div\s+className=\{cn\(\s*photo && "sr-only",/,
    );
  });
});

describe("fix-b29: desktop pane and kit parts", () => {
  test("H-116: the pane's chevrons point left and right", async () => {
    const { DesktopPane } = await import("./DesktopPane");
    const markup = renderToStaticMarkup(
      <DesktopPane open onClose={() => {}} title="Pane" onNext={() => {}}>
        <p>body</p>
      </DesktopPane>,
    );
    assert.match(markup, /lucide-chevron-left/);
    assert.match(markup, /lucide-chevron-right/);
    assert.doesNotMatch(markup, /lucide-chevron-(up|down)/);
  });

  test("H-117: a count cell draws its glyph", async () => {
    const { CountFilters } = await import("../parts/CountStrip");
    const { WineGlyph } = await import("../parts/glyphs");
    const markup = renderToStaticMarkup(
      <CountFilters
        aria-label="Show only"
        cells={[
          { value: "WINE", label: "Wine", count: 3, glyph: WineGlyph },
          { value: "BEER", label: "Beer", count: 2 },
        ]}
        value={null}
        onValueChange={() => {}}
      />,
    );
    assert.equal(markup.match(/<svg/g)?.length, 1);
  });
});

describe("F-34: the map's attribution on a phone", () => {
  test("sits at the bottom left on the dock's edge, clear of Me's avatar and the list's bar (F-67)", async () => {
    const { ATTRIBUTION_POSITION } =
      await import("@/components/map/maplibre/MapLibreRenderer");
    // Me sits in the drawer's search row (PLC-5), never over the map's
    // corners, so the attribution only has to clear the dock.
    assert.equal(ATTRIBUTION_POSITION.phone, "bottom-left");
    assert.equal(ATTRIBUTION_POSITION.desktop, "bottom-right");
  });
});

describe("RSH-12: the camera is off", () => {
  test("the photo library leads, and How to turn it on opens the three steps", async () => {
    const { PermissionRequest, PERMISSION_WORDS } =
      await import("./PermissionRequest");
    const off = PERMISSION_WORDS.camera.off;
    assert.equal(off.body, "Choose one from your photos.");
    assert.equal(off.action, "From photos");
    assert.equal(off.quiet, "How to turn it on");

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const changes: boolean[] = [];
    let photos = 0;
    await act(async () =>
      root.render(
        <PermissionRequest
          open
          onOpenChange={(next) => changes.push(next)}
          kind="camera"
          state="off"
          onAction={() => {
            photos += 1;
          }}
        />,
      ),
    );
    const button = (word: string) =>
      [...document.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === word,
      );
    await act(async () => button("From photos")?.click());
    assert.equal(photos, 1);
    assert.equal(document.querySelector("[data-slot=camera-help]"), null);

    await act(async () => button("How to turn it on")?.click());
    const steps = [
      ...document.querySelectorAll("[data-slot=camera-help-steps] li"),
    ].map((li) => li.textContent);
    assert.equal(steps.length, 3);
    assert.match(steps[2] ?? "", /Choose Allow/);

    await act(async () => button("Done")?.click());
    assert.deepEqual(changes, [false]);
    await act(async () => root.unmount());
    host.remove();
  });
});
