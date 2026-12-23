/**
 * The Photos sheet under a finger. R-398: what a tap moves under it doesn't
 * take the next tap too. R-401: a look-alike's row asks once.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ReactNode } from "react";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/add",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/app/BottomSheet", () => ({
  BottomSheet: (props: { children?: ReactNode; footer?: ReactNode }) => (
    <section>
      {props.children}
      <footer>{props.footer}</footer>
    </section>
  ),
}));

const { act, useEffect, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { createPortal } = await import("react-dom");
const { PhotosSheet } = await import("./PhotosSheet");
const { SteadyTaps } = await import("./SteadyTaps");
type StripEntry = import("./strip").StripEntry;

const NAMES = ["Geuze", "Kriek", "Faro"];
const asNew = (name: string): StripEntry => ({
  id: name,
  status: "new",
  name,
  itemType: "BEER",
});

let entries: StripEntry[] = [];
let added: string[] = [];
let undone: string[] = [];
let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
let now = 0;
const realNow = performance.now;

const draw = async () => {
  await act(async () =>
    root.render(
      <PhotosSheet
        open
        onOpenChange={() => {}}
        entries={entries}
        onFinish={() => {}}
        onAddNew={(entry) => {
          added.push(entry.id);
          entries = entries.map((one) =>
            one.id === entry.id ? { ...one, busy: true } : one,
          );
        }}
        onUndo={(entry) => undone.push(entry.id)}
        onRetake={() => {}}
        onDone={() => {}}
      />,
    ),
  );
};
/** The add's answer: its row goes to Added, and the next one opens. */
const land = async (id: string) => {
  entries = entries.map((one) =>
    one.id === id
      ? { ...one, status: "added", busy: false, cellarId: "home", count: 1 }
      : one,
  );
  await draw();
};
const button = (label: string) => {
  const found = [
    ...document.querySelectorAll<HTMLButtonElement>("button"),
  ].find(
    (one) =>
      one.closest("[hidden]") === null &&
      (one.getAttribute("aria-label") ?? one.textContent) === label,
  );
  if (found === undefined) throw new Error(`no ${label}`);
  return found;
};
const press = (label: string, y: number, detail = 1) =>
  act(async () => {
    button(label).dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        clientX: 280,
        clientY: y,
        detail,
      }),
    );
  });
const tap = async (label: string, y: number, detail = 1) => {
  await press(label, y, detail);
  await draw();
};

beforeEach(async () => {
  performance.now = () => now;
  now = 10_000;
  entries = NAMES.map(asNew);
  added = [];
  undone = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await draw();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  performance.now = realNow;
});

test("R-473: why a photo failed is read whole", async () => {
  const reason = "Limit reached. Try again after Dec 23";
  entries = [{ id: "f", status: "failed", reason }];
  await draw();
  const line = [...document.querySelectorAll("span")].find(
    (one) => one.textContent === reason && one.children.length === 0,
  );
  expect(line?.className).not.toContain("truncate");
});

describe("R-398: one press, one drink", () => {
  for (const later of [240, 400, 700]) {
    test(`a second tap in the same place ${later} ms later adds nothing more`, async () => {
      const [first, second] = NAMES;
      await tap(`Add new ${first}`, 500);
      now += 200;
      await land(first ?? "");
      now += later - 200;
      await tap(`Add new ${second}`, 508);
      expect(added).toEqual([first ?? ""]);
    });
  }

  test("a slow answer: a tap just as the list moves adds nothing more", async () => {
    await tap("Add new Geuze", 500);
    now += 3000;
    await land("Geuze");
    now += 150;
    await tap("Add new Kriek", 500);
    expect(added).toEqual(["Geuze"]);
    // Seen, and tapped again: that one is meant.
    now += 600;
    await tap("Add new Kriek", 500);
    expect(added).toEqual(["Geuze", "Kriek"]);
  });

  test("nor does it take back what the first tap added", async () => {
    await tap("Add new Geuze", 500);
    now += 200;
    await land("Geuze");
    const undo = [...document.querySelectorAll("button")].find((one) =>
      /undo/i.test(one.getAttribute("aria-label") ?? one.textContent ?? ""),
    );
    now += 100;
    await tap(undo?.getAttribute("aria-label") ?? "Undo", 510);
    expect(undone).toEqual([]);
  });

  test("a tap on another row, or a key, is taken at once", async () => {
    await tap("Add new Geuze", 500);
    now += 200;
    await land("Geuze");
    await tap("Add new Kriek", 640);
    expect(added).toEqual(["Geuze", "Kriek"]);
    now += 200;
    await land("Kriek");
    await tap("Add new Faro", 640, 0);
    expect(added).toEqual(["Geuze", "Kriek", "Faro"]);
  });
});

