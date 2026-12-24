/**
 * J-45 · Add-desktop `to-finish` (DSA-48, DSA-50, MC-sel): from `md` up To
 * finish is two panes, the 720 list and the 440 pane. The keys move the
 * selection and write nothing; every write the pane sends lands on the
 * selected draft's own id and its own cellar, never the list's scope; the
 * blocked Add sends nothing. The drafts are made up.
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

type Toast = { message: string; onAutoClose?: () => void; tone?: string };
const toasts: Toast[] = [];
mock.module("@/components/app/notify", () => ({
  UNDO_TOAST_MS: 5000,
  notify: (message: string, options: Omit<Toast, "message"> = {}) => {
    toasts.push({ message, ...options });
    return toasts.length;
  },
}));

// A 1440 desk: every min-width query up to it matches.
window.matchMedia = ((query: string) => {
  const min = /min-width:\s*(\d+)px/.exec(query);
  return {
    matches: min !== null && 1440 >= Number(min[1]),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
}) as typeof window.matchMedia;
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
let saveAnswer: "ok" | "not-found" = "ok";
/** The draft None of these left, as the server has it. */
let leftDraft: object | null = null;

const WHICH_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const KIND_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DRAFT_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const FAILED_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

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

globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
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
  const input = variables.input as
    | {
        onboardingId: string;
        itemType?: string;
        cellarId: string | null;
        fields?: Record<string, unknown>;
        confirmedFields?: string[];
        vintageAnswer?: string;
      }
    | undefined;
  // A count or a cellar alone leaves the draft's own details.
  const own = DRAFTS.find(({ id }) => id === input?.onboardingId);
  const fields =
    input?.fields ?? (own?.draftFields as Record<string, unknown> | undefined);
  const data =
    operationName === "SuggestNewItemDetails"
      ? {
          suggestNewItemDetails: {
            __typename: "ItemDetailSuggestions",
            abstained: false,
            note: "An Irish stout",
            defaults: { country: "IRELAND", beer: { style: "Dry stout" } },
          },
        }
      : operationName === "SaveNeedsDetailsDraft"
        ? {
            saveDraft:
              saveAnswer === "not-found"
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
                    itemType: input?.itemType ?? "BEER",
                    toFinishReason: "UNFINISHED",
                    status: "NEEDS_DETAILS",
                    cellarId:
                      input?.cellarId === undefined
                        ? (own?.cellarId ?? null)
                        : input.cellarId,
                    displayName: fields?.name ?? null,
                    displayMaker: null,
                    draftFields: fields,
                    confirmedFields:
                      input?.confirmedFields ?? own?.confirmedFields,
                    vintageAnswer: input?.vintageAnswer ?? own?.vintageAnswer,
                    imageId: null,
                    imageUrl: null,
                    updatedAt: "2026-12-07T09:00:00Z",
                    quantity:
                      (input as { quantity?: number } | undefined)?.quantity ??
                      1,
                  },
          }
        : operationName === "NeedsDetailsDraftNow" && leftDraft !== null
          ? { itemOnboarding: leftDraft }
          : operationName === "DraftNow"
            ? {
                itemOnboarding: {
                  __typename: "ItemOnboarding",
                  id: variables.onboardingId,
                  status: "NEEDS_DETAILS",
                  reopenCount: 0,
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
              : operationName === "ConfirmNeedsDetailsDraft"
                ? {
                    confirmItemOnboarding: {
                      __typename: "ConfirmedItemOnboarding",
                      onboardingId: variables.onboardingId,
                      itemId: "i-1",
                      itemType: "BEER",
                      cellarItemId: "ci-1",
                    },
                  }
                : operationName === "DraftBottles"
                  ? { myCellars: { __typename: "CellarConnection", edges: [] } }
                  : operationName === "WhichOne"
                    ? {
                        itemOnboarding: {
                          __typename: "ItemOnboarding",
                          id: variables.onboardingId,
                          status: "COMPLETED",
                          cellarId: "c-lake",
                          itemType: "WINE",
                          displayName: "Hillside Garnacha",
                          displayMaker: null,
                          imageUrl: null,
                          candidates: {
                            __typename: "ItemOnboardingCandidateConnection",
                            edges: [
                              candidate("cand-1", "First look-alike"),
                              candidate("cand-2", "Second look-alike"),
                            ],
                          },
                        },
                      }
                    : operationName === "AddBottles"
                      ? batches.answers.AddBottles(variables)
                      : operationName === "DraftBatch"
                        ? batches.answers.DraftBatch(variables)
                        : operationName === "ResolveOnboardingCandidate"
                          ? {
                              resolveItemOnboardingCandidate: {
                                __typename: "ItemOnboardingCandidateResolution",
                                item:
                                  variables.itemId === null
                                    ? null
                                    : {
                                        __typename: "Wine",
                                        id: variables.itemId,
                                        type: "WINE",
                                        name: "First look-alike",
                                      },
                                onboarding: {
                                  __typename: "ItemOnboarding",
                                  id: variables.onboardingId,
                                  status: "CONFIRMED",
                                  toFinishReason: null,
                                },
                              },
                            }
                          : {};
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const base = {
  displayMaker: null,
  vintageAnswer: "UNANSWERED" as const,
  imageUrl: null,
  updatedAt: "2026-12-07T09:00:00Z",
};
const DRAFTS = [
  {
    ...base,
    id: WHICH_ID,
    itemType: "WINE" as const,
    cellarId: "c-lake",
    displayName: "Hillside Garnacha",
    draftFields: { name: "Hillside Garnacha" },
    confirmedFields: [],
    imageId: "f-which",
    reason: "WHICH_ONE" as const,
  },
  {
    ...base,
    id: KIND_ID,
    itemType: "BEER" as const,
    cellarId: "c-home",
    displayName: "Harbour Pale",
    draftFields: { name: "Harbour Pale" },
    confirmedFields: ["name"],
    imageId: null,
    reason: "UNKNOWN_KIND" as const,
  },
  {
    ...base,
    id: DRAFT_ID,
    itemType: "BEER" as const,
    cellarId: "c-lake",
    displayName: "Quayside Stout",
    draftFields: { name: "Quayside Stout" },
    confirmedFields: [],
    confidence: 0.6,
    imageId: "f-draft",
    reason: "UNFINISHED" as const,
  },
  {
    ...base,
    id: FAILED_ID,
    itemType: "WINE" as const,
    cellarId: "c-home",
    displayName: null,
    draftFields: {},
    confirmedFields: [],
    imageId: "f-failed",
    reason: "FAILED_PHOTO" as const,
    readFailure: "PHOTO" as const,
  },
];

const React = await import("react");
const { act } = React;
type ReactNode = import("react").ReactNode;
const { createRoot } = await import("react-dom/client");
const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;
const { Client, Provider, fetchExchange } = await import("urql");
const { handleAppKey, usePageKeyGroups } =
  await import("@/components/app/overlays/app-keys");
const { LIST_SELECTION_KEYS } =
  await import("@/components/app/overlays/list-selection");
const { resetLayers } = await import("@/components/app/overlays/layers");
const { NeedsDetailsScreen } = await import("./NeedsDetailsScreen");
const { leaveForLater } = await import("./left-for-later");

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
const click = async (el: Element | null | undefined) => {
  assert.ok(el, "element to click exists");
  await act(async () => {
    // A pointer's click: `detail` 1 (a key press's is 0).
    el.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
    );
  });
};
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) =>
      b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  );
