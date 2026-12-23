/**
 * MC-import through urql's hooks: the matches with `useQuery` (urql gates
 * which answer lands), the write with `useMutation`. A page of 100 rows a
 * request, because the connections page at 100.
 */
import { useEffect, useMemo, useState } from "react";
import { type CombinedError, useMutation, useQuery } from "urql";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { useReferenceOptions } from "@/components/item-api/useReferenceOptions";
import { useAskAgain } from "@/hooks/useAskAgain";
import { useReread } from "@/hooks/useReread";
import { authClient } from "@/lib/api/auth-client";
import { ReferenceOptionsQuery } from "@/lib/api/items";
import {
  type ApiFailure,
  SIGNED_OUT_MESSAGE,
  unwrapResult,
} from "@/lib/api/result";
import type { ImportRow } from "./columns";
import { MAX_IMPORT_ROWS } from "./parse";
import { chunk, type ImportSend, MAKER_MAX, type RowMatch } from "./plan";
import { ImportCellarItemsMutation, ImportMatchesQuery } from "./queries";
import { type StyleLists, styleFieldOf } from "./style";

type MatchRow = Pick<
  ImportRow,
  | "rowIndex"
  | "name"
  | "maker"
  | "itemType"
  | "vintage"
  | "nonVintage"
  | "quantity"
>;

const REFUSED = "Couldn’t check these against the catalog.";
const NOT_YOURS =
  "You can’t add to this cellar any more. Pick another one, then try again.";
export const NOT_ADDED =
  "These couldn’t be added. Check the rows, then try again.";

/** L9: a refusal in our words, never the server's (R-244). */
export const refusalWords = (
  { code, reason, message }: ApiFailure,
  other: string,
) =>
  reason === "SIGNED_OUT"
    ? message
    : code === "NOT_FOUND" || code === "FORBIDDEN"
      ? NOT_YOURS
      : other;

const toInput = (row: MatchRow, makers: boolean) => ({
  rowIndex: row.rowIndex,
  name: row.name,
  itemType: row.itemType ?? undefined,
  vintage: row.vintage ?? undefined,
  // Left out where the file didn't say it: a blank year is a question (H-179).
  ...(row.nonVintage === true ? { nonVintage: true } : {}),
  quantity: row.quantity,
  // A blank cell is sent: only a drink with no maker is then surely this one.
  ...(makers ? { maker: row.maker.slice(0, MAKER_MAX) } : {}),
});

type PageInput = ReturnType<typeof toInput>[];

type PageAnswer =
  | { state: "idle" }
  | { state: "waiting" }
  | { state: "error"; message: string }
  | { state: "done"; matches: RowMatch[] };

function usePage(cellarId: string | null, rows: PageInput | undefined) {
  const variables = { cellarId: cellarId ?? "", rows: rows ?? [] };
  const reread = useReread(ImportMatchesQuery, variables);
  const [result] = useQuery({
    query: ImportMatchesQuery,
    variables,
    pause: cellarId === null || rows === undefined || rows.length === 0,
    // VF-5: what is already in the cellar changes with every import, so a
    // second one in the same visit asks again.
    requestPolicy: "network-only",
  });
  const answer = useMemo((): PageAnswer => {
    if (cellarId === null || rows === undefined || rows.length === 0)
      return { state: "idle" };
    if (result.error !== undefined) return { state: "error", message: REFUSED };
    if (result.fetching || result.data === undefined)
      return { state: "waiting" };
    const answer = unwrapResult(result.data.importMatches, "ImportMatches");
    if (!answer.ok)
      return { state: "error", message: refusalWords(answer.error, REFUSED) };
    return {
      state: "done",
      matches: answer.data.matches.edges.map(({ node }) => ({
        rowIndex: node.rowIndex,
        status: node.status,
        inCellar: node.inCellar,
        draftWaiting: node.draftWaiting,
        candidates: node.candidates.edges.map(({ node: c }) => ({
          itemId: c.itemId,
          name: c.name,
          itemType: c.itemType,
          vintage: c.vintage ?? null,
          maker: c.maker ?? null,
          score: c.score,
        })),
      })),
    };
  }, [cellarId, rows, result]);
  return { answer, reread };
}

/**
 * R-269: a read the cellar refuses says no more than "not yours", which is
 * also its answer to nobody. Whether that is why; null until it is known.
 */
function useSignedOut(refused: boolean): boolean | null {
  const [signedOut, setSignedOut] = useState<boolean | null>(null);
  useEffect(() => {
    if (!refused) return;
    let stale = false;
    void authClient.getSession().then(({ data, error }) => {
      if (!stale) setSignedOut(error === null && data === null);
    });
    return () => {
      stale = true;
      setSignedOut(null);
    };
  }, [refused]);
  return signedOut;
}

export type MatchesState =
  | { state: "idle" | "waiting" }
  | { state: "error"; message: string; askAgain: () => void }
  | { state: "done"; matches: Map<number, RowMatch> };

/**
 * Every row's verdict, once all of its pages have answered. `makers`: the rows
 * come from a file that names them, so another maker's drink is no match
 * (R-336). Without, the catalogue goes by name and year alone.
 */
