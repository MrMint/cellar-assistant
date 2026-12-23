/**
 * Add-desktop `add-run`, `bulk-drop` and `add-which`: the run as rendered —
 * the count, each row's accessible name and verb, Undo going to the batch's
 * own cellar, a stopped queue's Try again, and Done landing on the shelf
 * with `?landed=`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { batchServer } from "@/components/common/OnboardingWizard/batch-server.testing";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1/items/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const pushed: string[] = [];
/** Of those, the ones that took the page's place. */
const replaced: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => pushed.push(href),
    replace: (href: string) => {
      pushed.push(href);
      replaced.push(href);
    },
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/cellars/c1/items/add",
  useSearchParams: () => new URLSearchParams(),
}));
const toasts: { message: string; actionLabel?: string }[] = [];
/** The last toast's button. */
let toastTap: (() => void) | undefined;
mock.module("@/components/app/notify", () => ({
  notify: (
    message: string,
    options: { actionLabel?: string; undo?: () => void } = {},
  ) => {
    toastTap = options.undo;
    toasts.push({ message, actionLabel: options.actionLabel ?? "Undo" });
  },
}));

/** The bottle picked in Which one? goes in as a batch of one. */
const batches = batchServer({ put: () => {}, take: (ids) => ids });
/** R-621: what the server says of drafts finished away from the run. */
let elsewhere: Record<
  string,
  (v: Record<string, unknown>) => object | undefined
> = {};
const batchAnswer = (url: string, body?: string): object => {
  const search = new URL(url, "http://localhost").searchParams;
  const { query, variables } =
    body === undefined
      ? {
          query: search.get("query") ?? "",
          variables: JSON.parse(search.get("variables") ?? "{}"),
        }
      : JSON.parse(body);
  const name = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "";
  const over = elsewhere[name]?.(variables);
  if (over !== undefined) return over;
  return name in batches.answers
    ? (batches.answers[name as keyof typeof batches.answers](
        variables,
      ) as object)
    : {};
};