const press = async (key: string, target: EventTarget = document.body) => {
  await act(async () => {
    handleAppKey(
      {
        key,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        target,
        preventDefault: () => {},
      },
      { navigate: () => {}, openKeys: () => {}, focusSearch: () => false },
      { armed: false },
    );
  });
};
const commandEnter = async () => {
  await act(async () => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", metaKey: true }),
    );
  });
};
const pane = () => document.querySelector('[data-slot="desktop-pane"]');
const paneName = () => pane()?.getAttribute("aria-label") ?? null;
/** The cellar of each bottle Which one? put in. */
const added: string[] = [];
const batches = batchServer({
  put: (_id, _item, cellarId) => added.push(cellarId),
  take: (ids) => ids,
});
const current = () =>
  document
    .querySelector('[data-slot="draft-row"][aria-current="true"]')
    ?.querySelector(".t-body")?.textContent ?? null;
const ROW = '[data-slot="draft-row"]';
const rowNamed = (title: string) =>
  [...document.querySelectorAll('[data-slot="draft-row"]')].find((b) =>
    b.textContent?.includes(title),
  );
/** The draft writes and the bottle writes. */
const writes = () =>
  sent.filter((s) =>
    /^((Save|Confirm|Discard)NeedsDetailsDraft|AddBottles|ResolveOnboardingCandidate)$/.test(
      s.operationName,
    ),
  );
const typeInto = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const screen = (
  drafts = DRAFTS,
  cellar: { id: string; name: string } | null = null,
) => (
  <NeedsDetailsScreen
    cellar={cellar}
    cellars={[
      { id: "c-home", name: "Home Cellar" },
      { id: "c-lake", name: "Lake House" },
    ]}
    count={drafts.length}
    drafts={drafts as unknown as typeof DRAFTS}
    endCursor={null}
    failed={false}
  />
);

