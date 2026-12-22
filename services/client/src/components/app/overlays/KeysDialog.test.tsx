/**
 * F-226 (V2-fid-24, FR-15): the keys sheet is two columns, Anywhere and this
 * page. A helper's group (the list selection's "In the list") adds only the
 * keys nothing before it lists, so the page's own group comes first and a
 * helper that repeats it draws nothing. The sheet stays inside the frame.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
// A desktop: the keys sheet is ResponsiveDialog's dialog.
window.matchMedia = ((query: string) => ({
  matches: true,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, prefetch: () => {} }),
  usePathname: () => "/",
}));

const { renderToStaticMarkup } = await import("react-dom/server");
const { KeysDialog, KeysList, useShellKeys } = await import("./KeysDialog");
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { sheetGroups } = await import("./app-keys");

const IN_THE_LIST = {
  title: "In the list",
  rows: [
    { keys: "J K", does: "Next, previous" },
    { keys: "Enter", does: "Open the page" },
    { keys: "Space", does: "Open in the pane" },
    { keys: "Esc", does: "Close the pane, then clear the selection" },
  ],
};
const ON_THIS_PAGE = {
  title: "On this page",
  rows: [
    { keys: "Enter", does: "Open the page" },
    { keys: "Space", does: "Peek in the pane" },
    { keys: "J K", does: "Next, previous" },
    { keys: "T", does: "Tiles or table" },
  ],
};
const IN_EDIT_ORDER = {
  title: "In Edit order",
  rows: [
    { keys: "J K", does: "Pick next, previous" },
    { keys: "Esc", does: "Done" },
  ],
};

const headings = (html: string) =>
  [...html.matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map((m) => m[1]);

describe("the keys sheet (F-226)", () => {
  test("the page's group comes first; a helper repeating it draws nothing", () => {
    const html = renderToStaticMarkup(
      <KeysList groups={[IN_THE_LIST, ON_THIS_PAGE]} />,
    );
    assert.deepEqual(headings(html), ["Anywhere", "On this page"]);
    assert.doesNotMatch(html, /Close the pane, then clear the selection/);
  });

  test("a helper keeps only the keys nothing before it lists", () => {
    const groups = sheetGroups([
      ON_THIS_PAGE,
      {
        title: "In the list",
        rows: [...IN_THE_LIST.rows, { keys: "O", does: "Open the page" }],
      },
    ]);
    assert.deepEqual(
      groups.map((g) => [g.title, g.rows.map((r) => r.keys)]),
      [
        ["On this page", ["Enter", "Space", "J K", "T"]],
        ["In the list", ["O"]],
      ],
    );
  });

  test("a page's own group alone keeps every row, its Esc included", () => {
    const groups = sheetGroups([IN_EDIT_ORDER]);
    assert.deepEqual(groups, [IN_EDIT_ORDER]);
  });

  test("an untitled group is the page's", () => {
    const untitled = { title: "", rows: [{ keys: "⌫", does: "Clear" }] };
    assert.deepEqual(
      sheetGroups([IN_THE_LIST, untitled]).map((g) => g.title),
      ["", "In the list"],
    );
  });
});

describe("? toggles the sheet (DESK-36)", () => {
  test("? opens it, and ? inside the open dialog closes it", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    function Shell() {
      const { onKeyDown, keysOpen, setKeysOpen } = useShellKeys();
      return (
        // biome-ignore lint/a11y/noStaticElementInteractions: the app element
        <div onKeyDown={onKeyDown}>
          <button type="button" id="outside" />
          <KeysDialog open={keysOpen} onOpenChange={setKeysOpen} />
        </div>
      );
    }
    const press = (target: Element | null) =>
      act(async () => {
        target?.dispatchEvent(
          new KeyboardEvent("keydown", { key: "?", bubbles: true }),
        );
        await new Promise((r) => setTimeout(r, 20));
      });
    const dialog = () => document.querySelector('[role="dialog"]');
    await act(async () => root.render(<Shell />));
    await press(document.querySelector("#outside"));
    assert.ok(dialog(), "opens");
    await press(dialog()?.querySelector("button") ?? null);
    assert.equal(dialog(), null, "closes");
    await act(async () => root.unmount());
  });
});

describe("the keys dialog's close (F-255)", () => {
  test("one Close, which closes it and hands focus back", async () => {
    const opener = document.createElement("button");
    opener.textContent = "Keys";
    document.body.append(opener);
    opener.focus();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    let open = true;
    const render = () =>
      act(async () =>
        root.render(
          <KeysDialog
            open={open}
            onOpenChange={(next) => {
              open = next;
            }}
          />,
        ),
      );
    await render();
    const closes = [
      ...document.querySelectorAll<HTMLElement>('[role="dialog"] button'),
    ].filter((b) => b.getAttribute("aria-label") === "Close");
    assert.equal(closes.length, 1, "one Close, at the title's end");
    await act(async () => closes[0]?.click());
    assert.equal(open, false);
    await render();
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    assert.equal(document.activeElement, opener);
    await act(async () => root.unmount());
  });
});
