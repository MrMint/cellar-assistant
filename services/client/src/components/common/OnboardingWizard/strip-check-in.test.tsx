/**
 * Check-in-from-add on the strip, over a stubbed API: at a place a sure match
 * waits for Check in or Add, each has an Undo of its own, and a drink the
 * catalog lacks is made by its check-in.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { batchServer } from "./batch-server.testing";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
delete (Element.prototype as { animate?: unknown }).animate;

const replaced: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: (href: string) => replaced.push(href),
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/add",
  useSearchParams: () => new URLSearchParams(),
}));

const toasts: string[] = [];
const notifyModule = await import("@/components/app/notify");
mock.module("@/components/app/notify", () => ({
  ...notifyModule,
  notify: (title: string) => {
    toasts.push(title);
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
window.matchMedia = ((query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }) as unknown as MediaQueryList) as typeof window.matchMedia;

type Variables = Record<string, unknown>;
const sent: { operationName: string; variables: Variables }[] = [];
/** The draft, as the server has it. */
let draft: Variables = {};
const shelf = new Set<string>();
/** The check-in of a new drink its batch made, until Undo. */
let newCheckIn: { batchId: string; checkInId: string } | null = null;
let newStays = false;
let deleteFails = false;
let reviewed = false;

const refused = {
  __typename: "ConflictError",
  code: "CONFLICT",
  reason: null,
  retryAt: null,
  message: "draft 7 is closed",
};
const session = (id: unknown) => ({
  __typename: "ItemOnboarding",
  id,
  itemType: "WINE",
  status: "COMPLETED",
  defaults: null,
  confidence: 0.95,
  barcode: null,
  barcodeType: null,
  frontLabelImageId: null,
  backLabelImageId: null,
  aiModel: null,
  userId: "me",
  reopenCount: 0,
  createdAt: "2030-01-01T00:00:00Z",
  updatedAt: "2030-01-01T00:00:00Z",
  cellarId: null,
  quantity: 1,
  draftFields: null,
  confirmedFields: [],
  vintageAnswer: null,
  toFinishReason: null,
  detectedItemType: "WINE",
  duplicateChecked: true,
  candidates: { __typename: "C", edges: [] },
  ...draft,
});
const wine = (id: string, name: string) => ({
  __typename: "Wine",
  id,
  type: "WINE",
  name,
  vintage: "2019",
  brands: { __typename: "B", edges: [] },
  myBottles: { __typename: "M", edges: [] },
  images: { __typename: "I", edges: [] },
});
const batches = batchServer({
  put: (id) => shelf.add(id),
  take: (ids) => ids.filter((id) => shelf.delete(id)),
  drafts: {
    claim: (id) => {
      const { status, quantity, reopenCount } = session(id) as Variables;
      if (status !== "NEEDS_DETAILS") return null;
      draft = { ...draft, status: "CONFIRMED" };
      return {
        cellarId: "home",
        item: { id: "made-1", type: "WINE" },
        bottleIds: Array.from({ length: Number(quantity) }, (_, n) =>
          draftBottleId(id, Number(reopenCount), n),
        ),
      };
    },
    reopen: () => {
      draft = {
        ...draft,
        status: "NEEDS_DETAILS",
        reopenCount: Number(draft.reopenCount ?? 0) + 1,
      };
    },
  },
});
const newBatch = (id: string, done: boolean) => ({
  ...batches.answers.AddBottles({
    input: { batchId: `x-${id}`, cellarId: "x", item: {}, quantity: 0 },
  }).answer,
  id,
  action: "CHECK_IN_NEW",
  status: done ? "COMPLETED" : "UNDONE",
  drinksTotal: 1,
  drinksDone: done ? 1 : 0,
  checkInId: done ? newCheckIn?.checkInId : null,
});
const base: Record<string, (v: Variables) => unknown> = {
  ...batches.answers,
  CreateUploadTarget: () => ({
    createUploadTarget: {
      __typename: "UploadTarget",
      fileId: "file-label",
      bucket: "b",
      key: "k",
      uploadUrl: "http://localhost/upload/file-label",
      expiresAt: "2030-01-01T00:00:00Z",
    },
  }),
  VerifyUpload: () => ({
    verifyUpload: {
      __typename: "File",
      id: "file-label",
      bucket: "b",
      key: "k",
      size: 3,
      mimeType: "image/jpeg",
      verifiedAt: "2030-01-01T00:00:00Z",
    },
  }),
  OnboardingStart: (v) => ({ startItemOnboarding: session(v.onboardingId) }),
  WhichOne: (v) => ({ itemOnboarding: session(v.onboardingId) }),
  DraftNow: (v) => ({ itemOnboarding: session(v.onboardingId) }),
  DraftItem: (v) => ({
    itemOnboarding: { ...session(v.onboardingId), itemId: "made-1" },
  }),
  MovedBottle: (v) => ({
    myCellars: {
      __typename: "CellarConnection",
      edges: [
        {
          node: {
            __typename: "Cellar",
            id: "home",
            item: shelf.has(String(v.bottleId))
              ? {
                  __typename: "CellarItem",
                  id: v.bottleId,
                  item: { __typename: "Wine", id: "made-1", type: "WINE" },
                }
              : null,
          },
        },
      ],
    },
  }),
  DraftBottles: () => ({
    myCellars: { __typename: "CellarConnection", edges: [] },
  }),
  AttachItemImage: () => ({
    attachItemImage: { __typename: "ItemImage", id: "img-1" },
  }),
  SaveOnboardingDraft: (v) => {
    if (draft.status === "MATCHED" || draft.status === "CONFIRMED") {
      return { saveDraft: refused };
    }
    const { onboardingId, quantity = 1 } = v.input as Variables;
    draft = { ...draft, status: "NEEDS_DETAILS", quantity };
    return { saveDraft: session(onboardingId) };
  },
  CloseItemOnboarding: (v) => {
    draft = { ...draft, status: "MATCHED" };
    return { closeItemOnboarding: session(v.onboardingId) };
  },
  ReopenDraft: (v) => {
    draft = {
      ...draft,
      status: "NEEDS_DETAILS",
      reopenCount: Number(draft.reopenCount ?? 0) + 1,
    };
    return { reopenDraft: session(v.onboardingId) };
  },
  ConfirmNeedsDetailsDraft: (v) => {
    draft = { ...draft, status: "CONFIRMED" };
    return {
      confirmItemOnboarding: {
        __typename: "ConfirmedItemOnboarding",
        onboardingId: v.onboardingId,
        itemType: "WINE",
        itemId: "made-1",
        cellarItemId: null,
        cellarItemIds: [],
      },
    };
  },
  ItemSummary: () => ({
    item: { __typename: "QueryItemSuccess", data: { __typename: "Wine" } },
  }),
  LogDrink: (v) => ({
    logDrink: {
      __typename: "LoggedDrinkPayload",
      drinkerCount: 1,
      entryIds: [v.id],
      entry: { __typename: "ItemCheckIn", id: v.id },
    },
  }),
  DeleteDrinkLog: (v) =>
    deleteFails
      ? {}
      : {
          deleteDrinkLog: {
            __typename: "DeletedDrinkLogPayload",
            ids: [v.id],
          },
        },
  CheckInNewDrink: (v) => {
    const { batchId, checkInId } = v.input as Record<string, string>;
    newCheckIn = { batchId, checkInId };
    draft = { ...draft, status: "CONFIRMED" };
    return { answer: newBatch(batchId, true) };
  },
  UndoBatch: (v) => {
    if (newCheckIn?.batchId !== v.id) return batches.answers.UndoBatch(v);
    if (newStays) return { answer: newBatch(String(v.id), true) };
    newCheckIn = null;
    draft = { ...draft, status: "NEEDS_DETAILS" };
    return { answer: newBatch(String(v.id), false) };
  },
  CheckInOffers: (v) => ({
    item: {
      __typename: "QueryItemSuccess",
      data: {
        __typename: "Wine",
        id: v.itemId,
        myReview: reviewed ? { __typename: "ItemReview", id: "r1" } : null,
        myBottles: {
          edges: [...shelf].map((id) => ({
            node: {
              __typename: "CellarItem",
              id,
              cellarId: "home",
              openAt: null,
              emptyAt: null,
            },
          })),
        },
      },
    },
  }),
  OpenCellarItem: (v) => ({
    openCellarItem: { __typename: "CellarItem", id: v.cellarItemId },
  }),
};
let answers = base;
/** An operation's answer waits for this. */
let holds: Record<string, Promise<void>> = {};
globalThis.fetch = (async (url: unknown, init?: { body?: unknown }) => {
  if (String(url).includes("/upload/")) return new Response(null);
  if (!String(url).includes("/api/graphql")) {
    return new Response(null, { status: 404 });
  }
  const body = JSON.parse(String(init?.body ?? "{}")) as {
    query?: string;
    variables?: Variables;
  };
  const operationName =
    /(?:mutation|query)\s+(\w+)/.exec(body.query ?? "")?.[1] ?? "";
  const variables = body.variables ?? {};
  sent.push({ operationName, variables });
  await holds[operationName];
  return new Response(
    JSON.stringify({ data: answers[operationName]?.(variables) ?? {} }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

const { act, Activity } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { ItemOnboarding } = await import("./ItemOnboarding");
const { resetLayers } = await import("@/components/app/overlays/layers");
type Props = import("./ItemOnboarding").ItemOnboardingProps;

let root: ReturnType<typeof createRoot>;
const flush = async () => {
  for (let i = 0; i < 14; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
};
const page = () => document.body.textContent ?? "";
const button = (name: RegExp) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
    name.test(b.getAttribute("aria-label") ?? b.textContent ?? ""),
  );
const click = async (name: RegExp) => {
  const el = button(name);
  assert.ok(el, `${name}: ${page()}`);
  await act(async () => el.click());
  await flush();
};
const gone = (name: RegExp) =>
  assert.equal(
    [...document.querySelectorAll("button")]
      .map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "")
      .filter((words) => name.test(words))
      .join(),
    "",
  );
/** The check-in sheet's own button. */
const send = () => click(/^Check in$/);
/** The same, over a form with a Check in of its own. */
const sendOver = async () => {
  const sheet = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
  ].filter((b) => b.textContent === "Check in");
  await act(async () => sheet.at(-1)?.click());
  await flush();
};
const strip = () =>
  document.querySelector('[data-slot="capture-strip"]')?.textContent ?? "";
const of = (operation: string) =>
  sent.filter((s) => s.operationName === operation).map((s) => s.variables);

const BAR = { id: "bar-1", name: "Lakeside Tap House" };
const home = {
  cellarId: "home",
  cellarName: "Home Cellar",
  cellars: [{ id: "home", name: "Home Cellar" }],
};
const drawn = async (props: Partial<Props> = {}, visible = true) => {
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    requestPolicy: "network-only",
    preferGetMethod: false,
  });
  await act(async () =>
    root.render(
      <Provider value={client}>
        <Activity mode={visible ? "visible" : "hidden"}>
          <ItemOnboarding type="WINE" chooseType {...home} {...props} />
        </Activity>
      </Provider>,
    ),
  );
  await flush();
  await flush();
};
const readNow = {
  photo: "data:image/jpeg;base64,/9j/AA==",
  itemType: "WINE" as const,
};
const shoot = (props: Partial<Props> = {}) => drawn({ readNow, ...props });
/** Another photo, from the camera's picker. */
const pickPhoto = async () => {
  const library =
    document.querySelector<HTMLInputElement>('input[type="file"]');
  assert.ok(library, "the camera's picker");
  Object.defineProperty(library, "files", {
    configurable: true,
    value: [new File(["x"], "again.jpg", { type: "image/jpeg" })],
  });
  await act(async () => {
    library.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await flush();
  await flush();
};
const atBar = { waits: true, contextPlace: BAR };
/** The label is one the catalog holds. */
const known = () => {
  draft = {
    defaults: { name: "Ridge", wine: { style: "RED", vintage: 2019 } },
  };
  answers = {
    ...base,
    OnboardingCatalogMatches: () => ({
      itemSearch: {
        __typename: "ItemSearchConnection",
        edges: [
          {
            node: {
              __typename: "ItemSearchResult",
              distance: null,
              item: wine("w1", "Ridge"),
            },
          },
        ],
      },
    }),
  };
};
/** The label is of a drink it lacks. */
const unknown = () => {
  answers = base;
  draft = {
    defaults: {
      name: "Sotol",
      brandName: "Demo Maker",
      wine: { style: "RED", vintage: 2019 },
    },
  };
};

beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  sent.length = 0;
  toasts.length = 0;
  shelf.clear();
  batches.reset();
  newCheckIn = null;
  newStays = false;
  deleteFails = false;
  reviewed = false;
  holds = {};
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  resetLayers();
});

