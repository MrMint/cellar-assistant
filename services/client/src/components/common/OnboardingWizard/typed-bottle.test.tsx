/**
 * A typed bottle, from "Type it" to where it ends up, over a stubbed API:
 * the kind it is saved as (ITEM-1), values it can't hold (RESILIENCE-5, -28),
 * a refusal's words (CAPTURE-21), a reopened draft's settled fields
 * (CAPTURE-27), Close keeping it (START-1), and the service worker leaving
 * the page alone when the connection comes back (CAPTURE-3).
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

type Sent = { operationName: string; variables: Record<string, unknown> };
const sent: Sent[] = [];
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
let saveFails = false;
let confirmAnswer: unknown = null;
const answers: Record<string, () => unknown> = {
  SaveOnboardingDraft: () => ({
    saveDraft: saveFails
      ? null
      : { ...session, status: "NEEDS_DETAILS", cellarId: null },
  }),
  // The batch won't have it, so the confirm says why.
  ConfirmDrafts: () => ({
    answer: {
      __typename: "ConflictError",
      code: "CONFLICT",
      reason: null,
      retryAt: null,
      message: "None of these can be finished.",
    },
  }),
  ConfirmNeedsDetailsDraft: () => ({ confirmItemOnboarding: confirmAnswer }),
  DiscardNeedsDetailsDraft: () => ({ discardDraft: session }),
};
/**
 * What the fields read for themselves: their option lists, and the brand
 * field's search, which goes out 300 ms after it mounts, so on a busy machine
 * it lands inside a test and on a quiet one after it. Neither is the subject.
 */
