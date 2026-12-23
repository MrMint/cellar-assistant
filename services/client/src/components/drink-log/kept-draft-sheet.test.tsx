/**
 * Check in's kept draft is one person's (R-23), is kept once the session
 * answers, and goes when it is sent, whatever the session read says (R-25).
 * The real sheet over a stubbed `fetch`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/wines/w1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, back: () => {} }),
  usePathname: () => "/wines/w1",
  useSearchParams: () => new URLSearchParams(),
}));
const viewer = { id: "a" as string | null };
const realAuth = { ...(await import("@/lib/api/auth-client")) };
mock.module("@/lib/api/auth-client", () => ({
  ...realAuth,
  useSession: () => ({
    session: viewer.id === null ? null : { user: { id: viewer.id } },
    status: "ready",
  }),
}));
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

const LOGGED = {
  __typename: "LoggedDrinkPayload",
  drinkerCount: 1,
  entryIds: ["l1"],
  entry: { __typename: "ItemCheckIn", id: "l1" },
};
let logged: object = LOGGED;
/** What the check-ins sent said. */
const sent: { note?: string | null; photoFileId?: string | null }[] = [];
/** What the edits sent said. */
const updates: { id: string; input: Record<string, unknown> }[] = [];
/** The photo on its way up: `land` ends it, with a refusal if it has one. */
let land: (refusal?: Error) => void = () => {};
/** Stops that upload. */
let upload: AbortSignal | undefined;
/** The check-ins the server has; null: as the edit opened with them. */
let onServer: object[] | null = null;
let openedWith: object = {};
/** How a read of them goes wrong, if it does. */
let readFails: "answer" | "offline" | "hangs" | null = null;
const realFiles = { ...(await import("@/lib/api/files")) };
mock.module("@/lib/api/files", () => ({
  ...realFiles,
  uploadFile: (
    _client: unknown,
    _file: unknown,
    _kind: unknown,
    options: { signal?: AbortSignal },
  ) =>
    new Promise<string>((resolve, reject) => {
      upload = options.signal;
      land = (refusal) =>
        refusal === undefined ? resolve("photo-1") : reject(refusal);
    }),
}));
/** Runs while the check-in is on its way. */
let meanwhile: () => Promise<void> = async () => {};
/** How long the server takes over a read, and how many were asked for. */
let readTakes = 0;
let readsAsked = 0;
/** The server writes an edit down, and its answer is lost on the way. */
let answerLost = false;
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const body = String(init?.body ?? "");
  const isLog = body.includes("mutation LogDrink");
  if (body.includes("mutation UpdateDrinkLog")) {
    updates.push(JSON.parse(body).variables);
    if (answerLost) {
      onServer = (onServer ?? []).map((each) => ({
        ...each,
        ...updates.at(-1)?.input,
      }));
      throw new TypeError("Failed to fetch");
    }
    return new Response(
      JSON.stringify({
        data: { updateDrinkLog: { __typename: "ItemCheckIn", id: "e1" } },
      }),
      { headers: { "content-type": "application/json" } },
    );
  }
  if (body.includes("query ItemDrinkLog")) {
    readsAsked += 1;
    if (readTakes > 0) {
      await new Promise((resolve) => setTimeout(resolve, readTakes));
    }
  }
  if (body.includes("query ItemDrinkLog") && readFails !== null) {
    if (readFails === "offline") throw new TypeError("Failed to fetch");
    if (readFails === "hangs") await new Promise(() => {});
    return new Response("{}", { status: 500 });
  }
  if (body.includes("query ItemDrinkLog")) {
    const all = onServer ?? [entry(openedWith)];
    const { first, after } = JSON.parse(body).variables;
    const from = Number(after ?? 0);
    const nodes = all.slice(from, from + first);
    return new Response(
      JSON.stringify({
        data: {
          item: {
            __typename: "QueryItemSuccess",
            data: {
              __typename: "Wine",
              id: "w1",
              checkIns: {
                totalCount: all.length,
                pageInfo: {
                  hasNextPage: from + first < all.length,
                  endCursor: String(from + first),
                },
                edges: nodes.map((node) => ({ node })),
              },
            },
          },
        },
      }),
      { headers: { "content-type": "application/json" } },
    );
  }
  if (isLog) {
    sent.push(JSON.parse(String(init?.body)).variables.input);
    await meanwhile();
  }
  return new Response(
    JSON.stringify({ data: isLog ? { logDrink: logged } : {} }),
    { headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

const { act, Activity } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { forgetKeptDrafts } = await import("@/lib/drafts/use-kept-draft");
const { LogDrinkSheet } = await import("./LogDrinkSheet");
const { keepDraft, readKeptDraft } = await import("./kept-draft");
const { EMPTY_DRAFT } = await import("./log-draft");
type Mode = import("./LogDrinkSheet").LogDrinkMode;

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  preferGetMethod: false,
});
let root: ReturnType<typeof createRoot>;
let saved = 0;
const opens: boolean[] = [];