describe("a drink the catalog holds, at a place", () => {
  beforeEach(known);

  test("it waits: nothing is added, and its draft keeps the place", async () => {
    await shoot(atBar);
    assert.equal(shelf.size, 0);
    assert.ok(button(/^Check in Ridge$/), page());
    assert.ok(button(/^Add Ridge$/));
    const [saved] = of("SaveOnboardingDraft") as { input: Variables }[];
    assert.equal(saved.input.placeId, BAR.id);
    assert.equal(draft.status, "NEEDS_DETAILS");
  });

  test("its draft keeps the match: To finish asks about the drink named (R-510)", async () => {
    await shoot(atBar);
    await click(/^Check in Ridge$/);
    await send();
    await click(/^Undo the check-in$/);
    await click(/^Add Ridge$/);
    await click(/^Undo, take/);
    const saves = of("SaveOnboardingDraft") as { input: Variables }[];
    const fields = saves.flatMap(
      ({ input }) => (input.fields ?? []) as Variables,
    );
    assert.deepEqual(fields[0]?.match, { type: "WINE", id: "w1" });
    for (const { noneOfThese } of fields) assert.equal(noneOfThese, false);
  });

  test("Check in: from the photo, at the place, no bottle, and off To finish", async () => {
    await shoot(atBar);
    await click(/^Check in Ridge$/);
    assert.equal(of("LogDrink").length, 0, "the sheet first");
    await send();
    const [log] = of("LogDrink") as { input: Variables }[];
    assert.deepEqual(log.input.item, { type: "WINE", id: "w1" });
    assert.equal(log.input.placeId, BAR.id);
    assert.equal(log.input.photoFileId, "file-label");
    assert.equal(shelf.size, 0);
    assert.match(strip(), /Checked in/);
    assert.equal(draft.status, "MATCHED");
    gone(/^Check in Ridge$/);
    assert.ok(button(/^Add Ridge$/));
  });

  test("its Undo takes the check-in, and the photo asks again", async () => {
    await shoot(atBar);
    await click(/^Check in Ridge$/);
    await send();
    await click(/^Undo the check-in$/);
    assert.equal(of("DeleteDrinkLog").length, 1);
    assert.equal(draft.status, "NEEDS_DETAILS");
    assert.ok(button(/^Check in Ridge$/));
    assert.ok(button(/^Add Ridge$/));
  });

  test("an Undo that fails leaves it checked in, and says so", async () => {
    await shoot(atBar);
    await click(/^Check in Ridge$/);
    await send();
    deleteFails = true;
    await click(/^Undo the check-in$/);
    assert.match(strip(), /Checked in/);
    assert.match(toasts.join(), /still checked in/);
    assert.equal(draft.status, "MATCHED");
  });

  test("Add files one, and its Undo asks again", async () => {
    await shoot(atBar);
    await click(/^Add Ridge$/);
    assert.equal(shelf.size, 1);
    assert.match(strip(), /Added to Home Cellar/);
    assert.equal(draft.status, "MATCHED");
    await click(/^Undo, take/);
    assert.equal(shelf.size, 0);
    assert.equal(draft.status, "NEEDS_DETAILS");
    assert.ok(button(/^Add Ridge$/));
    assert.deepEqual(toasts, []);
    await click(/^Add Ridge$/);
    assert.equal(shelf.size, 1, "and it can be added again");
  });

  test("checked in, then added: Undo takes the bottle, then the check-in", async () => {
    await shoot(atBar);
    await click(/^Check in Ridge$/);
    await send();
    await click(/^Add Ridge$/);
    assert.equal(shelf.size, 1);
    await click(/^Undo, take/);
    assert.equal(shelf.size, 0);
    assert.equal(of("DeleteDrinkLog").length, 0);
    assert.equal(draft.status, "MATCHED", "still checked in");
    await click(/^Undo the check-in$/);
    assert.equal(of("DeleteDrinkLog").length, 1);
    assert.ok(button(/^Check in Ridge$/));
  });

  test("closing the sheet changes nothing", async () => {
    await shoot(atBar);
    await click(/^Check in Ridge$/);
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    await flush();
    assert.equal(of("LogDrink").length, 0);
    assert.equal(draft.status, "NEEDS_DETAILS");
    assert.match(strip(), /Ridge/);
  });
});

