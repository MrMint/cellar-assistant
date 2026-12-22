"use client";

import { useMemo } from "react";
import { useQuery } from "urql";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import { isNotFound, unwrapResult } from "@/lib/api/result";
import { filterKindOf } from "../core/map-places";
import { listChip, type OwnPoint } from "../core/own-places";
import { MapTownPointsQuery } from "../queries";
import { listBarMeta } from "./list-bar";

/** F-191: the name and owner of the list a `/map?list=` link opened. */
export const MapListChipQuery = graphql(
  `
  query MapListChip($id: ID!) {
    me {
      id
    }
    tierList(id: $id) {
      __typename
      ... on TierList {
        id
        name
        createdById
        privacy
        itemCount
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

type TownPointNode = {
  readonly placeId: string;
  readonly lng: number;
  readonly lat: number;
  readonly town: string | null;
  readonly primaryCategory: string | null;
  readonly categories: readonly string[];
};

/** `mapTownPoints` rows as points: one place each, with its town and kind. */
export function ownPointsFrom(nodes: readonly TownPointNode[]): OwnPoint[] {
  return nodes.map((node) => ({
    lng: node.lng,
    lat: node.lat,
    count: 1,
    id: node.placeId,
    town: node.town,
    kind: filterKindOf({
      primary_category: node.primaryCategory ?? "",
      categories: [...node.categories],
    }),
  }));
}

/**
 * The places on `tierListIds`, wherever they are (F-33, F-34, F-191,
 * H5-156): `mapTownPoints` over those lists, one point per place with its
 * town. Empty while there are no lists to read.
 */
export function useOwnPlaces(tierListIds: readonly string[]): {
  points: OwnPoint[];
  loaded: boolean;
} {
  const [{ data, fetching }] = useQuery({
    query: MapTownPointsQuery,
    variables: { tierListIds: [...tierListIds] },
    pause: tierListIds.length === 0,
  });
  const answer = data?.mapTownPoints;
  const points = useMemo(() => {
    if (answer?.__typename !== "MapTownPointConnection") return [];
    return ownPointsFrom(answer.edges.map((edge) => edge.node));
  }, [answer]);
  return {
    points,
    loaded: tierListIds.length > 0 && !fetching && data !== undefined,
  };
}

/** The chip for a `/map?list=<id>` link: the list's name, and if it's yours. */
export function useListChip(listId: string | null) {
  const [{ data }] = useQuery({
    query: MapListChipQuery,
    variables: { id: listId ?? "" },
    pause: listId === null,
  });
  const list = data?.tierList?.__typename === "TierList" ? data.tierList : null;
  return listChip({ listId, list, viewerId: data?.me?.id ?? null });
}

/** What a list's map's top bar says (PLC-20): its name, who sees it, its size. */
export type MapListBar = {
  readonly id: string;
  readonly name: string;
  /** "Friends · 113 places"; null until the list is read. */
  readonly meta: string | null;
  readonly count: number | null;
  /** VL-7: the name could not be read. */
  readonly failed?: boolean;
};

/** The top bar of a `/map?list=<id>` link (PLC-20); null without one. */
export function useListBar(listId: string | null): MapListBar | null {
  const [{ data, error, fetching }] = useQuery({
    query: MapListChipQuery,
    variables: { id: listId ?? "" },
    pause: listId === null,
  });
  const list = data?.tierList?.__typename === "TierList" ? data.tierList : null;
  const failed = error !== undefined && !fetching;
  return useMemo(() => {
    if (listId === null) return null;
    if (list === null) {
      const none = { id: listId, name: "", meta: null, count: null };
      return failed ? { ...none, failed } : none;
    }
    return {
      id: listId,
      name: list.name,
      meta: listBarMeta(list.privacy, list.itemCount),
      count: list.itemCount,
    };
  }, [listId, list, failed]);
}

/**
 * VB-8: the linked list can't be opened: no such list, or not this person's
 * to see. The API answers both alike, and so does the map. Not known yet, or
 * a failed read, is neither.
 */
export function useListGone(listId: string | null): boolean {
  const [{ data }] = useQuery({
    query: MapListChipQuery,
    variables: { id: listId ?? "" },
    pause: listId === null,
  });
  if (listId === null || data === undefined) return false;
  const result = unwrapResult(data.tierList, "TierList");
  return !result.ok && isNotFound(result.error);
}
