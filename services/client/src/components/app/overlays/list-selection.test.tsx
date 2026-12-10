/**
 * MC-sel: the shared desktop list selection. J/K, Enter, O and the two
 * Escapes, typed through the shell's own key handler, with the pane as a
 * real overlay layer; keys are off while typing and under a higher overlay.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { handleAppKey, usePageKeyGroups } = await import("./app-keys");
const { openLayers, resetLayers, useOverlayLayer } = await import("./layers");
const {
  useListSelection,
  stepIndex,
  LIST_SELECTION_KEYS,
  LIST_SELECTION_PAGE_KEYS,
} = await import("./list-selection");

type Row = { id: string; name: string };
const ROWS: Row[] = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Bravo" },
  { id: "c", name: "Charlie" },
];

const opened: string[] = [];
const pages: string[] = [];
let state: { selectedId: string | null; paneOpen: boolean } = {
  selectedId: null,
  paneOpen: false,
};

function Pane({ open, onClose }: { open: boolean; onClose: () => void }) {
  useOverlayLayer(open, onClose, { escape: true });
  return null;
}

function List({
  enabled = true,
  enter,
  keys,
}: {
  enabled?: boolean;
  enter?: "pane" | "page";
  keys?: null;
}) {
  const sel = useListSelection({
    items: ROWS,
    getId: (row) => row.id,
    enabled,
    ...(enter === undefined ? {} : { enter }),
    ...(keys === undefined ? {} : { keys }),
    onOpen: (row) => opened.push(row.id),
    onOpenPage: (row) => pages.push(row.id),
  });
  state = { selectedId: sel.selectedId, paneOpen: sel.paneOpen };
  return (
    <>
      <ul>
        {ROWS.map((row) => (
          <li key={row.id} tabIndex={-1} {...sel.rowProps(row.id)}>
            {row.name}
          </li>
        ))}
      </ul>
      <Pane open={sel.paneOpen} onClose={sel.closePane} />
    </>
  );
}

function Sheet({ open }: { open: boolean }) {
  useOverlayLayer(open, () => {}, { escape: false });
  return null;
}

const actions = {
  navigate: () => {},
  openKeys: () => {},
  focusSearch: () => false,
};
const event = (
  key: string,
  target: EventTarget | null = document.body,
  defaultPrevented = false,
) => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  target,
  defaultPrevented,
  preventDefault: () => {},
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const press = async (
  key: string,
  target?: EventTarget | null,
  defaultPrevented?: boolean,
) => {
  let handled = false;
  await act(async () => {
    handled = handleAppKey(event(key, target, defaultPrevented), actions, {
      armed: false,
    });
  });
  return handled;
};

beforeEach(async () => {
  resetLayers();
  opened.length = 0;
  pages.length = 0;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  resetLayers();
});

describe("stepIndex", () => {
  test("starts at the first (J) or last (K) row and holds at the ends", () => {
    assert.equal(stepIndex(-1, 3, 1), 0);
    assert.equal(stepIndex(-1, 3, -1), 2);
    assert.equal(stepIndex(2, 3, 1), 2);
    assert.equal(stepIndex(0, 3, -1), 0);
    assert.equal(stepIndex(-1, 0, 1), -1);
  });
});

describe("useListSelection", () => {
  test("J and K move the selection; the row is marked selected", async () => {
    await act(async () => root.render(<List />));
    assert.equal(await press("j"), true);
    assert.equal(state.selectedId, "a");
    await press("j");
    await press("j");
    await press("j");
    assert.equal(state.selectedId, "c");
    await press("k");
    assert.equal(state.selectedId, "b");
    const marked = host.querySelector('[aria-selected="true"]');
    assert.equal(marked?.textContent, "Bravo");
    assert.equal(marked?.hasAttribute("data-selected"), true);
    assert.deepEqual(opened, []);
  });

  test("Enter opens the pane; J/K move it; a second Enter opens the page", async () => {
    await act(async () => root.render(<List />));
    await press("j");
    assert.equal(await press("Enter"), true);
    assert.equal(state.paneOpen, true);
    assert.equal(openLayers(), 1);
    await press("j");
    assert.equal(state.selectedId, "b");
    assert.deepEqual(opened, ["a", "b"]);
    await press("Enter");
    assert.deepEqual(pages, ["b"]);
  });

  test("O opens the selection's page; with nothing selected it is declined", async () => {
    await act(async () => root.render(<List />));
    assert.equal(await press("o"), false);
    await press("j");
    assert.equal(await press("o"), true);
    assert.deepEqual(pages, ["a"]);
  });

  test("the first Escape closes the pane, the second clears the selection", async () => {
    await act(async () => root.render(<List />));
    await press("j");
    await press("Enter");
    assert.equal(await press("Escape"), true);
    assert.equal(state.paneOpen, false);
    assert.equal(state.selectedId, "a");
    assert.equal(openLayers(), 0);
    assert.equal(await press("Escape"), true);
    assert.equal(state.selectedId, null);
    // A third has nothing to do and is the browser's.
    assert.equal(await press("Escape"), false);
  });

  test("F-208: Escape closing the pane hands focus back to the selected row", async () => {
    await act(async () => root.render(<List />));
    await press("j");
    await press("j");
    await press("Enter");
    // Focus was in the pane, which is gone: the browser parks it on body.
    (document.activeElement as HTMLElement | null)?.blur();
    await press("Escape");
    assert.equal(state.paneOpen, false);
    assert.equal(document.activeElement?.textContent, "Bravo");
  });

  test("F-252: with focus on a row, J and K carry focus with the ring", async () => {
    await act(async () => root.render(<List />));
    await press("j");
    await press("j");
    await press("Enter");
    (document.activeElement as HTMLElement | null)?.blur();
    await press("Escape");
    assert.equal(document.activeElement?.textContent, "Bravo");
    await press("j", document.activeElement);
    assert.equal(state.selectedId, "c");
    assert.equal(document.activeElement?.textContent, "Charlie");
    await press("k", document.activeElement);
    assert.equal(document.activeElement?.textContent, "Bravo");
  });

  test("F-252: with focus off the list, J moves the ring and leaves focus", async () => {
    const field = document.createElement("button");
    document.body.appendChild(field);
    await act(async () => root.render(<List />));
    field.focus();
    await press("j");
    assert.equal(state.selectedId, "a");
    assert.equal(document.activeElement, field);
  });

  test("F-208: closing the pane leaves focus alone when it is somewhere live", async () => {
    const field = document.createElement("input");
    document.body.appendChild(field);
    await act(async () => root.render(<List />));
    await press("j");
    await press("Enter");
    field.focus();
    await act(async () => {
      document.querySelector<HTMLElement>("li")?.click();
    });
    await press("Escape");
    assert.equal(document.activeElement, field);
  });

  test("a click on a row selects it and opens the pane", async () => {
    await act(async () => root.render(<List />));
    const row = host.querySelectorAll("li")[2] as HTMLElement;
    await act(async () => row.click());
    assert.equal(state.selectedId, "c");
    assert.equal(state.paneOpen, true);
    assert.deepEqual(opened, ["c"]);
  });

  test("keys typed into a field do not move it", async () => {
    await act(async () => root.render(<List />));
    const input = document.createElement("input");
    document.body.appendChild(input);
    assert.equal(await press("j", input), false);
    assert.equal(state.selectedId, null);
    await press("j");
    assert.equal(await press("Escape", input), false);
    assert.equal(state.selectedId, "a");
  });

  test("an overlay above the list (or the pane) turns its keys off", async () => {
    function WithSheet({ open }: { open: boolean }) {
      return (
        <>
          <List />
          <Sheet open={open} />
        </>
      );
    }
    await act(async () => root.render(<WithSheet open={false} />));
    await press("j");
    await press("Enter");
    await act(async () => root.render(<WithSheet open />));
    assert.equal(openLayers(), 2);
    assert.equal(await press("j"), false);
    assert.equal(state.selectedId, "a");
    assert.equal(await press("Enter"), false);
    assert.deepEqual(pages, []);
  });

  test("H5-203: an Escape a sheet already took leaves the pane open", async () => {
    await act(async () => root.render(<List />));
    await press("j");
    await press("Enter");
    assert.equal(await press("Escape", document.body, true), false);
    assert.equal(state.paneOpen, true);
    assert.equal(openLayers(), 1);
  });

  test("disabled (a phone), it takes no keys and lists none", async () => {
    let groups: readonly unknown[] = [];
    function Groups() {
      groups = usePageKeyGroups();
      return null;
    }
    await act(async () =>
      root.render(
        <>
          <List enabled={false} />
          <Groups />
        </>,
      ),
    );
    assert.equal(await press("j"), false);
    assert.equal(state.selectedId, null);
    assert.equal(groups.includes(LIST_SELECTION_KEYS), false);
    await act(async () =>
      root.render(
        <>
          <List />
          <Groups />
        </>,
      ),
    );
    assert.equal(groups.includes(LIST_SELECTION_KEYS), true);
  });

  test('FR-2 (F-38): enter "page" opens the page on Enter and the pane on Space', async () => {
    await act(async () => root.render(<List enter="page" />));
    await press("j");
    assert.equal(await press("Enter"), true);
    assert.deepEqual(pages, ["a"]);
    assert.equal(state.paneOpen, false);
    assert.equal(await press(" "), true);
    assert.equal(state.paneOpen, true);
    assert.deepEqual(opened, ["a"]);
    // With the pane open, Enter is still the page, never a second pane.
    await press("j");
    await press("Enter");
    assert.deepEqual(pages, ["a", "b"]);
    // Nothing selected: both keys are declined.
    await press("Escape");
    await press("Escape");
    assert.equal(await press("Enter"), false);
    assert.equal(await press(" "), false);
  });

  test("the default keeps Enter on the pane and leaves Space alone", async () => {
    await act(async () => root.render(<List />));
    await press("j");
    assert.equal(await press(" "), false);
    assert.equal(state.paneOpen, false);
  });

  test("F-135: the keys dialog says what Enter and Space do; keys: null lists none", async () => {
    let groups: readonly unknown[] = [];
    function Groups() {
      groups = usePageKeyGroups();
      return null;
    }
    await act(async () =>
      root.render(
        <>
          <List enter="page" />
          <Groups />
        </>,
      ),
    );
    assert.equal(groups.includes(LIST_SELECTION_PAGE_KEYS), true);
    assert.equal(groups.includes(LIST_SELECTION_KEYS), false);
    const rows = LIST_SELECTION_PAGE_KEYS.rows.map((row) =>
      [row.keys, row.does].join(" · "),
    );
    assert.ok(rows.includes("Enter · Open the page"));
    assert.ok(rows.includes("Space · Open in the pane"));
    await act(async () =>
      root.render(
        <>
          <List keys={null} />
          <Groups />
        </>,
      ),
    );
    assert.equal(groups.includes(LIST_SELECTION_KEYS), false);
    assert.equal(groups.includes(LIST_SELECTION_PAGE_KEYS), false);
  });
});

/** The map panel's shape (F-276): the ref is on an `li`, the control a button. */
function WrapperList() {
  const sel = useListSelection({
    items: ROWS,
    getId: (row) => row.id,
    onOpen: (row) => opened.push(row.id),
  });
  state = { selectedId: sel.selectedId, paneOpen: sel.paneOpen };
  return (
    <>
      <ul>
        {ROWS.map((row) => {
          const { ref, onClick } = sel.rowProps(row.id);
          return (
            <li key={row.id} ref={ref}>
              <button type="button" onClick={onClick}>
                {row.name}
              </button>
            </li>
          );
        })}
      </ul>
      <Pane open={sel.paneOpen} onClose={sel.closePane} />
    </>
  );
}

