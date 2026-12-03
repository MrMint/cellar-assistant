/**
 * C4: `readAllPages` gives what the cursor loop gave, in two rounds.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isOffsetUnsupported, readAllPages } from "./pages";

type Fake = {
  rows: number[];
  totalCount: number | null;
  hasNextPage: boolean;
  endCursor: string | null;
};

const ROWS = Array.from({ length: 250 }, (_, index) => index);
const SIZE = 100;

const pageAt = (offset: number, counted = true): Fake => {
  const rows = ROWS.slice(offset, offset + SIZE);
  const hasNextPage = offset + SIZE < ROWS.length;
  return {
    rows,
    totalCount: counted ? ROWS.length : null,
    hasNextPage,
    endCursor: hasNextPage ? String(offset + SIZE - 1) : null,
  };
};

const info = (page: Fake) => ({
  totalCount: page.totalCount,
  hasNextPage: page.hasNextPage,
  endCursor: page.endCursor,
});

/** The loop this replaced: cursor after cursor. */
async function cursorLoop(counted: boolean): Promise<number[]> {
  let page = pageAt(0, counted);
  const rows = [...page.rows];
  while (page.hasNextPage && page.endCursor !== null) {
    page = pageAt(Number(page.endCursor) + 1, counted);
    rows.push(...page.rows);
  }
  return rows;
}

describe("readAllPages", () => {
  test("pages 2..n go out together, by offset, and the rows match the loop", async () => {
    const offsets: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const { pages, failed } = await readAllPages<Fake>({
      first: pageAt(0),
      pageSize: SIZE,
      info,
      byOffset: async (offset) => {
        offsets.push(offset);
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5 - offset / 100));
        inFlight -= 1;
        return pageAt(offset);
      },
      byCursor: async () => {
        throw new Error("a counted connection never walks the cursor");
      },
    });
    assert.equal(failed, false);
    assert.deepEqual(offsets, [100, 200]);
    assert.equal(maxInFlight, 2);
    assert.deepEqual(
      pages.flatMap((page) => page.rows),
      await cursorLoop(true),
    );
  });

  test("one page reads nothing more", async () => {
    const only: Fake = {
      rows: [1],
      totalCount: 1,
      hasNextPage: false,
      endCursor: null,
    };
    const { pages } = await readAllPages<Fake>({
      first: only,
      pageSize: SIZE,
      info,
      byOffset: async () => {
        throw new Error("no second page");
      },
      byCursor: async () => {
        throw new Error("no second page");
      },
    });
    assert.deepEqual(pages, [only]);
  });

  test("an uncounted connection walks the cursor, as before", async () => {
    const { pages } = await readAllPages<Fake>({
      first: pageAt(0, false),
      pageSize: SIZE,
      info,
      byOffset: async () => {
        throw new Error("no count, no offsets");
      },
      byCursor: async (after) => pageAt(Number(after) + 1, false),
    });
    assert.deepEqual(
      pages.flatMap((page) => page.rows),
      await cursorLoop(false),
    );
  });

  test("a failed page stops there, keeping the pages before it", async () => {
    const { pages, failed } = await readAllPages<Fake>({
      first: pageAt(0),
      pageSize: SIZE,
      info,
      byOffset: async (offset) => (offset === 100 ? null : pageAt(offset)),
      byCursor: async () => null,
    });
    assert.equal(failed, true);
    assert.equal(pages.length, 1);
  });

  test("maxPages bounds the read, page 1 included", async () => {
    const offsets: number[] = [];
    const { pages } = await readAllPages<Fake>({
      first: pageAt(0),
      pageSize: SIZE,
      maxPages: 2,
      info,
      byOffset: async (offset) => {
        offsets.push(offset);
        return pageAt(offset);
      },
      byCursor: async () => null,
    });
    assert.deepEqual(offsets, [100]);
    assert.equal(pages.length, 2);
  });

  test("FR-1: an API without `offset` gets the cursor walk, every row", async () => {
    const after: string[] = [];
    const { pages, failed } = await readAllPages<Fake>({
      first: pageAt(0),
      pageSize: SIZE,
      info,
      byOffset: async () => {
        throw new Error(
          'GraphQL query failed: Unknown argument "offset" on field "TierList.items".',
        );
      },
      byCursor: async (cursor) => {
        after.push(cursor);
        return pageAt(Number(cursor) + 1);
      },
    });
    assert.equal(failed, false);
    assert.deepEqual(after, ["99", "199"]);
    assert.deepEqual(
      pages.flatMap((page) => page.rows),
      await cursorLoop(true),
    );
  });

  test("FR-1: any other refusal still propagates", async () => {
    await assert.rejects(
      readAllPages<Fake>({
        first: pageAt(0),
        pageSize: SIZE,
        info,
        byOffset: async () => {
          throw new Error("GraphQL query failed: socket hang up");
        },
        byCursor: async () => {
          throw new Error("not a fallback");
        },
      }),
      /socket hang up/,
    );
  });

  test("isOffsetUnsupported names only the missing-argument refusals", () => {
    assert.equal(
      isOffsetUnsupported(
        new Error('Unknown argument "offset" on field "Cellar.itemGroups".'),
      ),
      true,
    );
    assert.equal(
      isOffsetUnsupported(
        new Error('Variable "$offset" is never used in operation "X".'),
      ),
      true,
    );
    assert.equal(isOffsetUnsupported(new Error("offset out of range")), false);
  });

  test("F-3: rows added after page 1 was counted are still read", async () => {
    // Page 1 counted 250; by the time pages 2..n went out there were 310.
    const grown = Array.from({ length: 310 }, (_, index) => index);
    const grownAt = (offset: number): Fake => {
      const hasNextPage = offset + SIZE < grown.length;
      return {
        rows: grown.slice(offset, offset + SIZE),
        totalCount: grown.length,
        hasNextPage,
        endCursor: hasNextPage ? String(offset + SIZE - 1) : null,
      };
    };
    const after: string[] = [];
    const { pages, failed } = await readAllPages<Fake>({
      first: pageAt(0),
      pageSize: SIZE,
      info,
      byOffset: async (offset) => grownAt(offset),
      byCursor: async (cursor) => {
        after.push(cursor);
        return grownAt(Number(cursor) + 1);
      },
    });
    assert.equal(failed, false);
    assert.deepEqual(after, ["299"]);
    assert.deepEqual(
      pages.flatMap((page) => page.rows),
      grown,
    );
  });
});
