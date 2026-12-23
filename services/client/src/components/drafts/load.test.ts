/**
 * F-71 · `/to-finish`'s server load presigns a bounded number of draft
 * photos (the first screenful), not one `file(id)` read per draft; the rest
 * are left for each row to read when it scrolls into view.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

mock.module("server-only", () => ({}));

const imageReads: string[] = [];
/** Every read, as it is asked and as it is answered. */
const reads: string[] = [];
mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async (
    document: { definitions?: { name?: { value?: string } }[] },
    variables: Record<string, unknown>,
  ) => {
    const name = document.definitions?.[0]?.name?.value ?? "";
    reads.push(`ask ${name}`);
    await new Promise((done) => setTimeout(done, 1));
    reads.push(`got ${name}`);
    if (name === "DraftImage") {
      imageReads.push(String(variables.id));
      return {
        file: {
          __typename: "File",
          id: variables.id,
          url: `u/${variables.id}`,
        },
      };
    }
    // NeedsDetails: 30 drafts, each with a photo.
    return {
      toFinishCount: 30,
      toFinish: {
        __typename: "ToFinishConnection",
        pageInfo: { hasNextPage: false, endCursor: null },
        edges: Array.from({ length: 30 }, (_, i) => ({
          node: {
            __typename: "ItemOnboarding",
            id: `d-${i}`,
            itemType: "BEER",
            status: "NEEDS_DETAILS",
            cellarId: null,
            displayName: `Beer ${i}`,
            displayMaker: null,
            draftFields: { name: `Beer ${i}` },
            confirmedFields: [],
            vintageAnswer: "UNANSWERED",
            imageId: `f-${i}`,
            imageUrl: `u/f-${i}`,
            updatedAt: "2026-11-27T00:00:00Z",
            toFinishReason: "UNFINISHED",
          },
        })),
      },
    };
  },
}));

const { loadNeedsDetails } = await import("./load");

describe("loadNeedsDetails", () => {
  test("takes every photo URL from the one page read, with no per-draft read", async () => {
    imageReads.length = 0;
    const load = await loadNeedsDetails(null);
    assert.equal(load.drafts.length, 30);
    assert.equal(imageReads.length, 0);
    assert.equal(load.drafts[0]?.imageUrl, "u/f-0");
    assert.equal(load.drafts[29]?.imageUrl, "u/f-29");
  });

  test("R-405: the counts are read after the batch, so an end between them is still to come", async () => {
    reads.length = 0;
    await loadNeedsDetails(null);
    assert.ok(reads.includes("got LastBatch"));
    assert.ok(
      reads.indexOf("got LastBatch") < reads.indexOf("ask ToFinishSummary"),
    );
  });

  test("reads the To finish list, its count and each row's reason (MC-tofinish)", async () => {
    const load = await loadNeedsDetails(null);
    assert.equal(load.count, 30);
    assert.equal(load.failed, false);
    assert.equal(load.drafts[0]?.reason, "UNFINISHED");
    // The status line's "when" (J-8).
    assert.equal(load.drafts[0]?.updatedAt, "2026-11-27T00:00:00Z");
  });
});
