import { fromPromise } from "xstate";
import { captureDrafts } from "@/components/capture/drafts";
import { readYear } from "@/components/capture/which-one/is-this";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { aiOutcome } from "@/lib/ai/outcome";
import { readFragment } from "@/lib/api/graphql";
import { ItemOnboardingFragment } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import {
  emptyDefaults,
  formDefaultsFromDraft,
  formDefaultsFromOnboarding,
} from "../adapter";
import { closedDraft, readDraftNow, savedAs } from "../draft-bottles";
import { shotInput } from "../draft-save";
import { dropRead, watchRead } from "../keep-left-read";
import { OnboardingStartMutation } from "../queries";
import type {
  DefaultValuesResult,
  FetchDefaultsInput,
  ShotFacts,
} from "./types";

/** Where and when a saved draft's photo was taken, for its check-in. */
const shotOf = ({
  photoTakenAt,
  place,
}: {
  readonly photoTakenAt?: string | null;
  readonly place?: {
    readonly id: string;
    readonly name: string;
    readonly displayName?: string | null;
  } | null;
}): { shot?: ShotFacts } =>
  photoTakenAt == null && place == null
    ? {}
    : {
        shot: {
          ...(photoTakenAt == null ? {} : { photoTakenAt }),
          ...(place == null
            ? {}
            : {
                place: { id: place.id, name: place.displayName ?? place.name },
              }),
        },
      };

/**
 * Whether the read left anything in `defaults` (a non-empty object, or its
 * JSON): a read that named no kind but found nothing at all is a failed
 * photo, not `What is it?`.
 */
export const hasRead = (defaults: unknown): boolean => {
  let value = defaults;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return false;
    }
  }
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length > 0
  );
};

/**
 * The six `82450ad1:src/components/{type}/actors/fetchDefaults.ts`, as one:
 * `{type}_defaults(hint)` → `startItemOnboarding`.
 *
 * Two outcomes are answers, and one is a failure:
 *
 * - `ItemOnboarding` — the model read a label. Its `defaults` go through the
 *   E2c merge into the restored form's values (`formDefaultsFromOnboarding`).
 * - A typed refusal — no label photographed, a photograph that is not a label,
 *   no AI provider, a spent allowance. The session row still exists and
 *   confirm works against it, so this resolves with empty defaults and
 *   `aiOutcome`'s words for the refusal (N07 — never the server's message,
 *   which is an operator's) rather than throwing: retrying cannot change it.
 * - No AI provider here at all (`AI_UNCONFIGURED`, the deployment
 *   `viewer.aiCapabilities.labelRead` reports false for, D25) — the form opens
 *   empty with nothing to apologise for: there was never anything to read
 *   with, so there is nothing to explain. `startItemOnboarding` is still
 *   called, and has to be: it is what writes the session row `confirm`
 *   reads (`ItemOnboardingActor.confirm` → `requireAggregate`), so skipping it
 *   would make every bottle on an AI-less deployment unsaveable.
 * - No answer at all (transport) — throws, and the machine's old
 *   `retryAnalyze` tries twice more before falling back to an empty form (a
 *   saved draft has none: the machine's `unopened`, R-4).
 *   `itemOnboardingId` is minted once, so a retry reuses the session rather
 *   than buying a second model call.
 *
 * The scanned barcode rides along: `confirm` registers it through
 * `BarcodeActor` and the item is created carrying it. Its type is the
 * scanner's detected symbology — EAN/UPC only, all GTINs, which
 * `BarcodeActor.ensure` never refuses on a type difference
 * (`lib/items/barcode.ts` §2). A typed code takes the other path.
 */