/**
 * DesktopPane's own focus return: it notes what held focus as it opened and
 * hands focus back there as it closes, in a child effect, before the hook's.
 */
function ReturningPane({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  useOverlayLayer(open, onClose, { escape: true });
  const opener = React.useRef<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    opener.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
  }, [open]);
  React.useEffect(() => {
    if (open) return;
    const element = opener.current;
    opener.current = null;
    if (element?.isConnected) element.focus({ preventScroll: true });
  }, [open]);
  return null;
}

/** The cellar shelf's shape (F-277): no ref, a tile found by id, a link. */
function ShelfList({ returning = false }: { returning?: boolean }) {
  const sel = useListSelection({
    items: ROWS,
    getId: (row) => row.id,
    enter: "page",
    rowElement: (id) => document.getElementById(`tile-${id}`),
    onOpen: (row) => opened.push(row.id),
    onOpenPage: (row) => pages.push(row.id),
  });
  state = { selectedId: sel.selectedId, paneOpen: sel.paneOpen };
  return (
    <>
      <div>
        {ROWS.map((row) => (
          <div key={row.id} id={`tile-${row.id}`}>
            {/* The shelf tile's link: a click peeks in the pane. */}
            <a
              href={`/items/${row.id}`}
              onClick={(click) => {
                click.preventDefault();
                sel.openPane(row.id);
              }}
            >
              {row.name}
            </a>
          </div>
        ))}
      </div>
      {returning ? (
        <ReturningPane open={sel.paneOpen} onClose={sel.closePane} />
      ) : (
        <Pane open={sel.paneOpen} onClose={sel.closePane} />
      )}
    </>
  );
}

