import "server-only";
import { type BottleBatch, LastBatchQuery, toBatch } from "@/lib/api/batch";
import { unwrapResult } from "@/lib/api/result";
import {
  StoppedBatchQuery,
  ToFinishDraftsQuery,
  type ToFinishSummary,
  ToFinishSummaryQuery,
  toSummary,
} from "@/lib/api/to-finish";
import { apiServerQuery } from "@/lib/api/urql-server";
import { ANY_NEED, FINISH_BATCHES, READY_PHOTOS } from "./finish-many";
import { type Draft, type DraftNeed, draftOf, type MenuMatch } from "./needs";
import {
  NeedsDetailsCellarQuery,
  NeedsDetailsQuery,
  ToFinishMenuMatchesQuery,
} from "./queries";

/** The API's page cap: one page holds every draft most people have. */
export const NEEDS_DETAILS_PAGE = 100;

/** `imageUrl` is the server's presigned URL (F-71: one batch, in the page read). */
export type LoadedDraft = Draft & { readonly imageUrl?: string | null };

/** What adds many at once: the server's counts, and the last batch. */
export type FinishManyLoad = {
  readonly summary: ToFinishSummary;
  /** The first ready drafts, for the panel's photos. */
  readonly ready: readonly LoadedDraft[];
  /** The newest of the day, on any device: running, or still to undo. */
  readonly batch: BottleBatch | null;
  /** LB26: an earlier one, stopped with some left. */
  readonly stopped?: BottleBatch | null;
};

export type NeedsDetailsLoad = {
  readonly count: number;
  readonly drafts: readonly LoadedDraft[];
  /** L73: scans with matches to confirm; none on one cellar's view. */
  readonly menuMatches: readonly MenuMatch[];
  readonly endCursor: string | null;
  readonly cellar: { readonly id: string; readonly name: string } | null;
  readonly failed: boolean;
  /**
   * Null on one cellar's view (the server counts every cellar as one queue),
   * and when it couldn't be read: the list then holds the ready drafts too.
   */
  readonly many: FinishManyLoad | null;
};

const loadMany = async (): Promise<FinishManyLoad | null> => {
  try {
    // R-405: the batch first. One that ends between the two reads is then
    // still running here, and its end reads the counts again; the other way
    // round it is over beside counts from before it was.
    const actions = [...FINISH_BATCHES];
    const [last, stopped] = await Promise.all([
      apiServerQuery(LastBatchQuery, { actions }),
      // The list does without it.
      apiServerQuery(StoppedBatchQuery, { actions }).catch(() => null),
    ]);
    const [counts, ready] = await Promise.all([
      apiServerQuery(ToFinishSummaryQuery, {}),
      apiServerQuery(ToFinishDraftsQuery, { ready: true, first: READY_PHOTOS }),
    ]);
    const older = stopped?.me?.stoppedBatch ?? null;
    const page = unwrapResult(ready.toFinish, "ToFinishConnection");
    const batch = last.me?.lastBatch ?? null;
    return {
      summary: toSummary(counts.toFinishSummary),
      ready: page.ok ? page.data.edges.map(({ node }) => draftOf(node)) : [],
      batch: batch === null ? null : toBatch(batch),
      stopped: older === null ? null : toBatch(older),
    };
  } catch {
    return null;
  }
};

const SESSION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `?cellar=` as a cellar id, or null for every cellar. */
export const cellarParam = (value: string | string[] | undefined) => {
  const one = Array.isArray(value) ? value[0] : value;
  return one !== undefined && SESSION_ID.test(one) ? one : null;
};

/**
 * `/to-finish`: the viewer's To finish rows (MC-tofinish), newest first (one cellar's
 * with `?cellar=`), the count across every kind, and each draft's photo.
 */
export async function loadNeedsDetails(
  cellarId: string | null,
): Promise<NeedsDetailsLoad> {
  const list = (needs: readonly DraftNeed[] | null) =>
    apiServerQuery(NeedsDetailsQuery, {
      cellarId,
      ...(needs === null ? {} : { needs: [...needs] }),
      first: NEEDS_DETAILS_PAGE,
    });
  const [many, listed, cellarData, matchData] = await Promise.all([
    cellarId === null ? loadMany() : Promise.resolve(null),
    list(cellarId === null ? ANY_NEED : null),
    cellarId === null
      ? Promise.resolve(null)
      : apiServerQuery(NeedsDetailsCellarQuery, { cellarId }),
    cellarId === null
      ? apiServerQuery(ToFinishMenuMatchesQuery, {})
      : Promise.resolve(null),
  ]);
  // No panel to hold the ready ones: they are listed with the rest.
  const data = cellarId === null && many === null ? await list(null) : listed;
  const cellarResult =
    cellarData === null ? null : unwrapResult(cellarData.cellar, "Cellar");
  const cellar =
    cellarResult?.ok === true
      ? { id: cellarResult.data.id, name: cellarResult.data.name }
      : null;
  const page = unwrapResult(data.toFinish, "ToFinishConnection");
  if (!page.ok) {
    return {
      count: 0,
      drafts: [],
      menuMatches: [],
      endCursor: null,
      cellar,
      failed: true,
      many: null,
    };
  }
  // A failed read of the matches leaves them out; the drafts still list.
  const matches =
    matchData === null
      ? null
      : unwrapResult(
          matchData.toFinishMenuMatches,
          "ToFinishMenuMatchConnection",
        );
  const menuMatches: MenuMatch[] =
    matches?.ok === true
      ? matches.data.edges.map(({ node }) => ({
          menuScanId: node.menuScanId,
          placeName: node.placeName ?? null,
          count: node.count,
          latestAt: node.latestAt,
        }))
      : [];
  const nodes = page.data.edges.map(({ node }) => node);
  return {
    count: many?.summary.total ?? data.toFinishCount,
    drafts: nodes.map((node) => draftOf(node)),
    menuMatches,
    endCursor: page.data.pageInfo.hasNextPage
      ? (page.data.pageInfo.endCursor ?? null)
      : null,
    cellar,
    failed: false,
    many,
  };
}
