/** R-38: Is this it? asks where when the camera had no cellar to add to. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ReactNode } from "react";
import { batchServer } from "@/components/common/OnboardingWizard/batch-server.testing";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/add",
  useSearchParams: () => new URLSearchParams(),
}));
const bottomSheet = await import("@/components/app/BottomSheet");
mock.module("@/components/app/BottomSheet", () => ({
  ...bottomSheet,
  BottomSheet: (props: { open: boolean; children?: ReactNode }) =>
    props.open ? <section>{props.children}</section> : null,
}));

let refused = false;
const filedInto: unknown[] = [];
let shelf: string[] = [];
const batches = batchServer({
  put: (_id, _item, cellarId) => shelf.push(cellarId),
  take: (ids) => ids,
  refuses: () => refused,
});
globalThis.fetch = (async (url: unknown, init?: { body?: string }) => {
  const search = new URL(String(url)).searchParams;
  const { query, variables } = (
    init?.body === undefined
      ? {
          query: search.get("query") ?? "",
          variables: JSON.parse(search.get("variables") ?? "{}"),
        }
      : JSON.parse(init.body)
  ) as { query: string; variables: Record<string, unknown> };
  const op = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
  if (op === "AddBottles") {
    filedInto.push((variables.input as { cellarId: string }).cellarId);
  }
  const data = {
    itemOnboarding: {
      __typename: "ItemOnboarding",
      id: "ob-1",
      status: "COMPLETED",
      reopenCount: 0,
      cellarId: null,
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
    myCellars: { __typename: "CellarConnection", edges: [] },
    resolveItemOnboardingCandidate: {
      __typename: "ItemOnboardingCandidateResolution",
    },
    ...((op !== undefined && op in batches.answers
      ? batches.answers[op as keyof typeof batches.answers](variables)
      : {}) as object),
  };
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { emptyDefaults } =
  await import("@/components/common/OnboardingWizard/adapter");
const { IsThisSheet } = await import("./IsThisSheet");

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  filedInto.length = 0;
  shelf = [];
  batches.reset();
  refused = false;
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

const render = async (asks: boolean) => {
  const into: unknown[] = [];
  const defaults = emptyDefaults();
  defaults.values.name = "Corralejo Reposado";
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
        <IsThisSheet
          open
          onOpenChange={() => {}}
          onboardingId="6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d01"
          cellarId={null}
          {...(asks ? { cellars: [{ id: "c-lake", name: "Lake House" }] } : {})}
          itemType="SPIRIT"
          defaults={defaults}
          onAddedRead={() => {}}
          onAddedCandidate={(_, went) => into.push(went)}
          onNotThis={() => {}}
          onEdit={() => {}}
        />
      </Provider>,
    );
  });
  await settle();
  return into;
};

const primary = () => {
  const found = [...document.querySelectorAll("button")].find((b) =>
    /^Add/.test(b.textContent ?? ""),
  );
  assert.ok(found, "no Add");
  return found;
};

test("asks first, files there, and the answer stands for a retry", async () => {
  const into = await render(true);
  await act(async () => primary().click());
  assert.deepEqual(filedInto, []);
  const lake = [
    ...document.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((o) => o.textContent?.startsWith("Lake House"));
  assert.ok(lake, "no cellar list");
  refused = true;
  await act(async () => lake.click());
  await settle();
  assert.deepEqual(filedInto, ["c-lake"]);
  assert.deepEqual(into, []);
  refused = false;
  // Two quick taps are one.
  await act(async () => {
    primary().click();
    primary().click();
  });
  await settle();
  assert.deepEqual(filedInto, ["c-lake", "c-lake"]);
  assert.deepEqual(shelf, ["c-lake"], "one bottle");
  assert.deepEqual(into, ["c-lake"]);
});

test("the person's own choice of no cellar is not asked again", async () => {
  const into = await render(false);
  await act(async () => primary().click());
  await settle();
  assert.deepEqual(filedInto, []);
  assert.deepEqual(into, [null]);
});
