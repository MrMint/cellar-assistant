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
    /** By cellar, every one counted (R-399). */
    myBottleCounts?: {
      edges: readonly {
        node: { cellarId: string; sealed: number; open: number };
      }[];
    } | null;
    images?: {
      edges: readonly { node: { file: { url: string | null } | null } }[];
    };
  };
};

export type WhichOneRow = {
  item: CandidateItem;
  /** The kit's meta line, `year · maker`, empty when neither is known. */
  meta: string;
  /** A bottle of it is in the target cellar: the verb is `Add one more`. */
  inCellar: boolean;
  /** Bottles of it in the target cellar (`1 bottle in Home Cellar`). */
  bottlesHere: number;
  confidence: number;
  /** Its catalogue photo, when it has one; else the kind's glyph. */
  photo?: string;
  /** Its year, when it has one (`2012`). */
  year?: string;
};

/** A stored vintage (`2006-01-01`) as its year; nothing for NV. */
export const yearOf = (vintage: unknown): string | null => {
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
    const year = yearOf(node.item.vintage);
    const photo = node.item.images?.edges[0]?.node.file?.url ?? null;
    const here = node.item.myBottleCounts?.edges.find(
      ({ node: count }) => count.cellarId === cellarId,
    )?.node;
    const bottlesHere = here === undefined ? 0 : here.sealed + here.open;
    return {
      ...(photo === null ? {} : { photo }),
      ...(year === null ? {} : { year }),
      bottlesHere,
      item: {
        id: node.item.id,
        type: node.item.type as ApiItemType,
        name: node.item.name,
      },
      meta: [yearOf(node.item.vintage), maker]
        .filter((part): part is string => part !== null && part !== "")
        .join(" · "),
      inCellar: bottlesHere > 0,
      confidence: node.confidence,
    };
  });

/**
 * Decisions G (`Add-bottle-duplicate` `which-one`): the one word the first
 * look-alike carries, from the duplicate check's probability that it is the
 * same item. More likely than not is `Likely`; at the sure floor (0.9, P8)
 * it is `Sure`; below an even chance no word. Never a number.
 */
export const candidateWord = (confidence: number): "Sure" | "Likely" | null =>
  confidence >= 0.9 ? "Sure" : confidence > 0.5 ? "Likely" : null;
