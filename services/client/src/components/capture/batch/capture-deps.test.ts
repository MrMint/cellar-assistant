import { afterEach, describe, expect, test } from "bun:test";
import type { Client } from "urql";
import { captureDepsFor, draftHref } from "./capture-deps";

const decoder = globalThis.createImageBitmap;
afterEach(() => {
  globalThis.createImageBitmap = decoder;
});

describe("CAPTURE-24: a file that isn't a photo is never sent", () => {
  const client = new Proxy({} as Client, {
    get: () => {
      throw new Error("reached the server");
    },
  });
  const { capture } = captureDepsFor(client, "WINE", async () => null);
  const context = { cellarId: "c1", rowId: "r1" };

  test("an empty .jpg, and one that doesn't decode", async () => {
    globalThis.createImageBitmap = (async () => {
      throw new Error("not an image");
    }) as typeof createImageBitmap;
    for (const body of [[], ["not a photo"]]) {
      const file = new File(body, "label.jpg", { type: "image/jpeg" });
      expect(await capture(file, context)).toEqual({
        kind: "failed",
        reason: "This file isn't a photo",
      });
    }
  });

  test("a HEIC, which not every browser decodes, goes on to the server", async () => {
    const file = new File(["x"], "label.heic", { type: "image/heic" });
    expect(capture(file, context)).rejects.toThrow();
  });
});

test("R-6: Undo right after Add new waits for the bottle, in the run's cellar", async () => {
  const client = {
    mutation: () => ({
      toPromise: async () => ({
        data: {
          removeItemFromCellar: {
            __typename: "NotFoundError",
            code: "NOT_FOUND",
            message: "cellar_item b1 is not in cellar c1",
          },
        },
      }),
    }),
  } as unknown as Client;
  const asked: unknown[] = [];
  const { undo } = captureDepsFor(client, "WINE", async (...ask) => {
    asked.push(ask);
    return { removed: 1, kept: 0, missing: 0 };
  });
  await undo({ cellarId: "c1", cellarItemId: "b1" });
  expect(asked).toEqual([["c1", ["b1"], { awaitFiling: true }]]);
});

test("Undo of an Add new puts its draft back on To finish", async () => {
  const sent: unknown[] = [];
  const client = {
    mutation: (_: unknown, variables: unknown) => ({
      toPromise: async () => {
        sent.push(variables);
        return {
          data: {
            reopenDraft: { __typename: "ItemOnboarding", cellarId: "c1" },
          },
        };
      },
    }),
  } as unknown as Client;
  const { undo } = captureDepsFor(client, "WINE", async () => ({
    removed: 1,
    kept: 0,
    missing: 0,
  }));
  await undo({ cellarId: "c1", cellarItemId: "b1", draftId: "ob-1" });
  expect(sent).toEqual([{ onboardingId: "ob-1" }]);
  // The bottle stayed: so does the draft's answer.
  const { undo: stuck } = captureDepsFor(client, "WINE", async () => null);
  await expect(
    stuck({ cellarId: "c1", cellarItemId: "b1", draftId: "ob-1" }),
  ).rejects.toThrow("Nothing was taken back. Try again.");
  expect(sent).toHaveLength(1);
});

describe("draftHref", () => {
  test("CAPTURE-9: names the kind when the read gave one", () => {
    expect(draftHref("c1", "o1", "SPIRIT")).toBe(
      "/cellars/c1/items/add?draft=o1&type=SPIRIT",
    );
    expect(draftHref("c1", "o1")).toBe("/cellars/c1/items/add?draft=o1");
  });
});
