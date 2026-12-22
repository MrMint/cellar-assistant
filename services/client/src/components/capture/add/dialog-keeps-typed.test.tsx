/**
 * H-14: a half-typed bottle outlives the desktop Add dialog. Its X, Escape
 * and backdrop keep it in To finish with Discard, as the phone's Close does,
 * over the real `ItemOnboarding`; only the webcam and the network are stood
 * in.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
delete (Element.prototype as { animate?: unknown }).animate;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/hooks/useMediaQuery", () => ({
  useMediaQuery: () => true,
  breakpointUp: () => "(min-width: 900px)",
}));
type Toast = { message: string; actionLabel?: string; undo?: () => void };
const toasts: Toast[] = [];
mock.module("@/components/app/notify", () => ({
  UNDO_TOAST_MS: 5000,
  notify: (message: string, options: Omit<Toast, "message"> = {}) => {
    toasts.push({ message, ...options });
  },
}));
let shoot: ((photo: string) => void) | null = null;
mock.module("../WebcamCapture", () => ({
  WebcamCapture: ({ onShot }: { onShot: (photo: string) => void }) => {
    shoot = onShot;
    return null;
  },
}));

type Sent = { operationName: string; variables: Record<string, unknown> };
const sent: Sent[] = [];
let saveFails = false;
const session = {
  __typename: "ItemOnboarding",
  id: "o1",
  itemType: "WINE",
  status: "PENDING",
  defaults: null,
  confidence: null,
  barcode: null,
  barcodeType: null,
  frontLabelImageId: null,
  backLabelImageId: null,
  aiModel: null,
  userId: "me",
  reopenCount: 0,
  createdAt: "2030-01-01T00:00:00Z",
  updatedAt: "2030-01-01T00:00:00Z",
};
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
  sent.push({ operationName, variables: body.variables ?? {} });
  const data =
    operationName === "OnboardingStart"
      ? { startItemOnboarding: session }
      : operationName === "SaveOnboardingDraft"
        ? {
            saveDraft: saveFails
              ? null
              : { ...session, status: "NEEDS_DETAILS", cellarId: null },
          }
        : operationName === "DiscardNeedsDetailsDraft"
          ? { discardDraft: { ...session, status: "DISCARDED" } }
          : {};
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { AddDialog } = await import("../AddDialog");

const MINE = [
  { id: "home", name: "Home Cellar", home: true },
  { id: "basement", name: "Basement Racks" },
];
const flush = async (rounds = 8) => {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
};
const button = (words: RegExp) =>
  [...document.querySelectorAll("button")].find((b) =>
    words.test(b.getAttribute("aria-label") ?? b.textContent ?? ""),
  );

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
let isOpen = true;
function Held() {
  const [open, setOpen] = React.useState(true);
  isOpen = open;
  return <AddDialog open={open} onOpenChange={setOpen} cellars={MINE} />;
}
const nameField = () =>
  document.querySelector<HTMLInputElement>('[name="name"]');
const type = async (value: string) => {
  const input = nameField();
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
const kept = () =>
  sent.filter((s) => s.operationName === "SaveOnboardingDraft");
const openForm = async () => {
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    requestPolicy: "network-only",
    preferGetMethod: false,
  });
  await act(async () => {
    root.render(
      <Provider value={client}>
        <Held />
      </Provider>,
    );
  });
  await act(async () => button(/Use the webcam/)?.click());
  await act(async () => shoot?.("data:image/jpeg;base64,eA=="));
  await flush();
  await act(async () => button(/^Read this label$/)?.click());
  await flush(30);
  assert.ok(nameField(), `no form: ${document.body.textContent}`);
};

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  sent.length = 0;
  toasts.length = 0;
  saveFails = false;
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

/** The dialog's own ways out. */
const WAYS: Record<string, () => void> = {
  "the X": () => button(/^Close$/)?.click(),
  Escape: () => {
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  },
  "the backdrop": () => {
    const backdrop = document.querySelector('[data-slot="dialog-overlay"]');
    assert.ok(backdrop, "no backdrop");
    backdrop.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0 }),
    );
    backdrop.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  },
};
const leaveBy = async (way: string) => {
  await act(async () => WAYS[way]?.());
  await flush();
};

describe("closing the Add dialog over a half-typed bottle", () => {
  for (const way of Object.keys(WAYS)) {
    test(`${way} keeps it in To finish, in the title's cellar, with Discard`, async () => {
      await openForm();
      await type("Quayside Stout");
      await leaveBy(way);
      assert.equal(isOpen, false);
      assert.equal(kept().length, 1);
      const saved = JSON.stringify(kept()[0]?.variables);
      assert.match(saved, /Quayside Stout/);
      assert.match(saved, /"cellarId":"home"/);
      assert.equal(toasts.at(-1)?.message, "Kept in To finish");
      assert.equal(toasts.at(-1)?.actionLabel, "Discard");
      await act(async () => toasts.at(-1)?.undo?.());
      await flush();
      assert.equal(sent.at(-1)?.operationName, "DiscardNeedsDetailsDraft");
    });

    test(`${way} leaves the form open when it can't be kept; again leaves without it`, async () => {
      saveFails = true;
      await openForm();
      await type("Quayside Stout");
      await leaveBy(way);
      assert.equal(isOpen, true);
      assert.equal(nameField()?.value, "Quayside Stout");
      assert.match(toasts.at(-1)?.message ?? "", /^Not saved\. Close again/);
      await leaveBy(way);
      assert.equal(isOpen, false);
    });
  }

  test("Back and another tab keep it too", async () => {
    await openForm();
    await type("Quayside Stout");
    await act(async () => button(/^Menu$/)?.click());
    await flush();
    assert.equal(kept().length, 1);
    assert.equal(isOpen, true);
    assert.equal(nameField(), null);
  });

  test("nothing typed: it just closes, and the title names no kind", async () => {
    await openForm();
    assert.equal(
      document.querySelector('[data-slot="add-dialog"] h2')?.textContent,
      "Add",
    );
    await leaveBy("the X");
    assert.equal(isOpen, false);
    assert.equal(kept().length, 0);
  });
});
