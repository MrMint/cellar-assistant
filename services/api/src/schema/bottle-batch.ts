/**
 * qa2 PR 2: one tap over many bottles or drafts, and its Undo.
 *
 * Every mutation here is one call to `BottleBatchJobActor(batchId)`, at an id
 * the client mints, and answers with the batch. A batch too big for one
 * document is sent in pages under the same id: `last: false` stores a page,
 * `last: true` stores the last one and starts. A small batch is finished by
 * the time `start` answers; a bigger one is polled with `bottleBatch(id:)`.
 *
 * Rights, order and what Undo leaves alone are the actors'. What is checked
 * here is only what the input's shape cannot say: how many per call, and
 * exactly one of several fields.
 */
import type {
  BatchCall,
  BatchEntryDto,
  BottleBatchDto,
  BottleBatchPayload,
  DraftPick,
  ImportBottleRow as ImportBottleRowDto,
} from "@cellar-assistant/contracts";
import {
  BATCH_ACTIONS,
  BATCH_ADD_MAX,
  BATCH_ENTRY_CODES,
  BATCH_ENTRY_STATUSES,
  BATCH_IDS_PER_CALL,
  BATCH_ROWS_PER_CALL,
  BATCH_STATUSES,
  BATCH_UNDO_HOURS,
  BottleBatchJobActorDescriptor,
  NotFoundError,
  offsetPage,
  UserActorDescriptor,
  ValidationError,
} from "@cellar-assistant/contracts";
import type { ApiContext } from "../context.ts";
import { BatchCellarConnection } from "./batch-cellar.ts";
import { builder } from "./builder.ts";
import {
  CellarItemSourceEnum,
  ItemRefInput,
  toAddItemInput,
} from "./cellar.ts";
import { LogDrinkInput, toLogInput } from "./check-in.ts";
import { ItemTypeEnum } from "./item.ts";
import { VintageAnswerEnum } from "./item-onboarding.ts";
import { connectionFromPage, toPageArgs } from "./pagination.ts";
import { present } from "./patch.ts";
import { Viewer } from "./viewer.ts";

/* -------------------------------------------------------------------------- */
/* What a batch says                                                           */
/* -------------------------------------------------------------------------- */

const BatchActionEnum = builder.enumType("BatchAction", {
  description: "What a batch does to each of its bottles, drafts or rows.",
  values: BATCH_ACTIONS,
});

const BatchStatusEnum = builder.enumType("BatchStatus", {
  description:
    "COLLECTING: its pages are still being sent. RUNNING. STOPPED: by Stop, " +
    "the rest can go on. COMPLETED: every entry has its answer, a failed one " +
    "included. FAILED: it could not go on; `resumeBatch` tries again. " +
    "UNDOING. UNDONE.",
  values: BATCH_STATUSES,
});

const BatchEntryStatusEnum = builder.enumType("BatchEntryStatus", {
  description:
    "PENDING: not reached. DONE. SKIPPED: there was nothing to do. FAILED: " +
    "`code` says why. UNDONE: taken back by Undo. STAYED: Undo left it, " +
    "because it changed since.",
  values: BATCH_ENTRY_STATUSES,
});

const BatchEntryCodeEnum = builder.enumType("BatchEntryCode", {
  description: "Why an entry was skipped, failed or stayed.",
  values: BATCH_ENTRY_CODES,
});

type BatchEntryRow = BatchEntryDto & { readonly batchId: string };

