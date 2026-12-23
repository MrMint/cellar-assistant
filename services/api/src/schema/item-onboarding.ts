/**
 * `ItemOnboarding` — B2 (migration plan §2.1 `ItemOnboardingActor`, §8.5).
 *
 * Two mutations and one query, all on one actor keyed by the onboarding id.
 *
 * **`startItemOnboarding` is slow on purpose.** §8.5 names it one of only two
 * request-driven long operations in the system (the other is place creation):
 * the user is waiting on a model, so the call is allowed to take up to 120
 * seconds, and the actor key confines that wait to one onboarding rather than
 * to a user or an item. Set the API's actor-invocation timeout accordingly.
 *
 * `confirmItemOnboarding` fans out to four actors — see the actor's module doc
 * for which two are synchronous and which two go through the outbox — and is
 * idempotent end to end: calling it twice yields one item, one brand and one
 * cellar item.
 */
import { randomUUID } from "node:crypto";
import type {
  ConfirmOnboardingInput as ConfirmOnboardingInputType,
  ItemOnboardingDto,
  ItemRef,
  ResolveOnboardingResultDto,
  SaveDraftFields,
  SaveDraftInput as SaveDraftInputType,
  ToFinishArgs,
  ToFinishMenuMatchDto,
  ToFinishReason,
  ToFinishRowDto,
  ToFinishSummaryDto,
} from "@cellar-assistant/contracts";
import {
  ConflictError,
  DRAFT_IMAGE_BATCH_MAX_IDS,
  DRAFT_NEEDS,
  DraftsCollectionActorDescriptor,
  draftImageBatchActorId,
  draftNeedOf,
  duplicateCheckedOf,
  ITEM_ATTRIBUTE_KEY,
  ItemOnboardingActorDescriptor,
  isKindUnknown,
  isWhichOne,
  itemActorId,
  itemAttributeSpec,
  NON_VINTAGE,
  ONBOARDING_CANDIDATES_MAX,
  ONBOARDING_SOURCES,
  ONBOARDING_STATUSES,
  offsetPage,
  onboardingCandidatesOf,
  parseItemActorId,
  REFUSED_ITEMS_KEY,
  REVERSE_EDGE_MAX_PARENTS,
  readDefaultsOf,
  smartTitleCase,
  storedCandidatesOf,
  TO_FINISH_REASONS,
  toFinishReasonOf,
  ValidationError,
  VINTAGE_ANSWERS,
  viewerCollectionActorId,
} from "@cellar-assistant/contracts";
import DataLoader from "dataloader";
import type { ApiContext } from "../context.ts";
import { BatchCellarConnection } from "./batch-cellar.ts";
import { builder } from "./builder.ts";
import { type FinishedDraft, finishDraft } from "./finish-draft.ts";
import { ItemInterface, ItemTypeEnum } from "./item.ts";
import { connectionFromPage, toPageArgs } from "./pagination.ts";
import { present } from "./patch.ts";
import { PlaceStubType } from "./tier-list.ts";
import { Viewer } from "./viewer.ts";

const OnboardingStatusEnum = builder.enumType("OnboardingStatus", {
  description:
    "`item_onboardings.status`. Plain `text` in the database with no check " +
    "constraint, so this enum is the convention rather than an enforced " +
    "domain. `START` is the column default; `COMPLETED` is what the old " +
    "`getItemDefaults` wrote; `CONFIRMED` and `FAILED` are B2 additions for " +
    "two states the old flow had nowhere to record. `MATCHED` closes a " +
    "session whose bottle was an item the catalogue already held " +
    "(`closeItemOnboarding`): nothing was created from it. `NEEDS_DETAILS` " +
    "is a draft set aside with Finish later (`saveDraft`); `DISCARDED` is a " +
    "draft its owner deleted (`discardDraft`), listed and counted nowhere.",
  values: ONBOARDING_STATUSES,
});

const ToFinishReasonEnum = builder.enumType("ToFinishReason", {
  description:
    "MC-tofinish: why a To finish row blocks landing — one reason, first " +
    "match wins. `FAILED_PHOTO`: the label read failed on a photo you never " +
    "retried. `WHICH_ONE`: the read matched two to four catalogue items " +
    "(`ItemOnboarding.candidates`) and you have not picked one " +
    "(`resolveItemOnboardingCandidate`). `UNKNOWN_KIND`: the read named no " +
    "kind of drink. " +
    "`UNFINISHED`: a draft you set aside with Finish later.",
  values: TO_FINISH_REASONS,
});

/**
 * F-79 (WALK-A-R2-1): why a failed label read failed, which the onboarding
 * actor keeps in the `FAILED` row's own `read_failure` column (F-84, FR-12:
 * never in `defaults`).
 */
const READ_FAILURES = ["PHOTO", "READER"] as const;
type ReadFailure = (typeof READ_FAILURES)[number];

const ReadFailureEnum = builder.enumType("ReadFailure", {
  description:
    "F-79: why a label read failed. `PHOTO`: the photo held nothing to " +
    "read, or could not be used — a sharper photo may read. `READER`: the " +
    "reader failed or could not be reached; the photo was not the problem.",
  values: READ_FAILURES,
});

export const readFailureOf = (
  onboarding: Pick<ItemOnboardingDto, "status" | "readFailure">,
): ReadFailure | null =>
  onboarding.status === "FAILED"
    ? (READ_FAILURES.find((failure) => failure === onboarding.readFailure) ??
      null)
    : null;

/**
 * `ItemOnboarding.toFinishReason`. A row from `toFinish` carries its reason.
 * Any other `NEEDS_DETAILS` row's follows from the row alone; a `FAILED` one
 * with a photo needs the viewer's other rows (L26), so it asks the viewer's
 * `DraftsCollectionActor` — rare: only a failed session read on its own.
 */
const toFinishReasonField = async (
  onboarding: ItemOnboardingDto & { readonly reason?: ToFinishReason },
  context: ApiContext,
): Promise<ToFinishReason | null> => {
  if (onboarding.reason !== undefined) return onboarding.reason;
  if (onboarding.status !== "FAILED") {
    return toFinishReasonOf(onboarding, false);
  }
  const viewerId = context.ctx.viewerId;
  if (onboarding.frontLabelImageId === null || viewerId === null) return null;
  const rows = await context
    .actor(DraftsCollectionActorDescriptor, viewerCollectionActorId(viewerId))
    .toFinish(needsDetailsArgs(onboarding.cellarId));
  return rows.find((row) => row.id === onboarding.id)?.reason ?? null;
};

/**
 * H-133 (F-71): one `draftImageUrls` call per request for every draft
 * picture the response shows (the avatar batch's shape, F-89): a page of
 * Needs details is one actor turn, not one file query per row. Keyed by the
 * request, so a loader never outlives it or crosses viewers.
 */
const draftImageBatchByRequest = new WeakMap<
  ApiContext,
  DataLoader<string, string | null>
>();