export const readDefaults = async (
  {
    urqlClient,
    itemType,
    itemOnboardingId,
    barcode,
    frontLabelFileId,
    backLabelFileId,
    cellarId,
    noCellar,
    resumed,
    routedItemType,
    kindGiven = false,
    shot,
    leftReads,
  }: FetchDefaultsInput,
  /** F-227: false on the re-read, so a kind is followed at most once. */
  follow = true,
  /** What the person can do when it can't be read, in its screen's words. */
  fallback = "fill in the details yourself below",
): Promise<DefaultValuesResult> => {
  const input = {
    itemType,
    barcode: barcode?.text ?? null,
    barcodeType: barcode?.type ?? null,
    frontLabelImageId: frontLabelFileId ?? null,
    backLabelImageId: backLabelFileId ?? null,
    ...(cellarId === undefined ? {} : { cellarId }),
    ...(cellarId === undefined && noCellar ? { noCellar } : {}),
    // F-6: absent (no router ran) and null (router unsure) differ.
    ...(routedItemType === undefined ? {} : { routedItemType }),
    ...shotInput(shot),
  };
  const keeps = leftReads === undefined ? {} : { leftReads };
  const watch =
    leftReads !== undefined && frontLabelFileId !== undefined
      ? watchRead(leftReads, { onboardingId: itemOnboardingId, input })
      : undefined;
  const response = await urqlClient
    .mutation(OnboardingStartMutation, {
      onboardingId: itemOnboardingId,
      input,
    })
    .toPromise();
  const pageWent =
    watch?.end(response.error?.networkError !== undefined) === true;
  const result = unwrapResult(
    response.data?.startItemOnboarding,
    "ItemOnboarding",
  );
  const sent = frontLabelFileId !== undefined || backLabelFileId !== undefined;
  if (!result.ok) {
    if (result.error.code === "TRANSPORT")
      throw new Error(result.error.message);
    // C11: a place gone by now, or a phone's clock ahead of ours, is refused
    // before anything is stored. It never costs the read.
    if (
      shot !== undefined &&
      (result.error.code === "NOT_FOUND" || result.error.code === "VALIDATION")
    ) {
      return readDefaults(
        {
          urqlClient,
          itemType,
          itemOnboardingId,
          barcode,
          frontLabelFileId,
          backLabelFileId,
          cellarId,
          noCellar,
          resumed,
          routedItemType,
          kindGiven,
          ...keeps,
        },
        follow,
        fallback,
      );
    }
    // H-62: a cellar the viewer can't add to is refused as absent, before
    // anything is stored. Read it with no cellar: if that goes through, it
    // was the cellar, not the photo.
    if (result.error.code === "NOT_FOUND" && cellarId !== undefined) {
      const read = await readDefaults(
        {
          urqlClient,
          itemType,
          itemOnboardingId,
          barcode,
          frontLabelFileId,
          backLabelFileId,
          ...(routedItemType === undefined ? {} : { routedItemType }),
          ...keeps,
        },
        follow,
        fallback,
      );
      return { ...read, cellarRefused: true };
    }
    // R-4: the draft itself was refused, so its fields are unknown and it has
    // no form to show. (A refused read is a failed photo, with none saved.)
    if (
      resumed === true &&
      (result.error.code === "NOT_FOUND" || result.error.code === "FORBIDDEN")
    ) {
      throw new Error(result.error.message);
    }
    // VM-1: refused, its kind is still the draft's own.
    const own =
      resumed === true
        ? await readDraftNow(urqlClient, itemOnboardingId)
        : null;
    return {
      defaults: emptyDefaults(),
      itemOnboardingId,
      confidence: 0,
      labelSent: sent,
      ...(own === null
        ? {}
        : {
            itemType: own.itemType,
            sessionItemType: own.itemType,
            // R-248: so are its cellar and count, and when it was read.
            ...(own.cellarId === null ? {} : { draftCellarId: own.cellarId }),
            ...(own.noCellar ? { noCellar: true } : {}),
            quantity: own.quantity,
            readAt: own.updatedAt,
            ...shotOf(own),
          }),
      // N07/D25: no provider is not news to the person adding a bottle.
      ...(result.error.reason === "AI_UNCONFIGURED"
        ? {}
        : {
            // FR-4: AI_BILLING is the one quiet "Reading labels is paused".
            extractionError: aiOutcome(result.error, {
              fallback,
              paused: "reading labels",
            }),
          }),
    };
  }
  const onboarding = readFragment(ItemOnboardingFragment, result.data);
  const answered = {
    saved: savedAs({ ...onboarding, ...result.data }),
    updatedAt: onboarding.updatedAt,
  };
  const closed =
    resumed === true ? closedDraft(onboarding.id, onboarding) : undefined;
  if (closed !== undefined) {
    return {
      defaults: emptyDefaults(),
      itemOnboardingId: onboarding.id,
      confidence: 0,
      closed,
    };
  }
  // F-227: the kind follows the shot. The label says it is another kind
  // (F-77; null on a session stored before it, which keeps the picked kind),
  // so it was read against the wrong kind's words: read it again as that
  // kind, once, in a session of its own (this one keeps its kind, and a
  // completed session answers as it stands). A saved draft keeps its kind.
  const detected = result.data.detectedItemType ?? null;
  const moves =
    resumed !== true && sent && detected !== null && detected !== itemType;
  // Decisions I: a read that already came back in the detected kind (its
  // defaults filled) is taken as it is, with no second read. Only an empty
  // read is asked again as that kind.
  if (moves && hasRead(onboarding.defaults)) {
    return {
      ...readOf(detected, onboarding, sent),
      answered,
      // F-12 (CC-7): the look-alikes travel with this read too.
      ...candidatesOf(result.data),
      itemType: detected,
      sessionItemType: onboarding.itemType,
    };
  }
  if (moves && follow) {
    if (pageWent && leftReads !== undefined) {
      dropRead(leftReads, itemOnboardingId);
    }
    const moved = await readDefaults(
      {
        urqlClient,
        itemType: detected,
        itemOnboardingId: crypto.randomUUID(),
        barcode,
        frontLabelFileId,
        backLabelFileId,
        ...(cellarId === undefined ? {} : { cellarId }),
        ...(noCellar ? { noCellar } : {}),
        // F-6: the first read already answered the type question for this
        // photo; the read in that kind does not ask (and charge) again.
        routedItemType: detected,
        ...(shot === undefined ? {} : { shot }),
        ...keeps,
      },
      false,
      fallback,
    );
    return { ...moved, itemType: detected };
  }
  // VM-1: a draft's kind is its own, whatever opened it. One that has none
  // yet (`What is it?`) takes the kind it was opened as.
  const kind =
    resumed !== true
      ? itemType
      : draftKind({
          saved: onboarding.status === "NEEDS_DETAILS",
          unknown: result.data.toFinishReason === "UNKNOWN_KIND",
          own: onboarding.itemType,
          detected,
          given: kindGiven ? itemType : undefined,
        });
  const read = readOf(kind, onboarding, sent);
  // F-59: a saved draft reopens on what the person typed, in its own cellar.
  const draftCellarId = resumed === true ? result.data.cellarId : null;
  return {
    ...read,
    ...(resumed === true ? {} : { answered }),
    defaults:
      resumed === true
        ? formDefaultsFromDraft(
            kind,
            read.defaults,
            result.data.draftFields,
            result.data.confirmedFields,
            result.data.vintageAnswer,
          )
        : read.defaults,
    ...(draftCellarId === null ? {} : { draftCellarId }),
    ...(resumed === true && result.data.noCellar === true
      ? { noCellar: true }
      : {}),
    ...(resumed === true
      ? {
          quantity: result.data.quantity,
          readAt: onboarding.updatedAt,
          refusedItemIds: result.data.refusedItemIds,
          ...shotOf(result.data),
        }
      : {}),
    itemOnboardingId: onboarding.id,
    ...(resumed === true ? { itemType: kind } : {}),
    sessionItemType: onboarding.itemType,
    reopenCount: onboarding.reopenCount,
    confidence: onboarding.confidence ?? 0,
    ...candidatesOf(result.data),
    // A read happened (it named something) and gave no kind (ADD-43).
    ...(sent && detected === null && hasRead(onboarding.defaults)
      ? { unknownKind: true }
      : {}),
  };
};