const BatchEntryType = builder
  .objectRef<BatchEntryRow>("BatchEntry")
  .implement({
    description: "One bottle, draft or row of a batch, and what became of it.",
    fields: (t) => ({
      id: t.id({ resolve: (entry) => `${entry.batchId}:${entry.seq}` }),
      status: t.field({
        type: BatchEntryStatusEnum,
        resolve: (entry) => entry.status,
      }),
      code: t.field({
        type: BatchEntryCodeEnum,
        nullable: true,
        resolve: (entry) => entry.code,
      }),
      cellarItemId: t.exposeID("cellarItemId", { nullable: true }),
      draftId: t.exposeID("draftId", { nullable: true }),
      rowIndex: t.exposeInt("rowIndex", {
        nullable: true,
        description: "The row's place in the file, for an import.",
      }),
      bottles: t.exposeInt("bottles", {
        description: "Bottles it stands for.",
      }),
    }),
  });

const BatchEntryConnection = builder.connectionObject(
  { type: BatchEntryType, name: "BatchEntryConnection" },
  { name: "BatchEntryEdge" },
);

const BottleBatchType = builder
  .objectRef<BottleBatchDto>("BottleBatch")
  .implement({
    description:
      "One tap over many bottles or drafts: how far it is, what became of " +
      "them, and until when it can be undone. Only the person who ran it " +
      "sees it. The bottle counts add up to `bottlesTotal`, less those not " +
      "reached yet.",
    fields: (t) => ({
      id: t.exposeID("id"),
      action: t.field({
        type: BatchActionEnum,
        resolve: (batch) => batch.action,
      }),
      status: t.field({
        type: BatchStatusEnum,
        resolve: (batch) => batch.status,
      }),
      createdAt: t.expose("createdAt", { type: "DateTime" }),
      finishedAt: t.expose("finishedAt", { type: "DateTime", nullable: true }),
      undoableUntil: t.expose("undoableUntil", {
        type: "DateTime",
        nullable: true,
        description:
          `Undo works until then, ${BATCH_UNDO_HOURS} hours on. Null when ` +
          "there is nothing to undo.",
      }),
      bottlesTotal: t.exposeInt("bottlesTotal"),
      bottlesDone: t.exposeInt("bottlesDone", {
        description:
          "Bottles that are DONE now, so it falls while UNDOING as they " +
          "become undone. The whole of an undo is `bottlesDone` + " +
          "`bottlesUndone` + `bottlesStayed`.",
      }),
      bottlesFailed: t.exposeInt("bottlesFailed"),
      bottlesSkipped: t.exposeInt("bottlesSkipped"),
      bottlesUndone: t.exposeInt("bottlesUndone"),
      bottlesStayed: t.exposeInt("bottlesStayed"),
      drinksTotal: t.exposeInt("drinksTotal", {
        description: "Drafts or rows; 0 for a batch of bottles.",
      }),
      drinksDone: t.exposeInt("drinksDone"),
      draftsMade: t.exposeInt("draftsMade", {
        description: "Rows of an import that became a draft to finish.",
      }),
      draftsStayed: t.exposeInt("draftsStayed", {
        description:
          "Of those, the ones an undo left: changed since. Some may be in a " +
          "cellar by now: draftsToFinish and stayedDraftCellars say.",
      }),
      draftsToFinish: t.exposeInt("draftsToFinish", {
        description: "Of draftsStayed, the ones still on To finish.",
      }),
      stayedDraftCellars: t.field({
        type: BatchCellarConnection,
        args: { ...t.arg.connectionArgs() },
        description:
          "Of draftsStayed, where the bottles are of those since put in a " +
          "cellar, most first.",
        resolve: (batch, args) =>
          connectionFromPage(
            offsetPage(batch.stayedDraftCellars, toPageArgs(args)),
          ),
      }),
      locationsCleared: t.exposeInt("locationsCleared", {
        description:
          "Moved bottles that had a location in the old cellar and have none " +
          "in the new one.",
      }),
      cellars: t.field({
        type: BatchCellarConnection,
        args: { ...t.arg.connectionArgs() },
        description:
          "Where its bottles went, and how many, most first. MOVE: the " +
          "destination. ADD, CONFIRM_DRAFTS, IMPORT and PUT_BACK: the cellar " +
          "they are in. FINISH: the cellar they were in. While undoing and " +
          "after, it still says what the batch did.",
        resolve: (batch, args) =>
          connectionFromPage(offsetPage(batch.cellars, toPageArgs(args))),
      }),
      bottleIds: t.idList({
        description:
          "Every bottle it made or moved, at most 5,000. Leave it out of a " +
          "poll.",
        resolve: async (batch, _args, context) => [
          ...(await context
            .actor(BottleBatchJobActorDescriptor, batch.id)
            .bottleIds()),
        ],
      }),
      checkInId: t.exposeID("checkInId", {
        nullable: true,
        description: "The check-in a CHECK_IN_NEW wrote.",
      }),
      entries: t.field({
        type: BatchEntryConnection,
        args: {
          ...t.arg.connectionArgs(),
          status: t.arg({ type: [BatchEntryStatusEnum], required: false }),
        },
        description: "In the order they were sent.",
        resolve: async (batch, args, context) => {
          const page = await context
            .actor(BottleBatchJobActorDescriptor, batch.id)
            .entries({ page: toPageArgs(args), status: args.status ?? null });
          return connectionFromPage({
            ...page,
            entries: page.entries.map(({ cursor, node }) => ({
              cursor,
              node: { ...node, batchId: batch.id },
            })),
          });
        },
      }),
    }),
  });

