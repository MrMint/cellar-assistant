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
  const logs = /LogDrink\(/.test(sent.at(-1) ?? "")
    ? (JSON.parse(sent.at(-1) ?? "{}") as { variables: Logged }).variables
    : null;
  if (logs !== null) {
    const lose = lostLogs.shift();
    if (refuse) {
      const error = { __typename: "ValidationError", code: "VALIDATION" };
      const logDrink = { ...error, reason: null, retryAt: null, message: "No" };
      return new Response(JSON.stringify({ data: { logDrink } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    // As the server has it: an id it knows answers the first row.
    if (lose !== "before" && !rows.has(logs.id)) rows.set(logs.id, logs.input);
    if (lose !== undefined) throw new TypeError("Failed to fetch");
  }
  const body = sent.at(-1) ?? "";
  if (/query ItemDrinkLog\(/.test(body)) {
    await reads;
    if (unread) throw new TypeError("Failed to fetch");
    return new Response(
      JSON.stringify({
        data: {
          item: {
            __typename: "QueryItemSuccess",
            data: {
              __typename: "Wine",
              id: "made",
              checkIns: {
                totalCount: rows.size,
                pageInfo: { hasNextPage: false, endCursor: null },
                edges: [...rows.keys()].map((id) => ({
                  node: loggedRow(id).entry,
                })),
              },
            },
          },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }
  const data =
    logs !== null
      ? { logDrink: loggedRow(logs.id) }
      : /query DraftItem\(/.test(body)
        ? {
            itemOnboarding: {
              __typename: "ItemOnboarding",
              id: "draft",
              status: rows.size > 0 ? "CONFIRMED" : "NEEDS_DETAILS",
              reopenCount: 0,
              itemType: "BEER",
              itemId: rows.size > 0 ? "made" : null,
            },
          }
        : /CheckInNewDrink/.test(sent.at(-1) ?? "")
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
type Logged = { id: string; input: Record<string, unknown> };
/** The check-ins of drinks the catalog has, as the server stores them. */
const rows = new Map<string, Logged["input"]>();
/** What becomes of each next one: lost on its way, or its answer. */
let lostLogs: ("before" | "answer")[] = [];
let refuse = false;
/** What a read of the check-ins waits for, and whether it fails. */
let reads: Promise<void> | undefined;
let unread = false;
const loggedRow = (id: string) => {
  const row = rows.get(id) ?? {};
  return {
    __typename: "LoggedDrinkPayload",
    drinkerCount: 1,
    entryIds: [id],
    entry: {
      __typename: "ItemCheckIn",
      id,
      score: row.score ?? null,
      note: row.note ?? null,
      tags: row.tags ?? [],
      place:
        row.placeId === undefined
          ? null
          : { __typename: "Place", id: row.placeId, name: "Bar" },
      photo:
        row.photoFileId === undefined
          ? null
          : { __typename: "File", id: row.photoFileId, url: "u" },
      createdAt: row.drankAt ?? "2026-12-22T00:00:00.000Z",
      companionIds: row.companionIds ?? [],
    },
  };
};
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
  draftsToFinish: 0,
  stayedDraftCellars: { edges: [] },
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
  rows.clear();
  lostLogs = [];
  refuse = false;
  reads = undefined;
  unread = false;
  window.sessionStorage.clear();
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
    assert.equal(button("Clear all"), undefined);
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
    assert.equal(button("Clear all"), undefined);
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
    assert.equal(button("Clear all"), undefined);
    await press(button("Where: Lakeside Tap House"));
    await press(button("Remove Lakeside Tap House"));
    await press(button("Not at a place"));
    assert.equal(button("Not at a place"), undefined);
    await press(button("Check in"));
    assert.doesNotMatch(logged()[0] ?? "", /placeId/);
  });
});

describe("a place given without a head, as a menu line does (R-547)", () => {
  const at = { defaultPlace: { id: "p1", name: "Bar" } };
  test("Clear all goes back to it, and is Undo then", async () => {
    await sheet(at);
    assert.equal(button("Clear all"), undefined);
    await press(button("Earlier…"));
    await press(button("Clear all"));
    assert.equal(button("Clear all"), undefined);
    assert.ok(button("Where: Bar"));
    await press(button("Undo"));
    assert.ok(button("Clear all"));
    assert.equal(button("Undo"), undefined);
  });

  test("taken off, Clear all brings it back", async () => {
    await sheet(at);
    await press(button("Where: Bar"));
    await press(button("Remove Bar"));
    await press(button("Clear all"));
    assert.ok(button("Where: Bar"));
    await press(button("Undo"));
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

  for (const read of ["known", "not known yet", "closed before it was"]) {
    test(`R-560: Clear all with the drink ${read}: the next goes on it`, async () => {
      lost = 1;
      await sheet({ subject: NEW(), head: {} });
      await press(button("Check in"));
      const [first] = news();
      await render(null);
      // Its answer was lost, but it was saved: the drink is made.
      rows.set(first.checkInId, first.log);
      unread = read !== "known";
      const lostNow: unknown[] = [];
      const onLost = (send: unknown) => lostNow.push(send);
      await sheet({ subject: NEW(), head: {}, onLost });
      await press(button("Earlier…"));
      await press(button("Clear all"));
      if (read.startsWith("closed")) {
        await sheet({ subject: NEW(), head: {}, onLost, open: false });
        assert.deepEqual(lostNow, [], "Clear all dropped it");
        await sheet({ subject: NEW(), head: {}, onLost });
      }
      await press(button("Check in"));
      assert.equal(news().length, 1, "never the finished draft again");
      const [another] = logged().map((body) => JSON.parse(body).variables);
      assert.deepEqual(another.input.item, { id: "made", type: "BEER" });
      assert.notEqual(another.id, first.checkInId);
      assert.equal(rows.size, 2);
    });
  }

  test("R-560: Clear all after a try that never landed makes the drink", async () => {
    lost = 1;
    await sheet({ subject: NEW(), head: {} });
    await press(button("Check in"));
    await press(button("Earlier…"));
    await press(button("Clear all"));
    await press(button("Check in"));
    assert.equal(news().length, 2);
    assert.notEqual(news()[0].checkInId, news()[1].checkInId);
    assert.equal(logged().length, 0);
  });
});

describe("R-373: a drink the catalog has, after a lost answer", () => {
  const ids = () => logged().map((body) => JSON.parse(body).variables.id);
  const updates = () =>
    sent
      .filter((body) => body.includes("UpdateDrinkLog"))
      .map((body) => JSON.parse(body).variables);
  const fromAdd = { head: {}, keepAs: "photo-1" };

  test("Cancel, reopening and a reload: still the one check-in", async () => {
    lostLogs = ["answer", "before"];
    await sheet({ ...fromAdd });
    await press(button("Check in"));
    await sheet({ ...fromAdd, open: false });
    unread = true;
    await sheet({ ...fromAdd });
    await press(button("Check in"));
    await render(null);
    await sheet({ ...fromAdd });
    await press(button("Check in"));
    assert.equal(ids().length, 3);
    assert.equal(rows.size, 1);
    assert.equal(updates().length, 0, "nothing was changed");
    // Known to have landed: the next one is another.
    await render(null);
    await sheet({ ...fromAdd });
    await press(button("Check in"));
    assert.equal(rows.size, 2);
  });

  test("what was changed since is saved over it", async () => {
    lostLogs = ["answer"];
    const saved: unknown[] = [];
    await sheet({
      ...fromAdd,
      startPhoto: START,
      onSaved: (entry) => saved.push(entry),
    });
    await press(button("Check in"));
    await press(button("Photo: 1 photo"));
    await press(button("Remove photo"));
    lostUpdates = 1;
    await press(button("Try again"));
    assert.deepEqual(saved, [], "not saved, not said");
    await press(button("Try again"));
    assert.deepEqual(updates().at(-1), {
      id: ids()[0],
      input: { photoFileId: null },
    });
    assert.equal(saved.length, 1);
  });

  test("another photo of the same drink is another check-in", async () => {
    lostLogs = ["answer"];
    await sheet({ ...fromAdd });
    await press(button("Check in"));
    await render(null);
    await sheet({ ...fromAdd, keepAs: "photo-2" });
    await press(button("Check in"));
    assert.equal(rows.size, 2);
  });

  test("on an item's page too, for an hour: later it is another glass", async () => {
    lostLogs = ["answer"];
    await sheet();
    await press(button("Check in"));
    await render(null);
    unread = true;
    await sheet();
    lostLogs = ["answer"];
    await press(button("Check in"));
    assert.equal(rows.size, 1);
    await render(null);
    const realNow = Date.now;
    Date.now = () => realNow() + 61 * 60 * 1000;
    try {
      await sheet();
      await press(button("Check in"));
    } finally {
      Date.now = realNow;
    }
    assert.equal(rows.size, 2);
  });

  test("refused, it is known not to have landed", async () => {
    refuse = true;
    await sheet({ ...fromAdd });
    await press(button("Check in"));
    refuse = false;
    await render(null);
    await sheet({ ...fromAdd });
    await press(button("Check in"));
    assert.notEqual(ids()[0], ids()[1]);
  });
});

describe("R-386: opened again after a lost answer", () => {
  const ids = () => logged().map((body) => JSON.parse(body).variables.id);
  const said = () =>
    /.* · Already checked in\. This adds another\./.exec(
      document.body.textContent ?? "",
    )?.[0];
  const lose = async (how: "before" | "answer", props: Partial<Props> = {}) => {
    lostLogs = [how];
    await sheet(props);
    await press(button("Check in"));
    await render(null);
  };

  test("saved: it says when, and a press is another glass", async () => {
    for (const props of [{}, { head: {}, keepAs: "photo-1" }]) {
      rows.clear();
      sent.length = 0;
      await lose("answer", props);
      await sheet(props);
      assert.match(said() ?? "", /\d\d:\d\d/);
      // Not known again, it is still known from before.
      await render(null);
      unread = true;
      await sheet(props);
      assert.ok(said());
      await press(button("Check in"));
      assert.equal(rows.size, 2);
      assert.equal(sent.filter((b) => b.includes("UpdateDrinkLog")).length, 0);
      await render(null);
      await sheet(props);
      assert.equal(said(), undefined);
      await render(null);
      unread = false;
    }
  });

  test("another glass whose answer is lost too is sent once", async () => {
    await lose("answer");
    await lose("answer");
    assert.equal(rows.size, 2);
    unread = true;
    await sheet();
    await press(button("Check in"));
    assert.equal(rows.size, 2);
    assert.equal(ids()[1], ids()[2]);
  });

  test("not saved: a press sends the same one", async () => {
    await lose("before");
    await sheet();
    assert.equal(said(), undefined);
    await press(button("Check in"));
    assert.equal(ids()[0], ids()[1]);
  });

  test("a press before the answer sends the same one", async () => {
    await lose("answer");
    let answer = () => {};
    reads = new Promise((resolve) => {
      answer = resolve;
    });
    lostLogs = ["answer"];
    await sheet();
    await press(button("Check in"));
    assert.equal(ids()[0], ids()[1]);
    await act(async () => {
      answer();
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(said(), undefined);
    await press(button("Check in"));
    assert.equal(rows.size, 1);
  });

  test("Clear drops it", async () => {
    unread = true;
    await lose("answer", { startPhoto: START });
    await sheet({ startPhoto: START });
    await press(button("Earlier…"));
    await press(button("Clear all"));
    await press(button("Check in"));
    assert.notEqual(ids()[0], ids()[1]);
    assert.equal(rows.size, 2);
  });

  test("Undo after Clear all brings its id back: one check-in (R-507)", async () => {
    unread = true;
    await lose("answer");
    await sheet();
    await press(button("Earlier…"));
    await press(button("Clear all"));
    await press(button("Undo"));
    await press(button("Check in"));
    assert.equal(ids()[0], ids()[1]);
    assert.equal(rows.size, 1);
  });

  test("R-548: Undo after Clear all of one that was saved: a press is another", async () => {
    for (const props of [{}, { head: {}, keepAs: "photo-1" }]) {
      rows.clear();
      sent.length = 0;
      lostLogs = ["answer"];
      await sheet(props);
      await press(button("Earlier…"));
      await press(button("Check in"));
      await press(button("Clear all"));
      await press(button("Undo"));
      assert.ok(said());
      await press(button("Check in"));
      assert.equal(rows.size, 2);
      assert.notEqual(ids()[0], ids()[1]);
      await render(null);
    }
  });

  test("R-548: one that didn't land is sent again as itself", async () => {
    lostLogs = ["before"];
    await sheet();
    await press(button("Earlier…"));
    await press(button("Check in"));
    await press(button("Clear all"));
    await press(button("Undo"));
    assert.equal(said(), undefined);
    await press(button("Check in"));
    assert.equal(ids()[0], ids()[1]);
    assert.equal(rows.size, 1);
  });

  test("Clear after a try in this opening drops that too", async () => {
    lostLogs = ["answer"];
    await sheet();
    await press(button("Earlier…"));
    await press(button("Check in"));
    await press(button("Clear all"));
    await press(button("Check in"));
    assert.equal(rows.size, 2);
  });

  test("deleted since, it is not said and not sent again", async () => {
    await lose("answer");
    await sheet();
    await render(null);
    const [first] = ids();
    rows.clear();
    await sheet();
    assert.equal(said(), undefined);
    await press(button("Check in"));
    assert.notEqual(ids()[1], first);
  });

  test("a new drink's: the next is another of the drink it made", async () => {
    const props = {
      subject: { draftId: item, name: "New", itemType: "BEER" as const },
      head: {},
    };
    lost = 1;
    await sheet(props);
    await press(button("Check in"));
    const first = sent.find((body) => body.includes("CheckInNewDrink"));
    rows.set(JSON.parse(first ?? "{}").variables.input.checkInId, {});
    await render(null);
    const saved: unknown[] = [];
    await sheet({ ...props, onSaved: (entry) => saved.push(entry) });
    assert.ok(said());
    lostLogs = ["answer"];
    await press(button("Check in"));
    await press(button("Try again"));
    assert.equal(rows.size, 2);
    assert.deepEqual(JSON.parse(logged()[0] ?? "{}").variables.input.item, {
      type: "BEER",
      id: "made",
    });
    assert.deepEqual((saved[0] as { drink?: unknown }).drink, {
      id: "made",
      type: "BEER",
    });
  });
});

describe("R-387: what was edited elsewhere meanwhile", () => {
  const patches = () =>
    sent
      .filter((body) => body.includes("UpdateDrinkLog"))
      .map((body) => JSON.parse(body).variables.input);
  const edit = (change: Record<string, unknown>) => {
    for (const [id, row] of rows) rows.set(id, { ...row, ...change });
  };

  test("stays when nothing was changed here", async () => {
    lostLogs = ["answer"];
    await sheet();
    await press(button("Check in"));
    edit({ note: "Cherry", score: 4.5, placeId: "p9" });
    await press(button("Check in"));
    assert.deepEqual(patches(), []);
  });

  test("stays beside what was changed here", async () => {
    lostLogs = ["answer"];
    await sheet({ startPhoto: START });
    await press(button("Check in"));
    edit({ note: "Cherry", score: 4.5 });
    await press(button("Photo: 1 photo"));
    await press(button("Remove photo"));
    await press(button("Check in"));
    assert.deepEqual(patches(), [{ photoFileId: null }]);
  });
});

describe("R-374: when it was", () => {
  const TAKEN = "2026-12-12T20:00:00.000Z";
  const input = () => JSON.parse(logged()[0] ?? "{}").variables.input;

  test("starts at the photo's time, which can be set to now", async () => {
    await sheet({ head: {}, defaultWhen: TAKEN });
    assert.equal(button("Clear all"), undefined);
    await press(button("Check in"));
    assert.equal(input().drankAt, TAKEN);
    sent.length = 0;
    await render(null);
    await sheet({ head: {}, defaultWhen: TAKEN });
    const when = [...document.querySelectorAll("button")].find((el) =>
      el.getAttribute("aria-label")?.startsWith("When:"),
    );
    if (button("Now") === undefined) await press(when);
    await press(button("Now"));
    await press(button("Check in"));
    assert.equal(input().drankAt, undefined);
  });
});

describe("R-376: its draft is still being saved", () => {
  test("it says so, can be left, and sends what is typed by then", async () => {
    let done = () => {};
    const ready = new Promise<void>((resolve) => {
      done = resolve;
    });
    const props = { head: {}, startPhoto: START, ready };
    await sheet(props);
    await press(button("Check in"));
    assert.equal(logged().length, 0);
    assert.equal(button("Checking in")?.getAttribute("aria-busy"), "true");
    assert.equal(
      (button("Cancel") as HTMLButtonElement | undefined)?.disabled,
      false,
    );
    await press(button("Photo: 1 photo"));
    await press(button("Remove photo"));
    await act(async () => done());
    assert.equal(logged().length, 1);
    assert.doesNotMatch(logged()[0] ?? "", /file-1/);
  });

  test("left meanwhile, it isn't sent", async () => {
    let done = () => {};
    const ready = new Promise<void>((resolve) => {
      done = resolve;
    });
    await sheet({ head: {}, ready });
    await press(button("Check in"));
    await sheet({ head: {}, ready, open: false });
    await act(async () => done());
    assert.equal(logged().length, 0);
  });
});
