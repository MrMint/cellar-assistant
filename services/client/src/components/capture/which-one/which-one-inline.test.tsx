/**
 * Add-desktop `add-which`: Which one? inline in the dialog. The best match's
 * Add is the one teal primary (A82), the other is outlined and says
 * "Add one more" for a bottle already in the cellar; Add files into the
 * run's cellar and nowhere else; Back and Finish later write nothing.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { batchServer } from "@/components/common/OnboardingWizard/batch-server.testing";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1/items/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/cellars/c1/items/add",
  useSearchParams: () => new URLSearchParams(),
}));

const toasts: string[] = [];
const realNotify = await import("@/components/app/notify");
mock.module("@/components/app/notify", () => ({
  ...realNotify,
  notify: (message: string) => {
    toasts.push(message);
    return toasts.length;
  },
}));

const candidate = (id: string, name: string, cellarId: string | null) => ({
  confidence: 0.9,
  item: {
    __typename: "Spirit",
    id,
    type: "SPIRIT",
    name,
    vintage: null,
    brands: { edges: [] },
    myBottleCounts: {
      edges:
        cellarId === null ? [] : [{ node: { cellarId, sealed: 1, open: 0 } }],
    },
  },
});

let lookAlikes = 2;
/** How sure the label's read was; null: none was read. */
let confidence: number | null = 0.95;
let isRanked = false;
let quantity = 1;
/** R-457: when the page goes, and what the server makes of the draft then. */
let leaves: "ResolveOnboardingCandidate" | "AddBottles" | null = null;
let settledAs = "MATCHED";
const batches = batchServer({ put: () => {}, take: (ids) => ids });
const sent: {
  operationName: string;
  variables: Record<string, unknown>;
  keepalive: boolean;
}[] = [];
globalThis.fetch = (async (
  url: unknown,
  init?: { body?: string; keepalive?: boolean },
) => {
  // urql sends a query as a GET (`?query=&variables=`), a mutation as a POST.
  const search = new URL(String(url)).searchParams;
  const parsed = (
    init?.body === undefined
      ? {
          query: search.get("query") ?? "",
          variables: JSON.parse(search.get("variables") ?? "{}"),
        }
      : JSON.parse(init.body)
  ) as { query: string; variables: Record<string, unknown> };
  const body = {
    operationName: /(?:query|mutation)\s+(\w+)/.exec(parsed.query)?.[1] ?? "",
    variables: parsed.variables,
  };
  sent.push({ ...body, keepalive: init?.keepalive === true });
  if (body.operationName === leaves) {
    window.dispatchEvent(new Event("pagehide"));
  }
  const data =
    body.operationName === "WhichOneChecked"
      ? {
          itemOnboarding: {
            __typename: "ItemOnboarding",
            id: "ob-1",
            duplicateChecked: isRanked,
          },
        }
      : body.operationName === "WhichOne" || body.operationName === "DraftNow"
        ? {
            itemOnboarding: {
              __typename: "ItemOnboarding",
              id: "ob-1",
              status: "PENDING",
              confidence,
              reopenCount: 0,
              cellarId: "c-other",
              quantity,
              itemType: "SPIRIT",
              displayName: "Reposado",
              displayMaker: "Corralejo",
              imageUrl: null,
              candidates: {
                edges: [
                  { node: candidate("i-rep", "Corralejo Reposado", null) },
                  { node: candidate("i-bla", "Corralejo Blanco", "c1") },
                ].slice(0, lookAlikes),
              },
            },
          }
        : body.operationName in batches.answers
          ? batches.answers[body.operationName as keyof typeof batches.answers](
              body.variables,
            )
          : {
              myCellars: { __typename: "CellarConnection", edges: [] },
              addBottles: { __typename: "BottleBatch" },
              saveDraft: {
                __typename: "ItemOnboarding",
                id: "ob-1",
                status: settledAs,
              },
              resolveItemOnboardingCandidate: {
                __typename: "ItemOnboardingCandidateResolution",
              },
            };
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { WhichOneInline } = await import("./WhichOneInline");
const { useWhichOne } = await import("./useWhichOne");

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  sent.length = 0;
  toasts.length = 0;
  lookAlikes = 2;
  confidence = 0.95;
  isRanked = false;
  quantity = 1;
  leaves = null;
  settledAs = "MATCHED";
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = async (props: {
  onBack: () => void;
  onAdded?: (filed: { item: { id: string } }) => void;
}) => {
  const client = new Client({
    url: "http://localhost/graphql",
    exchanges: [fetchExchange],
  });
  await act(async () => {
    root.render(
      <Provider value={client}>
        <WhichOneInline
          onboardingId="ob-1"
          cellarId="c1"
          cellarName="Home Cellar"
          {...props}
        />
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

describe("WhichOneInline (add-which)", () => {
  test("R-628: how sure the label's match is; nothing of one the person picked", async () => {
    isRanked = true;
    await render({ onBack: () => {} });
    assert.match(container.textContent ?? "", /Sure/);
    await act(async () => root.unmount());
    root = createRoot(container);
    confidence = null;
    await render({ onBack: () => {} });
    assert.match(container.textContent ?? "", /Corralejo Reposado/);
    assert.doesNotMatch(container.textContent ?? "", /Sure/);
  });

  test("the best match is the one primary; the rest are outlined", async () => {
    await render({ onBack: () => {} });
    const best = button("Add, Corralejo Reposado");
    const other = button("Add, Corralejo Blanco");
    assert.equal(best.getAttribute("data-variant"), "default");
    assert.equal(other.getAttribute("data-variant"), "outline");
    button("Back to the photos");
    button("Finish later");
    button("None of these");
  });

  test("YC-15: one look-alike asks if this is it", async () => {
    const title = () =>
      container.querySelector("#which-one-inline-title")?.textContent;
    await render({ onBack: () => {} });
    assert.equal(title(), "Which one?");
    lookAlikes = 1;
    await act(async () => root.render(null));
    await render({ onBack: () => {} });
    assert.equal(title(), "Is this it?");
  });

  test("Add files into the run's cellar, not the one the session named", async () => {
    let added: string | null = null;
    let backs = 0;
    await render({
      onBack: () => {
        backs += 1;
      },
      onAdded: (filed) => {
        added = filed.item.id;
      },
    });
    await act(async () => {
      button("Add, Corralejo Reposado").click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const adds = [...batches.batches.values()];
    assert.equal(adds.length, 1);
    assert.equal(adds[0]?.cellarId, "c1");
    assert.equal(adds[0]?.entries.length, 1);
    assert.deepEqual(adds[0]?.item, { id: "i-rep", type: "SPIRIT" });
    assert.equal(added, "i-rep");
    assert.equal(backs, 1);
  });

  test("R-425 (H-196): the toast says how many went in", async () => {
    quantity = 3;
    await render({ onBack: () => {} });
    const add = [...container.querySelectorAll("button")].find((one) =>
      /^Add.*Corralejo Reposado/.test(one.getAttribute("aria-label") ?? ""),
    );
    await act(async () => {
      add?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    assert.deepEqual(toasts, ["Added 3 bottles of Corralejo Reposado"]);
  });

  test("R-457: the number picked goes before anything else at the tap", async () => {
    let state: ReturnType<typeof useWhichOne> | undefined;
    const Asked = () => {
      state = useWhichOne({
        active: true,
        onboardingId: "ob-1",
        cellarId: "c1",
        close: () => {},
      });
      return null;
    };
    await act(async () => {
      root.render(
        <Provider
          value={
            new Client({
              url: "http://localhost/graphql",
              exchanges: [fetchExchange],
            })
          }
        >
          <Asked />
        </Provider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => state?.setCount(6));
    sent.length = 0;
    const row = state?.rows[0];
    assert.ok(row);
    await act(async () => {
      void state?.choose(row.item);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    assert.deepEqual(
      [sent[0]?.operationName, sent[0]?.variables],
      ["SaveOnboardingDraft", { input: { onboardingId: "ob-1", quantity: 6 } }],
    );
    assert.equal(sent[0]?.keepalive, true);
    assert.equal([...batches.batches.values()].at(-1)?.entries.length, 6);
  });

  const addReposado = async () => {
    await render({ onBack: () => {} });
    const add = [...container.querySelectorAll("button")].find((one) =>
      /^Add.*Corralejo Reposado/.test(one.getAttribute("aria-label") ?? ""),
    );
    await act(async () => {
      add?.click();
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    const writes = sent.filter(({ operationName }) =>
      ["AddBottles", "SettleAdd", "ResolveOnboardingCandidate"].includes(
        operationName,
      ),
    );
    return { writes, names: writes.map((one) => one.operationName) };
  };

  test("R-457: the page goes while the bottles go in: the draft is closed for it", async () => {
    leaves = "AddBottles";
    const { writes, names } = await addReposado();
    assert.deepEqual(names, ["AddBottles", "SettleAdd"]);
    const [added, settle] = writes;
    // The same batch: it adds nothing twice.
    assert.deepEqual(settle?.variables, {
      add: added?.variables.input,
      save: { onboardingId: "ob-1" },
    });
    assert.equal(settle?.keepalive, true);
    assert.deepEqual(toasts, ["Added Corralejo Reposado"]);
  });

  test("R-457: a page that comes back answers a draft that wasn't closed", async () => {
    leaves = "AddBottles";
    settledAs = "COMPLETED";
    const { names } = await addReposado();
    assert.deepEqual(names, [
      "AddBottles",
      "SettleAdd",
      "ResolveOnboardingCandidate",
    ]);
  });

  test("R-457: the page goes before the answer is heard", async () => {
    leaves = "ResolveOnboardingCandidate";
    const { names } = await addReposado();
    assert.deepEqual(names, [
      "AddBottles",
      "ResolveOnboardingCandidate",
      "SettleAdd",
    ]);
  });

  test("R-457: a page that stays, or goes later, sends nothing more", async () => {
    const { names } = await addReposado();
    window.dispatchEvent(new Event("pagehide"));
    assert.deepEqual(names, ["AddBottles", "ResolveOnboardingCandidate"]);
    assert.ok(sent.every((one) => one.operationName !== "SettleAdd"));
  });

  test("Back and Finish later write nothing", async () => {
    let backs = 0;
    await render({
      onBack: () => {
        backs += 1;
      },
    });
    await act(async () => {
      button("Back to the photos").click();
      button("Finish later").click();
    });
    assert.equal(backs, 2);
    // Two reads (F-9's duplicate-checked flag, then the look-alikes); no write.
    assert.deepEqual(
      sent.map((op) => op.operationName),
      ["WhichOneChecked", "WhichOne"],
    );
  });
});