/* -------------------------------------------------------------------------- */
/* Reading one                                                                 */
/* -------------------------------------------------------------------------- */

const batchOrNull = async (
  id: string,
  context: ApiContext,
): Promise<BottleBatchDto | null> => {
  try {
    return await context.actor(BottleBatchJobActorDescriptor, id).get();
  } catch (cause) {
    if (cause instanceof NotFoundError) return null;
    throw cause;
  }
};

builder.queryField("bottleBatch", (t) =>
  t.field({
    type: BottleBatchType,
    nullable: true,
    description:
      "A batch you ran. Null for one that does not exist, is over a week " +
      "old, or is somebody else's.",
    args: { id: t.arg.id({ required: true }) },
    resolve: (_root, args, context) => batchOrNull(String(args.id), context),
  }),
);

builder.objectField(Viewer, "stoppedBatch", (t) =>
  t.field({
    type: BottleBatchType,
    nullable: true,
    description:
      "LB26: behind `lastBatch`, the newest batch that was stopped with some " +
      "left, or is going on with those: a newer one doesn't put it out of " +
      "sight. Null when there is none, or when it is the last one itself.",
    args: {
      except: t.arg.idList({
        required: false,
        description:
          "LB47: never one of these, the ones put away on this device: the " +
          "newest of the others is named. At most 100.",
      }),
      cellarId: t.arg.id({
        required: false,
        description: "Only one that touched this cellar.",
      }),
      actions: t.arg({ type: [BatchActionEnum], required: false }),
    },
    resolve: async (viewer, args, context) => {
      const id = await context.actor(UserActorDescriptor, viewer.id).lastBatch({
        cellarId: present(args.cellarId) ? String(args.cellarId) : null,
        actions: args.actions ?? null,
        stopped: true,
        ...(present(args.except) ? { except: args.except.map(String) } : {}),
      });
      return id === null ? null : await batchOrNull(id, context);
    },
  }),
);

builder.objectField(Viewer, "lastBatch", (t) =>
  t.field({
    type: BottleBatchType,
    nullable: true,
    description:
      "The newest batch you ran in the last day that is running or can still " +
      "be undone: the result line a list shows when you come back. " +
      "SET_DRAFTS counts only when `actions` names it.",
    args: {
      cellarId: t.arg.id({
        required: false,
        description: "Only one that touched this cellar.",
      }),
      actions: t.arg({ type: [BatchActionEnum], required: false }),
    },
    resolve: async (viewer, args, context) => {
      const id = await context.actor(UserActorDescriptor, viewer.id).lastBatch({
        cellarId: present(args.cellarId) ? String(args.cellarId) : null,
        actions: args.actions ?? null,
      });
      return id === null ? null : await batchOrNull(id, context);
    },
  }),
);

