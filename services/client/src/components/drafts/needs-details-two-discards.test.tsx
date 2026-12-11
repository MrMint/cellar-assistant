/**
 * F-7 (WALK-B-1): two drafts deleted back to back on /to-finish are both
 * discarded. The second delete files the first at once (one toast at a time),
 * and the second is discarded when its Undo runs out, or when the page is
 * left: a reload while its toast is still up must not lose it, so a write
 * pending as the page goes is sent at once, as a beacon (through urql it
 * never left the page, which is how the walk saw one of two come back).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/to-finish" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
// biome-ignore lint/suspicious/noDocumentCookie: happy-dom; lib/clock reads document.cookie.
document.cookie = "ca-fixture-now=2026-12-07T15:00:00Z";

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

type Toast = {
  message: string;
  id?: string | number;
  undo?: () => void;
  onAutoClose?: () => void;
  onClose?: () => void;
};
const toasts: Toast[] = [];
mock.module("@/components/app/notify", () => ({
  UNDO_TOAST_MS: 5000,
  notify: (message: string, options: Omit<Toast, "message"> = {}) => {
    toasts.push({ message, ...options });
    return toasts.length;
  },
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
globalThis.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as unknown as typeof IntersectionObserver;

type Sent = {
  operationName: string;
  variables: Record<string, unknown>;
  keepalive: boolean;
};
const sent: Sent[] = [];
globalThis.fetch = (async (
  _url: unknown,
  init?: { body?: unknown; keepalive?: boolean },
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
  sent.push({ operationName, variables, keepalive: init?.keepalive === true });
  const data =
    operationName === "DiscardNeedsDetailsDraft"
      ? {
          discardDraft: {
            __typename: "ItemOnboarding",
            id: variables.onboardingId,
            status: "DISCARDED",
          },
        }
      : {};
  return new Response(JSON.stringify({ data }), {
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

// The page-leave path: a beacon, recorded like a request the page outlives.
Object.defineProperty(navigator, "sendBeacon", {
  configurable: true,
  value: (_url: string, data: Blob) => {
    void data.text().then((text) => {
      const body = JSON.parse(text) as {
        operationName: string;
        variables: Record<string, unknown>;
      };
      sent.push({
        operationName: body.operationName,
        variables: body.variables,
        keepalive: true,
      });
    });
    return true;
  },
});

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { NeedsDetailsScreen } = await import("./NeedsDetailsScreen");

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  requestPolicy: "network-only",
  preferGetMethod: false,
});

const FIRST = "11111111-1111-4111-8111-111111111111";
const SECOND = "22222222-2222-4222-8222-222222222222";
const draft = (id: string, name: string) => ({
  id,
  itemType: "WINE" as const,
  cellarId: "c-home",
  displayName: name,
  displayMaker: null,
  draftFields: { name, attributes: { style: "RED" } },
  confirmedFields: ["name"],
  vintageAnswer: "NON_VINTAGE" as const,
  imageId: null,
  imageUrl: null,
  reason: "UNFINISHED" as const,
  updatedAt: "2026-12-07T09:00:00Z",
});
const DRAFTS = [draft(FIRST, "First Red"), draft(SECOND, "Second Red")];

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const flush = async (ms = 0) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};
const click = async (el: Element | null | undefined) => {
  assert.ok(el, "element to click exists");
  await act(async () => {
    (el as HTMLElement).click();
  });
};
const deleteDraft = async (title: string) => {
  await click(
    [...document.querySelectorAll('[data-slot="draft-row"]')].find((b) =>
      b.textContent?.includes(title),
    ),
  );
  await click(
    [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Delete draft",
    ),
  );
  await flush(10);
};
const discarded = () =>
  sent
    .filter((s) => s.operationName === "DiscardNeedsDetailsDraft")
    .map((s) => s.variables.onboardingId);

beforeEach(async () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  sent.length = 0;
  toasts.length = 0;
  await act(async () =>
    root.render(
      <Provider value={client}>
        <NeedsDetailsScreen
          cellar={null}
          count={DRAFTS.length}
          drafts={DRAFTS}
          endCursor={null}
          failed={false}
        />
      </Provider>,
    ),
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("F-7: two drafts deleted back to back", () => {
  test("both are discarded once the last Undo runs out", async () => {
    await deleteDraft("First Red");
    await deleteDraft("Second Red");
    await act(async () => toasts.at(-1)?.onAutoClose?.());
    await flush(20);
    assert.deepEqual(discarded(), [FIRST, SECOND]);
  });

  test("a reload with the second toast still up discards it, keepalive", async () => {
    await deleteDraft("First Red");
    await deleteDraft("Second Red");
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await flush(20);
    assert.deepEqual(discarded(), [FIRST, SECOND]);
    const discards = sent.filter(
      (s) => s.operationName === "DiscardNeedsDetailsDraft",
    );
    // The first was filed by the second delete; the second goes with the
    // page, so it is sent as a beacon, which outlives the page.
    assert.equal(discards.at(-1)?.keepalive, true);
  });
});
