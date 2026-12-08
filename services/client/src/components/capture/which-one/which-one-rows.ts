/**
 * `Which one?`'s rows from `WhichOneQuery` (plain, `which-one-rows.test.ts`).
 * The server's order is kept: it is best first, and whatever ranks the
 * candidates later (a reranker's "same item" answer) ranks them there.
 */
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { CandidateItem } from "./file-candidate";

type CandidateNode = {
  confidence: number;
  item: {
    __typename: string;
    id: string;
    type: string;
    name: string;
    vintage?: unknown;
    brands: { edges: readonly { node: { brand: { name: string } } }[] };
    myBottles: { edges: readonly { node: { cellarId: string } }[] };
  };
};

export type WhichOneRow = {
  item: CandidateItem;
  /** The kit's meta line, `year · maker`, empty when neither is known. */
  meta: string;
  /** A bottle of it is in the target cellar: the verb is `Add one more`. */
  inCellar: boolean;
  confidence: number;
};

/** A stored vintage (`2006-01-01`) as its year; nothing for NV. */
const yearOf = (vintage: unknown): string | null => {
  if (typeof vintage !== "string") return null;
  const year = /^(\d{4})/.exec(vintage)?.[1];
  return year ?? null;
};

export const candidateRows = (
  onboarding: {
    candidates: { edges: readonly { node: CandidateNode }[] };
  },
  cellarId: string | null,
): WhichOneRow[] =>
  onboarding.candidates.edges.map(({ node }) => {
    const maker = node.item.brands.edges[0]?.node.brand.name ?? null;
    return {
      item: {
        id: node.item.id,
        type: node.item.type as ApiItemType,
        name: node.item.name,
      },
      meta: [yearOf(node.item.vintage), maker]
        .filter((part): part is string => part !== null && part !== "")
        .join(" · "),
      inCellar:
        cellarId !== null &&
        node.item.myBottles.edges.some(
          (edge) => edge.node.cellarId === cellarId,
        ),
      confidence: node.confidence,
    };
  });