/* -------------------------------------------------------------------------- */
/* Sending one                                                                 */
/* -------------------------------------------------------------------------- */

const BATCH_ID =
  "Mint it yourself, one per tap: the same id again answers with the batch " +
  "as it stands and writes nothing twice.";
const PAGE =
  "Which page this is, from 0, when the ids or rows do not fit one call.";
const LAST =
  "False stores this page and waits for more; true starts the batch.";

const requireAtMost = (
  field: string,
  values: readonly unknown[],
  most: number,
): void => {
  if (values.length > most) {
    throw new ValidationError(
      `${field}: at most ${most} a call; this one has ${values.length}`,
    );
  }
};

const requirePage = (page: number): number => {
  if (page < 0) throw new ValidationError("page: from 0");
  return page;
};

/** One page of ids, in the order given. */
const idsCall = (
  field: string,
  ids: readonly (string | number)[],
  page: number | null | undefined,
): BatchCall => {
  requireAtMost(field, ids, BATCH_IDS_PER_CALL);
  return { page: requirePage(page ?? 0), ids: ids.map(String) };
};

/** Stores the page, and starts the batch if it was the last. */
const sendPage = (
  context: ApiContext,
  batchId: string | number,
  payload: BottleBatchPayload,
  call: BatchCall,
  last: boolean | null | undefined,
): Promise<BottleBatchDto> =>
  (last ?? true)
    ? context
        .actor(BottleBatchJobActorDescriptor, String(batchId))
        .start({ payload, call })
    : context
        .actor(BottleBatchJobActorDescriptor, String(batchId))
        .collect({ payload, call });

const AddBottlesInput = builder.inputType("AddBottlesInput", {
  description:
    "`AddCellarItemInput` for several bottles alike: every field below " +
    "`quantity` is given to each of them, but `openAt` and " +
    "`percentageRemaining`, which are the first bottle's only. The rest are " +
    "sealed.",
  fields: (t) => ({
    batchId: t.id({ required: true, description: BATCH_ID }),
    cellarId: t.id({ required: true }),
    item: t.field({ type: ItemRefInput, required: true }),
    quantity: t.int({
      required: true,
      defaultValue: 1,
      description: `1 to ${BATCH_ADD_MAX}.`,
    }),
    percentageRemaining: t.float({ required: false }),
    displayImageId: t.id({ required: false }),
    openAt: t.field({ type: "DateTime", required: false }),
    emptyAt: t.field({ type: "DateTime", required: false }),
    sourceType: t.field({ type: CellarItemSourceEnum, required: false }),
    sourcePlaceId: t.id({
      required: false,
      description: "Where you got it. A place you may see.",
    }),
    sourceMenuItemId: t.id({ required: false }),
    packagedOn: t.field({ type: "Date", required: false }),
    acquiredOn: t.field({ type: "Date", required: false }),
    drinkFrom: t.field({ type: "Date", required: false }),
    drinkUntil: t.field({ type: "Date", required: false }),
    priceAmount: t.float({
      required: false,
      description: "What one bottle cost. Set with `priceCurrency`.",
    }),
    priceCurrency: t.string({
      required: false,
      description: "ISO 4217 ('EUR').",
    }),
    location: t.string({
      required: false,
      description: "At most 80 characters.",
    }),
  }),
});

