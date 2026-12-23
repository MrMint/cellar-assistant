/** The check-in that opens from a photo: its head, its photo, its subject. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");

globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  sent.push(String(init?.body ?? ""));
  return new Response(JSON.stringify({ data: {} }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;
const sent: string[] = [];

const { Client, Provider, fetchExchange } = await import("urql");
const { LogDrinkSheet } = await import("./LogDrinkSheet");
type Props = import("./LogDrinkSheet").LogDrinkSheetProps;

let box: HTMLElement;
let root: ReturnType<typeof createRoot>;
const render = (node: import("react").ReactNode) =>
  act(async () => root.render(node));
const press = (el: Element | null | undefined) =>
  act(async () => (el as HTMLElement).click());
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent) === name,
  );

beforeEach(() => {
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  preferGetMethod: false,
});
let n = 0;
let item = "";
/** Each test's own item: a page's drafts outlive the sheet. */
beforeEach(() => {
  n += 1;
  item = `w${n}`;
  sent.length = 0;
});
const sheet = async (extra: Partial<Props> = {}) => {
  await render(
    <Provider value={client}>
      <LogDrinkSheet
        open
        onOpenChange={() => {}}
        subject={{ itemId: item, itemType: "WINE", itemName: "Boon Geuze" }}
        {...extra}
      />
    </Provider>,
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
};
const START = { fileId: "file-1", url: "https://files.test/label.jpg" };
const logged = () => sent.filter((body) => body.includes("logDrink"));
const head = () => document.querySelector('[data-slot="check-in-head"]');

describe("LogDrinkSheet from a photo", () => {
  test("as today without the new props", async () => {
    await sheet();
    assert.equal(head(), null);
    assert.equal(document.querySelector(`img[src="${START.url}"]`), null);
    assert.equal(button("Clear"), undefined);
  });

  test("C9: the head shows the photo, the name and its line", async () => {
    await sheet({
      head: { photoUrl: "data:image/png;base64,AA", line: "2019 · Geuze" },
    });
    assert.equal(head()?.textContent, "Check inBoon Geuze2019 · Geuze");
    assert.ok(head()?.querySelector("img"));
  });

  test("D17: the label's photo goes by its id, with no upload", async () => {
    await sheet({ startPhoto: START });
    assert.ok(document.querySelector(`img[src="${START.url}"]`));
    // Nobody wrote it: there is nothing to clear, and none of it is kept.
    assert.equal(button("Clear"), undefined);
    await press(button("Check in"));
    assert.equal(logged().length, 1);
    assert.match(logged()[0] ?? "", /"photoFileId":"file-1"/);
  });

  test("Remove takes it off, and it isn't sent", async () => {
    await sheet({ startPhoto: START });
    await press(button("Remove photo"));
    assert.equal(document.querySelector(`img[src="${START.url}"]`), null);
    await press(button("Check in"));
    assert.equal(logged().length, 1);
    assert.doesNotMatch(logged()[0] ?? "", /file-1/);
  });

  test("with the photo at the head, the form doesn't draw it again", async () => {
    await sheet({ startPhoto: START, head: { photoUrl: START.url } });
    assert.equal(
      document.querySelectorAll(`img[src="${START.url}"]`).length,
      1,
    );
  });

  test("C10: a drink the catalog lacks is typed, not built", async () => {
    const error = console.error;
    console.error = () => {};
    try {
      await assert.rejects(
        sheet({ subject: { draftId: "d1", name: "New", itemType: "BEER" } }),
        /Not built/,
      );
    } finally {
      console.error = error;
    }
  });
});