describe("a drink the catalog holds, at home", () => {
  beforeEach(known);

  test("it lands at once; Check in is on top, and its Undo keeps the bottle", async () => {
    await shoot();
    assert.equal(shelf.size, 1);
    await click(/^Check in Ridge$/);
    // The sheet says what it is, as it does when the drink waited.
    const head = document.querySelector('[data-slot="check-in-head"]');
    assert.match(head?.textContent ?? "", /Ridge2019/);
    await send();
    assert.match(strip(), /Checked in/);
    assert.ok(button(/^Open it/), page());
    await click(/^Undo the check-in$/);
    assert.equal(shelf.size, 1);
    assert.match(strip(), /Added to Home Cellar/);
    assert.equal(draft.status, "MATCHED");
  });

  test("Open it opens that bottle, and Undo says it stays open", async () => {
    await shoot();
    await click(/^Check in Ridge$/);
    await send();
    await click(/^Open it/);
    assert.deepEqual(
      of("OpenCellarItem").map((v) => v.cellarItemId),
      [...shelf],
    );
    gone(/^Open it/);
    await click(/^Undo the check-in$/);
    assert.match(toasts.join(), /still open/);
  });

  test("R-443: its check-in saved though the answer was lost: checked in, on top of its bottle", async () => {
    const [knownAnswers, lostLog] = [answers, base.LogDrink];
    let saved: unknown = null;
    answers = {
      ...knownAnswers,
      LogDrink: (v) => {
        saved = v.id;
        lostLog?.(v);
        return null;
      },
      ItemDrinkLog: () => ({
        item: {
          __typename: "QueryItemSuccess",
          data: {
            __typename: "Wine",
            id: "w1",
            checkIns: {
              totalCount: 1,
              pageInfo: { hasNextPage: false, endCursor: null },
              edges: [
                {
                  node: {
                    __typename: "ItemCheckIn",
                    id: saved,
                    createdAt: "2026-12-22T10:00:00.000Z",
                    score: null,
                    note: null,
                    tags: [],
                    place: null,
                    photo: null,
                    companionIds: [],
                  },
                },
              ],
            },
          },
        },
      }),
    };
    await shoot();
    await click(/^Check in Ridge$/);
    await send();
    await click(/^Cancel$/);
    assert.match(strip(), /Checked in/);
    await click(/^Undo the check-in$/);
    assert.deepEqual(of("DeleteDrinkLog"), [{ id: saved }]);
    assert.equal(shelf.size, 1);
    assert.match(strip(), /Added to Home Cellar/);
  });

  test("with no cellar, it is saved, and Check in is the one button", async () => {
    await shoot({
      ...atBar,
      cellarId: undefined,
      cellarName: undefined,
      cellars: undefined,
    });
    assert.match(strip(), /Saved, not in a cellar/);
    assert.ok(button(/^Check in Ridge$/));
    gone(/^Add Ridge$/);
  });
});