builder.mutationField("addBottles", (t) =>
  t.field({
    type: BottleBatchType,
    description:
      "Puts several bottles of one drink into a cellar you may write. " +
      "`setBatchBottleCount` changes how many afterwards.",
    errors: {},
    args: { input: t.arg({ type: AddBottlesInput, required: true }) },
    resolve: (_root, { input }, context) => {
      if (input.quantity < 1 || input.quantity > BATCH_ADD_MAX) {
        throw new ValidationError(`quantity: 1 to ${BATCH_ADD_MAX}`);
      }
      const { batchId, cellarId, quantity, ...rest } = input;
      const { item, ...bottle } = toAddItemInput(rest);
      return sendPage(
        context,
        batchId,
        {
          action: "ADD",
          targetCellarId: String(cellarId),
          item,
          quantity,
          bottle,
        },
        { page: 0 },
        true,
      );
    },
  }),
);

const MoveBottlesInput = builder.inputType("MoveBottlesInput", {
  fields: (t) => ({
    batchId: t.id({ required: true, description: BATCH_ID }),
    cellarId: t.id({ required: true, description: "The cellar to move to." }),
    location: t.string({
      required: false,
      description:
        "Where they go in it, at most 80 characters. Left out, a moved " +
        "bottle has no location.",
    }),
    bottleIds: t.idList({
      required: true,
      description: `At most ${BATCH_IDS_PER_CALL} a call; from any cellars.`,
    }),
    page: t.int({ required: false, defaultValue: 0, description: PAGE }),
    last: t.boolean({ required: false, defaultValue: true, description: LAST }),
  }),
});

builder.mutationField("moveBottles", (t) =>
  t.field({
    type: BottleBatchType,
    description:
      "Moves bottles to one cellar. One already there is SKIPPED " +
      "(ALREADY_THERE); one in a cellar you may not write is FAILED " +
      "(NOT_FOUND), and the others still move.",
    errors: {},
    args: { input: t.arg({ type: MoveBottlesInput, required: true }) },
    resolve: (_root, { input }, context) =>
      sendPage(
        context,
        input.batchId,
        {
          action: "MOVE",
          targetCellarId: String(input.cellarId),
          location: input.location ?? null,
        },
        idsCall("bottleIds", input.bottleIds, input.page),
        input.last,
      ),
  }),
);

const FinishBottlesInput = builder.inputType("FinishBottlesInput", {
  fields: (t) => ({
    batchId: t.id({ required: true, description: BATCH_ID }),
    bottleIds: t.idList({
      required: true,
      description: `At most ${BATCH_IDS_PER_CALL} a call; from any cellars.`,
    }),
    page: t.int({ required: false, defaultValue: 0, description: PAGE }),
    last: t.boolean({ required: false, defaultValue: true, description: LAST }),
  }),
});

builder.mutationField("finishBottles", (t) =>
  t.field({
    type: BottleBatchType,
    description:
      "Marks bottles finished, now. It logs no drink. One finished already " +
      "is SKIPPED.",
    errors: {},
    args: { input: t.arg({ type: FinishBottlesInput, required: true }) },
    resolve: (_root, { input }, context) =>
      sendPage(
        context,
        input.batchId,
        { action: "FINISH" },
        idsCall("bottleIds", input.bottleIds, input.page),
        input.last,
      ),
  }),
);

const PutBackBottlesInput = builder.inputType("PutBackBottlesInput", {
  fields: (t) => ({
    batchId: t.id({ required: true, description: BATCH_ID }),
    bottleIds: t.idList({
      required: true,
      description: `At most ${BATCH_IDS_PER_CALL} a call; from any cellars.`,
    }),
    page: t.int({ required: false, defaultValue: 0, description: PAGE }),
    last: t.boolean({ required: false, defaultValue: true, description: LAST }),
  }),
});

builder.mutationField("putBackBottles", (t) =>
  t.field({
    type: BottleBatchType,
    description:
      "Puts finished bottles back in their cellars, at the level each had " +
      "before it was finished. One that is not finished is SKIPPED.",
    errors: {},
    args: { input: t.arg({ type: PutBackBottlesInput, required: true }) },
    resolve: (_root, { input }, context) =>
      sendPage(
        context,
        input.batchId,
        { action: "PUT_BACK" },
        idsCall("bottleIds", input.bottleIds, input.page),
        input.last,
      ),
  }),
);