beforeEach(() => {
  resetLayers();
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

describe("To finish on desktop: two panes (DSA-48)", () => {
  test("the first row is selected and the pane shows its Which one?", async () => {
    await render(screen());
    await flush(5);
    assert.equal(current(), "Hillside Garnacha");
    assert.equal(paneName(), "Which one? Hillside Garnacha");
    assert.match(pane()?.textContent ?? "", /First look-alike/);
    // No sheet opens over the list on desktop.
    assert.equal(document.querySelector('[data-slot="finish-one"]'), null);
    assert.deepEqual(writes(), []);
  });

  test("R-625: back from Finish later on its form, the pane has the next draft", async () => {
    const shown = (mode: "visible" | "hidden") =>
      render(<React.Activity mode={mode}>{screen()}</React.Activity>);
    await shown("visible");
    await flush(5);
    const [first, next] = [...document.querySelectorAll(ROW)].map(
      (row) => row.querySelector(".t-body")?.textContent,
    );
    assert.equal(current(), first);
    await shown("hidden");
    await shown("visible");
    await flush(5);
    assert.equal(current(), first, "closed any other way, it is still up");
    await shown("hidden");
    leaveForLater(DRAFTS[0]?.id ?? "");
    await shown("visible");
    await flush(5);
    assert.equal(current(), next);
    assert.deepEqual(writes(), []);
  });

  test("every row carries its verb, outlined; a failed one says Replace photo", async () => {
    await render(screen());
    const verbs = [
      ...document.querySelectorAll('[data-slot="draft-verb"]'),
    ].map((b) => b.textContent);
    assert.deepEqual(verbs, ["Finish", "Finish", "Add new", "Replace photo"]);
  });

  test("J and K move the selection and the pane; nothing is written", async () => {
    await render(screen());
    await flush(5);
    await press("j");
    assert.equal(current(), "Harbour Pale");
    assert.equal(paneName(), "Harbour Pale");
    await press("j");
    assert.equal(paneName(), "Quayside Stout");
    await press("k");
    assert.equal(current(), "Harbour Pale");
    const row = rowNamed("Harbour Pale")?.closest("li");
    assert.equal(row?.getAttribute("data-selected"), "keyboard");
    assert.deepEqual(writes(), []);
  });

  test("Escape closes the pane, then clears the selection; nothing is written", async () => {
    await render(screen());
    await flush(5);
    await press("Escape");
    assert.equal(pane(), null);
    assert.equal(current(), "Hillside Garnacha");
    await press("Escape");
    assert.equal(current(), null);
    assert.deepEqual(writes(), []);
  });

  test("a click selects the row (the ink ring) and the pane follows", async () => {
    await render(screen());
    await flush(5);
    await click(rowNamed("Quayside Stout"));
    assert.equal(current(), "Quayside Stout");
    assert.equal(
      rowNamed("Quayside Stout")?.closest("li")?.getAttribute("data-selected"),
      "pointer",
    );
    assert.equal(paneName(), "Quayside Stout");
    assert.deepEqual(writes(), []);
  });
});

describe("C-add-5 (F-34): the keys open, they never file", () => {
  test("Enter on an Add new row takes focus into the pane and files nothing; O does nothing", async () => {
    await render(screen());
    await flush(5);
    await press("j");
    await press("j");
    assert.equal(current(), "Quayside Stout");
    await press("Enter");
    await flush(20);
    assert.equal(paneName(), "Quayside Stout");
    assert.ok(
      pane()
        ?.querySelector('[data-slot="to-finish-body"]')
        ?.contains(document.activeElement),
      "focus is in the pane's body, not its head",
    );
    await press("Enter");
    await press("o");
    await flush(20);
    assert.deepEqual(writes(), []);
    assert.deepEqual(toasts, []);
    assert.deepEqual(pushed, []);
    assert.equal(current(), "Quayside Stout");
  });

  test("DESK-20: Enter with focus on the row, where J leaves it, goes into the pane", async () => {
    await render(screen());
    await flush(5);
    await press("j");
    await press("j");
    const row = rowNamed("Quayside Stout");
    row?.focus();
    // The browser's own Enter on a focused button: a click with no pointer.
    await act(async () => {
      row?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    });
    await flush(20);
    assert.ok(
      pane()
        ?.querySelector('[data-slot="to-finish-body"]')
        ?.contains(document.activeElement),
    );
    assert.deepEqual(writes(), []);
  });

  test("the keys dialog lists the board's On To finish group, not MC-sel's", async () => {
    let groups: readonly {
      title: string;
      rows: readonly { keys: string; does: string }[];
    }[] = [];
    function Groups() {
      groups = usePageKeyGroups();
      return null;
    }
    await render(
      <>
        {screen()}
        <Groups />
      </>,
    );
    await flush(5);
    assert.equal(groups.includes(LIST_SELECTION_KEYS), false);
    const own = groups.find((group) => group.title === "On To finish");
    assert.ok(own, "On To finish is listed");
    assert.deepEqual(
      own.rows.map((row) => row.keys),
      ["J K", "Enter", "1–6", "⌘ Enter"],
    );
  });
});

describe("FR-8 (F-36): the pane's slim head", () => {
  test("no photo head and no glass discs: the title and an outlined Close", async () => {
    await render(screen());
    await flush(5);
    const head = pane()?.querySelector('[data-slot="pane-head"]');
    assert.ok(head, "the slim head is drawn");
    assert.match(head.textContent ?? "", /Which one\? Hillside Garnacha/);
    assert.equal(pane()?.querySelector('[data-slot="glass-disc"]'), null);
    await click(head.querySelector('button[aria-label="Close"]'));
    assert.equal(pane(), null);
    assert.equal(current(), "Hillside Garnacha");
    assert.deepEqual(writes(), []);
  });
});

describe("F-204 (V2-fid-17): one pane layout for draft and kind", () => {
  /** The pane's content column fills under the head, so a short body
   *  leaves the commit bar at the pane's foot (layout: class-level). */
  const fills = () => {
    const cls = pane()?.className ?? "";
    for (const part of [
      "[&>div:last-child]:flex-1",
      "[&>div:last-child]:min-h-0",
    ]) {
      assert.ok(cls.includes(part), `the content column lacks ${part}`);
    }
    const body = pane()?.querySelector('[data-slot="to-finish-body"]');
    const foot = pane()?.querySelector('[data-slot="to-finish-foot"]');
    assert.ok(body && foot, "a scrolling body and a pinned foot");
    assert.equal(body.nextElementSibling, foot, "the foot follows the body");
  };

  test("draft: the commit is pinned at the foot; Back label and More fields sit under the name; Delete draft stays", async () => {
    await render(screen());
    await flush(5);
    await click(rowNamed("Quayside Stout"));
    fills();
    const foot = pane()?.querySelector('[data-slot="to-finish-foot"]');
    assert.match(foot?.textContent ?? "", /Add a bottle/);
    const name = pane()?.querySelector("input");
    const links = pane()?.querySelector('[data-slot="to-finish-links"]');
    assert.ok(name && links);
    assert.equal(
      links.previousElementSibling?.contains(name),
      true,
      "the links come right after the name",
    );
    assert.deepEqual(
      [...links.querySelectorAll("a")].map((a) => a.textContent),
      ["Back label", "More fields"],
    );
    assert.ok(button("Delete draft"), "A150 keeps Delete draft");
  });

  test("CAPTURE-13, V1-30: the pane shows its count and its cellar; both can change, onto this draft", async () => {
    await render(
      screen(
        DRAFTS.map((d) => (d.id === DRAFT_ID ? { ...d, quantity: 3 } : d)),
      ),
    );
    await flush(5);
    await click(rowNamed("Quayside Stout"));
    assert.ok(button("Add 3 bottles"));
    const count = pane()?.querySelector<HTMLInputElement>(
      'input[type="number"]',
    );
    assert.ok(count);
    assert.equal(count.value, "3");
    await typeInto(count, "4");
    assert.ok(button("Add 4 bottles"));
    await click(
      pane()?.querySelector('[aria-label="Add to Lake House, change"]'),
    );
    await click(
      [...document.querySelectorAll('[role="option"]')].find((o) =>
        /Home Cellar/.test(o.textContent ?? ""),
      ),
    );
    await flush(700);
    const inputs = writes().map(
      (w) =>
        w.variables.input as {
          onboardingId: string;
          cellarId: string;
          quantity: number;
        },
    );
    assert.deepEqual(
      inputs.map((i) => [i.onboardingId, i.cellarId, i.quantity]),
      [[DRAFT_ID, "c-home", 4]],
      "one write carries both; no count saved behind it moves it back",
    );
  });

  test("R-109: with one cellar, Don't add to a cellar can be picked", async () => {
    await render(
      <NeedsDetailsScreen
        cellar={null}
        cellars={[{ id: "c-lake", name: "Lake House" }]}
        count={1}
        drafts={
          DRAFTS.filter((d) => d.id === DRAFT_ID) as unknown as typeof DRAFTS
        }
        endCursor={null}
        failed={false}
      />,
    );
    await flush(5);
    await click(pane()?.querySelector('[data-slot="draft-into"]'));
    await click(
      [...document.querySelectorAll('[role="option"]')].find((o) =>
        /Don’t add to a cellar/.test(o.textContent ?? ""),
      ),
    );
    await flush(20);
    assert.equal(
      (writes()[0]?.variables.input as { cellarId: unknown } | undefined)
        ?.cellarId,
      null,
    );
    assert.equal(
      pane()?.querySelector('[data-slot="draft-into"]')?.textContent,
      "Not going in a cellar",
    );
    assert.doesNotMatch(pane()?.textContent ?? "", /Bottles/);
    await click(button("Add to catalog"));
    await flush(20);
    assert.equal(
      (writes()[1]?.variables.input as { cellarId: unknown } | undefined)
        ?.cellarId,
      null,
      "asked once",
    );
  });

  test("R-100: with no cellar left to add to, the pane still offers none", async () => {
    await render(
      <NeedsDetailsScreen
        cellar={null}
        cellars={[]}
        count={1}
        drafts={
          DRAFTS.filter((d) => d.id === DRAFT_ID).map((d) => ({
            ...d,
            cellarId: null,
          })) as unknown as typeof DRAFTS
        }
        endCursor={null}
        failed={false}
      />,
    );
    await flush(5);
    await click(pane()?.querySelector('[data-slot="draft-into"]'));
    assert.deepEqual(
      [...document.querySelectorAll('[role="option"]')].map(
        (o) => o.textContent,
      ),
      ["Don’t add to a cellarJust the catalog"],
    );
  });

  test("R-103, R-104: a spirit with no type says so, on its own pane only", async () => {
    const spirit = DRAFTS.map((d) =>
      d.id === DRAFT_ID ? { ...d, itemType: "SPIRIT" as const } : d,
    ) as unknown as typeof DRAFTS;
    await render(screen(spirit));
    await flush(5);
    await click(rowNamed("Quayside Stout"));
    await click(button("Add a bottle"));
    const alert = () => pane()?.querySelector('[role="alert"]')?.textContent;
    assert.equal(alert(), "Pick a type in More fields.");
    assert.deepEqual(writes(), []);
    await press("k");
    assert.notEqual(current(), "Quayside Stout");
    assert.equal(alert(), undefined);
  });

  test("R-108: the row and the pane say the kind, once it is known", async () => {
    await render(screen());
    await flush(5);
    await click(rowNamed("Quayside Stout"));
    assert.match(rowNamed("Quayside Stout")?.textContent ?? "", /Beer/);
    assert.match(pane()?.textContent ?? "", /Beer/);
    assert.doesNotMatch(rowNamed("Harbour Pale")?.textContent ?? "", /Beer/);
  });

  test("kind: the same pinned foot", async () => {
    await render(screen());
    await flush(5);
    await click(rowNamed("Harbour Pale"));
    fills();
  });
});

describe("to-finish-kind: Add waits on the kind", () => {
  test("Add an item is blocked with its reason, and sends nothing, clicked or on ⌘ Enter", async () => {
    await render(screen());
    await flush(5);
    await click(rowNamed("Harbour Pale"));
    const add = button("Add an item");
    assert.equal(add?.getAttribute("aria-disabled"), "true");
    assert.match(pane()?.textContent ?? "", /Pick a kind first/);
    await click(add);
    await commandEnter();
    await flush(5);
    assert.deepEqual(writes(), []);
  });

  test("a kind on its key is saved onto the selected draft's own id, with the name typed", async () => {
    await render(screen());
    await flush(5);
    await click(rowNamed("Harbour Pale"));
    const name = pane()?.querySelector("input") as HTMLInputElement;
    await typeInto(name, "Harbour Pale Ale");
    await press("2");
    await flush(5);
    const saves = writes();
    assert.equal(saves.length, 1);
    assert.equal(saves[0]?.operationName, "SaveNeedsDetailsDraft");
    const input = saves[0]?.variables.input as Record<string, unknown>;
    assert.equal(input.onboardingId, KIND_ID);
    assert.equal(input.itemType, "WINE");
    // WM-5: its cellar isn't named, so it stays.
    assert.equal("cellarId" in input, false);
    assert.equal((input.fields as { name?: string }).name, "Harbour Pale Ale");
    // The pane redraws as that kind; no sheet opens over it.
    assert.match(paneName() ?? "", /^Harbour Pale Ale|New wine/);
    assert.equal(document.querySelector('[data-slot="finish-one"]'), null);
  });

  test("a kind the server refuses (not yours) leaves the row asking", async () => {
    saveAnswer = "not-found";
    await render(screen());
    await flush(5);
    await click(rowNamed("Harbour Pale"));
    await click(button("Beer"));
    await flush(5);
    assert.equal(paneName(), "Harbour Pale");
    assert.ok(toasts.some((t) => t.tone === "error"));
  });
});

describe("to-finish-draft: Add a bottle", () => {
  test("files at once: confirms the draft's own id with the name checked, and the pane moves on", async () => {
    await render(screen(DRAFTS, { id: "c-home", name: "Home Cellar" }));
    await flush(5);
    await click(rowNamed("Quayside Stout"));
    assert.match(pane()?.textContent ?? "", /Check this/);
    const name = pane()?.querySelector("input") as HTMLInputElement;
    await typeInto(name, "Quayside Oyster Stout");
    await click(button("Add a bottle"));
    assert.equal(rowNamed("Quayside Stout"), undefined);
    await flush(5);
    // The next row is shown.
    assert.equal(current(), "Too blurry to read");
    await flush(5);
    const confirms = writes();
    assert.equal(confirms.length, 1);
    assert.equal(confirms[0]?.operationName, "ConfirmNeedsDetailsDraft");
    assert.equal(confirms[0]?.variables.onboardingId, DRAFT_ID);
    const input = confirms[0]?.variables.input as { name: string };
    assert.equal(input.name, "Quayside Oyster Stout");
    // The list's scope cellar is never sent: a draft lands in its own.
    assert.ok(!JSON.stringify(confirms[0]?.variables).includes("c-home"));
  });

  test("F-37: Suggest details asks about the draft's own onboarding id; a tapped chip lands with Add, nothing before", async () => {
    await render(screen());
    await flush(5);
    await click(rowNamed("Quayside Stout"));
    await click(button("Suggest details"));
    await flush(10);
    const asked = sent.filter(
      (s) => s.operationName === "SuggestNewItemDetails",
    );
    assert.equal(asked.length, 1);
    assert.equal(asked[0]?.variables.draftId, DRAFT_ID);
    assert.equal(asked[0]?.variables.type, "BEER");
    assert.equal(
      (asked[0]?.variables.input as { name?: string } | undefined)?.name,
      "Quayside Stout",
    );
    const chip = [
      ...(pane()?.querySelectorAll<HTMLButtonElement>(
        '[data-slot="suggested-chip"]',
      ) ?? []),
    ].find((b) => b.textContent?.includes("Ireland"));
    assert.ok(chip, "a Suggested chip for the country");
    assert.equal(chip.getAttribute("aria-pressed"), "false");
    assert.deepEqual(writes(), []);
    await click(chip);
    assert.equal(chip.getAttribute("aria-pressed"), "true");
    assert.deepEqual(writes(), []);
    await click(button("Add a bottle"));
    await act(async () => toasts.at(-1)?.onAutoClose?.());
    await flush(5);
    const confirms = writes();
    assert.equal(confirms.length, 1);
    const input = confirms[0]?.variables.input as {
      country?: string;
      attributes?: Record<string, unknown>;
    };
    assert.equal(input.country, "IRELAND");
    // The style chip was not tapped, so it is not written.
    assert.notEqual(input.attributes?.style, "Dry stout");
  });

  test("⌘ Enter is the pane's Add; with the name cleared it is refused and sends nothing", async () => {
    await render(screen());
    await flush(5);
    await click(rowNamed("Quayside Stout"));
    const name = pane()?.querySelector("input") as HTMLInputElement;
    await typeInto(name, "  ");
    await commandEnter();
    await click(button("Add a bottle"));
    await flush(5);
    assert.ok(rowNamed("New beer"), "still listed, with no name now");
    assert.deepEqual(writes(), []);
    assert.deepEqual(toasts, []);
  });
});

describe("the pane's name box", () => {
  const box = (id: string) =>
    pane()?.querySelector<HTMLInputElement>(`#to-finish-name-${id}`);
  const renamed = (name: string, updatedAt = "2026-12-07T10:00:00Z") =>
    DRAFTS.map((d) =>
      d.id === DRAFT_ID
        ? { ...d, displayName: name, draftFields: { name }, updatedAt }
        : d,
    ) as unknown as typeof DRAFTS;
  const open = async () => {
    await render(screen());
    await flush(5);
    await click(rowNamed("Quayside Stout"));
  };
  const nameOf = (write: Sent | undefined) =>
    (write?.variables.input as { name?: string } | undefined)?.name;

  test("n-drafts-client-1: a name given somewhere else shows, and Add leaves it to the draft (VM-2)", async () => {
    await open();
    await render(screen(renamed("Quayside Porter")));
    assert.equal(box(DRAFT_ID)?.value, "Quayside Porter");
    await click(button("Add a bottle"));
    await flush(5);
    assert.equal(writes()[0]?.operationName, "ConfirmNeedsDetailsDraft");
    assert.equal(nameOf(writes()[0]), undefined);
  });

  test("VM-2: a rename this page hasn't seen isn't written over; one typed here is sent", async () => {
    await open();
    await click(button("Add a bottle"));
    await flush(5);
    const input = writes()[0]?.variables.input as { confirmedFields: string[] };
    assert.equal(nameOf(writes()[0]), undefined);
    assert.deepEqual(input.confirmedFields, ["name"], "still its answer");
    await act(async () => root.unmount());
    root = createRoot(container);
    sent.length = 0;
    await open();
    await typeInto(box(DRAFT_ID) as HTMLInputElement, "Quayside Porter");
    await click(button("Add a bottle"));
    await flush(5);
    assert.equal(
      nameOf(
        writes().find((s) => s.operationName === "ConfirmNeedsDetailsDraft"),
      ),
      "Quayside Porter",
    );
  });

  test("VI-2: a typed name is saved once it settles, on the draft's own id", async () => {
    await open();
    const typing = box(DRAFT_ID) as HTMLInputElement;
    await typeInto(typing, "Quayside Oyster ");
    assert.equal(typing.value, "Quayside Oyster ", "its last space stays");
    await typeInto(typing, "Quayside Oyster Stout");
    assert.ok(rowNamed("Quayside Oyster Stout"), "the row says it at once");
    await flush(700);
    const saves = writes();
    assert.deepEqual(
      saves.map((s) => s.operationName),
      ["SaveNeedsDetailsDraft"],
    );
    const input = saves[0]?.variables.input as {
      onboardingId: string;
      fields: { name: string };
      confirmedFields: string[];
    };
    assert.deepEqual(
      [input.onboardingId, input.fields, input.confirmedFields],
      // R-347: it may be half typed, so it isn't confirmed yet.
      [DRAFT_ID, { name: "Quayside Oyster Stout", noneOfThese: false }, []],
    );
    // WM-5: the count and the cellar weren't changed here.
    assert.equal("cellarId" in input || "quantity" in input, false);
    assert.equal(box(DRAFT_ID)?.value, "Quayside Oyster Stout");
  });

  test("a name being typed stands over a fresh read, with a count beside it", async () => {
    await open();
    await typeInto(box(DRAFT_ID) as HTMLInputElement, "Mine");
    await render(screen(renamed("Theirs")));
    assert.equal(box(DRAFT_ID)?.value, "Mine");
    await flush(700);
    const input = writes()[0]?.variables.input as {
      fields: { name: string };
    };
    assert.equal(input.fields.name, "Mine");
  });

  test("a name the server refuses (not yours) is said, and saved nowhere else", async () => {
    saveAnswer = "not-found";
    await open();
    await typeInto(box(DRAFT_ID) as HTMLInputElement, "Not mine");
    await flush(700);
    assert.equal(writes().length, 1);
    assert.equal(
      toasts.at(-1)?.message,
      "The name isn’t saved. Change it again.",
    );
  });

  test("the kind ask's name is kept the same way", async () => {
    await render(screen());
    await flush(5);
    await click(rowNamed("Harbour Pale"));
    await typeInto(box(KIND_ID) as HTMLInputElement, "Harbour Bitter");
    await flush(700);
    const input = writes()[0]?.variables.input as {
      onboardingId: string;
      itemType?: string;
    };
    assert.deepEqual(
      [input.onboardingId, input.itemType],
      [KIND_ID, undefined],
    );
  });
});

describe("R-421: a double tap", () => {
  const tap = (name: string) =>
    act(async () => {
      const found = button(name);
      assert.ok(found, `no ${name}`);
      found.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          detail: 1,
          clientX: 900,
          clientY: 700,
        }),
      );
    });

  test("on the pane's delete takes one draft, not the next one too", async () => {
    await render(screen());
    await flush(5);
    await click(rowNamed("Harbour Pale"));
    const first = current();
    await tap("Delete draft");
    await flush(5);
    const next = current();
    assert.notEqual(next, first);
    await tap("Delete draft");
    await flush(5);
    assert.equal(current(), next);
  });
});

