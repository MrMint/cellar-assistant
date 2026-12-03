/**
 * Read every page of a connection in two rounds: page 1, then pages 2..n at
 * once by `offset` (C4), sized from page 1's `totalCount`. A connection that
 * does not count (`totalCount: null`) falls back to the cursor walk, a page at
 * a time, as before.
 *
 * The result is what the cursor loop gave: the pages in order, stopping at
 * the first that failed (`failed: true`), and never more than `maxPages`.
 * Rows that arrived after page 1 was counted are still read: when the last
 * offset page says there is more, the cursor walk carries on from it.
 *
 * Deploy order (FR-1): the client can go live before an API that knows
 * `offset`. Page 1 and the cursor pages use documents without it; when an
 * offset page is refused because the API does not know the argument, this
 * load walks the cursor from page 1 instead. That fallback can go once the API
 * with `offset` is in production everywhere.
 */
export type PageInfoOf = {
  totalCount: number | null;
  hasNextPage: boolean;
  endCursor: string | null;
};

export type ReadAllPagesArgs<P> = {
  /** Page 1, already read (it also feeds the page's title and header). */
  first: P;
  pageSize: number;
  /** Bound on pages read, page 1 included. */
  maxPages?: number;
  info: (page: P) => PageInfoOf;
  /**
   * One page starting at row `offset`; `null` when the read failed. A
   * rejection that {@link isOffsetUnsupported} recognises switches the load
   * to the cursor walk; any other rejection propagates.
   */
  byOffset: (offset: number) => Promise<P | null>;
  /** One page after a cursor; `null` when the read failed. */
  byCursor: (after: string) => Promise<P | null>;
};

/**
 * Whether `error` is the API refusing the `offset` argument (an API older
 * than C4): GraphQL validation's "Unknown argument "offset"", or the unused
 * `$offset` variable that comes with it. Deploy-order fallback (FR-1); it can
 * go once the API with `offset` is in production everywhere.
 */
export function isOffsetUnsupported(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    /Unknown argument "offset"/.test(message) ||
    /Variable "\$offset" is never used/.test(message)
  );
}

export async function readAllPages<P>(
  args: ReadAllPagesArgs<P>,
): Promise<{ pages: P[]; failed: boolean }> {
  const maxPages = args.maxPages ?? Number.POSITIVE_INFINITY;
  const head = args.info(args.first);
  if (!head.hasNextPage) return { pages: [args.first], failed: false };

  if (head.totalCount !== null) {
    const count = Math.min(
      Math.ceil(head.totalCount / args.pageSize),
      maxPages,
    );
    const offsets: number[] = [];
    for (let page = 1; page < count; page++) {
      offsets.push(page * args.pageSize);
    }
    const settled = await Promise.allSettled(
      offsets.map((at) => args.byOffset(at)),
    );
    const refused = settled.find(
      (entry): entry is PromiseRejectedResult => entry.status === "rejected",
    );
    if (refused !== undefined) {
      // FR-1 fallback: an API without `offset`. Walk the cursor from page 1.
      if (isOffsetUnsupported(refused.reason)) {
        return walkCursor(args, [args.first], maxPages);
      }
      throw refused.reason;
    }
    const pages: P[] = [args.first];
    for (const entry of settled) {
      const page = (entry as PromiseFulfilledResult<P | null>).value;
      if (page === null) return { pages, failed: true };
      pages.push(page);
    }
    // F-3: rows added since page 1 was counted; follow the last page on.
    return walkCursor(args, pages, maxPages);
  }

  return walkCursor(args, [args.first], maxPages);
}

/** The cursor walk from the last of `pages`, a page at a time. */
async function walkCursor<P>(
  args: ReadAllPagesArgs<P>,
  pages: P[],
  maxPages: number,
): Promise<{ pages: P[]; failed: boolean }> {
  let info = args.info(pages.at(-1) ?? args.first);
  while (
    info.hasNextPage &&
    info.endCursor !== null &&
    pages.length < maxPages
  ) {
    const next = await args.byCursor(info.endCursor);
    if (next === null) return { pages, failed: true };
    pages.push(next);
    info = args.info(next);
  }
  return { pages, failed: false };
}