const FIELD_READS = new Set(["ReferenceOptions", "BrandPickerSearch"]);
globalThis.fetch = (async (url: unknown, init?: { body?: unknown }) => {
  // Who is signed in, which the form asks for what a reload brings back.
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
  if (!FIELD_READS.has(operationName)) {
    sent.push({ operationName, variables: body.variables ?? {} });
  }
  return new Response(
    JSON.stringify({ data: answers[operationName]?.() ?? {} }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

const { act } = await import("react");
type ReactNode = import("react").ReactNode;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { OnboardingItemForm } = await import("./OnboardingItemForm");
const { emptyDefaults, formDefaultsFromDraft, formDefaultsFromOnboarding } =
  await import("./adapter");
const { itemProblems } = await import("@/components/item-api/itemFormRules");
const { default: SerwistClientProvider } =
  await import("@/components/providers/SerwistClientProvider");
type HalfTyped = import("./OnboardingItemForm").HalfTyped;

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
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
/** What was asked of the server, past the looks at whether a bottle is in. */
const ops = () =>
  sent.map((s) => s.operationName).filter((name) => name !== "DraftNow");
const submit = async () => {
  const add = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => /Add a beer/.test(b.textContent ?? ""),
  );
  assert.ok(add, "the primary");
  await act(async () => add.click());
  await flush();
};
const type = async (name: string, value: string) => {
  const input = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
  assert.ok(input, name);
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input),
      "value",
    )?.set;
    set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
};

const beer = (over: Record<string, string> = {}, name = "Spotted Cow") => ({
  ...emptyDefaults(),
  // Typed, so nothing is a guess waiting for a check.
  settled: [
    "name",
    "brandName",
    ...["style", ...Object.keys(over)].map((key) => `attributes.${key}`),
  ],
  brandName: "New Glarus",
  values: {
    ...emptyDefaults().values,
    name,
    attributes: { style: "ALE", ...over },
  },
});

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  sent.length = 0;
  saveFails = false;
  confirmAnswer = {
    __typename: "ValidationError",
    code: "VALIDATION",
    message: "a wine needs wine.style (wines.style is NOT NULL)",
  };
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("adding a typed bottle", () => {
  test("ITEM-1: a kind the person changed is saved before the confirm", async () => {
    await render(
      <OnboardingItemForm
        type="BEER"
        sessionItemType="WINE"
        itemOnboardingId="o1"
        defaultValues={beer()}
        onCreated={() => {}}
        cellarId="c1"
        quantity={1}
        onQuantity={() => {}}
      />,
    );
    await submit();
    assert.deepEqual(ops(), [
      "SaveOnboardingDraft",
      "ConfirmDrafts",
      "ConfirmNeedsDetailsDraft",
    ]);
    assert.match(JSON.stringify(sent[0]?.variables), /"itemType":"BEER"/);
    // CAPTURE-21: a plain sentence, in the footer by the button.
    const alert = document.querySelector(
      '[data-slot="draft-footer"] [role="alert"]',
    );
    assert.match(alert?.textContent ?? "", /can't be saved as they are/);
    assert.doesNotMatch(document.body.textContent ?? "", /NOT NULL/);
  });

  test("R-397: into a cellar the draft holds all of it before it is finished", async () => {
    await render(
      <OnboardingItemForm
        type="BEER"
        itemOnboardingId="o1"
        defaultValues={beer()}
        onCreated={() => {}}
        cellarId="c1"
        quantity={1}
        onQuantity={() => {}}
      />,
    );
    await submit();
    assert.deepEqual(ops().slice(0, 2), [
      "SaveOnboardingDraft",
      "ConfirmDrafts",
    ]);
    const input = sent.find((s) => s.operationName === "SaveOnboardingDraft")
      ?.variables.input as Record<string, unknown>;
    assert.equal(input.cellarId, "c1");
    assert.equal(input.quantity, 1);
    assert.ok((input.confirmedFields as string[]).includes("name"));
  });

  test("RESILIENCE-5, -28: what it can't hold is said on the field, nothing sent", async () => {
    await render(
      <OnboardingItemForm
        type="BEER"
        itemOnboardingId="o1"
        defaultValues={beer(
          { alcoholContentPercentage: "500" },
          "n".repeat(201),
        )}
        onCreated={() => {}}
        cellarId="c1"
        quantity={1}
        onQuantity={() => {}}
      />,
    );
    await submit();
    assert.deepEqual(ops(), []);
    const said = document.body.textContent ?? "";
    assert.match(said, /must be from 0 to 100/);
    assert.match(said, /200 characters at most/);
  });

  test("itemProblems leaves good values and a non-vintage alone", () => {
    const problems = (
      kind: "WINE" | "SAKE",
      attributes: Record<string, string>,
    ) =>
      itemProblems(
        kind,
        { name: "x", attributes },
        Object.fromEntries(
          Object.keys(attributes).map((key) => [`attributes.${key}`, key]),
        ),
      ).map((p) => p.path);
    assert.deepEqual(
      problems("WINE", { vintage: "2019", alcoholContentPercentage: "13.5" }),
      [],
    );
    assert.deepEqual(problems("WINE", { vintage: "NV" }), []);
    assert.deepEqual(problems("WINE", { vintage: "19" }), [
      "attributes.vintage",
    ]);
    assert.deepEqual(problems("SAKE", { sakeMeterValue: "-5" }), []);
    assert.deepEqual(problems("SAKE", { acidity: "100" }), [
      "attributes.acidity",
    ]);
  });
});

describe("a half-typed bottle (START-1)", () => {
  test("is known once something is typed, and is kept", async () => {
    const form: { current: HalfTyped | null } = { current: null };
    await render(
      <OnboardingItemForm
        type="BEER"
        itemOnboardingId="o1"
        halfTypedRef={form}
        defaultValues={emptyDefaults()}
        onCreated={() => {}}
        cellarId="c1"
        quantity={1}
        onQuantity={() => {}}
      />,
    );
    assert.equal(form.current?.typed, false);
    await type("name", "Half a name");
    assert.equal(form.current?.typed, true);
    let kept: boolean | undefined;
    await act(async () => {
      kept = await form.current?.keep();
    });
    assert.equal(kept, true);
    assert.match(JSON.stringify(sent[0]?.variables), /Half a name/);
    saveFails = true;
    await act(async () => {
      kept = await form.current?.keep();
    });
    assert.equal(kept, false);
  });
});

describe("a reopened draft (CAPTURE-27)", () => {
  const read = formDefaultsFromOnboarding("WINE", {
    name: "Chateau",
    brandName: "Margaux",
    country: "France",
    wine: { style: "RED" },
  });
  const resumed = (confirmed: string[] = []) =>
    formDefaultsFromDraft(
      "WINE",
      read,
      { name: "Chateau Margaux", brandName: "Margaux" },
      confirmed,
    );

  test("what was typed or confirmed is settled; what the read gave is not", () => {
    assert.deepEqual(resumed().settled, ["name"]);
    assert.deepEqual([...(resumed(["brandName"]).settled ?? [])].sort(), [
      "brandName",
      "name",
    ]);
  });

  test("WN-1, WQ-2: a field emptied on purpose stays empty over the read", () => {
    const back = formDefaultsFromDraft(
      "WINE",
      { ...read, values: { ...read.values, description: "From the label" } },
      { name: "Chateau", brandName: null, description: null, attributes: {} },
      ["brandName", "description", "style"],
    );
    assert.equal(back.brandName, "");
    assert.equal(back.values.description, "");
    assert.equal(back.values.attributes.style, "");
    // One nobody touched keeps the read's.
    assert.equal(back.values.country, read.values.country);
  });
});

describe("the connection comes back (CAPTURE-3)", () => {
  test("the page is not reloaded under what was typed", async () => {
    let reloads = 0;
    const reload = window.location.reload.bind(window.location);
    Object.defineProperty(window.location, "reload", {
      configurable: true,
      value: () => {
        reloads += 1;
      },
    });
    try {
      await render(<SerwistClientProvider>{null}</SerwistClientProvider>);
      window.dispatchEvent(new Event("online"));
      await flush();
      assert.equal(reloads, 0);
    } finally {
      Object.defineProperty(window.location, "reload", {
        configurable: true,
        value: reload,
      });
    }
  });
});
