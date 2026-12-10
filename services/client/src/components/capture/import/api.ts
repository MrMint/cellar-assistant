/**
 * MC-import through the URQL client: matches and the write, a page of 100
 * rows a call (the connections page at 100).
 */
import type { Client } from "urql";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { unwrapResult } from "@/lib/api/result";
import type { ImportRow } from "./columns";
import { chunk, type ImportSend, type RowMatch } from "./plan";
import { ImportCellarItemsMutation, ImportMatchesQuery } from "./queries";

export type MatchesOutcome =
  | { ok: true; matches: Map<number, RowMatch> }
  | { ok: false; message: string };

const REFUSED = "Couldn’t check these against the catalogue. Try again.";

export async function fetchMatches(
  client: Pick<Client, "query">,
  cellarId: string,
  rows: readonly Pick<
    ImportRow,
    "rowIndex" | "name" | "itemType" | "vintage" | "quantity"
  >[],
): Promise<MatchesOutcome> {
  const matches = new Map<number, RowMatch>();
  for (const page of chunk(rows)) {
    const { data, error } = await client
      .query(
        ImportMatchesQuery,
        {
          cellarId,
          rows: page.map((row) => ({
            rowIndex: row.rowIndex,
            name: row.name,
            itemType: row.itemType ?? undefined,
            vintage: row.vintage ?? undefined,
            quantity: row.quantity,
          })),
        },
        { requestPolicy: "network-only" },
      )
      .toPromise();
    if (error !== undefined) return { ok: false, message: REFUSED };
    const result = unwrapResult(data?.importMatches, "ImportMatches");
    if (!result.ok) return { ok: false, message: result.error.message };
    for (const { node } of result.data.matches.edges) {
      matches.set(node.rowIndex, {
        rowIndex: node.rowIndex,
        status: node.status,
        candidates: node.candidates.edges.map(({ node: c }) => ({
          itemId: c.itemId,
          name: c.name,
          itemType: c.itemType as ApiItemType,
          vintage: c.vintage ?? null,
          score: c.score,
        })),
      });
    }
  }
  return { ok: true, matches };
}

/** `runImport`'s sender over the client. */
export const importSender =
  (client: Pick<Client, "mutation">): ImportSend =>
  async ({ input }) => {
    const { data, error } = await client
      .mutation(ImportCellarItemsMutation, {
        input: {
          cellarId: input.cellarId,
          importId: input.importId,
          rows: input.rows.map((row) => ({
            rowIndex: row.rowIndex,
            itemId: row.itemId,
            itemType: row.itemType,
            name: row.name,
            vintage: row.vintage ?? undefined,
            quantity: row.quantity,
          })),
        },
      })
      .toPromise();
    if (error !== undefined) {
      return { ok: false, message: "The import didn’t go through. Try again." };
    }
    const result = unwrapResult(
      data?.importCellarItems,
      "ImportCellarItemsPayload",
    );
    if (!result.ok) return { ok: false, message: result.error.message };
    return {
      ok: true,
      added: result.data.added,
      toFinish: result.data.toFinish,
      cellarItemIds: result.data.rows.edges.flatMap(({ node }) =>
        node.cellarItemId == null ? [] : [node.cellarItemId],
      ),
    };
  };
