/**
 * MC-drop: the zone lights only for a drag of accepted files, and a drop
 * hands `onFiles` only the accepted ones (a stray file never reaches the
 * caller's upload).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const said: string[] = [];
mock.module("./notify", () => ({
  notify: (message: string) => said.push(message),
}));

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { DropZone, acceptsFile, acceptsType, acceptedDragCount } =
  await import("./DropZone");

const IMAGES = ["image/*"];
const SHEETS = [".csv", ".tsv", "text/csv"];

const file = (name: string, type: string) =>
  new File(["x"], name, { type }) as File;

const transfer = (files: File[], types: string[] = ["Files"]) => ({
  types,
  items: files.map((f) => ({ kind: "file", type: f.type })),
  files,
  dropEffect: "none",
});

const fire = (
  target: EventTarget,
  type: string,
  data: ReturnType<typeof transfer>,
) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: data });
  target.dispatchEvent(event);
  return event;
};

describe("accept rules", () => {
  test("types, wildcards and extensions", () => {
    assert.equal(acceptsType("image/png", IMAGES), true);
    assert.equal(acceptsType("text/csv", IMAGES), false);
    assert.equal(acceptsType("", IMAGES), false);
    assert.equal(acceptsFile(file("a.CSV", ""), SHEETS), true);
    assert.equal(acceptsFile(file("a.txt", "text/plain"), SHEETS), false);
  });

  test("a drag counts only accepted files, and never a text drag", () => {
    const mixed = [
      file("a.jpg", "image/jpeg"),
      file("b.png", "image/png"),
      file("c.pdf", "application/pdf"),
    ];
    assert.equal(acceptedDragCount(transfer(mixed), IMAGES), 2);
    assert.equal(acceptedDragCount(transfer([], ["text/plain"]), IMAGES), 0);
    assert.equal(acceptedDragCount(null, IMAGES), 0);
    // A sheet's name is hidden during the drag: its type stands in.
    assert.equal(acceptedDragCount(transfer([file("s.tsv", "")]), [".tsv"]), 1);
    assert.equal(
      acceptedDragCount(transfer([file("s.tsv", "image/png")]), [".tsv"]),
      0,
    );
  });
});

describe("DropZone", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const got: string[][] = [];

  beforeEach(() => {
    got.length = 0;
    said.length = 0;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = "";
  });

  const render = (scope: "self" | "window") =>
    act(async () =>
      root.render(
        <DropZone
          accept={IMAGES}
          scope={scope}
          label={(n) => `Drop ${n} photos`}
          detail="Into Home Cellar"
          onFiles={(files) => got.push(files.map((f) => f.name))}
        >
          <p>Drop label photos</p>
        </DropZone>,
      ),
    );

  test("self: lights for accepted files and drops only those", async () => {
    await render("self");
    const zone = host.querySelector('[data-slot="drop-zone"]') as HTMLElement;
    assert.equal(zone.hasAttribute("data-lit"), false);
    assert.match(zone.textContent ?? "", /Drop label photos/);
    const files = [
      file("a.jpg", "image/jpeg"),
      file("notes.txt", "text/plain"),
    ];
    await act(async () => {
      fire(zone, "dragenter", transfer(files));
    });
    assert.equal(zone.hasAttribute("data-lit"), true);
    assert.match(zone.textContent ?? "", /Drop 1 photos/);
    let dropped: Event | undefined;
    await act(async () => {
      dropped = fire(zone, "drop", transfer(files));
    });
    assert.equal(dropped?.defaultPrevented, true);
    assert.equal(zone.hasAttribute("data-lit"), false);
    assert.deepEqual(got, [["a.jpg"]]);
  });

  test("self: a drag of nothing it accepts neither lights nor drops", async () => {
    await render("self");
    const zone = host.querySelector('[data-slot="drop-zone"]') as HTMLElement;
    const files = [file("notes.txt", "text/plain")];
    await act(async () => {
      fire(zone, "dragenter", transfer(files));
    });
    assert.equal(zone.hasAttribute("data-lit"), false);
    await act(async () => {
      fire(zone, "drop", transfer(files));
    });
    assert.deepEqual(got, []);
  });

  for (const scope of ["self", "window"] as const) {
    test(`${scope}: a photo zone catches a file that isn't one, so the browser never opens it (H-42)`, async () => {
      await render(scope);
      const zone =
        scope === "self"
          ? (host.querySelector('[data-slot="drop-zone"]') as HTMLElement)
          : document.body;
      const pdf = [file("list.pdf", "application/pdf")];
      let over: Event | undefined;
      let dropped: Event | undefined;
      await act(async () => {
        fire(zone, "dragenter", transfer(pdf));
        over = fire(zone, "dragover", transfer(pdf));
        dropped = fire(zone, "drop", transfer(pdf));
      });
      assert.equal(over?.defaultPrevented, true);
      assert.equal(dropped?.defaultPrevented, true);
      assert.deepEqual(got, []);
      assert.deepEqual(said, [
        "This file isn't a photo. Choose a JPEG, PNG or HEIC.",
      ]);
    });
  }

  test("a drag of text is left to the browser", async () => {
    await render("self");
    const zone = host.querySelector('[data-slot="drop-zone"]') as HTMLElement;
    let dropped: Event | undefined;
    await act(async () => {
      dropped = fire(zone, "drop", transfer([], ["text/plain"]));
    });
    assert.equal(dropped?.defaultPrevented, false);
  });

  test("self: leaving the zone puts it back at rest", async () => {
    await render("self");
    const zone = host.querySelector('[data-slot="drop-zone"]') as HTMLElement;
    const files = [file("a.jpg", "image/jpeg")];
    await act(async () => {
      fire(zone, "dragenter", transfer(files));
      fire(zone, "dragleave", transfer(files));
    });
    assert.equal(zone.hasAttribute("data-lit"), false);
  });

  test("window: draws nothing until a drag arrives anywhere", async () => {
    await render("window");
    assert.equal(host.querySelector('[data-slot="drop-zone"]'), null);
    const files = [file("a.jpg", "image/jpeg"), file("b.jpg", "image/jpeg")];
    await act(async () => {
      fire(document.body, "dragenter", transfer(files));
    });
    const zone = host.querySelector('[data-slot="drop-zone"]');
    assert.match(zone?.textContent ?? "", /Drop 2 photos.*Into Home Cellar/);
    await act(async () => {
      fire(document.body, "drop", transfer(files));
    });
    assert.equal(host.querySelector('[data-slot="drop-zone"]'), null);
    assert.deepEqual(got, [["a.jpg", "b.jpg"]]);
  });
});