// `toFinishCount` answers 5: three waited before this run's two.
globalThis.fetch = (async (url: unknown, init?: { body?: string }) =>
  new Response(
    JSON.stringify({
      data: {
        toFinishCount: 5,
        myCellars: { __typename: "CellarConnection", edges: [] },
        confirmItemOnboarding: {
          __typename: "ConfirmedItemOnboarding",
          itemId: "i-new",
          itemType: "WINE",
          cellarItemId: "ci-new",
        },
        // Which one? (R-34): one look-alike, and its answers.
        itemOnboarding: {
          __typename: "ItemOnboarding",
          id: "ob-1",
          status: "COMPLETED",
          reopenCount: 0,
          cellarId: "c1",
          itemType: "SPIRIT",
          displayName: "Reposado",
          displayMaker: null,
          imageUrl: null,
          candidates: {
            edges: [
              {
                node: {
                  confidence: 0.9,
                  item: {
                    __typename: "Spirit",
                    id: "i-rep",
                    type: "SPIRIT",
                    name: "Corralejo Reposado",
                    vintage: null,
                    brands: { edges: [] },
                    myBottles: { edges: [] },
                  },
                },
              },
            ],
          },
        },
        resolveItemOnboardingCandidate: {
          __typename: "ItemOnboardingCandidateResolution",
        },
        ...batchAnswer(String(url), init?.body),
      },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  )) as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { CaptureRun } = await import("./CaptureRun");
const { emptyDefaults } =
  await import("@/components/common/OnboardingWizard/adapter");
const { createCaptureQueue } = await import("./captures");
const { UndoUnfinished } =
  await import("@/components/common/OnboardingWizard/undo-file");
type Outcome = import("./captures").CaptureOutcome;

const client = new Client({
  url: "http://localhost/graphql",
  exchanges: [fetchExchange],
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  pushed.length = 0;
  replaced.length = 0;
  toasts.length = 0;
  elsewhere = {};
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const photo = (name: string) => new File(["x"], name, { type: "image/jpeg" });

/** A run of six photos settled as the board draws them. */
const boardRun = async () => {
  const undos: { cellarId: string; batchId?: string }[] = [];
  const outcomes: Record<string, Outcome> = {
    "1.jpg": {
      kind: "which",
      onboardingId: "ob-1",
      itemType: "SPIRIT",
      name: "Tequila Corralejo",
    },
    "2.jpg": {
      kind: "failed",
      onboardingId: "ob-2",
      reason: "Too blurry to read",
    },
    "3.jpg": {
      kind: "added",
      onboardingId: "ob-3",
      itemId: "i-3",
      itemType: "WINE",
      name: "Norton Reserva Malbec",
      cellarItemId: "ci-3",
    },
    "4.jpg": {
      kind: "added",
      onboardingId: "ob-4",
      itemId: "i-4",
      itemType: "BEER",
      name: "Boon Geuze",
      cellarItemId: "ci-4",
    },
  };
  /** The two still being read, answered as new drinks. */
  const reading: (() => void)[] = [];
  const queue = createCaptureQueue("c1", {
    capture: (file, { onSent }) => {
      onSent?.();
      return file.name in outcomes
        ? Promise.resolve(outcomes[file.name] as Outcome)
        : new Promise((resolve) => {
            reading.push(() =>
              resolve({
                kind: "new",
                onboardingId: `ob-${file.name}`,
                itemType: "WINE",
              }),
            );
          });
    },
    undo: async (bottle) => {
      undos.push(bottle);
    },
  });
  queue.add(["1", "2", "3", "4", "5", "6"].map((n) => photo(`${n}.jpg`)));
  await act(async () => {
    root.render(
      <Provider value={client}>
        <CaptureRun queue={queue} cellarName="Home Cellar" />
      </Provider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return { queue, undos, reading };
};

const draw = async (
  queue: ReturnType<typeof createCaptureQueue>,
  onType?: () => void,
) => {
  await act(async () => {
    root.render(
      <Provider value={client}>
        <CaptureRun queue={queue} cellarName="Home Cellar" onType={onType} />
      </Provider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
};

const button = (name: string): HTMLButtonElement => {
  const found = Array.from(container.querySelectorAll("button")).find(
    (one) => (one.getAttribute("aria-label") ?? one.textContent) === name,
  );
  assert.ok(found, `no button "${name}"`);
  return found;
};

describe("CaptureRun", () => {
  test("draws the count, a row per photo and each row's verb", async () => {
    await boardRun();
    assert.match(
      container.textContent ?? "",
      /6 photos · 2 to finish · 2 reading · 2 added/,
    );
    const rows = Array.from(
      container.querySelectorAll('[aria-label="Photos"] > li'),
    ).map((li) => li.getAttribute("aria-label"));
    assert.deepEqual(rows, [
      "Tequila Corralejo, Which one?",
      "Too blurry to read, Failed",
      "Reading the label",
      "Reading the label",
      "Norton Reserva Malbec, Added",
      "Boon Geuze, Added",
    ]);
    button("Finish Tequila Corralejo");
    button("Replace photo, too blurry to read");
    button("Undo adding Norton Reserva Malbec");
    assert.match(container.textContent ?? "", /3 earlier to finish/);
  });

  test("Undo takes the bottle out of the run's cellar and says Undone", async () => {
    const { undos } = await boardRun();
    await act(async () => {
      button("Undo adding Norton Reserva Malbec").click();
    });
    assert.deepEqual(undos, [{ cellarId: "c1", cellarItemId: "ci-3" }]);
    assert.match(container.textContent ?? "", /Undone/);
  });

  test("H-165: Undo not sure: Try again on the toast finishes it", async () => {
    let asked = 0;
    const queue = createCaptureQueue("c1", {
      capture: async () => ({
        kind: "added",
        onboardingId: "ob-3",
        itemId: "i-3",
        itemType: "WINE",
        name: "Norton Reserva Malbec",
        cellarItemId: "ci-3",
      }),
      undo: async () => {
        asked += 1;
        if (asked === 1) throw new UndoUnfinished("Not sure it came back out.");
      },
    });
    queue.add([photo("3.jpg")]);
    await draw(queue);
    await act(async () => {
      button("Undo adding Norton Reserva Malbec").click();
    });
    assert.equal(toasts.at(-1)?.actionLabel, "Try again");
    await act(async () => toastTap?.());
    assert.equal(asked, 2);
    assert.match(container.textContent ?? "", /Undone/);
  });

  test("H-165: Done's Undo, two bottles, one not sure: Try again asks only for that one", async () => {
    const asked: string[] = [];
    const queue = createCaptureQueue("c1", {
      capture: async (file) => ({
        kind: "added",
        onboardingId: `ob-${file.name}`,
        itemId: "i-3",
        itemType: "WINE",
        name: "Norton Reserva Malbec",
        cellarItemId: file.name,
      }),
      undo: async ({ cellarItemId }) => {
        asked.push(cellarItemId);
        if (asked.length === 1) throw new UndoUnfinished("Not sure.");
      },
    });
    queue.add([photo("a"), photo("b")]);
    await draw(queue);
    await act(async () => button("Done").click());
    for (const _ of ["Undo", "Try again"]) {
      await act(async () => {
        toastTap?.();
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }
    assert.deepEqual(asked, ["a", "b", "a"]);
    assert.deepEqual(
      toasts.slice(-2).map((toast) => toast.actionLabel),
      ["Try again", "Undo"],
    );
    assert.equal(toasts.at(-1)?.message, "Taken back out");
  });

  test("Undo of an Add new sends its draft back, and says where it is", async () => {
    const undos: object[] = [];
    const queue = createCaptureQueue("c1", {
      capture: async () => ({
        kind: "new",
        onboardingId: "ob-9",
        itemType: "WINE",
        name: "Quay Red",
        defaults: {
          ...emptyDefaults(),
          values: { ...emptyDefaults().values, name: "Quay Red" },
        },
      }),
      undo: async (bottle) => {
        undos.push(bottle);
      },
    });
    queue.add([photo("9.jpg")]);
    await draw(queue);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
    await act(async () => {
      button("Add new, Quay Red").click();
      await settle();
    });
    await act(async () => {
      button("Undo adding Quay Red").click();
      await settle();
    });
    assert.deepEqual(undos, [
      { cellarId: "c1", cellarItemId: "ci-new", draftId: "ob-9" },
    ]);
    assert.match(container.textContent ?? "", /Undone, back in To finish/);
  });

  test("R-34: Undo of a bottle picked in Which one? sends its draft back", async () => {
    const { undos } = await boardRun();
    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
    await act(async () => {
      button("Finish Tequila Corralejo").click();
      await settle();
    });
    await act(async () => {
      button("Add, Corralejo Reposado").click();
      await settle();
    });
    await act(async () => {
      button("Undo adding Corralejo Reposado").click();
      await settle();
    });
    assert.equal(undos.length, 1);
    assert.partialDeepStrictEqual(undos[0], {
      cellarId: "c1",
      draftId: "ob-1",
      batchId: [...batches.batches.keys()].at(-1),
    });
    assert.match(container.textContent ?? "", /Undone, back in To finish/);
  });

  test("Done lands on the shelf with this run's bottles, and says what is kept once all are read", async () => {
    const { reading } = await boardRun();
    await act(async () => {
      button("Done").click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    assert.deepEqual(pushed, ["/cellars/c1/items?landed=ci-3,ci-4"]);
    assert.deepEqual(
      toasts.map(({ message }) => message),
      ["Reading the labels"],
    );
    await act(async () => {
      for (const answer of reading) answer();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    assert.deepEqual(toasts.slice(1), [
      { message: "4 kept in To finish", actionLabel: "View" },
    ]);
  });

  test("CAPTURE-9: Finish opens the draft in the kind that was read", async () => {
    const queue = createCaptureQueue("c1", {
      capture: async () => ({
        kind: "what",
        onboardingId: "ob-9",
        itemType: "SPIRIT",
        name: "Los Arcos Tequila",
      }),
      undo: async () => {},
    });
    queue.add([photo("a.jpg")]);
    await draw(queue);
    await act(async () => button("Finish Los Arcos Tequila").click());
    assert.deepEqual(pushed, ["/cellars/c1/items/add?draft=ob-9&type=SPIRIT"]);
  });

  /** A run whose reads all stop at the limit. */
  const limited = async (kept: boolean) => {
    const queue = createCaptureQueue("c1", {
      capture: async (file) => ({
        kind: "stop",
        title: "You've reached your limit for now",
        detail: "You can try again later.",
        onboardingId: `ob-${file.name}`,
        kept,
      }),
      undo: async () => {},
    });
    queue.add(["1", "2", "3", "4", "5", "6"].map((n) => photo(`${n}.jpg`)));
    let typed = 0;
    await draw(queue, () => {
      typed += 1;
    });
    await act(async () => button("Type it").click());
    assert.equal(typed, 1, "CAPTURE-25: a way to type it, beside the words");
  };
  const done = async () => {
    await act(async () => button("Done").click());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };

  test("CAPTURE-11: Done at the limit keeps every photo in To finish", async () => {
    await limited(true);
    await done();
    assert.deepEqual(toasts, [
      { message: "6 kept in To finish", actionLabel: "View" },
    ]);
  });

  test("CAPTURE-11: photos that can't be kept are said before leaving", async () => {
    await limited(false);
    await done();
    assert.deepEqual(pushed, []);
    assert.match(
      container.querySelector('[role="alert"]')?.textContent ?? "",
      /6 photos aren't sent yet\. Press Done again to leave without them/,
    );
    await done();
    assert.equal(pushed.length, 1);
    assert.equal(toasts[0]?.message, "6 photos not sent");
  });

  test("a stopped run says why and offers Try again", async () => {
    const queue = createCaptureQueue("c1", {
      capture: async () => ({
        kind: "stop",
        title: "You've used today's label reads",
        detail: "More tomorrow.",
      }),
      undo: async () => {},
    });
    queue.add([photo("a.jpg"), photo("b.jpg")]);
    await act(async () => {
      root.render(
        <Provider value={client}>
          <CaptureRun queue={queue} cellarName="Home Cellar" />
        </Provider>,
      );
    });
    const alert = container.querySelector('[role="alert"]');
    assert.match(alert?.textContent ?? "", /used today's label reads/);
    button("Try again");
    assert.match(container.textContent ?? "", /2 photos · 2 waiting/);
  });
});

describe("R-621: a row finished away from the run", () => {
  const DRAFT = "6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d01";
  // The count is said a moment after the rows change.
  const settle = (ms = 480) =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
    });
  /** The draft as the server has it, and the cellar its bottle is in. */
  const serverHas = (
    draft: Record<string, unknown>,
    cellarId: string | null = null,
  ) => {
    const reopenCount = Number(draft.reopenCount ?? 0);
    const bottle = draftBottleId(DRAFT, reopenCount, 0);
    const item = { __typename: "Wine", id: "i-9", type: "WINE", name: "Muga" };
    const cellars = (found: (v: Record<string, unknown>) => object) => ({
      myCellars: {
        __typename: "CellarConnection",
        edges:
          cellarId === null
            ? []
            : [{ node: { __typename: "Cellar", id: cellarId, ...found({}) } }],
      },
    });
    elsewhere = {
      DraftNow: () => ({
        itemOnboarding: {
          __typename: "ItemOnboarding",
          id: DRAFT,
          reopenCount,
          quantity: 1,
          updatedAt: "2030-01-01T00:00:00Z",
          ...draft,
        },
      }),
      MovedBottle: (v) =>
        cellars(() => ({
          item:
            v.bottleId === bottle
              ? { __typename: "CellarItem", id: bottle, item }
              : null,
        })),
      DraftBottles: (v) =>
        cellars(() =>
          Object.fromEntries(
            [0, 1, 2, 3, 4, 5].map((n) => [
              `bottle${n}`,
              v[`id${n}`] === bottle
                ? {
                    __typename: "CellarItem",
                    id: bottle,
                    createdAt: "2030-01-01T00:00:00Z",
                    item,
                  }
                : null,
            ]),
          ),
        ),
    };
    return bottle;
  };
  const undos: Record<string, unknown>[] = [];
  const oneRow = async () => {
    undos.length = 0;
    const queue = createCaptureQueue("c1", {
      capture: async () => ({
        kind: "what",
        onboardingId: DRAFT,
        itemType: "WINE",
        name: "Muga",
      }),
      undo: async (bottle) => void undos.push(bottle),
    });
    queue.add([photo("a.jpg")]);
    await draw(queue);
    await settle();
    return queue;
  };
  const shownAgain = async () => {
    await act(async () => void window.dispatchEvent(new Event("focus")));
    await settle();
  };
  const text = () => container.textContent ?? "";

  test("open still, it is to finish", async () => {
    serverHas({ status: "NEEDS_DETAILS" });
    await oneRow();
    assert.match(text(), /1 to finish/);
    assert.ok(button("Finish Muga"));
  });

  test("on its own page, before the run is shown again: added, with its Undo", async () => {
    const bottle = serverHas({ status: "CONFIRMED" }, "c1");
    await oneRow();
    assert.match(text(), /1 added/);
    assert.doesNotMatch(text(), /\d to finish|What is it/);
    await act(async () => button("Undo adding Muga").click());
    await settle();
    assert.partialDeepStrictEqual(undos, [
      { cellarId: "c1", cellarItemId: bottle, draftId: DRAFT },
    ]);
  });

  test("Done counts it as added, and nothing as kept", async () => {
    const bottle = serverHas({ status: "CONFIRMED" }, "c1");
    await oneRow();
    await act(async () => button("Done").click());
    await settle();
    assert.deepEqual(pushed, [`/cellars/c1/items?landed=${bottle}`]);
    assert.ok(toasts.every(({ message }) => !/kept/.test(message)));
  });

  test("Done on the page of its own leaves no empty Add to go Back to", async () => {
    const bottle = serverHas({ status: "CONFIRMED" }, "c1");
    window.history.replaceState(null, "", "/cellars/c1/items/add");
    try {
      await oneRow();
      await act(async () => button("Done").click());
      await settle();
      assert.deepEqual(replaced, [`/cellars/c1/items?landed=${bottle}`]);
      assert.deepEqual(pushed, replaced);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  test("in another tab, into another cellar: the row follows, and Undo goes there", async () => {
    serverHas({ status: "NEEDS_DETAILS" });
    await oneRow();
    serverHas({ status: "MATCHED" }, "c2");
    await shownAgain();
    assert.match(text(), /1 added/);
    await act(async () => button("Undo adding Muga").click());
    await settle();
    assert.partialDeepStrictEqual(undos, [
      {
        cellarId: "c2",
        draftId: DRAFT,
        match: { type: "WINE", id: "i-9", name: "Muga" },
      },
    ]);
  });

  test("with no bottle, or deleted: over, with nothing left to do", async () => {
    for (const [status, says] of [
      ["CONFIRMED", /Finished/],
      ["DISCARDED", /Deleted/],
    ] as const) {
      serverHas({ status });
      const queue = await oneRow();
      assert.match(text(), says);
      assert.doesNotMatch(text(), /\d to finish/);
      assert.equal(queue.snapshot().rows[0]?.status, "over");
    }
  });

  test("checked in: it says so", async () => {
    serverHas({ status: "NEEDS_DETAILS" });
    const { endCaptures, settleCheckedIn, startCaptures } =
      await import("./registry");
    const queue = startCaptures([photo("a.jpg")], "c1", {
      capture: async () => ({
        kind: "what",
        onboardingId: DRAFT,
        itemType: "WINE",
        name: "Muga",
      }),
      undo: async () => {},
    });
    await draw(queue);
    await settle();
    await act(async () => settleCheckedIn(DRAFT));
    serverHas({ status: "CONFIRMED" });
    await shownAgain();
    assert.match(text(), /1 checked in/);
    assert.doesNotMatch(text(), /\d to finish/);
    endCaptures(queue);
  });

  test("undone somewhere else since, it is to finish again", async () => {
    serverHas({ status: "CONFIRMED" }, "c1");
    await oneRow();
    assert.match(text(), /1 added/);
    serverHas({ status: "NEEDS_DETAILS", reopenCount: 1 });
    await shownAgain();
    assert.match(text(), /1 to finish/);
  });
});
