/**
 * J-44 (MC-import, L7): a spreadsheet into one cellar. Two fields, each led by
 * one `CellarActor` call on the cellar the rows go into:
 *
 * - `importMatches(cellarId, rows)` — each row's catalogue look-alikes and a
 *   verdict (MATCH, CHECK, NEW), by MC-whichone's name-and-vintage rule. No
 *   model call, so it is not a model-backed field.
 * - `importCellarItems(input)` — a row with an `itemId` becomes `quantity`
 *   bottles (source `import`); a row without one becomes a draft with source
 *   `import`, which To finish lists. Idempotent on (importId, rowIndex).
 *   `CellarActor.importItems` checks every row and writes the bottles; each
 *   draft is then `ItemOnboardingActor.openImportDraft` at the id the cellar
 *   derived for it (§1.2: one writer per table).
 *
 * The contract's lists are connections here, because §1.5 allows a composite
 * list only as a connection's `edges` (`schema.test.ts`). The actor answers
 * every row in one call and the connections page over that answer in memory,
 * so a client reading all 500 asks for five aliased pages of 100
 * (`offset: 0`, `100`, …) in the same document, at no extra actor cost.
 *
 * Who may import is decided in the actor (creator or co-owner, like
 * `addItemToCellar`); the 500-row bound is checked here too, before any
 * actor runs.
 */
import type {
  ImportCandidateDto,
  ImportCellarItemsResultDto,
  ImportedRowDto,
  ImportMatchDto,
  ImportRowInput as ImportRowInputDto,
  ImportWriteRow as ImportWriteRowDto,
  TakenBackItemsDto,
} from "@cellar-assistant/contracts";
import {
  CellarActorDescriptor,
  IMPORT_MATCH_STATUSES,
  ItemOnboardingActorDescriptor,
  NotFoundError,
  offsetPage,
  ValidationError,
} from "@cellar-assistant/contracts";
import { MAX_IMPORT_ROWS } from "../limits.ts";
import { builder } from "./builder.ts";
import { ItemTypeEnum } from "./item.ts";
import { connectionFromPage, toPageArgs } from "./pagination.ts";

/** Drafts opened at once: enough to finish 500 promptly, few enough to be polite. */
const DRAFT_CONCURRENCY = 8;

/** Runs `run` over `items`, at most `width` at a time; the first failure throws. */
const inBatches = async <T, R>(
  items: readonly T[],
  width: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> => {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += width) {
    out.push(...(await Promise.all(items.slice(i, i + width).map(run))));
  }
  return out;
};

const requireImportRows = (rows: readonly unknown[]): void => {
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new ValidationError(
      `rows: at most ${MAX_IMPORT_ROWS} a call; this one has ${rows.length}`,
    );
  }
};

/* -------------------------------------------------------------------------- */
/* importMatches                                                               */
/* -------------------------------------------------------------------------- */

const ImportMatchStatusEnum = builder.enumType("ImportMatchStatus", {
  description:
    "MATCH: one catalogue item is this row — its name exactly (case and " +
    "spacing aside), its vintage where the row gave one, and its maker " +
    "where the row gave that. CHECK: look-" +
    "alikes, none sure. NEW: nothing in the catalogue looks like it.",
  values: IMPORT_MATCH_STATUSES,
});

const ImportCandidateType = builder
  .objectRef<ImportCandidateDto>("ImportCandidate")
  .implement({
    description: "A catalogue item an imported row looks like.",
    fields: (t) => ({
      itemId: t.exposeID("itemId"),
      name: t.exposeString("name"),
      itemType: t.field({
        type: ItemTypeEnum,
        resolve: (candidate) => candidate.itemType,
      }),
      vintage: t.exposeInt("vintage", {
        nullable: true,
        description:
          "The item's vintage year; null for NV or a kind with none.",
      }),
      maker: t.string({
        nullable: true,
        description: "Its own maker; null when it names none.",
        resolve: (candidate) => candidate.maker ?? null,
      }),
      score: t.exposeFloat("score", {
        description: "How alike the names are, 0 to 1.",
      }),
    }),
  });

const ImportCandidateConnection = builder.connectionObject(
  { type: ImportCandidateType, name: "ImportCandidateConnection" },
  { name: "ImportCandidateEdge" },
);