describe("Which one? in the pane", () => {
  test("1 adds the first look-alike into the draft's own cellar, not the list's scope; the row leaves", async () => {
    added.length = 0;
    await render(screen(DRAFTS, { id: "c-home", name: "Home Cellar" }));
    await flush(5);
    await press("1");
    await flush(10);
    const adds = writes().filter((s) => s.operationName === "AddBottles");
    assert.equal(adds.length, 1);
    assert.deepEqual(added, ["c-lake"]);
    const resolves = writes().filter(
      (s) => s.operationName === "ResolveOnboardingCandidate",
    );
    assert.deepEqual(
      resolves.map((s) => [s.variables.onboardingId, s.variables.itemId]),
      [[WHICH_ID, "cand-1"]],
    );
    assert.equal(rowNamed("Hillside Garnacha"), undefined);
    assert.equal(current(), "Harbour Pale");
    assert.ok(toasts.some((t) => t.message === "Added First look-alike"));
  });

  test("None of these keeps the row, as a draft to finish, and adds no bottle", async () => {
    await render(screen());
    await flush(5);
    await click(button("None of these"));
    await flush(10);
    assert.equal(
      writes().filter((s) => s.operationName === "AddBottles").length,
      0,
    );
    assert.ok(rowNamed("Hillside Garnacha"));
    assert.equal(pushed.length, 0);
    assert.doesNotMatch(paneName() ?? "", /^Which one\?/);
  });

  test("R-101: None of these fills in the name that was read", async () => {
    const unnamed = DRAFTS.map((d) =>
      d.id === WHICH_ID ? { ...d, draftFields: null } : d,
    ) as unknown as typeof DRAFTS;
    for (const kept of [true, false]) {
      leftDraft = kept
        ? {
            __typename: "ItemOnboarding",
            ...base,
            id: WHICH_ID,
            itemType: "WINE",
            status: "NEEDS_DETAILS",
            cellarId: "c-lake",
            displayName: "Hillside Garnacha",
            draftFields: { name: "Hillside Garnacha" },
            confirmedFields: [],
            imageId: "f-which",
            frontLabelImageId: "f-which",
            toFinishReason: "UNFINISHED",
            readFailure: null,
            quantity: 1,
          }
        : null;
      await act(async () => root.unmount());
      root = createRoot(container);
      await render(screen(unnamed));
      await flush(5);
      await click(button("None of these"));
      await flush(20);
      assert.equal(
        pane()?.querySelector<HTMLInputElement>(`#to-finish-name-${WHICH_ID}`)
          ?.value,
        "Hillside Garnacha",
        kept ? "as the server kept it" : "as it was read, unread since",
      );
    }
    leftDraft = null;
  });
});

