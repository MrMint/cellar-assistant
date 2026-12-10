/**
 * J-44 · MC-import: what each row becomes. A row the catalogue matched
 * (MATCH, or a match the person picked in the type table) adds that item
 * with its bottle count. Anything unsure (NEW, CHECK, "Add as new") goes to
 * To finish as a draft with source `import`: the import never guesses an
 * item silently. A draft needs a kind (`ImportWriteRow.itemType`); a row
 * with none is held back and said, not guessed.
 */
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { ImportRow } from "./columns";

export type MatchStatus = "MATCH" | "NEW" | "CHECK";

export type Candidate = {
  itemId: string;
  name: string;
  itemType: ApiItemType;
  vintage: number | null;
  score: number;
};

export type RowMatch = {
  rowIndex: number;
  status: MatchStatus;
  /** Best first, at most three; for MATCH the first is the match. */
  candidates: readonly Candidate[];
};

/** The type table's pick for a row: one of its matches, or "Add as new". */
export type RowChoice =
  | { kind: "item"; itemId: string; itemType: ApiItemType }
  | { kind: "new" };

export type RowOutcome =
  | { kind: "add"; itemId: string; itemType: ApiItemType }
  | { kind: "draft"; itemType: ApiItemType }
  /** No answer yet, or a draft with no kind to file it under. */
  | { kind: "hold"; why: "waiting" | "kind" };

export function outcomeOf(
  row: Pick<ImportRow, "itemType">,
  match: RowMatch | undefined,
  choice?: RowChoice,
): RowOutcome {
  if (choice?.kind === "item") {
    return { kind: "add", itemId: choice.itemId, itemType: choice.itemType };
  }
  if (choice?.kind === "new") {
    return row.itemType === null
      ? { kind: "hold", why: "kind" }
      : { kind: "draft", itemType: row.itemType };
  }
  if (match === undefined) return { kind: "hold", why: "waiting" };
  const first = match.candidates[0];
  if (match.status === "MATCH" && first !== undefined) {
    return { kind: "add", itemId: first.itemId, itemType: first.itemType };
  }
  const itemType = row.itemType ?? first?.itemType ?? null;
  return itemType === null
    ? { kind: "hold", why: "kind" }
    : { kind: "draft", itemType };
}

/**
 * The file's cellar (Q-30, FR-27): the carried one when the viewer may add
 * to it, else their home cellar, else the first. Only a cellar in
 * `writable` (the viewer's own or co-owned) is ever chosen, so a carried id
 * naming a friend's cellar never becomes the target. The Add dialog's
 * `defaultAddCellar` rule, kept here so the import route does not load the
 * dialog's module graph.
 */
export const targetCellarOf = (
  writable: readonly { id: string; home?: boolean }[],
  carried: string | undefined,
): string | null =>
  writable.find((cellar) => cellar.id === carried)?.id ??
  writable.find((cellar) => cellar.home === true)?.id ??
  writable[0]?.id ??
  null;

/** `ImportWriteRow`, as the mutation takes it. */
export type WriteRow = {
  rowIndex: number;
  itemId?: string;
  itemType: ApiItemType;
  name: string;
  vintage: number | null;
  quantity: number;
};

export type Plan = {
  rows: WriteRow[];
  /** Rows that add a catalogue item ("Add N to <cellar>"). */
  adds: number;
  /** Rows that become drafts ("N go to To finish"). */
  drafts: number;
  /** Rows held back: no answer yet, or no kind. */
  held: number;
};

export function planOf(
  rows: readonly ImportRow[],
  matches: ReadonlyMap<number, RowMatch>,
  choices: ReadonlyMap<number, RowChoice> = new Map(),
): Plan {
  const plan: Plan = { rows: [], adds: 0, drafts: 0, held: 0 };
  for (const row of rows) {
    const outcome = outcomeOf(
      row,
      matches.get(row.rowIndex),
      choices.get(row.rowIndex),
    );
    if (outcome.kind === "hold") {
      plan.held += 1;
      continue;
    }
    const base = {
      rowIndex: row.rowIndex,
      itemType: outcome.itemType,
      name: row.name,
      vintage: row.vintage,
      quantity: row.quantity,
    };
    if (outcome.kind === "add") {
      plan.adds += 1;
      plan.rows.push({ ...base, itemId: outcome.itemId });
    } else {
      plan.drafts += 1;
      plan.rows.push(base);
    }
  }
  return plan;
}

/** "34 match · 5 new · 3 to check" counts, over the rows answered. */
export function tallyOf(
  rows: readonly ImportRow[],
  matches: ReadonlyMap<number, RowMatch>,
): Record<MatchStatus, number> {
  const tally: Record<MatchStatus, number> = { MATCH: 0, NEW: 0, CHECK: 0 };
  for (const row of rows) {
    const match = matches.get(row.rowIndex);
    if (match !== undefined) tally[match.status] += 1;
  }
  return tally;
}

/** One page per call: MC-import's connections page at 100. */
export const IMPORT_PAGE = 100;

export function chunk<T>(list: readonly T[], size = IMPORT_PAGE): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < list.length; start += size) {
    out.push(list.slice(start, start + size));
  }
  return out;
}

export type ImportSend = (variables: {
  input: { cellarId: string; importId: string; rows: WriteRow[] };
}) => Promise<
  | { ok: true; added: number; toFinish: number; cellarItemIds: string[] }
  | { ok: false; message: string }
>;

export type ImportOutcome =
  | { ok: true; added: number; toFinish: number; cellarItemIds: string[] }
  | {
      ok: false;
      message: string;
      /** What landed before the failure; a retry with the same id adds the rest. */
      added: number;
    };

/**
 * Sends the plan into `cellarId`, a page at a time, all under one
 * `importId` so a retry writes nothing twice. Stops at the first refusal.
 * Sends nothing when there is nothing to write.
 */
export async function runImport({
  cellarId,
  importId,
  rows,
  send,
}: {
  cellarId: string;
  importId: string;
  rows: readonly WriteRow[];
  send: ImportSend;
}): Promise<ImportOutcome> {
  let added = 0;
  let toFinish = 0;
  const cellarItemIds: string[] = [];
  for (const page of chunk(rows)) {
    const result = await send({ input: { cellarId, importId, rows: page } });
    if (!result.ok) return { ok: false, message: result.message, added };
    added += result.added;
    toFinish = result.toFinish;
    cellarItemIds.push(...result.cellarItemIds);
  }
  return { ok: true, added, toFinish, cellarItemIds };
}
