/**
 * The add page around the form: X over a half-typed bottle keeps it in To
 * finish (START-1), and a photo on the strip reopens as its draft, not as a
 * plain camera (CAPTURE-5). Over a stubbed API.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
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
  usePathname: () => "/add",
  useSearchParams: () => new URLSearchParams(),
}));

const toasts: { title: string; undo?: () => void; actionLabel?: string }[] = [];
const notifyModule = await import("@/components/app/notify");
mock.module("@/components/app/notify", () => ({
  ...notifyModule,
  notify: (title: string, options: object = {}) => {
    toasts.push({ title, ...options });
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
  draftFields: null,
  confirmedFields: [],
  vintageAnswer: null,
  detectedItemType: null,
  duplicateChecked: false,
  candidates: { __typename: "C", edges: [] },
  ...read,
});
const answers: Record<string, (v: Record<string, unknown>) => unknown> = {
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
  SaveOnboardingDraft: (v) => ({
    saveDraft: saveRefused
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

const { act } = await import("react");
type ReactNode = import("react").ReactNode;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { ItemOnboarding } = await import("./ItemOnboarding");
const { CaptureScope } = await import("@/components/capture/CaptureChrome");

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
  closed = 0;
  read = {};
  saveRefused = false;
  window.localStorage.clear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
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
            item: { __typename: "Wine", id: `w${i}`, name, vintage: null },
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
