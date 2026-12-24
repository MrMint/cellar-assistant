/**
 * LB31 (R-444): a drink left waiting at a bar has Check in beside Add on To
 * finish, with the photo's place and time.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { batchServer } from "@/components/common/OnboardingWizard/batch-server.testing";

GlobalRegistrator.register({ url: "http://localhost/to-finish" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/to-finish",
  useSearchParams: () => new URLSearchParams(),
}));
const toasts: { message: string; undo?: () => void }[] = [];
const notifyModule = await import("@/components/app/notify");
mock.module("@/components/app/notify", () => ({
  ...notifyModule,
  notify: (message: string, options: { undo?: () => void } = {}) => {
    toasts.push({ message, ...options });
  },
}));
const auth = await import("@/lib/api/auth-client");
mock.module("@/lib/api/auth-client", () => ({
  ...auth,
  useSession: () => ({ session: null, status: "ready" }),
}));
mock.module("@/hooks/useBackgroundRefresh", () => ({
  useBackgroundRefresh: () => () => {},
}));
let width = 390;
window.matchMedia = ((query: string) => {
  const min = /min-width:\s*(\d+)px/.exec(query);
  return {
    matches: min !== null && width >= Number(min[1]),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
}) as typeof window.matchMedia;
delete (Element.prototype as { animate?: unknown }).animate;

type Variables = Record<string, unknown>;
const sent: { name: string; variables: Variables }[] = [];
const of = (name: string) =>
  sent.filter((s) => s.name === name).map((s) => s.variables);
/** The check-in's answer is lost, though it is saved. */
let losesAnswer = false;
let saved: { batchId: string; checkInId: string } | null = null;
const batches = batchServer({
  put: () => {},
  take: () => [],
  refuses: () => false,
});
const batch = (id: unknown, there: boolean) => ({
  answer: {
    ...batches.answers.AddBottles({
      input: { batchId: `x-${id}`, cellarId: "x", item: {}, quantity: 0 },
    }).answer,
    id,
    action: "CHECK_IN_NEW",
    status: there ? "COMPLETED" : "UNDONE",
    drinksTotal: 1,
    drinksDone: there ? 1 : 0,
    checkInId: there ? saved?.checkInId : null,
  },
});
const answers: Record<string, (v: Variables) => unknown> = {
  CheckInNewDrink: (v) => {
    const { batchId, checkInId } = v.input as Record<string, string>;
    saved = { batchId, checkInId };
    return losesAnswer ? null : batch(batchId, true);
  },
  UndoBatch: (v) => batch(v.id, false),
  DraftItem: (v) => ({
    itemOnboarding: {
      __typename: "ItemOnboarding",
      id: v.onboardingId,
      itemType: "BEER",
      itemId: saved === null ? null : "made-1",
    },
  }),
  ItemDrinkLog: () => ({
    item: {
      __typename: "QueryItemSuccess",
      data: {
        __typename: "Beer",
        id: "made-1",
        checkIns: {
          totalCount: 1,
          pageInfo: { hasNextPage: false, endCursor: null },
          edges: [
            {
              node: {
                __typename: "ItemCheckIn",
                id: saved?.checkInId,
                createdAt: "2026-12-01T20:00:00Z",
                score: null,
                note: null,
                tags: [],
                companionIds: [],
                photo: null,
                place: null,
              },
            },
          ],
        },
      },
    },
  }),
};
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const body = JSON.parse(String(init?.body ?? "{}")) as {
    query?: string;
    operationName?: string;
    variables?: Variables;
  };
  const name =
    body.operationName ??
    /(?:mutation|query)\s+(\w+)/.exec(body.query ?? "")?.[1] ??
    "";
  const variables = body.variables ?? {};
  sent.push({ name, variables });
  const data = answers[name]?.(variables) ?? {};
  return new Response(JSON.stringify({ data }), {
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { NeedsDetailsScreen } = await import("./NeedsDetailsScreen");
const { draftOf } = await import("./needs");

const TAKEN = "2026-12-01T20:00:00Z";
const BAR = {
  id: "p-bar",
  name: "The Demo Tap",
  displayName: null,
  primaryCategory: "bar",
};
const draft = (over: object = {}) =>
  draftOf({
    id: "11111111-1111-4111-8111-111111111111",
    itemType: "BEER",
    cellarId: "c-home",
    displayName: "Ferryman Amber",
    displayMaker: null,
    draftFields: { name: "Ferryman Amber", attributes: { style: "LAGER" } },
    confirmedFields: ["style"],
    vintageAnswer: "UNANSWERED",
    imageId: "f-1",
    imageUrl: "https://files.example/f-1.jpg",
    toFinishReason: "UNFINISHED",
    updatedAt: TAKEN,
    photoTakenAt: TAKEN,
    place: BAR,
    ...over,
  });

let root: ReturnType<typeof createRoot>;
const flush = async (ms = 0) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
const buttons = (name: RegExp) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].filter((b) =>
    name.test(b.textContent?.trim() ?? ""),
  );
const click = async (el: HTMLElement | undefined) => {
  assert.ok(el, document.body.textContent ?? "");
  await act(async () => el.click());
  await flush();
};
const rows = () => document.querySelectorAll('[data-slot="draft-row"]').length;
const opened = async (over: object = {}) => {
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    requestPolicy: "network-only",
    preferGetMethod: false,
  });
  await act(async () =>
    root.render(
      <Provider value={client}>
        <NeedsDetailsScreen
          cellar={null}
          cellars={[{ id: "c-home", name: "Home Cellar" }]}
          count={1}
          drafts={[draft(over)]}
          endCursor={null}
          failed={false}
        />
      </Provider>,
    ),
  );
  if (width < 900) {
    await click(
      document.querySelector<HTMLElement>('[data-slot="draft-row"]') ??
        undefined,
    );
  }
};