const ImportMatchType = builder
  .objectRef<ImportMatchDto>("ImportMatch")
  .implement({
    description: "One imported row's verdict.",
    fields: (t) => ({
      rowIndex: t.exposeInt("rowIndex"),
      status: t.field({
        type: ImportMatchStatusEnum,
        resolve: (match) => match.status,
      }),
      candidates: t.field({
        type: ImportCandidateConnection,
        args: { ...t.arg.connectionArgs() },
        description:
          "Best first, at most three; for MATCH the first is the match. A " +
          "connection like every list (§1.5), so one page of `first: 3`.",
        resolve: (match, args) =>
          connectionFromPage(offsetPage(match.candidates, toPageArgs(args))),
      }),
      inCellar: t.int({
        description:
          "VF-5: for a MATCH, that item's unfinished bottles already in this " +
          "cellar; 0 for any other row.",
        resolve: (match) => match.inCellar ?? 0,
      }),
      draftWaiting: t.boolean({
        description:
          "VF-5: for a row that is not a MATCH, whether a draft of yours " +
          "with this name and year is already in To finish.",
        resolve: (match) => match.draftWaiting ?? false,
      }),
    }),
  });

const ImportMatchConnection = builder.connectionObject(
  { type: ImportMatchType, name: "ImportMatchConnection" },
  { name: "ImportMatchEdge" },
);

type ImportMatches = { readonly matches: readonly ImportMatchDto[] };

const ImportMatchesType = builder
  .objectRef<ImportMatches>("ImportMatches")
  .implement({
    description:
      "Every row's verdict, in the order the rows were sent, computed once.",
    fields: (t) => ({
      totalCount: t.int({ resolve: (result) => result.matches.length }),
      matches: t.field({
        type: ImportMatchConnection,
        args: { ...t.arg.connectionArgs() },
        description:
          "Pages of at most 100 over the one answer; alias `offset` pages " +
          "to read all of them in one document.",
        resolve: (result, args) =>
          connectionFromPage(offsetPage(result.matches, toPageArgs(args))),
      }),
    }),
  });

const ImportRowInput = builder.inputType("ImportRowInput", {
  fields: (t) => ({
    rowIndex: t.int({
      required: true,
      description: "The row's place in the file; unique in the call.",
    }),
    name: t.string({ required: true }),
    itemType: t.field({
      type: ItemTypeEnum,
      required: false,
      description: "The kind the file named; omit to search all six.",
    }),
    vintage: t.int({ required: false }),
    nonVintage: t.boolean({
      required: false,
      description:
        "The file says it has no year (NV): only a drink without one is a " +
        "MATCH. Never with a `vintage`; omit where the year is just blank.",
    }),
    quantity: t.int({ required: false }),
    maker: t.string({
      required: false,
      description:
        "The maker the file named, empty for a blank cell: only that maker's " +
        "drink is a MATCH, and only one with none for a blank. Omit it where " +
        "the file has no makers, and none are compared.",
    }),
  }),
});

builder.queryField("importMatches", (t) =>
  t.field({
    type: ImportMatchesType,
    description:
      "J-44: each spreadsheet row's catalogue look-alikes, for an import " +
      "into this cellar. Yours or one you co-own; at most 500 rows.",
    errors: {},
    args: {
      cellarId: t.arg.id({ required: true }),
      rows: t.arg({ type: [ImportRowInput], required: true }),
    },
    resolve: async (_root, args, context): Promise<ImportMatches> => {
      requireImportRows(args.rows);
      const rows: ImportRowInputDto[] = args.rows.map((row) => ({
        rowIndex: row.rowIndex,
        name: row.name,
        itemType: row.itemType ?? null,
        vintage: row.vintage ?? null,
        ...(row.nonVintage === true ? { nonVintage: true } : {}),
        quantity: row.quantity ?? null,
        ...(row.maker === undefined ? {} : { maker: row.maker }),
      }));
      const matches = await context
        .actor(CellarActorDescriptor, String(args.cellarId))
        .importMatches(rows);
      return { matches };
    },
  }),
);

/* -------------------------------------------------------------------------- */
/* importCellarItems                                                           */
/* -------------------------------------------------------------------------- */

