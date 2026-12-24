/** WN-2: the bottles don't wait for a page's hung read of the draft. */
import { expect, test } from "bun:test";
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import { Client, fetchExchange } from "urql";
import { createActor, toPromise } from "xstate";
import { batchServer, bottlesIn } from "../batch-server.testing";
import { DraftNowQuery } from "../queries";
import { insertCellarItem } from "./insertCellarItem";

const DRAFT = "6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d01";

test("a read of the draft that hangs doesn't hold up its bottles, and none is filed twice", async () => {
  const shelf = new Map<
    string,
    { cellarId: string; item: { id: string; type: string } }
  >();
  const batches = batchServer({
    put: (id, item, cellarId) => shelf.set(id, { cellarId, item }),
    take: (ids) => ids,
  });
  let reads = 0;
  const answer = (query: string, variables: Record<string, unknown>) => {
    if (query.includes("query DraftNow")) {
      reads += 1;
      // The page's own: it never answers.
      if (reads === 1) return new Promise<never>(() => {});
      return {
        itemOnboarding: {
          __typename: "ItemOnboarding",
          status: "CONFIRMED",
          reopenCount: 0,
          quantity: 2,
        },
      };
    }
    const name = /(?:query|mutation) (\w+)/.exec(query)?.[1] ?? "";
    if (name in batches.answers) {
      return batches.answers[name as keyof typeof batches.answers](variables);
    }
    return bottlesIn(shelf, variables);
  };
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
    fetch: (async (_url: unknown, init: { body: string }) => {
      const { query, variables } = JSON.parse(init.body);
      return new Response(
        JSON.stringify({ data: await answer(query, variables) }),
        { headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch,
  });
  const page = client
    .query(
      DraftNowQuery,
      { onboardingId: DRAFT },
      { requestPolicy: "network-only" },
    )
    .subscribe(() => {});
  const add = () =>
    toPromise(
      createActor(insertCellarItem, {
        input: {
          itemId: "w1",
          itemType: "WINE",
          cellarId: "home",
          draftId: DRAFT,
          quantity: 2,
          isMatch: false,
          urqlClient: client,
        } as never,
      }).start(),
    );
  const first = await add();
  expect(first.batchId).toBe(draftBottleId(DRAFT, 0, 127));
  expect(first.count).toBe(2);
  expect(first.cellarItemIds).toEqual([...shelf.keys()]);
  // Try again files the same two.
  expect(await add()).toMatchObject({
    batchId: first.batchId,
    count: 2,
    cellarItemIds: first.cellarItemIds,
  });
  expect(shelf.size).toBe(2);
  page.unsubscribe();
});