const ConfirmDraftsInput = builder.inputType("ConfirmDraftsInput", {
  fields: (t) => ({
    batchId: t.id({ required: true, description: BATCH_ID }),
    only: t.idList({
      required: false,
      description: "These drafts. Left out: every ready one.",
    }),
    except: t.idList({
      required: false,
      description: "Not these, of the ready ones.",
    }),
    expectedDrinks: t.int({
      required: true,
      description:
        "How many drinks the button said. A different number now is a " +
        "ConflictError (READY_CHANGED), and nothing goes in.",
    }),
    expectedBottles: t.int({
      required: true,
      description: "How many bottles it said; the same.",
    }),
  }),
});

builder.mutationField("confirmDrafts", (t) =>
  t.field({
    type: BottleBatchType,
    description:
      "Adds your ready drafts to the cellars they name, each with its own " +
      "number of bottles. A drink the catalog lacks is created.",
    errors: {},
    args: { input: t.arg({ type: ConfirmDraftsInput, required: true }) },
    resolve: (_root, { input }, context) => {
      const only = input.only?.map(String) ?? null;
      const except = input.except?.map(String) ?? null;
      requireAtMost("only", only ?? [], BATCH_IDS_PER_CALL);
      requireAtMost("except", except ?? [], BATCH_IDS_PER_CALL);
      return sendPage(
        context,
        input.batchId,
        {
          action: "CONFIRM_DRAFTS",
          only,
          except,
          expectedDrinks: input.expectedDrinks,
          expectedBottles: input.expectedBottles,
        },
        { page: 0 },
        true,
      );
    },
  }),
);

const ImportBottleRowInput = builder.inputType("ImportBottleRow", {
  description:
    "One row of a file. With an `itemId` it is that drink; otherwise it is a " +
    "new drink, or a draft to finish when something is missing.",
  fields: (t) => ({
    rowIndex: t.int({
      required: true,
      description: "The row's place in the file; unique in the batch.",
    }),
    itemId: t.id({ required: false }),
    itemType: t.field({
      type: ItemTypeEnum,
      required: false,
      description: "Required with an `itemId`.",
    }),
    name: t.string({ required: false }),
    maker: t.string({ required: false }),
    vintage: t.int({ required: false }),
    nonVintage: t.boolean({
      required: false,
      description: "The file says it has no year.",
    }),
    style: t.string({
      required: false,
      description: "The style the file named, in its kind's own words.",
    }),
    quantity: t.int({ required: true, description: "Bottles, 1 to 99." }),
    askWhichOne: t.boolean({
      required: false,
      description:
        "Several drinks looked like it and nobody chose: keep it as a draft " +
        "that asks.",
    }),
  }),
});

const ImportBottlesInput = builder.inputType("ImportBottlesInput", {
  fields: (t) => ({
    batchId: t.id({ required: true, description: BATCH_ID }),
    cellarId: t.id({ required: true }),
    rows: t.field({
      type: [ImportBottleRowInput],
      required: true,
      description: `At most ${BATCH_ROWS_PER_CALL} a call, 500 a file.`,
    }),
    page: t.int({ required: false, defaultValue: 0, description: PAGE }),
    last: t.boolean({ required: false, defaultValue: true, description: LAST }),
  }),
});

const toImportRow = (
  row: typeof ImportBottleRowInput.$inferInput,
): ImportBottleRowDto => ({
  rowIndex: row.rowIndex,
  itemId: present(row.itemId) ? String(row.itemId) : null,
  itemType: row.itemType ?? null,
  name: row.name ?? null,
  maker: row.maker ?? null,
  vintage: row.vintage ?? null,
  nonVintage: row.nonVintage ?? false,
  style: row.style ?? null,
  quantity: row.quantity,
  askWhichOne: row.askWhichOne ?? false,
});