const ImportedRowType = builder
  .objectRef<ImportedRowDto>("ImportedRow")
  .implement({
    description: "What one imported row became: bottles, or a draft.",
    fields: (t) => ({
      rowIndex: t.exposeInt("rowIndex"),
      cellarItemId: t.exposeID("cellarItemId", {
        nullable: true,
        description: "The row's first bottle, for a row with an `itemId`.",
      }),
      cellarItemIds: t.exposeIDList("cellarItemIds", {
        description:
          "CAPTURE-15: every bottle the row holds, so Undo can take back the " +
          "whole import. Empty for a draft.",
      }),
      draftId: t.exposeID("draftId", {
        nullable: true,
        description:
          "The draft (an `ItemOnboarding`, source `import`), for a row with " +
          "no `itemId`.",
      }),
    }),
  });

const ImportedRowConnection = builder.connectionObject(
  { type: ImportedRowType, name: "ImportedRowConnection" },
  { name: "ImportedRowEdge" },
);

const ImportCellarItemsResultType = builder
  .objectRef<ImportCellarItemsResultDto>("ImportCellarItemsPayload")
  .implement({
    description:
      "What the import holds: a replay reports the same, having written nothing.",
    fields: (t) => ({
      added: t.exposeInt("added", { description: "Bottles in the cellar." }),
      toFinish: t.exposeInt("toFinish", {
        description: "Drafts To finish lists.",
      }),
      rows: t.field({
        type: ImportedRowConnection,
        args: { ...t.arg.connectionArgs() },
        description:
          "One per row sent, in order; pages of at most 100 (alias `offset` " +
          "pages to read all of them).",
        resolve: (result, args) =>
          connectionFromPage(offsetPage(result.rows, toPageArgs(args))),
      }),
    }),
  });

const ImportWriteRowInput = builder.inputType("ImportWriteRow", {
  fields: (t) => ({
    rowIndex: t.int({ required: true }),
    itemId: t.id({
      required: false,
      description: "The catalogue item to add; omit to save a draft instead.",
    }),
    itemType: t.field({
      type: ItemTypeEnum,
      required: false,
      description:
        "Required with an `itemId`. Omitted on a draft, To finish asks what " +
        "it is.",
    }),
    name: t.string({ required: true }),
    maker: t.string({
      required: false,
      description:
        "VF-2: the maker the file named, kept on the row's draft. No brand " +
        "is made from it until you finish the draft.",
    }),
    vintage: t.int({ required: false }),
    quantity: t.int({ required: true, description: "Bottles, 1 to 99." }),
    askWhichOne: t.boolean({
      required: false,
      description:
        "R-121: the row was a CHECK nobody answered. Its draft keeps the " +
        "look-alikes and To finish asks Which one?",
    }),
  }),
});

const ImportCellarItemsInput = builder.inputType("ImportCellarItemsInput", {
  fields: (t) => ({
    cellarId: t.id({ required: true }),
    importId: t.id({
      required: true,
      description:
        "Mint one per file: with `rowIndex` it makes each row's write " +
        "idempotent, so a retry or a second click writes nothing twice.",
    }),
    rows: t.field({ type: [ImportWriteRowInput], required: true }),
  }),
});

builder.mutationField("importCellarItems", (t) =>
  t.field({
    type: ImportCellarItemsResultType,
    description:
      "J-44: writes an import into one cellar — yours or one you co-own, at " +
      "most 500 rows. A row with an `itemId` adds that many bottles; one " +
      "without saves a draft (source `import`) to finish later. Every row is " +
      "checked before any is written, so a bad row writes nothing. Safe to " +
      "retry with the same `importId`: a row already written is not written " +
      "again.",
    errors: {},
    args: {
      input: t.arg({ type: ImportCellarItemsInput, required: true }),
    },
    resolve: async (_root, args, context) => {
      requireImportRows(args.input.rows);
      const rows: ImportWriteRowDto[] = args.input.rows.map((row) => ({
        rowIndex: row.rowIndex,
        itemId:
          row.itemId === null || row.itemId === undefined
            ? null
            : String(row.itemId),
        itemType: row.itemType ?? null,
        name: row.name,
        maker: row.maker ?? null,
        vintage: row.vintage ?? null,
        quantity: row.quantity,
        askWhichOne: row.askWhichOne ?? false,
      }));
      const cellarId = String(args.input.cellarId);
      const result = await context
        .actor(CellarActorDescriptor, cellarId)
        .importItems({ importId: String(args.input.importId), rows });
      // §1.2: the drafts are `ItemOnboardingActor`'s rows, so the cellar
      // checks every row and answers each draft's id, and each draft is then
      // opened at that id. A failure part-way leaves the bottles and the
      // drafts already opened; the retry the error invites opens the rest.
      const byIndex = new Map(rows.map((row) => [row.rowIndex, row]));
      const drafts = result.rows.flatMap((row) => {
        const input = byIndex.get(row.rowIndex);
        return row.draftId === null || input === undefined
          ? []
          : [{ draftId: row.draftId, input }];
      });
      await inBatches(drafts, DRAFT_CONCURRENCY, ({ draftId, input }) =>
        context.actor(ItemOnboardingActorDescriptor, draftId).openImportDraft({
          cellarId,
          itemType: input.itemType,
          name: input.name,
          maker: input.maker ?? null,
          vintage: input.vintage ?? null,
          quantity: input.quantity,
          askWhichOne: input.askWhichOne ?? false,
        }),
      );
      return result;
    },
  }),
);