const render = async (
  open: boolean,
  visible = true,
  { itemId = "w1", mode }: { itemId?: string; mode?: Mode } = {},
) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <Activity mode={visible ? "visible" : "hidden"}>
          <LogDrinkSheet
            open={open}
            onOpenChange={(next) => opens.push(next)}
            subject={{ itemType: "WINE", itemId, itemName: "Barolo" }}
            mode={mode}
            onSaved={() => {
              saved += 1;
            }}
          />
        </Activity>
      </Provider>,
    ),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
};
const note = () => {
  const field = document.querySelector("textarea");
  assert.ok(field, "no note");
  return field;
};
const write = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(note()),
      "value",
    )?.set?.call(note(), text);
    note().dispatchEvent(new Event("input", { bubbles: true }));
  });
const send = () =>
  act(async () => {
    const button = [...document.querySelectorAll("button")].findLast(
      (each) => each.textContent?.trim() === "Check in",
    );
    assert.ok(button, "no Check in");
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 60));
  });

beforeEach(() => {
  forgetKeptDrafts();
  viewer.id = "a";
  logged = LOGGED;
  meanwhile = async () => {};
  saved = 0;
  sent.length = 0;
  updates.length = 0;
  opens.length = 0;
  onServer = null;
  readFails = null;
  readTakes = 0;
  readsAsked = 0;
  answerLost = false;
  sessionStorage.clear();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

test("R-23: the next person on a page kept hidden never gets the last one's note", async () => {
  await render(true);
  await write("A's note");
  await render(false);
  await render(false, false);
  forgetKeptDrafts();
  viewer.id = null;
  await render(false, false);
  await render(true);
  assert.equal(note().value, "", "signed out, it is nobody's to read");
  await render(false, false);
  viewer.id = "b";
  await render(false, false);
  await render(true);
  assert.equal(note().value, "");
  await write("B's note");
  assert.equal(readKeptDraft("b", "w1")?.note, "B's note");
});

test("R-23: somebody else signing in over an open sheet gets an untouched one", async () => {
  await render(true);
  await write("A's note");
  viewer.id = null;
  await render(true);
  assert.equal(note().value, "A's note", "a lapsed session keeps it");
  viewer.id = "b";
  await render(true);
  assert.equal(note().value, "");
  assert.equal(readKeptDraft("b", "w1"), null);
  assert.equal(readKeptDraft("a", "w1")?.note, "A's note");
});

test("R-25: a check-in sent while the session read fails is not a draft again", async () => {
  await render(true);
  await write("Sent once");
  viewer.id = null;
  await render(true);
  await send();
  assert.equal(saved, 1);
  assert.equal(readKeptDraft("a", "w1"), null);
  viewer.id = "a";
  await render(false);
  await render(true);
  assert.equal(note().value, "");
});

test("a refused check-in keeps its draft", async () => {
  logged = {
    __typename: "ForbiddenError",
    code: "FORBIDDEN",
    message: "That bottle isn't in a cellar of yours.",
  };
  await render(true);
  await write("Try again");
  await send();
  assert.equal(saved, 0);
  assert.deepEqual(opens, []);
  assert.equal(note().value, "Try again");
  assert.equal(readKeptDraft("a", "w1")?.note, "Try again");
});

test("what is written before the session answers is kept, and goes when sent", async () => {
  viewer.id = null;
  await render(true);
  await write("Early");
  viewer.id = "a";
  await render(true);
  assert.equal(readKeptDraft("a", "w1")?.note, "Early");
  await render(false);

  // Untouched, the sheet opens on the draft once it knows whose.
  await act(async () => root.unmount());
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  viewer.id = null;
  await render(true);
  assert.equal(note().value, "");
  viewer.id = "a";
  await render(true);
  assert.equal(note().value, "Early");

  // Sent before the session answered, landing after it.
  await act(async () => root.unmount());
  sessionStorage.clear();
  root = createRoot(host);
  viewer.id = null;
  await render(true);
  await write("On its way");
  let land = () => {};
  meanwhile = () =>
    new Promise((resolve) => {
      land = resolve;
    });
  await send();
  viewer.id = "a";
  await render(true);
  assert.equal(readKeptDraft("a", "w1")?.note, "On its way");
  await act(async () => {
    land();
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
  assert.equal(saved, 1);
  assert.equal(readKeptDraft("a", "w1"), null);
});

test("R-43: a note written before the session answers goes over the kept draft", async () => {
  keepDraft("a", "w1", {
    ...EMPTY_DRAFT,
    note: "Older",
    score: 4,
    tags: ["cherry"],
  });
  viewer.id = null;
  await render(true);
  await write("E");
  viewer.id = "a";
  await render(true);
  assert.equal(note().value, "E");
  const kept = readKeptDraft("a", "w1");
  assert.equal(kept?.note, "E");
  assert.equal(kept?.score, 4);
  assert.deepEqual(kept?.tags, ["cherry"]);
  await send();
  assert.equal(sent.at(-1)?.note, "E");
});

const button = (label: string) => {
  const found = [...document.querySelectorAll("button")].findLast(
    (each) =>
      each.textContent?.trim() === label ||
      each.getAttribute("aria-label") === label,
  );
  assert.ok(found, `no ${label}`);
  return found;
};
const pick = async () => {
  await act(async () => button("Photo").click());
  const input = document.querySelector<HTMLInputElement>("input[type=file]");
  assert.ok(input, "no file input");
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new File(["x"], "glass.jpg", { type: "image/jpeg" })],
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
};
const end = (refusal?: Error) =>
  act(async () => {
    land(refusal);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

test("R-40: what is written while the photo uploads stays, and is kept", async () => {
  await render(true);
  await pick();
  await write("Cherry and smoke");
  // A look at another picker does not lose the upload.
  await act(async () => button("When: Now").click());
  await end();
  assert.equal(note().value, "Cherry and smoke");
  assert.equal(readKeptDraft("a", "w1")?.note, "Cherry and smoke");
  await send();
  assert.equal(sent[0]?.note, "Cherry and smoke");
  assert.equal(sent[0]?.photoFileId, "photo-1");
});

test("R-42: Check in waits for the photo and says so; a failed one lets it go", async () => {
  await render(true);
  await write("With a photo");
  await pick();
  assert.equal(button("Adding photo").disabled, true);
  await act(async () => button("Adding photo").click());
  assert.deepEqual(sent, []);
  await end(new Error("That photo is too big."));
  assert.match(document.body.textContent ?? "", /too big/);
  await send();
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.note, "With a photo");
  assert.equal(readKeptDraft("a", "w1"), null);
});

test("R-42: a photo that lands after Clear all changes nothing", async () => {
  await render(true);
  await write("First");
  await pick();
  await act(async () => button("Clear all").click());
  assert.equal(button("Check in").disabled, false);
  await end();
  assert.equal(note().value, "");
  assert.equal(readKeptDraft("a", "w1"), null);
  assert.ok(button("Photo"));
});

test("R-507: Undo brings back all that Clear all took, once", async () => {
  for (const landed of [true, false]) {
    await render(true);
    await write("Cherry");
    await act(async () =>
      document.querySelector<HTMLInputElement>('input[value="4"]')?.click(),
    );
    await pick();
    if (landed) await end();
    await act(async () => button("Clear all").click());
    assert.equal(note().value, "");
    assert.equal(document.querySelector("input:checked"), null);
    if (!landed) await end();
    assert.equal(picture(), null);
    assert.equal(readKeptDraft("a", "w1"), null);
    await act(async () => button("Undo").click());
    assert.equal(note().value, "Cherry");
    assert.equal(
      document.querySelector<HTMLInputElement>("input:checked")?.value,
      "4",
    );
    assert.ok(picture(), "no photo");
    assert.equal(readKeptDraft("a", "w1")?.note, "Cherry");
    await send();
    assert.equal(sent.at(-1)?.note, "Cherry");
    assert.equal(sent.at(-1)?.photoFileId, "photo-1");
    await render(false);
  }
});

test("R-507: what is written after Clear all is not undone, and closing ends the offer", async () => {
  await render(true);
  await write("First");
  await act(async () => button("Clear all").click());
  await write("Second");
  assert.throws(() => button("Undo"));
  await act(async () => button("Clear all").click());
  await act(async () => button("Undo").click());
  assert.equal(note().value, "Second");
  await act(async () => button("Clear all").click());
  await render(false);
  await render(true);
  assert.equal(note().value, "");
  assert.throws(() => button("Undo"));
});

test("R-507: the next person is not offered the last one's", async () => {
  await render(true);
  await write("A's note");
  await act(async () => button("Clear all").click());
  viewer.id = "b";
  await render(true);
  assert.throws(() => button("Undo"));
});

const picture = () =>
  document.querySelector<HTMLImageElement>('img[alt="What you drank"]');

test("R-86: a photo goes on uploading while the sheet is closed, and is there on return", async () => {
  await render(true);
  await write("First");
  await pick();
  await render(false);
  await render(true);
  assert.equal(button("Adding photo").disabled, true, "still on its way");
  await render(false);
  await end();
  await render(true);
  assert.equal(note().value, "First");
  assert.ok(picture(), "the photo is not shown");
  await send();
  assert.equal(sent[0]?.photoFileId, "photo-1");
  await render(false);
  await render(true);
  assert.equal(picture(), null, "sent: it is not on the next one");
});

test("R-86: a photo that failed while the sheet was closed says so, once", async () => {
  await render(true);
  await write("First");
  await pick();
  await render(false);
  await end(new Error("The photo wasn’t added."));
  await render(true);
  assert.match(document.body.textContent ?? "", /The photo wasn’t added/);
  await render(false);
  await render(true);
  assert.doesNotMatch(document.body.textContent ?? "", /The photo wasn’t/);
  await send();
  assert.equal(sent[0]?.photoFileId ?? null, null);
});

test("R-86: a photo comes back on its own drink only", async () => {
  await render(true);
  await pick();
  await render(false);
  await end();
  await render(true, true, { itemId: "w2" });
  assert.equal(picture(), null);
  await send();
  assert.equal(sent[0]?.photoFileId ?? null, null);
});

test("R-86: the next person never gets the last one's photo", async () => {
  await render(true);
  await pick();
  await render(false);
  viewer.id = "b";
  await render(true);
  await end();
  assert.equal(picture(), null);
  await send();
  assert.equal(sent[0]?.photoFileId ?? null, null);
});

test("R-86: a photo that lands after signing out is not kept for anybody", async () => {
  await render(true);
  await pick();
  await render(false);
  forgetKeptDrafts();
  await end();
  await render(true);
  assert.equal(picture(), null);
});

test("R-87: a kept photo can be removed, and is then not sent", async () => {
  await render(true);
  await write("First");
  await pick();
  await end();
  await render(false);
  await render(true);
  assert.ok(picture(), "the kept photo is not shown");
  await act(async () => button("Remove photo").click());
  assert.equal(picture(), null);
  await send();
  assert.equal(sent[0]?.note, "First");
  assert.equal(sent[0]?.photoFileId ?? null, null);
});

const editing = (over: Partial<typeof EMPTY_DRAFT> = {}, entryId = "e1") => {
  openedWith = { ...over, id: entryId };
  return {
    mode: {
      kind: "edit",
      entryId,
      initial: {
        ...EMPTY_DRAFT,
        note: "Saved",
        drankAt: "2026-10-01T18:00:00.000Z",
        ...over,
      },
    } satisfies Mode,
  };
};
const saveEdit = () =>
  act(async () => {
    button("Save").click();
    await new Promise((resolve) => setTimeout(resolve, 60));
  });

test("R-89: an unsaved edit is there on return, and goes once saved", async () => {
  await render(true, true, editing());
  await write("Better");
  await render(false, true, editing());
  await render(true, true, editing());
  assert.equal(note().value, "Better");
  assert.match(document.body.textContent ?? "", /Your draft/);
  await saveEdit();
  assert.deepEqual(updates, [{ id: "e1", input: { note: "Better" } }]);
  await render(false, true, editing());
  await render(true, true, editing());
  assert.equal(note().value, "Saved");
});

test("R-89: Discard brings the saved check-in back", async () => {
  await render(true, true, editing());
  await write("Better");
  // R-536: beside Cancel, so it never pushes the stars down.
  assert.ok(button("Discard").parentElement === button("Cancel").parentElement);
  await act(async () => button("Discard").click());
  assert.equal(note().value, "Saved");
  await render(false, true, editing());
  await render(true, true, editing());
  assert.equal(note().value, "Saved");
});

test("R-89: a check-in saved again since shows as saved, and the draft can be taken", async () => {
  await render(true, true, editing());
  await write("Better");
  await render(false, true, editing());
  const now = editing({ note: "From my phone", score: 4 });
  await render(true, true, now);
  assert.equal(note().value, "From my phone");
  await act(async () => button("Use my draft").click());
  assert.equal(note().value, "Better");
  await saveEdit();
  // The score saved meanwhile is not taken back.
  assert.deepEqual(updates, [{ id: "e1", input: { note: "Better" } }]);
});

test("R-89: a draft from before the check-in changed can be thrown away", async () => {
  await render(true, true, editing());
  await write("Better");
  await render(false, true, editing());
  const now = editing({ note: "From my phone" });
  await render(true, true, now);
  await act(async () => button("Discard my draft").click());
  assert.equal(note().value, "From my phone");
  await render(false, true, now);
  await render(true, true, now);
  assert.equal(note().value, "From my phone");
  assert.doesNotMatch(document.body.textContent ?? "", /Use my draft/);
  assert.equal(updates.length, 0);
});

test("R-89: an edit is its writer's, on its own check-in", async () => {
  await render(true, true, editing());
  await write("Better");
  await render(false, true, editing());
  await render(true, true, editing({}, "e2"));
  assert.equal(note().value, "Saved");
  await render(false, true, editing());
  viewer.id = "b";
  await render(true, true, editing());
  assert.equal(note().value, "Saved");
});

test("R-89: a photo added to an edit is kept with it, and saved", async () => {
  await render(true, true, editing());
  await pick();
  await render(false, true, editing());
  await end();
  await render(true, true, editing());
  assert.ok(picture(), "the photo is not shown");
  await saveEdit();
  assert.deepEqual(updates, [{ id: "e1", input: { photoFileId: "photo-1" } }]);
});

/** The check-in as another device left it. */
const entry = (over: Record<string, unknown> = {}) => ({
  __typename: "ItemCheckIn",
  id: "e1",
  createdAt: "2026-10-01T18:00:00.000Z",
  score: null,
  note: "Saved",
  tags: [],
  companionIds: [],
  companions: { edges: [] },
  place: null,
  photo: null,
  ...over,
});
/** The page goes and comes back: the tab's store stays, the photos do not. */
const reload = async () => {
  await render(false);
  const store = Object.entries({ ...sessionStorage });
  forgetKeptDrafts();
  for (const [key, value] of store) sessionStorage.setItem(key, value);
};
const says = (words: RegExp) => words.test(document.body.textContent ?? "");
const press = (label: string) => act(async () => button(label).click());
const CHANGED = /changed after you wrote your draft/;

test("VJ-2: after a reload the form says the photo wasn't kept, until it is dealt with", async () => {
  for (const landed of [true, false]) {
    await render(true);
    await write("Cherry");
    await pick();
    if (landed) await end();
    await reload();
    await render(true);
    assert.equal(note().value, "Cherry");
    assert.ok(says(/Your photo wasn’t kept. Add it again/), `${landed}`);
    await press("Clear all");
    assert.ok(!says(/wasn’t kept/));
    await reload();
    await render(true);
    assert.ok(!says(/wasn’t kept/), "it was cleared");
    await render(false);
  }
});

test("VJ-2, VJ-3: Remove, and the words for a lost photo, are scrolled into sight", async () => {
  const seen: string[] = [];
  const old = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function () {
    seen.push(this.textContent ?? "");
  };
  try {
    await render(true);
    await pick();
    assert.match(seen.at(-1) ?? "", /Remove photo/);
    await reload();
    await render(true);
    assert.match(seen.at(-1) ?? "", /Your photo wasn’t kept/);
  } finally {
    Element.prototype.scrollIntoView = old;
  }
});

test("VJ-2: the next person is not told of the last one's photo", async () => {
  await render(true);
  await pick();
  await end();
  await reload();
  viewer.id = "b";
  await render(true);
  assert.ok(!says(/wasn’t kept/));
});

test("VJ-3: a photo can be removed while it goes up, and the note stays", async () => {
  await render(true);
  await write("Cherry");
  await pick();
  assert.equal(upload?.aborted, false);
  await press("Remove photo");
  assert.equal(upload?.aborted, true, "the upload goes on");
  assert.equal(note().value, "Cherry");
  // The bytes had landed just before: they are still not on the check-in.
  await end();
  assert.equal(picture(), null);
  assert.equal(document.querySelector("[role=alert]"), null);
  await send();
  assert.equal(sent[0]?.note, "Cherry");
  assert.equal(sent[0]?.photoFileId ?? null, null);
});

test("VJ-4: Edit starts from the check-in as the server has it", async () => {
  onServer = [entry({ note: "From my phone" })];
  await render(true, true, editing());
  assert.equal(note().value, "From my phone");
  assert.ok(!says(CHANGED), "nothing was written, so nothing is offered");
  await write("Desk words");
  await saveEdit();
  assert.deepEqual(updates, [{ id: "e1", input: { note: "Desk words" } }]);
});

test("VJ-4: a save over a newer note writes nothing and offers the draft", async () => {
  onServer = [entry()];
  await render(true, true, editing());
  await write("Desk words");
  onServer = [entry({ note: "From my phone" })];
  await saveEdit();
  assert.deepEqual(updates, []);
  assert.deepEqual(opens, [], "the sheet closed");
  assert.equal(note().value, "From my phone");
  assert.ok(says(CHANGED));
  await press("Use my draft");
  await saveEdit();
  assert.deepEqual(updates, [{ id: "e1", input: { note: "Desk words" } }]);
});

for (const how of ["answer", "offline", "hangs"] as const) {
  test(
    `VJ-4: a save that can't learn what the check-in is now says so (${how})`,
    async () => {
      onServer = [entry()];
      await render(true, true, editing());
      await write("Desk words");
      readFails = how;
      const seen: string[] = [];
      const old = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function () {
        seen.push(this.textContent ?? "");
      };
      await saveEdit();
      if (how === "hangs") {
        assert.equal(button("Saving").disabled, true);
        await act(() => new Promise((resolve) => setTimeout(resolve, 4100)));
      }
      Element.prototype.scrollIntoView = old;
      assert.match(seen.at(-1) ?? "", /Try again/i, "the words are in sight");
      assert.deepEqual(updates, [], "it was sent unchecked");
      assert.deepEqual(opens, [], "the sheet closed");
      assert.equal(note().value, "Desk words");
      assert.ok(document.querySelector("[role=alert]")?.textContent);
      assert.equal(button("Save").disabled, false);
      // The next try is a request of its own, not the hung one again.
      readFails = null;
      onServer = [entry({ note: "From my phone" })];
      await saveEdit();
      assert.deepEqual(updates, []);
      assert.ok(says(CHANGED), "the change made meanwhile is still caught");
    },
    { timeout: 15_000 },
  );
}

test("VJ-4: a save beside somebody's change to another field goes through", async () => {
  onServer = [entry()];
  await render(true, true, editing());
  await write("Desk words");
  onServer = [entry({ score: 4 })];
  await saveEdit();
  assert.deepEqual(updates, [{ id: "e1", input: { note: "Desk words" } }]);
});

test("VJ-4: a new photo is set aside with its draft, and comes back with it", async () => {
  onServer = [entry()];
  await render(true, true, editing());
  await pick();
  await end();
  onServer = [entry({ photo: { id: "theirs", url: "http://x/theirs" } })];
  await saveEdit();
  assert.deepEqual(updates, []);
  assert.equal(picture()?.getAttribute("src"), "http://x/theirs");
  await press("Use my draft");
  assert.notEqual(picture()?.getAttribute("src"), "http://x/theirs");
  await saveEdit();
  assert.deepEqual(updates, [{ id: "e1", input: { photoFileId: "photo-1" } }]);
});

const staleDraft = async () => {
  await render(true, true, editing());
  await write("My long tasting note");
  await render(false, true, editing());
  const now = editing({ note: "From my phone" });
  await render(true, true, now);
  assert.ok(says(CHANGED));
  return now;
};

test("o-checkin-1: the older draft outlives typing, closing and saving", async () => {
  const now = await staleDraft();
  await write("Typed since");
  await render(false, true, now);
  await render(true, true, now);
  assert.equal(note().value, "Typed since");
  assert.ok(says(CHANGED), "typing dropped the older draft");
  await saveEdit();
  await render(false, true, now);
  const after = editing({ note: "Typed since" });
  await render(true, true, after);
  assert.equal(note().value, "Typed since");
  assert.ok(says(CHANGED), "saving dropped the older draft");
  await press("Use my draft");
  assert.equal(note().value, "My long tasting note");
});

test("o-checkin-1: Save with nothing changed keeps the older draft", async () => {
  const now = await staleDraft();
  await saveEdit();
  assert.deepEqual(updates, []);
  await render(false, true, now);
  await render(true, true, now);
  assert.ok(says(CHANGED));
});

test("o-checkin-2: Discard my draft drops the older draft only", async () => {
  const now = await staleDraft();
  await write("Typed just now");
  await pick();
  await end();
  await press("Discard my draft");
  assert.equal(note().value, "Typed just now");
  assert.ok(picture(), "the photo added since went too");
  assert.ok(!says(CHANGED));
  await render(false, true, now);
  await render(true, true, now);
  assert.equal(note().value, "Typed just now");
  assert.ok(!says(CHANGED));
});

test("o-checkin-2: Use my draft over something typed can be undone", async () => {
  await staleDraft();
  await write("Typed just now");
  await press("Use my draft");
  assert.equal(note().value, "My long tasting note");
  await press("Undo");
  assert.equal(note().value, "Typed just now");
  assert.ok(says(CHANGED), "the older draft is offered again");
  await press("Use my draft");
  assert.equal(note().value, "My long tasting note");
});

test("o-checkin-2: Use my draft over an untouched form offers no Undo", async () => {
  await staleDraft();
  await press("Use my draft");
  assert.throws(() => button("Undo"));
});

test("an older draft is its writer's only", async () => {
  const now = await staleDraft();
  await render(false, true, now);
  viewer.id = "b";
  await render(true, true, now);
  assert.equal(note().value, "From my phone");
  assert.ok(!says(CHANGED));
});

const waitFor = (ms: number) =>
  act(() => new Promise((resolve) => setTimeout(resolve, ms)));

test(
  "u-checkin-1: after two saves that hang, the next one is a request of its own",
  async () => {
    onServer = [entry()];
    await render(true, true, editing());
    await write("Desk words");
    readFails = "hangs";
    for (const _ of [1, 2]) {
      await saveEdit();
      await waitFor(4100);
      assert.equal(button("Save").disabled, false);
    }
    readFails = null;
    const before = readsAsked;
    await saveEdit();
    assert.equal(readsAsked, before + 1);
    assert.deepEqual(updates, [{ id: "e1", input: { note: "Desk words" } }]);
  },
  { timeout: 20_000 },
);

test(
  "u-checkin-2: an answer that takes 4.5 s is the next save's",
  async () => {
    onServer = [entry()];
    await render(true, true, editing());
    await write("Desk words");
    readTakes = 4500;
    await saveEdit();
    await waitFor(4100);
    assert.match(
      document.querySelector("[role=alert]")?.textContent ?? "",
      /did not answer/,
    );
    assert.deepEqual(updates, [], "it was sent unchecked");
    await waitFor(500);
    const before = readsAsked;
    await saveEdit();
    assert.equal(readsAsked, before, "the answer was thrown away");
    assert.deepEqual(updates, [{ id: "e1", input: { note: "Desk words" } }]);
  },
  { timeout: 20_000 },
);

test(
  "u-checkin-2: a late answer still catches somebody's change",
  async () => {
    onServer = [entry()];
    await render(true, true, editing());
    await write("Desk words");
    onServer = [entry({ note: "From my phone" })];
    readTakes = 4500;
    await saveEdit();
    await waitFor(4600);
    await saveEdit();
    assert.deepEqual(updates, []);
    assert.ok(says(CHANGED));
  },
  { timeout: 20_000 },
);

test("u-checkin-3: a save whose answer was lost is ours, not somebody's change", async () => {
  onServer = [entry()];
  await render(true, true, editing());
  await write("Desk words");
  answerLost = true;
  await saveEdit();
  assert.deepEqual(opens, [], "the sheet closed");
  answerLost = false;
  await write("Desk words, and plum");
  await saveEdit();
  assert.equal(updates.length, 2);
  assert.deepEqual(updates[1]?.input, { note: "Desk words, and plum" });
  assert.ok(!says(CHANGED));
});

test("u-checkin-3: taking the note back after a lost answer is sent too", async () => {
  onServer = [entry()];
  await render(true, true, editing());
  await write("Desk words");
  answerLost = true;
  await saveEdit();
  answerLost = false;
  await write("Saved");
  await saveEdit();
  assert.deepEqual(updates[1]?.input, { note: "Saved" });
});

test("u-checkin-3: somebody's change after a lost answer is still caught", async () => {
  onServer = [entry()];
  await render(true, true, editing());
  await write("Desk words");
  answerLost = true;
  await saveEdit();
  answerLost = false;
  onServer = [entry({ note: "From my phone" })];
  await write("Desk words, and plum");
  await saveEdit();
  assert.equal(updates.length, 1);
  assert.ok(says(CHANGED));
});

test("lead-50: a check-in older than the first page is looked up too", async () => {
  const others = Array.from({ length: 230 }, (_, n) => entry({ id: `n${n}` }));
  onServer = [...others, entry()];
  await render(true, true, editing());
  await write("Desk words");
  onServer = [...others, entry({ note: "From my phone" })];
  await saveEdit();
  assert.deepEqual(updates, []);
  assert.ok(says(CHANGED));
});
