/**
 * Read every page of a connection in two rounds: page 1, then pages 2..n at
 * once by `offset` (C4), sized from page 1's `totalCount`. A connection that
 * does not count (`totalCount: null`) falls back to the cursor walk, a page at
 * a time, as before.
 *
 * The result is what the cursor loop gave: the pages in order, stopping at
 * the first that failed (`failed: true`), and never more than `maxPages`.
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
  /** One page starting at row `offset`; `null` when the read failed. */
  byOffset: (offset: number) => Promise<P | null>;
  /** One page after a cursor; `null` when the read failed. */
  byCursor: (after: string) => Promise<P | null>;
};

export async function readAllPages<P>(
  args: ReadAllPagesArgs<P>,
): Promise<{ pages: P[]; failed: boolean }> {
  const maxPages = args.maxPages ?? Number.POSITIVE_INFINITY;
  const pages: P[] = [args.first];
  const head = args.info(args.first);
  if (!head.hasNextPage) return { pages, failed: false };

  if (head.totalCount !== null) {
    const count = Math.min(
      Math.ceil(head.totalCount / args.pageSize),
      maxPages,
    );
    const offsets: number[] = [];
    for (let page = 1; page < count; page++) {
      offsets.push(page * args.pageSize);
    }
    const rest = await Promise.all(offsets.map((at) => args.byOffset(at)));
    for (const page of rest) {
      if (page === null) return { pages, failed: true };
      pages.push(page);
    }
    return { pages, failed: false };
  }

  let info = head;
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
