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
  /** Whose drink it is, where the catalogue says (R-336). */
  maker?: string | null;
  score: number;
};

export type RowMatch = {
  rowIndex: number;
  status: MatchStatus;
  /** Best first, at most three; for MATCH the first is the match. */
  candidates: readonly Candidate[];
  /** VF-5: a match's bottles already in the chosen cellar. */
  inCellar?: number;
  /** VF-5: a draft with this name and year is already in To finish. */
  draftWaiting?: boolean;
};

/** The type table's pick for a row: one of its matches, or "Add as new". */
export type RowChoice =
  { kind: "item"; itemId: string; itemType: ApiItemType } | { kind: "new" };

export type RowOutcome =
  | { kind: "add"; itemId: string; itemType: ApiItemType }
  /** `ask`: the catalogue was unsure, so To finish asks "Which one?" (R-121). */
  | { kind: "draft"; itemType: ApiItemType | null; ask?: true }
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
  // With a look-alike to choose from, the choice says the kind: none is guessed.
  if (match.status === "CHECK") {
    return { kind: "draft", itemType: row.itemType, ask: true };
  }
  return row.itemType === null
    ? { kind: "hold", why: "kind" }
    : { kind: "draft", itemType: row.itemType };
}

/** `ImportWriteRow`, as the mutation takes it. */
export type WriteRow = {
  rowIndex: number;
  itemId?: string;
  /** Null only on a draft nobody named a kind for (V2-1). */
  itemType: ApiItemType | null;
  name: string;
  /** VF-2: the file's maker, for a row that becomes a draft. */
  maker?: string;
  vintage: number | null;
  quantity: number;
  /** R-121: the draft asks "Which one?" of the preview's look-alikes. */
  askWhichOne?: true;
};

/**
 * The actor's bound on a name (`lib/cellar-import.ts`), counted as it does:
 * trimmed, each run of spaces one. A longer one is refused with its whole
 * page, so it never goes (R-244).
 */
export const IMPORT_NAME_MAX = 500;
export const nameTooLong = (name: string): boolean =>
  name.trim().replace(/\s+/g, " ").length > IMPORT_NAME_MAX;

/** "row 14", "rows 14 and 20", "rows 3, 4, 5 and 9 more". */
export const rowsWords = (numbers: readonly number[]): string => {
  const named = numbers.length > 4 ? numbers.slice(0, 3) : numbers;
  const last =
    named.length < numbers.length
      ? `${numbers.length - named.length} more`
      : named.length > 1
        ? String(named.at(-1))
        : null;
  const first = named.length < numbers.length ? named : named.slice(0, -1);
  return numbers.length === 1
    ? `row ${numbers[0]}`
    : `rows ${first.join(", ")} and ${last}`;
};

/** The API's bound: a longer cell is a note, not a maker. */
export const MAKER_MAX = 500;

/** What a row that becomes a draft takes with it. */
const draftExtras = (row: ImportRow, outcome: RowOutcome) => ({
  ...(row.maker === "" ? {} : { maker: row.maker.slice(0, MAKER_MAX) }),
  ...(outcome.kind === "draft" && outcome.ask === true
    ? { askWhichOne: true as const }
    : {}),
});

export type Plan = {
  rows: WriteRow[];
  /** Rows that add a catalogue item. */
  adds: number;
  /** The bottles those rows add ("Add N to <cellar>", V1-31). */
  bottles: number;
  /** Rows that become drafts ("N go to To finish"). */
  drafts: number;
  /** Rows held back: no answer yet, or no kind. */
  held: number;
  /** Of those, the ones with no kind: left out until they get one (VF-1). */
  noKind: number;
};