describe("a drink the catalog lacks", () => {
  beforeEach(unknown);

  test("its check-in makes it, once, and one Undo takes both back", async () => {
    await shoot(atBar);
    await click(/^Check in Sotol$/);
    assert.match(page(), /New to the catalog/);
    await send();
    const made = of("CheckInNewDrink") as { input: Variables }[];
    assert.equal(made.length, 1);
    const { input } = made[0];
    assert.equal((input.fields as Variables).name, "Sotol");
    assert.deepEqual(input.confirmedFields, ["name"]);
    assert.equal(of("LogDrink").length, 0);
    assert.match(strip(), /Checked in/);
    await click(/^Undo the check-in$/);
    assert.deepEqual(of("UndoBatch"), [{ id: input.batchId }]);
    assert.equal(draft.status, "NEEDS_DETAILS");
    assert.ok(button(/^Check in Sotol$/));
    assert.ok(button(/^Add new Sotol$/));
  });

  test("changed since, it stays, and says so", async () => {
    await shoot(atBar);
    await click(/^Check in Sotol$/);
    await send();
    newStays = true;
    await click(/^Undo the check-in$/);
    assert.match(strip(), /Checked in/);
    assert.match(toasts.join(), /your check-in stays/);
  });

  describe("saved, though its answer was lost", () => {
    /** The server saves it and nobody hears; `saves` false: it never got there. */
    const unheard = (saves = true) => {
      const checkInNew = base.CheckInNewDrink;
      answers = {
        ...base,
        CheckInNewDrink: (v) => {
          if (saves) checkInNew?.(v);
          return null;
        },
        ConfirmNeedsDetailsDraft: (v) =>
          draft.status === "CONFIRMED"
            ? { confirmItemOnboarding: refused }
            : base.ConfirmNeedsDetailsDraft?.(v),
        DraftItem: (v) => ({
          itemOnboarding: {
            ...session(v.onboardingId),
            itemId: newCheckIn === null ? null : "made-1",
          },
        }),
        ItemDrinkLog: () => ({
          item: {
            __typename: "QueryItemSuccess",
            data: {
              __typename: "Wine",
              id: "made-1",
              checkIns: {
                totalCount: 1,
                pageInfo: { hasNextPage: false, endCursor: null },
                edges: [
                  {
                    node: {
                      __typename: "ItemCheckIn",
                      id: newCheckIn?.checkInId,
                      createdAt: "2026-12-22T10:00:00.000Z",
                      score: null,
                      note: null,
                      tags: [],
                      place: { __typename: "Place", ...BAR, displayName: null },
                      photo: null,
                      companionIds: [],
                    },
                  },
                ],
              },
            },
          },
        }),
      };
    };
    const lose = async () => {
      await shoot(atBar);
      await click(/^Check in Sotol$/);
      await send();
      assert.match(page(), /Try again/);
      await click(/^Cancel$/);
    };

    test("R-443: Cancel, and the strip says it is checked in; Add puts in a bottle", async () => {
      unheard();
      await lose();
      assert.match(strip(), /Checked in/);
      gone(/^Add new Sotol$/);
      gone(/^Check in Sotol$/);
      await click(/^Add Sotol$/);
      assert.equal(shelf.size, 1);
      assert.equal(of("ConfirmNeedsDetailsDraft").length, 0);
    });

    test("R-443: its Undo takes back the drink too, and it can be sent anew", async () => {
      unheard();
      await lose();
      const [first] = of("CheckInNewDrink") as { input: Variables }[];
      await click(/^Undo the check-in$/);
      assert.deepEqual(of("UndoBatch"), [{ id: first?.input.batchId }]);
      assert.equal(draft.status, "NEEDS_DETAILS");
      await click(/^Check in Sotol$/);
      assert.doesNotMatch(page(), /Already checked in/);
      await send();
      const again = (of("CheckInNewDrink") as { input: Variables }[]).at(-1);
      assert.notEqual(again?.input.batchId, first?.input.batchId);
    });

    test("R-443: Add new before that is known: nothing is refused, and Add is next", async () => {
      unheard();
      holds.DraftItem = new Promise<void>(() => {});
      await lose();
      delete holds.DraftItem;
      await click(/^Add new Sotol$/);
      assert.match(strip(), /Checked in/);
      assert.match(toasts.join(), /checked in already/);
      assert.equal(shelf.size, 0);
      assert.ok(button(/^Add Sotol$/), page());
    });

    test("R-443: never saved, the strip asks as before", async () => {
      unheard(false);
      await lose();
      assert.ok(button(/^Check in Sotol$/), page());
      await click(/^Add new Sotol$/);
      assert.equal(shelf.size, 1);
    });

    test("R-386: opened again, the next is another; each Undo takes one", async () => {
      unheard();
      holds.DraftItem = new Promise<void>(() => {});
      await lose();
      delete holds.DraftItem;
      await click(/^Check in Sotol$/);
      assert.match(page(), /Already checked in\. This adds another\./);
      await send();
      assert.equal(of("CheckInNewDrink").length, 1);
      const [log] = of("LogDrink") as { id: string; input: Variables }[];
      assert.deepEqual(log.input.item, { type: "WINE", id: "made-1" });
      assert.match(strip(), /Checked in/);
      await click(/^Undo the check-in$/);
      assert.deepEqual(
        (of("DeleteDrinkLog") as { id: string }[]).map(({ id }) => id),
        [log.id],
      );
      assert.equal(draft.status, "CONFIRMED", "its draft stays finished");
      assert.match(strip(), /Checked in/, "the first is still there");
      await click(/^Undo the check-in$/);
      assert.equal(of("UndoBatch").length, 1);
      assert.equal(draft.status, "NEEDS_DETAILS");
      assert.ok(button(/^Add new Sotol$/));
    });

    test("R-443: from a draft's own form: the strip has it, then the camera", async () => {
      unheard();
      draft = {
        itemType: "BEER",
        detectedItemType: "BEER",
        status: "NEEDS_DETAILS",
        cellarId: "home",
        draftFields: { name: "Sotol", attributes: { style: "LAGER" } },
        confirmedFields: ["name", "style"],
      };
      await drawn({
        type: "BEER",
        resumeId: "11111111-1111-4111-8111-111111111111",
      });
      await click(/^Check in$/);
      await sendOver();
      await click(/^Cancel$/);
      assert.equal(document.querySelector('[name="name"]'), null, page());
      assert.match(strip(), /Checked in/);
    });

    test("R-443: opened again and put away, the strip says so", async () => {
      unheard();
      holds.DraftItem = new Promise<void>(() => {});
      await lose();
      delete holds.DraftItem;
      await click(/^Check in Sotol$/);
      await click(/^Cancel$/);
      assert.match(strip(), /Checked in/);
      gone(/^Add new Sotol$/);
    });
  });

  test("checked in, Add puts in a bottle of what it made", async () => {
    await shoot(atBar);
    await click(/^Check in Sotol$/);
    await send();
    await click(/^Add Sotol$/);
    const [add] = of("AddBottles") as { input: Variables }[];
    assert.equal((add.input.item as Variables).id, "made-1");
    assert.equal(shelf.size, 1);
    await click(/^Undo, take/);
    assert.equal(shelf.size, 0);
    assert.equal(draft.status, "CONFIRMED", "the check-in stands");
    assert.match(strip(), /Checked in/);
  });

  test("two taps on that Add put in one bottle", async () => {
    await shoot(atBar);
    await click(/^Check in Sotol$/);
    await send();
    await act(async () => {
      const add = button(/^Add Sotol$/);
      add?.click();
      add?.click();
    });
    await flush();
    assert.equal(of("AddBottles").length, 1);
  });

  test("two taps on Add new put in one bottle, asked for once", async () => {
    await shoot(atBar);
    const before = of("SaveOnboardingDraft").length;
    await act(async () => {
      const add = button(/^Add new Sotol$/);
      add?.click();
      add?.click();
    });
    await flush();
    assert.equal(of("SaveOnboardingDraft").length, before + 1);
    assert.equal(of("ConfirmDrafts").length, 1);
    assert.equal(shelf.size, 1);
  });

  test("Add new at a place, then Undo: it asks again", async () => {
    await shoot(atBar);
    await click(/^Add new Sotol$/);
    assert.equal(shelf.size, 1);
    assert.equal(of("ConfirmDrafts").length, 1);
    await click(/^Undo, take/);
    assert.equal(shelf.size, 0);
    assert.ok(button(/^Check in Sotol$/), page());
    assert.ok(button(/^Add new Sotol$/));
  });
});