const draftImageUrlOf = (
  context: ApiContext,
  onboarding: ItemOnboardingDto,
): Promise<string | null> | null => {
  const viewerId = context.ctx.viewerId;
  if (onboarding.imageId === null || viewerId === null) return null;
  let loader = draftImageBatchByRequest.get(context);
  if (loader === undefined) {
    loader = new DataLoader<string, string | null>(
      async (onboardingIds) => {
        const targets = await context
          .actor(
            ItemOnboardingActorDescriptor,
            draftImageBatchActorId(viewerId),
          )
          .draftImageUrls({ onboardingIds });
        return onboardingIds.map((_id, index) => targets[index]?.url ?? null);
      },
      { maxBatchSize: DRAFT_IMAGE_BATCH_MAX_IDS },
    );
    draftImageBatchByRequest.set(context, loader);
  }
  return loader.load(onboarding.id);
};

const ItemOnboardingSourceEnum = builder.enumType("ItemOnboardingSource", {
  description:
    "J-44: `item_onboardings.source` — how the session began. Lower case, " +
    "like `CellarItemSource`, whose `import` it mirrors.",
  values: ONBOARDING_SOURCES,
});

export const VintageAnswerEnum = builder.enumType("VintageAnswer", {
  description:
    "SV-B: a draft's answer to “which vintage?”. `NON_VINTAGE` is the " +
    "answer “No vintage”; `UNANSWERED` is no answer yet. Both read as a " +
    "NULL vintage once the item exists, which is why the draft keeps them " +
    "apart.",
  values: VINTAGE_ANSWERS,
});

/** An `OnboardingCandidate`: the `Item` loader's key, and how close it was. */
type CandidateParent = { readonly key: string; readonly confidence: number };

const OnboardingCandidateType = builder
  .objectRef<CandidateParent>("OnboardingCandidate")
  .implement({
    description:
      "MC-whichone: a catalogue item a label read may be (`ItemOnboarding." +
      "candidates`).",
    fields: (t) => ({
      item: t.field({
        type: ItemInterface,
        resolve: (candidate) => candidate.key,
      }),
      confidence: t.exposeFloat("confidence", {
        description:
          "0–1: when `ItemOnboarding.duplicateChecked`, the duplicate " +
          "check's probability that this is the same item; otherwise how " +
          "closely the item's name matched the name read off the label " +
          "(word and whole-name trigram similarity), never a same-item claim.",
      }),
    }),
  });

