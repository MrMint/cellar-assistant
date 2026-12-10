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

const pushed: string[] = [];
let actionCalls = 0;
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
    push: (href: string) => pushed.push(href),
    replace() {},
    back() {},
  }),
}));
mock.module("@/hooks/useMediaQuery", () => ({
  useMediaQuery: () => true,
  breakpointUp: () => "(min-width: 900px)",
}));
mock.module("./add/actions", () => ({
  addableCellarsAction: async () => {
    actionCalls += 1;
    return [];
  },
}));
mock.module("./where", () => ({
  // A friend's cellar, carried in from the page behind the dialog.
  useWhere: () => ({ cellarId: "friends-cellar" }),
}));
mock.module("@/lib/camera/library-image", () => ({
  libraryImageToDataUrl: async (file: File) => `data:image/jpeg;${file.name}`,
}));
mock.module("@/components/common/OnboardingWizard/ItemOnboarding", () => ({
  ItemOnboarding: stub("label"),
}));
mock.module("./MenuCapture", () => ({ MenuCapture: stub("menu") }));
mock.module("./RecipeCapture", () => ({ RecipeCapture: stub("recipe") }));

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { AddDialog, defaultAddCellar, imageFiles, importHref } = await import(
  "./AddDialog"
);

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
  test("imageFiles keeps only images", () => {
    const files = [
      new File(["x"], "a.jpg", { type: "image/jpeg" }),
      new File(["x"], "b.csv", { type: "text/csv" }),
    ];
    assert.deepEqual(
      imageFiles(files).map((f) => f.name),
      ["a.jpg"],
    );
  });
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
    seen.length = 0;
    actionCalls = 0;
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
    // The cellars came with the props; nothing was read.
    assert.equal(actionCalls, 0);
  });

  test("a chosen photo is read into the title's cellar, never a friend's", async () => {
    await render({});
    const input = dialog()?.querySelector(
      "input[type=file]",
    ) as HTMLInputElement;
    const photo = new File(["x"], "label.jpg", { type: "image/jpeg" });
    Object.defineProperty(input, "files", { value: [photo] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const label = seen.findLast((s) => s.name === "label");
    assert.ok(label, "the label read mounts");
    assert.equal(label.props.cellarId, "home");
    assert.equal(label.props.initialPhoto, "data:image/jpeg;label.jpg");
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
    assert.equal(seen.length, 0);
    await act(async () => {
      paste([new File(["x"], "shot.png", { type: "image/png" })]);
    });
    assert.equal(
      seen.findLast((s) => s.name === "label")?.props.cellarId,
      "home",
    );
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

  test("Menu: Scan a menu", async () => {
    await render({});
    await act(async () => {
      button("Menu")?.click();
    });
    assert.match(text(), /Scan a menu/);
    assert.match(text(), /Drop a menu page/);
  });

  test("T opens Type it, into the title's cellar", async () => {
    await render({});
    await act(async () => {
      dialog()?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "t", bubbles: true }),
      );
    });
    assert.deepEqual(pushed, ["/add/import?mode=type&cellar=home"]);
  });

  test("opened with files, it goes straight to the read", async () => {
    const photo = new File(["x"], "drop.jpg", { type: "image/jpeg" });
    await render({ start: { files: [photo] } });
    assert.equal(
      seen.findLast((s) => s.name === "label")?.props.initialPhoto,
      "data:image/jpeg;drop.jpg",
    );
  });
});