describe("Add new, then how many", () => {
  test("R-345: made six, then Undo: the draft is back with six", async () => {
    unknown();
    await shoot();
    await click(/^Add new Sotol$/);
    await click(/Change how many$/);
    await click(/^6 bottles$/);
    await click(/^Make it 6 bottles$/);
    assert.equal(shelf.size, 6);
    await click(/^Undo, take/);
    assert.equal(shelf.size, 0);
    const saved = of("SaveOnboardingDraft").at(-1) as { input: Variables };
    assert.equal(saved.input.quantity, 6);
    assert.equal(draft.quantity, 6);
  });
});

describe("R-400: Make it n, its answer lost", () => {
  /** Carried out, or not, and nobody hears. */
  const losing = (carriedOut: boolean, reads: () => boolean = () => true) => {
    answers = {
      ...base,
      SetBatchBottleCount: (v) => {
        if (carriedOut) base.SetBatchBottleCount?.(v);
        return null;
      },
      BottleBatch: (v) => (reads() ? base.BottleBatch?.(v) : null),
    };
  };
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 100 && !done(); i += 1) await flush();
  };
  const addOne = async () => {
    unknown();
    await shoot();
    await click(/^Add new Sotol$/);
    assert.equal(shelf.size, 1);
  };

  test("the six are in: the strip says six", async () => {
    await addOne();
    losing(true);
    await click(/Change how many$/);
    await click(/^6 bottles$/);
    await click(/^Make it 6 bottles$/);
    await until(() => button(/^6 bottles added/) !== undefined);
    assert.equal(shelf.size, 6);
    assert.ok(button(/^6 bottles added/), page());
    gone(/^Cancel$/);
  });

  test("they are not: it says so, and Cancel says one", async () => {
    await addOne();
    losing(false);
    await click(/Change how many$/);
    await click(/^6 bottles$/);
    await click(/^Make it 6 bottles$/);
    await until(() => /Couldn’t save/.test(page()));
    assert.match(page(), /1 bottle added/);
    await click(/^Cancel$/);
    assert.equal(shelf.size, 1);
    assert.ok(button(/^1 bottle added/), page());
  });

  test("nobody can say: no number until the server does", async () => {
    await addOne();
    let answering = false;
    losing(true, () => answering);
    await click(/Change how many$/);
    await click(/^6 bottles$/);
    await click(/^Make it 6 bottles$/);
    await until(() => toasts.length > 0);
    assert.match(toasts.join(), /Checking how many are in/);
    assert.match(strip(), /Added to Home Cellar/);
    assert.doesNotMatch(page(), /\d bottles?/);
    answering = true;
    await until(() => button(/^6 bottles added/) !== undefined);
    assert.ok(button(/^6 bottles added/), page());
  });
});

describe("R-401: Not this, after choosing how many", () => {
  test("Add new adds as many", async () => {
    answers = {
      ...base,
      ResolveOnboardingCandidate: () => ({
        resolveItemOnboardingCandidate: {
          __typename: "ItemOnboardingCandidateResolution",
          item: null,
        },
      }),
    };
    draft = {
      defaults: { name: "Boon", wine: { style: "RED", vintage: 2019 } },
      candidates: {
        __typename: "C",
        edges: [
          {
            __typename: "E",
            node: {
              __typename: "N",
              confidence: 0.95,
              item: wine("c1", "Boon Oude"),
            },
          },
        ],
      },
    };
    await shoot();
    await click(/^(Finish|Answer)$/);
    assert.match(page(), /Is this it\?/);
    await click(/^6 bottles$/);
    await click(/^Not this$/);
    await click(/^Add new Boon$/);
    assert.equal(shelf.size, 6);
    assert.ok(button(/^6 bottles added/), page());
  });
});

describe("Which one? at a place", () => {
  test("a row names the drink; the strip asks what to do with it", async () => {
    answers = base;
    draft = {
      defaults: { name: "Boon", wine: { style: "RED" } },
      candidates: {
        __typename: "C",
        edges: ["Boon Oude", "Boon Black"].map((name, i) => ({
          __typename: "E",
          node: {
            __typename: "N",
            confidence: 0.5,
            item: wine(`c${i}`, name),
          },
        })),
      },
    };
    await shoot(atBar);
    await click(/^Finish$/);
    gone(/^Add,|^Add$/);
    await click(/^Boon Black/);
    assert.equal(shelf.size, 0);
    await click(/^Check in Boon Black$/);
    await send();
    const [log] = of("LogDrink") as { input: Variables }[];
    assert.deepEqual(log.input.item, { type: "WINE", id: "c1" });
    assert.equal(draft.status, "MATCHED");
  });
});

