/**
 * F-64 (WALK-A-2): Search's Scan a barcode, shutter tapped with no code in
 * view, uploaded the picture and opened Add ("Read this label") with no word
 * why. The live reader acts as soon as it sees a code, so a shutter tap in
 * Barcode mode means it saw none: "No barcode found", Try again, and a
 * button that names where the photo would go. Photo mode names Add before
 * its photo goes there.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof document === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const SHOT = "data:image/jpeg;base64,AA==";

// The live camera is not what this checks: its shutter hands over a photo.
mock.module("@/components/capture/CaptureCamera", () => ({
  CaptureCamera: ({
    shutterLabel,
    onCapture,
    overlay,
    leftAction,
  }: {
    shutterLabel: string;
    onCapture: (image: string) => void;
    overlay?: React.ReactNode;
    leftAction?: React.ReactNode;
  }) => (
    <div data-camera="">
      {overlay}
      {leftAction}
      <button
        type="button"
        aria-label={shutterLabel}
        onClick={() => onCapture(SHOT)}
      />
    </div>
  ),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { BarcodeScanner } = await import("./BarcodeScanner");

let host: HTMLElement | undefined;
let root: ReturnType<typeof createRoot> | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = undefined;
  root = undefined;
});

const mount = (props: {
  mode: "barcode" | "photo";
  photoOffered?: boolean;
  photoTo?: "search" | "add";
}) => {
  const photos: string[] = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <BarcodeScanner
        mode={props.mode}
        onModeChange={() => {}}
        photoOffered={props.photoOffered ?? true}
        photoTo={props.photoTo}
        onBarcode={() => {}}
        onPhoto={(image) => photos.push(image)}
        onClose={() => {}}
      />,
    ),
  );
  return photos;
};

const button = (name: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent === name || b.getAttribute("aria-label") === name,
  );

const click = (name: string) => {
  const target = button(name);
  assert.ok(target, `a "${name}" button`);
  act(() => target.click());
};

const alertText = () => document.querySelector('[role="alert"]')?.textContent;

describe("BarcodeScanner: no barcode in view (F-64)", () => {
  test("the shutter says No barcode found and sends nothing anywhere", () => {
    const photos = mount({ mode: "barcode", photoTo: "add" });
    click("Read the barcode");
    assert.deepEqual(photos, []);
    assert.match(alertText() ?? "", /No barcode found/);
  });

  test("Try again is the camera again", () => {
    mount({ mode: "barcode" });
    click("Read the barcode");
    click("Try again");
    assert.equal(alertText(), undefined);
    assert.ok(button("Read the barcode"), "the shutter is back");
  });

  test("the photo's way out names Add when the photo goes there", () => {
    const photos = mount({ mode: "barcode", photoTo: "add" });
    click("Read the barcode");
    assert.match(alertText() ?? "", /read as a label in Add/);
    click("Read the label in Add");
    assert.deepEqual(photos, [SHOT]);
  });

  test("with photo search, the way out is Search by this photo", () => {
    const photos = mount({ mode: "barcode", photoTo: "search" });
    click("Read the barcode");
    click("Search by this photo");
    assert.deepEqual(photos, [SHOT]);
  });

  test("with no photo path at all, only Try again", () => {
    mount({ mode: "barcode", photoOffered: false });
    click("Read the barcode");
    assert.equal(button("Search by this photo"), undefined);
    assert.equal(button("Read the label in Add"), undefined);
    assert.ok(button("Try again"));
  });
});

describe("BarcodeScanner: Type it takes the number (HOME-28)", () => {
  const typed = (mode: "barcode" | "photo") => {
    const codes: string[] = [];
    let closed = 0;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root?.render(
        <BarcodeScanner
          mode={mode}
          onModeChange={() => {}}
          photoOffered
          onBarcode={(barcode) => codes.push(barcode.text)}
          onPhoto={() => {}}
          onClose={() => {
            closed += 1;
          }}
        />,
      ),
    );
    click("Type it");
    return { codes, closed: () => closed };
  };
  const fill = (value: string) => {
    const input = document.querySelector("input");
    assert.ok(input, "a field for the number");
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  test("the typed number is looked up as a scan is", () => {
    const { codes, closed } = typed("barcode");
    assert.equal(document.activeElement?.tagName, "INPUT");
    fill(" 012345678905 ");
    click("Search");
    assert.deepEqual(codes, ["012345678905"]);
    assert.equal(closed(), 0);
  });

  test("an empty or impossible number is refused in the form", () => {
    const { codes } = typed("barcode");
    click("Search");
    assert.match(alertText() ?? "", /number printed under the bars/);
    fill("not a code!");
    click("Search");
    assert.match(alertText() ?? "", /letters and digits/);
    assert.deepEqual(codes, []);
    click("Use the camera");
    assert.ok(button("Read the barcode"));
  });

  test("in Photo mode it goes back to Search's own field", () => {
    assert.equal(typed("photo").closed(), 1);
  });
});

describe("BarcodeScanner: Photo mode names Add before it goes there (F-64)", () => {
  test("title, shutter and a note all say Add", () => {
    const photos = mount({ mode: "photo", photoTo: "add" });
    const sheet = document.querySelector("[data-search-scan]");
    assert.equal(sheet?.getAttribute("aria-label"), "Add by photo");
    assert.match(
      sheet?.textContent ?? "",
      /Photo search isn’t available here\. Your photo opens in Add to read the label/,
    );
    click("Read the label in Add");
    assert.deepEqual(photos, [SHOT]);
  });

  test("with photo search it stays Search by photo", () => {
    mount({ mode: "photo", photoTo: "search" });
    const sheet = document.querySelector("[data-search-scan]");
    assert.equal(sheet?.getAttribute("aria-label"), "Search by photo");
    assert.ok(button("Search by this photo"));
  });
});

describe("BarcodeScanner: focus stays in the sheet (F-80, WALK-A-R2-2)", () => {
  const mountClosable = (mode: "barcode" | "photo" = "barcode") => {
    const closed: number[] = [];
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const render = (m: "barcode" | "photo") =>
      act(() =>
        root?.render(
          <BarcodeScanner
            mode={m}
            onModeChange={() => {}}
            photoOffered
            photoTo="add"
            onBarcode={() => {}}
            onPhoto={() => {}}
            onClose={() => closed.push(1)}
          />,
        ),
      );
    render(mode);
    return { closed, render };
  };
  const sheet = () =>
    document.querySelector<HTMLElement>("[data-search-scan]") ?? undefined;
  const pressEsc = () =>
    act(() => {
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
  const focusIn = () => {
    const at = document.activeElement;
    const s = sheet();
    assert.ok(s, "the sheet is open");
    assert.ok(
      at !== null && s.contains(at),
      `focus is in the sheet, not ${at?.tagName}`,
    );
  };

  test("a miss moves focus to Try again, and Esc closes", () => {
    const { closed } = mountClosable();
    const shutter = button("Read the barcode");
    assert.ok(shutter);
    act(() => shutter.focus());
    click("Read the barcode");
    focusIn();
    assert.equal(document.activeElement?.textContent, "Try again");
    pressEsc();
    assert.equal(closed.length, 1);
  });

  test("Try again keeps focus in the sheet, and Esc closes", () => {
    const { closed } = mountClosable();
    click("Read the barcode");
    const retry = button("Try again");
    assert.ok(retry);
    act(() => retry.focus());
    act(() => retry.click());
    focusIn();
    pressEsc();
    assert.equal(closed.length, 1);
  });

  test("a mode change keeps focus in the sheet", () => {
    const { closed, render } = mountClosable();
    const shutter = button("Read the barcode");
    assert.ok(shutter);
    act(() => shutter.focus());
    render("photo");
    focusIn();
    pressEsc();
    assert.equal(closed.length, 1);
  });
});

describe("BarcodeScanner: Close sits where every header's does (F-81)", () => {
  test("Close carries CaptureClose's -ml-2", () => {
    mount({ mode: "barcode" });
    const close = button("Close");
    assert.ok(close);
    assert.ok(close.className.split(/\s+/).includes("-ml-2"), close.className);
  });
});
