/**
 * FI2-6 (F-101): the item's share sheet. Show code puts the code on its
 * framed card — outlined on the light theme, where white on white had no
 * edge — and More ways is the phone's share sheet wherever the browser has
 * one. urql and the dialog are stood in for.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ReactNode } from "react";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { SharedItemQuery } = await import("@/components/share/queries");
/** What the share page answers; undefined until it has. */
let page: unknown;

mock.module("urql", () => ({
  useQuery: ({ query }: { query: unknown }) => [
    { fetching: false, data: query === SharedItemQuery ? page : undefined },
  ],
}));
mock.module("@/components/app/ResponsiveDialog", () => ({
  ResponsiveDialog: ({
    open,
    children,
  }: {
    open: boolean;
    children: ReactNode;
  }) => (open ? <div data-testid="dialog">{children}</div> : null),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ItemShareSheet } = await import("./ItemShare");

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  page = undefined;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  delete (navigator as { share?: unknown }).share;
});

const sheet = (
  <ItemShareSheet
    open
    onOpenChange={() => {}}
    itemId="i1"
    itemType="WINE"
    itemName="A wine"
  />
);
const rows = () =>
  [...host.querySelectorAll("li button")].map((b) => b.textContent?.trim());

describe("item share sheet (FI2-6)", () => {
  const picture = () =>
    host.querySelector('[data-slot="share-card-picture"]') ?? undefined;

  test("R-492: the preview has the share page's own photo, else the kind's glyph", async () => {
    await act(async () => root.render(sheet));
    assert.ok(picture()?.querySelector("svg"), "the kind tile");
    page = {
      sharedItem: {
        __typename: "SharedItem",
        imageUrl: "https://files.test/a.jpg",
        imagePlaceholder: null,
      },
    };
    await act(async () => root.render(<div key="again">{sheet}</div>));
    assert.match(
      picture()?.querySelector("img")?.getAttribute("src") ?? "",
      /a\.jpg/,
    );
    assert.equal(picture()?.querySelector("svg"), null);
  });

  test("Show code: the code on its framed card, outlined on the light theme", async () => {
    await act(async () => root.render(sheet));
    const show = [...host.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Show code",
    );
    assert.ok(show !== undefined);
    await act(async () => show.click());
    const plate = host.querySelector('[data-slot="qr-plate"]');
    assert.ok(plate !== null, "no code after Show code");
    const cls = plate.className.split(/\s+/);
    // The board's .qrp: 216 px, a 16 px quiet zone, edge-2 inset on light.
    for (const want of [
      "w-54",
      "p-4",
      "ring-1",
      "ring-inset",
      "ring-edge-2",
      "dark:ring-0",
    ]) {
      assert.ok(cls.includes(want), `missing ${want}: ${plate.className}`);
    }
    assert.ok(!cls.includes("p-6"), "the plate's own padding is replaced");
  });

  test("More ways is there wherever the browser has a share sheet", async () => {
    (navigator as { share?: unknown }).share = async () => {};
    await act(async () => root.render(sheet));
    assert.deepEqual(rows(), ["Copy link", "Show code", "More ways"]);
  });
});
