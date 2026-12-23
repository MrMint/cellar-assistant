/**
 * J-8 · `/to-finish`: the rows by reason (H-14, FI-6), the draft sheet
 * (ADD-70, ADD-77), and the writes it sends — each onto the draft's own id
 * and cellar. Drafts are the demo seed's two wines (`DRAFTS` in
 * `services/actors/scripts/demo-seed-data.ts`) plus a made-up coffee.
 */

import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import {
  batchServer,
  bottlesIn,
} from "@/components/common/OnboardingWizard/batch-server.testing";

GlobalRegistrator.register({ url: "http://localhost/to-finish" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// C-2: the rows' days come from lib/clock in the browser; the fixture day.
// biome-ignore lint/suspicious/noDocumentCookie: happy-dom; lib/clock reads document.cookie.
document.cookie = "ca-fixture-now=2026-12-07T15:00:00Z";

const pushed: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => {
      pushed.push(href);
    },
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/to-finish",
  useSearchParams: () => new URLSearchParams(),
}));

type Toast = {
  message: string;
  id?: string;
  keepOnAction?: boolean;
  actionLabel?: string;
  undo?: () => void;
  onAutoClose?: () => void;
  tone?: string;
};
const toasts: Toast[] = [];
mock.module("@/components/app/notify", () => ({
  UNDO_TOAST_MS: 5000,
  notify: (message: string, options: Omit<Toast, "message"> = {}) => {
    toasts.push({ message, ...options });
    return toasts.length;
  },
}));

delete (Element.prototype as { animate?: unknown }).animate;

window.matchMedia = ((query: string) => {
  const min = /min-width:\s*(\d+)px/.exec(query);
  return {
    matches: min !== null && 390 >= Number(min[1]),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
}) as typeof window.matchMedia;

// Every row is on screen: an observed thumb is in view at once.
globalThis.IntersectionObserver = class {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element) {
    this.callback(
      [{ isIntersecting: true, target } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as unknown as typeof IntersectionObserver;

type Sent = { operationName: string; variables: Record<string, unknown> };
const sent: Sent[] = [];
/** The server's answer to a save: the draft, or not found (not yours). */
let saveAnswer: "ok" | "not-found" | "conflict" = "ok";
/**
 * The server's answers to the confirms, in turn; "ok" once they run out.
 * "lost": it never comes. "cellar": not a cellar they can add to.
 * "finished": it was finished already, and this one filed nothing.
 */
let confirms: ("ok" | "lost" | "refused" | "misfit" | "cellar" | "finished")[] =
  [];
const refusedAs = (code: string) => ({
  __typename: code === "NOT_FOUND" ? "NotFoundError" : "ConflictError",
  code,
  message: "no",
  reason: null,
  retryAt: null,
});
/** An Undo on its way: the server answers it when this settles. */
let reopenHeld: Promise<void> | null = null;
/** R-308: the session never ended, so there is nothing to reopen. */
let neverEnded = false;
/** An add on its way, the same. */
let confirmHeld: Promise<void> | null = null;
/** Whether the bottle is there yet, for each ask to take it out. */
let bottlesFiled: boolean[] = [];
/** XA-4: how many TakeBackCellarItems answers get lost. */
let takeBackLost = 0;
/** Bottles opened since they were added: Undo leaves them. */
let openedSince: string[] = [];
const takenBack = (ids: string[]) => {
  const filed = bottlesFiled.shift() !== false;
  return {
    __typename: "TakenBackCellarItems",
    removedIds: filed ? ids.filter((id) => !openedSince.includes(id)) : [],
    keptIds: filed ? ids.filter((id) => openedSince.includes(id)) : [],
    missingIds: filed ? [] : ids,
  };
};

/** Whether the ids of what went in can't be read. */
let idsLost = false;
/** How often the draft was reopened. */
let reopens = 0;
/** The bottles Which one? put in. */
const shelf = new Map<
  string,
  { cellarId: string; item: { id: string; type: string } }
>();
const cellarsOf = () => [...shelf.values()].map(({ cellarId }) => cellarId);
const batches = batchServer({
  put: (id, item, cellarId) => shelf.set(id, { cellarId, item }),
  take: (ids) =>
    ids.filter((id) => !openedSince.includes(id) && shelf.delete(id)),
  refuses: (cellarId) => closedCellars.includes(cellarId),
  drafts: {
    claim: () => finishing,
    reopen: () => {},
  },
});
/** What the draft being finished puts in, by its batch (R-402). */
let finishing: {
  cellarId: string;
  item: { id: string; type: string };
  bottleIds: string[];
} | null = null;
/** The server finishes a draft as a batch of its own, as it is asked to. */
let asBatch = false;
const FINISH_BATCH = "b-finish";
const finishedAsBatch = (input: {
  keepPhoto?: boolean;
  cellarId?: string | null;
  quantity?: number;
}) => {
  if (!asBatch || input.keepPhoto !== true) return {};
  const bottleIds =
    input.cellarId == null
      ? []
      : Array.from({ length: input.quantity ?? 1 }, (_, n) => `ci-${n + 1}`);
  finishing = {
    cellarId: input.cellarId ?? "nowhere",
    item: { id: "i-1", type: "COFFEE" },
    bottleIds,
  };
  batches.answers.ConfirmDrafts({
    input: {
      batchId: FINISH_BATCH,
      only: ["any"],
      expectedBottles: bottleIds.length,
    },
  });
  return { batchId: FINISH_BATCH, cellarItemIds: bottleIds };
};

globalThis.fetch = (async (
  _url: unknown,
  init?: { body?: unknown; signal?: AbortSignal },
) => {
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
  if (lostRead?.name === operationName) {
    const { how } = lostRead;
    lostRead = null;
    if (how === "fails") throw new TypeError("Failed to fetch");
    await new Promise((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("gone")));
    });
  }
  if (operationName in batches.answers) {
    const answer =
      batches.answers[operationName as keyof typeof batches.answers](variables);
    // The look before an add is heard; the read of what went in is not.
    const data =
      idsLost && operationName === "DraftBatch" && shelf.size > 0 ? {} : answer;
    return new Response(JSON.stringify({ data }), {
      headers: { "content-type": "application/json" },
    });
  }
  if (operationName === "ReopenDraft") await reopenHeld;
  if (operationName === "ConfirmNeedsDetailsDraft") await confirmHeld;
  const input = variables.input as
    | {
        onboardingId: string;
        cellarId: string | null;
        fields: Record<string, unknown>;
        confirmedFields: string[];
        vintageAnswer: string;
      }
    | undefined;
  const data =
    operationName === "SaveNeedsDetailsDraft"
      ? {
          saveDraft:
            saveAnswer === "conflict"
              ? {
                  __typename: "ConflictError",
                  code: "CONFLICT",
                  message: "onboarding is closed (CONFIRMED)",
                  reason: null,
                  retryAt: null,
                }
              : saveAnswer === "not-found"
                ? {
                    __typename: "NotFoundError",
                    code: "NOT_FOUND",
                    message: "no such onboarding",
                    reason: null,
                    retryAt: null,
                  }
                : {
                    __typename: "ItemOnboarding",
                    id: input?.onboardingId,
                    itemType:
                      (input as { itemType?: string } | undefined)?.itemType ??
                      (input?.onboardingId === COFFEE_ID ? "COFFEE" : "WINE"),
                    toFinishReason: "UNFINISHED",
                    status: "NEEDS_DETAILS",
                    // WM-5: what a save leaves out stays.
                    cellarId: ownOf(input)?.cellarId ?? null,
                    noCellar: false,
                    ...(input?.cellarId === undefined
                      ? {}
                      : {
                          cellarId: input.cellarId,
                          noCellar: input.cellarId === null,
                        }),
                    ...heldAfter(input),
                    // F-3: a failed read keeps its photo through a save.
                    imageId:
                      input?.onboardingId === FAILED_READ_ID
                        ? "f-failed-read"
                        : null,
                    imageUrl: null,
                    updatedAt: "2026-11-27T00:00:00Z",
                    quantity:
                      (input as { quantity?: number } | undefined)?.quantity ??
                      (ownOf(input) as { quantity?: number } | undefined)
                        ?.quantity ??
                      1,
                  },
        }
      : operationName === "DraftNow"
        ? {
            itemOnboarding: {
              __typename: "ItemOnboarding",
              id: variables.onboardingId,
              status: draftStatus,
              reopenCount: reopens,
              itemType: "WINE",
              displayName: "Hillside",
              cellarId: "c-home",
              quantity: 1,
              barcode: draftBarcode,
              barcodeType: null,
            },
          }
        : operationName === "DraftBottles" && shelf.has(String(variables.id0))
          ? bottlesIn(shelf, variables)
          : operationName === "DraftBottles" && looked()
            ? {
                myCellars: {
                  __typename: "CellarConnection",
                  edges: [
                    {
                      node: {
                        __typename: "Cellar",
                        id: "c-lake",
                        ...Object.fromEntries(
                          Array.from(
                            { length: fromFirst(variables) },
                            (_, n) => [
                              `bottle${n}`,
                              {
                                __typename: "CellarItem",
                                id: variables[`id${n}`],
                                item: {
                                  __typename: "Wine",
                                  id: "cand-1",
                                  type: "WINE",
                                  name: "First look-alike",
                                },
                              },
                            ],
                          ),
                        ),
                      },
                    },
                  ],
                },
              }
            : operationName === "MovedBottle" && bottleIn !== null
              ? {
                  myCellars: {
                    __typename: "CellarConnection",
                    edges: [
                      {
                        node: {
                          __typename: "Cellar",
                          id: "c-lake",
                          name: "Lake House",
                          item: {
                            __typename: "CellarItem",
                            id: variables.bottleId,
                            item: {
                              __typename: "Wine",
                              id: bottleIn,
                              type: "WINE",
                            },
                          },
                        },
                      },
                    ],
                  },
                }
              : operationName === "DiscardNeedsDetailsDraft"
                ? {
                    discardDraft: {
                      __typename: "ItemOnboarding",
                      id: variables.onboardingId,
                      status: "DISCARDED",
                    },
                  }
                : operationName === "ReopenDraft"
                  ? {
                      // F-7: Undo on a delete.
                      reopenDraft: neverEnded
                        ? { __typename: "ConflictError", code: "CONFLICT" }
                        : {
                            __typename: "ItemOnboarding",
                            id: variables.onboardingId,
                            status: "NEEDS_DETAILS",
                            reopenCount: 1,
                          },
                    }
                  : operationName === "TakeBackCellarItems"
                    ? {
                        takeBackCellarItems:
                          takeBackLost-- > 0
                            ? null
                            : takenBack(variables.cellarItemIds as string[]),
                      }
                    : operationName === "ConfirmNeedsDetailsDraft" &&
                        /lost|refused|misfit|cellar/.test(confirms[0] ?? "")
                      ? {
                          confirmItemOnboarding: {
                            lost: null,
                            refused: refusedAs("CONFLICT"),
                            misfit: refusedAs("VALIDATION"),
                            cellar: refusedAs("NOT_FOUND"),
                          }[
                            confirms.shift() as
                              "lost" | "refused" | "misfit" | "cellar"
                          ],
                        }
                      : operationName === "ConfirmNeedsDetailsDraft"
                        ? {
                            confirmItemOnboarding: {
                              __typename: "ConfirmedItemOnboarding",
                              onboardingId: variables.onboardingId,
                              itemId: "i-1",
                              itemType: "COFFEE",
                              alreadyFinished: confirms.shift() === "finished",
                              cellarItemId: "ci-1",
                              cellarItemIds: Array.from(
                                {
                                  length:
                                    (input as { quantity?: number } | undefined)
                                      ?.quantity ?? 1,
                                },
                                (_, n) => `ci-${n + 1}`,
                              ),
                              ...finishedAsBatch(input ?? {}),
                            },
                          }
                        : operationName === "WhichOne"
                          ? {
                              itemOnboarding: whichOneAnswer(
                                String(variables.onboardingId),
                              ),
                            }
                          : operationName === "ResolveOnboardingCandidate" &&
                              lostAnswers > 0
                            ? loseAnswer()
                            : operationName === "ResolveOnboardingCandidate"
                              ? {
                                  resolveItemOnboardingCandidate: {
                                    __typename:
                                      "ItemOnboardingCandidateResolution",
                                    item:
                                      variables.itemId === null
                                        ? null
                                        : {
                                            __typename: "Wine",
                                            id: variables.itemId,
                                            type: "WINE",
                                            name: "Candidate",
                                          },
                                    onboarding: {
                                      __typename: "ItemOnboarding",
                                      id: variables.onboardingId,
                                      status: "CONFIRMED",
                                      toFinishReason: null,
                                    },
                                  },
                                }
                              : operationName === "NeedsDetails"
                                ? {
                                    toFinishCount: 4,
                                    toFinish: {
                                      __typename: "ToFinishConnection",
                                      // The first page's last draft again, then one new one.
                                      edges: (
                                        moreNodes ?? [MORE_DUPLICATE, MORE_NEW]
                                      ).map((node) => ({
                                        node: {
                                          __typename: "ItemOnboarding",
                                          ...node,
                                        },
                                      })),
                                      pageInfo: {
                                        hasNextPage: false,
                                        endCursor: null,
                                      },
                                    },
                                  }
                                : {};
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

/** A `Which one?` session: two look-alikes, aimed at its own cellar. */
const candidate = (id: string, name: string) => ({
  node: {
    __typename: "ItemOnboardingCandidate",
    confidence: 0.5,
    item: {
      __typename: "Wine",
      id,
      type: "WINE",
      name,
      vintage: null,
      brands: { __typename: "ItemBrandConnection", edges: [] },
      myBottles: { __typename: "CellarItemConnection", edges: [] },
    },
  },
});
const LOOK_ALIKES = [
  candidate("cand-1", "First look-alike"),
  candidate("cand-2", "Second look-alike"),
];
/** What another page gave the draft since this one read it. */
let elsewhere: Record<string, unknown> = {};
/** The drafts the page was last given: what the server holds. */
let listed: typeof DRAFTS = [];
type SaveInput = {
  onboardingId?: string;
  fields?: Record<string, unknown>;
  confirmedFields?: string[];
  vintageAnswer?: string;
};
const ownOf = (input: SaveInput | undefined) =>
  listed.find(({ id }) => id === input?.onboardingId);
/** The details a save leaves: the ones it sent, or the draft's own. */
const heldAfter = (input: SaveInput | undefined) => {
  const own = ownOf(input);
  const fields =
    input?.fields ??
    ({ ...own?.draftFields, ...elsewhere } as Record<string, unknown>);
  return {
    displayName: fields.name ?? null,
    displayMaker: fields.brandName ?? null,
    draftFields: fields,
    confirmedFields: input?.confirmedFields ?? own?.confirmedFields ?? [],
    vintageAnswer: input?.vintageAnswer ?? own?.vintageAnswer ?? "UNANSWERED",
  };
};
/** WM-1: how many of the draft's bottles are in already, of cand-1. */
let inAlready = 0;
/** XA-3: the draft is closed as soon as its bottles are looked for. */
let closesOnBottles = false;
const looked = () => {
  if (closesOnBottles) draftStatus = "MATCHED";
  return true;
};
/** They are the draft's first ones. */
const fromFirst = (asked: Record<string, unknown>): number =>
  [GARNACHA_ID, ROSE_ID].some((id) => asked.id0 === draftBottleId(id, 0))
    ? inAlready
    : 0;
/** The next read of this name never answers, or finds no network. */
let lostRead: { name: string; how: "hangs" | "fails" } | null = null;
/** The look-alikes the server holds now. */
let lookAlikes = LOOK_ALIKES;
/** The count on the draft that asks `Which one?`. */
let whichQuantity = 1;
/** Cellars a look-alike's bottle is refused by. */
let closedCellars: unknown[] = [];
/** How the draft stands on the server, when it is asked. */
let draftStatus = "NEEDS_DETAILS";
/** The code it was scanned with. */
let draftBarcode: string | null = null;
/** The item its bottle holds, once one is in a cellar. */
let bottleIn: string | null = null;
/** Answers to Which one? that land there and never come back. */
let lostAnswers = 0;
const loseAnswer = () => {
  lostAnswers -= 1;
  draftStatus = "MATCHED";
  return null;
};
const whichOneAnswer = (id: string) => ({
  __typename: "ItemOnboarding",
  id,
  // None of these leaves a draft to finish, with no look-alikes.
  status: lookAlikes.length === 0 ? "NEEDS_DETAILS" : "COMPLETED",
  cellarId: "c-home",
  quantity: whichQuantity,
  itemType: "WINE",
  displayName: null,
  displayMaker: "Hillside",
  imageUrl: null,
  candidates: {
    __typename: "ItemOnboardingCandidateConnection",
    edges: lookAlikes,
  },
});

const GARNACHA_ID = "11111111-1111-4111-8111-111111111111";
const ROSE_ID = "22222222-2222-4222-8222-222222222222";
const COFFEE_ID = "33333333-3333-4333-8333-333333333333";
const FAILED_READ_ID = "55555555-5555-4555-8555-555555555555";

const MORE_DUPLICATE = {
  id: COFFEE_ID,
  itemType: "COFFEE",
  status: "NEEDS_DETAILS",
  cellarId: "c-home",
  displayName: "Morning Field",
  displayMaker: null,
  draftFields: { name: "Morning Field" },
  confirmedFields: ["name"],
  vintageAnswer: "UNANSWERED",
  imageId: null,
  updatedAt: "2026-11-27T00:00:00Z",
};
const MORE_NEW = {
  ...MORE_DUPLICATE,
  id: "44444444-4444-4444-8444-444444444444",
  itemType: "BEER",
  displayName: "Harbour Pale",
  draftFields: { name: "Harbour Pale" },
  imageId: "f-more",
  imageUrl: "https://files.example/f-more.jpg",
};

/** F-79: a test's own Show more page; null is the default two. */
let moreNodes: readonly Record<string, unknown>[] | null = null;

const DRAFTS = [
  {
    id: GARNACHA_ID,
    itemType: "WINE" as const,
    cellarId: "c-home",
    displayName: "Hillside Garnacha",
    displayMaker: "Demo Valley Cellars",
    draftFields: {
      name: "Hillside Garnacha",
      brandName: "Demo Valley Cellars",
      country: "SPAIN",
    },
    confirmedFields: ["name", "brandName"],
    vintageAnswer: "UNANSWERED" as const,
    imageId: null,
    imageUrl: null,
    reason: "UNFINISHED" as const,
    updatedAt: "2026-12-07T09:00:00Z",
  },
  {
    id: ROSE_ID,
    itemType: "WINE" as const,
    cellarId: "c-lake",
    displayName: "Dockside Rosé",
    displayMaker: null,
    draftFields: { name: "Dockside Rosé", attributes: { style: "ROSE" } },
    confirmedFields: ["name"],
    vintageAnswer: "UNANSWERED" as const,
    imageId: null,
    imageUrl: null,
    reason: "UNFINISHED" as const,
    updatedAt: "2026-12-07T09:00:00Z",
  },
  {
    id: COFFEE_ID,
    itemType: "COFFEE" as const,
    cellarId: "c-home",
    displayName: "Morning Field",
    displayMaker: "Demo Roasters",
    draftFields: {
      name: "Morning Field",
      brandName: "Demo Roasters",
      attributes: { roastLevel: "MEDIUM" },
    },
    confirmedFields: [],
    vintageAnswer: "UNANSWERED" as const,
    imageId: "f-coffee",
    confidence: 0.8,
    imageUrl: null,
    reason: "UNFINISHED" as const,
    updatedAt: "2026-12-07T09:00:00Z",
  },
];

const React = await import("react");
const { act } = React;
type ReactNode = import("react").ReactNode;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { NeedsDetailsScreen } = await import("./NeedsDetailsScreen");
const { ToFinishRow } = await import("./ToFinishRow");
const { captureDrafts } = await import("@/components/capture/drafts");

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  requestPolicy: "network-only",
  preferGetMethod: false,
});

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const render = async (node: ReactNode) => {
  await act(async () =>
    root.render(<Provider value={client}>{node}</Provider>),
  );
};
const flush = async (ms = 0) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) =>
      b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  );