describe("Delete draft in the pane (F-65)", () => {
  test("takes the row now and discards only the selected draft, at once (F-7)", async () => {
    await render(screen());
    await flush(5);
    // Which one? is answered, not deleted.
    assert.equal(button("Delete draft"), undefined);
    await click(rowNamed("Harbour Pale"));
    await click(button("Delete draft"));
    assert.equal(rowNamed("Harbour Pale"), undefined);
    await flush(5);
    assert.deepEqual(
      writes().map((s) => [s.operationName, s.variables.onboardingId]),
      [["DiscardNeedsDetailsDraft", KIND_ID]],
    );
  });
});

describe("a failed read", () => {
  test("Replace photo goes to the camera replacing this draft, and writes nothing", async () => {
    await render(screen());
    await click(button("Replace photo, too blurry to read"));
    assert.deepEqual(pushed, [`/add?cellar=c-home&replaces=${FAILED_ID}`]);
    assert.deepEqual(writes(), []);
  });
});

describe("to-finish-empty (DSA-50)", () => {
  test("Nothing to finish and an outlined Add an item, with no line under it", async () => {
    await render(screen([]));
    const text = document.body.textContent ?? "";
    assert.match(text, /Nothing to finish/);
    assert.doesNotMatch(text, /Everything you added has landed/);
    const add = [...document.querySelectorAll("a")].find(
      (a) => a.textContent?.trim() === "Add an item",
    );
    assert.ok(add);
    assert.equal(add.querySelector("svg"), null);
    assert.match(add.className, /border/);
    assert.equal(pane(), null);
  });
});