const OnboardingCandidateConnection = builder.connectionObject(
  { type: OnboardingCandidateType, name: "OnboardingCandidateConnection" },
  { name: "OnboardingCandidateEdge" },
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const refusedItemIdsOf = (defaults: string | null): string[] => {
  const stored: unknown = defaults === null ? null : JSON.parse(defaults);
  const ids = isRecord(stored) ? stored[REFUSED_ITEMS_KEY] : null;
  return Array.isArray(ids)
    ? ids.filter((id): id is string => typeof id === "string")
    : [];
};

/**
 * The stored candidates the viewer can load, in order: one `Item` loader
 * batch, so the `item` field after it reads the same cards. A candidate whose
 * item is gone, or that the loader refuses, is left out rather than failing
 * the list.
 */
const visibleCandidates = async (
  onboarding: ItemOnboardingDto,
  context: ApiContext,
): Promise<CandidateParent[]> => {
  const candidates = onboardingCandidatesOf(onboarding.defaults).slice(
    0,
    ONBOARDING_CANDIDATES_MAX,
  );
  if (candidates.length === 0) return [];
  const keys = candidates.map((candidate) => itemActorId(candidate.item));
  const loaded = await ItemInterface.getDataloader(context).loadMany(keys);
  return candidates.flatMap((candidate, index) => {
    const item = loaded[index];
    const key = keys[index];
    return item === undefined || item instanceof Error || key === undefined
      ? []
      : [{ key, confidence: candidate.confidence }];
  });
};

const DraftNeedEnum = builder.enumType("DraftNeed", {
  description:
    "What a draft still needs, the first that applies in this order. PHOTO: " +
    "the label could not be read. CHECK_NAME: a name read off a photo that " +
    "nobody has confirmed. NO_KIND: no kind, or no style where the kind must " +
    "have one.",
  values: DRAFT_NEEDS,
});

export const ItemOnboardingType = builder
  .objectRef<ItemOnboardingDto>("ItemOnboarding")
  .implement({
    description:
      "One label-scan session. Visible to its owner and nobody else — not " +
      "friends, not the public (§2.1).",
    fields: (t) => ({
      id: t.exposeID("id"),
      userId: t.exposeID("userId"),
      status: t.field({
        type: OnboardingStatusEnum,
        resolve: (onboarding) => onboarding.status,
      }),
      itemType: t.field({
        type: ItemTypeEnum,
        resolve: (onboarding) => onboarding.itemType,
      }),
      barcode: t.exposeString("barcode", { nullable: true }),
      barcodeType: t.exposeString("barcodeType", { nullable: true }),
      frontLabelImageId: t.exposeID("frontLabelImageId", { nullable: true }),
      backLabelImageId: t.exposeID("backLabelImageId", { nullable: true }),
      defaults: t.field({
        type: "JSON",
        nullable: true,
        description:
          "The model's proposal. Its per-type shape belongs to the prompt, " +
          "not to this schema — the actor stores it verbatim. The catalogue " +
          "look-alikes stored beside it are `candidates`, not part of this.",
        resolve: (onboarding) => {
          const text = readDefaultsOf(onboarding.defaults);
          return text === null ? null : JSON.parse(text);
        },
      }),
      kindUnknown: t.boolean({
        description:
          "Its `itemType` only fills the column: the read or the import row " +
          "named no kind, and nobody has chosen one since.",
        resolve: (onboarding) =>
          isKindUnknown(onboarding.defaults) ||
          toFinishReasonOf(onboarding, false) === "UNKNOWN_KIND",
      }),
      refusedItemIds: t.idList({
        description:
          "The catalogue items you turned down for this draft, by None of " +
          "these or Not this. Don't offer them for it again.",
        resolve: (onboarding) => refusedItemIdsOf(onboarding.defaults),
      }),
      candidates: t.field({
        type: OnboardingCandidateConnection,
        args: { ...t.arg.connectionArgs() },
        description:
          "MC-whichone (H-44): the catalogue items the label read looked " +
          "like, best first, at most four, each one you can see. Computed by " +
          "the onboarding when it read the label: the name, and the vintage " +
          "by the quick-add's rule (NV is never a dated bottle). Two or more " +
          "make the session `WHICH_ONE`; pick one, or none, with " +
          "`resolveItemOnboardingCandidate`. Empty once you answered None of " +
          "these, and for a read with no name. A connection like every " +
          "list (§1.5); never more than four, so one page of `first: 4`.",
        resolve: async (onboarding, args, context) =>
          connectionFromPage(
            offsetPage(
              await visibleCandidates(onboarding, context),
              toPageArgs(args),
            ),
          ),
      }),
      duplicateChecked: t.boolean({
        description:
          "FR-2: true when the duplicate check answered for this read, so " +
          "each candidate's `confidence` is its probability of being the " +
          "same item. False with no decider, no front-label photo, a failed " +
          "check, or no lookup: the confidences are then name closeness.",
        resolve: (onboarding) => duplicateCheckedOf(onboarding.defaults),
      }),
      detectedItemType: t.field({
        type: ItemTypeEnum,
        nullable: true,
        description:
          "F-77: the kind the label read says this label is for, or null " +
          "when it named none. When it differs from `itemType`, `defaults` " +
          "is empty and the client can read the label again as this kind — " +
          "the kind follows the shot.",
        resolve: (onboarding) => onboarding.detectedItemType,
      }),
      toFinishReason: t.field({
        type: ToFinishReasonEnum,
        nullable: true,
        description:
          "MC-tofinish: why this session is on your To finish list, or null " +
          "when it is not on it.",
        resolve: (onboarding, _args, context) =>
          toFinishReasonField(onboarding, context),
      }),
      readFailure: t.field({
        type: ReadFailureEnum,
        nullable: true,
        description:
          "F-79: why the label read failed, on a `FAILED` session; null on " +
          "any other, and on a failed session stored before this was kept.",
        resolve: (onboarding) => readFailureOf(onboarding),
      }),
      aiModel: t.exposeString("aiModel", { nullable: true }),
      confidence: t.exposeFloat("confidence", {
        nullable: true,
        description: "0–1. Drives whether the client pre-fills or suggests.",
      }),
      createdAt: t.expose("createdAt", { type: "DateTime" }),
      updatedAt: t.expose("updatedAt", { type: "DateTime" }),
      cellarId: t.exposeID("cellarId", {
        nullable: true,
        description: "SV-B: the cellar a saved draft is aimed at.",
      }),
      confirmedFields: t.exposeStringList("confirmedFields", {
        description:
          "SV-B: the guessed fields the person accepted or edited (`saveDraft`, " +
          "`confirmItemOnboarding`).",
      }),
      vintageAnswer: t.field({
        type: VintageAnswerEnum,
        resolve: (onboarding) => onboarding.vintageAnswer,
      }),
      displayName: t.exposeString("displayName", {
        nullable: true,
        description: "SV-B: a saved draft's name, for its “Needs details” row.",
      }),
      displayMaker: t.exposeString("displayMaker", {
        nullable: true,
        description: "SV-B: a saved draft's maker (its brand name).",
      }),
      imageId: t.exposeID("imageId", {
        nullable: true,
        description: "SV-B: a saved draft's picture, a `files.id`.",
      }),
      imageUrl: t.string({
        nullable: true,
        description:
          "H-133 (F-71): a browser URL for `imageId`, signed with every other " +
          "draft picture in this response in one batch. Null when the draft " +
          "has no picture, or its file is not a verified upload of yours.",
        resolve: (onboarding, _args, context) =>
          draftImageUrlOf(context, onboarding),
      }),
      draftFields: t.field({
        type: "JSON",
        nullable: true,
        description:
          "SV-B: the saved draft's fields (`SaveDraftInput.fields`), to finish " +
          "it from. Null until `saveDraft`.",
        resolve: (onboarding) =>
          onboarding.draftFields === null
            ? null
            : JSON.parse(onboarding.draftFields),
      }),
      source: t.field({
        type: ItemOnboardingSourceEnum,
        description:
          "J-44: how the session began — `import` for a spreadsheet row " +
          "`importCellarItems` saved as a draft (no photo), `capture` " +
          "otherwise.",
        resolve: (onboarding) => onboarding.source,
      }),
      reopenCount: t.exposeInt("reopenCount", {
        description:
          "H5-202: how many times `reopenDraft` has put this session back. " +
          "Pass it to `closeItemOnboarding` so a close sent before a reopen " +
          "cannot re-close the draft.",
      }),
      quantity: t.exposeInt("quantity", {
        description:
          "CAPTURE-13: how many bottles the draft lands as when it is " +
          "finished, 1 to 99: an imported row's count, else 1.",
      }),
      noCellar: t.exposeBoolean("noCellar", {
        description:
          'VH-11: the person chose "Don\'t add to a cellar". False with a ' +
          "null `cellarId` means nobody has chosen one yet.",
      }),
      itemId: t.id({
        nullable: true,
        description:
          "R-47: the item this session made, once `CONFIRMED`. Answered by " +
          "`itemOnboarding(id:)` only. Null means not known (not finished, " +
          "not written yet), never that there is none.",
        resolve: (onboarding) => onboarding.itemId ?? null,
      }),
      need: t.field({
        type: DraftNeedEnum,
        nullable: true,
        description:
          "What the draft still needs before it can go in, one at a time. " +
          "Null: it is ready.",
        // A To finish row carries its own: it knows the cellar is still theirs.
        resolve: (onboarding: ItemOnboardingDto | ToFinishRowDto) =>
          "need" in onboarding && onboarding.need !== undefined
            ? onboarding.need
            : draftNeedOf(onboarding),
      }),
      matchCount: t.int({
        nullable: true,
        description:
          "How many catalog items a `WHICH_ONE` draft may be: one asks if it " +
          "is that one, more ask which. Null when it asks neither.",
        resolve: (onboarding) =>
          isWhichOne(onboarding)
            ? onboardingCandidatesOf(onboarding.defaults).length
            : null,
      }),
      place: t.field({
        type: PlaceStubType,
        nullable: true,
        description: "Where the bottle was got, kept while it is a draft.",
        resolve: (onboarding) =>
          onboarding.placeId === null ? null : { id: onboarding.placeId },
      }),
      photoTakenAt: t.expose("photoTakenAt", {
        type: "DateTime",
        nullable: true,
        description: "When its label photo was taken, if the phone knew.",
      }),
    }),
  });

const ConfirmOnboardingResultType = builder
  .objectRef<FinishedDraft>("ConfirmedItemOnboarding")
  .implement({
    description:
      "What `confirmItemOnboarding` set in motion. The item, brand link and " +
      "cellar item are written by the outbox, so the ids here name rows that " +
      "are being created rather than rows that already exist — deliberately, " +
      "because they are deterministic and therefore safe to name early.",
    fields: (t) => ({
      onboardingId: t.exposeID("onboardingId"),
      itemId: t.id({
        description: "Deterministic: the same confirm always names this id.",
        resolve: (result) => result.item.id,
      }),
      itemType: t.field({
        type: ItemTypeEnum,
        resolve: (result) => result.item.type,
      }),
      item: t.field({
        type: ItemInterface,
        nullable: true,
        description:
          "Null until the outbox has delivered `ItemActor.create`. Poll " +
          "`item(type:, id:)` with the ids above rather than this, if you " +
          "need to wait for it.",
        resolve: (result) => itemActorId(result.item),
      }),
      brandId: t.exposeID("brandId", { nullable: true }),
      cellarItemId: t.exposeID("cellarItemId", { nullable: true }),
      cellarItemIds: t.exposeIDList("cellarItemIds", {
        description:
          "CAPTURE-13: every bottle added, `cellarItemId` first: as many as " +
          "the draft's count. Empty when it went into no cellar.",
      }),
      alreadyFinished: t.exposeBoolean("alreadyFinished", {
        description:
          "R-98: the draft was finished before this call, which changed " +
          "nothing: the caller's own retry, or another tab or device.",
      }),
      barcode: t.exposeString("barcode", { nullable: true }),
      batchId: t.id({
        nullable: true,
        description:
          "With `keepPhoto`: the batch it went in as, for `undoBatch`. Null " +
          "when it was finished some other way before.",
        resolve: (result) => result.batchId ?? null,
      }),
    }),
  });

const StartItemOnboardingInput = builder.inputType("StartItemOnboardingInput", {
  fields: (t) => ({
    itemType: t.field({ type: ItemTypeEnum, required: true }),
    frontLabelImageId: t.id({
      required: false,
      description:
        "A `files.id`. Both label images are optional — a " +
        "barcode-only onboarding has neither.",
    }),
    backLabelImageId: t.id({ required: false }),
    barcode: t.string({ required: false }),
    barcodeType: t.string({ required: false }),
    cellarId: t.id({
      required: false,
      description:
        "The cellar the bottle is going into, kept with the session so a " +
        "draft left unfinished still knows it. Needs write access to it.",
    }),
    noCellar: t.boolean({
      required: false,
      description:
        "VN-4: with no `cellarId`, the person chose no cellar, kept with the " +
        "session from the start.",
    }),
    routedItemType: t.field({
      type: ItemTypeEnum,
      required: false,
      description:
        "F-6: the photo router's kind for this front label, or null when " +
        "the router asked and was not sure. Present means the router already " +
        "asked (and charged) the type question, so the label read reuses its " +
        "answer. Leave it out when no router ran, as for a kind the person " +
        "picked.",
    }),
    placeId: t.id({
      required: false,
      description:
        "Where the bottle was got: a place you may see. The draft keeps it, " +
        "and its bottles get it.",
    }),
    photoTakenAt: t.field({
      type: "DateTime",
      required: false,
      description: "When the label photo was taken, if the phone knows.",
    }),
  }),
});

const ConfirmItemOnboardingInput = builder.inputType(
  "ConfirmItemOnboardingInput",
  {
    description:
      "The fields the user accepted, plus where the bottle goes. Every " +
      "downstream call is idempotent, so re-sending this is safe.",
    fields: (t) => ({
      itemId: t.id({
        required: false,
        description:
          "Mint it to pin the idempotency key yourself; otherwise the actor " +
          "derives it deterministically from the onboarding id.",
      }),
      name: t.string({
        required: false,
        description:
          "Absent: the saved draft's own name, as it is now. A draft with " +
          "none is refused.",
      }),
      description: t.string({ required: false }),
      country: t.string({ required: false }),
      attributes: t.field({
        type: "JSON",
        required: false,
        description:
          "The per-type attribute bag, same fields `CreateItemInput` carries " +
          "for this `itemType`.",
      }),
      brandName: t.string({
        required: false,
        description:
          "Resolved through `BrandRegistryActor` (find-or-create by " +
          "`lower(trim(name))`), never written directly.",
      }),
      cellarId: t.id({
        required: false,
        description:
          "Absent: a saved draft's own cellar, if it has one. `null`: none.",
      }),
      cellarItemId: t.id({ required: false }),
      confirmedFields: t.stringList({
        required: false,
        description:
          "SV-B: the guessed fields the person accepted or edited, so " +
          "`Item.unconfirmedFields` can name the ones they never touched. " +
          "Absent keeps what a saved draft recorded.",
      }),
      quantity: t.int({
        required: false,
        description:
          "CAPTURE-13: bottles to add to the cellar, 1 to 99. Absent adds " +
          "the draft's own count, which is 1 unless one was given.",
      }),
      noCellar: t.boolean({
        required: false,
        description:
          "VH-11: with no `cellarId`, the person chose no cellar. Absent " +
          "keeps what the draft has.",
      }),
      keepPhoto: t.boolean({
        required: false,
        description:
          "R-402: its label photo goes on the drink and its bottles, for a " +
          "caller that doesn't put it there itself. The draft then goes in " +
          "as `confirmDrafts` adds it, and a drink the catalog has by now is " +
          "not made again.",
      }),
    }),
  },
);

const SaveDraftInput = builder.inputType("SaveDraftInput", {
  description:
    "SV-B: an unfinished bottle, kept on the account. Every saved draft is " +
    "`NEEDS_DETAILS`, floor met or not, and listed in `needsDetails` until " +
    "`confirmItemOnboarding`.",
  fields: (t) => ({
    onboardingId: t.id({
      required: true,
      description: "From `startItemOnboarding` or `openItemDraft`.",
    }),
    cellarId: t.id({
      required: false,
      description: "The cellar it is aimed at; yours to write.",
    }),
    itemType: t.field({
      type: ItemTypeEnum,
      required: false,
      description:
        "H5-4: the kind chosen in the draft sheet. An `UNKNOWN_KIND` draft " +
        "(the read named none) is finished as this kind. Omitted keeps the " +
        "draft's kind.",
    }),
    fields: t.field({
      type: "JSON",
      required: false,
      description:
        "`{ name, description, country, brandName, attributes }`, any of " +
        "them missing — `ConfirmItemOnboardingInput`'s item fields. Goes " +
        "with `confirmedFields` and `vintageAnswer`: with all three left " +
        "out only the count and the cellar are saved, and with some of " +
        "them it is a `ValidationError`.",
    }),
    confirmedFields: t.stringList({ required: false }),
    vintageAnswer: t.field({ type: VintageAnswerEnum, required: false }),
    quantity: t.int({
      required: false,
      description:
        "CAPTURE-13: bottles it lands as when finished, 1 to 99. Omitted " +
        "keeps the draft's count.",
    }),
    noCellar: t.boolean({
      required: false,
      description:
        "VH-11: with no `cellarId`, the person chose no cellar. Omitted " +
        "keeps what the draft has; a `cellarId` clears it.",
    }),
    placeId: t.id({
      required: false,
      description:
        "Where the bottle was got: a place you may see. The draft keeps it, " +
        "and its bottles get it. Omitted keeps what it has; null clears it.",
    }),
    photoTakenAt: t.field({
      type: "DateTime",
      required: false,
      description:
        "When the label photo was taken, if the phone knows. " +
        "Omitted keeps what it has.",
    }),
  }),
});

builder.queryField("itemOnboarding", (t) =>
  t.field({
    type: ItemOnboardingType,
    description: "Yours alone. `NotFoundError` covers both cases (§1.6).",
    errors: {},
    args: { id: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context.actor(ItemOnboardingActorDescriptor, String(args.id)).get(),
  }),
);

builder.mutationField("openItemDraft", (t) =>
  t.field({
    type: ItemOnboardingType,
    description:
      "X07: open an onboarding with nothing to read — a draft typed by hand " +
      "or carried over from a menu line — so `confirmItemOnboarding` can " +
      "create its item. No model call. Idempotent on `draftId`; the same id " +
      "with another type is a `ValidationError`.",
    errors: {},
    args: {
      draftId: t.arg.id({ required: true }),
      type: t.arg({ type: ItemTypeEnum, required: true }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(ItemOnboardingActorDescriptor, String(args.draftId))
        .openDraft({ itemType: args.type }),
  }),
);

builder.mutationField("startItemOnboarding", (t) =>
  t.field({
    type: ItemOnboardingType,
    description:
      "Creates the onboarding and runs the label extraction. **Slow by " +
      "design** — the model call happens inside this actor's turn (§8.5), " +
      "which is why onboarding has an actor of its own. Idempotent: a retry " +
      "after a completed extraction returns the stored defaults without " +
      "calling the model again.",
    errors: {},
    args: {
      onboardingId: t.arg.id({ required: false }),
      input: t.arg({ type: StartItemOnboardingInput, required: true }),
    },
    resolve: (_root, args, context) =>
      context
        .actor(
          ItemOnboardingActorDescriptor,
          args.onboardingId === undefined || args.onboardingId === null
            ? randomUUID()
            : String(args.onboardingId),
        )
        .start({
          itemType: args.input.itemType,
          frontLabelImageId:
            args.input.frontLabelImageId === undefined ||
            args.input.frontLabelImageId === null
              ? null
              : String(args.input.frontLabelImageId),
          backLabelImageId:
            args.input.backLabelImageId === undefined ||
            args.input.backLabelImageId === null
              ? null
              : String(args.input.backLabelImageId),
          barcode: args.input.barcode ?? null,
          barcodeType: args.input.barcodeType ?? null,
          ...(args.input.cellarId === undefined || args.input.cellarId === null
            ? {}
            : { cellarId: String(args.input.cellarId) }),
          ...(args.input.noCellar == null
            ? {}
            : { noCellar: args.input.noCellar }),
          // Absent and null differ: absent means no router ran (F-6).
          ...(args.input.routedItemType === undefined
            ? {}
            : { routedItemType: args.input.routedItemType }),
          ...(present(args.input.placeId)
            ? { placeId: String(args.input.placeId) }
            : {}),
          ...(present(args.input.photoTakenAt)
            ? { photoTakenAt: args.input.photoTakenAt }
            : {}),
        }),
  }),
);

builder.mutationField("itemOnboardingDefaults", (t) =>
  t.field({
    type: ItemOnboardingType,
    description:
      "The stored proposal, without re-running the model. A mutation only " +
      "because §8.3 keeps the command vocabulary on `Mutation`; it writes " +
      "nothing.",
    errors: {},
    args: { onboardingId: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context
        .actor(ItemOnboardingActorDescriptor, String(args.onboardingId))
        .defaults(),
  }),
);

builder.mutationField("confirmItemOnboarding", (t) =>
  t.field({
    type: ConfirmOnboardingResultType,
    description:
      "Turns an accepted proposal into an item, a brand link and a cellar " +
      "item. Delivered twice, it yields one of each (§8.4).",
    errors: {},
    args: {
      onboardingId: t.arg.id({ required: true }),
      input: t.arg({ type: ConfirmItemOnboardingInput, required: true }),
    },
    resolve: (_root, args, context): Promise<FinishedDraft> => {
      const input = {
        itemId:
          args.input.itemId === undefined || args.input.itemId === null
            ? null
            : String(args.input.itemId),
        name: args.input.name ?? null,
        description: args.input.description ?? null,
        country: args.input.country ?? null,
        attributes:
          (args.input.attributes as Record<string, unknown> | null) ?? null,
        brandName: args.input.brandName ?? null,
        // Absent and `null` differ here (SV-B): absent lets a saved draft's
        // own cellar stand; `null` files the item into no cellar.
        ...(args.input.cellarId === undefined
          ? {}
          : {
              cellarId:
                args.input.cellarId === null
                  ? null
                  : String(args.input.cellarId),
            }),
        cellarItemId:
          args.input.cellarItemId === undefined ||
          args.input.cellarItemId === null
            ? null
            : String(args.input.cellarItemId),
        ...(args.input.confirmedFields === undefined ||
        args.input.confirmedFields === null
          ? {}
          : { confirmedFields: args.input.confirmedFields }),
        quantity: args.input.quantity ?? null,
        noCellar: args.input.noCellar ?? null,
      } satisfies ConfirmOnboardingInputType;
      const onboardingId = String(args.onboardingId);
      return args.input.keepPhoto === true
        ? finishDraft(context, onboardingId, input)
        : context
            .actor(ItemOnboardingActorDescriptor, onboardingId)
            .confirm(input);
    },
  }),
);

builder.mutationField("closeItemOnboarding", (t) =>
  t.field({
    type: ItemOnboardingType,
    description:
      "Closes a session whose bottle turned out to be an item the catalogue " +
      "already held (the quick-add, or “Is it this one? +1 bottle”): its " +
      "status becomes `MATCHED` and nothing is created. Idempotent; a " +
      "session that already `CONFIRMED` an item of its own stays `CONFIRMED`. " +
      "H5-202: with `expectedReopenCount`, a session reopened since " +
      "(`reopenCount` moved on) is left as it is: the close is late.",
    errors: {},
    args: {
      onboardingId: t.arg.id({ required: true }),
      expectedReopenCount: t.arg.int({
        required: false,
        description:
          "The session's `reopenCount` when you decided to close it. Omit " +
          "to close unconditionally.",
      }),
    },
    resolve: (_root, args, context) => {
      const expected = args.expectedReopenCount;
      if (present(expected) && expected < 0) {
        throw new ValidationError("expectedReopenCount cannot be negative");
      }
      return context
        .actor(ItemOnboardingActorDescriptor, String(args.onboardingId))
        .closeAsMatched(
          present(expected) ? { expectedReopenCount: expected } : {},
        );
    },
  }),
);

/* -------------------------------------------------------------------------- */
/* MC-whichone (H-44) — "Which one?"                                           */
/* -------------------------------------------------------------------------- */

const ItemOnboardingCandidateResolutionType = builder
  .objectRef<ResolveOnboardingResultDto>("ItemOnboardingCandidateResolution")
  .implement({
    description:
      "What `resolveItemOnboardingCandidate` did: the session as it now " +
      "stands, and the item picked (null for None of these).",
    fields: (t) => ({
      onboarding: t.field({
        type: ItemOnboardingType,
        resolve: (result) => result.onboarding,
      }),
      item: t.field({
        type: ItemInterface,
        nullable: true,
        resolve: (result) =>
          result.item === null ? null : itemActorId(result.item),
      }),
    }),
  });

/**
 * What "None of these" keeps the draft with: its own fields, else all the
 * label read gave (VH-10), as the form saves a read: a year in a date column
 * is its first day, and a name in capitals is title-cased. Nothing is confirmed by it, so a guess stays a guess.
 */
const keptByNone = (
  onboarding: ItemOnboardingDto,
): Pick<SaveDraftInputType, "fields" | "vintageAnswer"> => {
  const { draftFields, defaults, itemType, vintageAnswer } = onboarding;
  if (draftFields !== null) {
    return {
      fields: JSON.parse(draftFields) as SaveDraftFields,
      vintageAnswer,
    };
  }
  const read: unknown = defaults === null ? null : JSON.parse(defaults);
  if (!isRecord(read)) return { fields: {}, vintageAnswer };
  const fields: Record<string, unknown> = {};
  for (const key of ["name", "description", "country", "brandName"] as const) {
    const value = read[key];
    if (typeof value !== "string" || value.trim() === "") continue;
    fields[key] =
      key === "name" || key === "brandName" ? smartTitleCase(value) : value;
  }
  const bag = read[ITEM_ATTRIBUTE_KEY[itemType]];
  const attributes = Object.fromEntries(
    Object.entries(isRecord(bag) ? bag : {}).filter(
      ([, value]) => value !== null && value !== "",
    ),
  );
  let answer = vintageAnswer;
  const spec = itemAttributeSpec(itemType, "vintage");
  if (spec?.kind === "date") {
    const { vintage } = attributes;
    const said =
      typeof vintage === "string" || typeof vintage === "number"
        ? String(vintage)
        : "";
    const year = /^\d{4}(?=$|-)/.exec(said)?.[0];
    if (year === undefined) delete attributes.vintage;
    else attributes.vintage = `${year}-01-01`;
    // Only a kind that takes "No vintage" is ever asked.
    if (spec.nonVintage === true && answer === "UNANSWERED") {
      if (year !== undefined) answer = "VINTAGE";
      else if (said === NON_VINTAGE) answer = "NON_VINTAGE";
    }
  }
  if (Object.keys(attributes).length > 0) fields.attributes = attributes;
  return { fields, vintageAnswer: answer };
};

/**
 * MC-whichone: the owner answers "Which one?". Composed from the onboarding
 * actor's own owner-only methods, so every write is that actor's and every
 * refusal its gate: `get` answers someone else's session as absent; an item
 * is checked against the stored candidates and then `closeAsMatched`; "None
 * of these" is `saveDraft` with the draft's own fields, which stores the
 * answer (`[]`) and leaves a `NEEDS_DETAILS` draft for the form. No bottle is
 * filed here: file it with `addItemToCellar` first, then resolve — the
 * quick-add's order (file, then close), so a failure never loses the draft.
 */
const resolveCandidate = async (
  context: ApiContext,
  onboardingId: string,
  itemId: string | null,
): Promise<ResolveOnboardingResultDto> => {
  // Each call names its method on `context.actor(...)` itself: the
  // model-backed-fields pass reads the method off the call site.
  const onboarding = await context
    .actor(ItemOnboardingActorDescriptor, onboardingId)
    .get();
  if (onboarding.status === "DISCARDED") {
    throw new ConflictError(`draft ${onboardingId} was deleted`);
  }
  const stored = storedCandidatesOf(onboarding.defaults);
  if (stored === null) {
    throw new ConflictError(
      `onboarding ${onboardingId} has no catalogue candidates to choose from`,
    );
  }
  if (itemId === null) {
    const { fields, vintageAnswer } = keptByNone(onboarding);
    // R-605: a save that doesn't say so refuses nothing (LB54).
    const refusing = { ...fields, noneOfThese: true };
    const saved = await context
      .actor(ItemOnboardingActorDescriptor, onboardingId)
      .saveDraft({
        cellarId: onboarding.cellarId,
        fields: refusing,
        vintageAnswer,
        confirmedFields: onboarding.confirmedFields,
      });
    return { onboarding: saved, item: null };
  }
  const wanted = itemId.trim().toLowerCase();
  const picked = stored.find((candidate) => candidate.item.id === wanted);
  if (picked === undefined) {
    throw new ValidationError(
      `item ${itemId} is not one of this onboarding's candidates`,
    );
  }
  const closed = await context
    .actor(ItemOnboardingActorDescriptor, onboardingId)
    .closeAsMatched();
  if (closed.status !== "MATCHED") {
    throw new ConflictError(
      `onboarding ${onboardingId} is closed (${closed.status})`,
    );
  }
  return { onboarding: closed, item: picked.item };
};

builder.mutationField("resolveItemOnboardingCandidate", (t) =>
  t.field({
    type: ItemOnboardingCandidateResolutionType,
    description:
      "MC-whichone (H-44): answer a `WHICH_ONE` session. `itemId` must be " +
      "one of its `candidates` (anything else is a `ValidationError`); the " +
      "session becomes `MATCHED` and leaves To finish. File the bottle with " +
      "`addItemToCellar` first. `itemId: null` is None of these: the " +
      "candidates are cleared and the session becomes a `NEEDS_DETAILS` " +
      "draft to finish in the form (`UNKNOWN_KIND` when the read named no " +
      "kind). Yours alone: someone else's session is a `NotFoundError`. A " +
      "session with no candidates, or one already filed as its own item, is " +
      "a `ConflictError`. Idempotent for the same answer.",
    errors: {},
    args: {
      onboardingId: t.arg.id({ required: true }),
      itemId: t.arg.id({ required: false }),
    },
    resolve: (_root, args, context) =>
      resolveCandidate(
        context,
        String(args.onboardingId),
        args.itemId === undefined || args.itemId === null
          ? null
          : String(args.itemId),
      ),
  }),
);

/* -------------------------------------------------------------------------- */
/* SV-B · MC-drafts — saved "Needs details" drafts                             */
/* -------------------------------------------------------------------------- */

builder.mutationField("saveDraft", (t) =>
  t.field({
    type: ItemOnboardingType,
    description:
      "SV-B: keep an unfinished bottle on your account, aimed at a cellar. " +
      "Yours alone: someone else's draft, or a cellar you cannot write, is a " +
      "`NotFoundError`. A filed session (`CONFIRMED`, `MATCHED`) is a " +
      "`ConflictError`. No model call.",
    errors: {},
    args: { input: t.arg({ type: SaveDraftInput, required: true }) },
    resolve: (_root, args, context) =>
      context
        .actor(ItemOnboardingActorDescriptor, String(args.input.onboardingId))
        .saveDraft({
          // WM-5: left out keeps the draft's own; null is no cellar.
          ...(args.input.cellarId === undefined
            ? {}
            : {
                cellarId:
                  args.input.cellarId === null
                    ? null
                    : String(args.input.cellarId),
              }),
          itemType: args.input.itemType ?? null,
          fields: args.input.fields as SaveDraftInputType["fields"],
          confirmedFields: args.input.confirmedFields ?? null,
          vintageAnswer: args.input.vintageAnswer ?? null,
          quantity: args.input.quantity ?? null,
          noCellar: args.input.noCellar ?? null,
          // As `cellarId`: left out keeps the draft's own; null is no place.
          ...(args.input.placeId === undefined
            ? {}
            : {
                placeId:
                  args.input.placeId === null
                    ? null
                    : String(args.input.placeId),
              }),
          ...(args.input.photoTakenAt === undefined
            ? {}
            : { photoTakenAt: args.input.photoTakenAt }),
        } satisfies SaveDraftInputType),
  }),
);

builder.mutationField("discardDraft", (t) =>
  t.field({
    type: ItemOnboardingType,
    description:
      "H-133 (F-65): delete a saved draft. Its status becomes `DISCARDED`: " +
      "nothing is created, and it leaves `needsDetails`, `needsDetailsCount` " +
      "and every other draft count. Yours alone: someone else's is a " +
      "`NotFoundError`. A filed session (`CONFIRMED`, `MATCHED`) is a " +
      "`ConflictError`. Idempotent; `saveDraft` and `confirmItemOnboarding` " +
      "refuse a discarded draft, and `reopenDraft` (Undo) puts it back.",
    errors: {},
    args: { onboardingId: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context
        .actor(ItemOnboardingActorDescriptor, String(args.onboardingId))
        .discardDraft(),
  }),
);

builder.mutationField("reopenDraft", (t) =>
  t.field({
    type: ItemOnboardingType,
    description:
      "F-209: Undo on a finished To finish row. Take the bottle out first " +
      "(`removeItemFromCellar`); this puts a `CONFIRMED` or `MATCHED` session " +
      "back to `NEEDS_DETAILS` with its read and draft fields as they were, " +
      "so it lists on `toFinish` again. Finishing it again creates a new item " +
      "from the fields as they then stand. Yours alone: someone else's is a " +
      "`NotFoundError`. F-7: Undo on a deleted draft too: a `DISCARDED` " +
      "session goes back to `NEEDS_DETAILS` with its fields as they were. " +
      "Idempotent on `NEEDS_DETAILS`; any other status is a `ConflictError`.",
    errors: {},
    args: { onboardingId: t.arg.id({ required: true }) },
    resolve: (_root, args, context) =>
      context
        .actor(ItemOnboardingActorDescriptor, String(args.onboardingId))
        .reopenDraft(),
  }),
);

const needsDetailsArgs = (cellarId: string | number | null | undefined) =>
  cellarId === undefined || cellarId === null
    ? {}
    : { cellarId: String(cellarId) };

const ItemOnboardingConnection = builder.connectionObject(
  { type: ItemOnboardingType, name: "ItemOnboardingConnection" },
  { name: "ItemOnboardingEdge" },
);

const ToFinishConnection = builder.connectionObject(
  { type: ItemOnboardingType, name: "ToFinishConnection" },
  { name: "ToFinishEdge" },
);

/** The viewer's To finish rows, or none when signed out. */
const toFinishRows = async (
  cellarId: string | number | null | undefined,
  context: ApiContext,
  narrowed: Omit<ToFinishArgs, "cellarId"> = {},
) => {
  const viewerId = context.ctx.viewerId;
  return viewerId === null
    ? []
    : await context
        .actor(
          DraftsCollectionActorDescriptor,
          viewerCollectionActorId(viewerId),
        )
        .toFinish({ ...needsDetailsArgs(cellarId), ...narrowed });
};

builder.queryField("toFinish", (t) =>
  t.field({
    type: ToFinishConnection,
    description:
      "MC-tofinish: what blocks landing — your saved drafts and your " +
      "un-retried failed label reads, newest first, each with its " +
      "`toFinishReason`. One cellar's, or all of yours without `cellarId`. " +
      "Empty when signed out. Pending menu matches are " +
      "`toFinishMenuMatches` (L73).",
    errors: {},
    args: {
      ...t.arg.connectionArgs(),
      cellarId: t.arg.id({ required: false }),
      needs: t.arg({
        type: [DraftNeedEnum],
        required: false,
        description: "Only drafts whose `need` is one of these.",
      }),
      ready: t.arg.boolean({
        required: false,
        description:
          "True: only drafts that need nothing. False: only the others.",
      }),
    },
    resolve: async (_root, args, context) =>
      connectionFromPage(
        offsetPage(
          await toFinishRows(args.cellarId, context, {
            ...(present(args.needs) ? { needs: args.needs } : {}),
            ...(present(args.ready) ? { ready: args.ready } : {}),
          }),
          toPageArgs(args),
        ),
      ),
  }),
);

type DraftNeedCount = ToFinishSummaryDto["needs"][number];

const DraftNeedCountType = builder
  .objectRef<DraftNeedCount>("DraftNeedCount")
  .implement({
    fields: (t) => ({
      need: t.field({ type: DraftNeedEnum, resolve: (row) => row.need }),
      count: t.exposeInt("count", { description: "Drafts." }),
    }),
  });

const DraftNeedCountConnection = builder.connectionObject(
  { type: DraftNeedCountType, name: "DraftNeedCountConnection" },
  { name: "DraftNeedCountEdge" },
);

const ToFinishSummaryType = builder
  .objectRef<ToFinishSummaryDto>("ToFinishSummary")
  .implement({
    description:
      "To finish's head: how many of your drafts are ready to go in, where " +
      "they go, and what the others need.",
    fields: (t) => ({
      total: t.exposeInt("total", {
        description: "Drafts, ready or not. Menu matches are not drafts.",
      }),
      readyDrinks: t.exposeInt("readyDrinks", {
        description: "`confirmDrafts`' `expectedDrinks`.",
      }),
      readyBottles: t.exposeInt("readyBottles", {
        description: "And its `expectedBottles`.",
      }),
      newDrinks: t.exposeInt("newDrinks", {
        description: "Ready drafts whose drink the catalog lacks.",
      }),
      cellars: t.field({
        type: BatchCellarConnection,
        args: { ...t.arg.connectionArgs() },
        description: "Where the ready bottles go, most first.",
        resolve: (summary, args) =>
          connectionFromPage(offsetPage(summary.cellars, toPageArgs(args))),
      }),
      needs: t.field({
        type: DraftNeedCountConnection,
        args: { ...t.arg.connectionArgs() },
        description:
          "Drafts by what they need, in `DraftNeed`'s order; one that no " +
          "draft has is left out. One page holds them all.",
        resolve: (summary, args) =>
          connectionFromPage(offsetPage(summary.needs, toPageArgs(args))),
      }),
    }),
  });

const NOTHING_TO_FINISH: ToFinishSummaryDto = {
  total: 0,
  readyDrinks: 0,
  readyBottles: 0,
  newDrinks: 0,
  cellars: [],
  needs: [],
};

builder.queryField("toFinishSummary", (t) =>
  t.field({
    type: ToFinishSummaryType,
    description:
      "Counts over all your drafts, in every cellar. Zeros when signed out.",
    resolve: (_root, _args, context) => {
      const viewerId = context.ctx.viewerId;
      return viewerId === null
        ? NOTHING_TO_FINISH
        : context
            .actor(
              DraftsCollectionActorDescriptor,
              viewerCollectionActorId(viewerId),
            )
            .toFinishSummary();
    },
  }),
);

const ToFinishMenuMatchType = builder
  .objectRef<ToFinishMenuMatchDto>("ToFinishMenuMatch")
  .implement({
    description:
      "L73: one of your menu scans with match suggestions still to confirm " +
      "(neither accepted nor rejected). To finish lists it beside your drafts.",
    fields: (t) => ({
      menuScanId: t.exposeID("menuScanId", {
        description: "The scan whose matches wait; its page confirms them.",
      }),
      placeId: t.exposeID("placeId", {
        nullable: true,
        description: "The scan's place, when it has one you can see.",
      }),
      placeName: t.exposeString("placeName", {
        nullable: true,
        description: "That place's name.",
      }),
      count: t.exposeInt("count", {
        description: "Pending suggestions on the scan, at least 1.",
      }),
      latestAt: t.expose("latestAt", {
        type: "DateTime",
        description: "When the newest of them was suggested: the row's day.",
      }),
    }),
  });

const ToFinishMenuMatchConnection = builder.connectionObject(
  { type: ToFinishMenuMatchType, name: "ToFinishMenuMatchConnection" },
  { name: "ToFinishMenuMatchEdge" },
);

builder.queryField("toFinishMenuMatches", (t) =>
  t.field({
    type: ToFinishMenuMatchConnection,
    description:
      "L73: your own menu scans with pending match suggestions, newest " +
      "first, one per scan. `toFinishCount` (without `cellarId`) counts " +
      "them beside `toFinish`'s rows. Empty when signed out.",
    errors: {},
    args: { ...t.arg.connectionArgs() },
    resolve: async (_root, args, context) => {
      const viewerId = context.ctx.viewerId;
      const rows =
        viewerId === null
          ? []
          : await context
              .actor(
                DraftsCollectionActorDescriptor,
                viewerCollectionActorId(viewerId),
              )
              .toFinishMenuMatches();
      return connectionFromPage(offsetPage(rows, toPageArgs(args)));
    },
  }),
);

builder.queryField("needsDetails", (t) =>
  t.field({
    type: ItemOnboardingConnection,
    deprecationReason: "Use `toFinish`: the same rows (L27).",
    description:
      "Deprecated alias of `toFinish` (L27): the same rows, so every " +
      "surface still reading it agrees with `/to-finish`.",
    errors: {},
    args: {
      ...t.arg.connectionArgs(),
      cellarId: t.arg.id({ required: false }),
    },
    resolve: async (_root, args, context) =>
      connectionFromPage(
        offsetPage(
          await toFinishRows(args.cellarId, context),
          toPageArgs(args),
        ),
      ),
  }),
);

/**
 * F-74: the counts are non-null root `Int`s, so a `ValidationError` from the
 * actor would null the whole response and hide the list's own error value. A
 * `cellarId` that is no UUID names no cellar: none of the viewer's rows is
 * aimed at it, so its count is 0, without a call.
 */
const UUID_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toFinishCount = async (
  cellarId: string | number | null | undefined,
  context: ApiContext,
): Promise<number> => {
  const viewerId = context.ctx.viewerId;
  if (viewerId === null) return 0;
  if (
    cellarId !== undefined &&
    cellarId !== null &&
    !UUID_SHAPE.test(String(cellarId))
  ) {
    return 0;
  }
  return await context
    .actor(DraftsCollectionActorDescriptor, viewerCollectionActorId(viewerId))
    .toFinishCount(needsDetailsArgs(cellarId));
};

builder.queryField("toFinishCount", (t) =>
  t.int({
    description:
      "MC-tofinish: how many rows To finish lists — `toFinish`'s on one " +
      "cellar, or all of yours plus one per `toFinishMenuMatches` scan " +
      "without `cellarId` (L73). To finish rows only: bottles to " +
      "check (`Viewer.unconfirmedBottleCount`) are not in it (L2). 0 when " +
      "signed out, and for a `cellarId` that is not a UUID (`toFinish` " +
      "reports that one).",
    args: { cellarId: t.arg.id({ required: false }) },
    resolve: (_root, args, context) => toFinishCount(args.cellarId, context),
  }),
);

builder.queryField("needsDetailsCount", (t) =>
  t.int({
    deprecationReason: "Use `toFinishCount`: the same count (L27).",
    description:
      "Deprecated alias of `toFinishCount` (L27): the same count, so Home " +
      "and the shelf agree with `/to-finish`.",
    args: { cellarId: t.arg.id({ required: false }) },
    resolve: (_root, args, context) => toFinishCount(args.cellarId, context),
  }),
);

builder.objectField(Viewer, "unconfirmedBottleCount", (t) =>
  t.int({
    description:
      "F-76: Home's “n to check” — how many of your bottles (open or " +
      "sealed, not finished, in cellars you created or co-own) are of an " +
      "item you created whose `unconfirmedFields` is not empty.",
    resolve: async (viewer, _args, context) =>
      await context
        .actor(
          DraftsCollectionActorDescriptor,
          viewerCollectionActorId(viewer.id),
        )
        .unconfirmedBottleCount(),
  }),
);

/**
 * `Item.unconfirmedFields` (C3's "Check this"): one batched
 * `DraftsCollectionActor` call per `REVERSE_EDGE_MAX_PARENTS` items in a tick.
 */
const loadUnconfirmedFields = async (
  keys: string[],
  context: ApiContext,
): Promise<string[][]> => {
  const viewerId = context.ctx.viewerId;
  if (viewerId === null) return keys.map(() => []);
  const refs = keys.map(parseItemActorId);
  const valid = refs.filter((ref): ref is ItemRef => ref !== null);
  const answers = new Map<string, readonly string[]>();
  for (let start = 0; start < valid.length; start += REVERSE_EDGE_MAX_PARENTS) {
    const chunk = valid.slice(start, start + REVERSE_EDGE_MAX_PARENTS);
    const fields = await context
      .actor(DraftsCollectionActorDescriptor, viewerCollectionActorId(viewerId))
      .unconfirmedFields(chunk);
    chunk.forEach((ref, index) => {
      answers.set(itemActorId(ref), fields[index] ?? []);
    });
  }
  return keys.map((key) => [...(answers.get(key) ?? [])]);
};

builder.interfaceField(ItemInterface, "unconfirmedFields", (t) =>
  t.loadableList({
    type: "String",
    description:
      "SV-B: the fields the label read guessed that you never accepted or " +
      "edited, from the onboarding that created this item — what “Check " +
      "this” points at. Empty unless you created the item from a read.",
    resolve: (item) => itemActorId(item),
    load: loadUnconfirmedFields,
  }),
);
