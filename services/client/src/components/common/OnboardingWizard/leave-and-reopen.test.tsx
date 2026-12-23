/**
 * The add page around the form: X over a half-typed bottle keeps it in To
 * finish (START-1), and a photo on the strip reopens as its draft, not as a
 * plain camera (CAPTURE-5). Over a stubbed API.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { draftFinishBatchId } from "@cellar-assistant/contracts/batches";
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { batchServer } from "./batch-server.testing";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
delete (Element.prototype as { animate?: unknown }).animate;

/** The page the form is on, or a dialog over. */
let pathname = "/add";
/** Each `replace`, and whether it was made on a sheet's own history entry. */
const replaced: { href: string; onSheet: boolean }[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: (href: string) => {
      const state = window.history.state as { caOverlay?: unknown } | null;
      replaced.push({ href, onSheet: state?.caOverlay !== undefined });
    },
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
}));

const toasts: {
  title: string;
  id?: string | number;
  description?: string;
  undo?: () => void;
  actionLabel?: string;
  keepOnAction?: boolean;
}[] = [];
const notifyModule = await import("@/components/app/notify");
mock.module("@/components/app/notify", () => ({
  ...notifyModule,
  notify: (title: string, options: object = {}) => {
    toasts.push({ title, ...options });
  },
}));

/** Who is signed in. */
let viewer: string | null = null;
const auth = await import("@/lib/api/auth-client");
mock.module("@/lib/api/auth-client", () => ({
  ...auth,
  useSession: () => ({
    session: viewer === null ? null : { user: { id: viewer } },
    status: "ready",
  }),
}));