builder.mutationField("importBottles", (t) =>
  t.field({
    type: BottleBatchType,
    description:
      "A file into one cellar: `importCellarItems` as a batch, so it can be " +
      "stopped and undone as one. A new drink the row says enough about is " +
      "created and goes straight in; any other row becomes a draft.",
    errors: {},
    args: { input: t.arg({ type: ImportBottlesInput, required: true }) },
    resolve: (_root, { input }, context) => {
      requireAtMost("rows", input.rows, BATCH_ROWS_PER_CALL);
      return sendPage(
        context,
        input.batchId,
        { action: "IMPORT", targetCellarId: String(input.cellarId) },
        {
          page: requirePage(input.page ?? 0),
          rows: input.rows.map(toImportRow),
        },
        input.last,
      );
    },
  }),
);

const DraftKindInput = builder.inputType("DraftKindInput", {
  fields: (t) => ({
    itemType: t.field({ type: ItemTypeEnum, required: true }),
    style: t.string({
      required: false,
      description: "A style of that kind, where it must have one.",
    }),
  }),
});

const DraftYearInput = builder.inputType("DraftYearInput", {
  description: "A year, or that there is none.",
  fields: (t) => ({
    vintage: t.int({ required: false }),
    nonVintage: t.boolean({ required: false }),
  }),
});

const SetDraftsInput = builder.inputType("SetDraftsInput", {
  description: "Exactly one of `kind`, `year` and `cellarId`.",
  fields: (t) => ({
    batchId: t.id({ required: true, description: BATCH_ID }),
    draftIds: t.idList({
      required: true,
      description: `At most ${BATCH_IDS_PER_CALL}.`,
    }),
    kind: t.field({ type: DraftKindInput, required: false }),
    year: t.field({ type: DraftYearInput, required: false }),
    cellarId: t.id({ required: false }),
  }),
});

const toDraftPick = (input: typeof SetDraftsInput.$inferInput): DraftPick => {
  const { kind, year, cellarId } = input;
  const picks: DraftPick[] = [
    ...(present(kind)
      ? [{ kind: { itemType: kind.itemType, style: kind.style ?? null } }]
      : []),
    ...(present(year)
      ? [
          {
            year: {
              vintage: year.vintage ?? null,
              nonVintage: year.nonVintage ?? false,
            },
          },
        ]
      : []),
    ...(present(cellarId) ? [{ cellarId: String(cellarId) }] : []),
  ];
  const [pick] = picks;
  if (pick === undefined || picks.length > 1) {
    throw new ValidationError("give exactly one of kind, year and cellarId");
  }
  return pick;
};

builder.mutationField("setDrafts", (t) =>
  t.field({
    type: BottleBatchType,
    description:
      "Sets one thing on many of your drafts: their kind, their year, or the " +
      "cellar they go to. Undo puts back what each had.",
    errors: {},
    args: { input: t.arg({ type: SetDraftsInput, required: true }) },
    resolve: (_root, { input }, context) =>
      sendPage(
        context,
        input.batchId,
        { action: "SET_DRAFTS", pick: toDraftPick(input) },
        idsCall("draftIds", input.draftIds, 0),
        true,
      ),
  }),
);

const CheckInNewDrinkInput = builder.inputType("CheckInNewDrinkInput", {
  fields: (t) => ({
    batchId: t.id({ required: true, description: BATCH_ID }),
    draftId: t.id({ required: true }),
    checkInId: t.id({
      required: true,
      description:
        "Mint it yourself, as `logDrink`'s `id`: a retry is the same check-in.",
    }),
    itemType: t.field({ type: ItemTypeEnum, required: false }),
    fields: t.field({
      type: "JSON",
      required: false,
      description:
        "The draft's fields as the form has them now, in `SaveDraftInput." +
        "fields`' shape. Left out, the draft's own.",
    }),
    confirmedFields: t.stringList({ required: false }),
    vintageAnswer: t.field({ type: VintageAnswerEnum, required: false }),
    log: t.field({
      type: LogDrinkInput,
      required: true,
      description: "Names no `item`, `bottle` or `recipeId`.",
    }),
  }),
});

