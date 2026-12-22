import "server-only";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { type Draft, type MenuMatch, photoOf } from "./needs";
import {
  NeedsDetailsCellarQuery,
  NeedsDetailsQuery,
  ToFinishMenuMatchesQuery,
} from "./queries";

/** The API's page cap: one page holds every draft most people have. */
export const NEEDS_DETAILS_PAGE = 100;

/** `imageUrl` is the server's presigned URL (F-71: one batch, in the page read). */
export type LoadedDraft = Draft & { readonly imageUrl?: string | null };

export type NeedsDetailsLoad = {
  readonly count: number;
  readonly drafts: readonly LoadedDraft[];
  /** L73: scans with matches to confirm; none on one cellar's view. */
  readonly menuMatches: readonly MenuMatch[];
  readonly endCursor: string | null;
  readonly cellar: { readonly id: string; readonly name: string } | null;
  readonly failed: boolean;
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
  const [data, cellarData, matchData] = await Promise.all([
    apiServerQuery(NeedsDetailsQuery, {
      cellarId,
      first: NEEDS_DETAILS_PAGE,
    }),
    cellarId === null
      ? Promise.resolve(null)
      : apiServerQuery(NeedsDetailsCellarQuery, { cellarId }),
    cellarId === null
      ? apiServerQuery(ToFinishMenuMatchesQuery, {})
      : Promise.resolve(null),
  ]);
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
    count: data.toFinishCount,
    drafts: nodes.map((node) => ({
      id: node.id,
      itemType: node.itemType,
      cellarId: node.cellarId ?? null,
      displayName: node.displayName ?? null,
      displayMaker: node.displayMaker ?? null,
      draftFields: node.draftFields,
      confirmedFields: node.confirmedFields,
      vintageAnswer: node.vintageAnswer,
      imageId: photoOf(node),
      imageUrl: node.imageUrl ?? null,
      reason: node.toFinishReason ?? null,
      readFailure: node.readFailure ?? null,
      updatedAt: node.updatedAt,
      quantity: node.quantity,
    })),
    menuMatches,
    endCursor: page.data.pageInfo.hasNextPage
      ? (page.data.pageInfo.endCursor ?? null)
      : null,
    cellar,
    failed: false,
  };
}