const focusedText = () => document.activeElement?.textContent ?? null;
const keyOn = async (target: Element, name: string) => {
  let prevented = false;
  await act(async () => {
    const key = new KeyboardEvent("keydown", {
      key: name,
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(key);
    prevented = key.defaultPrevented;
  });
  return prevented;
};
const enterOn = (target: Element) => keyOn(target, "Enter");
const spaceOn = (target: Element) => keyOn(target, " ");

describe("useListSelection: focus follows the ring (F-276, F-277)", () => {
  test("F-276: a row that is a wrapper: J and K move focus to its control", async () => {
    await act(async () => root.render(<WrapperList />));
    const first = host.querySelector("button") as HTMLButtonElement;
    await act(async () => first.focus());
    // Tabbing to a row makes it the ring's row: never two rows marked.
    assert.equal(state.selectedId, "a");
    await press("j", document.activeElement);
    assert.equal(state.selectedId, "b");
    assert.equal(focusedText(), "Bravo");
    await press("j", document.activeElement);
    await press("k", document.activeElement);
    assert.equal(state.selectedId, "b");
    assert.equal(focusedText(), "Bravo");
  });

  test("F-276: Escape returns focus to the pane's row, opened from body", async () => {
    await act(async () => root.render(<WrapperList />));
    await press("j");
    await press("Enter");
    await press("j");
    assert.equal(state.selectedId, "b");
    (document.activeElement as HTMLElement | null)?.blur();
    await press("Escape");
    assert.equal(state.paneOpen, false);
    assert.equal(document.activeElement?.tagName, "BUTTON");
    assert.equal(focusedText(), "Bravo");
  });

  test("F-277: a shelf tile found by id: focus follows J, Space on its link opens the pane", async () => {
    await act(async () => root.render(<ShelfList />));
    const link = host.querySelector("a") as HTMLAnchorElement;
    await act(async () => link.focus());
    assert.equal(state.selectedId, "a");
    await press("j", document.activeElement);
    assert.equal(state.selectedId, "b");
    assert.equal(focusedText(), "Bravo");
    assert.equal(await spaceOn(document.activeElement as Element), true);
    assert.equal(state.paneOpen, true);
    assert.deepEqual(opened, ["b"]);
    (document.activeElement as HTMLElement | null)?.blur();
    await press("Escape");
    assert.equal(state.paneOpen, false);
    assert.equal(focusedText(), "Bravo");
  });

  test("F-289: Escape lands on the tile the pane last showed, not its opener", async () => {
    await act(async () => root.render(<ShelfList returning />));
    const link = host.querySelector("a") as HTMLAnchorElement;
    await act(async () => link.focus());
    await press("j", document.activeElement);
    assert.equal(await spaceOn(document.activeElement as Element), true);
    assert.equal(state.paneOpen, true);
    // The pane steps on; focus follows the ring onto the shown tile.
    await press("j", document.activeElement);
    assert.equal(state.selectedId, "c");
    assert.equal(focusedText(), "Charlie");
    await press("Escape", document.activeElement);
    assert.equal(state.paneOpen, false);
    assert.equal(state.selectedId, "c");
    assert.equal(focusedText(), "Charlie");
  });

  test("F-289: closed with focus inside the pane, focus goes to the shown row", async () => {
    await act(async () => root.render(<ShelfList returning />));
    const link = host.querySelector("a") as HTMLAnchorElement;
    await act(async () => link.focus());
    assert.equal(await spaceOn(link), true);
    await press("j", document.activeElement);
    await press("j", document.activeElement);
    (document.activeElement as HTMLElement | null)?.blur();
    await press("Escape");
    assert.equal(focusedText(), "Charlie");
  });

  test("F-288 (FR-2): Enter on a focused shelf link opens its page, not the pane", async () => {
    await act(async () => root.render(<ShelfList />));
    const link = host.querySelector("a") as HTMLAnchorElement;
    await act(async () => link.focus());
    await press("j", document.activeElement);
    assert.equal(focusedText(), "Bravo");
    assert.equal(await enterOn(document.activeElement as Element), true);
    assert.deepEqual(pages, ["b"]);
    assert.equal(state.paneOpen, false);
    assert.deepEqual(opened, []);
    // With the pane open on a tile, Enter is still the page.
    assert.equal(await spaceOn(document.activeElement as Element), true);
    assert.equal(state.paneOpen, true);
    assert.equal(await enterOn(document.activeElement as Element), true);
    assert.deepEqual(pages, ["b", "b"]);
  });

  test("F-276: from body, J puts focus on the ring's row, so Space presses it", async () => {
    await act(async () => root.render(<WrapperList />));
    assert.equal(document.activeElement, document.body);
    await press("j");
    assert.equal(state.selectedId, "a");
    assert.equal(document.activeElement?.tagName, "BUTTON");
    assert.equal(focusedText(), "Alpha");
    await press("j", document.activeElement);
    assert.equal(focusedText(), "Bravo");
  });

  test("F-276: from body on the shelf, J puts focus on the tile's link", async () => {
    await act(async () => root.render(<ShelfList />));
    await press("j");
    await press("j");
    assert.equal(state.selectedId, "b");
    assert.equal(document.activeElement?.tagName, "A");
    assert.equal(focusedText(), "Bravo");
    assert.equal(await spaceOn(document.activeElement as Element), true);
    assert.deepEqual(opened, ["b"]);
  });

  test("F-288: a default (pane) list leaves Enter on a row's control to the row", async () => {
    await act(async () => root.render(<WrapperList />));
    const first = host.querySelector("button") as HTMLButtonElement;
    await act(async () => first.focus());
    assert.equal(await enterOn(first), false);
    assert.deepEqual(pages, []);
  });
});
