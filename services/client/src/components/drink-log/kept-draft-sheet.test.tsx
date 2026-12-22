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
const realFiles = { ...(await import("@/lib/api/files")) };
mock.module("@/lib/api/files", () => ({
  ...realFiles,
  uploadFile: () =>
    new Promise<string>((resolve, reject) => {
      land = (refusal) =>
        refusal === undefined ? resolve("photo-1") : reject(refusal);
    }),
}));
/** Runs while the check-in is on its way. */
let meanwhile: () => Promise<void> = async () => {};
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const body = String(init?.body ?? "");
  const isLog = body.includes("mutation LogDrink");
  if (body.includes("mutation UpdateDrinkLog")) {
    updates.push(JSON.parse(body).variables);
    return new Response(
      JSON.stringify({
        data: { updateDrinkLog: { __typename: "ItemCheckIn", id: "e1" } },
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

test("R-42: a photo that lands after Clear changes nothing", async () => {
  await render(true);
  await write("First");
  await pick();
  await act(async () => button("Clear").click());
  assert.equal(button("Check in").disabled, false);
  await end();
  assert.equal(note().value, "");
  assert.equal(readKeptDraft("a", "w1"), null);
  assert.ok(button("Photo"));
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

const editing = (over: Partial<typeof EMPTY_DRAFT> = {}, entryId = "e1") => ({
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
});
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