export function useImportMatches(
  cellarId: string | null,
  rows: readonly MatchRow[],
  makers = false,
): MatchesState {
  const pages = useMemo(
    () =>
      chunk(rows.slice(0, MAX_IMPORT_ROWS).map((row) => toInput(row, makers))),
    [rows, makers],
  );
  // A fixed number of hooks: one per page a file can have (500 / 100).
  const a0 = usePage(cellarId, pages[0]);
  const a1 = usePage(cellarId, pages[1]);
  const a2 = usePage(cellarId, pages[2]);
  const a3 = usePage(cellarId, pages[3]);
  const a4 = usePage(cellarId, pages[4]);
  // VI-3: the pages that failed are asked again, and only those.
  const failed = [a0, a1, a2, a3, a4].filter(
    ({ answer }) => answer.state === "error",
  );
  const { askAgain, asking } = useAskAgain(failed.length > 0, () =>
    Promise.all(failed.map(({ reread }) => reread())),
  );
  const signedOut = useSignedOut(
    failed.some(
      ({ answer }) => answer.state === "error" && answer.message === NOT_YOURS,
    ),
  );
  return useMemo((): MatchesState => {
    const all = combine(
      cellarId,
      pages.length,
      [a0.answer, a1.answer, a2.answer, a3.answer, a4.answer],
      askAgain,
    );
    if (all.state !== "error") return all;
    if (asking) return { state: "waiting" };
    if (all.message !== NOT_YOURS) return all;
    if (signedOut === null) return { state: "waiting" };
    return signedOut ? { ...all, message: SIGNED_OUT_MESSAGE } : all;
  }, [
    cellarId,
    pages.length,
    a0.answer,
    a1.answer,
    a2.answer,
    a3.answer,
    a4.answer,
    askAgain,
    asking,
    signedOut,
  ]);
}

function combine(
  cellarId: string | null,
  pageCount: number,
  answers: readonly PageAnswer[],
  askAgain: () => void,
): MatchesState {
  if (pageCount === 0 || cellarId === null) return { state: "idle" };
  const failed = answers.find((answer) => answer.state === "error");
  if (failed?.state === "error") return { ...failed, askAgain };
  if (answers.some((answer) => answer.state === "waiting"))
    return { state: "waiting" };
  const matches = new Map<number, RowMatch>();
  for (const answer of answers) {
    if (answer.state !== "done") continue;
    for (const match of answer.matches) matches.set(match.rowIndex, match);
  }
  return { state: "done", matches };
}

export type StyleListsState =
  | { state: "waiting" }
  | { state: "error"; askAgain: () => void }
  | { state: "done"; lists: StyleLists };

/** Every kind's styles, as the server has them: what a file's words can mean. */
export function useStyleLists(): StyleListsState {
  const { optionsFor, fetching, error } = useReferenceOptions();
  const reread = useReread(ReferenceOptionsQuery, {});
  const valuesOf = (type: ApiItemType) => {
    const field = styleFieldOf(type);
    return field === undefined
      ? []
      : optionsFor(field).map(({ value }) => value);
  };
  const read: StyleLists = {
    WINE: valuesOf("WINE"),
    BEER: valuesOf("BEER"),
    SPIRIT: valuesOf("SPIRIT"),
    COFFEE: valuesOf("COFFEE"),
    SAKE: valuesOf("SAKE"),
    TEA: valuesOf("TEA"),
  };
  // The same lists are the same object, so a file is sorted once.
  const text = JSON.stringify(read);
  const lists = useMemo(() => JSON.parse(text) as StyleLists, [text]);
  // A list that failed is an empty one: a wine can't be filed without its.
  const missing = lists.WINE.length === 0 || lists.SPIRIT.length === 0;
  if (!missing) return { state: "done", lists };
  return fetching && error === undefined
    ? { state: "waiting" }
    : { state: "error", askAgain: () => void reread() };
}

/** `runImport`'s sender over urql's `useMutation`. */
export function useImportSender(): ImportSend {
  const [, importItems] = useMutation(ImportCellarItemsMutation);
  return async ({ input }) => {
    const { data, error } = await importItems({
      input: {
        cellarId: input.cellarId,
        importId: input.importId,
        rows: input.rows.map((row) => ({
          rowIndex: row.rowIndex,
          itemId: row.itemId,
          itemType: row.itemType ?? undefined,
          name: row.name,
          maker: row.maker,
          vintage: row.vintage ?? undefined,
          quantity: row.quantity,
          askWhichOne: row.askWhichOne,
        })),
      },
    });
    if (error !== undefined) return transportFailure(error);
    const result = unwrapResult(
      data?.importCellarItems,
      "ImportCellarItemsPayload",
    );
    if (!result.ok)
      return { ok: false, message: refusalWords(result.error, NOT_ADDED) };
    return {
      ok: true,
      added: result.data.added,
      toFinish: result.data.toFinish,
      firstIds: result.data.rows.edges.flatMap(({ node }) =>
        node.cellarItemId == null ? [] : [node.cellarItemId],
      ),
      cellarItemIds: result.data.rows.edges.flatMap(
        ({ node }) => node.cellarItemIds,
      ),
      draftIds: result.data.rows.edges.flatMap(({ node }) =>
        node.draftId == null ? [] : [node.draftId],
      ),
    };
  };
}

const transportFailure = (_error: CombinedError) =>
  ({
    ok: false,
    message: "The import didn’t go through. Try again.",
    lost: true,
  }) as const;