export function planOf(
  rows: readonly ImportRow[],
  matches: ReadonlyMap<number, RowMatch>,
  choices: ReadonlyMap<number, RowChoice> = new Map(),
): Plan {
  const plan: Plan = {
    rows: [],
    adds: 0,
    bottles: 0,
    drafts: 0,
    held: 0,
    noKind: 0,
  };
  for (const row of rows) {
    const outcome = outcomeOf(
      row,
      matches.get(row.rowIndex),
      choices.get(row.rowIndex),
    );
    if (outcome.kind === "hold") {
      plan.held += 1;
      if (outcome.why === "kind") plan.noKind += 1;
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
      plan.bottles += row.quantity;
      plan.rows.push({ ...base, itemId: outcome.itemId });
    } else {
      plan.drafts += 1;
      plan.rows.push({ ...base, ...draftExtras(row, outcome) });
    }
  }
  return plan;
}

/**
 * V2-1: every typed row as a draft, for a table closed before it was added.
 * A match the person hadn't added yet is kept as they typed it, with the
 * catalogue's kind; a row nobody named a kind for is kept with none.
 */
export function draftsOf(
  rows: readonly ImportRow[],
  matches: ReadonlyMap<number, RowMatch>,
  choices: ReadonlyMap<number, RowChoice> = new Map(),
): WriteRow[] {
  return rows.map((row) => {
    const outcome = outcomeOf(
      row,
      matches.get(row.rowIndex),
      choices.get(row.rowIndex),
    );
    return {
      rowIndex: row.rowIndex,
      itemType: outcome.kind === "hold" ? row.itemType : outcome.itemType,
      name: row.name,
      vintage: row.vintage,
      quantity: row.quantity,
      ...draftExtras(row, outcome),
    };
  });
}

/** "1 goes to To finish", "2 go to To finish" (CAPTURE-51). */
export const goesToFinish = (drafts: number): string =>
  `${drafts} ${drafts === 1 ? "goes" : "go"} to To finish`;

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

/** Each row's last send, by row: rows with one number went in one page. */
export type SentIn = ReadonlyMap<number, number>;

/**
 * R-159: the pages of a send under an import that was sent before. The actor
 * writes a page whole or, when it holds any of it already, not at all, so a
 * row never shares a page with one it wasn't sent with: a row that joins
 * later (a kind picked) goes in a page after them, and moves nobody.
 */
