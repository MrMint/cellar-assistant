/**
 * Add-desktop `add-run`, `bulk-drop` and `add-which`: the run as rendered —
 * the count, each row's accessible name and verb, Undo going to the batch's
 * own cellar, a stopped queue's Try again, and Done landing on the shelf
 * with `?landed=`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1/items/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const pushed: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => pushed.push(href),
    replace: (href: string) => pushed.push(href),
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/cellars/c1/items/add",
  useSearchParams: () => new URLSearchParams(),
}));
const toasts: { message: string; actionLabel?: string }[] = [];
mock.module("@/components/app/notify", () => ({
  notify: (message: string, options: { actionLabel?: string } = {}) => {
    toasts.push({ message, actionLabel: options.actionLabel ?? "Undo" });
  },
}));

// `toFinishCount` answers 5: three waited before this run's two.
globalThis.fetch = (async () =>
  new Response(JSON.stringify({ data: { toFinishCount: 5 } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  })) as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { CaptureRun } = await import("./CaptureRun");
const { createCaptureQueue } = await import("./captures");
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
  toasts.length = 0;
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const photo = (name: string) => new File(["x"], name, { type: "image/jpeg" });

/** A run of six photos settled as the board draws them. */
const boardRun = async () => {
  const undos: { cellarId: string; cellarItemId: string }[] = [];
  const outcomes: Record<string, Outcome> = {
    "1.jpg": {
      kind: "which",
      onboardingId: "ob-1",
      itemType: "SPIRIT",
      name: "Tequila Corralejo",
    },
    "2.jpg": { kind: "failed", reason: "Too blurry to read" },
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
  const queue = createCaptureQueue("c1", {
    capture: (file) =>
      file.name in outcomes
        ? Promise.resolve(outcomes[file.name] as Outcome)
        : new Promise(() => {}),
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
  return { queue, undos };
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
      "2.jpg, Too blurry to read",
      "Norton Reserva Malbec, Added to Home Cellar",
      "Boon Geuze, Added to Home Cellar",
      "5.jpg, Reading the label",
      "6.jpg, Reading the label",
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

  test("Done lands on the shelf with this run's bottles, kept in To finish", async () => {
    await boardRun();
    await act(async () => {
      button("Done").click();
    });
    assert.deepEqual(pushed, ["/cellars/c1/items?landed=ci-3,ci-4"]);
    assert.deepEqual(toasts, [
      { message: "4 kept in To finish", actionLabel: "View" },
    ]);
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
