/**
 * F-271: the "In view" list reads `mapInView` page by page (100 a page, the
 * server's cap), so the list holds every place the head counts. Each page is
 * its own `useQuery` (graphcache keeps each, so offline the last places stay
 * listed, F-188); these helpers chain them and join their answers.
 */

type PageInfo = {
  readonly hasNextPage: boolean;
  readonly endCursor?: string | null;
};

type InViewConnection = {
  readonly __typename: "MapInViewConnection";
  readonly totalCount?: number | null;
  readonly pageInfo: PageInfo;
  readonly edges: readonly unknown[];
};

type InViewField = { readonly __typename: string } | null | undefined;

/** One page's `useQuery` state, as far as joining needs it. */
export type InViewPageState<TField extends InViewField = InViewField> =
  | {
      readonly data?: { readonly mapInView?: TField } | null;
      readonly operation?: {
        readonly variables?: Record<string, unknown> | null;
      } | null;
    }
  | undefined;

const isConnection = (field: InViewField): field is InViewConnection =>
  field?.__typename === "MapInViewConnection";

/** Variables without the cursor, as text that does not depend on key order. */
export const inViewKey = (variables: Record<string, unknown>): string =>
  keyOf(variables);

const keyOf = (variables: Record<string, unknown>): string => {
  const { after: _after, ...view } = variables;
  return JSON.stringify(view, (_key, value: unknown) =>
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : value,
  );
};

/** The view a page was read for: its variables without the cursor. */
const viewKey = (page: InViewPageState): string | null => {
  const variables = page?.operation?.variables;
  if (variables === undefined || variables === null) return null;
  return keyOf(variables);
};

const afterOf = (page: InViewPageState): string | null => {
  const after = page?.operation?.variables?.after;
  return typeof after === "string" ? after : null;
};

/**
 * The cursor for the page after `page`, or null: when it has not answered,
 * has no next page, or was read for another view than `first` (a pan has
 * moved on and its cursor no longer belongs to this view).
 *
 * mapperf (L1, one chain per settled box): with `current`, the view the map
 * shows now, also null when `page` was read for another view than that. While
 * a new box's first page is in flight, urql still holds the old box's answers
 * for `first` and `page`, and they agree with each other; without this the old
 * chain's next page fired with the old cursor under the new box. The old
 * chain's own requests are aborted by urql's fetch exchange as each paused or
 * re-keyed `useQuery` tears its operation down.
 */
export function nextInViewCursor(
  page: InViewPageState,
  first: InViewPageState,
  current?: Record<string, unknown>,
): string | null {
  const field = page?.data?.mapInView;
  if (!isConnection(field)) return null;
  if (viewKey(page) !== viewKey(first)) return null;
  if (current !== undefined && viewKey(page) !== keyOf(current)) return null;
  return field.pageInfo.hasNextPage ? (field.pageInfo.endCursor ?? null) : null;
}

/**
 * The first page's answer with every following page's edges appended, as
 * long as each page answered for the same view and the cursor the page before
 * it gave. Undefined until the first page answers; a typed error on the first
 * page passes through as it came.
 */
export function joinInViewPages<TField extends InViewField>(
  pages: readonly InViewPageState<TField>[],
): TField | undefined {
  const [first, ...rest] = pages;
  const field = first?.data?.mapInView;
  if (field === undefined || field === null) return undefined;
  if (!isConnection(field)) return field;
  const edges = [...field.edges];
  let previous: InViewPageState = first;
  for (const page of rest) {
    const cursor = nextInViewCursor(previous, first);
    const next = page?.data?.mapInView;
    if (cursor === null || afterOf(page) !== cursor || !isConnection(next)) {
      break;
    }
    if (viewKey(page) !== viewKey(first)) break;
    edges.push(...next.edges);
    previous = page;
  }
  return { ...field, edges } as TField;
}

/**
 * Reads one later page: resolves with its `useQuery`-shaped state, and stops
 * the request when `signal` aborts (urql's fetch exchange aborts the fetch
 * when its operation is torn down).
 */
export type FetchInViewPage<TView> = (
  view: TView,
  after: string,
  signal: AbortSignal,
) => Promise<InViewPageState>;

/** What the chain holds, for the list to render. */
export type InViewChainState = {
  /** The pages after the first, in order, each answered. */
  readonly pages: readonly InViewPageState[];
  /** A page is in flight. */
  readonly loading: boolean;
  /** The last page held names a next one. */
  readonly hasMore: boolean;
};

/**
 * mapperf fix (FR-3): "In view" loads its first page when the map settles
 * (the first `useQuery`); every later page only on `loadMore()`, which the
 * list calls when it is open and scrolled near its end. So a collapsed sheet
 * costs the count and page 1, and the list has no page cap: it goes on while
 * the server names a next page.
 *
 * `reset()` with a new view drops the old chain's pages and aborts every
 * request it has in flight, so none of the old box's pages go out or land
 * after a new box (W-D5).
 */
export class InViewChain<TView = unknown> {
  private key: string | null = null;
  private view: TView | null = null;
  private cursor: string | null = null;
  private pages: InViewPageState[] = [];
  private controller: AbortController | null = null;
  private state: InViewChainState = {
    pages: [],
    loading: false,
    hasMore: false,
  };
  private readonly listeners = new Set<() => void>();

  constructor(private readonly fetchPage: FetchInViewPage<TView>) {}

  /** For `useSyncExternalStore`: called after every change. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * The view now, and the cursor its first page gave (null while that page
   * has not answered for this view, or has no next page). A new key aborts
   * and drops the old chain; the same key with a first cursor and no pages
   * yet takes the cursor.
   */
  reset(
    key: string | null,
    firstCursor: string | null,
    view: TView | null = null,
  ): void {
    if (key !== this.key) {
      this.abort();
      this.key = key;
      this.view = view;
      this.pages = [];
      this.cursor = firstCursor;
      this.emit();
      return;
    }
    if (this.pages.length === 0 && this.controller === null) {
      if (this.cursor !== firstCursor) {
        this.cursor = firstCursor;
        this.emit();
      }
    }
  }

  /** Read the next page, unless one is in flight or there is none. */
  loadMore(): void {
    if (
      this.controller !== null ||
      this.cursor === null ||
      this.key === null ||
      this.view === null
    ) {
      return;
    }
    const controller = new AbortController();
    const key = this.key;
    const after = this.cursor;
    this.controller = controller;
    this.emit();
    this.fetchPage(this.view, after, controller.signal).then(
      (page) => {
        if (controller.signal.aborted || this.key !== key) return;
        this.controller = null;
        const field = page?.data?.mapInView;
        if (isConnection(field)) {
          this.pages = [...this.pages, page];
          this.cursor = field.pageInfo.hasNextPage
            ? (field.pageInfo.endCursor ?? null)
            : null;
        }
        // An error or no answer keeps the cursor: the next scroll tries again.
        this.emit();
      },
      () => {
        if (controller.signal.aborted || this.key !== key) return;
        this.controller = null;
        this.emit();
      },
    );
  }

  /** Abort what is in flight (on a new view, or when the list goes away). */
  abort(): void {
    this.controller?.abort();
    this.controller = null;
  }

  get current(): InViewChainState {
    return this.state;
  }

  private emit(): void {
    this.state = {
      pages: this.pages,
      loading: this.controller !== null,
      hasMore: this.cursor !== null,
    };
    this.listeners.forEach((listener) => {
      listener();
    });
  }
}