export function resendPagesOf(
  rows: readonly WriteRow[],
  sentIn: SentIn,
): WriteRow[][] {
  const together = new Map<number, WriteRow[]>();
  const unsent: WriteRow[] = [];
  for (const row of rows) {
    const sent = sentIn.get(row.rowIndex);
    if (sent === undefined) unsent.push(row);
    else together.set(sent, [...(together.get(sent) ?? []), row]);
  }
  return [...together.values(), unsent].flatMap(pagesOf);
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
  | ({ ok: true } & Landed)
  /** `lost`: no answer came, so the page may be in all the same. */
  | { ok: false; message: string; lost?: true }
>;

/** What a send wrote, or a replay found held. */
export type Landed = {
  added: number;
  toFinish: number;
  /** Each added row's first bottle: one per row that landed. */
  firstIds: string[];
  /** Every bottle added, for Undo (CAPTURE-15). */
  cellarItemIds: string[];
  /** Every draft kept in To finish. */
  draftIds: string[];
};

export type ImportOutcome =
  | ({ ok: true } & Landed)
  | {
      ok: false;
      message: string;
      lost?: true;
      /** What landed before the failure; a retry with the same id adds the rest. */
      landed: Landed;
      /** The rows of the pages that were answered. */
      rows: number[];
    };

/** What a send that stopped part-way put in, over every try (R-240). */
export type Part = {
  landed: Landed;
  /** The rows it settled: the rest are still to add. */
  rows: ReadonlySet<number>;
  /** The page it stopped at got no answer. */
  lost: boolean;
};

const union = (a: readonly string[], b: readonly string[]) => [
  ...new Set([...a, ...b]),
];

/** Two tries at one import: a replayed page answers with the ids it has. */
export const landedWith = (was: Landed | undefined, now: Landed): Landed => {
  if (was === undefined) return now;
  const cellarItemIds = union(was.cellarItemIds, now.cellarItemIds);
  const draftIds = union(was.draftIds, now.draftIds);
  return {
    added: cellarItemIds.length,
    toFinish: draftIds.length,
    firstIds: union(was.firstIds, now.firstIds),
    cellarItemIds,
    draftIds,
  };
};

/** The plan's rows that are still to add after a send stopped part-way. */
export function restOf(plan: Plan, part: Part | null): Plan {
  if (part === null) return plan;
  const rows = plan.rows.filter((row) => !part.rows.has(row.rowIndex));
  const adding = rows.filter((row) => row.itemId !== undefined);
  return {
    ...plan,
    rows,
    adds: adding.length,
    bottles: bottlesIn(adding),
    drafts: rows.length - adding.length,
  };
}

const countOf = (n: number, of: string) =>
  `${count.format(n)} ${of}${n === 1 ? "" : "s"}`;

/** "100 bottles are in Home Cellar. Still to add: 148 bottles." */
export const partWords = (
  { landed }: Part,
  rest: Plan,
  cellarName: string,
): string => {
  const are = (n: number) => (n === 1 ? "is" : "are");
  const { added, toFinish } = landed;
  const left = [
    ...(rest.bottles > 0 ? [countOf(rest.bottles, "bottle")] : []),
    ...(rest.drafts > 0 ? [`${count.format(rest.drafts)} for To finish`] : []),
  ];
  return [
    [
      ...(added > 0
        ? [`${countOf(added, "bottle")} ${are(added)} in ${cellarName}`]
        : []),
      ...(toFinish > 0
        ? [`${countOf(toFinish, "draft")} ${are(toFinish)} in To finish`]
        : []),
    ].join(" and "),
    ...(left.length > 0 ? [`Still to add: ${left.join(" and ")}`] : []),
  ]
    .map((sentence) => `${sentence}.`)
    .join(" ");
};

/**
 * Sends the plan into `cellarId`, a page at a time, all under one
 * `importId` so a retry writes nothing twice. Stops at the first refusal.
 * Sends nothing when there is nothing to write.
 */
export async function runImport({
  cellarId,
  importId,
  again = new Map(),
  rows,
  send,
  sentIn = new Map(),
  onSend,
}: {
  cellarId: string;
  importId: string;
  /** Rows sent under an import of their own: their first was undone (R-240). */
  again?: ReadonlyMap<number, string>;
  rows: readonly WriteRow[];
  send: ImportSend;
  /** What this import sent before; `onSend` gets it with this send's pages. */
  sentIn?: SentIn;
  onSend?: (sentIn: SentIn) => void;
}): Promise<ImportOutcome> {
  let added = 0;
  let toFinish = 0;
  const firstIds: string[] = [];
  const cellarItemIds: string[] = [];
  const draftIds: string[] = [];
  const pages = resendPagesOf(rows, sentIn);
  // Said before the first goes, so it is kept however the send ends.
  const next = Math.max(0, ...sentIn.values()) + 1;
  onSend?.(
    new Map([
      ...sentIn,
      ...pages.flatMap((page, at) =>
        page.map((row) => [row.rowIndex, next + at] as const),
      ),
    ]),
  );
  const answered: number[] = [];
  for (const page of pages) {
    const result = await send({
      input: {
        cellarId,
        // A page's rows were sent, and undone, together.
        importId: again.get(page[0]?.rowIndex ?? -1) ?? importId,
        rows: page,
      },
    });
    if (!result.ok) {
      return {
        ...result,
        landed: { added, toFinish, firstIds, cellarItemIds, draftIds },
        rows: answered,
      };
    }
    answered.push(...page.map((row) => row.rowIndex));
    added += result.added;
    // Each page answers its own rows' drafts (F-75 reads the total).
    toFinish += result.toFinish;
    firstIds.push(...result.firstIds);
    cellarItemIds.push(...result.cellarItemIds);
    draftIds.push(...result.draftIds);
  }
  return { ok: true, added, toFinish, firstIds, cellarItemIds, draftIds };
}
