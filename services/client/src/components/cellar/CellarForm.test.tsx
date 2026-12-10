/**
 * H5-125: Make cellar closes the sheet and opens the new shelf. The sheet's
 * history entry is popped a tick after it closes (as a browser pops it), so
 * the push to the new shelf must wait for that pop: made earlier, it lands
 * on the sheet's entry and is popped away with it, and you stay on the
 * index. Also F-161: Edit's count names the cellar's noun, never "items".
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { resetLayers, useOverlayLayer } = await import(
  "@/components/app/overlays/layers"
);
const { cellarCountLine, cellarWriteInput, openAfterClose } = await import(
  "./CellarForm"
);

/** A history whose Back pops a tick later, as a browser's does. */
const fakeHistory = () => {
  const entries: { state: unknown }[] = [{ state: null }];
  let index = 0;
  const h = window.history;
  const define = (name: string, value: unknown) =>
    Object.defineProperty(h, name, {
      configurable: true,
      writable: true,
      value,
    });
  Object.defineProperty(h, "state", {
    configurable: true,
    get: () => entries[index]?.state ?? null,
  });
  define("pushState", (state: unknown) => {
    entries.splice(index + 1);
    entries.push({ state });
    index += 1;
  });
  define("replaceState", (state: unknown) => {
    entries[index] = { state };
  });
  define("back", () => {
    setTimeout(() => {
      if (index === 0) return;
      index -= 1;
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, 1);
  });
  return {
    get index() {
      return index;
    },
  };
};

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  resetLayers();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

/** An overlay as New cellar's sheet is one, with its Make cellar. */
function Sheet({ onOpen }: { onOpen: () => void }) {
  const [open, setOpen] = useState(true);
  useOverlayLayer(open, () => setOpen(false));
  return (
    <button
      type="button"
      onClick={() => openAfterClose(() => setOpen(false), onOpen)}
    >
      Make cellar
    </button>
  );
}

describe("New cellar (H5-125)", () => {
  test("Make cellar opens the new shelf after the sheet's entry is gone", async () => {
    const history = fakeHistory();
    const pushedAt: number[] = [];
    await act(async () =>
      root.render(<Sheet onOpen={() => pushedAt.push(history.index)} />),
    );
    await settle();
    assert.equal(history.index, 1, "the open sheet has its entry");
    await act(async () => document.querySelector("button")?.click());
    assert.deepEqual(pushedAt, [], "nothing is pushed onto the sheet's entry");
    await settle();
    assert.deepEqual(pushedAt, [0], "the push lands on the page's own entry");
  });
});

describe("Edit cellar's count (F-161)", () => {
  test("bottles or bags, never items", () => {
    assert.equal(cellarCountLine(28, ["WINE", "BEER"]), "28 bottles");
    assert.equal(cellarCountLine(1), "1 bottle");
    assert.equal(cellarCountLine(24, ["COFFEE", "TEA"]), "24 bags");
    assert.equal(cellarCountLine(0), "Empty");
  });
});

/**
 * L29: the cellar's location (`placeId`, H5-186). A write sends a place only
 * when the person chose one: a new cellar with none sends no key, and Edit
 * sends `placeId` only when the field was changed, so saving a rename never
 * clears or overwrites a place the form could not read.
 */
describe("Cellar location write (L29)", () => {
  const base = {
    name: "  Garage  ",
    privacy: "FRIENDS",
    co_owners: ["u2"],
  } as const;
  const place = { id: "p1", name: "Corner shop" };

  test("a new cellar with no place sends no placeId", () => {
    const input = cellarWriteInput(
      { ...base, co_owners: [...base.co_owners], place: null },
      { editing: false, placeChanged: false },
    );
    assert.deepEqual(input, {
      name: "Garage",
      privacy: "FRIENDS",
      coOwnerIds: ["u2"],
    });
    assert.equal("placeId" in input, false);
  });

  test("a new cellar sends the chosen place's id", () => {
    const input = cellarWriteInput(
      { ...base, co_owners: [], place },
      { editing: false, placeChanged: true },
    );
    assert.equal(input.placeId, "p1");
  });

  test("Edit with the place untouched sends no placeId", () => {
    const input = cellarWriteInput(
      { ...base, co_owners: [], place },
      { editing: true, placeChanged: false },
    );
    assert.equal("placeId" in input, false);
  });

  test("Edit with the place unread never writes one", () => {
    const input = cellarWriteInput(
      { ...base, co_owners: [], place: undefined },
      { editing: true, placeChanged: true },
    );
    assert.equal("placeId" in input, false);
  });

  test("Edit that removes the place clears it with null", () => {
    const input = cellarWriteInput(
      { ...base, co_owners: [], place: null },
      { editing: true, placeChanged: true },
    );
    assert.equal(input.placeId, null);
  });

  test("Edit that picks another place sends that id", () => {
    const input = cellarWriteInput(
      { ...base, co_owners: [], place: { id: "p2", name: "Lake house" } },
      { editing: true, placeChanged: true },
    );
    assert.equal(input.placeId, "p2");
  });
});