describe("R-398: a sheet that opens under the finger", () => {
  test("the same tap picks no cellar in it", async () => {
    const picked: string[] = [];
    await act(async () =>
      root.render(
        <SteadyTaps>
          <button type="button" onClick={() => picked.push("row")}>
            Add
          </button>
          {createPortal(
            <button type="button" onClick={() => picked.push("cellar")}>
              Home
            </button>,
            document.body,
          )}
        </SteadyTaps>,
      ),
    );
    const press = (label: string) =>
      act(async () => {
        button(label).dispatchEvent(
          new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            clientX: 280,
            clientY: 600,
            detail: 1,
          }),
        );
      });
    await press("Add");
    now += 300;
    await press("Home");
    expect(picked).toEqual(["row"]);
    now += 900;
    await press("Home");
    expect(picked).toEqual(["row", "cellar"]);
  });
});

describe("R-561: a button that takes another's place, with nothing moved", () => {
  const Camera = ({ onPhoto }: { onPhoto: () => void }) => {
    const [off, setOff] = useState(false);
    return (
      <SteadyTaps layout="camera">
        {off ? (
          <button key="photo" type="button" onClick={onPhoto}>
            Use a photo
          </button>
        ) : (
          <button key="allow" type="button" onClick={() => setOff(true)}>
            Allow camera
          </button>
        )}
      </SteadyTaps>
    );
  };
  for (const [later, taken] of [
    [120, 0],
    [350, 1],
    [600, 1],
  ] as const) {
    test(`${later} ms after the first tap: ${taken}`, async () => {
      let photos = 0;
      await act(async () =>
        root.render(
          <Camera
            onPhoto={() => {
              photos += 1;
            }}
          />,
        ),
      );
      await press("Allow camera", 500);
      now += later;
      await press("Use a photo", 504);
      expect(photos).toBe(taken);
    });
  }
});

describe("R-514: the second of two quick taps", () => {
  /** The sheet the first opened closes on a press outside, as Radix's does. */
  const Row = () => {
    const [open, setOpen] = useState(false);
    useEffect(() => {
      if (!open) return;
      const outside = () => setOpen(false);
      document.addEventListener("pointerdown", outside);
      return () => document.removeEventListener("pointerdown", outside);
    }, [open]);
    return (
      <SteadyTaps layout={String(open)}>
        <button type="button" onClick={() => setOpen(true)}>
          Finish
        </button>
        {open && <p>the sheet</p>}
      </SteadyTaps>
    );
  };
  const at = (type: string, target: Element, y = 500) =>
    act(async () => {
      target.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: 280,
          clientY: y,
          detail: 1,
        }),
      );
    });
  const isOpen = () => document.body.textContent?.includes("the sheet");

  test("doesn't close what the first opened", async () => {
    await act(async () => root.render(<Row />));
    await at("pointerdown", button("Finish"));
    await at("click", button("Finish"));
    now += 90;
    await at("pointerdown", document.body);
    expect(isOpen()).toBe(true);
    // A press meant for outside it still does.
    now += 900;
    await at("pointerdown", document.body);
    expect(isOpen()).toBe(false);
  });

  test("a press somewhere else closes it at once", async () => {
    await act(async () => root.render(<Row />));
    await at("click", button("Finish"));
    now += 90;
    await at("pointerdown", document.body, 100);
    expect(isOpen()).toBe(false);
  });
});

describe("R-401: a look-alike's row", () => {
  test("names what was read, and asks once", async () => {
    entries = [{ ...asNew("Geuze"), status: "isthis" }];
    await draw();
    const row = document.querySelector("li");
    expect(row?.textContent).toContain("Geuze");
    expect(row?.textContent?.match(/Is this it\?/g)).toHaveLength(1);
  });

  test("with nothing read it still asks once", async () => {
    entries = [{ id: "a", status: "isthis" }];
    await draw();
    const row = document.querySelector("li");
    expect(row?.textContent?.match(/Is this it\?/g)).toHaveLength(1);
  });
});