const click = async (el: Element | null | undefined) => {
  assert.ok(el, "element to click exists");
  await act(async () => {
    (el as HTMLElement).click();
  });
};
const rowTitles = () =>
  [...document.querySelectorAll('[data-slot="draft-row"] .t-body')].map(
    (el) => el.textContent,
  );
const CELLARS = [
  { id: "c-home", name: "Home Cellar" },
  { id: "c-lake", name: "Lake House" },
];
/** The rosé answered No vintage, so nothing blocks it from landing. */
const NV_DRAFTS = DRAFTS.map((draft) =>
  draft.id === ROSE_ID
    ? { ...draft, vintageAnswer: "NON_VINTAGE" as const }
    : draft,
) as unknown as typeof DRAFTS;
const screen = (
  cellar: { id: string; name: string } | null = null,
  cellars: readonly { id: string; name: string }[] = [],
  drafts: typeof DRAFTS = DRAFTS,
) => {
  listed = drafts;
  return (
    <NeedsDetailsScreen
      cellar={cellar}
      cellars={cellars}
      count={drafts.length}
      drafts={drafts}
      endCursor={null}
      failed={false}
    />
  );
};

beforeEach(() => {
  confirms = [];
  closedCellars = [];
  lookAlikes = LOOK_ALIKES;
  draftStatus = "NEEDS_DETAILS";
  draftBarcode = null;
  inAlready = 0;
  closesOnBottles = false;
  bottleIn = null;
  lostAnswers = 0;
  elsewhere = {};
  lostRead = null;
  bottlesFiled = [];
  takeBackLost = 0;
  openedSince = [];
  shelf.clear();
  idsLost = false;
  reopens = 0;
  asBatch = false;
  batches.reset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  sent.length = 0;
  toasts.length = 0;
  pushed.length = 0;
  saveAnswer = "ok";
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("NeedsDetailsScreen", () => {
  const openDraft = async (title: string) =>
    click(
      [...document.querySelectorAll('[data-slot="draft-row"]')].find((b) =>
        b.textContent?.includes(title),
      ),
    );
  const sheetText = () =>
    document.querySelector('[data-slot="finish-one"]')?.textContent ?? "";
  const ops = (name: string) => sent.filter((s) => s.operationName === name);
  /** The draft writes (the sheet's own option reads are not writes). */
  const writes = () =>
    sent.filter((s) =>
      /^(Save|Confirm|Discard)NeedsDetailsDraft$/.test(s.operationName),
    );

  test("H-14, FI-6, W-5: each row says its reason and one verb; no field chips", async () => {
    await render(screen());
    assert.deepEqual(rowTitles(), [
      "Hillside Garnacha",
      "Dockside Rosé",
      "Morning Field",
    ]);
    const text = document.body.textContent ?? "";
    assert.match(text, /3 to finish/);
    assert.match(text, /New · Today/);
    assert.doesNotMatch(text, /Needs |Strength|Origin/);
    assert.equal(document.querySelector('[role="toolbar"]'), null);
    const statuses = [
      ...document.querySelectorAll('[data-slot="draft-status"]'),
    ].map((el) => el.textContent);
    assert.deepEqual(statuses, ["New · Today", "New · Today", "New · Today"]);
    // Garnacha and the rosé still need their floor: Finish. The coffee can
    // land as it is: Add new, a button of its own beside the row.
    const verbs = [...document.querySelectorAll("li")].map(
      (li) =>
        li.querySelector('[data-slot="draft-verb"]')?.textContent ??
        li.querySelector('[data-slot="draft-row"] [aria-hidden].t-head')
          ?.textContent,
    );
    assert.deepEqual(verbs, ["Finish", "Finish", "Add new"]);
    // W-a-18 (F-35): a verb is never bare teal text; each keeps a 3:1
    // outline, the drawn ones and the Add new button alike.
    const drawn = [...document.querySelectorAll("li")].map(
      (li) =>
        li.querySelector('[data-slot="draft-verb"]') ??
        li.querySelector('[data-slot="draft-row"] [aria-hidden].t-head'),
    );
    for (const verb of drawn) {
      assert.match(verb?.className ?? "", /\bborder-edge-2\b/);
    }
  });

  test("rows are ordered Which one?, drafts, then failed; failed reopens as resume-failed, read again into its cellar", async () => {
    await render(
      <NeedsDetailsScreen
        cellar={null}
        count={3}
        drafts={[
          {
            ...DRAFTS[1],
            reason: "FAILED_PHOTO",
            readFailure: "PHOTO",
            imageId: "f-failed",
          } as (typeof DRAFTS)[number],
          DRAFTS[2] as (typeof DRAFTS)[number],
          { ...DRAFTS[0], reason: "WHICH_ONE" } as (typeof DRAFTS)[number],
          {
            ...DRAFTS[0],
            id: "55555555-5555-4555-8555-555555555555",
            displayName: "Amber bottle",
            draftFields: { name: "Amber bottle" },
            reason: "UNKNOWN_KIND",
          } as (typeof DRAFTS)[number],
        ]}
        endCursor={null}
        failed={false}
      />,
    );
    assert.deepEqual(rowTitles(), [
      "Hillside Garnacha",
      "Morning Field",
      "Amber bottle",
      "Too blurry to read",
    ]);
    assert.match(document.body.textContent ?? "", /Which one\? · Today/);
    assert.match(document.body.textContent ?? "", /Failed · Today/);
    // W1-9 (FR-11), F-30 (H-2): each row's name is its visible text in
    // order, the day included, so voice control matches what is read.
    const names = [...document.querySelectorAll('[data-slot="draft-row"]')].map(
      (el) => el.getAttribute("aria-label"),
    );
    assert.deepEqual(names, [
      "Hillside Garnacha, Wine · Demo Valley Cellars, Which one?, Today, Finish",
      "Morning Field, Coffee · Medium · Demo Roasters, New, Today",
      "Amber bottle, Demo Valley Cellars, What is it?, Today, Finish",
      "Too blurry to read, Failed, Today. Retake",
    ]);

    // W1-6 (F-5): Retake goes to the camera, into the draft's own cellar.
    // No sheet opens. F-178: nothing is dropped on the tap; the camera is
    // told which draft the shot replaces, and drops it once a shot exists.
    const failedRow = document.querySelector(
      'li[data-kind="failed"] [data-slot="draft-row"]',
    );
    assert.equal(failedRow?.getAttribute("aria-haspopup"), null);
    await click(failedRow);
    await flush(10);
    assert.deepEqual(pushed, [`/add?cellar=c-lake&replaces=${DRAFTS[1]?.id}`]);
    assert.equal(document.querySelector('[data-slot="resume-failed"]'), null);
    assert.deepEqual(ops("DiscardNeedsDetailsDraft"), []);
    assert.equal(rowTitles().includes("Too blurry to read"), true);
  });

  test("W1-4 (F-4): a What is it? row asks the kind first; the pick is saved, then the draft sheet opens as that kind", async () => {
    const amber = "55555555-5555-4555-8555-555555555555";
    await render(
      <NeedsDetailsScreen
        cellar={null}
        count={1}
        drafts={[
          {
            ...DRAFTS[0],
            id: amber,
            displayName: "Amber bottle",
            draftFields: { name: "Amber bottle" },
            imageId: "f-amber",
            reason: "UNKNOWN_KIND",
          } as (typeof DRAFTS)[number],
        ]}
        endCursor={null}
        failed={false}
      />,
    );
    const row = document.querySelector('[data-slot="draft-row"]');
    assert.equal(row?.tagName, "BUTTON");
    assert.equal(row?.getAttribute("aria-haspopup"), "dialog");
    await click(row);
    // The kind ask, and no draft form behind it yet.
    assert.ok(document.querySelector('[data-slot="kind-sheet"]'));
    assert.equal(document.querySelector('[data-slot="finish-one"]'), null);
    assert.equal(writes().length, 0);
    const beer = [
      ...document.querySelectorAll('[data-slot="kind-button"]'),
    ].find((b) => b.textContent?.includes("Beer"));
    await click(beer);
    await flush(20);
    const saves = ops("SaveNeedsDetailsDraft");
    assert.equal(saves.length, 1);
    const input = saves[0]?.variables.input as {
      onboardingId: string;
      itemType: string;
      cellarId: string | null;
    };
    assert.equal(input.onboardingId, amber);
    assert.equal(input.itemType, "BEER");
    // WM-5: its cellar isn't named, so it stays.
    assert.equal("cellarId" in input, false);
    assert.match(sheetText(), /New beer|Amber bottle/);
    assert.ok(button("Add a bottle") ?? button("Add a can"));
  });

  test("L73 (F-1): a scan's pending matches list after the drafts and before failed, opening the scan", async () => {
    await render(
      <NeedsDetailsScreen
        cellar={null}
        count={3}
        drafts={[
          {
            ...DRAFTS[1],
            reason: "FAILED_PHOTO",
            imageId: "f-failed",
          } as (typeof DRAFTS)[number],
          DRAFTS[0] as (typeof DRAFTS)[number],
        ]}
        menuMatches={[
          {
            menuScanId: "s-1",
            placeName: "Demo Bar",
            count: 2,
            latestAt: "2026-12-07T09:00:00Z",
          },
        ]}
        endCursor={null}
        failed={false}
      />,
    );
    assert.deepEqual(
      [...document.querySelectorAll("li[data-kind]")].map((li) =>
        li.getAttribute("data-kind"),
      ),
      ["new", "menu-matches", "failed"],
    );
    const scan = document.querySelector<HTMLAnchorElement>(
      'li[data-kind="menu-matches"] a[data-slot="draft-row"]',
    );
    assert.equal(scan?.getAttribute("href"), "/map/scans/s-1");
    assert.equal(
      scan?.getAttribute("aria-label"),
      "2 menu matches to confirm · Demo Bar, Menu, Today, Confirm",
    );
    assert.match(scan?.textContent ?? "", /Confirm/);
    assert.match(document.body.textContent ?? "", /3 to finish/);
  });

  test("only menu matches waiting: the list, not the empty frame", async () => {
    await render(
      <NeedsDetailsScreen
        cellar={null}
        count={1}
        drafts={[]}
        menuMatches={[
          {
            menuScanId: "s-1",
            placeName: null,
            count: 1,
            latestAt: "2026-12-07T09:00:00Z",
          },
        ]}
        endCursor={null}
        failed={false}
      />,
    );
    assert.doesNotMatch(document.body.textContent ?? "", /Nothing to finish/);
    assert.match(document.body.textContent ?? "", /1 menu match to confirm/);
  });

  test("W1-7 (F-7): the draft sheet's Finish later is the kind sheet's, outlined", async () => {
    await render(screen());
    await openDraft("Hillside Garnacha");
    assert.equal(
      button("Finish later")?.getAttribute("data-variant"),
      "outline",
    );
  });

  test("H5-3: a Which one? row opens the sheet; Add files into the draft's own cellar, then answers", async () => {
    await render(
      <NeedsDetailsScreen
        cellar={null}
        count={1}
        drafts={[
          { ...DRAFTS[0], reason: "WHICH_ONE" } as (typeof DRAFTS)[number],
        ]}
        endCursor={null}
        failed={false}
      />,
    );
    const row = document.querySelector('[data-slot="draft-row"]');
    assert.equal(row?.tagName, "BUTTON");
    assert.equal(row?.getAttribute("aria-haspopup"), "dialog");
    await click(row);
    await flush(20);
    assert.match(document.body.textContent ?? "", /Second look-alike/);
    await click(button("Add, Second look-alike"));
    await flush(20);
    const writes = sent.filter((s) =>
      ["AddBottles", "ResolveOnboardingCandidate"].includes(s.operationName),
    );
    assert.deepEqual(
      writes.map((w) => w.operationName),
      ["AddBottles", "ResolveOnboardingCandidate"],
    );
    assert.deepEqual(cellarsOf(), ["c-home"]);
    const input = writes[0]?.variables.input as { item: unknown } | undefined;
    assert.deepEqual(input?.item, {
      id: "cand-2",
      type: "WINE",
    });
    assert.deepEqual(writes[1]?.variables, {
      onboardingId: GARNACHA_ID,
      itemId: "cand-2",
    });
    // Answered: the row leaves To finish.
    assert.deepEqual(rowTitles(), []);
  });

  describe("H-86: a counted draft that asks Which one?", () => {
    const addThree = async () => {
      whichQuantity = 3;
      await render(
        <NeedsDetailsScreen
          cellar={null}
          count={1}
          drafts={[
            {
              ...DRAFTS[0],
              reason: "WHICH_ONE",
              quantity: 3,
            } as (typeof DRAFTS)[number],
          ]}
          endCursor={null}
          failed={false}
        />,
      );
      await click(document.querySelector('[data-slot="draft-row"]'));
      await flush(20);
      await click(button("Add 3, Second look-alike"));
      await flush(20);
      whichQuantity = 1;
      const ids = [...shelf.keys()];
      assert.equal(ids.length, 3);
      assert.equal(ops("AddBottles").length, 1, "one add");
      assert.deepEqual(rowTitles(), []);
      sent.length = 0;
      return ids;
    };
    const undo = async () => {
      await act(async () => toasts.at(-1)?.undo?.());
      await flush(20);
    };

    test("it lands all three, and Undo takes all three back", async () => {
      await addThree();
      await undo();
      assert.equal(shelf.size, 0);
      assert.deepEqual(
        sent.map((s) => [s.operationName, s.variables]),
        [
          ["UndoBatch", { id: draftBottleId(GARNACHA_ID, 0, 127) }],
          ["ReopenDraft", { onboardingId: GARNACHA_ID }],
        ],
      );
      assert.equal(rowTitles().length, 1);
    });

    test("in, but their ids got lost: Undo still takes them all, and Add again leaves one set", async () => {
      idsLost = true;
      await addThree();
      assert.equal(
        toasts.at(-1)?.message,
        "Added 3 bottles of Second look-alike",
      );
      await undo();
      assert.equal(shelf.size, 0);
      assert.equal(ops("ReopenDraft").length, 1);
      idsLost = false;
      reopens = 1;
      await addThree();
      assert.equal(shelf.size, 3);
    });

    test("one opened since stays, and the draft comes back counting two", async () => {
      const ids = await addThree();
      openedSince = [ids[0] ?? ""];
      await undo();
      assert.match(toasts.at(-1)?.message ?? "", /Took back 2\. 1 was opened/);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 900));
      });
      const save = sent.find(
        (s) => s.operationName === "SaveNeedsDetailsDraft",
      );
      assert.partialDeepStrictEqual(save?.variables.input, { quantity: 2 });
    });
  });

  test("F-177 (Capture-Place resume): Add to, Read from the label, Kind, Edit details; no form", async () => {
    await render(screen(null, CELLARS));
    await openDraft("Morning Field");
    const sheet = document.querySelector('[data-slot="finish-one"]');
    // RA-2: no form. Name, Style and Vintage live behind Edit details. The
    // count is the one field (CAPTURE-13).
    assert.equal(sheet?.querySelectorAll("input, select").length, 1);
    assert.equal(button("No vintage"), undefined);
    assert.equal(button("Back label"), undefined, "A-28: in the details form");
    assert.equal(button("More fields"), undefined);
    const text = sheetText();
    // HOME-11: titled by its name, as its row is.
    assert.match(text, /^Morning Field/);
    assert.doesNotMatch(text, /New coffee/);
    assert.match(text, /Read from the label/);
    assert.equal(
      document
        .querySelector('[data-slot="draft-into"]')
        ?.getAttribute("aria-label"),
      "Add to Home Cellar, change",
    );
    const kinds = [
      ...document.querySelectorAll('[role="group"][aria-label="Kind"] button'),
    ];
    assert.deepEqual(
      kinds.map((b) => b.textContent),
      ["Beer", "Wine", "Spirit", "Coffee", "Tea", "Sake"],
    );
    assert.deepEqual(
      kinds
        .filter((b) => b.getAttribute("aria-pressed") === "true")
        .map((b) => b.textContent),
      ["Coffee"],
    );
    const edit = [...document.querySelectorAll("a")].find(
      (a) => a.textContent?.trim() === "Edit details",
    );
    assert.equal(
      edit?.getAttribute("href"),
      `/add?draft=${COFFEE_ID}&type=COFFEE`,
    );
    assert.ok(button("Finish later"));
    assert.ok(button("Add a bag"));
    // H5-102 / A150: Delete draft stays; danger is text and outline.
    assert.match(button("Delete draft")?.className ?? "", /border-danger/);
  });

  test("F-177: a Kind chip writes the kind at once, and the sheet stays open as that kind", async () => {
    await render(screen(null, CELLARS));
    await openDraft("Morning Field");
    await click(
      [
        ...document.querySelectorAll(
          '[role="group"][aria-label="Kind"] button',
        ),
      ].find((b) => b.textContent === "Beer"),
    );
    await flush(20);
    const saves = ops("SaveNeedsDetailsDraft");
    assert.equal(saves.length, 1);
    const input = saves[0]?.variables.input as {
      onboardingId: string;
      itemType: string;
      cellarId: string;
    };
    assert.equal(input.onboardingId, COFFEE_ID);
    assert.equal(input.itemType, "BEER");
    // WM-5: the kind alone, so its cellar and count stay as they are.
    assert.equal("cellarId" in input || "quantity" in input, false);
    assert.ok(button("Add a bottle"));
    assert.equal(ops("ConfirmNeedsDetailsDraft").length, 0);
  });

  test("WM-2: a photo taken again keeps Don't add to a cellar", async () => {
    const failed = {
      ...DRAFTS[1],
      reason: "FAILED_PHOTO",
      cellarId: null,
      noCellar: true,
    };
    await render(screen(null, CELLARS, [failed] as unknown as typeof DRAFTS));
    await click(document.querySelector('[data-slot="draft-row"]'));
    assert.equal(pushed.length, 1);
    assert.equal(
      new URLSearchParams(pushed[0]?.split("?")[1]).get("cellar"),
      "",
    );
  });

  test("VM-2: a new count or cellar sends no name, so one given elsewhere stays", async () => {
    await render(screen(null, CELLARS));
    await openDraft("Dockside Rosé");
    elsewhere = { name: "Dockside Pink" };
    await setCount("4");
    await flush(1100);
    assert.deepEqual(ops("SaveNeedsDetailsDraft").at(-1)?.variables.input, {
      onboardingId: ROSE_ID,
      quantity: 4,
    });
    assert.ok(rowTitles().includes("Dockside Pink"), rowTitles().join());
    await click(document.querySelector('[data-slot="draft-into"]'));
    await flush(10);
    await click(
      [...document.querySelectorAll('[role="option"]')].find(
        (o) => o.textContent === "Home Cellar",
      ),
    );
    await flush(20);
    assert.deepEqual(ops("SaveNeedsDetailsDraft").at(-1)?.variables.input, {
      onboardingId: ROSE_ID,
      cellarId: "c-home",
      noCellar: false,
    });
  });

  test("F-177: Add to moves the draft to the cellar picked, and says so", async () => {
    await render(screen(null, CELLARS));
    await openDraft("Morning Field");
    await click(document.querySelector('[data-slot="draft-into"]'));
    await flush(10);
    await click(
      [...document.querySelectorAll('[role="option"]')].find(
        (o) => o.textContent === "Lake House",
      ),
    );
    await flush(20);
    const saves = ops("SaveNeedsDetailsDraft");
    assert.equal(saves.length, 1);
    const input = saves[0]?.variables.input as {
      cellarId: string;
      itemType?: string;
    };
    assert.equal(input.cellarId, "c-lake");
    assert.equal(input.itemType, undefined, "the kind is left as it is");
    assert.equal(
      document
        .querySelector('[data-slot="draft-into"]')
        ?.getAttribute("aria-label"),
      "Add to Lake House, change",
    );
  });

  test("RESILIENCE-6, HOME-13: Add a bottle files at once, by the draft's own id, into its own cellar", async () => {
    await render(screen({ id: "c-other", name: "Elsewhere" }, [], NV_DRAFTS));
    await openDraft("Dockside Rosé");
    await click(button("Add a bottle"));
    await flush(10);
    assert.deepEqual(rowTitles(), ["Hillside Garnacha", "Morning Field"]);
    assert.equal(toasts.at(-1)?.message, "Added Dockside Rosé");
    const confirms = ops("ConfirmNeedsDetailsDraft");
    assert.equal(confirms.length, 1);
    assert.equal(confirms[0]?.variables.onboardingId, ROSE_ID);
    const input = confirms[0]?.variables.input as Record<string, unknown>;
    assert.equal(input.cellarId, "c-lake", "the draft's own cellar");
    assert.equal(
      (input.attributes as Record<string, unknown>).vintage,
      null,
      "NV",
    );
  });

  test("WM-1: None of these, then Add, after a lost add: it says what is in, with Undo, and the row stays", async () => {
    confirms = ["refused"];
    inAlready = 2;
    await render(screen(null, [], NV_DRAFTS));
    await openDraft("Dockside Rosé");
    await click(button("Add a bottle"));
    await flush(20);
    assert.equal(
      toasts.at(-1)?.message,
      "2 bottles of First look-alike were already added",
    );
    assert.equal(toasts.at(-1)?.id, toasts[0]?.id, "Added is gone");
    assert.ok(rowTitles().includes("Dockside Rosé"));
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(20);
    assert.deepEqual(
      ops("TakeBackCellarItems").map((s) => s.variables),
      [
        {
          cellarId: "c-lake",
          cellarItemIds: [0, 1].map((n) => draftBottleId(ROSE_ID, 0, n)),
        },
      ],
    );
  });

  test("Undo of an add takes that bottle out of the draft's cellar, reopens it, and puts the row back", async () => {
    // The server files the bottle just after it answers: one early ask misses.
    bottlesFiled = [false, true];
    await render(screen(null, [], NV_DRAFTS));
    await openDraft("Dockside Rosé");
    await click(button("Add a bottle"));
    await flush(10);
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(1100);
    assert.deepEqual(
      ops("TakeBackCellarItems").map((s) => s.variables),
      Array(2).fill({ cellarId: "c-lake", cellarItemIds: ["ci-1"] }),
    );
    assert.equal(ops("ReopenDraft")[0]?.variables.onboardingId, ROSE_ID);
    assert.deepEqual(rowTitles(), [
      "Hillside Garnacha",
      "Dockside Rosé",
      "Morning Field",
    ]);
  });

  test("XA-4: Undo's answer lost: it isn't sure, and Try again brings the draft back", async () => {
    takeBackLost = 1;
    bottlesFiled = [false, false, false, false];
    await render(screen(null, [], NV_DRAFTS));
    await openDraft("Dockside Rosé");
    await click(button("Add a bottle"));
    await flush(10);
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(30);
    assert.match(toasts.at(-1)?.message ?? "", /Not sure/);
    assert.equal(toasts.at(-1)?.actionLabel, "Try again");
    assert.equal(ops("ReopenDraft").length, 0);
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(2600);
    assert.equal(ops("ReopenDraft")[0]?.variables.onboardingId, ROSE_ID);
    assert.ok(rowTitles().includes("Dockside Rosé"));
  });

  test("R-308: a read that never ended is on the list still: Undo is done, with no error", async () => {
    neverEnded = true;
    try {
      await render(screen(null, [], NV_DRAFTS));
      await openDraft("Dockside Rosé");
      await click(button("Add a bottle"));
      await flush(10);
      await act(async () => toasts.at(-1)?.undo?.());
      await flush(30);
      assert.equal(ops("TakeBackCellarItems").length, 1);
      assert.equal(ops("ReopenDraft").length, 1);
      assert.doesNotMatch(toasts.at(-1)?.message ?? "", /Try again|isn.t back/);
      assert.ok(rowTitles().includes("Dockside Rosé"));
    } finally {
      neverEnded = false;
    }
  });

  test("H-85: bottles that never came are not called gone, and the draft stays finished", async () => {
    bottlesFiled = [false, false, false, false];
    await render(screen(null, [], NV_DRAFTS));
    await openDraft("Dockside Rosé");
    await click(button("Add a bottle"));
    await flush(10);
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(2600);
    assert.equal(ops("TakeBackCellarItems").length, 4);
    assert.match(toasts.at(-1)?.message ?? "", /Couldn’t take it back yet/);
    assert.equal(ops("ReopenDraft").length, 0);
    assert.ok(!rowTitles().includes("Dockside Rosé"));
  });

  const ROSE_X3 = NV_DRAFTS.map((d) =>
    d.id === ROSE_ID ? { ...d, quantity: 3 } : d,
  );
  const setCount = async (text: string) => {
    const field = document.querySelector<HTMLInputElement>(
      '[data-slot="finish-one"] [data-slot="count-row"] input',
    );
    assert.ok(field, "the sheet has its count");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    return field;
  };

  test("CAPTURE-13: a draft of 3 says so, and lands 3; Undo takes all 3 out", async () => {
    await render(screen(null, [], ROSE_X3));
    assert.match(document.body.textContent ?? "", /3 bottles/);
    await openDraft("Dockside Rosé");
    await click(button("Add 3 bottles"));
    await flush(10);
    const input = ops("ConfirmNeedsDetailsDraft")[0]?.variables.input as {
      quantity: number;
    };
    assert.equal(input.quantity, 3);
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(10);
    assert.deepEqual(ops("TakeBackCellarItems")[0]?.variables, {
      cellarId: "c-lake",
      cellarItemIds: ["ci-1", "ci-2", "ci-3"],
    });
    assert.equal(ops("ReopenDraft").length, 1);
    assert.equal(rowTitles().length, 3);
  });

  test("R-402: Add keeps the photo, and Undo takes back the batch it went in as", async () => {
    asBatch = true;
    await render(screen(null, [], ROSE_X3));
    await openDraft("Dockside Rosé");
    await click(button("Add 3 bottles"));
    await flush(10);
    assert.equal(
      (
        ops("ConfirmNeedsDetailsDraft")[0]?.variables.input as
          { keepPhoto?: boolean } | undefined
      )?.keepPhoto,
      true,
    );
    assert.equal(shelf.size, 3);
    openedSince = ["ci-2"];
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(20);
    assert.deepEqual(
      ops("UndoBatch").map((s) => s.variables),
      [{ id: FINISH_BATCH }],
    );
    assert.equal(ops("TakeBackCellarItems").length, 0);
    assert.deepEqual([...shelf.keys()], ["ci-2"]);
    assert.equal(ops("ReopenDraft").length, 1);
    assert.equal(rowTitles().length, 3);
    await flush(1100);
    const saved = ops("SaveNeedsDetailsDraft")[0]?.variables.input as {
      quantity: number;
    };
    assert.equal(saved.quantity, 2);
  });

  test("CAPTURE-13: a bottle opened before Undo stays, and the draft comes back for the rest", async () => {
    openedSince = ["ci-2"];
    await render(screen(null, [], ROSE_X3));
    await openDraft("Dockside Rosé");
    await click(button("Add 3 bottles"));
    await flush(10);
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(20);
    assert.equal(
      toasts.at(-1)?.message,
      "Took back 2. 1 has been opened or logged, so it stayed.",
    );
    await flush(1100);
    const saved = ops("SaveNeedsDetailsDraft")[0]?.variables.input as {
      quantity: number;
    };
    assert.equal(saved.quantity, 2);
  });

  test("R-407: the count row counts, and blank holds Add off", async () => {
    await render(screen(null, [], ROSE_X3));
    await openDraft("Dockside Rosé");
    await click(document.querySelector('[aria-label="12 bottles"]'));
    assert.ok(button("Add 12 bottles"));
    await click(document.querySelector('[aria-label="One fewer"]'));
    assert.ok(button("Add 11 bottles"));
    await setCount("");
    const add = button("Add 11 bottles");
    assert.equal(add?.getAttribute("aria-disabled"), "true");
    await click(add);
    assert.equal(ops("ConfirmNeedsDetailsDraft").length, 0);
    await setCount("7");
    await click(button("Add 7 bottles"));
    await flush(10);
    // R-410 (YC-12): how many went in.
    assert.equal(toasts.at(-1)?.message, "Added 7 bottles of Dockside Rosé");
  });

  test("CAPTURE-13: a changed count is kept when the draft is left, and Add sends it", async () => {
    await render(screen(null, [], ROSE_X3));
    await openDraft("Dockside Rosé");
    await setCount("500");
    assert.ok(button("Add 3 bottles"), "a count it can't hold changes nothing");
    await setCount("1");
    await setCount("12");
    await click(button("Finish later"));
    await flush(1100);
    const saves = ops("SaveNeedsDetailsDraft");
    assert.equal(saves.length, 1, "one write, once it settled");
    const saved = saves[0]?.variables.input as {
      onboardingId: string;
      quantity: number;
    };
    assert.deepEqual(saved, { onboardingId: ROSE_ID, quantity: 12 });
    await openDraft("Dockside Rosé");
    await setCount("2");
    await click(button("Add 2 bottles"));
    await flush(1100);
    assert.equal(
      ops("SaveNeedsDetailsDraft").length,
      1,
      "Add carries the count; nothing is saved behind it",
    );
    const input = ops("ConfirmNeedsDetailsDraft")[0]?.variables.input as {
      quantity: number;
    };
    assert.equal(input.quantity, 2);
  });

  test("an add the server refuses puts the row back and says so", async () => {
    confirms = ["refused"];
    await render(screen(null, [], NV_DRAFTS));
    await openDraft("Dockside Rosé");
    await click(button("Add a bottle"));
    await flush(10);
    assert.equal(toasts.at(-1)?.message, "Couldn't add Dockside Rosé");
    assert.equal(rowTitles().length, 3);
  });

  test("R-191: an add the item can't be made from says where to look", async () => {
    confirms = ["misfit"];
    await render(screen(null, [], NV_DRAFTS));
    await openDraft("Dockside Rosé");
    await click(button("Add a bottle"));
    await flush(10);
    assert.equal(
      toasts.at(-1)?.message,
      "Couldn't add Dockside Rosé. Check it in Edit details.",
    );
    assert.equal(rowTitles().length, 3);
  });

  const addRose = async () => {
    await render(screen(null, CELLARS, NV_DRAFTS));
    await openDraft("Dockside Rosé");
    await click(button("Add a bottle"));
    await flush(20);
  };
  const confirmsSent = () =>
    ops("ConfirmNeedsDetailsDraft").map((s) => s.variables.onboardingId);

  test("R-99: a failed add's toast takes the place of its Added", async () => {
    confirms = ["refused"];
    await addRose();
    assert.deepEqual(
      toasts.map((t) => t.message),
      ["Added Dockside Rosé", "Couldn't add Dockside Rosé"],
    );
    assert.ok(toasts[0]?.id);
    assert.equal(toasts[1]?.id, toasts[0]?.id);
    assert.equal(toasts[1]?.undo, undefined);
  });

  test("R-96, R-98: an answer that got lost is asked again, and it is still Added", async () => {
    confirms = ["lost", "finished"];
    await addRose();
    assert.deepEqual(confirmsSent(), [ROSE_ID, ROSE_ID]);
    assert.deepEqual(
      toasts.map((t) => t.message),
      ["Added Dockside Rosé"],
    );
    assert.ok(!rowTitles().includes("Dockside Rosé"));
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(50);
    assert.equal(ops("TakeBackCellarItems").length, 1);
    assert.equal(ops("ReopenDraft").length, 1);
  });

  test("R-96: no answer at all says so, and Try again finds its own add", async () => {
    confirms = ["lost", "lost", "finished"];
    await addRose();
    assert.equal(
      toasts.at(-1)?.message,
      "No answer yet. Dockside Rosé may not be added.",
    );
    assert.equal(toasts.at(-1)?.actionLabel, "Try again");
    assert.equal(toasts.at(-1)?.keepOnAction, true, "or its Added closes too");
    assert.ok(rowTitles().includes("Dockside Rosé"));
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(20);
    assert.equal(confirmsSent().length, 3);
    assert.equal(toasts.at(-1)?.message, "Added Dockside Rosé");
    assert.ok(!rowTitles().includes("Dockside Rosé"));
  });

  test("R-98: finished in another browser, it says so with View and no Undo", async () => {
    confirms = ["finished"];
    await addRose();
    const said = toasts.at(-1);
    assert.equal(said?.message, "Dockside Rosé was already finished");
    assert.equal(said?.actionLabel, "View");
    assert.equal(said?.id, toasts[0]?.id);
    assert.ok(!rowTitles().includes("Dockside Rosé"));
    await act(async () => said?.undo?.());
    assert.match(pushed.at(-1) ?? "", /i-1/);
    assert.deepEqual(ops("TakeBackCellarItems"), []);
    assert.deepEqual(ops("ReopenDraft"), []);
  });

  test("R-98: Undo pressed before that answer reverses nobody's finish", async () => {
    confirms = ["finished"];
    await render(screen(null, CELLARS, NV_DRAFTS));
    await openDraft("Dockside Rosé");
    let answer = () => {};
    confirmHeld = new Promise((resolve) => {
      answer = resolve;
    });
    await click(button("Add a bottle"));
    await act(async () => toasts[0]?.undo?.());
    assert.ok(rowTitles().includes("Dockside Rosé"));
    answer();
    confirmHeld = null;
    await flush(30);
    assert.deepEqual(ops("TakeBackCellarItems"), []);
    assert.deepEqual(ops("ReopenDraft"), []);
    assert.ok(!rowTitles().includes("Dockside Rosé"));
  });

  test("R-95: a draft changed on its form shows what it holds now", async () => {
    const at = (updatedAt: string, over: object = {}) =>
      NV_DRAFTS.map((d) =>
        d.id === ROSE_ID ? { ...d, updatedAt, ...over } : d,
      ) as unknown as typeof DRAFTS;
    await render(
      screen(null, CELLARS, at("2026-12-07T09:00:00Z", { quantity: 3 })),
    );
    const later = at("2026-12-07T10:00:00Z", {
      quantity: 2,
      cellarId: "c-home",
      draftFields: { name: "Dockside Pink", attributes: { style: "ROSE" } },
    });
    await render(screen(null, CELLARS, later));
    await openDraft("Dockside Pink");
    assert.ok(button("Add 2 bottles"), sheetText());
    assert.equal(
      document.querySelector<HTMLInputElement>('[data-slot="count-row"] input')
        ?.value,
      "2",
    );
    assert.match(sheetText(), /Add to Home Cellar/);
    // A read older than that one changes nothing back.
    await render(
      screen(null, CELLARS, at("2026-12-07T09:00:00Z", { quantity: 3 })),
    );
    assert.ok(button("Add 2 bottles"));
  });

  test("R-110: Add new keeps the card's inset", async () => {
    await render(screen(null, CELLARS, NV_DRAFTS));
    assert.ok(
      document
        .querySelector('[data-slot="draft-verb"]')
        ?.classList.contains("mr-3"),
    );
  });

  test("R-107: Add to is an outlined button", async () => {
    await render(screen(null, CELLARS, NV_DRAFTS));
    await openDraft("Dockside Rosé");
    const into = document.querySelector('[data-slot="draft-into"]');
    assert.equal(into?.textContent, "Add to Lake House");
    assert.ok(into?.classList.contains("border-edge-2"));
  });

  test("R-32: a fresh read drops a row finished or deleted elsewhere, and says so of the open one", async () => {
    await render(screen(null, CELLARS, NV_DRAFTS));
    await openDraft("Dockside Rosé");
    await render(
      screen(
        null,
        CELLARS,
        NV_DRAFTS.filter((d) => d.id !== ROSE_ID),
      ),
    );
    await flush(10);
    assert.deepEqual(rowTitles(), ["Hillside Garnacha", "Morning Field"]);
    assert.equal(
      toasts.at(-1)?.message,
      "Dockside Rosé was already finished or deleted",
    );
  });

  test("R-32: a refresh that failed drops no row", async () => {
    await render(screen(null, CELLARS, NV_DRAFTS));
    await openDraft("Dockside Rosé");
    const said = toasts.length;
    await render(
      <NeedsDetailsScreen
        cellar={null}
        cellars={CELLARS}
        count={0}
        drafts={[]}
        endCursor={null}
        failed
      />,
    );
    await render(screen(null, CELLARS, NV_DRAFTS));
    await flush(10);
    assert.equal(rowTitles().length, NV_DRAFTS.length);
    assert.equal(toasts.length, said);
  });

  test("R-32: a row the first page can't hold stays, and so does one being undone", async () => {
    const page = (drafts: typeof DRAFTS) => (
      <NeedsDetailsScreen
        cellar={null}
        cellars={CELLARS}
        count={150}
        drafts={drafts}
        endCursor="more"
        failed={false}
      />
    );
    const aged = NV_DRAFTS.map((d, i) => ({
      ...d,
      updatedAt: `2026-12-0${7 - i}T09:00:00Z`,
    })) as unknown as typeof DRAFTS;
    await render(page(aged));
    // Older than the page's last: it may only have moved to the next page.
    await render(page(aged.slice(0, 2)));
    await flush(10);
    assert.ok(rowTitles().includes("Morning Field"));
    // Newer than the last: the page would hold it.
    await render(page(aged.filter((d) => d.id !== ROSE_ID)));
    await flush(10);
    assert.ok(!rowTitles().includes("Dockside Rosé"));

    await openDraft("Hillside Garnacha");
    const before = NV_DRAFTS.filter((d) => d.id !== ROSE_ID);
    await click(button("Delete draft"));
    await flush(10);
    let answer = () => {};
    reopenHeld = new Promise((resolve) => {
      answer = resolve;
    });
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(10);
    // Read before the server has put it back.
    await render(
      screen(
        null,
        CELLARS,
        before.filter((d) => d.id !== GARNACHA_ID),
      ),
    );
    assert.ok(rowTitles().includes("Hillside Garnacha"));
    answer();
    reopenHeld = null;
    await flush(10);
    await render(screen(null, CELLARS, before));
    assert.ok(rowTitles().includes("Hillside Garnacha"));
  });

  test("R-37: a draft in a cellar the person can't add to asks where", async () => {
    const theirs = NV_DRAFTS.map((d) => ({ ...d, cellarId: "c-theirs" }));
    await render(screen(null, CELLARS, theirs as unknown as typeof DRAFTS));
    await openDraft("Dockside Rosé");
    assert.equal(
      document.querySelector('[data-slot="draft-into"]')?.textContent,
      "Pick a cellar",
    );
    await click(button("Add a bottle"));
    await flush(10);
    assert.equal(ops("ConfirmNeedsDetailsDraft").length, 0);
    await click(
      [...document.querySelectorAll('[role="option"]')].find((o) =>
        o.textContent?.startsWith("Lake House"),
      ),
    );
    await flush(20);
    assert.deepEqual(
      ops("ConfirmNeedsDetailsDraft").map(
        (s) => (s.variables.input as { cellarId: unknown }).cellarId,
      ),
      ["c-lake"],
    );
  });

  describe("R-1: a draft with no cellar", () => {
    const LOOSE = NV_DRAFTS.map((draft) =>
      draft.id === ROSE_ID ? { ...draft, cellarId: null } : draft,
    ) as unknown as typeof DRAFTS;
    const pick = async (name: string) => {
      await flush(10);
      await click(
        [...document.querySelectorAll('[role="option"]')].find((o) =>
          o.textContent?.startsWith(name),
        ),
      );
      await flush(20);
    };
    const confirmed = () =>
      ops("ConfirmNeedsDetailsDraft").map(
        (s) => (s.variables.input as { cellarId: unknown }).cellarId,
      );

    test("its sheet says to pick one, and Add asks where before it files", async () => {
      await render(screen(null, CELLARS, LOOSE));
      await openDraft("Dockside Rosé");
      assert.equal(
        document.querySelector('[data-slot="draft-into"]')?.textContent,
        "Pick a cellar",
      );
      await click(button("Add a bottle"));
      await flush(10);
      assert.deepEqual(confirmed(), [], "nothing is filed unasked");
      assert.deepEqual(toasts, []);
      await pick("Lake House");
      assert.deepEqual(confirmed(), ["c-lake"]);
      assert.equal(toasts.at(-1)?.message, "Added Dockside Rosé");
      // Undo takes it out of the cellar picked, and the draft comes back.
      await act(async () => toasts.at(-1)?.undo?.());
      await flush(50);
      assert.deepEqual(ops("TakeBackCellarItems")[0]?.variables, {
        cellarId: "c-lake",
        cellarItemIds: ["ci-1"],
      });
      await openDraft("Dockside Rosé");
      assert.equal(
        document.querySelector('[data-slot="draft-into"]')?.textContent,
        "Add to Lake House",
        "the cellar picked for it is kept",
      );
    });

    test("R-35: the answer to where stands when the Add is tried again", async () => {
      await render(screen(null, CELLARS, LOOSE));
      await openDraft("Dockside Rosé");
      confirms = ["refused"];
      await click(button("Add a bottle"));
      await pick("Lake House");
      assert.match(toasts.at(-1)?.message ?? "", /Couldn't add/);
      await openDraft("Dockside Rosé");
      assert.equal(
        document.querySelector('[data-slot="draft-into"]')?.textContent,
        "Add to Lake House",
      );
      await click(button("Add a bottle"));
      await flush(20);
      assert.deepEqual(confirmed(), ["c-lake", "c-lake"]);
    });

    test("R-35: a row's own Add new keeps the answer for its retry too", async () => {
      const loose = NV_DRAFTS.map((draft) =>
        draft.id === COFFEE_ID ? { ...draft, cellarId: null } : draft,
      ) as unknown as typeof DRAFTS;
      const verb = () =>
        click(
          document.querySelector<HTMLButtonElement>('[data-slot="draft-verb"]'),
        );
      await render(screen(null, CELLARS, loose));
      confirms = ["refused"];
      await verb();
      await pick("Lake House");
      await verb();
      await flush(20);
      assert.deepEqual(confirmed(), ["c-lake", "c-lake"]);
    });

    test("Don't add to a cellar stays possible, and claims no bottle", async () => {
      await render(screen(null, CELLARS, LOOSE));
      await openDraft("Dockside Rosé");
      await click(document.querySelector('[data-slot="draft-into"]'));
      await pick("Don’t add to a cellar");
      assert.equal(
        document.querySelector('[data-slot="draft-into"]')?.textContent,
        "Not going in a cellar",
      );
      assert.equal(button("Add a bottle"), undefined);
      const sheet = document.querySelector('[data-slot="finish-one"]');
      assert.equal(sheet?.querySelector('[data-slot="count-row"]'), null);
      await click(button("Add to catalog"));
      await flush(20);
      assert.deepEqual(confirmed(), [null]);
      assert.equal(
        toasts.at(-1)?.message,
        "Saved Dockside Rosé, not in a cellar",
      );
    });

    test("VH-11: it is saved, and says so after a reload and after Undo", async () => {
      await render(screen(null, CELLARS, LOOSE));
      await openDraft("Dockside Rosé");
      await click(document.querySelector('[data-slot="draft-into"]'));
      await pick("Don’t add to a cellar");
      await flush(20);
      const saved = ops("SaveNeedsDetailsDraft").at(-1)?.variables.input as {
        cellarId: string | null;
        noCellar?: boolean;
      };
      assert.equal(saved.cellarId, null);
      assert.equal(saved.noCellar, true);
      const kept = LOOSE.map((draft) => ({
        ...draft,
        noCellar: true,
      })) as unknown as typeof DRAFTS;
      await act(async () => root.unmount());
      root = createRoot(container);
      await render(screen(null, CELLARS, kept));
      await openDraft("Dockside Rosé");
      assert.equal(
        document.querySelector('[data-slot="draft-into"]')?.textContent,
        "Not going in a cellar",
      );
    });

    test("a row's Add new asks where too", async () => {
      const loose = DRAFTS.map((draft) => ({ ...draft, cellarId: null }));
      await render(screen(null, CELLARS, loose as unknown as typeof DRAFTS));
      await click(document.querySelector('[data-slot="draft-verb"]'));
      await flush(10);
      assert.deepEqual(confirmed(), []);
      await pick("Home Cellar");
      assert.deepEqual(confirmed(), ["c-home"]);
    });

    for (const wide of [false, true]) {
      test(`Which one? asks where too (${wide ? "the pane" : "the sheet"})`, async () => {
        const was = window.matchMedia;
        if (wide) {
          window.matchMedia = ((query: string) => ({
            ...was(query),
            matches: /min-width/.test(query),
          })) as typeof was;
        }
        try {
          const loose = { ...DRAFTS[0], reason: "WHICH_ONE", cellarId: null };
          await render(
            screen(null, CELLARS, [loose] as unknown as typeof DRAFTS),
          );
          await click(document.querySelector('[data-slot="draft-row"]'));
          await flush(20);
          await click(button("Add, Second look-alike"));
          assert.deepEqual(ops("AddBottles"), []);
          assert.deepEqual(ops("ResolveOnboardingCandidate"), []);
          await pick("Lake House");
          assert.equal(cellarsOf().join(), "c-lake");
          assert.match(toasts.at(-1)?.message ?? "", /^Added /);
          await act(async () => toasts.at(-1)?.undo?.());
          await flush(50);
          assert.equal(shelf.size, 0);
        } finally {
          window.matchMedia = was;
        }
      });
    }

    test("R-106: Which one? says how many before it asks where", async () => {
      whichQuantity = 2;
      try {
        const loose = { ...DRAFTS[0], reason: "WHICH_ONE", cellarId: null };
        await render(
          screen(null, CELLARS, [loose] as unknown as typeof DRAFTS),
        );
        await click(document.querySelector('[data-slot="draft-row"]'));
        await flush(20);
        await click(button("Add 2, Second look-alike"));
        await pick("Lake House");
        assert.deepEqual(cellarsOf(), ["c-lake", "c-lake"]);
      } finally {
        whichQuantity = 1;
      }
    });

    test("R-134: a Which one? from a spreadsheet claims no label", async () => {
      const loose = { ...DRAFTS[0], reason: "WHICH_ONE", imageUrl: null };
      await render(screen(null, CELLARS, [loose] as unknown as typeof DRAFTS));
      await click(document.querySelector('[data-slot="draft-row"]'));
      await flush(20);
      const head = document.querySelector('[data-slot="ask-head"]');
      assert.ok(head);
      assert.doesNotMatch(head.textContent ?? "", /label/);
      assert.equal(head.querySelector("img"), null);
      assert.ok(head.querySelector("svg"), "the kind's glyph");
    });

    test("R-100: Which one? in a cellar they were removed from asks for another", async () => {
      closedCellars = ["c-lake"];
      const which = { ...DRAFTS[0], reason: "WHICH_ONE", cellarId: "c-lake" };
      await render(screen(null, CELLARS, [which] as unknown as typeof DRAFTS));
      await click(document.querySelector('[data-slot="draft-row"]'));
      await flush(20);
      await click(button("Add, Second look-alike"));
      await flush(20);
      assert.match(
        document.querySelector('[role="alert"]')?.textContent ?? "",
        /You can’t add to that cellar. Pick another one/,
      );
      assert.deepEqual(ops("ResolveOnboardingCandidate"), []);
      await click(button("Add, Second look-alike"));
      await pick("Home Cellar");
      assert.deepEqual(
        ops("AddBottles").map(
          (o) => (o.variables.input as { cellarId: string }).cellarId,
        ),
        ["c-lake", "c-home"],
      );
      assert.deepEqual(cellarsOf(), ["c-home"]);
      assert.equal(ops("ResolveOnboardingCandidate").length, 1);
    });

    const askWhich = async (cellarId = "c-home") => {
      const which = { ...DRAFTS[0], reason: "WHICH_ONE", cellarId };
      await render(screen(null, CELLARS, [which] as unknown as typeof DRAFTS));
      await click(document.querySelector('[data-slot="draft-row"]'));
      await flush(20);
    };

    test("n-drafts-client-5: the cellar that refused it isn't offered again", async () => {
      closedCellars = ["c-lake"];
      await askWhich("c-lake");
      await click(button("Add, Second look-alike"));
      await flush(20);
      await click(button("Add, Second look-alike"));
      const offered = [...document.querySelectorAll('[role="option"]')].map(
        (o) => o.textContent,
      );
      assert.equal(offered.length, 2, offered.join());
      assert.ok(!offered.join().includes("Lake House"), offered.join());
    });

    for (const how of ["hangs", "fails"] as const) {
      for (const name of ["DraftNow", "WhichOne"]) {
        test(`VM-4: ${name} ${how} before an Add: it says so, files nothing, and the next tap asks again`, async () => {
          await askWhich();
          lostRead = { name, how };
          const before = ops(name).length;
          await click(button("Add, First look-alike"));
          await flush(30);
          if (how === "hangs") {
            assert.equal(document.querySelector('[role="alert"]'), null);
            await flush(4100);
          }
          assert.ok(document.querySelector('[role="alert"]')?.textContent);
          assert.deepEqual(ops("AddBottles"), []);
          assert.deepEqual(ops("ResolveOnboardingCandidate"), []);
          assert.equal(ops(name).length, before + 1);
          await click(button("Add, First look-alike"));
          await flush(30);
          assert.ok(ops(name).length > before + 1, "a read of its own");
          assert.equal(shelf.size, 1);
          assert.equal(toasts.at(-1)?.message, "Added First look-alike");
        });
      }
    }

    test("VM-3: a hung read before None of these lets go, and answers nothing", async () => {
      await askWhich();
      lostRead = { name: "DraftNow", how: "hangs" };
      await click(button("None of these"));
      await flush(4100);
      assert.ok(document.querySelector('[role="alert"]')?.textContent);
      assert.deepEqual(ops("ResolveOnboardingCandidate"), []);
      await click(button("None of these"));
      await flush(30);
      assert.equal(ops("ResolveOnboardingCandidate").length, 1);
    });

    for (const [how, status, item, href] of [
      ["with a look-alike", "MATCHED", "cand-2", /c-lake/],
      ["with no bottle", "CONFIRMED", null, /^\/add\?draft=/],
    ] as const) {
      test(`n-drafts-server-2: finished in another browser ${how}, it files nothing and offers View`, async () => {
        await askWhich();
        draftStatus = status;
        bottleIn = item;
        await click(button("Add, First look-alike"));
        await flush(30);
        assert.deepEqual(ops("AddBottles"), []);
        assert.deepEqual(ops("ResolveOnboardingCandidate"), []);
        const said = toasts.at(-1);
        assert.match(said?.message ?? "", / was already finished$/);
        assert.equal(said?.actionLabel, "View");
        assert.deepEqual(rowTitles(), []);
        await act(async () => said?.undo?.());
        assert.match(pushed.at(-1) ?? "", href);
      });
    }

    test("n-drafts-server-2: its own add whose answer got lost is still Added on a retry", async () => {
      lostAnswers = 1;
      await askWhich();
      await click(button("Add, First look-alike"));
      await flush(30);
      bottleIn = "cand-1";
      assert.match(
        document.querySelector('[role="alert"]')?.textContent ?? "",
        /wasn't saved/,
      );
      await click(button("Add, First look-alike"));
      await flush(30);
      assert.equal(toasts.at(-1)?.message, "Added First look-alike");
      assert.equal(shelf.size, 1, "the same bottle, not a second one");
    });

    test("n-drafts-server-2: a lost answer doesn't claim what another browser picked", async () => {
      lostAnswers = 1;
      await askWhich();
      await click(button("Add, First look-alike"));
      await flush(30);
      bottleIn = "cand-2";
      await click(button("Add, First look-alike"));
      await flush(30);
      assert.match(toasts.at(-1)?.message ?? "", / was already finished$/);
      assert.equal(shelf.size, 1);
    });

    test("VM-3: None of these on a draft finished elsewhere offers View", async () => {
      await askWhich();
      draftStatus = "MATCHED";
      bottleIn = "cand-2";
      await click(button("None of these"));
      await flush(30);
      assert.deepEqual(ops("ResolveOnboardingCandidate"), []);
      const said = toasts.at(-1);
      assert.match(said?.message ?? "", / was already finished$/);
      await act(async () => said?.undo?.());
      assert.match(pushed.at(-1) ?? "", /c-lake/);
    });

    test("VM-4: answered None of these elsewhere, Add files nothing and opens the draft", async () => {
      await askWhich();
      lookAlikes = [];
      await click(button("Add, First look-alike"));
      await flush(30);
      assert.deepEqual(ops("AddBottles"), []);
      assert.deepEqual(ops("ResolveOnboardingCandidate"), []);
      assert.equal(
        toasts.at(-1)?.message,
        "None of these was already picked. Nothing was added.",
      );
      assert.deepEqual(pushed, [`/add?draft=${GARNACHA_ID}`]);
    });

    test("VM-4: a look-alike that is gone isn't added; the others stay", async () => {
      await askWhich();
      lookAlikes = [candidate("cand-2", "Second look-alike")];
      await click(button("Add, First look-alike"));
      await flush(30);
      assert.deepEqual(ops("AddBottles"), []);
      assert.match(
        document.querySelector('[role="alert"]')?.textContent ?? "",
        /First look-alike isn't one of the look-alikes any more/,
      );
      assert.deepEqual(pushed, []);
    });

    test("R-197: Don't add to a cellar, already picked, isn't asked again", async () => {
      const loose = {
        ...DRAFTS[0],
        reason: "WHICH_ONE",
        cellarId: null,
        noCellar: true,
      };
      await render(screen(null, CELLARS, [loose] as unknown as typeof DRAFTS));
      await click(document.querySelector('[data-slot="draft-row"]'));
      await flush(20);
      await click(button("Add, Second look-alike"));
      await flush(20);
      assert.deepEqual(ops("AddBottles"), []);
      assert.equal(ops("ResolveOnboardingCandidate").length, 1);
      assert.match(toasts.at(-1)?.message ?? "", /, not in a cellar$/);
    });

    for (const cellarId of ["c-lake", null]) {
      test(`WM-1: another look-alike after a lost add, into ${cellarId ?? "no cellar"}: nothing more is added, with Undo`, async () => {
        inAlready = 2;
        const which = {
          ...DRAFTS[0],
          reason: "WHICH_ONE",
          cellarId,
          noCellar: cellarId === null,
        };
        await render(
          screen(null, CELLARS, [which] as unknown as typeof DRAFTS),
        );
        await click(document.querySelector('[data-slot="draft-row"]'));
        await flush(20);
        const reads = ops("WhichOne").length;
        await click(button("Add, Second look-alike"));
        await flush(20);
        assert.equal(
          toasts.at(-1)?.message,
          "2 bottles of First look-alike were already added",
        );
        assert.deepEqual(ops("AddBottles"), []);
        assert.deepEqual(ops("ResolveOnboardingCandidate"), []);
        assert.ok(button("Add, Second look-alike"), "the ask stays");
        assert.ok(ops("WhichOne").length > reads + 1, "read again");
        await act(async () => toasts.at(-1)?.undo?.());
        await flush(20);
        const ids = [0, 1].map((n) => draftBottleId(GARNACHA_ID, 0, n));
        assert.deepEqual(
          ops("TakeBackCellarItems").map((s) => s.variables),
          [{ cellarId: "c-lake", cellarItemIds: ids }],
        );
      });
    }

    test("XA-3: another tab's look-alike closed it: it is named, with View and no Undo", async () => {
      inAlready = 2;
      await askWhich("c-lake");
      // It closes between this tab's look at the draft and its own bottles.
      closesOnBottles = true;
      await click(button("Add, Second look-alike"));
      await flush(30);
      const said = toasts.at(-1);
      assert.equal(
        said?.message,
        "Already added somewhere else: 2 bottles of First look-alike",
      );
      assert.equal(said?.actionLabel, "View");
      assert.deepEqual(ops("AddBottles"), []);
      assert.deepEqual(ops("TakeBackCellarItems"), []);
      assert.deepEqual(rowTitles(), []);
    });

    test("XA-2: closed after it was said: Undo takes nobody's bottles", async () => {
      inAlready = 2;
      await askWhich("c-lake");
      await click(button("Add, Second look-alike"));
      await flush(20);
      const undo = toasts.at(-1)?.undo;
      assert.ok(undo);
      draftStatus = "MATCHED";
      await act(async () => undo());
      await flush(20);
      assert.deepEqual(ops("TakeBackCellarItems"), []);
      assert.match(toasts.at(-1)?.message ?? "", /added somewhere else/);
    });

    test("WM-1: the same look-alike again finishes the draft, as before", async () => {
      inAlready = 1;
      await askWhich("c-lake");
      await click(button("Add, First look-alike"));
      await flush(20);
      assert.equal(ops("ResolveOnboardingCandidate").length, 1);
      assert.match(toasts.at(-1)?.message ?? "", /^Added First look-alike/);
    });

    test("VH-9: None of these opens the draft to finish by hand", async () => {
      await askWhich();
      await click(button("None of these"));
      await flush(20);
      assert.deepEqual(pushed, [`/add?draft=${GARNACHA_ID}`]);
      assert.equal(rowTitles().length, 1, "Back finds it still to finish");
      assert.deepEqual(ops("AddBottles"), []);
    });

    test("Which one? can go in no cellar, and claims no bottle", async () => {
      const loose = { ...DRAFTS[0], reason: "WHICH_ONE", cellarId: null };
      await render(screen(null, CELLARS, [loose] as unknown as typeof DRAFTS));
      await click(document.querySelector('[data-slot="draft-row"]'));
      await flush(20);
      await click(button("Add, Second look-alike"));
      await pick("Don’t add to a cellar");
      assert.deepEqual(ops("AddBottles"), []);
      assert.equal(ops("ResolveOnboardingCandidate").length, 1);
      assert.match(toasts.at(-1)?.message ?? "", /, not in a cellar$/);
    });

    test("R-100: a cellar they were removed from is said, and another is picked", async () => {
      confirms = ["cellar"];
      await render(screen(null, CELLARS, NV_DRAFTS));
      await openDraft("Dockside Rosé");
      await click(button("Add a bottle"));
      await flush(20);
      assert.deepEqual(confirmed(), ["c-lake"], "the cellar it showed");
      const said = "You can’t add to that cellar. Pick another one.";
      assert.equal(toasts.at(-1)?.message, said);
      assert.equal(toasts.at(-1)?.id, toasts[0]?.id, "Added is gone");
      assert.ok(rowTitles().includes("Dockside Rosé"));
      // Its own sheet says why, and asks; another draft's doesn't.
      await openDraft("Morning Field");
      assert.doesNotMatch(sheetText(), /can’t add/);
      await click(button("Finish later"));
      await openDraft("Dockside Rosé");
      assert.match(sheetText(), /You can’t add to that cellar/);
      await click(document.querySelector('[data-slot="draft-into"]'));
      const offered = [...document.querySelectorAll('[role="option"]')].map(
        (o) => o.textContent,
      );
      assert.deepEqual(offered, [
        "Home Cellar",
        "Don’t add to a cellarJust the catalog",
      ]);
      await pick("Home Cellar");
      assert.doesNotMatch(sheetText(), /can’t add/);
      await click(button("Add a bottle"));
      await flush(20);
      assert.deepEqual(confirmed(), ["c-lake", "c-home"]);
    });

    test("R-100: the message's own Pick a cellar asks, and adds there", async () => {
      confirms = ["cellar"];
      await render(screen(null, CELLARS, NV_DRAFTS));
      await openDraft("Dockside Rosé");
      await click(button("Add a bottle"));
      await flush(20);
      assert.equal(toasts.at(-1)?.actionLabel, "Pick a cellar");
      await act(async () => toasts.at(-1)?.undo?.());
      await pick("Home Cellar");
      assert.deepEqual(confirmed(), ["c-lake", "c-home"]);
      assert.equal(toasts.at(-1)?.message, "Added Dockside Rosé");
    });

    test("R-100: a kind picked for it is saved, and it still asks for a cellar", async () => {
      confirms = ["cellar"];
      await render(screen(null, CELLARS, NV_DRAFTS));
      await openDraft("Dockside Rosé");
      await click(button("Add a bottle"));
      await flush(20);
      await openDraft("Dockside Rosé");
      await click(button("Beer"));
      await flush(20);
      assert.equal(ops("SaveNeedsDetailsDraft").length, 1);
      assert.equal(
        document.querySelector('[data-slot="draft-into"]')?.textContent,
        "Pick a cellar",
      );
    });

    test("the next read shows a returned draft's cellar and lists new ones, with no reload", async () => {
      await render(screen(null, CELLARS, LOOSE.slice(0, 2)));
      await render(screen(null, CELLARS, [...NV_DRAFTS]));
      assert.ok(rowTitles().includes("Morning Field"));
      await openDraft("Dockside Rosé");
      assert.equal(
        document.querySelector('[data-slot="draft-into"]')?.textContent,
        "Add to Lake House",
      );
      await click(button("Add a bottle"));
      await flush(20);
      // A read from before the add does not bring the row back.
      await render(screen(null, CELLARS, [...NV_DRAFTS]));
      assert.equal(rowTitles().includes("Dockside Rosé"), false);
    });
  });

  test("something still blocking is refused in words, and nothing is sent", async () => {
    await render(screen());
    await openDraft("Hillside Garnacha");
    await click(button("Add a bottle"));
    await flush(10);
    assert.match(
      document.querySelector('[data-slot="finish-one"] [role="alert"]')
        ?.textContent ?? "",
      /Pick a style in Edit details/,
    );
    assert.equal(rowTitles().length, 3);
    assert.equal(writes().length, 0);
  });

  // Undo of an add made in Edit details lands back here, on the same screen:
  // Next keeps a page you leave, state and all, in a hidden Activity.
  test("Edit details closes the sheet and drops its error: coming back shows the list", async () => {
    const page = (mode: "visible" | "hidden") => (
      <React.Activity mode={mode}>{screen()}</React.Activity>
    );
    await render(page("visible"));
    await openDraft("Hillside Garnacha");
    await click(button("Add a bottle"));
    await flush(10);
    assert.match(sheetText(), /Pick a style in Edit details/);

    await render(page("hidden"));
    await render(page("visible"));
    await flush(10);
    assert.equal(document.querySelector('[role="dialog"]'), null);
    assert.equal(rowTitles().length, 3);

    await openDraft("Hillside Garnacha");
    assert.equal(
      document.querySelector('[data-slot="finish-one"] [role="alert"]'),
      null,
    );
  });

  test("a draft with no name has Add off, and says where to name it", async () => {
    await render(
      screen(
        null,
        [],
        [
          {
            ...DRAFTS[2],
            displayName: null,
            draftFields: { attributes: { roastLevel: "MEDIUM" } },
          } as (typeof DRAFTS)[number],
        ],
      ),
    );
    await click(document.querySelector('[data-slot="draft-row"]'));
    const add = button("Add a bag");
    assert.equal(add?.getAttribute("aria-disabled"), "true");
    await click(add);
    await flush(10);
    assert.match(
      document.querySelector('[data-slot="finish-one"] [role="alert"]')
        ?.textContent ?? "",
      /Give it a name in Edit details/,
    );
    assert.equal(rowTitles().length, 1);
    assert.equal(toasts.length, 0);
  });

  test("F-46 (WALK-B-13): an Add that is off says why before it is pressed", async () => {
    await render(
      screen(
        null,
        [],
        [
          {
            ...DRAFTS[2],
            displayName: null,
            draftFields: { attributes: { roastLevel: "MEDIUM" } },
          } as (typeof DRAFTS)[number],
        ],
      ),
    );
    await click(document.querySelector('[data-slot="draft-row"]'));
    const add = button("Add a bag");
    assert.equal(add?.getAttribute("aria-disabled"), "true");
    const why = document.getElementById(
      add?.getAttribute("aria-describedby") ?? "",
    );
    assert.equal(why?.textContent, "Give it a name in Edit details.");
    assert.equal(why?.getAttribute("role"), null, "not an alert until pressed");
  });

  test("R-453: typed by hand over a photo that wasn't read, it isn't said to be read", async () => {
    await render(
      screen(null, CELLARS, [
        { ...DRAFTS[2], confidence: null, confirmedFields: ["name"] },
      ] as unknown as typeof DRAFTS),
    );
    await openDraft("Morning Field");
    assert.doesNotMatch(sheetText(), /Read from the label/);
  });

  describe("R-458: added onto a drink the catalog had (LB28)", () => {
    const addMorningField = async (over: object) => {
      draftStatus = "MATCHED";
      await render(
        screen(null, CELLARS, [
          { ...DRAFTS[2], ...over },
        ] as unknown as typeof DRAFTS),
      );
      await openDraft("Morning Field");
      await click(button("Add a bag"));
      await flush(30);
      return toasts
        .map((t) => t.message)
        .filter((words) => /already in the catalog/.test(words));
    };

    test("the details typed are said, once", async () => {
      assert.deepEqual(await addMorningField({ confidence: null }), [
        "This coffee was already in the catalog. Your details weren’t saved.",
      ]);
    });

    test("so is a barcode it was scanned with", async () => {
      draftBarcode = "0012345678905";
      assert.deepEqual(await addMorningField({}), [
        "This coffee was already in the catalog. Your barcode wasn’t saved.",
      ]);
    });

    test("nothing typed was lost: nothing is said", async () => {
      assert.deepEqual(await addMorningField({}), []);
    });
  });

  test("F-3 (WALK-A-2): a photo whose read failed is not said to be read", async () => {
    await render(
      screen(
        null,
        [],
        [
          {
            ...DRAFTS[2],
            id: FAILED_READ_ID,
            itemType: "WINE",
            displayName: null,
            displayMaker: null,
            draftFields: null,
            confirmedFields: [],
            imageId: "f-failed-read",
            reason: "UNKNOWN_KIND",
          } as unknown as (typeof DRAFTS)[number],
        ],
      ),
    );
    await click(document.querySelector('[data-slot="draft-row"]'));
    // The `What is it?` row asks the kind first; pick it to reach the sheet.
    const wine = [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Wine",
    );
    if (wine !== undefined) await click(wine);
    await flush(10);
    assert.ok(document.querySelector('[data-slot="finish-one"]'));
    assert.doesNotMatch(sheetText(), /Read from the label/);
  });

  test("Add new lands a New row as it is, with Undo", async () => {
    await render(screen());
    await click(
      document.querySelector<HTMLButtonElement>('[data-slot="draft-verb"]'),
    );
    await flush(10);
    assert.deepEqual(rowTitles(), ["Hillside Garnacha", "Dockside Rosé"]);
    assert.equal(toasts.at(-1)?.message, "Added Morning Field");
    assert.match(document.body.textContent ?? "", /2 to finish/);
    const confirms = ops("ConfirmNeedsDetailsDraft");
    assert.equal(confirms.length, 1);
    assert.equal(confirms[0]?.variables.onboardingId, COFFEE_ID);
  });

  test("Finish later keeps the draft as it is: nothing sent, and the row keeps its place (W-8)", async () => {
    await render(screen());
    await openDraft("Morning Field");
    await click(button("Finish later"));
    await flush(10);
    assert.equal(writes().length, 0);
    assert.equal(toasts.length, 0);
    assert.deepEqual(rowTitles(), [
      "Hillside Garnacha",
      "Dockside Rosé",
      "Morning Field",
    ]);
  });

  test("a draft that is not yours (not found) is refused and stays listed", async () => {
    saveAnswer = "not-found";
    await render(screen(null, CELLARS));
    await openDraft("Morning Field");
    await click(
      [
        ...document.querySelectorAll(
          '[role="group"][aria-label="Kind"] button',
        ),
      ].find((b) => b.textContent === "Tea"),
    );
    await flush(20);
    assert.equal(toasts.at(-1)?.message, "Not saved. Try again.");
    assert.equal(rowTitles().length, 3);
    assert.equal(ops("ConfirmNeedsDetailsDraft").length, 0);
  });

  test("leaving the page files an added draft once", async () => {
    await render(screen());
    await click(
      document.querySelector<HTMLButtonElement>('[data-slot="draft-verb"]'),
    );
    await flush(10);
    await act(async () => root.unmount());
    root = createRoot(container);
    await flush(20);
    assert.equal(ops("ConfirmNeedsDetailsDraft").length, 1);
  });

  test("STATES-8, ADD-74: nothing waiting: the kit's empty frame and a solid Add an item", async () => {
    await render(
      <NeedsDetailsScreen
        cellar={null}
        count={0}
        drafts={[]}
        endCursor={null}
        failed={false}
      />,
    );
    const text = document.body.textContent ?? "";
    assert.match(text, /Nothing to finish/);
    assert.match(text, /Everything you added has landed\./);
    const add = [...document.querySelectorAll("a")].find(
      (a) => a.textContent?.trim() === "Add an item",
    );
    assert.equal(add?.getAttribute("href"), "/add");
    assert.match(add?.className ?? "", /bg-primary/, "solid");
  });

  test("to-finish-error: Couldn't load these, with a ghost Try again", async () => {
    await render(
      <NeedsDetailsScreen
        cellar={null}
        count={0}
        drafts={[]}
        endCursor={null}
        failed
      />,
    );
    assert.match(document.body.textContent ?? "", /Couldn't load these/);
    assert.ok(button("Try again"));
  });

  test("a label still reading on this device is listed last and counted apart", async () => {
    captureDrafts.track(
      "reading-1",
      { label: "wine", resumeHref: "/add?draft=reading-1" },
      () => new Promise(() => {}),
    );
    try {
      await render(screen());
      const text = document.body.textContent ?? "";
      assert.match(text, /3 to finish · 1 reading/);
      const last = [...document.querySelectorAll("li")].at(-1);
      assert.equal(last?.getAttribute("data-kind"), "reading");
      assert.match(last?.textContent ?? "", /Reading the label/);
      assert.ok(last?.querySelector('[role="progressbar"]'));
    } finally {
      captureDrafts.release("reading-1");
    }
  });

  test("Show more asks for the page after the cursor once, and lists each draft once", async () => {
    await render(
      <NeedsDetailsScreen
        cellar={null}
        count={4}
        drafts={DRAFTS}
        endCursor="cursor-1"
        failed={false}
      />,
    );
    const more = () =>
      [...document.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "Show more",
      );
    await click(more());
    await flush(30);
    const pages = ops("NeedsDetails");
    assert.equal(pages.length, 1);
    assert.equal(pages[0]?.variables.after, "cursor-1");
    assert.deepEqual(rowTitles(), [
      "Hillside Garnacha",
      "Dockside Rosé",
      "Morning Field",
      "Harbour Pale",
    ]);
    assert.equal(more(), undefined, "no further page");
    assert.equal(
      document.querySelector('img[src*="files.example%2Ff-more.jpg"]') !== null,
      true,
      "a Show more row shows its photo",
    );
  });

  for (const reason of ["UNKNOWN_KIND", "WHICH_ONE"] as const) {
    test(`HOME-21: the ${reason} sheet deletes its draft too, with Undo`, async () => {
      await render(
        screen(null, CELLARS, [
          { ...DRAFTS[0], reason } as unknown as (typeof DRAFTS)[number],
        ]),
      );
      await click(document.querySelector('[data-slot="draft-row"]'));
      await flush(20);
      await click(button("Delete draft"));
      await flush(10);
      assert.deepEqual(rowTitles(), []);
      assert.equal(button("Delete draft"), undefined);
      assert.equal(typeof toasts.at(-1)?.undo, "function");
      assert.deepEqual(
        ops("DiscardNeedsDetailsDraft").map((s) => s.variables.onboardingId),
        [DRAFTS[0]?.id],
      );
    });
  }

  test("R-421: a double tap on the sheet's button is not a press of the row under it", async () => {
    const tap = (el: Element | null | undefined) =>
      act(async () => {
        assert.ok(el, "element to tap exists");
        el.dispatchEvent(
          new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            detail: 1,
            clientX: 190,
            clientY: 700,
          }),
        );
      });
    const nextRow = () =>
      [...document.querySelectorAll('[data-slot="draft-row"]')].find((row) =>
        row.textContent?.includes("Hillside Garnacha"),
      );
    await render(screen());
    await openDraft("Dockside Rosé");
    await tap(button("Delete draft"));
    await flush(10);
    await tap(nextRow());
    await flush(10);
    assert.doesNotMatch(sheetText(), /Garnacha/);
    // A tap that is meant opens it.
    await flush(1100);
    await tap(nextRow());
    await flush(10);
    assert.match(sheetText(), /Garnacha/);
  });

  test("F-65, F-7: Delete draft takes the row away, discards it at once, and offers Undo", async () => {
    await render(screen());
    await openDraft("Dockside Rosé");
    await click(button("Delete draft"));
    await flush(10);
    assert.deepEqual(rowTitles(), ["Hillside Garnacha", "Morning Field"]);
    assert.match(document.body.textContent ?? "", /2 to finish/);
    assert.equal(toasts.at(-1)?.message, "Draft deleted");
    assert.equal(typeof toasts.at(-1)?.undo, "function");
    // F-7: sent the moment the person deletes, not when the toast closes.
    const discards = ops("DiscardNeedsDetailsDraft");
    assert.equal(discards.length, 1);
    assert.equal(discards[0]?.variables.onboardingId, ROSE_ID);
    await act(async () => toasts.at(-1)?.onAutoClose?.());
    await flush(20);
    assert.equal(ops("DiscardNeedsDetailsDraft").length, 1);
  });

  test("F-65, F-7: Undo of a delete reopens the draft and puts its row back", async () => {
    await render(screen());
    await openDraft("Dockside Rosé");
    await click(button("Delete draft"));
    await flush(10);
    await act(async () => toasts.at(-1)?.undo?.());
    await flush(20);
    assert.equal(rowTitles().length, 3);
    const reopens = ops("ReopenDraft");
    assert.equal(reopens.length, 1);
    assert.equal(reopens[0]?.variables.onboardingId, ROSE_ID);
  });
});