builder.mutationField("checkInNewDrink", (t) =>
  t.field({
    type: BottleBatchType,
    description:
      "Checks in a drink the catalog lacks: creates it from the draft and " +
      "logs it, with no bottle. Undo takes back both.",
    errors: {},
    args: { input: t.arg({ type: CheckInNewDrinkInput, required: true }) },
    resolve: (_root, { input }, context) => {
      const { log } = input;
      if (present(log.item) || present(log.bottle) || present(log.recipeId)) {
        throw new ValidationError(
          "log: the drink is the draft's; leave out item, bottle and recipeId",
        );
      }
      return sendPage(
        context,
        input.batchId,
        {
          action: "CHECK_IN_NEW",
          draftId: String(input.draftId),
          itemType: input.itemType ?? null,
          fields: input.fields ?? null,
          confirmedFields: input.confirmedFields ?? null,
          vintageAnswer: input.vintageAnswer ?? null,
          checkInId: String(input.checkInId),
          log: toLogInput(log),
        },
        { page: 0 },
        true,
      );
    },
  }),
);

/* -------------------------------------------------------------------------- */
/* Changing one                                                                */
/* -------------------------------------------------------------------------- */

builder.mutationField("setBatchBottleCount", (t) =>
  t.field({
    type: BottleBatchType,
    description:
      '"Make it 6": how many bottles an ADD, or a CONFIRM_DRAFTS of one ' +
      "draft, put in. It adds the missing ones to the same batch, or takes " +
      "out the newest.",
    errors: {},
    args: {
      batchId: t.arg.id({ required: true }),
      quantity: t.arg.int({
        required: true,
        description: `1 to ${BATCH_ADD_MAX}.`,
      }),
    },
    resolve: (_root, args, context) => {
      if (args.quantity < 1 || args.quantity > BATCH_ADD_MAX) {
        throw new ValidationError(`quantity: 1 to ${BATCH_ADD_MAX}`);
      }
      return context
        .actor(BottleBatchJobActorDescriptor, String(args.batchId))
        .setBottleCount({ quantity: args.quantity });
    },
  }),
);

builder.mutationField("stopBatch", (t) =>
  t.field({
    type: BottleBatchType,
    description:
      "Stops it after the bottles being written. What went in stays, and " +
      "`undoBatch` or `resumeBatch` may follow.",
    errors: {},
    args: { id: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context.actor(BottleBatchJobActorDescriptor, String(args.id)).cancel(),
  }),
);

builder.mutationField("resumeBatch", (t) =>
  t.field({
    type: BottleBatchType,
    description:
      "Goes on with a stopped batch, or tries the failed ones again.",
    errors: {},
    args: {
      id: t.arg.id({ required: true }),
      retryFailed: t.arg.boolean({
        required: false,
        defaultValue: false,
        description:
          "Try the FAILED ones again too, except those not found (NOT_FOUND).",
      }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(BottleBatchJobActorDescriptor, String(args.id))
        .resume({ retryFailed: args.retryFailed ?? false }),
  }),
);

builder.mutationField("undoBatch", (t) =>
  t.field({
    type: BottleBatchType,
    description:
      "Takes back what the batch did. A bottle or draft changed since stays " +
      "as it is and is counted in `bottlesStayed`. A ConflictError while it " +
      `runs (BATCH_RUNNING) and after ${BATCH_UNDO_HOURS} hours ` +
      "(BATCH_EXPIRED); again on an undone batch, it answers the same.",
    errors: {},
    args: { id: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context.actor(BottleBatchJobActorDescriptor, String(args.id)).undo(),
  }),
);
