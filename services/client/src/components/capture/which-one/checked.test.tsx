/**
 * F-9 (FR-2): Which one's `Sure`/`Likely` words wait on the server's word
 * that the duplicate check answered for this read.
 */
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Client, fetchExchange, Provider } from "urql";
import { useDuplicateChecked } from "./checked";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;

const Probe = ({ open }: { open: boolean }) => (
  <p>{String(useDuplicateChecked("onb-1", open))}</p>
);

const shown = async (flag: unknown, open = true): Promise<string> => {
  const asked: string[] = [];
  globalThis.fetch = (async () => {
    asked.push("x");
    return new Response(
      JSON.stringify({
        data: {
          itemOnboarding: {
            __typename: "ItemOnboarding",
            id: "onb-1",
            duplicateChecked: flag,
          },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const mounted = createRoot(container);
  root = mounted;
  await act(async () =>
    mounted.render(
      <Provider value={client}>
        <Probe open={open} />
      </Provider>,
    ),
  );
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
  return `${container.textContent}${open ? "" : `:${asked.length}`}`;
};

afterEach(async () => {
  const mounted = root;
  if (mounted !== null) await act(async () => mounted.unmount());
  document.body.innerHTML = "";
  root = null;
});

describe("useDuplicateChecked (F-9, FR-2)", () => {
  test("the check answered this read: words allowed", async () => {
    assert.equal(await shown(true), "true");
  });

  test("it did not (degrade, no photo, no decider): no words", async () => {
    assert.equal(await shown(false), "false");
  });

  test("a closed sheet asks nothing and claims nothing", async () => {
    assert.equal(await shown(true, false), "false:0");
  });
});