describe("to-finish failed pane names why the read failed (F-79)", () => {
  test("a failure with no saved reason blames no photo", async () => {
    const unknown = DRAFTS.map((d) =>
      d.id === FAILED_ID ? { ...d, readFailure: null } : d,
    );
    await render(screen(unknown));
    await flush(5);
    await click(rowNamed("Couldn't read the label"));
    await flush(5);
    assert.equal(paneName(), "Couldn't read the label");
  });

  test("CAPTURE-11: a photo the reader never got to waits, and Try again reads that photo", async () => {
    const waiting = DRAFTS.map((d) =>
      d.id === FAILED_ID ? { ...d, readFailure: "READER" as const } : d,
    );
    await render(screen(waiting));
    await flush(5);
    const row = rowNamed("Photo not read yet");
    assert.match(row?.textContent ?? "", /Waiting/);
    await click(row);
    await flush(5);
    assert.doesNotMatch(pane()?.textContent ?? "", /couldn't be read|Replace/);
    await click(
      [...(pane()?.querySelectorAll("button") ?? [])].find(
        (b) => b.textContent?.trim() === "Try again",
      ),
    );
    const failedDraft = waiting.find((d) => d.id === FAILED_ID);
    const to = new URL(pushed.at(-1) ?? "", "http://x");
    assert.equal(to.pathname, "/add");
    assert.equal(to.searchParams.get("retry"), failedDraft?.imageId);
    assert.equal(to.searchParams.get("cellar"), failedDraft?.cellarId ?? null);
  });

  test("a photo with nothing to read is too blurry", async () => {
    await render(screen());
    await flush(5);
    await click(rowNamed("Too blurry to read"));
    await flush(5);
    assert.equal(paneName(), "Too blurry to read");
  });
});