describe("typed under the name of a drink the catalog has (R-441)", () => {
  const ale = (id: string, vintage: string | null = null) => ({
    ...wine(id, "Ferryman Amber"),
    __typename: "Beer",
    type: "BEER",
    vintage,
  });
  const catalog = (...items: ReturnType<typeof ale>[]) => {
    draft = {};
    answers = {
      ...base,
      OnboardingCatalogMatches: () => ({
        itemSearch: {
          __typename: "ItemSearchConnection",
          edges: items.map((item) => ({
            node: { __typename: "ItemSearchResult", distance: null, item },
          })),
        },
      }),
    };
  };
  const put = async (name: string, value: string) => {
    const field = document.querySelector<HTMLInputElement | HTMLSelectElement>(
      `[name="${name}"]`,
    );
    assert.ok(field, `${name}: ${page()}`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(field),
        "value",
      )?.set?.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();
  };
  const typed = async (props: Partial<Props> = atBar) => {
    await drawn({ type: "BEER", chooseType: false, ...props });
    await click(/^Type it/);
    await put("name", "ferryman amber");
    await put("attributes.style", "LAGER");
  };
  /** The row under Name comes once typing pauses. */
  const row = async () => {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    await flush();
    return document.querySelector('[data-slot="type-ahead-match"]');
  };
  const isThis = () => document.querySelector('[data-slot="is-this"]');

  test("the match under the name checks in too, and makes nothing", async () => {
    catalog(ale("b1"));
    await typed();
    assert.ok(await row(), page());
    await click(/^Check in, Ferryman Amber$/);
    await sendOver();
    const [log] = of("LogDrink") as { input: Variables }[];
    assert.deepEqual(log?.input.item, { type: "BEER", id: "b1" });
    assert.equal(log?.input.placeId, BAR.id);
    assert.equal(of("CheckInNewDrink").length, 0);
    assert.equal(of("SaveOnboardingDraft").length, 0);
    assert.match(strip(), /Ferryman Amber/);
    assert.match(strip(), /Checked in/);
    assert.equal(document.querySelector('[name="name"]'), null, "the camera");
    // R-613: no photo was taken.
    assert.ok(button(/^Done$/));
  });

  for (const isPhone of [false, true])
    test(`R-623: from a barcode's page on a ${isPhone ? "phone, the code is spent" : "desktop, the page stays up to say it"}`, async () => {
      const { holdPhoneAdd } =
        await import("@/components/capture/add/cold-add");
      const letGo = isPhone ? holdPhoneAdd() : () => {};
      const code = "012345678905";
      window.history.replaceState(null, "", `/add?mode=bottle&barcode=${code}`);
      try {
        catalog(ale("b1"));
        replaced.length = 0;
        await typed({ barcode: code });
        assert.ok(await row(), page());
        await click(/^Check in, Ferryman Amber$/);
        await sendOver();
        assert.match(strip(), /Checked in/);
        assert.ok(button(/^Undo the check-in$/));
        assert.equal(/barcode/.test(window.location.search), !isPhone);
        assert.doesNotMatch(page(), /barcode is saved with it/);
      } finally {
        letGo();
        window.history.replaceState(null, "", "/add");
      }
    });

  test("R-607: its Undo leaves a draft that names it, and asks about it", async () => {
    catalog(ale("b1"));
    await typed();
    assert.ok(await row(), page());
    await click(/^Check in, Ferryman Amber$/);
    await sendOver();
    await click(/^Undo the check-in$/);
    assert.equal(of("ReopenDraft").length, 1);
    const saves = of("SaveOnboardingDraft") as { input: Variables }[];
    assert.partialDeepStrictEqual(saves.at(-1)?.input, {
      itemType: "BEER",
      fields: {
        name: "Ferryman Amber",
        noneOfThese: false,
        match: { type: "BEER", id: "b1" },
      },
    });
  });

  test("the form's Check in asks; yes checks that one in", async () => {
    catalog(ale("b1"));
    await typed();
    await click(/^Check in$/);
    assert.match(isThis()?.textContent ?? "", /Is this it\?/);
    await click(/^Yes: check in, Ferryman Amber$/);
    await sendOver();
    const [log] = of("LogDrink") as { input: Variables }[];
    assert.deepEqual(log?.input.item, { type: "BEER", id: "b1" });
    assert.equal(of("CheckInNewDrink").length, 0);
  });

  test("Add asks too; yes puts in a bottle of that one", async () => {
    catalog(ale("b1"));
    await typed();
    await click(/^Add a beer$/);
    await click(/^Yes: add, Ferryman Amber$/);
    const [add] = of("AddBottles") as { input: Variables }[];
    assert.equal((add?.input.item as Variables | undefined)?.id, "b1", page());
    assert.equal(shelf.size, 1);
    assert.equal(of("ConfirmDrafts").length, 0);
  });

  test("Not this: back on the form, which goes on as typed and asks no more", async () => {
    catalog(ale("b1"));
    await typed();
    await click(/^Check in$/);
    await click(/^Not this$/);
    assert.equal(isThis(), null);
    assert.equal(of("CheckInNewDrink").length, 0);
    assert.equal(await row(), null, "nor under the name");
    await click(/^Check in$/);
    assert.equal(isThis(), null);
    assert.match(page(), /New to the catalog/);
  });

  test("what it was said not to be goes with the save, and the check-in (R-468)", async () => {
    catalog(ale("b1"));
    await typed();
    await click(/^Check in$/);
    await click(/^Not this$/);
    await click(/^Check in$/);
    await sendOver();
    const saves = of("SaveOnboardingDraft") as { input: Variables }[];
    const [made] = of("CheckInNewDrink") as { input: Variables }[];
    for (const input of [...saves.map((s) => s.input), made?.input]) {
      assert.equal((input?.fields as Variables)?.noneOfThese, true);
    }
    assert.ok(saves.length > 0);
  });

  test("and with an Add's save; another name's says nothing", async () => {
    catalog(ale("b1"));
    await typed();
    await click(/^Add a beer$/);
    await click(/^Not this$/);
    await click(/^Add a beer$/);
    const saves = () =>
      (of("SaveOnboardingDraft") as { input: { fields: Variables } }[]).map(
        ({ input }) => input.fields.noneOfThese,
      );
    assert.deepEqual(saves(), [true], page());
  });

  test("a name typed after it is another drink's", async () => {
    catalog(ale("b1"));
    await typed();
    await click(/^Add a beer$/);
    await click(/^Not this$/);
    await put("name", "Something else");
    await click(/^Add a beer$/);
    const [save] = of("SaveOnboardingDraft") as {
      input: { fields: Variables };
    }[];
    assert.equal(save?.input.fields.noneOfThese, false);
  });

  describe("with a code in hand (R-469, LB28)", () => {
    const CODE = "00036000291452";
    const TYPED = "036000291452";
    const at = (query: string) =>
      window.history.replaceState(null, "", `/add${query}`);
    afterEach(() => at(""));
    const LOST =
      "This beer was already in the catalog. Your barcode wasn’t saved.";
    /** The catalog's one, with the code it has; `mine` can be given one. */
    const coded = (held: string | null, mine = true) => {
      catalog(ale("b1"));
      answers = {
        ...answers,
        ItemSummary: () => ({
          item: {
            __typename: "QueryItemSuccess",
            data: { __typename: "Beer", id: "b1", barcode: held },
          },
        }),
        EnsureBarcode: (v) => ({
          ensureBarcode: {
            __typename: "Barcode",
            barcodeCode: v.code,
            type: null,
          },
        }),
        LinkBarcodeItem: (v) => ({
          linkBarcodeItem: mine
            ? {
                __typename: "LinkedBarcodeItem",
                barcodeCode: v.code,
                outboxRowId: "1",
                item: { __typename: "Beer", id: "b1", type: "BEER", name: "x" },
              }
            : { __typename: "ActorError", code: "FORBIDDEN", message: "no" },
        }),
      };
    };
    const typeCode = async () => {
      const labels = [...document.querySelectorAll("label")];
      const id = labels.find((l) => l.textContent === "Barcode")?.htmlFor;
      const field = document.getElementById(id ?? "") as HTMLInputElement;
      assert.ok(field, page());
      await act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set?.call(field, TYPED);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await flush();
    };
    const said = () => toasts.filter((line) => /barcode/.test(line));
    const ways: [string, () => Promise<void>][] = [
      [
        "Yes: add",
        async () => {
          await click(/^Add a beer$/);
          await click(/^Yes: add, Ferryman Amber$/);
        },
      ],
      [
        "Add on the row under the name",
        async () => {
          assert.ok(await row(), page());
          await click(/^Add, Ferryman Amber$/);
        },
      ],
      [
        "Yes: check in",
        async () => {
          await click(/^Check in$/);
          await click(/^Yes: check in, Ferryman Amber$/);
          await sendOver();
        },
      ],
    ];
    const hands: [string, () => Promise<void>][] = [
      [
        "typed",
        async () => {
          await typed({});
          await typeCode();
        },
      ],
      [
        "scanned",
        async () => {
          at(`?barcode=${TYPED}`);
          await typed({ barcode: TYPED });
        },
      ],
    ];
    for (const [way, go] of ways) {
      for (const [how, open] of hands) {
        test(`${way}: a ${how} one goes on the person's own drink`, async () => {
          coded(null);
          await open();
          await go();
          await flush();
          assert.deepEqual(of("LinkBarcodeItem"), [
            { code: CODE, itemId: "b1", itemType: "BEER" },
          ]);
          assert.deepEqual(said(), []);
        });

        test(`${way}: a ${how} one it can't take is said once`, async () => {
          coded(null, false);
          await open();
          await go();
          await flush();
          assert.deepEqual(said(), [LOST]);
        });
      }
    }

    describe("a typed description (R-511)", () => {
      const DETAILS =
        "This beer was already in the catalog. Your details weren’t saved.";
      const lines = () => toasts.filter((line) => /already in/.test(line));
      const heldAs = (description: string | null, mine: boolean) => {
        coded(null, mine);
        const { ItemSummary } = answers;
        answers.ItemSummary = (v) => {
          const { item } = (ItemSummary?.(v) ?? {}) as {
            item: { data: object };
          };
          return {
            item: { ...item, data: { ...item.data, description } },
          };
        };
      };
      for (const [way, go] of ways) {
        for (const mine of [true, false]) {
          test(`${way}: said once (${mine ? "own" : "someone else's"})`, async () => {
            heldAs(null, mine);
            await typed({});
            await put("description", "Gift from a friend");
            await go();
            await flush();
            assert.deepEqual(lines(), [DETAILS]);
          });
        }
        test(`${way}: nothing for one the drink has`, async () => {
          heldAs("Gift from a friend", true);
          await typed({});
          await put("description", "Gift from a friend");
          await go();
          await flush();
          assert.deepEqual(lines(), []);
        });
      }

      test("with a code it can't take either, one line for both", async () => {
        heldAs(null, false);
        await typed({});
        await typeCode();
        await put("description", "Gift from a friend");
        await ways[0]?.[1]();
        await flush();
        assert.deepEqual(lines(), [
          "This beer was already in the catalog. Your barcode and details weren’t saved.",
        ]);
      });
    });

    test("one that has another code keeps it, and it is said", async () => {
      coded("4006381333931");
      await hands[0]?.[1]();
      await ways[0]?.[1]();
      await flush();
      assert.deepEqual(of("LinkBarcodeItem"), []);
      assert.deepEqual(said(), [LOST]);
    });

    test("one that has this code says nothing", async () => {
      coded(CODE);
      await hands[0]?.[1]();
      await ways[0]?.[1]();
      await flush();
      assert.deepEqual(of("LinkBarcodeItem"), []);
      assert.deepEqual(said(), []);
    });
  });

  test("with two of the name, it can't say which, so it isn't asked", async () => {
    catalog(ale("b1"), ale("b2"));
    await typed();
    await click(/^Check in$/);
    assert.equal(isThis(), null);
    assert.match(page(), /New to the catalog/);
  });

  test("away from a bar the match offers both as well", async () => {
    catalog(ale("b1"));
    await typed({});
    assert.ok(await row());
    assert.ok(button(/^Check in, Ferryman Amber$/));
    assert.ok(button(/^Add, Ferryman Amber$/));
  });
});