describe("draft row names (F-82)", () => {
  // axe's label-content-name-mismatch joins a row's text nodes with nothing,
  // so the spans need a space between them ("…GarnachaDemo" is one token the
  // name never holds). The visible text, tokenised, starts the name.
  const words = (text: string | null | undefined) =>
    (text ?? "")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((t) => t !== "");

  test("each row's visible text, as axe joins it, starts its name", async () => {
    await render(
      <NeedsDetailsScreen
        cellar={null}
        count={3}
        drafts={[
          {
            ...DRAFTS[1],
            reason: "FAILED_PHOTO",
            imageId: "f-failed",
          } as (typeof DRAFTS)[number],
          DRAFTS[2] as (typeof DRAFTS)[number],
          { ...DRAFTS[0], reason: "WHICH_ONE" } as (typeof DRAFTS)[number],
        ]}
        endCursor={null}
        failed={false}
      />,
    );
    const rows = [...document.querySelectorAll('[data-slot="draft-row"]')];
    assert.equal(rows.length, 3);
    for (const row of rows) {
      const shown = words(row.textContent);
      assert.deepEqual(
        words(row.getAttribute("aria-label")).slice(0, shown.length),
        shown,
        `row text "${row.textContent}" is not the start of its name`,
      );
    }
  });
});

