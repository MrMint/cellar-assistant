/**
 * YB-8: someone who finished every bottle is not new. Home says "No bottles
 * left", as All bottles does, and is not the first-run one.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

let finished: number | null = 0;
mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async (document: unknown) => {
    if (JSON.stringify(document).includes("HomeFinished")) {
      if (finished === null) throw new Error("down");
      return { me: { finished: { bottleCount: finished } } };
    }
    return {
      me: {
        collectionStats: {
          cellarCount: 2,
          itemCounts: {
            wine: 0,
            beer: 0,
            spirit: 0,
            coffee: 0,
            sake: 0,
            tea: 0,
          },
        },
      },
    };
  },
}));
const { CollectionLine, NewPersonGate } = await import("./sections");

const home = async (count: number | null) => {
  finished = count;
  return renderToStaticMarkup(
    <>
      {await CollectionLine({})}
      {await NewPersonGate({ first: "first", full: "full" })}
    </>,
  );
};

test("all finished: No bottles left, on the full Home", async () => {
  const html = await home(3);
  assert.match(html, /No bottles left/);
  assert.match(html, /full$/);
});

test("none ever, or a failed read: No bottles yet, on the first one", async () => {
  for (const count of [0, null]) {
    const html = await home(count);
    assert.match(html, /No bottles yet/);
    assert.match(html, /first$/);
  }
});
