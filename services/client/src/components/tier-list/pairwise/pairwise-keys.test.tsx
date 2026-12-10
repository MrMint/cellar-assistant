/**
 * DSB-77 (Lists-desktop `add-pair`) in a DOM, over a stubbed `fetch`: the
 * pair dialog's keys answer the question (Left the new one, Right the one
 * on the list, = About the same, S Skip), and nothing else does: not a key
 * typed in a field, not one with a modifier, not one another layer took,
 * not any key where the keys are off (the phone sheet). `PairwiseDialog`
 * places several picks in turn, each its own add to the list it was given.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/tier-lists/tl-1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = ((query: string) => ({
  matches: query.includes("min-width"),
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
  }),
  usePathname: () => "/tier-lists/tl-1",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/lib/feedback", () => ({ feedback: () => {} }));

/** The board: four in Very good (band 4). */
const BOARD = ["Eagle Rare", "Weller", "Buffalo Trace", "Old Forester"];
const node = (name: string, position: number) => ({
  __typename: "TierListItem",
  id: `row-${position}`,
  tierListId: "tl-1",
  band: 4,
  position,
  notes: null,
  entryType: "SPIRIT",
  createdAt: null,
  updatedAt: null,
  ownerReview: null,
  place: null,
  item: {
    __typename: "Spirit",
    id: `s-${position}`,
    type: "SPIRIT",
    name,
    myReview: null,
  },
});

type Sent = { operationName: string; variables: Record<string, unknown> };
let sent: Sent[] = [];
const json = (data: unknown) =>
  new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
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
    | { band?: number; position?: number; entry?: { id: string } }
    | undefined;
  if (operationName === "GetTierList") {
    return json({
      tierList: {
        __typename: "TierList",
        id: "tl-1",
        items: {
          __typename: "TierListItemConnection",
          totalCount: BOARD.length,
          pageInfo: { hasNextPage: false, endCursor: null },
          edges: BOARD.map((name, i) => ({
            __typename: "TierListItemEdge",
            cursor: String(i),
            node: node(name, i),
          })),
        },
      },
    });
  }
  if (operationName === "AddItemToTierList") {
    return json({
      addTierListItem: {
        __typename: "TierListItem",
        id: `new-${input?.entry?.id}`,
        band: input?.band,
        position: input?.position,
        entryType: "SPIRIT",
        tierList: {
          __typename: "TierList",
          id: "tl-1",
          editHistory: {
            __typename: "TierListEditHistory",
            undo: {
              __typename: "TierListEdit",
              seq: 7,
              kind: "ADD",
              entryId: input?.entry?.id,
            },
          },
        },
      },
    });
  }
  return json({});
}) as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { PairwisePlacement } = await import("./PairwisePlacement");
const { PairwiseDialog } = await import("../desktop/PairwiseDialog");

import type { ReactNode } from "react";

const client = () =>
  new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    requestPolicy: "network-only",
  });

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  sent = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = () => new Promise((r) => setTimeout(r, 10));
const render = async (node: ReactNode) => {
  await act(async () => {
    root.render(<Provider value={client()}>{node}</Provider>);
    await settle();
  });
  await act(settle);
};
const press = async (
  key: string,
  init: KeyboardEventInit = {},
  target: EventTarget = document.body,
) => {
  await act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
    await settle();
  });
  await act(settle);
};
const blanton = {
  id: "s-new",
  entityType: "spirit" as const,
  name: "Blanton's",
  subtitle: "",
  myScore: 4,
};
const adds = () => sent.filter((s) => s.operationName === "AddItemToTierList");
const step = () =>
  document.querySelector("#pairwise-step")?.textContent ?? "(no question)";