let refreshed = 0;
mock.module("@/hooks/useBackgroundRefresh", () => ({
  useBackgroundRefresh: () => () => {
    refreshed += 1;
  },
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

type Sent = { operationName: string; variables: Record<string, unknown> };
const sent: Sent[] = [];
let read: Record<string, unknown> = {};
let saveRefused = false;
/** What each save waits for. */
let savesWait: Promise<void> | undefined;
/** The session ended: every save is refused as a signed-out one. */
let signedOut = false;
/** The bottles in the cellar, by id: the same id twice is one bottle. */
const shelf = new Set<string>();
/** What a bottle added here holds; any other holds Tempier. */
const shelfItems = new Map<string, { id: string; type: string }>();
let adds = 0;
/** Every bottle in it answers, but its answer is lost on the way back. */
let addAnswersLost = false;
/** Reads of the shelf get no answer. */
let shelfDown = false;
/** The finish goes through, but its answer is lost on the way back. */
let confirmAnswerLost = false;
/** The drafts a finish closed. */
const finished = new Set<unknown>();
/** What the server holds of one draft, over what every one answers. */
const drafts = new Map<unknown, Record<string, unknown>>();
/** The add with this number is refused, once. */
let addFailsAt = 0;
/** How many of the added bottles were opened before Undo. */
let openedSince = 0;
/** The network is down: every request throws, as `fetch` does. */
let down = false;
/** This cellar is not one the viewer may add to: the server says "absent". */
let refusedCellarId = "";
let wantRefused = false;
/** The label read ends without a drink, for this reason. */
let readFails: "LOOKS_LIKE_MENU" | "NOTHING_READ" | null = null;
const notFound = {
  __typename: "NotFoundError",
  code: "NOT_FOUND",
  reason: null,
  retryAt: null,
  message: "no such cellar",
};
const online = async (yes: boolean) => {
  down = !yes;
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => yes,
  });
  await act(async () => {
    window.dispatchEvent(new Event(yes ? "online" : "offline"));
  });
  await flush();
};
const session = (id: unknown) => ({
  __typename: "ItemOnboarding",
  id,
  itemType: "WINE",
  status: "COMPLETED",
  defaults: null,
  confidence: 0.9,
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
  detectedItemType: null,
  duplicateChecked: false,
  candidates: { __typename: "C", edges: [] },
  ...read,
  ...drafts.get(id),
  ...(finished.has(id) ? { status: "CONFIRMED" } : {}),
});
const lookAlike = (i: number, name: string) => ({
  __typename: "Wine",
  id: `w${i}`,
  type: "WINE",
  name,
  vintage: null,
  brands: { __typename: "B", edges: [] },
  myBottles: { __typename: "M", edges: [] },
  images: { __typename: "I", edges: [] },
});
/** Adds go in as batches: the shelf's side of one. */
const batches = batchServer({
  put: (id, item) => {
    shelf.add(id);
    shelfItems.set(id, item);
  },
  take: (ids) => ids.slice(openedSince).filter((id) => shelf.delete(id)),
  refuses: (cellarId) => cellarId === refusedCellarId,
  drafts: {
    // As the last save left it.
    claim: (id) => {
      const { quantity = 1, cellarId } = (sent.findLast(
        (s) => s.operationName === "SaveOnboardingDraft",
      )?.variables.input ?? {}) as { quantity?: number; cellarId?: string };
      if (cellarId === undefined) return null;
      const reopens = Number(read.reopenCount ?? 0);
      if (shelf.has(draftBottleId(id, reopens, 0))) return null;
      finished.add(id);
      return {
        cellarId,
        item: { id: "w1", type: "WINE" },
        bottleIds: Array.from({ length: quantity }, (_, n) =>
          draftBottleId(id, reopens, n),
        ),
      };
    },
    reopen: (id) => {
      finished.delete(id);
      read = {
        ...read,
        status: "NEEDS_DETAILS",
        reopenCount: Number(read.reopenCount ?? 0) + 1,
      };
    },
  },
});
/** The batch a draft is added as. */
const batchOf = (draftId: string, reopenCount = 0, nth = 0) =>
  (nth === 0
    ? batches.batches.get(draftFinishBatchId(draftId, reopenCount))
    : undefined) ??
  batches.batches.get(draftBottleId(draftId, reopenCount, 127 - nth));
/** What is in is what the draft's own batch put there, and nothing else. */
const assertOnlyBatch = (draftId: string, bottles: number, reopenCount = 0) => {
  assert.equal(shelf.size, bottles);
  assert.deepEqual(
    [...shelf].sort(),
    batchOf(draftId, reopenCount)
      ?.entries.filter(({ status }) => status === "DONE")
      .map(({ id }) => id)
      .sort(),
  );
};
/** The batches an Undo asked to take back. */
const undone = () =>
  sent
    .filter((s) => s.operationName === "UndoBatch")
    .map((s) => s.variables.id);
/** What each add of bottles asked for. */
/** The drafts finished with their bottles in one go. */
const finishesSent = () =>
  sent
    .filter((s) => s.operationName === "ConfirmDrafts")
    .map((s) => {
      const { only, expectedBottles } = s.variables.input as {
        only: [string];
        expectedBottles: number;
      };
      return { id: only[0], quantity: expectedBottles };
    });
/** The cellars bottles went into, an add at a time. */
const filedInto = () =>
  [...batches.batches.values()].map(({ cellarId }) => cellarId);
const addsSent = () =>
  sent
    .filter((s) => s.operationName === "AddBottles")
    .map(
      (s) =>
        s.variables.input as {
          batchId: string;
          cellarId: string;
          quantity: number;
          item: { id: string };
        },
    );
const answers: Record<string, (v: Record<string, unknown>) => unknown> = {
  ...batches.answers,
  AddBottles: (v) => {
    adds += 1;
    if (adds === addFailsAt) return { answer: notFound };
    const answer = batches.answers.AddBottles(v);
    return addAnswersLost ? {} : answer;
  },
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
  OnboardingStart: (v) => ({
    startItemOnboarding:
      readFails !== null
        ? { ...notFound, code: "VALIDATION", reason: readFails }
        : refusedCellarId !== "" &&
            (v.input as { cellarId?: string }).cellarId === refusedCellarId
          ? notFound
          : session(v.onboardingId),
  }),
  // R-6: the server files an Add new just after it answers.
  ConfirmNeedsDetailsDraft: (v) => ({
    confirmItemOnboarding: shelf.has(
      draftBottleId(String(v.onboardingId), Number(read.reopenCount ?? 0)),
    )
      ? { ...notFound, __typename: "ConflictError", code: "CONFLICT" }
      : {
          __typename: "ConfirmedItemOnboarding",
          onboardingId: v.onboardingId,
          itemType: "WINE",
          itemId: "wine-1",
          cellarItemId: "ci-new",
          cellarItemIds: ["ci-new"],
        },
  }),
  ConfirmDrafts: (v) => {
    const answer = batches.answers.ConfirmDrafts(v);
    return confirmAnswerLost ? {} : answer;
  },
  RemoveItemFromCellar: () => ({
    removeItemFromCellar: {
      ...notFound,
      message: "cellar_item ci-new is not in cellar home",
    },
  }),
  WhichOne: (v) => ({ itemOnboarding: session(v.onboardingId) }),
  DraftNow: (v) => ({ itemOnboarding: session(v.onboardingId) }),
  DraftItem: (v) => ({
    itemOnboarding: { ...session(v.onboardingId), itemId: "wine-1" },
  }),
  MovedBottle: (v) =>
    shelfDown
      ? {}
      : {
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
                        item: { __typename: "Wine", id: "w1", type: "WINE" },
                      }
                    : null,
                },
              },
            ],
          },
        },
  DraftBottles: (v) => ({
    myCellars: {
      __typename: "CellarConnection",
      edges: [
        {
          node: {
            __typename: "Cellar",
            id: "home",
            ...Object.fromEntries(
              [0, 1, 2, 3, 4, 5].map((n) => {
                const id = String(v[`id${n}`]);
                const held = shelfItems.get(id) ?? { id: "w1", type: "WINE" };
                return [
                  `bottle${n}`,
                  shelf.has(id)
                    ? {
                        __typename: "CellarItem",
                        id,
                        item: { __typename: "Wine", name: "Tempier", ...held },
                      }
                    : null,
                ];
              }),
            ),
          },
        },
      ],
    },
  }),
  // The server's: a finished draft answers as finished, and writes nothing.
  // An open draft whose bottles are in a cellar is refused (WM-1).
  ConfirmItemOnboarding: (v) => {
    const alreadyFinished = read.status === "CONFIRMED";
    if (
      !alreadyFinished &&
      shelf.has(draftBottleId(String(v.onboardingId), read.reopenCount ?? 0))
    ) {
      return {
        confirmItemOnboarding: {
          ...notFound,
          __typename: "ConflictError",
          code: "CONFLICT",
        },
      };
    }
    if (confirmAnswerLost) {
      read = { ...read, status: "CONFIRMED" };
      return {};
    }
    return {
      confirmItemOnboarding: {
        __typename: "ConfirmedItemOnboarding",
        itemType: "BEER",
        itemId: "beer-1",
        cellarItemId: null,
        created: true,
        alreadyFinished,
      },
    };
  },
  ReferenceOptions: () =>
    Object.fromEntries(
      [
        "country",
        "wineStyle",
        "wineVariety",
        "beerStyle",
        "spiritType",
        "coffeeCultivar",
        "sakeCategory",
        "sakeType",
        "sakeRiceVariety",
        "teaCategory",
      ].map((kind) => [
        kind,
        {
          __typename: "ReferenceRowConnection",
          pageInfo: { hasNextPage: false, endCursor: null },
          edges: ["RED", "LAGER"].map((value) => ({
            node: { value, comment: null },
          })),
        },
      ]),
    ),
  ItemSummary: () => ({
    item: { __typename: "QueryItemSuccess", data: { __typename: "Beer" } },
  }),
  SetWantToTry: (v) => ({
    setWantToTry: wantRefused
      ? notFound
      : {
          __typename: "SetWantToTryPayload",
          wantToTry: v.wantToTry,
          item: null,
          place: null,
          recipe: null,
        },
  }),
  TakeBackCellarItems: (v) => {
    const asked = v.cellarItemIds as string[];
    const ids = asked.slice(openedSince);
    for (const id of ids) shelf.delete(id);
    return {
      takeBackCellarItems: {
        __typename: "TakenBackCellarItems",
        removedIds: ids,
        keptIds: asked.slice(0, openedSince),
        missingIds: [],
      },
    };
  },
  AttachItemImage: () => ({
    attachItemImage: { __typename: "ItemImage", id: "img-1" },
  }),
  ReopenDraft: (v) => {
    read = { ...read, status: "NEEDS_DETAILS" };
    return { reopenDraft: session(v.onboardingId) };
  },
  SaveOnboardingDraft: (v) => ({
    saveDraft: signedOut
      ? { ...notFound, reason: "SIGNED_OUT" }
      : ["CONFIRMED", "MATCHED"].includes(
            String(
              session((v.input as { onboardingId?: string }).onboardingId)
                .status,
            ),
          )
        ? { ...notFound, __typename: "ConflictError", code: "CONFLICT" }
        : saveRefused ||
            (refusedCellarId !== "" &&
              (v.input as { cellarId?: string }).cellarId === refusedCellarId)
          ? {
              __typename: "NotFoundError",
              code: "NOT_FOUND",
              reason: null,
              retryAt: null,
              message: "no such onboarding",
            }
          : session((v.input as { onboardingId?: string }).onboardingId),
  }),
  DiscardNeedsDetailsDraft: (v) => ({ discardDraft: session(v.onboardingId) }),
};
globalThis.fetch = (async (url: unknown, init?: { body?: unknown }) => {
  if (down) throw new TypeError("Failed to fetch");
  if (String(url).includes("/upload/")) return new Response(null);
  if (!String(url).includes("/api/graphql")) {
    return new Response(null, { status: 404 });
  }
  const body = JSON.parse(String(init?.body ?? "{}")) as {
    query?: string;
    operationName?: string;
    variables?: Record<string, unknown>;
  };
  const operationName =
    body.operationName ??
    /(?:mutation|query)\s+(\w+)/.exec(body.query ?? "")?.[1] ??
    "";
  const variables = body.variables ?? {};
  sent.push({ operationName, variables });
  if (operationName === "SaveOnboardingDraft") await savesWait;
  // `None of these`, taken: the look-alikes go.
  if (/resolveItemOnboardingCandidate/.test(body.query ?? "")) {
    read = { ...read, candidates: { __typename: "C", edges: [] } };
    return new Response(
      JSON.stringify({
        data: {
          resolveItemOnboardingCandidate: {
            __typename: "ItemOnboardingCandidateResolution",
          },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }
  return new Response(
    JSON.stringify({ data: answers[operationName]?.(variables) ?? {} }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

const { act, Activity } = await import("react");
type ReactNode = import("react").ReactNode;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { ItemOnboarding } = await import("./ItemOnboarding");
const { CaptureScope } = await import("@/components/capture/CaptureChrome");
const { captureDrafts } = await import("@/components/capture/drafts");
const { readDefaults } = await import("./actors/fetchDefaults");
const { resetLayers } = await import("@/components/app/overlays/layers");
const { holdPhoneAdd } = await import("@/components/capture/add/cold-add");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
let closed = 0;
const flush = async () => {
  for (let i = 0; i < 12; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
};
const render = async (node: ReactNode) => {
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    requestPolicy: "network-only",
    preferGetMethod: false,
  });
  await act(async () =>
    root.render(<Provider value={client}>{node}</Provider>),
  );
  await flush();
};
const button = (name: RegExp) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
    name.test(`${b.getAttribute("aria-label") ?? ""}|${b.textContent ?? ""}`),
  );
const click = async (el: HTMLElement | undefined | null, what: string) => {
  assert.ok(el, `${what}: ${document.body.textContent}`);
  await act(async () => el.click());
  await flush();
};
const nameInput = () =>
  document.querySelector<HTMLInputElement>('[name="name"]');
const typeName = async (value: string) => {
  const input = nameInput();
  assert.ok(input, `the form: ${document.body.textContent}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input),
      "value",
    )?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
};
const count = (operation: string) =>
  sent.filter((s) => s.operationName === operation).length;

const close = (
  <button
    type="button"
    onClick={() => {
      closed += 1;
    }}
  >
    Close
  </button>
);

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  sent.length = 0;
  toasts.length = 0;
  replaced.length = 0;
  closed = 0;
  read = {};
  readFails = null;
  saveRefused = false;
  savesWait = undefined;
  signedOut = false;
  refusedCellarId = "";
  wantRefused = false;
  shelf.clear();
  shelfItems.clear();
  batches.reset();
  adds = 0;
  addAnswersLost = false;
  confirmAnswerLost = false;
  finished.clear();
  drafts.clear();
  shelfDown = false;
  addFailsAt = 0;
  openedSince = 0;
  refreshed = 0;
  window.localStorage.clear();
  window.sessionStorage.clear();
  viewer = null;
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  resetLayers();
});

describe("Close over a typed bottle (START-1)", () => {
  const openForm = async () => {
    await render(<ItemOnboarding type="WINE" chooseType leading={close} />);
    await click(button(/Type it/), "Type it");
    assert.ok(nameInput(), `the form: ${document.body.textContent}`);
  };

  test("nothing typed: it just closes", async () => {
    await openForm();
    await click(button(/Close/), "Close");
    assert.equal(closed, 1);
    assert.equal(count("SaveOnboardingDraft"), 0);
  });

  test("typed: it is kept first, then closes, and Discard drops it", async () => {
    await openForm();
    await typeName("Half a name");
    await click(button(/Close/), "Close");
    assert.equal(count("SaveOnboardingDraft"), 1);
    assert.match(
      JSON.stringify(
        sent.find((s) => s.operationName === "SaveOnboardingDraft"),
      ),
      /Half a name/,
    );
    assert.equal(closed, 1);
    const kept = toasts.find((t) => t.title === "Kept in To finish");
    assert.equal(kept?.actionLabel, "Discard");
    kept?.undo?.();
    await flush();
    assert.equal(count("DiscardNeedsDetailsDraft"), 1);
  });

  let answerSave = () => {};
  const slowly = () => {
    savesWait = new Promise((resolve) => {
      answerSave = resolve;
    });
  };
  const keptSaid = () =>
    toasts.filter((t) => t.title === "Kept in To finish").length;

  test("R-556: X again while it is kept leaves now, and only once", async () => {
    await openForm();
    await typeName("Half a name");
    slowly();
    await click(button(/Close/), "Close");
    assert.equal(closed, 0);
    await click(button(/Close/), "Close");
    assert.equal(closed, 1);
    await click(button(/Close/), "Close");
    answerSave();
    await flush();
    await click(button(/Close/), "Close");
    assert.equal(closed, 1);
    assert.equal(count("SaveOnboardingDraft"), 1);
    assert.equal(keptSaid(), 1);
  });

  test("R-556: X, then Back while it is kept: it is kept, and nothing goes back again", async () => {
    const page = (mode: "visible" | "hidden") =>
      render(
        <Activity mode={mode}>
          <ItemOnboarding type="WINE" chooseType leading={close} />
        </Activity>,
      );
    await page("visible");
    await click(button(/Type it/), "Type it");
    await typeName("Half a name");
    slowly();
    await click(button(/Close/), "Close");
    await page("hidden");
    answerSave();
    await flush();
    assert.equal(closed, 0);
    assert.equal(count("SaveOnboardingDraft"), 1);
    assert.equal(keptSaid(), 1);
    // The next visit is a new bottle, not the one kept.
    await page("visible");
    assert.notEqual(nameInput()?.value, "Half a name");
  });

  test("X never has the router write /add again: it would undo the leaving (R-509)", async () => {
    // Next's own entries carry `__NA`, and it draws any write that doesn't.
    window.history.replaceState({ __NA: true }, "", "/add?mode=bottle");
    const real = window.history.replaceState;
    const drawn: unknown[] = [];
    const addresses: string[] = [];
    window.history.replaceState = (state, unused, url) => {
      if (state?.__NA !== true) drawn.push(url);
      addresses.push(String(url));
      real.call(window.history, state, unused, url);
    };
    try {
      await openForm();
      await typeName("Half a name");
      await click(button(/Close/), "Close");
      assert.equal(closed, 1);
      assert.deepEqual(drawn, []);
      assert.deepEqual(addresses, [
        "/add?mode=bottle&typing=1",
        "/add?mode=bottle",
      ]);
      assert.deepEqual(
        toasts.map((t) => t.title),
        ["Kept in To finish"],
      );
    } finally {
      window.history.replaceState = real;
      real.call(window.history, null, "", "/add");
    }
  });

  test("it can't be kept: the form stays with what was typed; the next X leaves", async () => {
    await openForm();
    await typeName("Half a name");
    saveRefused = true;
    await click(button(/Close/), "Close");
    assert.equal(closed, 0);
    assert.equal(nameInput()?.value, "Half a name");
    await click(button(/Close/), "Close");
    assert.equal(closed, 1);
  });
});

/** A finger's tap, at one place. */
const pressAt = async (el: Element | null | undefined, x = 280, y = 700) => {
  assert.ok(el);
  await act(async () => {
    el.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        detail: 1,
      }),
    );
  });
};

describe("a second tap where the sheet stood (R-455)", () => {
  test("it opens nothing on the strip; one a moment later does", async () => {
    read = {
      detectedItemType: "WINE",
      defaults: { name: "Margaux", wine: { style: "RED" } },
      duplicateChecked: true,
      candidates: {
        __typename: "C",
        edges: ["Margaux 2015", "Margaux 2016"].map((name, i) => ({
          __typename: "E",
          node: { __typename: "N", confidence: 0.5, item: lookAlike(i, name) },
        })),
      },
    };
    await render(
      <ItemOnboarding
        type="WINE"
        chooseType
        leading={close}
        readNow={{ photo: "data:image/jpeg;base64,/9j/AA==", itemType: "WINE" }}
      />,
    );
    await flush();
    await click(button(/Which one|Choose/), "Which one?");
    const sheet = () => document.querySelector('[role="dialog"]');
    await pressAt(button(/^Add, Margaux 2015/));
    await flush();
    await flush();
    const body = document.querySelector('[data-slot="capture-strip"] button');
    assert.equal(sheet(), null, "the ask is answered");
    await pressAt(body);
    assert.equal(sheet(), null, "nothing opened");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    await pressAt(body);
    assert.ok(sheet(), "it opens once it can be seen");
  });
});

describe("a photo on the strip reopens as its draft (CAPTURE-5)", () => {
  test("None of these opens the draft's form, not the camera", async () => {
    read = {
      detectedItemType: "WINE",
      defaults: { name: "Margaux", wine: { style: "RED" } },
      duplicateChecked: true,
      candidates: {
        __typename: "C",
        edges: ["Margaux 2015", "Margaux 2016"].map((name, i) => ({
          __typename: "E",
          node: {
            __typename: "N",
            confidence: 0.5,
            item: lookAlike(i, name),
          },
        })),
      },
    };
    await render(
      <ItemOnboarding
        type="WINE"
        chooseType
        leading={close}
        readNow={{ photo: "data:image/jpeg;base64,/9j/AA==", itemType: "WINE" }}
      />,
    );
    await flush();
    const started = sent.find((s) => s.operationName === "OnboardingStart");
    const id = started?.variables.onboardingId;
    assert.ok(id, "the photo was read");
    await click(button(/Which one|Choose/), "Which one?");
    await click(button(/None of these/), "None of these");
    // R-249: on the page's own entry, not the one of the sheet closing.
    assert.deepEqual(replaced, [{ href: `/add?draft=${id}`, onSheet: false }]);
    const last = sent
      .filter((s) => s.operationName === "OnboardingStart")
      .at(-1);
    assert.equal(last?.variables.onboardingId, id);
    assert.ok(nameInput(), `the form: ${document.body.textContent}`);
    assert.ok(
      document.querySelector('img[src="data:image/jpeg;base64,/9j/AA=="]'),
      "its photo is still shown",
    );
  });
});

const SHOT = "data:image/jpeg;base64,/9j/AA==";
const readId = () =>
  sent.filter((s) => s.operationName === "OnboardingStart").at(-1)?.variables
    .onboardingId;
const discarded = () =>
  sent
    .filter((s) => s.operationName === "DiscardNeedsDetailsDraft")
    .map((s) => s.variables.onboardingId);
const shoot = (photo: string, extra: object = {}) =>
  render(
    <ItemOnboarding
      type="WINE"
      chooseType
      leading={close}
      readNow={{ photo, itemType: "WINE" }}
      {...extra}
    />,
  );

describe("R-452: left before the label photo is up", () => {
  const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  const titles = () => toasts.map((toast) => toast.title);
  const settle = async (until: () => boolean) => {
    for (let n = 0; n < 80 && !until(); n += 1) {
      await flush();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 25));
      });
    }
    assert.ok(until(), `${titles().join(" / ")}`);
  };
  /** Shoots, holds the upload, and closes; the return lets it end. */
  const leave = async (fails = 0, routing = false) => {
    read = {
      itemType: "WINE",
      detectedItemType: "WINE",
      defaults: { name: "Ridge Geyserville" },
      confidence: 0.6,
      frontLabelImageId: "file-label",
    };
    const real = globalThis.fetch;
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let failing = fails;
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
      const url = String(args[0] instanceof Request ? args[0].url : args[0]);
      if (url.includes("/upload/")) {
        await held;
        if (failing > 0) {
          failing -= 1;
          throw new TypeError("Failed to fetch");
        }
      }
      return real(...args);
    }) as typeof fetch;
    if (routing) {
      await render(
        <ItemOnboarding type="BEER" chooseType leading={close} routing />,
      );
      const library =
        document.querySelector<HTMLInputElement>('input[type="file"]');
      assert.ok(library, "the camera's picker");
      Object.defineProperty(library, "files", {
        configurable: true,
        value: [new File(["x"], "one.jpg", { type: "image/jpeg" })],
      });
      await act(async () => {
        library.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await flush();
    } else {
      await shoot(PHOTO);
      await flush();
      assert.match(shownText(), /Saving the photo/);
      assert.doesNotMatch(shownText(), /Photo saved/);
    }
    await click(button(/Close/), "Close");
    await act(async () => root.unmount());
    root = createRoot(container);
    return {
      release,
      restore: () => {
        globalThis.fetch = real;
      },
    };
  };
  const asks = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  test("it goes up anyway, once, and is kept: said only when it is", async () => {
    const { release, restore } = await leave();
    assert.deepEqual(titles(), ["Saving the photo"]);
    assert.ok(asks(), "closing the page itself asks");
    release();
    await settle(() => titles().includes("Kept in To finish"));
    restore();
    const ops = sent.map((one) => one.operationName);
    assert.equal(ops.filter((name) => /Upload/.test(name ?? "")).length, 1);
    assert.equal(ops.filter((name) => name === "OnboardingStart").length, 1);
    assert.equal(ops.at(-1), "SaveOnboardingDraft");
    assert.equal(asks(), false);
  });

  for (const strip of [false, true]) {
    test(`R-513: marked until it is up, ${strip ? "from the strip" : "from the camera"}`, async () => {
      const marks = () =>
        Object.keys(localStorage).filter((key) => key.startsWith("ca.photo."));
      Object.defineProperty(navigator, "locks", {
        configurable: true,
        value: {
          request: async (_: string, run: () => Promise<void>) => run(),
        },
      });
      viewer = "ana";
      try {
        const { release, restore } = await leave(0, strip);
        assert.equal(marks().length, 1);
        assert.match(marks()[0] ?? "", /:ana:/);
        release();
        await settle(() => titles().includes("Kept in To finish"));
        restore();
        assert.deepEqual(marks(), []);
      } finally {
        viewer = null;
        Reflect.deleteProperty(navigator, "locks");
      }
    });
  }

  test("so is one still with the photo router, in the kind it says", async () => {
    answers.ClassifyCapturePhoto = () => ({
      classifyCapturePhoto: {
        __typename: "CapturePhotoClassification",
        kind: "LABEL",
        itemType: "WINE",
      },
    });
    const { release, restore } = await leave(0, true);
    assert.deepEqual(titles(), ["Saving the photo"]);
    release();
    await settle(() => titles().includes("Kept in To finish"));
    restore();
    delete answers.ClassifyCapturePhoto;
    const starts = sent.filter(
      (one) => one.operationName === "OnboardingStart",
    );
    assert.equal(starts.length, 1);
    const input = starts[0]?.variables.input as Record<string, unknown>;
    assert.equal(input.itemType, "WINE");
    assert.equal(input.routedItemType, "WINE");
  });

  test("it can't go up: says so, and Try again keeps it", async () => {
    const { release, restore } = await leave(1);
    release();
    await settle(() => titles().at(-1) === "The photo wasn’t saved");
    assert.equal(
      sent.some((one) => one.operationName === "OnboardingStart"),
      false,
    );
    assert.equal(toasts.at(-1)?.actionLabel, "Try again");
    // R-590: what it says next comes under the same id.
    assert.equal(toasts.at(-1)?.keepOnAction, true);
    await act(async () => toasts.at(-1)?.undo?.());
    await settle(() => titles().at(-1) === "Kept in To finish");
    restore();
  });
});

describe("LB36: left while the label is being read", () => {
  const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  const KEPT = ["Reading the label", "Kept in To finish"];
  const titles = () => toasts.map((toast) => toast.title);
  const real = globalThis.fetch;
  /** What is asked of the server, held while its gate is shut. */
  const gates = new Map<string, Promise<void>>();
  const asked: { name: string; keepalive: boolean }[] = [];
  const hold = (operation: string) => {
    let open = () => {};
    gates.set(
      operation,
      new Promise((resolve) => {
        open = resolve;
      }),
    );
    return () => {
      gates.delete(operation);
      open();
    };
  };
  const saves = () =>
    sent
      .filter((s) => /^(SaveOnboardingDraft|KeepRead)$/.test(s.operationName))
      .map((s) => s.variables);
  const starts = () =>
    sent
      .filter((s) => s.operationName === "OnboardingStart")
      .map((s) => s.variables);
  const startsAsked = () =>
    asked.filter((one) => one.name === "OnboardingStart").length;
  const settle = async (until: () => boolean) => {
    for (let n = 0; n < 80 && !until(); n += 1) {
      await flush();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 25));
      });
    }
    assert.ok(
      until(),
      `${titles().join(" / ")} | ${asked.map((one) => one.name).join(" ")}`,
    );
  };
  const leave = async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
  };
  const show = (state: "hidden" | "visible") => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: state,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const matches = () => ({
    itemSearch: {
      __typename: "ItemSearchConnection",
      edges: [
        {
          node: {
            __typename: "ItemSearchResult",
            distance: null,
            item: { ...lookAlike(1, "Ridge Geyserville"), vintage: "2019" },
          },
        },
      ],
    },
  });

  beforeEach(() => {
    asked.length = 0;
    gates.clear();
    read = {
      itemType: "WINE",
      detectedItemType: "WINE",
      defaults: { name: "Ridge Geyserville", vintage: "2019" },
      confidence: 0.95,
      frontLabelImageId: "file-label",
    };
    answers.KeepRead = (v) => ({
      startItemOnboarding: session(v.onboardingId),
      saveDraft: session(v.onboardingId),
    });
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
      const body = String(args[1]?.body ?? "");
      const name = /(?:mutation|query)\s+(\w+)/.exec(body)?.[1] ?? "";
      asked.push({ name, keepalive: args[1]?.keepalive === true });
      await gates.get(name);
      return real(...args);
    }) as typeof fetch;
  });
  afterEach(() => {
    show("visible");
    Reflect.deleteProperty(document, "visibilityState");
    globalThis.fetch = real;
    delete answers.KeepRead;
    delete answers.OnboardingCatalogMatches;
  });

  for (const how of ["the X", "Back or a link"] as const) {
    test(`by ${how}: read once, kept once, and said when it is`, async () => {
      const answer = hold("OnboardingStart");
      await shoot(PHOTO);
      await settle(() => startsAsked() === 1);
      if (how === "the X") await click(button(/Close/), "Close");
      await leave();
      await settle(() => titles().length === 1);
      assert.deepEqual(titles(), KEPT.slice(0, 1));
      assert.equal(saves().length, 0);
      answer();
      await settle(() => titles().length === 2);
      assert.deepEqual(titles(), KEPT);
      assert.equal(toasts.at(-1)?.actionLabel, "View");
      assert.equal(starts().length, 1);
      // Nothing but whose it is: the server says what it became.
      assert.deepEqual(saves(), [{ input: { onboardingId: readId() } }]);
      assert.equal(discarded().length, 0);
      assert.equal(shelf.size, 0);
    });
  }

  test("a read that fails is kept too", async () => {
    const answer = hold("OnboardingStart");
    await shoot(PHOTO);
    await settle(() => startsAsked() === 1);
    await leave();
    readFails = "NOTHING_READ";
    answer();
    await settle(() => titles().length === 2);
    assert.deepEqual(titles(), KEPT);
    assert.equal(saves().length, 1);
  });

  test("so is one the reader broke off: the server has it", async () => {
    const start = answers.OnboardingStart;
    const answer = hold("OnboardingStart");
    await shoot(PHOTO);
    await settle(() => startsAsked() === 1);
    await leave();
    // No data: how a reader's own failure comes back.
    answers.OnboardingStart = () => ({});
    answer();
    await settle(() => titles().length === 2);
    if (start !== undefined) answers.OnboardingStart = start;
    assert.deepEqual(titles(), KEPT);
  });

  test("the page goes to another address, which breaks the read off first: kept", async () => {
    const answer = hold("OnboardingStart");
    await shoot(PHOTO);
    await settle(() => startsAsked() === 1);
    down = true;
    answer();
    // The browser fails the request, and a little later says the page goes.
    await new Promise((resolve) => setTimeout(resolve, 100));
    window.dispatchEvent(new Event("pagehide"));
    for (let n = 0; n < 200; n += 1) await Promise.resolve();
    down = false;
    assert.deepEqual(
      asked.filter((one) => one.name === "KeepRead"),
      [{ name: "KeepRead", keepalive: true }],
    );
    await flush();
  });

  test("left as the read ends: one draft, and no bottle", async () => {
    answers.OnboardingCatalogMatches = matches;
    const looked = hold("OnboardingCatalogMatches");
    await shoot(PHOTO, { cellars: TWO_CELLARS, cellarId: HOME });
    await settle(() =>
      asked.some((one) => one.name === "OnboardingCatalogMatches"),
    );
    await leave();
    looked();
    await settle(() => titles().at(-1) === "Kept in To finish");
    assert.equal(new Set(starts().map((v) => v.onboardingId)).size, 1);
    assert.deepEqual(saves(), [{ input: { onboardingId: readId() } }]);
    assert.equal(shelf.size, 0);
  });

  test("left once the page has gone on with it: leaving adds nothing", async () => {
    read = { ...read, confidence: 0.6 };
    await shoot(PHOTO);
    await settle(() => saves().length === 1);
    await flush();
    await leave();
    await flush();
    assert.deepEqual(titles(), []);
    assert.equal(saves().length, 1);
  });

  test("it can't be kept: says so, and Try again keeps the same draft", async () => {
    const answer = hold("OnboardingStart");
    await shoot(PHOTO);
    await settle(() => startsAsked() === 1);
    await leave();
    signedOut = true;
    answer();
    await settle(() => titles().at(-1) === "The photo wasn’t saved");
    signedOut = false;
    await act(async () => toasts.at(-1)?.undo?.());
    await settle(() => titles().at(-1) === "Kept in To finish");
    assert.equal(new Set(starts().map((v) => v.onboardingId)).size, 1);
  });

  for (const how of ["hidden", "closed"] as const) {
    test(`the page is ${how}: kept once, by a request that outlives it`, async () => {
      const answer = hold("OnboardingStart");
      await shoot(PHOTO);
      await settle(() => startsAsked() === 1);
      if (how === "hidden") show("hidden");
      window.dispatchEvent(new Event("pagehide"));
      await flush();
      const kept = asked.filter((one) => one.name === "KeepRead");
      assert.deepEqual(kept, [{ name: "KeepRead", keepalive: true }]);
      answer();
      await settle(() => starts().length === 1);
      const [start] = starts();
      // The page may go on with it too: that is the same draft.
      assert.deepEqual(saves().slice(0, 1), [
        {
          onboardingId: start?.onboardingId,
          start: start?.input,
          save: { onboardingId: start?.onboardingId },
        },
      ]);
    });
  }

  test("the page goes, and the read moves to another kind: one draft", async () => {
    read = { ...read, detectedItemType: "BEER", defaults: null };
    const answer = hold("OnboardingStart");
    await shoot(PHOTO);
    await settle(() => startsAsked() === 1);
    window.dispatchEvent(new Event("pagehide"));
    answer();
    await settle(() => discarded().length === 1);
    const [first, second] = starts().map((v) => v.onboardingId);
    assert.notEqual(first, second);
    assert.deepEqual(discarded(), [first]);
  });

  test("left as a sure match goes in: its bottle is said, and no draft kept", async () => {
    answers.OnboardingCatalogMatches = matches;
    const added = hold("AddBottles");
    await shoot(PHOTO, { cellars: TWO_CELLARS, cellarId: HOME });
    await settle(() => asked.some((one) => one.name === "AddBottles"));
    await leave();
    added();
    await settle(() => titles().some((title) => /Added/.test(title)));
    assert.equal(shelf.size, 1);
    assert.equal(saves().length, 0);
    assert.equal(count("CloseItemOnboarding"), 1);
    // It had no code, so there is nothing to put on the drink.
    assert.equal(count("EnsureBarcode"), 0);
  });

  test("R-504: left as a sure match goes in, its code goes on the drink or is said", async () => {
    answers.OnboardingCatalogMatches = matches;
    const now = answers.DraftNow;
    answers.DraftNow = (v) => ({
      itemOnboarding: {
        ...session(v.onboardingId),
        barcode: "4006381333931",
        barcodeType: "ean_13",
      },
    });
    try {
      const added = hold("AddBottles");
      await shoot(PHOTO, { cellars: TWO_CELLARS, cellarId: HOME });
      await settle(() => asked.some((one) => one.name === "AddBottles"));
      await leave();
      assert.equal(count("EnsureBarcode"), 0, "not before it is in");
      added();
      await settle(() =>
        titles().some((title) => /barcode wasn’t saved/.test(title)),
      );
      assert.equal(count("EnsureBarcode"), 1);
      assert.equal(count("CloseItemOnboarding"), 1);
      assert.equal(shelf.size, 1);
    } finally {
      if (now !== undefined) answers.DraftNow = now;
    }
  });
});

describe("Don't add to a cellar holds on every way in (WM-2)", () => {
  const CELLARS = [{ id: "home", name: "Home Cellar" }];
  const started = () =>
    sent.find((s) => s.operationName === "OnboardingStart")?.variables.input as
      { cellarId?: string; noCellar?: boolean } | undefined;

  test("a stored photo read again from To finish: the read and the form name none", async () => {
    readFails = "NOTHING_READ";
    await render(
      <ItemOnboarding
        type="WINE"
        chooseType
        leading={close}
        cellars={CELLARS}
        retryFileId="6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d77"
        resumeCellarId=""
      />,
    );
    assert.equal(started()?.noCellar, true);
    assert.equal(started()?.cellarId ?? null, null);
    await click(button(/Finish|Type it/), "Type it");
    assert.ok(nameInput(), document.body.textContent ?? "");
    assert.ok(button(/\|Add to (the )?catalog$/), shownText());
    assert.doesNotMatch(shownText(), /Home Cellar/);
  });

  test("the desktop dialog, which passes no cellars then: the read names none", async () => {
    read = { defaults: { name: "Sotol", wine: { style: "RED" } } };
    await shoot(SHOT);
    assert.equal(started()?.noCellar, true);
  });

  test("a default nobody picked isn't called a pick", async () => {
    await shoot(SHOT, { cellars: [] });
    assert.equal(started()?.noCellar, undefined);
  });
});

describe("Review opens the draft (WM-6)", () => {
  for (const [on, opens] of [
    ["/", "/add"],
    ["/cellars/home/items", "/add"],
    ["/add/import", "/add"],
    ["/add", "/add"],
    ["/add/wine", "/add/wine"],
    ["/cellars/home/wines/add", "/cellars/home/wines/add"],
  ] as const) {
    test(`a read left running from ${on} opens on ${opens}`, async () => {
      pathname = on;
      try {
        await shoot(SHOT, {
          cellars: [{ id: "home", name: "Home Cellar" }],
          ...(on === "/" ? { cellarId: "home" } : {}),
        });
        const id = String(readId());
        const href = captureDrafts.get(id)?.meta.resumeHref ?? "";
        assert.equal(href.split("?")[0], opens);
        assert.deepEqual(
          Object.fromEntries(new URLSearchParams(href.split("?")[1])),
          { draft: id, type: "WINE", cellar: "home" },
        );
      } finally {
        pathname = "/add";
      }
    });
  }
});

describe("a menu shot in Label mode (VF-9)", () => {
  test("it says so; Menu takes the photo on a tap and the draft goes", async () => {
    readFails = "LOOKS_LIKE_MENU";
    const moves: unknown[][] = [];
    const onMove = (...args: unknown[]) => moves.push(args);
    await shoot(SHOT, { onMove });
    const id = readId();
    assert.match(document.body.textContent ?? "", /Looks like a menu/);
    assert.deepEqual(moves, [], "nothing switches by itself");
    await click(button(/Finish/), "Finish");
    assert.equal(nameInput(), null, "no empty wine form");
    await click(button(/^\|?Menu$/), "Menu");
    assert.deepEqual(moves, [["menu", SHOT, "person"]]);
    assert.deepEqual(discarded(), [id]);
  });

  test("a kind picked instead opens its form and keeps the draft", async () => {
    readFails = "LOOKS_LIKE_MENU";
    await shoot(SHOT, { onMove: () => assert.fail("moved") });
    await click(button(/Finish/), "Finish");
    await click(button(/^\|?Beer/), "Beer");
    assert.ok(nameInput(), `the form: ${document.body.textContent}`);
    assert.deepEqual(discarded(), []);
  });
});

/** The rail once there is one; before that, the strip's own line. */
const OPEN_PHOTOS = /^Your photos, |Too blurry to read/;

describe("Retake on the strip (VF-8)", () => {
  test("the failed photo goes once the new one is sent, and Undo leaves it gone", async () => {
    readFails = "NOTHING_READ";
    await shoot(SHOT, { cellarId: "home" });
    const failedId = readId();
    await click(button(OPEN_PHOTOS), "Photos");
    await click(button(/Retake/), "Retake");
    assert.deepEqual(discarded(), [], "it waits for the new shot");
    readFails = null;
    // The new photo is a wine the catalogue knows: it files at once.
    read = {
      status: "EXTRACTED",
      confidence: 0.97,
      detectedItemType: "WINE",
      duplicateChecked: true,
      frontLabelImageId: "file-label",
      defaults: {
        name: "Ridge Lytton Springs",
        vintage: "2019",
        wine: { vintage: "2019", style: "RED" },
      },
    };
    answers.OnboardingCatalogMatches = () => ({
      itemSearch: {
        __typename: "ItemSearchConnection",
        edges: [
          {
            node: {
              __typename: "ItemSearchResult",
              distance: null,
              item: {
                ...lookAlike(1, "Ridge Lytton Springs"),
                vintage: "2019",
              },
            },
          },
        ],
      },
    });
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
    assert.notEqual(readId(), failedId, "the new photo was read");
    assert.deepEqual(discarded(), [failedId]);
    assert.equal(shelf.size, 1, "the new bottle is in");
    await click(button(/Undo/), "Undo");
    assert.equal(shelf.size, 0, "Undo takes it out");
    assert.equal(count("ReopenDraft"), 0, "no draft comes back");
    assert.doesNotMatch(document.body.textContent ?? "", /Too blurry/);
    delete answers.OnboardingCatalogMatches;
  });
});

describe("the surface around the camera", () => {
  const surface = (
    <CaptureScope slot="around">
      <ItemOnboarding type="WINE" chooseType leading={close} />
    </CaptureScope>
  );
  const feed = () =>
    document.querySelector('[data-slot="around"]')?.getAttribute("data-feed");

  test("CAPTURE-45: the form takes the page's theme, not the camera's dark", async () => {
    await render(surface);
    await click(button(/Type it/), "Type it");
    assert.ok(nameInput(), "the form");
    assert.equal(feed(), "none");
    assert.equal(
      document
        .querySelector('[data-slot="around"]')
        ?.classList.contains("keep-dark"),
      false,
    );
  });

  test("CAPTURE-30: offline, the strip floats and pushes nothing down", async () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => false,
    });
    try {
      await render(surface);
      const strip = document.querySelector('[data-slot="offline-strip"]');
      assert.ok(
        strip?.closest("[data-offline-slot]")?.classList.contains("absolute"),
      );
    } finally {
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        get: () => true,
      });
    }
  });
});

const DRAFT_1 = "6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d01";
/** A read is held per draft for the visit, so each test has its own. */
const newDraft = () => crypto.randomUUID();
const DRAFT_2 = "6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d02";

describe("a draft picked while /add is still mounted (V1-2)", () => {
  const page = (resumeId?: string) => (
    <ItemOnboarding
      type="WINE"
      chooseType
      leading={close}
      {...(resumeId === undefined ? {} : { resumeId })}
    />
  );
  const starts = () =>
    sent
      .filter((s) => s.operationName === "OnboardingStart")
      .map((s) => s.variables.onboardingId);

  test("the camera gives way to that draft's form, then to the next one's", async () => {
    await render(page());
    assert.equal(nameInput(), null);
    read = { defaults: { name: "Sotol", wine: { style: "RED" } } };
    await render(page(DRAFT_1));
    assert.ok(starts().includes(DRAFT_1));
    assert.equal(nameInput()?.value, "Sotol");
    read = { defaults: { name: "Raicilla", wine: { style: "RED" } } };
    await render(page(DRAFT_2));
    assert.equal(starts().at(-1), DRAFT_2);
    assert.equal(nameInput()?.value, "Raicilla");
  });

  test("a half-typed form is kept first; one that can't be kept stays", async () => {
    await render(page());
    await click(button(/Type it/), "Type it");
    await typeName("Half a name");
    saveRefused = true;
    await render(page(DRAFT_1));
    assert.equal(nameInput()?.value, "Half a name");
    assert.equal(starts().includes(DRAFT_1), false);
    assert.ok(toasts.some((t) => /isn’t saved yet/.test(t.title)));
  });
});

describe("a reload over a half-typed bottle (L7)", () => {
  const page = (resumeId?: string) =>
    render(
      <ItemOnboarding
        type="WINE"
        chooseType
        leading={close}
        {...(resumeId === undefined ? {} : { resumeId })}
      />,
    );
  const reload = async (id?: string) => {
    await act(async () => root.unmount());
    if (id !== undefined) captureDrafts.release(id);
    root = createRoot(container);
  };
  const typeIt = async () => {
    await page();
    await click(button(/Type it/), "Type it");
  };

  test("what was typed is there again, and only for who typed it", async () => {
    viewer = "me";
    await typeIt();
    await typeName("Half a name");
    await reload();
    viewer = "someone-else";
    await typeIt();
    assert.equal(nameInput()?.value, "");
    await reload();
    viewer = "me";
    await typeIt();
    assert.equal(nameInput()?.value, "Half a name");
  });

  test("kept in To finish, or left without, it is forgotten", async () => {
    viewer = "me";
    for (const refused of [false, true]) {
      saveRefused = refused;
      await typeIt();
      await typeName("Half a name");
      await click(button(/Close/), "Close");
      if (refused) await click(button(/Close/), "Close again");
      await reload();
      await typeIt();
      assert.equal(nameInput()?.value, "", `refused: ${refused}`);
      await reload();
    }
  });

  test("R-33: typed as another kind, it comes back as that kind with its details", async () => {
    viewer = "me";
    await typeIt();
    await click(button(/^\|?Beer/), "Beer");
    await typeName("Quay Lager");
    const abv = document.querySelector<HTMLInputElement>(
      '[name="attributes.alcoholContentPercentage"]',
    );
    assert.ok(abv, document.body.innerHTML.match(/name="[^"]*"/g)?.join(" "));
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(abv),
        "value",
      )?.set?.call(abv, "4.8");
      abv.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // The browser refills nothing over it.
    assert.equal(
      nameInput()?.closest("form")?.getAttribute("autocomplete"),
      "off",
    );
    const kept = () =>
      Object.entries(window.sessionStorage).find(([k]) => k.includes("add:"));
    const before = kept();
    assert.ok(before);
    for (let i = 0; i < 2; i += 1) {
      await reload();
      await typeIt();
      assert.equal(nameInput()?.value, "Quay Lager");
      assert.equal(
        document.querySelector<HTMLInputElement>(
          '[name="attributes.alcoholContentPercentage"]',
        )?.value,
        "4.8",
      );
      assert.deepEqual(kept(), before);
    }
  });

  for (const [kind, type] of Object.entries({
    Wine: "WINE",
    Beer: "BEER",
    Spirit: "SPIRIT",
    Coffee: "COFFEE",
    Tea: "TEA",
    Sake: "SAKE",
  })) {
    test(`WQ-2: every field of a typed ${kind} is back, its maker included`, async () => {
      viewer = "me";
      const fields = () => {
        const form = nameInput()?.closest("form");
        assert.ok(form);
        return [
          ...form.querySelectorAll<HTMLInputElement>(
            "input:not([type=checkbox]), textarea, select, [role=checkbox]",
          ),
        ];
      };
      const held = () =>
        fields().map((el) => [
          el.name || el.getAttribute("role") || "barcode",
          el.getAttribute("aria-checked") ?? el.value,
        ]);
      await typeIt();
      await click(button(new RegExp(`^\\|?${kind}$`)), type);
      for (const el of fields()) {
        await act(async () => {
          if (el.getAttribute("role") === "checkbox") {
            el.click();
            return;
          }
          const isSelect = el.tagName === "SELECT";
          const value = isSelect
            ? [...el.querySelectorAll("option")]
                .map((option) => option.value)
                .findLast((value) => !["", "__none"].includes(value))
            : el.type === "number"
              ? "12"
              : `My ${el.name || "maker"}`;
          Object.getOwnPropertyDescriptor(
            Object.getPrototypeOf(el),
            "value",
          )?.set?.call(el, value);
          el.dispatchEvent(
            new Event(isSelect ? "change" : "input", { bubbles: true }),
          );
        });
      }
      await flush();
      const before = held();
      assert.deepEqual(
        before.filter(([, value]) => ["", "false", "__none"].includes(value)),
        [],
        "each was filled",
      );
      await reload();
      await typeIt();
      assert.deepEqual(held(), before);
    });
  }

  test("a saved draft opens on what the server holds, never another's text", async () => {
    viewer = "me";
    await typeIt();
    await typeName("A new bottle");
    await reload();
    const id = newDraft();
    read = { draftFields: { name: "On the server" } };
    await page(id);
    assert.equal(nameInput()?.value, "On the server");
    await typeName("Edited here");
    await reload(id);
    await page(id);
    assert.equal(nameInput()?.value, "Edited here");
    await reload(id);
    // Saved from somewhere else since: that is what opens.
    read = { draftFields: { name: "Edited on my phone" } };
    await page(id);
    assert.equal(nameInput()?.value, "Edited on my phone");
    await reload(id);
    await page(id);
    assert.equal(nameInput()?.value, "Edited on my phone");
  });
});

describe("Undo on the strip", () => {
  const snapped = async (confidence: number, itemType: "WINE" | "BEER") => {
    read = {
      itemType,
      detectedItemType: itemType,
      confidence,
      duplicateChecked: true,
      defaults: {
        name: "Sotol",
        brandName: "Demo Maker",
        wine: { style: "RED", vintage: 2019 },
        beer: { style: "LAGER" },
      },
    };
    await render(
      <ItemOnboarding
        type={itemType}
        chooseType
        leading={close}
        cellarId="home"
        cellarName="Home Cellar"
        cellars={[{ id: "home", name: "Home Cellar" }]}
        readNow={{ photo: "data:image/jpeg;base64,/9j/AA==", itemType }}
      />,
    );
    await flush();
  };
  const reopened = () =>
    sent
      .filter((s) => s.operationName === "ReopenDraft")
      .map((s) => s.variables.onboardingId);
  const session1 = () =>
    sent.find((s) => s.operationName === "OnboardingStart")?.variables
      .onboardingId;

  test("R-6: right after Add new it waits for the bottle, with no server text", async () => {
    await snapped(0.95, "WINE");
    await click(button(/Add new/), "Add new");
    await click(button(/Undo/), "Undo");
    assert.deepEqual(undone(), [draftBottleId(String(session1()), 0, 106)]);
    assert.equal(shelf.size, 0);
    assert.ok(toasts.every((t) => !/cellar_item/.test(t.title)));
    assert.deepEqual(reopened(), [session1()]);
  });

  test("R-7: a draft finished from the strip goes back to To finish", async () => {
    await snapped(0.4, "BEER");
    read = {
      ...read,
      cellarId: "home",
      draftFields: { name: "Sotol", attributes: { style: "LAGER" } },
      confirmedFields: ["name", "style"],
    };
    await click(button(/Finish/), "Finish");
    assert.ok(nameInput(), `the form: ${document.body.textContent}`);
    await click(button(/Add a beer/), "Add");
    assert.equal(shelf.size, 1);
    assertOnlyBatch(String(session1()), 1);
    await click(button(/Undo/), "Undo");
    assert.deepEqual(undone(), [draftFinishBatchId(String(session1()), 0)]);
    assert.equal(shelf.size, 0);
    // Its Undo gave the draft back with the bottle.
    assert.ok(!finished.has(session1()));
    assert.ok(toasts.some((t) => /back on To finish/.test(t.title)));
  });
});

describe("a saved draft that can't be read (R-4)", () => {
  const open = async (id: string) => {
    await render(
      <ItemOnboarding type="WINE" chooseType leading={close} resumeId={id} />,
    );
    for (let i = 0; i < 12; i += 1) await flush();
  };
  const said = () => document.body.textContent ?? "";

  test("offline: it says so, with no form to save over it, and Try again opens it", async () => {
    const id = newDraft();
    try {
      await online(false);
      await open(id);
      assert.match(said(), /Couldn’t open this draft/);
      assert.equal(nameInput(), null);
      assert.equal(button(/Save|Finish later|Add (a bottle|to )/), undefined);
      await click(button(/Close/), "Close");
      assert.equal(closed, 1);
      await online(true);
      assert.equal(count("SaveOnboardingDraft"), 0);
      read = { draftFields: { name: "My real draft" } };
      await click(button(/Try again/), "Try again");
      assert.equal(nameInput()?.value, "My real draft");
    } finally {
      await online(true);
    }
  });

  test("someone else's draft is refused, never a blank form", async () => {
    const start = answers.OnboardingStart;
    answers.OnboardingStart = () => ({ startItemOnboarding: notFound });
    try {
      await open(newDraft());
      assert.match(said(), /Couldn’t open this draft/);
      assert.equal(nameInput(), null);
    } finally {
      if (start !== undefined) answers.OnboardingStart = start;
    }
  });
});

describe("a draft finished or deleted already (R-32)", () => {
  const page = (id: string) => (
    <ItemOnboarding
      type="WINE"
      chooseType
      leading={close}
      cellarId="home"
      resumeId={id}
    />
  );
  const said = () => document.body.textContent ?? "";
  const noForm = () => {
    assert.equal(nameInput(), null);
    assert.equal(button(/Save|Finish later|Add |Try again/), undefined);
  };

  for (const status of ["CONFIRMED", "MATCHED"]) {
    test(`${status}: says it is finished, with View and no form`, async () => {
      const id = newDraft();
      read = { status, reopenCount: 2 };
      const bottle = draftBottleId(id, 2);
      shelf.add(bottle);
      await render(page(id));
      assert.match(said(), /This draft is already finished/);
      noForm();
      const view = [...document.querySelectorAll("a")].find(
        (a) => a.textContent === "View",
      );
      assert.equal(view?.getAttribute("href"), `/cellars/home/wines/${bottle}`);
    });
  }

  test("DISCARDED: says it was deleted, with no form and no View", async () => {
    read = { status: "DISCARDED" };
    await render(page(newDraft()));
    assert.match(said(), /This draft was deleted/);
    noForm();
    assert.doesNotMatch(said(), /View/);
  });

  test("a read held from before it was finished opens no form either", async () => {
    const id = newDraft();
    read = { draftFields: { name: "Half done" } };
    await render(page(id));
    assert.equal(nameInput()?.value, "Half done");
    await act(async () => root.unmount());
    root = createRoot(container);
    read = { status: "CONFIRMED" };
    shelf.add(draftBottleId(id, 0));
    await render(page(id));
    assert.match(said(), /This draft is already finished/);
    noForm();
    // Undone since: it opens again.
    await act(async () => root.unmount());
    root = createRoot(container);
    read = { draftFields: { name: "Back again" }, reopenCount: 1 };
    await render(page(id));
    assert.equal(nameInput()?.value, "Back again");
  });
});

describe("a draft whose item was saved and its bottle wasn't (R-47)", () => {
  const CELLARS = [
    { id: "home", name: "Home Cellar" },
    { id: "cabin", name: "Cabin" },
  ];
  const page = (id: string, cellars = CELLARS) => (
    <ItemOnboarding
      type="BEER"
      chooseType
      leading={close}
      resumeId={id}
      cellars={cellars}
    />
  );
  const said = () => document.body.textContent ?? "";
  const draft = (more: Record<string, unknown> = {}) => {
    read = {
      itemType: "BEER",
      cellarId: "home",
      displayName: "Case Lager",
      draftFields: { name: "Case Lager", attributes: { style: "LAGER" } },
      confirmedFields: ["name", "style"],
      ...more,
    };
  };
  const reload = async (id: string, cellars = CELLARS) => {
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(page(id, cellars));
  };
  const ids = (id: string, n: number) =>
    Array.from({ length: n }, (_, i) => draftBottleId(id, 0, i));

  test("item saved, bottle lost: reopened, it says so and adds it with the draft's id", async () => {
    const id = newDraft();
    draft({ status: "CONFIRMED" });
    await render(page(id));
    assert.equal(nameInput(), null);
    assert.match(said(), /Case Lager is saved, but its \w+ isn’t in any/);
    assert.doesNotMatch(said(), /nothing left to add/);
    assert.ok(button(/Add to Home Cellar/), said());
    await click(button(/\|Add a (beer|bottle|can)/), "Add");
    assertOnlyBatch(id, 1);
    assert.match(said(), /nothing left to add/);
    assert.ok(toasts.some((t) => t.title === "Added to Home Cellar"));
  });

  for (const where of ["Home Cellar", "no cellar"]) {
    test(`WM-1: None of these after a lost add, into ${where}: it says what is in, with Undo, and saves no drink`, async () => {
      const id = newDraft();
      draft({ quantity: 2, noCellar: where === "no cellar" });
      if (where === "no cellar") read = { ...read, cellarId: null };
      for (const one of ids(id, 2)) shelf.add(one);
      await render(page(id));
      await click(button(/\|(Add 2 |Add to catalog)/), "Add");
      assert.equal(
        toasts.at(-1)?.title,
        "2 bottles of Tempier were already added",
      );
      assert.equal(count("AddBottles"), 0);
      assert.ok(!toasts.some((t) => /^Added/.test(t.title)));
      assert.equal(nameInput()?.value, "Case Lager", "the draft, still open");
      await act(async () => toasts.at(-1)?.undo?.());
      await flush();
      assert.equal(shelf.size, 0);
      assert.equal(toasts.at(-1)?.title, "Took back 2.");
      await click(button(/\|(Add 2 |Add to catalog)/), "Add");
      assert.match(
        said(),
        where === "no cellar" ? /Added to the catalog/ : /2 beers added/,
      );
      assert.equal(shelf.size, where === "no cellar" ? 0 : 2);
    });
  }

  test("answer lost, bottle landed: nothing left to add, and no offer", async () => {
    const id = newDraft();
    draft();
    await render(page(id));
    confirmAnswerLost = true;
    await click(button(/Add a (beer|bottle|can)/), "Add");
    await reload(id);
    assert.match(said(), /nothing left to add/);
    assert.equal(button(/\|Add /), undefined);
    assert.equal(shelf.size, 1);
  });

  test("the offer's own answer lost: it finds the bottle and offers no second", async () => {
    const id = newDraft();
    draft({ status: "CONFIRMED" });
    await render(page(id));
    addAnswersLost = true;
    await click(button(/\|Add a (beer|bottle|can)/), "Add");
    assertOnlyBatch(id, 1);
    assert.match(said(), /nothing left to add/);
  });

  test("landed since it was opened: Add files no second one", async () => {
    const id = newDraft();
    draft({ status: "CONFIRMED" });
    await render(page(id));
    for (const one of ids(id, 1)) shelf.add(one);
    await click(button(/\|Add a (beer|bottle|can)/), "Add");
    assert.equal(count("AddBottles"), 0);
    assert.match(said(), /nothing left to add/);
  });

  test("two of three landed: it adds the third, and Undo takes only that one", async () => {
    const id = newDraft();
    const [first, second, third] = ids(id, 3);
    draft({ status: "CONFIRMED", quantity: 3 });
    shelf.add(first ?? "");
    shelf.add(third ?? "");
    await render(page(id));
    assert.match(said(), /2 of its 3 \w+ are in a cellar\. 1 isn’t yet/);
    await click(button(/\|Add a (beer|bottle|can)/), "Add");
    assert.equal(count("AddBottles"), 1);
    assert.equal(shelf.size, 3);
    // The landed one names the item: nothing is confirmed again.
    assert.equal(count("ConfirmItemOnboarding"), 0);
    const undo = toasts.find((t) => t.title === "Added to Home Cellar")?.undo;
    assert.ok(undo);
    await act(async () => undo());
    await flush();
    assert.deepEqual([...shelf].sort(), [first, third].sort());
    assert.ok(!shelf.has(second ?? ""));
    assert.equal(count("ReopenDraft"), 0);
  });

  test("a shelf that can't be read claims nothing, and Try again reads it", async () => {
    draft({ status: "CONFIRMED" });
    shelfDown = true;
    await render(page(newDraft()));
    assert.match(said(), /Couldn’t check whether its bottle is in a cellar/);
    assert.equal(button(/\|Add /), undefined);
    shelfDown = false;
    await click(button(/Try again/), "Try again");
    assert.match(said(), /isn’t in any of your cellars/);
  });

  test("MATCHED with no bottle found: no claim either way", async () => {
    draft({ status: "MATCHED" });
    await render(page(newDraft()));
    assert.match(said(), /already finished/);
    assert.doesNotMatch(said(), /nothing left to add|isn’t in/);
    assert.equal(button(/\|Add /), undefined);
  });

  test("its cellar no longer theirs: one is picked first, and a refusal adds nothing", async () => {
    const id = newDraft();
    draft({ status: "CONFIRMED", cellarId: "friends" });
    await render(page(id));
    assert.ok(button(/Pick a cellar/), said());
    await click(button(/\|Add a (beer|bottle|can)/), "Add");
    assert.match(said(), /Pick a cellar first/);
    assert.equal(shelf.size, 0);
    refusedCellarId = "cabin";
    await click(button(/Pick a cellar/), "Pick a cellar");
    await click(
      document.querySelectorAll<HTMLElement>('[role="option"]')[1],
      "Cabin",
    );
    await click(button(/\|Add a (beer|bottle|can)/), "Add");
    assert.equal(shelf.size, 0);
    assert.match(said(), /You can’t add to that cellar/);
    assert.deepEqual(
      addsSent().map(({ cellarId }) => cellarId),
      ["cabin"],
    );
  });

  test("the form says so before Add, and its picker is there", async () => {
    draft({ cellarId: "friends" });
    await render(page(newDraft()));
    assert.ok(nameInput(), said());
    assert.match(said(), /You can’t add to that cellar\. Pick another cellar/);
    assert.ok(document.querySelector('[data-slot="cellar-picker"]'));
    assert.equal(button(/Add a (beer|bottle|can)/), undefined);
  });

  test("refused on Add: another cellar is picked there, and takes the bottle", async () => {
    const id = newDraft();
    draft();
    await render(page(id));
    refusedCellarId = "home";
    await click(button(/Add a (beer|bottle|can)/), "Add");
    assert.match(said(), /You can’t add to Home Cellar/);
    assert.equal(shelf.size, 0);
    // The drink isn't made: the form is there still, with what it held.
    assert.equal(count("ConfirmDrafts"), 0);
    assert.equal(nameInput()?.value, "Case Lager");
    await pick(/Cabin/);
    await click(button(/Add a (beer|bottle|can)/), "Add");
    assertOnlyBatch(id, 1);
    assert.deepEqual(filedInto(), ["cabin"]);
  });
});

describe("the only cellar refuses the bottle (VH-7)", () => {
  test("VM-6: Don't add to a cellar finishes with none at once", async () => {
    read = {
      itemType: "BEER",
      cellarId: "home",
      displayName: "Case Lager",
      draftFields: { name: "Case Lager", attributes: { style: "LAGER" } },
      confirmedFields: ["name", "style"],
    };
    await render(
      <ItemOnboarding
        type="BEER"
        chooseType
        leading={close}
        resumeId={newDraft()}
        cellars={[{ id: "home", name: "Home Cellar" }]}
      />,
    );
    refusedCellarId = "home";
    await click(button(/Add a (beer|bottle|can)/), "Add");
    assert.match(
      document.body.textContent ?? "",
      /You can’t add to Home Cellar/,
    );
    await pick(/Don.t add/);
    await click(button(/\|(Add|Save) to catalog/), "Add");
    assert.equal(button(/Try again/), undefined);
    assert.doesNotMatch(document.body.textContent ?? "", /You can’t add/);
    assert.equal(filedInto().length, 0);
    assert.equal(shelf.size, 0);
    // WN-5: Undo keeps the pick, not the cellar that refused.
    await click(button(/Undo/), "Undo");
    const back = sent.findLast((s) => s.operationName === "SaveOnboardingDraft")
      ?.variables.input as { cellarId?: unknown; noCellar?: unknown };
    assert.deepEqual([back.cellarId, back.noCellar], [null, true]);
    assert.equal(toasts.at(-1)?.title, "Back on To finish");
  });
});

describe("Close after going offline (V1-4)", () => {
  const typed = async () => {
    await render(<ItemOnboarding type="WINE" chooseType leading={close} />);
    await click(button(/Type it/), "Type it");
    // Offline, the form opens once its read has given up.
    for (let i = 0; i < 40 && nameInput() === null; i += 1) await flush();
    await typeName("Half a name");
  };

  test("offline X warns; back online X saves, then closes", async () => {
    try {
      await typed();
      await online(false);
      await click(button(/Close/), "Close");
      assert.equal(closed, 0);
      assert.match(toasts.at(-1)?.title ?? "", /Not saved/);
      await online(true);
      sent.length = 0;
      await click(button(/Close/), "Close");
      assert.match(JSON.stringify(sent), /Half a name/);
      assert.equal(count("SaveOnboardingDraft"), 1);
      assert.equal(closed, 1);
    } finally {
      await online(true);
    }
  });

  test("back online and refused: it warns again before it leaves", async () => {
    try {
      await typed();
      await online(false);
      await click(button(/Close/), "Close");
      await online(true);
      saveRefused = true;
      await click(button(/Close/), "Close");
      assert.equal(closed, 0);
      assert.equal(nameInput()?.value, "Half a name");
      await click(button(/Close/), "Close");
      assert.equal(closed, 1);
    } finally {
      await online(true);
    }
  });

  test("a form opened offline opens its draft before it saves", async () => {
    try {
      await online(false);
      await typed();
      await online(true);
      sent.length = 0;
      await click(button(/Close/), "Close");
      const names = sent.map((s) => s.operationName);
      assert.ok(names.includes("OnboardingStart"), names.join());
      assert.ok(
        names.indexOf("OnboardingStart") < names.indexOf("SaveOnboardingDraft"),
      );
      assert.equal(closed, 1);
    } finally {
      await online(true);
    }
  });
});

describe("a cellar the viewer can't add to (H-62)", () => {
  test("it is said, nothing goes there, and the read is kept", async () => {
    refusedCellarId = "friends";
    read = {
      defaults: { name: "Margaux", wine: { style: "RED" } },
      detectedItemType: "WINE",
    };
    await render(
      <ItemOnboarding
        type="WINE"
        chooseType
        leading={close}
        cellarId="friends"
        cellarName="Joan’s Cellar"
        cellars={[
          { id: "home", name: "Home Cellar" },
          { id: "friends", name: "Joan’s Cellar" },
        ]}
      />,
    );
    await click(button(/Type it/), "Type it");
    assert.ok(
      toasts.some((t) =>
        /You can’t add to .*Pick another cellar/.test(t.title),
      ),
      JSON.stringify([toasts, sent]),
    );
    assert.equal(nameInput()?.value, "Margaux");
    await typeName("Margaux 2015");
    await click(button(/Close/), "Close");
    const save = sent.find((s) => s.operationName === "SaveOnboardingDraft");
    assert.ok(save);
    assert.doesNotMatch(JSON.stringify(save.variables), /friends/);
  });
});

describe("what a draft's write changes elsewhere (V1-10, V2-4)", () => {
  const typed = async () => {
    await render(<ItemOnboarding type="WINE" chooseType leading={close} />);
    await click(button(/Type it/), "Type it");
    await typeName("Half a name");
    refreshed = 0;
  };

  test("a draft kept, and one discarded, read the pages again", async () => {
    await typed();
    await click(button(/Close/), "Close");
    assert.equal(refreshed, 1);
    toasts.find((t) => t.actionLabel === "Discard")?.undo?.();
    await flush();
    assert.equal(refreshed, 2);
  });

  test("a write that never arrived reads nothing", async () => {
    try {
      await typed();
      await online(false);
      await click(button(/Close/), "Close");
      assert.equal(refreshed, 0);
    } finally {
      await online(true);
    }
  });
});

describe("Add from Want to try (H-47)", () => {
  const add = async (want: boolean) => {
    read = {
      itemType: "BEER",
      detectedItemType: "BEER",
      defaults: { name: "Spotted Cow", beer: { style: "ALE" } },
    };
    await render(
      <ItemOnboarding
        type="BEER"
        leading={close}
        want={want}
        resumeId={newDraft()}
        cellars={[{ id: "home", name: "Home Cellar" }]}
      />,
    );
    assert.equal(count("SetWantToTry"), 0, "nothing before the save");
    await click(button(/^\|(Looks right|Confirm)/) ?? nameInput(), "confirm");
    await click(
      button(want ? /Add to Want to try/ : /Add a (beer|bottle)/),
      "Add",
    );
  };
  const wants = () => sent.filter((s) => s.operationName === "SetWantToTry");

  test("saved with no cellar, it goes on Want to try", async () => {
    await add(true);
    assert.equal(
      count("ConfirmItemOnboarding"),
      1,
      JSON.stringify([sent, toasts, document.body.textContent]),
    );
    assert.equal(
      wants().length,
      1,
      JSON.stringify([sent, toasts, document.body.textContent]),
    );
    assert.match(JSON.stringify(wants()[0]?.variables), /beer-1/);
    assert.equal(wants()[0]?.variables.wantToTry, true);
  });

  test("a plain Add never writes to Want to try", async () => {
    await add(false);
    assert.equal(wants().length, 0);
  });

  test("refused, it says the drink isn't on the list", async () => {
    wantRefused = true;
    await add(true);
    assert.ok(toasts.some((t) => /isn’t on Want to try/.test(t.title)));
  });
});

describe("a barcode Search didn't know (H-78)", () => {
  const CODE = "012345678905";
  const add = <ItemOnboarding type="BEER" leading={close} barcode={CODE} />;
  const at = (query: string) =>
    window.history.replaceState(null, "", `/add${query}`);
  const starts = () =>
    sent
      .filter((s) => s.operationName === "OnboardingStart")
      .map((s) => (s.variables.input as { barcode: string | null }).barcode);
  const barcodeField = () =>
    document.querySelector<HTMLInputElement>('[data-field="barcode"] input')
      ?.value;
  afterEach(() => at(""));

  test("it is in hand at the camera, saved with the drink, and never its name", async () => {
    at(`?mode=bottle&barcode=${CODE}`);
    await render(add);
    assert.match(document.body.textContent ?? "", /barcode is saved with it/);
    assert.equal(
      (document.body.textContent ?? "").split(`Barcode ${CODE}`).length,
      2,
      "said once",
    );
    await click(button(/Type it/), "Type it");
    assert.deepEqual(starts(), [CODE]);
    assert.equal(barcodeField(), CODE);
    assert.equal(nameInput()?.value, "");
    assert.match(window.location.search, /barcode/, "a refresh keeps it");
  });

  test("once that drink is added, the next one doesn't have it", async () => {
    at(`?mode=bottle&barcode=${CODE}`);
    read = {
      itemType: "BEER",
      defaults: { name: "Spotted Cow", beer: { style: "ALE" } },
    };
    const letGo = holdPhoneAdd();
    await render(add);
    await click(button(/Type it/), "Type it");
    await typeName("Spotted Cow Ale");
    await click(button(/Add (a bottle|to catalog)/), "Add");
    assert.equal(
      count("ConfirmItemOnboarding"),
      1,
      document.body.textContent + JSON.stringify(sent),
    );
    assert.equal(window.location.search, "?mode=bottle");
    await click(button(/Add something else/), "Add something else");
    await click(button(/Type it/), "Type it");
    assert.deepEqual(starts(), [CODE, null]);
    assert.equal(barcodeField(), "");
    letGo();
  });

  for (const [why, came] of [
    [
      "too blurry to read",
      () => {
        readFails = "NOTHING_READ";
      },
    ],
    [
      "New on the strip",
      () => {
        read = {
          status: "EXTRACTED",
          confidence: 0.97,
          detectedItemType: "BEER",
          duplicateChecked: true,
          defaults: { name: "Spotted Cow", beer: { style: "ALE" } },
        };
      },
    ],
  ] as const) {
    for (const drops of [true, false]) {
      test(`R-618: after a photo ${why}, the next visit with the same code has it${drops ? "" : ", its address unchanged between"}`, async () => {
        const page = (shown: boolean, barcode?: string) => (
          <Activity mode={shown ? "visible" : "hidden"}>
            <ItemOnboarding
              type="BEER"
              chooseType
              leading={close}
              {...(barcode === undefined ? {} : { barcode })}
            />
          </Activity>
        );
        const photograph = async () => {
          const input =
            document.querySelector<HTMLInputElement>('input[type="file"]');
          assert.ok(input);
          Object.defineProperty(input, "files", {
            configurable: true,
            value: [new File(["x"], "label.jpg", { type: "image/jpeg" })],
          });
          await act(async () => {
            input.dispatchEvent(new Event("change", { bubbles: true }));
          });
          await flush();
        };
        const letGo = holdPhoneAdd();
        at(`?mode=bottle&barcode=${CODE}`);
        came();
        await render(page(true, CODE));
        await photograph();
        assert.deepEqual(starts(), [CODE]);
        assert.doesNotMatch(
          document.body.textContent ?? "",
          /barcode is saved with it/,
          "spent for this visit",
        );
        if (drops) await render(page(true));
        await render(page(false, drops ? undefined : CODE));
        at(`?mode=bottle&barcode=${CODE}`);
        await render(page(true, CODE));
        assert.match(
          document.body.textContent ?? "",
          /barcode is saved with it/,
        );
        await photograph();
        assert.deepEqual(starts(), [CODE, CODE]);
        letGo();
      });
    }
  }
});

describe("a draft with a count, finished from Edit details (H-77)", () => {
  const CELLAR = "5bd2c8ae-0000-4000-8000-000000000077";
  let n = 0;
  const open = async (quantity: number) => {
    n += 1;
    read = {
      itemType: "BEER",
      cellarId: CELLAR,
      quantity,
      draftFields: { name: "Case Lager", attributes: { style: "LAGER" } },
      confirmedFields: ["name", "style"],
    };
    await render(
      <ItemOnboarding
        type="BEER"
        chooseType
        cellarId={CELLAR}
        resumeId={`5bd2c8ae-0000-4000-8000-0000000007${String(n).padStart(2, "0")}`}
        leading={close}
      />,
    );
    assert.ok(nameInput(), `the form: ${document.body.textContent}`);
  };
  const countInput = () =>
    document.querySelector<HTMLInputElement>(
      'input[aria-label="Type a number"]',
    );
  const setCount = async (value: string) => {
    const input = countInput();
    assert.ok(input);
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(input),
        "value",
      )?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
  };

  test("a draft of 3 shows it, and a double tap lands 3 once", async () => {
    await open(3);
    assert.equal(countInput()?.value, "3");
    const add = button(/Add 3 beers/);
    assert.ok(add);
    await act(async () => {
      add.click();
      add.click();
    });
    await flush();
    assert.equal(shelf.size, 3);
    assert.deepEqual(
      finishesSent().map(({ quantity }) => quantity),
      [3],
    );
    // R-397: nothing more was asked for than the one finish.
    assert.equal(count("AddBottles"), 0);
    assert.equal(count("ItemSummary"), 0);
    assert.match(document.body.textContent ?? "", /3 beers added/);
  });

  test("R-249: Snap another leaves the draft's address only once the sheet is off the history", async () => {
    await open(3);
    await click(button(/Add 3 beers/), "Add");
    assert.deepEqual(replaced, []);
    await click(button(/Snap another|Add something else/), "another");
    assert.deepEqual(replaced, [{ href: "/add", onSheet: false }]);
  });

  /** Typed, and the page closed as soon as `after` was answered. */
  const closedAfter = async (after: string) => {
    read = { itemType: "BEER" };
    const page = () => (
      <ItemOnboarding type="BEER" cellarId={CELLAR} leading={close} />
    );
    read = {
      itemType: "BEER",
      detectedItemType: "BEER",
      defaults: { name: "", beer: { style: "LAGER" } },
    };
    await render(page());
    await click(button(/Type it/), "Type it");
    await typeName("One Lager Ale");
    await setCount("3");
    const real = globalThis.fetch;
    let gone = false;
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
      if (gone) return new Promise(() => {});
      const answer = await real(...args);
      if (String(args[1]?.body).includes(after)) gone = true;
      return gone ? new Promise(() => {}) : answer;
    }) as typeof fetch;
    try {
      await click(button(/Add 3 beers/), "Add");
      assert.ok(gone, `${after} was sent`);
      await act(async () => root.unmount());
    } finally {
      globalThis.fetch = real;
    }
    root = createRoot(container);
    return page;
  };

  test("R-397: closed once the finish was sent: three are in, and the form is empty again", async () => {
    viewer = "me";
    const page = await closedAfter("ConfirmDrafts");
    assert.equal(shelf.size, 3);
    await render(page());
    await click(button(/Type it/), "Type it");
    assert.equal(nameInput()?.value, "", "nothing left to add twice");
  });

  test("R-397: closed before that: none are in, and the draft waits with its number and cellar", async () => {
    await closedAfter("SaveOnboardingDraft");
    assert.equal(shelf.size, 0);
    assert.equal(savedName(), "One Lager Ale");
    assert.equal(lastSave()?.quantity, 3);
    assert.equal(lastSave()?.cellarId, CELLAR);
  });

  describe("R-456: left while it is being added", () => {
    /** A request naming `operation` is held until the returned call; then answered. */
    const hold = (operation: string, { fails = false } = {}) => {
      const real = globalThis.fetch;
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
        if (String(args[1]?.body).includes(operation)) {
          await held;
          if (fails) throw new TypeError("Failed to fetch");
        }
        return real(...args);
      }) as typeof fetch;
      return async () => {
        release();
        const before = toasts.length;
        for (let n = 0; n < 60 && toasts.length === before; n += 1) {
          await flush();
          await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 50));
          });
        }
        globalThis.fetch = real;
      };
    };
    const addSix = async (operation: string, how?: { fails?: boolean }) => {
      viewer = "me";
      read = {
        itemType: "BEER",
        detectedItemType: "BEER",
        defaults: { name: "", beer: { style: "LAGER" } },
      };
      const page = () => (
        <ItemOnboarding type="BEER" cellarId={CELLAR} leading={close} />
      );
      await render(page());
      await click(button(/Type it/), "Type it");
      await typeName("One Lager Ale");
      await setCount("6");
      const release = hold(operation, how);
      await click(button(/Add 6 beers/), "Add");
      await click(button(/Close/), "Close");
      assert.equal(closed, 1, "it closes at once");
      await act(async () => root.unmount());
      return { release, page };
    };
    const titles = () => toasts.map((toast) => toast.title);

    for (const operation of [
      "DraftNow",
      "SaveOnboardingDraft",
      "ConfirmDraf",
    ]) {
      test(`${operation} on its way: says it is adding, then that they are in, and Undo takes them out`, async () => {
        const { release } = await addSix(operation);
        assert.deepEqual(titles(), ["Adding 6 bottles"]);
        assert.equal(toasts[0]?.undo, undefined, "nothing to discard");
        await release();
        assert.equal(shelf.size, 6);
        assert.deepEqual(titles(), [
          "Adding 6 bottles",
          "Added 6 bottles of One Lager Ale",
        ]);
        assert.equal(toasts[1]?.id, toasts[0]?.id);
        await act(async () => toasts[1]?.undo?.());
        await flush();
        assert.equal(shelf.size, 0);
        assert.deepEqual(replaced, [], "they stay where they are");
        root = createRoot(container);
      });
    }

    test("it didn't go in: says so, and that the draft is in To finish", async () => {
      const { release } = await addSix("ConfirmDraf", { fails: true });
      await release();
      assert.equal(shelf.size, 0);
      const last = toasts.at(-1);
      assert.match(last?.title ?? "", /reach the server/);
      assert.equal(last?.description, "It’s in To finish.");
      assert.equal(last?.actionLabel, "Open it");
      root = createRoot(container);
    });

    test("it wasn't even saved: what was typed is on Add still", async () => {
      const { release, page } = await addSix("SaveOnboardingDraft", {
        fails: true,
      });
      await release();
      assert.equal(
        toasts.at(-1)?.description,
        "What you typed is still on Add.",
      );
      root = createRoot(container);
      await render(page());
      await click(button(/Type it/), "Type it");
      assert.equal(nameInput()?.value, "One Lager Ale");
      assert.equal(countInput()?.value, "6");
    });
  });

  describe("R-423: left before the save was answered, the form is that draft", () => {
    /** Left so, with the draft as the server has it. */
    const left = async (over: Record<string, unknown> = {}) => {
      viewer = "me";
      const page = await closedAfter("SaveOnboardingDraft");
      const id = String(lastSave()?.onboardingId);
      drafts.set(id, {
        status: "NEEDS_DETAILS",
        cellarId: CELLAR,
        quantity: 3,
        draftFields: { name: "One Lager Ale", attributes: { style: "LAGER" } },
        confirmedFields: ["name"],
        updatedAt: "2030-01-02T00:00:00Z",
        ...over,
      });
      const again = async () => {
        await render(page());
        await click(button(/Type it/), "Type it");
      };
      return { id, page, again };
    };

    test("added from the form, it is that draft which is finished", async () => {
      const { id, again } = await left();
      await again();
      assert.equal(nameInput()?.value, "One Lager Ale");
      assert.equal(countInput()?.value, "3");
      assert.doesNotMatch(shownText(), /changed somewhere else/);
      await click(button(/Add 3 beers/), "Add");
      assert.deepEqual(finishesSent(), [{ id, quantity: 3 }]);
      assertOnlyBatch(id, 3);
    });

    test("added from To finish first, the form no longer offers it", async () => {
      const { id, again } = await left();
      finished.add(id);
      await again();
      assert.equal(nameInput()?.value, "");
      assert.equal(countInput()?.value, "1");
      await typeName("Another Ale");
      await click(button(/Add( a)? beer|Add 1/), "Add");
      const [{ id: next } = { id: "" }] = finishesSent();
      assert.notEqual(next, id, "the next drink is its own");
      assertOnlyBatch(next, 1);
    });

    test("deleted there, neither", async () => {
      const { again } = await left({ status: "DISCARDED" });
      await again();
      assert.equal(nameInput()?.value, "");
    });

    test("added from To finish while the form stood: Add adds nothing", async () => {
      const { id, again } = await left();
      await again();
      finished.add(id);
      for (const n of [0, 1, 2]) shelf.add(draftBottleId(id, 0, n));
      await click(button(/Add 3 beers/), "Add");
      assert.equal(shelf.size, 3);
      assert.deepEqual(finishesSent(), []);
      assert.match(shownText(), /finished/);
    });

    test("changed on To finish since, it is as that left it", async () => {
      const { id, again } = await left({
        quantity: 5,
        draftFields: { name: "Two Lager Ale", attributes: { style: "LAGER" } },
      });
      await again();
      assert.equal(nameInput()?.value, "Two Lager Ale");
      await click(button(/Add 5 beers/), "Add");
      assert.deepEqual(finishesSent(), [{ id, quantity: 5 }]);
    });

    test("the save never landed: what was typed is still there", async () => {
      const { id, again } = await left({
        status: "COMPLETED",
        cellarId: null,
        quantity: 1,
        draftFields: null,
      });
      await again();
      assert.equal(nameInput()?.value, "One Lager Ale");
      await click(button(/Add 3 beers/), "Add");
      assert.deepEqual(finishesSent(), [{ id, quantity: 3 }]);
    });

    test("a second reload brings it back too, still as that draft", async () => {
      const { id, again } = await left();
      await again();
      await act(async () => root.unmount());
      root = createRoot(container);
      await again();
      assert.equal(nameInput()?.value, "One Lager Ale");
      await click(button(/Add 3 beers/), "Add");
      assert.deepEqual(finishesSent(), [{ id, quantity: 3 }]);
    });

    test("only hidden, and added from To finish meanwhile: shown again it is empty", async () => {
      const { id, page } = await left();
      const shown = (yes: boolean) =>
        render(<Activity mode={yes ? "visible" : "hidden"}>{page()}</Activity>);
      await shown(true);
      await click(button(/Type it/), "Type it");
      assert.equal(nameInput()?.value, "One Lager Ale");
      await shown(false);
      finished.add(id);
      await shown(true);
      assert.equal(nameInput()?.value ?? "", "");
    });
  });

  test("changed to 2, it lands 2", async () => {
    await open(3);
    await setCount("2");
    await click(button(/Add 2 beers/), "Add");
    assert.equal(shelf.size, 2);
    assert.deepEqual(
      finishesSent().map(({ quantity }) => quantity),
      [2],
    );
  });

  test("one add refused: Try again lands the rest, never a fourth", async () => {
    await open(3);
    saveRefused = true;
    await click(button(/Add 3 beers/), "Add");
    assert.equal(shelf.size, 0);
    saveRefused = false;
    await click(button(/Add 3 beers/), "Add");
    assert.equal(shelf.size, 3);
  });

  test("two of three landed: the third is asked for again, never a fourth", async () => {
    await open(3);
    batches.fail(1);
    const server = answers.ResumeBatch;
    answers.ResumeBatch = (v) => {
      assert.equal(shelf.size, 2);
      batches.fail(0);
      return server?.(v);
    };
    try {
      await click(button(/Add 3 beers/), "Add");
      assert.equal(shelf.size, 3);
      assert.equal(finishesSent().length, 1);
      assert.match(document.body.textContent ?? "", /3 beers added/);
    } finally {
      if (server !== undefined) answers.ResumeBatch = server;
    }
  });

  test("two of three landed and the third never does: it says two, and Make it 3 is there", async () => {
    await open(3);
    batches.fail(1);
    await click(button(/Add 3 beers/), "Add");
    assert.equal(shelf.size, 2);
    assert.match(document.body.textContent ?? "", /2 beers added/);
    batches.fail(0);
    await click(button(/Make it 3/), "Make it 3");
    assert.equal(shelf.size, 3);
    assert.match(document.body.textContent ?? "", /3 beers added/);
  });

  test("Undo takes every one back, and the draft returns", async () => {
    await open(3);
    await click(button(/Add 3 beers/), "Add");
    await click(button(/Undo/), "Undo");
    assert.equal(shelf.size, 0);
    assert.equal(count("UndoBatch"), 1);
    assert.equal(finished.size, 0);
  });

  test("a changed count alone is kept by X", async () => {
    await open(3);
    await setCount("5");
    await click(button(/Close/), "Close");
    const kept = sent.find((s) => s.operationName === "SaveOnboardingDraft");
    assert.ok(kept);
    assert.equal((kept.variables.input as { quantity?: number }).quantity, 5);
  });

  test("a new item starts at 1 and lands 1", async () => {
    read = {
      itemType: "BEER",
      detectedItemType: "BEER",
      defaults: { name: "One Lager", beer: { style: "LAGER" } },
    };
    await render(
      <ItemOnboarding type="BEER" cellarId={CELLAR} leading={close} />,
    );
    await click(button(/Type it/), "Type it");
    assert.equal(countInput()?.value, "1");
    await typeName("One Lager Ale");
    await click(button(/Add a beer/), "Add");
    assert.equal(shelf.size, 1);
    assert.deepEqual(
      finishesSent().map(({ quantity }) => quantity),
      [1],
    );
  });
});

describe("a draft put away and opened again (R-94, R-95, R-97)", () => {
  const CELLAR = "5bd2c8ae-0000-4000-8000-000000000094";
  const page = (id: string, shown = true) => (
    <Activity mode={shown ? "visible" : "hidden"}>
      <ItemOnboarding
        type="WINE"
        chooseType
        cellars={[
          { id: CELLAR, name: "Home" },
          { id: "5bd2c8ae-0000-4000-8000-000000000095", name: "Attic" },
        ]}
        resumeId={id}
        leading={close}
      />
    </Activity>
  );
  const saved = (over: object = {}) => ({
    itemType: "WINE",
    status: "NEEDS_DETAILS",
    cellarId: CELLAR,
    quantity: 3,
    draftFields: {
      name: "Demo Cava",
      country: "ES",
      attributes: { style: "RED", region: "Penedes" },
    },
    confirmedFields: ["name", "style", "vintage"],
    vintageAnswer: "NON_VINTAGE",
    ...over,
  });
  const field = (name: string) =>
    document.querySelector<HTMLInputElement>(`[name="attributes.${name}"]`)
      ?.value;
  const countShown = () =>
    document.querySelector<HTMLInputElement>(
      'input[aria-label="Type a number"]',
    )?.value;

  test("R-97: No vintage and the region it was kept with are there", async () => {
    read = saved();
    await render(page(newDraft()));
    assert.equal(nameInput()?.value, "Demo Cava");
    assert.equal(
      document
        .querySelector(`button[aria-describedby$="-nv"]`)
        ?.getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(field("region"), "Penedes");
    assert.ok(button(/Add 3 bottles/), document.body.textContent ?? "");
  });

  test("R-94: added, taken back and opened again, it is the form, not the sheet", async () => {
    const id = newDraft();
    read = saved();
    await render(page(id));
    await click(button(/Add 3 bottles/), "Add");
    await click(button(/Undo/), "Undo");
    assert.equal(count("ReopenDraft"), 1);
    await render(page(id, false));
    read = saved({ quantity: 2, reopenCount: 1 });
    await render(page(id));
    assert.doesNotMatch(document.body.textContent ?? "", /3 bottles added/);
    assert.equal(nameInput()?.value, "Demo Cava");
    assert.equal(countShown(), "2");
  });

  test("R-95: a count changed on To finish meanwhile shows; a typed form stays", async () => {
    const id = newDraft();
    read = saved();
    await render(page(id));
    await render(page(id, false));
    read = saved({ quantity: 2, updatedAt: "2030-01-02T00:00:00Z" });
    await render(page(id));
    assert.equal(countShown(), "2");
    await typeName("Mine");
    await render(page(id, false));
    read = saved({ quantity: 5, updatedAt: "2030-01-03T00:00:00Z" });
    await render(page(id));
    assert.equal(nameInput()?.value, "Mine");
    // n-drafts-client-4: only what was typed stands.
    assert.equal(countShown(), "5");
  });

  test("n-drafts-client-4: typed text stays; the count, cellar and fields nobody touched follow", async () => {
    const ATTIC = "5bd2c8ae-0000-4000-8000-000000000095";
    const id = newDraft();
    read = saved();
    await render(page(id));
    await typeName("Mine");
    await render(page(id, false));
    read = saved({
      quantity: 5,
      cellarId: ATTIC,
      draftFields: {
        name: "Theirs",
        country: "ES",
        attributes: { style: "RED", region: "Rioja" },
      },
      updatedAt: "2030-01-04T00:00:00Z",
    });
    await render(page(id));
    assert.equal(nameInput()?.value, "Mine");
    assert.equal(field("region"), "Rioja");
    await click(button(/Finish later/), "Finish later");
    const input = sent
      .filter((s) => s.operationName === "SaveOnboardingDraft")
      .at(-1)?.variables.input as {
      quantity: number;
      cellarId: string;
      fields: { name: string; attributes: { region?: string } };
    };
    assert.equal(input.quantity, 5);
    assert.equal(input.cellarId, ATTIC);
    assert.equal(input.fields.name, "Mine");
    assert.equal(input.fields.attributes.region, "Rioja");
  });

  test("n-drafts-client-4: a count typed here stands over the one changed there", async () => {
    const id = newDraft();
    read = saved();
    await render(page(id));
    await setNumber("2");
    await render(page(id, false));
    read = saved({ quantity: 5, updatedAt: "2030-01-05T00:00:00Z" });
    await render(page(id));
    assert.equal(countShown(), "2");
  });
});

/** The last save of the draft, as the server got it. */
const lastSave = () =>
  sent.filter((s) => s.operationName === "SaveOnboardingDraft").at(-1)
    ?.variables.input as Record<string, unknown> | undefined;
/** The name in it. */
const savedName = () =>
  (lastSave()?.fields as { name?: string } | undefined)?.name;
const setNumber = async (value: string) => {
  const input = document.querySelector<HTMLInputElement>(
    'input[aria-label="Type a number"]',
  );
  assert.ok(input, "the count");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input),
      "value",
    )?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
};
const HOME = "home";
const TWO_CELLARS = [
  { id: HOME, name: "Home Cellar" },
  { id: "attic", name: "Attic" },
];
const lager = (over: object = {}) => ({
  itemType: "BEER",
  status: "NEEDS_DETAILS",
  cellarId: HOME,
  displayName: "Case Lager",
  draftFields: { name: "Case Lager", attributes: { style: "LAGER" } },
  confirmedFields: ["name", "style"],
  ...over,
});
const openDraft = (id: string, cellars = TWO_CELLARS) =>
  render(
    <ItemOnboarding
      type="BEER"
      chooseType
      leading={close}
      cellars={cellars}
      resumeId={id}
    />,
  );
const shownText = () => document.body.textContent ?? "";
const pick = async (cellar: RegExp) => {
  await click(
    document.querySelector<HTMLElement>('[data-slot="cellar-picker"]'),
    "the picker",
  );
  await click(
    [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) =>
      cellar.test(o.textContent ?? ""),
    ),
    String(cellar),
  );
};
const focusWindow = async () => {
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  await flush();
};
const ELSEWHERE = /changed somewhere else/;
/** The catalog has a look-alike of what is typed. */
const knownLager = () => {
  answers.OnboardingCatalogMatches = () => ({
    itemSearch: {
      __typename: "ItemSearchConnection",
      edges: [
        {
          node: {
            __typename: "ItemSearchResult",
            distance: null,
            item: {
              ...lookAlike(7, "Case Lager"),
              __typename: "Beer",
              type: "BEER",
            },
          },
        },
      ],
    },
  });
};
const typeIn = async (field: string, value: string) => {
  const input = document.querySelector<HTMLInputElement>(field);
  assert.ok(input, field);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input),
      "value",
    )?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
};
/** The look-alike's own Add, on the card above the form's. */
const matchAdd = (n: number) => {
  const card = [...document.querySelectorAll("h2")].find(
    (h) => h.textContent === "Is it this one?",
  )?.parentElement;
  const words = n === 1 ? "Add a beer" : `Add ${n} beers`;
  return [...(card?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent === words,
  );
};
/** Typed, and the look-alike beside it is there. */
const typeLookAlike = async (name = "Case Lager Dark") => {
  await typeName(name);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 600));
  });
  await flush();
};

describe("a draft finished in another browser while its form is open (VH-3)", () => {
  for (const n of ["1", "3"]) {
    test(`Add with a count of ${n} files nothing, says finished, and has no Undo`, async () => {
      const id = newDraft();
      read = lager();
      await openDraft(id);
      if (n !== "1") await setNumber(n);
      // Browser A finishes it.
      read = lager({ status: "CONFIRMED" });
      shelf.add(draftBottleId(id, 0));
      await click(button(/Add (a|3) (beer|bottle|can)/), "Add");
      assert.deepEqual([...shelf], [draftBottleId(id, 0)], "A's bottle only");
      assert.equal(count("AddBottles"), 0);
      assert.match(shownText(), /already finished/);
      assert.equal(button(/Undo/), undefined);
      assert.equal(count("ReopenDraft"), 0);
    });
  }

  /** The finish lands, and neither it nor its batch answers. */
  const looksLost = () => {
    confirmAnswerLost = true;
    answers.BottleBatch = () => ({});
    answers.ResumeBatch = () => ({});
  };
  const foundAgain = () => {
    confirmAnswerLost = false;
    answers.BottleBatch = batches.answers.BottleBatch;
    answers.ResumeBatch = batches.answers.ResumeBatch;
  };
  afterEach(foundAgain);

  test("a retry of this form's own lost answer is an add, with a changed count", async () => {
    const id = newDraft();
    read = lager({ quantity: 3 });
    await openDraft(id);
    looksLost();
    await click(button(/Add 3 /), "Add");
    assert.equal(shelf.size, 3);
    foundAgain();
    await setNumber("2");
    await click(button(/Add 2 /), "Add");
    // What the first try put in, said as it is: Make it 2 is on the sheet.
    assertOnlyBatch(id, 3);
    assert.match(shownText(), /3 beers added/);
    await click(button(/Undo/), "Undo");
    assert.equal(shelf.size, 0);
  });

  test("VH-4: Finish later after a lost answer says it is finished, and leaves the form", async () => {
    const id = newDraft();
    read = lager();
    await openDraft(id);
    looksLost();
    await click(button(/Add a (beer|bottle|can)/), "Add");
    assert.ok(nameInput(), "the form, to try again");
    foundAgain();
    await click(button(/Finish later/), "Finish later");
    assert.equal(nameInput(), null);
    assert.match(shownText(), /already finished|nothing left to add/);
    assert.doesNotMatch(shownText(), /wasn’t saved|wasn't saved/);
    await click(button(/Close/), "Close");
    assert.equal(closed, 1);
  });

  test("VH-4: Close does the same", async () => {
    const id = newDraft();
    read = lager();
    await openDraft(id);
    await typeName("Case Lager 2");
    read = lager({ status: "CONFIRMED" });
    shelf.add(draftBottleId(id, 0));
    await click(button(/Close/), "Close");
    assert.equal(nameInput(), null);
    assert.match(shownText(), /already finished/);
  });
});

describe("Undo of a look-alike's Add on the form (VH-1)", () => {
  test("the count and what was typed come back with the draft", async () => {
    answers.OnboardingCatalogMatches = () => ({
      itemSearch: {
        __typename: "ItemSearchConnection",
        edges: [
          {
            node: {
              __typename: "ItemSearchResult",
              distance: null,
              item: {
                ...lookAlike(7, "Case Lager"),
                __typename: "Beer",
                type: "BEER",
              },
            },
          },
        ],
      },
    });
    try {
      const id = newDraft();
      read = lager({
        draftFields: {
          name: "Case Lager",
          description: "Dark and dry",
          attributes: { style: "LAGER" },
        },
      });
      await openDraft(id);
      await setNumber("4");
      await typeName("Case Lager Dark");
      await act(async () => {
        await new Promise((r) => setTimeout(r, 600));
      });
      await flush();
      await click(matchAdd(4), "the look-alike's Add");
      assert.equal(shelf.size, 4);
      assert.equal(count("ConfirmItemOnboarding"), 0);
      await click(button(/Undo/), "Undo");
      assert.equal(shelf.size, 0);
      assert.equal(lastSave()?.quantity, 4);
      assert.equal(lastSave()?.cellarId, HOME);
      const fields = lastSave()?.fields as {
        name: string;
        description: string;
      };
      // LB55: the name is the drink's it was added as.
      assert.equal(fields.name, "Case Lager");
      assert.equal(fields.description, "Dark and dry");
    } finally {
      delete answers.OnboardingCatalogMatches;
    }
  });
});

describe("Don't add to a cellar, kept on the draft (VH-11, n-drafts-client-3)", () => {
  test("the form keeps it: Add files nothing, and Finish later says so again", async () => {
    for (const how of ["add", "later"]) {
      await act(async () => root.unmount());
      root = createRoot(container);
      sent.length = 0;
      read = lager({ cellarId: null, noCellar: true });
      await openDraft(newDraft());
      assert.equal(button(/Add to Home/), undefined, shownText());
      if (how === "add") {
        await click(button(/\|(Add to catalog|Save to catalog)/), "Add");
        assert.equal(shelf.size, 0);
        assert.equal(count("AddBottles"), 0);
        const input = sent.find(
          (s) => s.operationName === "ConfirmItemOnboarding",
        )?.variables.input as Record<string, unknown>;
        assert.equal(input.noCellar, true);
      } else {
        await click(button(/Finish later/), "Finish later");
        assert.equal(lastSave()?.cellarId, null);
        assert.equal(lastSave()?.noCellar, true);
      }
    }
  });

  test("no cellar nobody chose still aims at home (FR-27)", async () => {
    read = lager({ cellarId: null, noCellar: false });
    await openDraft(newDraft());
    await click(button(/Add a (beer|bottle|can)/), "Add");
    assert.deepEqual(filedInto(), [HOME]);
  });
});

describe("the cellar picked comes back after signing in (n-drafts-client-2)", () => {
  const typeIt = (cellars = TWO_CELLARS) =>
    render(
      <ItemOnboarding
        type="WINE"
        chooseType
        cellars={cellars}
        leading={close}
      />,
    );
  const leaveSignedOut = async () => {
    viewer = "me";
    await typeIt();
    await click(button(/Type it/), "Type it");
    await typeName("Half a name");
    await click(
      document.querySelector<HTMLElement>('[data-slot="cellar-picker"]'),
      "the picker",
    );
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) =>
        /Attic/.test(o.textContent ?? ""),
      ),
      "Attic",
    );
    signedOut = true;
    await click(button(/Finish later/), "Finish later");
    assert.equal(lastSave()?.cellarId, "attic");
    await act(async () => root.unmount());
    root = createRoot(container);
    signedOut = false;
  };
  afterEach(() => window.history.replaceState(null, "", "/add"));

  test("the form is back, aimed at it", async () => {
    await leaveSignedOut();
    await typeIt();
    assert.equal(nameInput()?.value, "Half a name");
    await click(button(/Finish later/), "Finish later");
    assert.equal(lastSave()?.cellarId, "attic");
  });

  test("one no longer theirs is not used", async () => {
    await leaveSignedOut();
    await typeIt([{ id: HOME, name: "Home Cellar" }]);
    assert.equal(nameInput()?.value, "Half a name");
    await click(button(/Finish later/), "Finish later");
    assert.equal(lastSave()?.cellarId, HOME);
  });

  test("somebody else signing in gets neither the text nor the cellar", async () => {
    await leaveSignedOut();
    viewer = "someone-else";
    await typeIt();
    assert.equal(nameInput()?.value ?? "", "");
    await typeName("Theirs");
    await click(button(/Finish later/), "Finish later");
    assert.equal(lastSave()?.cellarId, HOME);
  });

  test("VH-13: the page isn't re-rendered on the refused save, which would send it to a bare sign-in", async () => {
    await leaveSignedOut();
    assert.equal(refreshed, 0);
  });
});

describe("Retake left without a shot (p-camera-2)", () => {
  const pageWith = (shown: boolean, extra: object = {}) =>
    render(
      <Activity mode={shown ? "visible" : "hidden"}>
        <ItemOnboarding
          type="WINE"
          chooseType
          leading={close}
          readNow={{ photo: SHOT, itemType: "WINE" }}
          {...extra}
        />
      </Activity>,
    );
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
  const retake = async () => {
    readFails = "NOTHING_READ";
    await pageWith(true);
    const id = readId();
    await click(button(OPEN_PHOTOS), "Photos");
    await click(button(/Retake/), "Retake");
    readFails = null;
    read = { defaults: { name: "Other", wine: { style: "RED" } } };
    return id;
  };

  test("s-addform-4: Retake on another photo takes the first one's place", async () => {
    readFails = "NOTHING_READ";
    await pageWith(true);
    const first = readId();
    await pickPhoto();
    for (
      let i = 0;
      i < 20 && !/Your photos, 2/.test(document.body.innerHTML);
      i += 1
    ) {
      await flush();
    }
    const second = readId();
    assert.notEqual(second, first);
    const retakeLeft = async (left: number) => {
      await click(button(OPEN_PHOTOS), "Photos");
      const all = [
        ...document.querySelectorAll<HTMLButtonElement>("button"),
      ].filter((b) => /Retake/.test(b.textContent ?? ""));
      assert.equal(all.length, left, ` failed photos: ${shownText()}`);
      await click(all[0], "Retake");
    };
    await retakeLeft(2);
    await retakeLeft(1);
    readFails = null;
    await pickPhoto();
    assert.deepEqual(discarded(), [second], "only the last one is replaced");
  });

  test("left and come back, another bottle's photo replaces nothing", async () => {
    const failedId = await retake();
    await pageWith(false);
    await pageWith(true);
    await pickPhoto();
    assert.notEqual(readId(), failedId, "the new photo was read");
    assert.deepEqual(discarded(), []);
  });

  test("a bottle typed instead ends it too", async () => {
    await retake();
    await click(button(/Type it/), "Type it");
    await render(<div />);
    assert.deepEqual(discarded(), []);
  });

  test("shot offline, it replaces the photo once it is sent", async () => {
    const failedId = await retake();
    await online(false);
    await pickPhoto();
    assert.deepEqual(discarded(), []);
    await online(true);
    await flush();
    assert.deepEqual(discarded(), [failedId]);
  });
});

describe("a sure match shot for no cellar, sent later (p-camera-1)", () => {
  const known = () => {
    read = {
      status: "EXTRACTED",
      confidence: 0.97,
      detectedItemType: "WINE",
      duplicateChecked: true,
      frontLabelImageId: "file-label",
      defaults: {
        name: "Ridge Lytton Springs",
        vintage: "2019",
        wine: { vintage: "2019", style: "RED" },
      },
    };
    answers.OnboardingCatalogMatches = () => ({
      itemSearch: {
        __typename: "ItemSearchConnection",
        edges: [
          {
            node: {
              __typename: "ItemSearchResult",
              distance: null,
              item: {
                ...lookAlike(1, "Ridge Lytton Springs"),
                vintage: "2019",
              },
            },
          },
        ],
      },
    });
  };
  afterEach(() => {
    delete answers.OnboardingCatalogMatches;
    delete answers.ClassifyCapturePhoto;
  });
  const shootNone = async (routing: boolean) => {
    known();
    await render(
      <ItemOnboarding
        type="WINE"
        chooseType
        leading={close}
        cellars={TWO_CELLARS}
        routing={routing}
      />,
    );
    await click(
      document.querySelector<HTMLElement>('[data-slot="cellar-picker"]'),
      "the picker",
    );
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) =>
        /Don.t add to a cellar/.test(o.textContent ?? ""),
      ),
      "none",
    );
    if (!routing) await online(false);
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
    if (!routing) await online(true);
    await flush();
    await flush();
  };

  for (const routing of [true, false]) {
    test(`${routing ? "through the photo router" : "taken offline"}: saved with no question`, async () => {
      answers.ClassifyCapturePhoto = () => ({
        classifyCapturePhoto: {
          __typename: "CapturePhotoClassification",
          kind: "LABEL",
          itemType: "WINE",
        },
      });
      await shootNone(routing);
      assert.match(shownText(), /Ridge Lytton Springs/);
      assert.doesNotMatch(shownText(), /What is it\?/);
      assert.equal(count("SaveOnboardingDraft"), 0, "no draft to finish");
      assert.equal(shelf.size, 0, "and no bottle");
    });
  }
});

describe("a draft kept after the session ended (R-105)", () => {
  const typed = async () => {
    viewer = "me";
    await render(<ItemOnboarding type="WINE" chooseType leading={close} />);
    await click(button(/Type it/), "Type it");
    await typeName("Half a name");
    signedOut = true;
  };
  afterEach(() => window.history.replaceState(null, "", "/add"));

  for (const how of [/Close/, /Finish later/]) {
    test(`${how.source}: says so with a way to sign in, and signing in lands on the text`, async () => {
      await typed();
      await click(button(how), how.source);
      assert.equal(closed, 0);
      assert.deepEqual(
        toasts.map((t) => [t.title, t.actionLabel]),
        [["You’re signed out. Sign in again.", "Sign in"]],
      );
      assert.equal(window.location.search, "?typing=1");
      // Signed in, back at that address.
      await act(async () => root.unmount());
      root = createRoot(container);
      signedOut = false;
      await render(<ItemOnboarding type="WINE" chooseType leading={close} />);
      assert.equal(nameInput()?.value, "Half a name");
      await click(button(/Close/), "Close");
      assert.equal(count("SaveOnboardingDraft"), 2);
      assert.equal(window.location.search, "");
    });
  }
});

describe("a finished draft undone elsewhere while it is open (R-132)", () => {
  test("Add adds nothing, says it was reopened, and leads to its form", async () => {
    const id = newDraft();
    read = { status: "CONFIRMED", displayName: "Demo Rioja" };
    await render(
      <ItemOnboarding
        type="WINE"
        chooseType
        leading={close}
        cellarId="home"
        cellars={[{ id: "home", name: "Home" }]}
        resumeId={id}
      />,
    );
    read = {
      status: "NEEDS_DETAILS",
      reopenCount: 1,
      draftFields: { name: "Demo Rioja" },
    };
    await click(button(/Add a bottle/), "Add");
    assert.equal(shelf.size, 0);
    const said = document.body.textContent ?? "";
    assert.match(said, /This draft was reopened/);
    assert.doesNotMatch(said, /already finished/);
    await click(button(/Finish it/), "Finish it");
    assert.equal(nameInput()?.value, "Demo Rioja");
  });
});

describe("a counted draft reopened to Which one? (H-86)", () => {
  const CELLAR = "5bd2c8ae-0000-4000-8000-000000000086";
  const addThree = async () => {
    read = {
      itemType: "WINE",
      cellarId: CELLAR,
      quantity: 3,
      toFinishReason: "WHICH_ONE",
      draftFields: { name: "Case Red" },
      confirmedFields: ["name"],
      vintageAnswer: "UNANSWERED",
      candidates: {
        __typename: "C",
        edges: ["Vigneto Rosso", "Collina Rosso"].map((name, i) => ({
          __typename: "E",
          node: {
            __typename: "N",
            confidence: 0.5,
            item: lookAlike(i, name),
          },
        })),
      },
    };
    const id = newDraft();
    await render(
      <ItemOnboarding
        type="WINE"
        chooseType
        cellarId={CELLAR}
        resumeId={id}
        leading={close}
      />,
    );
    await click(button(/Add 3, Vigneto Rosso/), "Add 3");
    assert.equal(shelf.size, 3);
    return id;
  };
  const undo = async () => {
    const added = toasts.find(
      (t) => t.title === "Added 3 bottles of Vigneto Rosso",
    );
    assert.ok(added?.undo, JSON.stringify(toasts));
    await act(async () => added.undo?.());
    await flush();
  };

  test("Undo takes all three back and restores the draft", async () => {
    const id = await addThree();
    await undo();
    assert.equal(shelf.size, 0);
    assert.equal(
      sent.find((s) => s.operationName === "ReopenDraft")?.variables
        .onboardingId,
      id,
    );
    assert.equal(count("SaveOnboardingDraft"), 0);
  });

  test("one opened since stays, and the draft comes back counting two", async () => {
    await addThree();
    openedSince = 1;
    await undo();
    assert.equal(shelf.size, 1);
    assert.equal(count("ReopenDraft"), 1);
    const save = sent.find((s) => s.operationName === "SaveOnboardingDraft");
    const input = save?.variables.input as Record<string, unknown>;
    assert.equal(input.quantity, 2);
    assert.deepEqual(input.fields, { name: "Case Red", noneOfThese: false });
    assert.ok(toasts.some((t) => /Took back 2\. 1 was opened/.test(t.title)));
  });
});

describe("a draft opened by an address that names no kind (VM-1)", () => {
  const open = (id: string, extra: object = {}) =>
    render(
      <ItemOnboarding
        type="WINE"
        chooseType
        typeExplicit={false}
        leading={close}
        cellars={TWO_CELLARS}
        resumeId={id}
        {...extra}
      />,
    );

  test("it opens, and is kept, as the kind it is", async () => {
    read = lager();
    await open(newDraft());
    assert.equal(nameInput()?.value, "Case Lager");
    assert.match(shownText(), /Brewery/);
    assert.doesNotMatch(shownText(), /Winery|Vintage/);
    await typeName("Case Lager 2");
    await click(button(/Finish later/), "Finish later");
    assert.equal(lastSave()?.itemType, "BEER");
  });

  test("an address naming another kind doesn't change it", async () => {
    read = lager();
    await open(newDraft(), { typeExplicit: true });
    assert.match(shownText(), /Brewery/);
  });

  test("a draft with no kind of its own takes the one it was opened as", async () => {
    read = {
      status: "NEEDS_DETAILS",
      itemType: "WINE",
      toFinishReason: "UNKNOWN_KIND",
      cellarId: HOME,
    };
    await open(newDraft(), { type: "BEER", typeExplicit: true });
    assert.match(shownText(), /Brewery/);
  });

  test("kept with Don't add to a cellar: its own kind, and no cellar (VN-4)", async () => {
    read = lager({ cellarId: null, noCellar: true });
    await open(newDraft());
    assert.match(shownText(), /Brewery/);
    assert.equal(button(/Add to Home/), undefined, shownText());
    await click(button(/\|(Add|Save) to catalog/), "Add");
    assert.equal(count("ConfirmItemOnboarding"), 1);
    assert.equal(shelf.size, 0);
  });

  test("details its kind can't hold are refused in plain words, and stay (R-191)", async () => {
    const { ConfirmNeedsDetailsDraft: confirm, ConfirmDrafts: finish } =
      answers;
    answers.ConfirmDrafts = () => ({
      answer: {
        ...notFound,
        __typename: "ConflictError",
        code: "CONFLICT",
        reason: "READY_CHANGED",
      },
    });
    answers.ConfirmNeedsDetailsDraft = () => ({
      confirmItemOnboarding: {
        ...notFound,
        __typename: "ValidationError",
        code: "VALIDATION",
        message: "style is not one in the list of beer_style",
      },
    });
    try {
      read = lager();
      await open(newDraft());
      await click(button(/Add a (beer|bottle|can)/), "Add");
      const said = document.querySelector('[role="alert"]')?.textContent ?? "";
      assert.match(said, /[A-Z].*\./, shownText());
      assert.doesNotMatch(said, /beer_style|VALIDATION/);
      assert.equal(nameInput()?.value, "Case Lager");
      assert.equal(shelf.size, 0);
    } finally {
      if (confirm !== undefined) answers.ConfirmNeedsDetailsDraft = confirm;
      if (finish !== undefined) answers.ConfirmDrafts = finish;
    }
  });

  test("no kind is shown while it is being read", async () => {
    const start = answers.OnboardingStart;
    const real = globalThis.fetch;
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
      if (String(args[1]?.body).includes("startItemOnboarding")) await held;
      return real(...args);
    }) as typeof fetch;
    try {
      read = lager();
      await open(newDraft());
      assert.equal(nameInput(), null);
      assert.doesNotMatch(shownText(), /wine/i);
      assert.equal(document.querySelector("canvas"), null);
      answer();
      await flush();
      assert.match(shownText(), /Brewery/);
    } finally {
      globalThis.fetch = real;
      if (start !== undefined) answers.OnboardingStart = start;
    }
  });
});

describe("a draft changed somewhere else while its form is open (VN-1)", () => {
  const changed = (over: object = {}) =>
    lager({
      quantity: 5,
      cellarId: "attic",
      draftFields: { name: "Theirs", attributes: { style: "LAGER" } },
      updatedAt: "2030-01-02T00:00:00Z",
      ...over,
    });
  const files = () => finishesSent().length + shelf.size;

  test("it follows when the window gets focus again", async () => {
    read = lager();
    await openDraft(newDraft());
    read = changed();
    await focusWindow();
    assert.equal(nameInput()?.value, "Theirs");
    assert.ok(button(/Add 5 /), shownText());
    assert.match(shownText(), ELSEWHERE);
  });

  test("nothing changed: focus says nothing, and typed text stays", async () => {
    read = lager();
    await openDraft(newDraft());
    await typeName("Mine");
    await focusWindow();
    assert.equal(nameInput()?.value, "Mine");
    // Touched with the same content is no change.
    read = lager({ updatedAt: "2030-01-03T00:00:00Z" });
    await focusWindow();
    assert.equal(nameInput()?.value, "Mine");
    assert.doesNotMatch(shownText(), ELSEWHERE);
  });

  test("Add files nothing until it is tapped again, then what the draft holds", async () => {
    read = lager();
    await openDraft(newDraft());
    read = changed();
    await click(button(/Add a (beer|bottle|can)/), "Add");
    assert.equal(files(), 0);
    assert.match(shownText(), ELSEWHERE);
    assert.equal(nameInput()?.value, "Theirs");
    await click(button(/Add 5 /), "Add again");
    assert.equal(shelf.size, 5);
    assert.deepEqual(filedInto(), ["attic"]);
  });

  for (const brandName of ["Their Brewery", null]) {
    test(`WN-1: its maker follows too: ${brandName}`, async () => {
      const mine = { name: "Lager", brandName: "My Brewery" };
      // The label's read names it too: emptied there, it must not come back.
      const defaults = { name: "Lager", brandName: "My Brewery", beer: {} };
      read = lager({ draftFields: mine, defaults });
      await openDraft(newDraft());
      const maker = () =>
        document.querySelector<HTMLInputElement>("input[role=combobox]");
      assert.equal(maker()?.value, "My Brewery");
      read = changed({
        draftFields: {
          name: "Lager",
          brandName,
        },
        defaults,
        confirmedFields: ["name", "style", "brandName"],
      });
      await click(button(/Add a (beer|bottle|can)/), "Add");
      assert.equal(files(), 0);
      assert.equal(maker()?.value, brandName ?? "");
      // Typed here, it stays over what they put next.
      const box = maker();
      assert.ok(box);
      await act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set?.call(box, "Typed here");
        box.dispatchEvent(new Event("input", { bubbles: true }));
      });
      read = changed({
        draftFields: { name: "Lager", brandName: "Third Brewery" },
      });
      await focusWindow();
      assert.equal(maker()?.value, "Typed here");
    });
  }

  test("Finish later saves nothing until it is tapped again", async () => {
    read = lager();
    await openDraft(newDraft());
    await typeName("Mine");
    read = changed();
    await click(button(/Finish later/), "Finish later");
    assert.equal(count("SaveOnboardingDraft"), 0);
    assert.match(shownText(), ELSEWHERE);
    await click(button(/Finish later/), "Finish later again");
    assert.equal(savedName(), "Mine");
    assert.equal(lastSave()?.quantity, 5);
    assert.equal(lastSave()?.cellarId, "attic");
  });

  test("Close keeps what was typed over the rest as it is now", async () => {
    read = lager();
    await openDraft(newDraft());
    await typeName("Mine");
    read = changed();
    await click(button(/Close/), "Close");
    assert.equal(savedName(), "Mine");
    assert.equal(lastSave()?.quantity, 5);
    assert.equal(lastSave()?.cellarId, "attic");
    assert.equal(closed, 1);
  });

  test("a look-alike's Add waits for a second tap too", async () => {
    knownLager();
    try {
      read = lager();
      await openDraft(newDraft());
      await typeLookAlike();
      read = changed();
      await click(matchAdd(1), "the look-alike's Add");
      assert.equal(shelf.size, 0);
      assert.match(shownText(), ELSEWHERE);
      await click(matchAdd(5), "again");
      assert.equal(shelf.size, 5);
    } finally {
      delete answers.OnboardingCatalogMatches;
    }
  });

  test("the look-alike's card tapped while the form's Add is on its way adds nothing more", async () => {
    knownLager();
    const real = globalThis.fetch;
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    try {
      // With a maker the form doesn't ask about the look-alike (LB29).
      read = lager({
        draftFields: {
          name: "Case Lager",
          brandName: "Demo Brewery",
          attributes: { style: "LAGER" },
        },
      });
      await openDraft(newDraft());
      const add = [
        ...document.querySelectorAll<HTMLButtonElement>("button"),
      ].findLast((b) => b.textContent === "Add a beer");
      const card = matchAdd(1);
      assert.ok(add && card, shownText());
      globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
        if (String(args[1]?.body).includes("DraftNow")) await held;
        return real(...args);
      }) as typeof fetch;
      await act(async () => add.click());
      await click(card, "the card");
      answer();
      await flush();
      assert.equal(finishesSent().length, 1, "the form's drink");
      assert.equal(count("AddBottles"), 0, "not the card's");
    } finally {
      globalThis.fetch = real;
      delete answers.OnboardingCatalogMatches;
    }
  });

  test("a read that fails goes on as before", async () => {
    const now = answers.DraftNow;
    read = lager({ cellarId: null, noCellar: true });
    await openDraft(newDraft());
    answers.DraftNow = () => ({});
    try {
      await click(button(/Finish later/), "Finish later");
      assert.equal(count("SaveOnboardingDraft"), 1);
    } finally {
      if (now !== undefined) answers.DraftNow = now;
    }
  });

  test("a read that hangs lets the tap go on after 4 s", async () => {
    read = lager();
    await openDraft(newDraft());
    const real = globalThis.fetch;
    globalThis.fetch = ((...args: Parameters<typeof fetch>) =>
      String(args[1]?.body).includes("DraftNow")
        ? new Promise(() => {})
        : real(...args)) as typeof fetch;
    try {
      await click(button(/Finish later/), "Finish later");
      assert.equal(count("SaveOnboardingDraft"), 0);
      await act(async () => {
        await new Promise((r) => setTimeout(r, 4_100));
      });
      await flush();
      assert.equal(count("SaveOnboardingDraft"), 1);
    } finally {
      globalThis.fetch = real;
    }
  });

  test("s-addform-1: its cellar taken off, with none chosen, it aims at home", async () => {
    read = lager({ cellarId: "attic" });
    await openDraft(newDraft());
    read = lager({ updatedAt: "2030-01-02T00:00:00Z", cellarId: null });
    await focusWindow();
    await click(button(/Add a (beer|bottle|can)/), "Add");
    assert.deepEqual(filedInto(), [HOME]);
  });

  for (const typed of [false, true]) {
    test(`R-281: its new kind comes with its own details${typed ? ", over one typed for the old" : ""}`, async () => {
      read = lager({
        itemType: "WINE",
        draftFields: {
          name: "Case",
          attributes: { style: "RED", region: "Bandol" },
        },
        confirmedFields: ["name", "style", "region"],
      });
      await openDraft(newDraft());
      if (typed) await typeIn('[name="attributes.region"]', "Typed");
      read = changed({
        draftFields: {
          name: "Case",
          attributes: { style: "LAGER", alcoholContentPercentage: 5 },
        },
        confirmedFields: ["name", "style", "alcoholContentPercentage"],
      });
      await focusWindow();
      assert.match(shownText(), /Brewery/);
      await click(button(/Finish later/), "Finish later");
      assert.equal(lastSave()?.itemType, "BEER");
      const { fields, confirmedFields } = lastSave() as {
        fields: { attributes: object };
        confirmedFields: string[];
      };
      assert.deepEqual(fields.attributes, {
        style: "LAGER",
        alcoholContentPercentage: 5,
      });
      assert.ok(confirmedFields.includes("style"), "still settled");
    });
  }

  test("a cellar picked here stands", async () => {
    read = lager({ cellarId: null, noCellar: true });
    await openDraft(newDraft());
    await pick(/Attic/);
    read = changed({ cellarId: HOME });
    await focusWindow();
    await click(button(/Finish later/), "Finish later");
    assert.equal(lastSave()?.cellarId, "attic");
  });
});

describe("a label left reading that turned out another kind (R-248)", () => {
  const start = answers.OnboardingStart;
  const now = answers.DraftNow;
  let second: Record<string, unknown> = {};
  let secondId: unknown;
  const byId = (id: unknown) => {
    const first = {
      ...session(id),
      itemType: "WINE",
      detectedItemType: "BEER",
      defaults: {},
      updatedAt: "2030-01-01T00:00:01Z",
    };
    return id === secondId ? { ...session(id), ...second } : first;
  };
  /** Read as wine, then as the beer it is, and opened from the toast. */
  const review = async () => {
    const id = newDraft();
    second = {
      itemType: "BEER",
      detectedItemType: "BEER",
      defaults: { name: "Spotted Cow", beer: { style: "LAGER" } },
      updatedAt: "2030-01-01T00:00:02Z",
    };
    answers.OnboardingStart = (v) => {
      if ((v.input as { itemType: string }).itemType === "BEER") {
        secondId = v.onboardingId;
      }
      return { startItemOnboarding: byId(v.onboardingId) };
    };
    answers.DraftNow = (v) => ({ itemOnboarding: byId(v.onboardingId) });
    await captureDrafts.track(id, { label: "wine", resumeHref: "/add" }, () =>
      readDefaults({
        urqlClient: new Client({
          url: "http://localhost/api/graphql",
          exchanges: [fetchExchange],
          preferGetMethod: false,
        }),
        itemType: "WINE",
        itemOnboardingId: id,
        frontLabelFileId: "file-label",
      }),
    );
    assert.notEqual(secondId, id);
    await openDraft(id);
    assert.equal(nameInput()?.value, "Spotted Cow");
  };
  afterEach(() => {
    if (start !== undefined) answers.OnboardingStart = start;
    if (now !== undefined) answers.DraftNow = now;
    secondId = undefined;
  });

  test("coming back to the window keeps the read", async () => {
    await review();
    await focusWindow();
    assert.equal(nameInput()?.value, "Spotted Cow");
    assert.doesNotMatch(shownText(), ELSEWHERE);
  });

  test("the first Add adds it, from the session it was read in", async () => {
    await review();
    await click(button(/Looks right/), "Looks right");
    await click(button(/Add a (beer|bottle|can)/), "Add");
    assert.doesNotMatch(shownText(), ELSEWHERE);
    assert.deepEqual(
      finishesSent().map(({ id }) => id),
      [secondId],
    );
    assert.equal(shelf.size, 1);
  });

  test("saved and changed there since, the form still follows it", async () => {
    await review();
    second = {
      ...second,
      status: "NEEDS_DETAILS",
      cellarId: HOME,
      draftFields: { name: "Theirs", attributes: { style: "LAGER" } },
      confirmedFields: ["name", "style"],
      updatedAt: "2030-01-03T00:00:00Z",
    };
    await focusWindow();
    assert.equal(nameInput()?.value, "Theirs");
    assert.match(shownText(), ELSEWHERE);
  });

  test("deleted since, it says so and adds nothing", async () => {
    await review();
    await click(button(/Looks right/), "Looks right");
    second = { ...second, status: "DISCARDED" };
    await click(button(/Add a (beer|bottle|can)/), "Add");
    assert.match(shownText(), /This draft was deleted/);
    assert.equal(count("ConfirmItemOnboarding") + shelf.size, 0);
  });
});

describe("a back label read into a stored draft (R-280)", () => {
  const start = answers.OnboardingStart;
  const now = answers.DraftNow;
  let id = "";
  let backs: unknown[] = [];
  /** What the back label's own session holds. */
  let back: Record<string, unknown> = {};
  const byId = (asked: unknown) =>
    asked === id
      ? session(asked)
      : {
          ...session(asked),
          status: "COMPLETED",
          quantity: 1,
          cellarId: null,
          draftFields: null,
          confirmedFields: [],
          updatedAt: "2030-01-09T00:00:00Z",
          ...back,
        };
  beforeEach(() => {
    id = newDraft();
    backs = [];
    back = {
      detectedItemType: "BEER",
      defaults: {
        name: "Lager off the back",
        description: "From the back",
        beer: { style: "LAGER" },
      },
    };
    answers.OnboardingStart = (v) => {
      if (v.onboardingId !== id) {
        if (readFails !== null) {
          return {
            startItemOnboarding: {
              ...notFound,
              code: "VALIDATION",
              reason: readFails,
            },
          };
        }
        backs.push(v.onboardingId);
      }
      return { startItemOnboarding: byId(v.onboardingId) };
    };
    answers.DraftNow = (v) => ({ itemOnboarding: byId(v.onboardingId) });
  });
  afterEach(() => {
    if (start !== undefined) answers.OnboardingStart = start;
    if (now !== undefined) answers.DraftNow = now;
  });
  const stored = (over: object = {}) =>
    lager({
      quantity: 3,
      cellarId: "attic",
      frontLabelImageId: "file-front",
      draftFields: {
        name: "Case Lager",
        brandName: "Kept Brewery",
        attributes: { style: "LAGER" },
      },
      confirmedFields: ["name", "style", "brandName"],
      ...over,
    });
  const elsewhere = (over: object = {}) =>
    stored({ quantity: 5, updatedAt: "2030-01-02T00:00:00Z", ...over });
  const shoot = async () => {
    await click(button(/Add back label/), "Add back label");
    const library =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    assert.ok(library, "the camera's picker");
    Object.defineProperty(library, "files", {
      configurable: true,
      value: [new File(["x"], "back.jpg", { type: "image/jpeg" })],
    });
    await act(async () => {
      library.dispatchEvent(new Event("change", { bubbles: true }));
    });
    for (let i = 0; i < 4; i += 1) await flush();
  };
  const withBack = async (over: object = {}) => {
    read = stored(over);
    await openDraft(id);
    await shoot();
    assert.equal(backs.length, 1, shownText());
  };
  const maker = () =>
    document.querySelector<HTMLInputElement>("input[role=combobox]")?.value;
  const looksRight = async () => {
    const tick = button(/Looks right/);
    if (tick !== undefined) await click(tick, "Looks right");
  };
  const intact = () => {
    assert.doesNotMatch(shownText(), ELSEWHERE);
    assert.equal(nameInput()?.value, "Case Lager");
    assert.equal(maker(), "Kept Brewery");
    assert.ok(button(/Add 3 /), shownText());
  };
  const addsAll = async (n: number, cellar: string) => {
    await looksRight();
    await click(button(new RegExp(`Add ${n} `)), "Add");
    assert.equal(shelf.size, n, shownText());
    assert.deepEqual(finishesSent(), [{ id: backs.at(-1), quantity: n }]);
    assert.deepEqual(filedInto(), [cellar]);
  };

  test("one tap adds the draft's count, in its cellar, as it was kept", async () => {
    await withBack();
    await addsAll(3, "attic");
    assert.equal(
      (lastSave()?.fields as { brandName?: string } | undefined)?.brandName,
      "Kept Brewery",
    );
  });

  test("focus, then Finish later: nothing counts as changed, and all of it is saved", async () => {
    await withBack();
    await typeName("Mine");
    await focusWindow();
    assert.equal(nameInput()?.value, "Mine");
    assert.doesNotMatch(shownText(), ELSEWHERE);
    await click(button(/Finish later/), "Finish later");
    assert.equal(savedName(), "Mine");
    assert.equal(lastSave()?.quantity, 3);
    assert.equal(lastSave()?.cellarId, "attic");
    assert.equal(
      (lastSave()?.fields as { description?: string } | undefined)?.description,
      "From the back",
    );
  });

  test("Close keeps the count, the cellar and what the label said", async () => {
    await withBack();
    await typeName("Mine");
    await click(button(/Close/), "Close");
    assert.equal(savedName(), "Mine");
    assert.equal(lastSave()?.quantity, 3);
    assert.equal(lastSave()?.cellarId, "attic");
    assert.equal(closed, 1);
  });

  test("a look-alike's Add adds the draft's count at the first tap", async () => {
    knownLager();
    try {
      // A surer read of a counted draft asks "In Attic already?" instead.
      await withBack({ confidence: 0.5 });
      await typeLookAlike();
      await click(matchAdd(3), "the look-alike's Add");
      assert.equal(shelf.size, 3);
      assert.doesNotMatch(shownText(), ELSEWHERE);
    } finally {
      delete answers.OnboardingCatalogMatches;
    }
  });

  test("a back label that can't be read, then one that can", async () => {
    read = stored();
    await openDraft(id);
    const upload = answers.CreateUploadTarget;
    answers.CreateUploadTarget = () => ({});
    try {
      await shoot();
    } finally {
      if (upload !== undefined) answers.CreateUploadTarget = upload;
    }
    assert.equal(backs.length, 0);
    await focusWindow();
    intact();
    await shoot();
    await focusWindow();
    intact();
    await addsAll(3, "attic");
  });

  test("a back label with nothing on it leaves the draft its own session", async () => {
    read = stored();
    await openDraft(id);
    readFails = "NOTHING_READ";
    await shoot();
    readFails = null;
    await focusWindow();
    intact();
    await click(button(/Add 3 /), "Add");
    assert.equal(finishesSent()[0]?.id, id);
    assert.equal(shelf.size, 3);
  });

  test("a back label that says another kind is saved as the form's before the add", async () => {
    back = { ...back, itemType: "WINE", detectedItemType: "BEER" };
    await withBack();
    await focusWindow();
    intact();
    await looksRight();
    await click(button(/Add 3 /), "Add");
    assert.equal(lastSave()?.onboardingId, backs[0]);
    assert.equal(lastSave()?.itemType, "BEER");
    assert.equal(shelf.size, 3);
  });

  test("the draft changed elsewhere since: said once, then added as it is now", async () => {
    await withBack();
    await looksRight();
    read = elsewhere({ cellarId: HOME });
    await click(button(/Add 3 /), "Add");
    assert.match(shownText(), ELSEWHERE);
    assert.equal(finishesSent().length + shelf.size, 0);
    await addsAll(5, HOME);
  });

  test("its kind changed elsewhere since: the add's session is saved as that kind first", async () => {
    await withBack();
    read = elsewhere({
      itemType: "WINE",
      draftFields: { name: "Case", attributes: { style: "RED" } },
      confirmedFields: ["name", "style", "vintage"],
      vintageAnswer: "NON_VINTAGE",
    });
    await focusWindow();
    assert.match(shownText(), /Winery/);
    await looksRight();
    await click(button(/Add 5 /), "Add");
    assert.equal(lastSave()?.onboardingId, backs[0], shownText());
    assert.equal(lastSave()?.itemType, "WINE");
    assert.equal(shelf.size, 5, shownText());
  });

  test("hidden and shown again, a change elsewhere doesn't drop the back label", async () => {
    const page = (shown: boolean) => (
      <Activity mode={shown ? "visible" : "hidden"}>
        <ItemOnboarding
          type="BEER"
          chooseType
          leading={close}
          cellars={TWO_CELLARS}
          resumeId={id}
        />
      </Activity>
    );
    read = stored();
    await render(page(true));
    await shoot();
    await render(page(false));
    read = elsewhere();
    await render(page(true));
    assert.ok(button(/Add 5 /), shownText());
    await looksRight();
    await click(button(/Add 5 /), "Add");
    assert.equal(finishesSent()[0]?.id, backs[0]);
  });

  for (const [status, says] of [
    ["CONFIRMED", /already finished/],
    ["DISCARDED", /This draft was deleted/],
  ] as const) {
    for (const tap of [/Add 3 /, /Finish later/, /Close/]) {
      test(`${status} elsewhere since: ${tap} says so and writes nothing`, async () => {
        await withBack();
        await typeName("Mine");
        await looksRight();
        read = elsewhere({ status, quantity: 1 });
        // Finished there: its one bottle is in.
        if (status === "CONFIRMED") shelf.add(draftBottleId(id, 0));
        const there = shelf.size;
        await click(button(tap), String(tap));
        assert.match(shownText(), says);
        assert.equal(nameInput(), null);
        assert.equal(finishesSent().length, 0);
        assert.equal(shelf.size, there);
        assert.equal(count("SaveOnboardingDraft"), 0);
      });
    }
  }
});

describe("a stored draft whose label can't be read (R-248)", () => {
  test("R-454: its kind can be changed on the form, and is saved", async () => {
    read = lager({ itemType: "WINE", draftFields: null, defaults: null });
    readFails = "NOTHING_READ";
    await openDraft(newDraft());
    const kind = [
      ...document.querySelectorAll<HTMLElement>('[data-slot="type-option"]'),
    ].find((o) => o.textContent?.includes("Beer"));
    await click(kind, `Beer: ${shownText()}`);
    await typeName("Mine");
    await click(button(/Finish later/), "Finish later");
    assert.equal(lastSave()?.itemType, "BEER");
  });

  test("it opens in its own cellar, and Finish later saves at the first tap", async () => {
    read = lager({ cellarId: "attic", draftFields: null });
    readFails = "NOTHING_READ";
    await openDraft(newDraft());
    await typeName("Mine");
    await click(button(/Finish later/), "Finish later");
    assert.doesNotMatch(shownText(), ELSEWHERE);
    assert.equal(savedName(), "Mine");
    assert.equal(lastSave()?.cellarId, "attic");
  });

  test("a refused look at a changed draft empties nothing on the screen", async () => {
    read = lager();
    await openDraft(newDraft());
    read = lager({ quantity: 5, updatedAt: "2030-01-02T00:00:00Z" });
    readFails = "NOTHING_READ";
    await focusWindow();
    assert.equal(nameInput()?.value, "Case Lager");
    assert.ok(button(/Add 5 /), "its count is known, and followed");
  });
});

describe("a draft deleted somewhere else (VN-2)", () => {
  const deleted = async (tap: RegExp, what: string) => {
    const id = newDraft();
    read = lager({ cellarId: null, noCellar: true });
    await openDraft(id);
    if (/look/.test(what)) await typeLookAlike();
    read = lager({ status: "DISCARDED" });
    await click(button(tap), what);
    assert.match(shownText(), /This draft was deleted/);
    assert.equal(nameInput(), null);
    assert.equal(count("ConfirmItemOnboarding"), 0);
    assert.equal(count("SaveOnboardingDraft"), 0);
    assert.equal(shelf.size, 0);
  };
  test("Add", () => deleted(/\|(Add|Save) to catalog/, "Add"));
  test("Finish later", () => deleted(/Finish later/, "Finish later"));
  test("a look-alike", async () => {
    knownLager();
    try {
      await deleted(/^Use Case Lager|\|Use this/, "the look-alike");
    } finally {
      delete answers.OnboardingCatalogMatches;
    }
  });
});

test("R-622: Undo on the sheet leaves by the way every add does, off the sheet's own entry", async () => {
  read = lager();
  await openDraft(newDraft());
  await click(button(/\|Add a beer/), "Add");
  assert.match(shownText(), /added/);
  replaced.length = 0;
  await click(button(/Undo/), "Undo");
  await act(async () => {
    await new Promise((r) => setTimeout(r, 60));
  });
  assert.deepEqual(
    replaced.map(({ href, onSheet }) => [href.split("?")[0], onSheet]),
    [["/to-finish", false]],
  );
});

test("R-625: Finish later goes back to To finish when it was opened there", async () => {
  const { recordNavigation } = await import("@/components/app/nav-history");
  for (const [from, to] of [
    ["/to-finish", "/to-finish"],
    ["/friends", `/cellars/${HOME}/items`],
  ] as const) {
    window.sessionStorage.clear();
    replaced.length = 0;
    recordNavigation(from);
    recordNavigation("/add");
    read = lager();
    await openDraft(newDraft());
    await click(button(/Finish later/), "Finish later");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    assert.equal(replaced.at(-1)?.href, to);
    await render(null);
  }
});

describe("a drink added with no bottle (VN-3)", () => {
  test("Undo brings its draft back as the form held it", async () => {
    const id = newDraft();
    read = lager({ cellarId: null, noCellar: true });
    await openDraft(id);
    await typeName("Case Lager Dark");
    await click(button(/\|(Add|Save) to catalog/), "Add");
    assert.match(shownText(), /Added to the catalog/);
    await click(button(/Undo/), "Undo");
    assert.equal(count("TakeBackCellarItems"), 0);
    assert.equal(count("UndoBatch"), 0);
    assert.equal(count("ReopenDraft"), 1);
    assert.equal(lastSave()?.onboardingId, id);
    assert.equal(lastSave()?.cellarId, null);
    assert.equal(lastSave()?.noCellar, true);
    assert.equal(savedName(), "Case Lager Dark");
    assert.ok(toasts.some((t) => t.title === "Back on To finish"));
  });

  test("one the catalog had is not said to be added to it", async () => {
    knownLager();
    try {
      read = lager({ cellarId: null, noCellar: true });
      await openDraft(newDraft());
      await typeLookAlike();
      await click(button(/^Use Case Lager|\|Use this/), "the look-alike");
      assert.match(shownText(), /Saved, not in a cellar/);
      assert.doesNotMatch(shownText(), /Added to the catalog/);
      assert.ok(button(/Undo/));
    } finally {
      delete answers.OnboardingCatalogMatches;
    }
  });
});

describe("Undo on the strip of a draft finished there (s-addform-2)", () => {
  test("the draft comes back as its form held it", async () => {
    read = {
      itemType: "BEER",
      detectedItemType: "BEER",
      confidence: 0.4,
      duplicateChecked: true,
      defaults: { name: "Sotol", beer: { style: "LAGER" } },
    };
    await shoot(SHOT, {
      type: "BEER",
      cellarId: HOME,
      cellars: TWO_CELLARS,
      readNow: { photo: SHOT, itemType: "BEER" },
    });
    read = {
      ...read,
      cellarId: HOME,
      draftFields: { name: "Sotol", attributes: { style: "LAGER" } },
      confirmedFields: ["name", "style"],
    };
    await click(button(/Finish/), "Finish");
    await typeName("Sotol Reserve");
    await click(button(/Add a (beer|bottle|can)/), "Add");
    await click(button(/Undo/), "the strip's Undo");
    assert.equal(count("ReopenDraft"), 1);
    assert.equal(savedName(), "Sotol Reserve");
  });
});

describe("an add and its Undo, each telling what is so", () => {
  test("YA-3: a leftover's bottles were in already: none is claimed, and no Undo takes them", async () => {
    knownLager();
    try {
      const id = newDraft();
      read = lager({ quantity: 3 });
      for (const n of [0, 1, 2]) {
        const bottle = draftBottleId(id, 0, n);
        shelf.add(bottle);
        shelfItems.set(bottle, { id: "w7", type: "BEER" });
      }
      await openDraft(id);
      await typeLookAlike();
      await click(matchAdd(3), "the look-alike's Add");
      assert.equal(shelf.size, 3);
      assert.match(shownText(), /Already added/);
      assert.match(shownText(), /Nothing more was added/);
      assert.doesNotMatch(shownText(), /beers? added/);
      assert.equal(count("AddBottles"), 0);
      assert.equal(button(/Undo/), undefined);
    } finally {
      delete answers.OnboardingCatalogMatches;
    }
  });

  test("XA-5: the reopen's answer lost: Undo again puts the draft back, and asks for no bottle twice", async () => {
    const reopen = answers.ReopenDraft;
    assert.ok(reopen);
    try {
      read = lager({ quantity: 2 });
      await openDraft(newDraft());
      await click(button(/\|Add 2 /), "Add");
      answers.ReopenDraft = () => ({});
      await click(button(/Undo/), "Undo");
      assert.match(toasts.at(-1)?.title ?? "", /are out, but .* Try again/);
      answers.ReopenDraft = reopen;
      await click(button(/Undo/), "Undo again");
      assert.equal(count("UndoBatch"), 1);
      assert.equal(count("ReopenDraft"), 2);
      assert.match(toasts.at(-1)?.title ?? "", /back on To finish/);
      assert.equal(shelf.size, 0);
    } finally {
      answers.ReopenDraft = reopen;
    }
  });

  const visit = (
    <ItemOnboarding
      type="BEER"
      typeExplicit
      chooseType
      leading={close}
      cellars={[{ id: HOME, name: "Home" }]}
    />
  );
  const typed = async () => {
    await click(button(/Type it/), "Type it");
    await typeName("Harbour Porter");
    await click(button(/\|Add a (beer|bottle|can)/), "Add");
    assert.equal(shelf.size, 1);
  };

  test("XA-6: a typed drink goes back on To finish with its words", async () => {
    await render(visit);
    await typed();
    await click(button(/Undo/), "Undo");
    assert.equal(shelf.size, 0);
    assert.equal(count("ReopenDraft"), 1);
    assert.equal(savedName(), "Harbour Porter");
    assert.match(toasts.at(-1)?.title ?? "", /back on To finish/);
  });

  for (const leave of ["View bottle", "a link"]) {
    test(`XB-5: Back to a page left by ${leave} after an add is a clean one, not the +1 sheet`, async () => {
      const page = (shown: boolean) => (
        <Activity mode={shown ? "visible" : "hidden"}>{visit}</Activity>
      );
      await render(page(true));
      await typed();
      assert.ok(button(/Undo/));
      if (leave !== "a link") {
        await click(button(/View (beer|bottle|can)/), leave);
      }
      await render(page(false));
      await render(page(true));
      assert.equal(button(/Undo/), undefined);
      assert.doesNotMatch(shownText(), /Harbour Porter/);
      assert.ok(button(/Type it/), "a new visit");
      assert.equal(shelf.size, 1);
    });
  }
});

describe("the visit's cellar (R-302)", () => {
  const CELLARS = [
    { id: HOME, name: "Home Cellar" },
    { id: "cabin", name: "Cabin" },
  ];
  const visit = (over: object = {}) => (
    <ItemOnboarding
      type="BEER"
      typeExplicit
      chooseType
      leading={close}
      cellars={CELLARS}
      {...over}
    />
  );
  const typeOne = async (name: string, add = /\|Add a (beer|bottle|can)/) => {
    await click(button(/Type it/), "Type it");
    await typeName(name);
    await click(button(add), "Add");
  };

  test("typed, then Add something else: all three go where it was picked", async () => {
    await render(visit());
    await pick(/Cabin/);
    for (const name of ["One", "Two", "Three"]) {
      await typeOne(name);
      await click(button(/Add something else/), "Add something else");
    }
    assert.deepEqual(filedInto(), ["cabin", "cabin", "cabin"]);
  });

  test("Don't add to a cellar holds as long", async () => {
    await render(visit());
    await pick(/Don.t add/);
    for (const name of ["One", "Two", "Three"]) {
      await typeOne(name, /\|(Add|Save) to catalog/);
      await click(button(/Add something else/), "Add something else");
    }
    assert.deepEqual(filedInto(), []);
    assert.equal(count("ConfirmItemOnboarding"), 3);
  });

  test("a photo after a photo: all three go where it was picked", async () => {
    await render(visit({ type: "WINE", typeExplicit: false }));
    await pick(/Cabin/);
    read = {
      status: "EXTRACTED",
      confidence: 0.97,
      detectedItemType: "WINE",
      duplicateChecked: true,
      frontLabelImageId: "file-label",
      defaults: {
        name: "Ridge Lytton Springs",
        vintage: "2019",
        wine: { vintage: "2019", style: "RED" },
      },
    };
    answers.OnboardingCatalogMatches = () => ({
      itemSearch: {
        __typename: "ItemSearchConnection",
        edges: [
          {
            node: {
              __typename: "ItemSearchResult",
              distance: null,
              item: {
                ...lookAlike(1, "Ridge Lytton Springs"),
                vintage: "2019",
              },
            },
          },
        ],
      },
    });
    try {
      for (let i = 0; i < 3; i += 1) {
        const library =
          document.querySelector<HTMLInputElement>('input[type="file"]');
        assert.ok(library, "the camera's picker");
        Object.defineProperty(library, "files", {
          configurable: true,
          value: [new File(["x"], "a.jpg", { type: "image/jpeg" })],
        });
        await act(async () => {
          library.dispatchEvent(new Event("change", { bubbles: true }));
        });
        for (let k = 0; k < 6; k += 1) await flush();
      }
    } finally {
      delete answers.OnboardingCatalogMatches;
    }
    assert.deepEqual(filedInto(), ["cabin", "cabin", "cabin"]);
  });

  test("the visit really over, the next starts where the page says", async () => {
    const page = (shown: boolean) => (
      <Activity mode={shown ? "visible" : "hidden"}>{visit()}</Activity>
    );
    await render(page(true));
    await pick(/Cabin/);
    await typeOne("One");
    await render(page(false));
    await render(page(true));
    await typeOne("Two");
    assert.deepEqual(filedInto(), ["cabin", HOME]);
  });
});

describe("a back label moves its draft's time (R-306)", () => {
  const { OnboardingStart: start, DraftNow: now } = answers;
  let id = "";
  /** What another browser saves while the back label is being read. */
  let meanwhile: object = {};
  beforeEach(() => {
    id = newDraft();
    meanwhile = {};
    answers.OnboardingStart = (v) => {
      const { backLabelImageId } = v.input as { backLabelImageId?: string };
      if (backLabelImageId) {
        read = {
          ...read,
          backLabelImageId,
          defaults: { name: "Lager off the back", beer: { style: "LAGER" } },
          // The row's trigger.
          updatedAt: "2030-01-03T00:00:00Z",
          ...meanwhile,
        };
      }
      return { startItemOnboarding: session(id) };
    };
    answers.DraftNow = () => ({ itemOnboarding: session(id) });
    read = lager({
      quantity: 3,
      cellarId: "attic",
      frontLabelImageId: "file-front",
    });
  });
  afterEach(() => {
    if (start !== undefined) answers.OnboardingStart = start;
    if (now !== undefined) answers.DraftNow = now;
  });
  const shootBack = async () => {
    await click(button(/Add back label/), "Add back label");
    const library =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    assert.ok(library, "the camera's picker");
    Object.defineProperty(library, "files", {
      configurable: true,
      value: [new File(["x"], "back.jpg", { type: "image/jpeg" })],
    });
    await act(async () => {
      library.dispatchEvent(new Event("change", { bubbles: true }));
    });
    for (let i = 0; i < 4; i += 1) await flush();
  };
  const looksRight = async () => {
    const tick = button(/Looks right/);
    if (tick !== undefined) await click(tick, "Looks right");
  };

  test("one tap adds it", async () => {
    await openDraft(id);
    await shootBack();
    await looksRight();
    await click(button(/Add 3 /), "Add");
    assert.doesNotMatch(shownText(), ELSEWHERE);
    assert.equal(shelf.size, 3);
  });

  test("typed on first: Finish later saves it at the first tap", async () => {
    await openDraft(id);
    await typeName("Mine");
    await shootBack();
    await click(button(/Finish later/), "Finish later");
    assert.doesNotMatch(shownText(), ELSEWHERE);
    assert.equal(savedName(), "Mine");
  });

  test("a read never saved, the two labels' read says less: one tap adds it", async () => {
    read = {
      itemType: "BEER",
      detectedItemType: "BEER",
      status: "COMPLETED",
      cellarId: "attic",
      frontLabelImageId: "file-front",
      defaults: {
        name: "Case Lager",
        description: "Front words",
        beer: { style: "LAGER" },
      },
    };
    await openDraft(id);
    await shootBack();
    await looksRight();
    await click(button(/\|Add a (beer|bottle|can)/), "Add");
    assert.doesNotMatch(shownText(), ELSEWHERE);
    assert.equal(shelf.size, 1, shownText());
  });

  test("a description typed, then the back label's: one tap adds the typed one", async () => {
    meanwhile = {
      defaults: {
        name: "Lager off the back",
        description: "From the back",
        beer: { style: "LAGER" },
      },
    };
    await openDraft(id);
    await typeIn('[name="description"]', "My own words");
    await shootBack();
    await looksRight();
    await click(button(/Add 3 /), "Add");
    assert.doesNotMatch(shownText(), ELSEWHERE);
    assert.equal(shelf.size, 3);
  });

  for (const [when, change] of [
    [
      "before the back label",
      () => {
        read = { ...read, quantity: 5, updatedAt: "2030-01-02T00:00:00Z" };
      },
    ],
    [
      "while it is read",
      () => {
        meanwhile = { quantity: 5 };
      },
    ],
  ] as const) {
    test(`saved elsewhere ${when}: said once, then added as it is now`, async () => {
      await openDraft(id);
      change();
      await shootBack();
      await looksRight();
      await click(button(/Add 3 /), "Add");
      assert.match(shownText(), ELSEWHERE);
      assert.equal(shelf.size, 0);
      await looksRight();
      await click(button(/Add 5 /), "Add again");
      assert.equal(shelf.size, 5);
    });
  }

  test("saved elsewhere after it: said once", async () => {
    await openDraft(id);
    await shootBack();
    read = { ...read, quantity: 5, updatedAt: "2030-01-04T00:00:00Z" };
    await looksRight();
    await click(button(/Add 3 /), "Add");
    assert.match(shownText(), ELSEWHERE);
    assert.equal(shelf.size, 0);
  });
});

describe("add, Undo, add, Undo, with answers lost (R-307, R-308)", () => {
  const usual = { ...answers };
  let lost = "";
  const once = (what: string) => {
    if (lost !== what) return false;
    lost = "";
    return true;
  };
  const conflict = {
    ...notFound,
    __typename: "ConflictError",
    code: "CONFLICT",
  };
  /** The server's own rules for a session and its bottles. */
  beforeEach(() => {
    lost = "";
    answers.ConfirmItemOnboarding = (v) => {
      const answer = usual.ConfirmItemOnboarding?.(v);
      read = { ...read, status: "CONFIRMED" };
      return answer;
    };
    answers.CloseItemOnboarding = (v) => {
      if (once("close")) return {};
      read = { ...read, status: "MATCHED" };
      return { closeItemOnboarding: session(v.onboardingId) };
    };
    answers.UndoBatch = (v) => {
      const answer = usual.UndoBatch?.(v);
      return once("take-back") ? {} : answer;
    };
    answers.ReopenDraft = (v) => {
      const status = read.status ?? "COMPLETED";
      if (status === "COMPLETED") return { reopenDraft: conflict };
      if (status !== "NEEDS_DETAILS") {
        read = {
          ...read,
          status: "NEEDS_DETAILS",
          reopenCount: Number(read.reopenCount ?? 0) + 1,
        };
      }
      if (once("reopen")) return {};
      return { reopenDraft: session(v.onboardingId) };
    };
  });
  afterEach(() => {
    delete answers.CloseItemOnboarding;
    delete answers.OnboardingCatalogMatches;
    Object.assign(answers, usual);
  });
  const undoAll = async () => {
    await click(button(/Undo/), "Undo");
    for (
      let i = 0;
      i < 3 && toasts.at(-1)?.actionLabel === "Try again";
      i += 1
    ) {
      const said = toasts.length;
      await act(async () => toasts.at(-1)?.undo?.());
      // The take-back asks again for a while before it calls a bottle gone.
      for (let t = 0; t < 100 && toasts.length === said; t += 1) await flush();
    }
  };
  const page = (shown: boolean, resumeId?: string) => (
    <Activity mode={shown ? "visible" : "hidden"}>
      <ItemOnboarding
        type="BEER"
        typeExplicit
        chooseType
        leading={close}
        cellars={TWO_CELLARS}
        {...(resumeId === undefined ? {} : { resumeId })}
      />
    </Activity>
  );

  test("R-316: a second tap on an Undo that worked asks for nothing and says nothing", async () => {
    const id = newDraft();
    read = lager({ quantity: 2 });
    await render(page(true, id));
    await click(button(/Add 2 /), "Add");
    assert.equal(shelf.size, 2);
    let asked = 0;
    const server = answers.UndoBatch;
    answers.UndoBatch = (v) => {
      asked += 1;
      return server?.(v);
    };
    // The first tap's answer is lost: its Undo is not over, so a tap goes on.
    lost = "reopen";
    await click(button(/Undo/), "Undo");
    assert.equal(toasts.at(-1)?.actionLabel, "Try again");
    await click(button(/Undo/), "Undo again");
    assert.match(toasts.at(-1)?.title ?? "", /back on To finish/);
    assert.equal(asked, 1);
    const said = toasts.length;
    // To finish is still loading: the sheet and its Undo are up.
    const undo = button(/Undo/);
    if (undo !== undefined) await click(undo, "Undo, once more");
    await act(() => new Promise((resolve) => setTimeout(resolve, 3000)));
    assert.equal(asked, 1);
    assert.equal(toasts.length, said, toasts.at(-1)?.title);
    assert.equal(read.status, "NEEDS_DETAILS");
  });

  for (const loses of ["nothing", "close", "take-back", "reopen"]) {
    for (const [what, resumed, alike] of [
      ["a draft's look-alike", true, true],
      ["a draft", true, false],
      ["a typed drink", false, false],
      ["a typed look-alike", false, true],
    ] as const) {
      test(`${what}, ${loses} lost: each Undo takes its own bottles out`, async () => {
        const id = resumed ? newDraft() : undefined;
        const n = resumed ? 2 : 1;
        if (resumed) read = lager({ quantity: n });
        if (alike) knownLager();
        for (const round of [1, 2]) {
          if (!resumed) read = {};
          await render(page(true, id));
          if (resumed && alike) {
            await typeLookAlike();
            lost = loses;
            await click(matchAdd(2), "Add");
          } else if (resumed) {
            lost = loses;
            await click(button(/Add 2 /), "Add");
          } else {
            await click(button(/Type it/), `Type it, round ${round}`);
            if (alike) await typeLookAlike("Case Lager");
            else await typeName("Harbour Porter");
            lost = loses;
            await click(
              button(alike ? /(^|\|)Add$/ : /\|Add a (beer|bottle|can)/),
              "Add",
            );
          }
          assert.equal(shelf.size, n, `in, round ${round}: ${shownText()}`);
          await undoAll();
          assert.equal(shelf.size, 0, `out, round ${round}`);
          assert.equal(toasts.at(-1)?.actionLabel, undefined);
          // A look-alike's session whose close was lost was never a draft.
          const never = !resumed && alike && loses === "close";
          assert.match(
            toasts.at(-1)?.title ?? "",
            never ? /^Taken back out$/ : /back on To finish/,
          );
          assert.equal(
            read.status ?? "COMPLETED",
            never ? "COMPLETED" : "NEEDS_DETAILS",
          );
          if (never) assert.ok(button(/Type it/), "the camera is next");
          await render(page(false, id));
        }
      });
    }
  }
});

test("R-557: details typed where the label said nothing are kept as the person's", async () => {
  const id = newDraft();
  // A label that gave a name only.
  read = lager({
    draftFields: { name: "Case Lager" },
    confirmedFields: [],
    defaults: { name: "Case Lager" },
  });
  await openDraft(id);
  await typeIn('[name="description"]', "Gift from a friend");
  await click(button(/Finish later/), "Finish later");
  assert.deepEqual(lastSave()?.confirmedFields, ["description"]);
  // Opened and kept again, they still are.
  read = lager({
    draftFields: lastSave()?.fields,
    confirmedFields: ["description"],
    defaults: { name: "Case Lager" },
  });
  await act(async () => root.unmount());
  root = createRoot(container);
  await openDraft(id);
  await click(button(/Finish later/), "Finish later");
  assert.deepEqual(lastSave()?.confirmedFields, ["description"]);
});