beforeEach(() => {
  width = 390;
  losesAnswer = false;
  saved = null;
  sent.length = 0;
  toasts.length = 0;
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  sessionStorage.clear();
});

describe("a drink left waiting at a bar, on To finish (R-444)", () => {
  test("filed as a drink the catalog has, a code it can't take is said (R-469)", async () => {
    const { DraftItem } = answers;
    const filed = {
      __typename: "ItemOnboarding",
      itemType: "BEER",
      itemId: "made-1",
      status: "MATCHED",
      barcode: "036000291452",
      barcodeType: null,
    };
    answers.DraftNow = () => ({ itemOnboarding: filed });
    answers.DraftItem = () => ({ itemOnboarding: filed });
    await opened();
    await click(buttons(/^Check in$/)[0]);
    await click(buttons(/^Check in$/).at(-1));
    await flush(50);
    assert.deepEqual(
      toasts.map(({ message }) => message),
      [
        "Checked in",
        "This beer was already in the catalog. Your barcode wasn’t saved.",
      ],
    );
    delete answers.DraftNow;
    if (DraftItem !== undefined) answers.DraftItem = DraftItem;
  });

  test("Check in beside Add, with the photo's place and time; Undo takes it back", async () => {
    await opened();
    assert.equal(buttons(/^Add a /).length, 1);
    await click(buttons(/^Check in$/)[0]);
    assert.equal(of("CheckInNewDrink").length, 0, "nothing until it is sent");
    assert.match(document.body.textContent ?? "", /The Demo Tap/);
    await click(buttons(/^Check in$/).at(-1));
    const [input] = of("CheckInNewDrink").map((v) => v.input as Variables);
    const log = input?.log as Variables | undefined;
    assert.equal(log?.placeId, BAR.id);
    assert.equal(log?.drankAt, TAKEN);
    assert.equal(log?.photoFileId, "f-1");
    assert.equal(
      (input?.fields as Variables | undefined)?.name,
      "Ferryman Amber",
    );
    assert.equal(of("ConfirmNeedsDetailsDraft").length, 0, "and no bottle");
    assert.equal(rows(), 0);
    assert.equal(toasts.at(-1)?.message, "Checked in");
    await act(async () => toasts.at(-1)?.undo?.());
    await flush();
    assert.deepEqual(of("UndoBatch"), [{ id: input?.batchId }]);
    assert.equal(rows(), 1, "back to finish");
  });

  test("Cancel goes back to the draft as it was", async () => {
    await opened();
    await click(buttons(/^Check in$/)[0]);
    await click(buttons(/^Cancel$/).at(-1));
    assert.ok(document.querySelector('[data-slot="finish-one"]'));
    assert.equal(rows(), 1);
    assert.equal(of("CheckInNewDrink").length, 0);
  });

  test("an answer that was lost: closed, it is asked after, and the row goes", async () => {
    losesAnswer = true;
    await opened();
    await click(buttons(/^Check in$/)[0]);
    await click(buttons(/^Check in$/).at(-1));
    assert.equal(of("CheckInNewDrink").length > 0, true);
    await click(buttons(/^Cancel$/).at(-1));
    await flush(20);
    assert.equal(rows(), 0);
    assert.equal(toasts.at(-1)?.message, "Checked in");
  });

  test("desktop's pane has it too", async () => {
    width = 1440;
    await opened();
    await click(buttons(/^Check in$/)[0]);
    await click(buttons(/^Check in$/).at(-1));
    assert.equal(of("CheckInNewDrink").length, 1);
  });

  describe("one the catalog knows for sure (R-510)", () => {
    const DRAFT = "11111111-1111-4111-8111-111111111111";
    const KNOWN = { __typename: "Beer", id: "beer-1", type: "BEER" };
    const open = {
      __typename: "ItemOnboarding",
      id: DRAFT,
      status: "NEEDS_DETAILS",
      cellarId: "c-home",
      itemType: "BEER",
      displayName: "Ferryman Amber",
      displayMaker: null,
      imageUrl: null,
      quantity: 1,
      candidates: {
        edges: [
          {
            node: {
              confidence: 1,
              item: {
                ...KNOWN,
                name: "Ferryman Amber Ale",
                vintage: null,
                brands: { edges: [] },
                myBottleCounts: { edges: [] },
              },
            },
          },
        ],
      },
    };
    let closed: string[] = [];
    beforeEach(() => {
      closed = [];
      Object.assign(answers, {
        WhichOne: () => ({ itemOnboarding: open }),
        LogDrink: (v: Variables) => ({
          logDrink: {
            __typename: "LoggedDrinkPayload",
            drinkerCount: 1,
            entryIds: [v.id],
            entry: { __typename: "ItemCheckIn", id: v.id },
          },
        }),
        CloseItemOnboarding: () => {
          closed.push("closed");
          return {
            closeItemOnboarding: { ...open, status: "MATCHED" },
          };
        },
        DeleteDrinkLog: (v: Variables) => ({
          deleteDrinkLog: {
            __typename: "DeletedDrinkLogPayload",
            ids: [v.id],
          },
        }),
        ReopenDraft: () => {
          closed.push("reopened");
          return { reopenDraft: open };
        },
      });
    });

    for (const at of [390, 1440]) {
      test(`Check in is on that drink, and Undo asks again (${at})`, async () => {
        width = at;
        await opened({ toFinishReason: "WHICH_ONE" });
        await flush(20);
        await click(buttons(/^Check in$/)[0]);
        assert.match(document.body.textContent ?? "", /The Demo Tap/);
        await click(buttons(/^Check in$/).at(-1));
        await flush(20);
        const [log] = of("LogDrink").map((v) => v.input as Variables);
        assert.deepEqual(log?.item, { type: "BEER", id: "beer-1" });
        assert.equal(log?.placeId, BAR.id);
        assert.equal(log?.drankAt, TAKEN);
        assert.equal(log?.photoFileId, "f-1");
        assert.equal(of("CheckInNewDrink").length, 0, "no new drink");
        assert.deepEqual(closed, ["closed"]);
        assert.equal(rows(), 0);
        const undo = toasts.find(({ message }) => message === "Checked in");
        await act(async () => undo?.undo?.());
        await flush(20);
        assert.equal(of("DeleteDrinkLog").length, 1);
        assert.deepEqual(closed, ["closed", "reopened"]);
        assert.equal(rows(), 1);
        assert.equal(of("SaveNeedsDetailsDraft").length, 0);
      });
    }

    test("away from a bar it is only added", async () => {
      await opened({ toFinishReason: "WHICH_ONE", place: null });
      await flush(20);
      assert.equal(buttons(/^Check in$/).length, 0);
      assert.ok(buttons(/^None of these$/)[0]);
    });
  });

  for (const place of [null, { ...BAR, primaryCategory: "liquor_store" }]) {
    test(`not for one from ${place === null ? "nowhere" : "a shop"}`, async () => {
      await opened({ place });
      assert.equal(buttons(/^Check in$/).length, 0);
    });
  }
});