/** VM-1: the kind a draft opens as. */
const draftKind = ({
  saved,
  unknown,
  own,
  detected,
  given,
}: {
  saved: boolean;
  unknown: boolean;
  own: ApiItemType;
  detected: ApiItemType | null;
  given: ApiItemType | undefined;
}): ApiItemType => {
  if (unknown) return given ?? own;
  return saved ? own : (detected ?? given ?? own);
};

type Candidates = {
  readonly duplicateChecked?: boolean;
  readonly candidates?: {
    readonly edges: readonly {
      readonly node: {
        readonly confidence: number;
        readonly item: { readonly name: string; readonly vintage?: unknown };
      };
    }[];
  } | null;
};

const yearOf = (vintage: unknown): { year?: string } => {
  const year = readYear(vintage);
  return year === undefined ? {} : { year };
};

/** The read's look-alikes: how many, and the first (`Which one?`, N14). */
const candidatesOf = (
  data: Candidates,
): Pick<
  DefaultValuesResult,
  "candidateCount" | "topCandidate" | "duplicateChecked"
> => {
  const top = data.candidates?.edges[0]?.node;
  return {
    candidateCount: data.candidates?.edges.length ?? 0,
    duplicateChecked: data.duplicateChecked === true,
    ...(top === undefined
      ? {}
      : {
          topCandidate: {
            name: top.item.name,
            confidence: top.confidence,
            // F-8 (FR-1): its year, so a read of another vintage asks.
            ...yearOf(top.item.vintage),
          },
        }),
  };
};