describe("the rest of the visit", () => {
  test("after one Add, the next photo lands as at home", async () => {
    known();
    await shoot(atBar);
    await click(/^Add Ridge$/);
    draft = {
      defaults: { name: "Ridge", wine: { style: "RED", vintage: 2019 } },
    };
    await pickPhoto();
    assert.equal(shelf.size, 2);
  });

  test("a read short of sure: its form checks in, then the camera", async () => {
    unknown();
    draft = {
      defaults: { name: "Sotol", beer: { style: "LAGER" } },
      itemType: "BEER",
      detectedItemType: "BEER",
      confidence: 0.4,
    };
    await shoot({
      ...atBar,
      readNow: { photo: "data:image/jpeg;base64,/9j/AA==", itemType: "BEER" },
    });
    draft = {
      ...draft,
      cellarId: "home",
      draftFields: { name: "Sotol", attributes: { style: "LAGER" } },
      confirmedFields: ["name", "style"],
    };
    await click(/^Finish$/);
    const field = document.querySelector<HTMLInputElement>('[name="name"]');
    assert.ok(field, page());
    // Pressed from inside a field, the button stays under the finger: a blur
    // here would bring the count row back and move it.
    await act(async () => field.focus());
    const press = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    await act(async () => button(/^Check in$/)?.dispatchEvent(press));
    assert.ok(press.defaultPrevented);
    await click(/^Check in$/);
    assert.match(page(), /New to the catalog/);
    assert.equal(of("CheckInNewDrink").length, 0);
    await sendOver();
    const [made] = of("CheckInNewDrink") as { input: Variables }[];
    assert.equal((made?.input.fields as Variables)?.name, "Sotol");
    assert.equal(document.querySelector('[name="name"]'), null, "the camera");
    assert.match(strip(), /Sotol/);
    assert.match(strip(), /Checked in/);
  });

  test("Is this it? at a place: the pick waits for its answer", async () => {
    answers = base;
    draft = {
      defaults: { name: "Boon", wine: { style: "RED", vintage: 2019 } },
      candidates: {
        __typename: "C",
        edges: [
          {
            __typename: "E",
            node: {
              __typename: "N",
              confidence: 0.9,
              item: wine("c1", "Boon Oude"),
            },
          },
        ],
      },
    };
    await shoot(atBar);
    await click(/^Finish$/);
    await click(/^It’s the/);
    assert.equal(shelf.size, 0);
    assert.ok(button(/^Check in Boon Oude$/), page());
    await click(/^Add Boon Oude$/);
    assert.equal(shelf.size, 1);
  });
});

