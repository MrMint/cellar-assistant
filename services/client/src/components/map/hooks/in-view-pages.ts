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

/** The view a page was read for: its variables without the cursor. */
const viewKey = (page: InViewPageState): string | null => {
  const variables = page?.operation?.variables;
  if (variables === undefined || variables === null) return null;
  const { after: _after, ...view } = variables;
  return JSON.stringify(view);
};

const afterOf = (page: InViewPageState): string | null => {
  const after = page?.operation?.variables?.after;
  return typeof after === "string" ? after : null;
};

/**
 * The cursor for the page after `page`, or null: when it has not answered,
 * has no next page, or was read for another view than `first` (a pan has
 * moved on and its cursor no longer belongs to this view).
 */
export function nextInViewCursor(
  page: InViewPageState,
  first: InViewPageState,
): string | null {
  const field = page?.data?.mapInView;
  if (!isConnection(field)) return null;
  if (viewKey(page) !== viewKey(first)) return null;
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