type Onboarding = {
  id: string;
  defaults: unknown;
  confidence: number | null;
  frontLabelImageId: string | null;
  backLabelImageId: string | null;
};

/** A session's read, as the form's defaults in `itemType`'s words. */
const readOf = (
  itemType: ApiItemType,
  onboarding: Onboarding,
  sent: boolean,
): DefaultValuesResult => ({
  defaults: formDefaultsFromOnboarding(itemType, onboarding.defaults),
  itemOnboardingId: onboarding.id,
  confidence: onboarding.confidence ?? 0,
  wasRead: hasRead(onboarding.defaults),
  // A resumed draft sends no ids; the session remembers what it read.
  labelSent:
    sent ||
    onboarding.frontLabelImageId !== null ||
    onboarding.backLabelImageId !== null,
  ...(onboarding.frontLabelImageId === null
    ? {}
    : { frontLabelFileId: onboarding.frontLabelImageId }),
});

/**
 * {@link readDefaults} as the machine's actor. With `draft`, the read is
 * tracked in `captureDrafts` (X05): a read already tracked under this session
 * id — still running, or settled while the person was away — is adopted
 * rather than asked again. R-32: a saved draft's adopted read may be from
 * before it was finished, so how it stands is asked; a closed one isn't held,
 * since Undo can reopen it.
 */
export const fetchDefaults = fromPromise(
  async ({
    input,
  }: {
    input: FetchDefaultsInput;
  }): Promise<DefaultValuesResult> => {
    const { draft, itemOnboardingId: id } = input;
    if (draft === undefined) return readDefaults(input);
    let adopted = true;
    const read = () =>
      captureDrafts.track(id, draft, () => {
        adopted = false;
        return readDefaults(input);
      });
    let result = await read();
    if (input.resumed !== true) return result;
    // A read refused again (no `reopenCount`) says nothing of the draft either.
    const now =
      adopted || result.reopenCount === undefined
        ? await readDraftNow(input.urqlClient, id).catch(() => null)
        : null;
    // R-94: saved since that read, so it is not what the draft holds.
    if (now?.status === "NEEDS_DETAILS") {
      captureDrafts.release(id);
      result = await read();
    }
    const closed = result.closed ?? closedDraft(id, now);
    if (closed === undefined) {
      // R-94: a saved draft's read costs nothing to ask again, and Undo or To
      // finish can change the draft, so it isn't held. A failed one is.
      if (!adopted && result.extractionError === undefined) {
        captureDrafts.release(id);
      }
      // VM-1: a read adopted from before it was a draft names its kind too.
      const kind =
        result.itemType ??
        (result.unknownKind === true && input.kindGiven === true
          ? undefined
          : result.sessionItemType);
      return {
        ...result,
        ...(kind === undefined ? {} : { itemType: kind }),
        // VN-4: the shot's own read doesn't say where the draft goes.
        ...(now?.noCellar === true ? { noCellar: true } : {}),
      };
    }
    captureDrafts.release(id);
    return { ...result, closed };
  },
);