describe("PairwisePlacement keys (add-pair)", () => {
  test("the cards and buttons name their keys; Left and Right answer", async () => {
    await render(
      <PairwisePlacement
        tierListId="tl-1"
        candidate={blanton}
        onDone={() => {}}
        keys
      />,
    );
    const cards = Array.from(
      document.querySelectorAll('[data-slot="pairwise-choice"]'),
    );
    assert.deepEqual(
      cards.map((c) => c.getAttribute("aria-keyshortcuts")),
      ["ArrowLeft", "ArrowRight"],
    );
    const before = step();
    await press("ArrowLeft");
    assert.notEqual(step(), before, "Left answered the first question");
    // Answer Right until it lands: one add, to this list.
    for (let i = 0; i < 4 && adds().length === 0; i++)
      await press("ArrowRight");
    assert.equal(adds().length, 1);
    const input = adds()[0]?.variables.input as {
      tierListId?: string;
      entry?: { id: string };
    };
    assert.equal(input.entry?.id, "s-new");
    assert.ok(JSON.stringify(adds()[0]?.variables).includes("tl-1"));
  });

  test("S skips to the end of the band: one add", async () => {
    await render(
      <PairwisePlacement
        tierListId="tl-1"
        candidate={blanton}
        onDone={() => {}}
        keys
      />,
    );
    await press("s");
    assert.equal(adds().length, 1);
  });

  test("no answer from a field, a modifier, a key another layer took, or keys off", async () => {
    await render(
      <>
        <input aria-label="elsewhere" />
        <PairwisePlacement
          tierListId="tl-1"
          candidate={blanton}
          onDone={() => {}}
          keys
        />
      </>,
    );
    const before = step();
    const field = document.querySelector("input") as HTMLInputElement;
    await press("s", {}, field);
    await press("ArrowLeft", {}, field);
    await press("s", { metaKey: true });
    await press("ArrowLeft", { altKey: true });
    const taken = new KeyboardEvent("keydown", {
      key: "s",
      bubbles: true,
      cancelable: true,
    });
    taken.preventDefault();
    await act(async () => {
      document.body.dispatchEvent(taken);
      await settle();
    });
    assert.equal(step(), before);
    assert.equal(adds().length, 0);

    await render(
      <PairwisePlacement
        tierListId="tl-1"
        candidate={blanton}
        onDone={() => {}}
      />,
    );
    await press("s");
    await press("ArrowLeft");
    assert.equal(adds().length, 0, "the phone sheet has no keys");
  });

  test("F-219: the dialog draws About the same and Skip side by side, Back to bands in the head, the step under it", async () => {
    await render(
      <PairwisePlacement
        tierListId="tl-1"
        candidate={blanton}
        onDone={() => {}}
        keys
      />,
    );
    const actions = document.querySelector('[data-slot="pair-actions"]');
    assert.ok(actions, "no action row");
    assert.ok(actions.className.includes("grid-cols-2"), actions.className);
    const buttons = Array.from(actions.querySelectorAll("button"));
    assert.deepEqual(
      buttons.map((b) => b.getAttribute("aria-keyshortcuts")),
      ["=", "S"],
    );
    assert.match(buttons[0]?.textContent ?? "", /^About the same/);
    assert.match(buttons[1]?.textContent ?? "", /^Skip/);
    const head = document.querySelector('[data-slot="pairwise-head"]');
    assert.ok(head, "no head");
    const back = head.querySelector('button[aria-label="Back to bands"]');
    assert.ok(back, "Back to bands is the head's chevron");
    assert.equal(
      head.querySelector("#pairwise-step"),
      null,
      "the step sits under the head, clear of Close",
    );
    assert.ok(document.querySelector("#pairwise-step"), "the step is drawn");
    assert.equal(
      Array.from(document.querySelectorAll("button")).filter((b) =>
        b.textContent?.includes("Back to bands"),
      ).length,
      0,
      "no third full-width button",
    );
  });

  test("F-219: the phone sheet keeps its three stacked buttons", async () => {
    await render(
      <PairwisePlacement
        tierListId="tl-1"
        candidate={blanton}
        onDone={() => {}}
      />,
    );
    assert.equal(document.querySelector('[data-slot="pair-actions"]'), null);
    const texts = Array.from(document.querySelectorAll("button")).map((b) =>
      b.textContent?.trim(),
    );
    assert.ok(texts.includes("About the same"));
    assert.ok(texts.some((t) => t?.startsWith("Skip, put it at the end of")));
    assert.ok(texts.includes("Back to bands"));
  });
});

describe("PairwiseDialog", () => {
  test("places each pick in turn on the list it was given, then closes", async () => {
    let closed = 0;
    await render(
      <PairwiseDialog
        open
        tierListId="tl-1"
        onClose={() => {
          closed += 1;
        }}
        candidates={[
          { ...blanton, id: "s-a", name: "Stagg" },
          { ...blanton, id: "s-b", name: "Booker's" },
        ]}
      />,
    );
    assert.ok(document.querySelector('[role="dialog"]'));
    assert.ok(document.body.textContent?.includes("Stagg · 1 of 2 spirits"));
    await press("S");
    const done = () =>
      Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent === "Done",
      ) as HTMLButtonElement;
    await act(async () => {
      done().click();
      await settle();
    });
    await act(settle);
    assert.ok(document.body.textContent?.includes("Booker's · 2 of 2 spirits"));
    await press("S");
    await act(async () => {
      done().click();
      await settle();
    });
    assert.deepEqual(
      adds().map(
        (a) => (a.variables.input as { entry?: { id: string } }).entry?.id,
      ),
      ["s-a", "s-b"],
    );
    assert.equal(closed, 1);
  });
});
