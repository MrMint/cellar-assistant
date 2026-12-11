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

/**
 * F-39: the actor's per-call bottle cap, `IMPORT_BOTTLES_MAX` in
 * `@cellar-assistant/contracts` (`cellars.ts`). Mirrored, not imported: the
 * package root pulls `node:crypto` into the client bundle and `cellars.ts`
 * has no subpath export. `plan.test.ts` keeps the two equal.
 */
export const IMPORT_BOTTLES_MAX = 1_000;

const bottlesIn = (rows: readonly WriteRow[]): number =>
  rows.reduce((sum, row) => sum + row.quantity, 0);

/**
 * F-39: the pages one import is sent as. A page holds at most
 * {@link IMPORT_PAGE} rows and at most {@link IMPORT_BOTTLES_MAX} bottles,
 * the actor's per-call cap, so no call is refused for its size. A row holds
 * at most 99 bottles, so a single row always fits a page.
 */
export function pagesOf(rows: readonly WriteRow[]): WriteRow[][] {
  const pages: WriteRow[][] = [];
  let page: WriteRow[] = [];
  let bottles = 0;
  for (const row of rows) {
    if (
      page.length > 0 &&
      (page.length >= IMPORT_PAGE ||
        bottles + row.quantity > IMPORT_BOTTLES_MAX)
    ) {
      pages.push(page);
      page = [];
      bottles = 0;
    }
    page.push(row);
    bottles += row.quantity;
  }
  if (page.length > 0) pages.push(page);
  return pages;
}

const count = new Intl.NumberFormat("en-US");

/**
 * F-39: said before the person sends a sheet over the per-call cap, so a
 * stop part-way (one send refused) is not a surprise. Null at or under it.
 */
export function capWarning(rows: readonly WriteRow[]): string | null {
  const bottles = bottlesIn(rows);
  if (bottles <= IMPORT_BOTTLES_MAX) return null;
  return (
    `${count.format(bottles)} bottles is more than ` +
    `${count.format(IMPORT_BOTTLES_MAX)} in one go, so they go in as ` +
    `${pagesOf(rows).length} sends`
  );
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
  for (const page of pagesOf(rows)) {
    const result = await send({ input: { cellarId, importId, rows: page } });
    if (!result.ok) return { ok: false, message: result.message, added };
    added += result.added;
    // Each page answers its own rows' drafts (F-75 reads the total).
    toFinish += result.toFinish;
    cellarItemIds.push(...result.cellarItemIds);
  }
  return { ok: true, added, toFinish, cellarItemIds };
}