describe("ToFinishRow (MC-tofinish-row)", () => {
  test("renders nothing at 0", async () => {
    await render(<ToFinishRow count={0} />);
    assert.equal(document.querySelector('[data-slot="to-finish-row"]'), null);
  });

  test("one link row: n to finish, to the page it is given", async () => {
    await render(<ToFinishRow count={5} href="/to-finish?cellar=c-home" />);
    const row = document.querySelector<HTMLAnchorElement>(
      'a[data-slot="to-finish-row"]',
    );
    assert.equal(row?.textContent, "5 to finish");
    assert.equal(row?.getAttribute("href"), "/to-finish?cellar=c-home");
    assert.doesNotMatch(
      row?.className ?? "",
      /\bborder\b/,
      "a row, no outline",
    );
    // FI1-9: the inbox tile, not an alert glyph.
    assert.ok(row?.querySelector('[data-slot="to-finish-tile"] svg'));
    await act(async () => root.render(<ToFinishRow count={1} />));
    assert.equal(
      document
        .querySelector('a[data-slot="to-finish-row"]')
        ?.getAttribute("href"),
      "/to-finish",
    );
  });

  const sub = () =>
    document.querySelector('[data-slot="to-finish-sub"]')?.textContent;
  const name = () =>
    document
      .querySelector('a[data-slot="to-finish-row"]')
      ?.getAttribute("aria-label");

  test("FR-7, W1-9: the sub line and the name carry the breakdown", async () => {
    await render(<ToFinishRow count={4} reading={1} menuMatches={2} />);
    assert.equal(sub(), "Reading 1 label · 2 menu matches");
    assert.equal(name(), "4 to finish Reading 1 label · 2 menu matches");
    await act(async () =>
      root.render(<ToFinishRow count={3} menuMatches={1} />),
    );
    assert.equal(sub(), "1 menu match");
    assert.equal(name(), "3 to finish 1 menu match");
  });

  test("HOM-12: reading spins in the tile and says who needs you", async () => {
    await render(
      <ToFinishRow count={4} state="reading" reading={4} needYou={2} />,
    );
    assert.equal(sub(), "Reading 4 now · 2 need you");
    assert.equal(name(), "4 to finish Reading 4 now · 2 need you");
    assert.ok(
      document.querySelector('[data-slot="to-finish-tile"] [role="status"]') ??
        document.querySelector('[data-slot="to-finish-tile"] svg'),
    );
  });

  test("FI1-8: offline, it waits for a connection", async () => {
    await render(<ToFinishRow count={4} state="offline" reading={1} />);
    assert.equal(sub(), "Waits for a connection");
    assert.equal(name(), "4 to finish Waits for a connection");
  });

  test("HOM-10: pressed, the row takes raised and the tile sel", async () => {
    await render(<ToFinishRow count={2} />);
    const row = document.querySelector('a[data-slot="to-finish-row"]');
    assert.match(row?.className ?? "", /\bactive:bg-raised\b/);
    assert.match(
      document.querySelector('[data-slot="to-finish-tile"]')?.className ?? "",
      /\bgroup-active:bg-sel\b/,
    );
  });
});

describe("Show more keeps why a read failed (F-79, WALK-A-R2-1)", () => {
  afterEach(() => {
    moreNodes = null;
  });

  test("a later page's failed rows say the reader failed, or the photo", async () => {
    moreNodes = [
      {
        ...MORE_NEW,
        id: "77777777-7777-4777-8777-777777777771",
        status: "FAILED",
        toFinishReason: "FAILED_PHOTO",
        readFailure: "READER",
      },
      {
        ...MORE_NEW,
        id: "77777777-7777-4777-8777-777777777772",
        status: "FAILED",
        toFinishReason: "FAILED_PHOTO",
        readFailure: "PHOTO",
      },
    ];
    await render(
      <NeedsDetailsScreen
        cellar={null}
        count={4}
        drafts={DRAFTS}
        endCursor="cursor-1"
        failed={false}
      />,
    );
    await click(
      [...document.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "Show more",
      ),
    );
    await flush(30);
    const titles = rowTitles();
    assert.ok(titles.includes("Photo not read yet"), titles.join(" | "));
    assert.ok(titles.includes("Too blurry to read"), titles.join(" | "));
  });
});
