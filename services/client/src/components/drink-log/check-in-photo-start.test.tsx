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
const realAuth = { ...(await import("@/lib/api/auth-client")) };
mock.module("@/lib/api/auth-client", () => ({
  ...realAuth,
  useSession: () => ({ session: { user: { id: "me" } }, status: "ready" }),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");

globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  sent.push(String(init?.body ?? ""));
  if (/CheckInNewDrink/.test(sent.at(-1) ?? "") && lost > 0) {
    lost -= 1;
    throw new TypeError("Failed to fetch");
  }
  if (/UpdateDrinkLog/.test(sent.at(-1) ?? "") && lostUpdates > 0) {
    lostUpdates -= 1;
    throw new TypeError("Failed to fetch");
  }
  const data = /CheckInNewDrink/.test(sent.at(-1) ?? "")
    ? { answer: batch() }
    : /UpdateDrinkLog/.test(sent.at(-1) ?? "")
      ? { updateDrinkLog: { __typename: "ItemCheckIn", id: "entry" } }
      : {};
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;
const sent: string[] = [];
/** How many answers to a new drink's check-in get lost. */
let lost = 0;
let lostUpdates = 0;
let made = 1;
const batch = () => ({
  __typename: "BottleBatch",
  id: "batch",
  action: "CHECK_IN_NEW",
  status: made > 0 ? "DONE" : "FAILED",
  finishedAt: "2026-12-22T00:00:00.000Z",
  drinksDone: made,
  checkInId: made > 0 ? "entry" : null,
  cellars: { edges: [] },
});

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
  lost = 0;
  lostUpdates = 0;
  made = 1;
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

  test("with the photo at the head, only its chip draws it again", async () => {
    await sheet({ startPhoto: START, head: { photoUrl: START.url } });
    assert.equal(document.querySelector('img[alt="What you drank"]'), null);
    const chip = button("Photo: 1 photo");
    assert.ok(chip?.querySelector(`img[src="${START.url}"]`));
  });

  test("from ＋, a starting place is nothing to clear, and Where says none", async () => {
    await sheet({
      head: {},
      defaultPlace: { id: "p1", name: "Lakeside Tap House" },
    });
    assert.equal(button("Clear"), undefined);
    await press(button("Where: Lakeside Tap House"));
    await press(button("Remove Lakeside Tap House"));
    await press(button("Not at a place"));
    assert.equal(button("Not at a place"), undefined);
    await press(button("Check in"));
    assert.doesNotMatch(logged()[0] ?? "", /placeId/);
  });
});

describe("a drink the catalog lacks (C10)", () => {
  const news = () =>
    sent
      .filter((body) => body.includes("CheckInNewDrink"))
      .map((body) => JSON.parse(body).variables.input);
  const NEW = () => ({ draftId: item, name: "New", itemType: "BEER" as const });

  test("one tap makes it: no item, the photo and the place with it", async () => {
    const saved: unknown[] = [];
    await sheet({
      subject: {
        ...NEW(),
        details: { fields: { name: "New" }, confirmedFields: ["name"] },
      },
      head: { line: "New to the catalog" },
      startPhoto: START,
      defaultPlace: { id: "p1", name: "Bar" },
      onSaved: (entry) => saved.push(entry),
    });
    await press(button("Check in"));
    const [input] = news();
    assert.equal(input.draftId, item);
    assert.equal(input.itemType, "BEER");
    assert.deepEqual(input.fields, { name: "New" });
    assert.deepEqual(input.log, { placeId: "p1", photoFileId: "file-1" });
    assert.notEqual(input.batchId, input.checkInId);
    assert.deepEqual(saved, [
      {
        entryId: input.checkInId,
        drinkerCount: 1,
        kind: "new",
        score: null,
        batchId: input.batchId,
        placeId: "p1",
      },
    ]);
  });

  test("sent again, in a second opening too, it is the one check-in", async () => {
    lost = 2;
    await sheet({ subject: NEW(), head: {} });
    await press(button("Check in"));
    assert.match(
      document.body.textContent ?? "",
      /Couldn’t check in. Try again./,
    );
    await press(button("Try again"));
    await render(null);
    await sheet({ subject: NEW(), head: {} });
    await press(button("Check in"));
    const tries = news();
    assert.equal(tries.length, 3);
    for (const input of tries) {
      assert.equal(input.batchId, tries[0].batchId);
      assert.equal(input.checkInId, tries[0].checkInId);
    }
    // Checked in: the next of the same draft (after Undo) is another.
    await render(null);
    await sheet({ subject: NEW(), head: {} });
    await press(button("Check in"));
    assert.notEqual(news()[3].batchId, tries[0].batchId);
    assert.notEqual(news()[3].checkInId, tries[0].checkInId);
  });

  test("what was typed after a lost answer is saved over it", async () => {
    lost = 1;
    await sheet({ subject: NEW(), head: {}, startPhoto: START });
    await press(button("Check in"));
    await press(button("Photo: 1 photo"));
    await press(button("Remove photo"));
    await press(button("Try again"));
    const update = sent.find((body) => body.includes("UpdateDrinkLog"));
    assert.deepEqual(JSON.parse(update ?? "{}").variables, {
      id: news()[0].checkInId,
      input: { photoFileId: null },
    });
  });

  test("When set back to Now after a lost answer is saved as now", async () => {
    lost = 1;
    await sheet({ subject: NEW(), head: {} });
    await press(button("Earlier…"));
    await press(button("Check in"));
    assert.ok(news()[0].log.drankAt);
    await press(button("Now"));
    const before = Date.now();
    await press(button("Try again"));
    const update = sent.find((body) => body.includes("UpdateDrinkLog"));
    const { input } = JSON.parse(update ?? "{}").variables;
    assert.deepEqual(Object.keys(input), ["drankAt"]);
    assert.ok(Date.parse(input.drankAt) >= before);
  });

  test("a change whose own answer was lost is saved over too", async () => {
    lost = 1;
    lostUpdates = 1;
    await sheet({ subject: NEW(), head: {}, startPhoto: START });
    await press(button("Check in"));
    await press(button("Earlier…"));
    await press(button("Try again"));
    await press(button("Now"));
    await press(button("Try again"));
    const updates = sent.filter((body) => body.includes("UpdateDrinkLog"));
    assert.equal(updates.length, 2);
    assert.ok(JSON.parse(updates[1]).variables.input.drankAt);
  });

  test("one that needs details says so, and the next try is a new one", async () => {
    made = 0;
    await sheet({ subject: NEW(), head: {} });
    await press(button("Check in"));
    assert.match(document.body.textContent ?? "", /needs more details/);
    await press(button("Try again"));
    assert.notEqual(news()[0].batchId, news()[1].batchId);
  });
});