describe("a draft with a code, filed as a drink the catalog has (R-469)", () => {
  const LOST =
    "This wine was already in the catalog. Your barcode wasn’t saved.";
  const said = () => toasts.filter((line) => /barcode/.test(line));
  const candidate = (id: string, name: string) => ({
    __typename: "E",
    node: { __typename: "N", confidence: 0.9, item: wine(id, name) },
  });
  const likes = (...edges: ReturnType<typeof candidate>[]) => {
    answers = {
      ...base,
      ResolveOnboardingCandidate: () => ({
        resolveItemOnboardingCandidate: {
          __typename: "ItemOnboardingCandidateResolution",
        },
      }),
    };
    draft = {
      barcode: "036000291452",
      defaults: { name: "Boon", wine: { style: "RED", vintage: 2019 } },
      candidates: { __typename: "C", edges },
    };
  };

  test("a known photo's Add and Check in", async () => {
    for (const name of [/^Add Ridge$/, /^Check in Ridge$/]) {
      toasts.length = 0;
      known();
      draft = { ...draft, barcode: "036000291452" };
      await shoot(atBar);
      await click(name);
      if (name.source.includes("Check")) await send();
      await flush();
      assert.deepEqual(said(), [LOST], name.source);
      await act(async () => root.render(null));
    }
  });

  test("Is this it?, added at once", async () => {
    likes(candidate("c1", "Boon Oude"));
    await shoot();
    await click(/^Finish$/);
    await click(/^Yes: add/);
    await flush();
    assert.equal(shelf.size, 1, page());
    assert.deepEqual(said(), [LOST]);
  });

  test("Which one?, added at once", async () => {
    likes(candidate("c1", "Boon Oude"), candidate("c2", "Boon Kriek"));
    await shoot();
    await click(/^Finish$/);
    await click(/Boon Oude/);
    await flush();
    assert.equal(shelf.size, 1, page());
    assert.deepEqual(said(), [LOST]);
  });

  test("a new drink's check-in that went on the catalog's", async () => {
    for (const status of ["MATCHED", "CONFIRMED"]) {
      toasts.length = 0;
      unknown();
      draft = { ...draft, barcode: "036000291452" };
      await shoot(atBar);
      const { CheckInNewDrink } = answers;
      answers = {
        ...answers,
        CheckInNewDrink: (v) => {
          const made = CheckInNewDrink?.(v);
          draft = { ...draft, status, itemId: "made-1" };
          return made;
        },
      };
      await click(/^Check in Sotol$/);
      await send();
      await flush();
      assert.deepEqual(
        said(),
        [status === "MATCHED" ? LOST : "Your barcode wasn’t saved."],
        status,
      );
      await act(async () => root.render(null));
    }
  });
});

describe("where and when it was (R-374)", () => {
  const PUB = { id: "bar-2", name: "The Other Bar" };
  const TAKEN = "2026-12-12T20:00:00.000Z";
  const DRAFT = "11111111-1111-4111-8111-111111111111";
  const logs = () => of("LogDrink") as { input: Variables }[];
  const saved = (facts: Variables) => {
    draft = {
      itemType: "BEER",
      detectedItemType: "BEER",
      status: "NEEDS_DETAILS",
      cellarId: "home",
      draftFields: { name: "Sotol", attributes: { style: "LAGER" } },
      confirmedFields: ["name", "style"],
      ...facts,
    };
  };
  beforeEach(known);

  test("a photo waiting since another bar is checked in there", async () => {
    await shoot(atBar);
    await shoot({ waits: true, contextPlace: PUB });
    await click(/^Check in Ridge$/);
    assert.match(page(), /Lakeside Tap House/);
    await send();
    assert.equal(logs()[0]?.input.placeId, BAR.id);
  });

  test("and away from both", async () => {
    await shoot(atBar);
    await shoot();
    await click(/^Check in Ridge$/);
    await send();
    assert.equal(logs()[0]?.input.placeId, BAR.id);
  });

  describe("a photo that landed in the cellar (R-440)", () => {
    const realNow = Date.now;
    afterEach(() => {
      Date.now = realNow;
    });
    /** One carried in, as the desktop's webcam hands it over. */
    const carried = async (props: Partial<Props>) => {
      await drawn({ initialPhoto: readNow.photo, ...props });
      await click(/^Read this label$/);
      await flush();
    };
    const checkIn = async () => {
      await click(/^Check in Ridge$/);
      await send();
      return logs()[0]?.input;
    };

    test("at a shop", async () => {
      await shoot({ contextPlace: PUB });
      assert.equal(shelf.size, 1);
      assert.equal((await checkIn())?.placeId, PUB.id);
    });

    test("the second photo at a bar, after an Add", async () => {
      await shoot(atBar);
      await click(/^Add Ridge$/);
      known();
      await pickPhoto();
      assert.equal(shelf.size, 2);
      const input = await checkIn();
      assert.equal(input?.placeId, BAR.id);
      assert.equal(input?.drankAt, undefined, "picked from the library: Now");
    });

    test("from the webcam, checked in hours later", async () => {
      const taken = new Date(realNow()).toISOString();
      await carried({ contextPlace: BAR, initialPhotoTakenAt: taken });
      assert.equal(shelf.size, 1);
      Date.now = () => realNow() + 3 * 60 * 60 * 1000;
      const input = await checkIn();
      assert.equal(input?.placeId, BAR.id);
      assert.equal(input?.drankAt, taken);
    });

    test("picked from the library, it stays Now", async () => {
      await carried({ contextPlace: BAR });
      Date.now = () => realNow() + 3 * 60 * 60 * 1000;
      const input = await checkIn();
      assert.equal(input?.placeId, BAR.id);
      assert.equal(input?.drankAt, undefined);
    });
  });

  test("a draft finished later: its own place and time", async () => {
    saved({
      photoTakenAt: TAKEN,
      place: { __typename: "Place", ...BAR, displayName: null },
    });
    await drawn({ type: "BEER", resumeId: DRAFT, contextPlace: PUB });
    await click(/^Check in$/);
    await sendOver();
    const [made] = of("CheckInNewDrink") as { input: Variables }[];
    const input = made?.input.log as Variables;
    assert.equal(input.placeId, BAR.id, page());
    assert.equal(input.drankAt, TAKEN);
  });

  test("one with no place takes none", async () => {
    saved({ photoTakenAt: TAKEN, place: null });
    await drawn({ type: "BEER", resumeId: DRAFT, contextPlace: PUB });
    await click(/^Check in$/);
    await sendOver();
    const [made] = of("CheckInNewDrink") as { input: Variables }[];
    const input = made?.input.log as Variables;
    assert.equal(input.drankAt, TAKEN);
    assert.equal(input.placeId, undefined);
  });
});

describe("an earlier visit (R-375)", () => {
  test("what it added doesn't stop the waiting on this one", async () => {
    known();
    await shoot();
    assert.equal(shelf.size, 1, "at home it lands");
    await drawn({ readNow }, false);
    known();
    await drawn({ readNow, ...atBar });
    await pickPhoto();
    assert.equal(shelf.size, 1);
    assert.ok(button(/^Add Ridge$/), page());
    // The first Add of this visit still ends it.
    await click(/^Add Ridge$/);
    known();
    await pickPhoto();
    assert.equal(shelf.size, 3);
  });
});

describe("its draft is still being saved (R-376)", () => {
  test("the sheet opens at once, and waits to send", async () => {
    known();
    let done = () => {};
    holds.SaveOnboardingDraft = new Promise<void>((resolve) => {
      done = resolve;
    });
    await shoot(atBar);
    await click(/^Check in Ridge$/);
    await send();
    assert.ok(button(/^Checking in$/), page());
    assert.equal(of("LogDrink").length, 0);
    await act(async () => done());
    await flush();
    assert.equal(of("LogDrink").length, 1);
    assert.match(strip(), /Checked in/);
    assert.equal(draft.status, "MATCHED");
  });
});