/* -------------------------------------------------------------------------- */
/* takeBackCellarItems                                                         */
/* -------------------------------------------------------------------------- */

const TakenBackCellarItemsType = builder
  .objectRef<TakenBackItemsDto>("TakenBackCellarItems")
  .implement({
    description: "What Undo did with each bottle it named.",
    fields: (t) => ({
      removedIds: t.idList({
        resolve: (r) => [...r.removed],
        description: "Out of the cellar.",
      }),
      keptIds: t.idList({
        resolve: (r) => [...r.kept],
        description:
          "Still in it: opened, part drunk, finished or logged since.",
      }),
      missingIds: t.idList({
        resolve: (r) => [...r.missing],
        description: "Not in this cellar: moved, already out, or never in it.",
      }),
    }),
  });

builder.mutationField("takeBackCellarItems", (t) =>
  t.field({
    type: TakenBackCellarItemsType,
    description:
      "CAPTURE-15: Undo for an add of several bottles. Takes the named " +
      "bottles back out of a cellar that is yours or one you co-own, leaving " +
      "any that was opened, part drunk, finished or logged since. At most " +
      "1,000 a call. Safe to repeat: a bottle already out is `missingIds`.",
    errors: {},
    args: {
      cellarId: t.arg.id({ required: true }),
      cellarItemIds: t.arg.idList({ required: true }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(CellarActorDescriptor, String(args.cellarId))
        .takeBackItems(args.cellarItemIds.map(String)),
  }),
);

/* -------------------------------------------------------------------------- */
/* takeBackImportDrafts                                                        */
/* -------------------------------------------------------------------------- */

type TakenBackDrafts = {
  readonly removed: readonly string[];
  readonly kept: readonly string[];
  readonly missing: readonly string[];
};

const TakenBackImportDraftsType = builder
  .objectRef<TakenBackDrafts>("TakenBackImportDrafts")
  .implement({
    description: "What Undo did with each draft it named.",
    fields: (t) => ({
      removedIds: t.idList({
        resolve: (r) => [...r.removed],
        description: "Off To finish.",
      }),
      keptIds: t.idList({
        resolve: (r) => [...r.kept],
        description: "Left as they are: changed or finished since.",
      }),
      missingIds: t.idList({
        resolve: (r) => [...r.missing],
        description: "Already deleted, or not a draft of yours.",
      }),
    }),
  });

builder.mutationField("takeBackImportDrafts", (t) =>
  t.field({
    type: TakenBackImportDraftsType,
    description:
      "VF-3: Undo for an import's drafts (`ImportedRow.draftId`). Deletes " +
      "each one you have not changed or finished since; `reopenDraft` would " +
      "bring one back. Yours alone: another person's draft is `missingIds`, " +
      "a co-owner's too. At most 500 a call. Safe to repeat.",
    errors: {},
    args: { draftIds: t.arg.idList({ required: true }) },
    resolve: async (_root, args, context): Promise<TakenBackDrafts> => {
      const ids = [...new Set(args.draftIds.map(String))];
      requireImportRows(ids);
      const taken = await inBatches(ids, DRAFT_CONCURRENCY, async (id) => {
        try {
          const { outcome } = await context
            .actor(ItemOnboardingActorDescriptor, id)
            .takeBackImportDraft();
          return { id, outcome };
        } catch (cause) {
          if (cause instanceof NotFoundError) {
            return { id, outcome: "gone" as const };
          }
          throw cause;
        }
      });
      const which = (outcome: (typeof taken)[number]["outcome"]) =>
        taken.filter((one) => one.outcome === outcome).map((one) => one.id);
      return {
        removed: which("removed"),
        kept: which("kept"),
        missing: which("gone"),
      };
    },
  }),
);
