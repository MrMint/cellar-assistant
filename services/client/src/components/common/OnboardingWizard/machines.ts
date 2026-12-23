import { isEmpty, isNil, isNotNil, not } from "ramda";
import type { Client } from "urql";
import {
  assign,
  createMachine,
  enqueueActions,
  type PromiseActorLogic,
} from "xstate";
import { readYear } from "@/components/capture/which-one/is-this";
import { keepCode } from "@/components/capture/which-one/unsaved";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import type { Barcode } from "@/constants";
import { type AiOutcome, retryPhrase } from "@/lib/ai/outcome";
import { closeOnboarding } from "./actors/closeOnboarding";
import { fetchDefaults } from "./actors/fetchDefaults";
import { insertCellarItem } from "./actors/insertCellarItem";
import { rereadLabels } from "./actors/rereadLabels";
import { searchByBarcode } from "./actors/searchByBarcode";
import { searchByImage } from "./actors/searchByImage";
import { searchCatalog } from "./actors/searchCatalog";
import type {
  ClosedDraft,
  CloseOnboardingInput,
  DefaultValuesResult,
  FetchDefaultsInput,
  InsertCellarItemInput,
  InsertCellarItemResult,
  RereadLabelsInput,
  RereadLabelsResult,
  SearchByImageInput,
  SearchCatalogInput,
  ShotFacts,
  TopCandidate,
  UploadFilesInput,
  UploadItemImageInput,
  UploadItemImageResult,
} from "./actors/types";
import { uploadFiles } from "./actors/uploadFiles";
import { uploadItemImage } from "./actors/uploadItemImage";
import {
  addAnotherHref,
  canQuickAdd,
  type ExistingItem,
  emptyDefaults,
  finishedHref,
  type OnboardingDefaults,
} from "./adapter";
import type { CatalogMatch } from "./catalog-match";
import { CellarRefused, DraftClosedError } from "./draft-bottles";
import type { LeftReads } from "./keep-left-read";

/**
 * How long `matching` waits for `itemSearch` before showing the form anyway.
 * A text search is one embedding plus a vector query; past this the provider
 * is struggling, and the person should not be left watching a spinner for a
 * suggestion.
 */
export const CATALOG_MATCH_TIMEOUT_MS = 8000;

/** `push` is all the machine needs of `useNavigate()`. */
type Navigate = { push: (href: string) => void };

/** What the page tells the read about itself, to track it (X05). */
type DraftInput = {
  /** Where "Review" goes for this session id and type. */
  readonly resumeHref: (
    itemOnboardingId: string,
    itemType: ApiItemType,
    /** F-59: the cellar the bottle was aimed at, for "Review" to reopen on. */
    cellarId?: string,
  ) => string;
  /** R-452: `UploadFilesInput.onSending`. */
  readonly onSending?: UploadFilesInput["onSending"];
  /** LB36: `FetchDefaultsInput.leftReads`. */
  readonly leftReads?: LeftReads;
  /** R-461: `InsertCellarItemInput.onAdding`. */
  readonly onAdding?: InsertCellarItemInput["onAdding"];
};

/**
 * The add-a-bottle flow, snap-once (X05, N21) over `82450ad1`'s machine.
 *
 * **One photo, and the read starts at the shutter.** The capture step
 * (`index.tsx`, `pictureOnboardingMachine`) is one live camera that reads a
 * barcode while you frame the label; the shutter's photo is the front label,
 * and it is also the display photo (N21) and the photo-search query (G32,
 * D12). `COMPLETE` goes straight to `upload` → `analyze`, while the photo
 * search runs beside the read (`imageSearch`, spawned once the label is up,
 * never waited for). **The bytes go up once** (X06): the read, the photo
 * search and the bottle's display image all use the one `label-front` file.
 * The back label is an optional re-read from the draft card
 * (`form.rereading`), never a step in the way.
 *
 * What carried over from the restored machine, unchanged in meaning:
 *
 * - **Actors** are the new API's: presigned label uploads,
 *   `startItemOnboarding`, `barcode(code).items`, `attachItemImage`,
 *   `addItemToCellar`. No `userId` anywhere (C4).
 * - **`itemOnboardingId` is minted once** and names the bottles (R-32), so a
 *   retried analysis reuses the session and a retried add files one bottle.
 * - **Quick add (Q7, N02)** is entered only through `canQuickAdd`: a label
 *   photographed and read at ≥ 0.9, an *exact* catalogue match, a cellar to
 *   file into. Its `CONFIRM` files a bottle of the matched item — it never
 *   creates one (D25: nothing new enters the catalogue without a tap).
 * - **`matching` (N19)**: the name read goes to `itemSearch`; a match leads
 *   the draft card with "Is it this one? +1 bottle".
 * - **`analyze` failures that are answers** (no label, a menu, no provider)
 *   resolve with empty defaults and words for the person (N07); only a
 *   transport failure takes `retryAnalyze`.
 *
 * New here:
 *
 * - The read is **tracked outside the component** (`components/capture/
 *   drafts.ts`) when `draft` is given, so "Keep going in the background"
 *   can leave the page without losing it, and `resumeId` reopens the draft
 *   on the same session — no second model call.
 * - The type and the cellar can change before the bottle is filed
 *   (`SET_TYPE` while framing, and on a typed draft's form; `SET_CELLAR`
 *   until it is filed), because they
 *   are defaults (last used), not route facts, on the generic add page.
 * - The ending is a success sheet (`finalPrompt`): Snap another · Open it
 *   now (N21). "Open it now" shows the bottle's page, where opening it is
 *   one tap; it never uncorks anything itself (X06's call).
 * - A draft resumed after a full reload has lost its capture, but the session
 *   remembers the label's file (`frontLabelFileId` from the read), which is
 *   what its photo and display image come back from.
 */
const newSession = (resumeId: string | undefined) => {
  const id = resumeId ?? crypto.randomUUID();
  return { itemOnboardingId: id, filedAs: id };
};

/** What this page knows of a session it hasn't asked the server about. */
const NOTHING_READ = {
  sessionOpen: false,
  readAt: undefined,
  reopenCount: 0,
} as const;

/** A photo taken in this run, not a draft reopened from To finish. */
const shotHere = (context: {
  frontLabel?: string;
  resumed: boolean;
}): boolean => context.frontLabel !== undefined && !context.resumed;

/**
 * F-4: a draft nothing was read into (typed, or R-454: a photo that couldn't
 * be read), so its kind is the person's choice, not a read's answer.
 */
export const typedDraft = (context: {
  wasRead: boolean;
  cellarItemId?: string;
}): boolean => !context.wasRead && context.cellarItemId === undefined;

/**
 * ADD-44: the photo could not be read. Either nothing on it was readable
 * ("Too blurry to read"), or F-63: the reader itself failed or could not be
 * reached ("Couldn't read the label"). Both read nothing, so neither may land
 * as `What is it?` in the picked kind as though the label had been read.
 * A limit or a paused reader (`user-cap`, `service-budget`, `unavailable`)
 * read nothing either, and the strip says which (CAPTURE-10).
 */
export const unreadable = (outcome: AiOutcome | undefined): boolean =>
  outcome?.kind === "nothing-read" ||
  outcome?.kind === "rejected" ||
  outcome?.kind === "retryable" ||
  outcome?.kind === "user-cap" ||
  outcome?.kind === "service-budget" ||
  outcome?.kind === "unavailable";

/**
 * F-63: what the strip says of an unreadable photo. Nothing on it to read
 * is the strip's own "Too blurry to read" (no reason); a reader that failed
 * or could not be reached says so instead (as `settle.ts` does for a batch),
 * and a limit says when to try again.
 */
export const unreadableReason = (
  outcome: AiOutcome | undefined,
): string | undefined => {
  switch (outcome?.kind) {
    case "nothing-read":
    case "rejected":
      return undefined;
    case "user-cap":
      return `Limit reached. Try again ${retryPhrase(outcome.retryAt) ?? "later"}`;
    case "service-budget":
      return `Reading is paused. Try again ${retryPhrase(outcome.retryAt) ?? "later"}`;
    case "unavailable":
      return "Reading labels is paused";
    default:
      return "Couldn't read the label";
  }
};

/** Decisions G (P8: 100% right at p ≥ 0.9): the floor for `Is this it?`. */
export const NEAR_MATCH_FLOOR = 0.9;

/**
 * Decisions G, N14: one look-alike, likely the same item, that the catalogue
 * lookup did not file as an exact match (an exact sure match lands, RA-2).
 * Only when the server says the duplicate check answered for this read
 * (FR-2, `ItemOnboarding.duplicateChecked`): otherwise `confidence` is how
 * close the name was, not how likely it is the same item.
 *
 * F-8 (FR-1, N46 3): the same name at another vintage always asks — never a
 * silent +1 (the catalogue lookup drops other vintages) and never a plain
 * New. Its sheet's primary is `Add the <year>`. That is the name read and the
 * year read, not a score, so it asks with or without the check.
 */
export const isNearMatch = ({
  duplicateChecked,
  candidateCount,
  topCandidate,
  defaults,
}: {
  duplicateChecked: boolean;
  candidateCount: number;
  topCandidate?: TopCandidate;
  defaults?: { values: { name: string; attributes?: Record<string, unknown> } };
}): boolean => {
  if (candidateCount !== 1 || topCandidate === undefined) return false;
  if (sameName(topCandidate.name, defaults?.values.name ?? "")) {
    // H-8: the same name and year is the exact match (RA-2's lane).
    const year = readYear(defaults?.values.attributes?.vintage);
    return year !== undefined && year !== topCandidate.year;
  }
  return duplicateChecked && topCandidate.confidence >= NEAR_MATCH_FLOOR;
};

const sameName = (a: string, b: string): boolean =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

export const OnboardingMachine = createMachine(
  {
    id: "onboarding-wizard",
    initial: "init",
    types: {} as {
      input: {
        urqlClient: Client;
        cellarId?: string | null;
        navigate: Navigate;
        itemType: ApiItemType;
        /** VM-1: `itemType` was said, not only the page's default. */
        kindGiven?: boolean;
        /** Track the read for background continuation (X05). */
        draft?: DraftInput;
        /** Reopen this onboarding's draft rather than starting a new one. */
        resumeId?: string;
        /** The resumed draft's photo, when the page still has it. */
        resumePhoto?: string;
        /**
         * Capture-Place `resume-failed`'s `Try again`: read this stored label
         * file again, in a new session (the failed one counts as retried).
         */
        retryFileId?: string;
        /** WM-2: "Don't add to a cellar" was picked before it opened. */
        noCellar?: boolean;
        /** "Snap another": start over in place. Default: `addAnotherHref`. */
        onRestart?: () => void;
      };
      context: {
        urqlClient: Client;
        barcode?: Barcode;
        frontLabel?: string;
        backLabel?: string;
        frontLabelFileId?: string;
        /**
         * F-6 (FR-3): the photo router's kind for this shot, or null when it
         * asked and was unsure; absent when no router saw it. The read reuses
         * it rather than asking (and charging) the type question again.
         */
        routedItemType?: ApiItemType | null;
        /** C11: where and when the label was shot. */
        shot?: ShotFacts;
        backLabelFileId?: string;
        displayImageDataUrl?: string;
        /**
         * The display photo, already uploaded: the front label's file when
         * the display photo is the front label (N21). Attached as it is.
         */
        displayImageFileId?: string;
        itemOnboardingId: string;
        /** Whether a label photograph actually reached the read. */
        labelSent: boolean;
        /** A label read found something. */
        wasRead: boolean;
        /**
         * V1-4: the server holds this session. Opened offline, the form has
         * none yet, and nothing can be saved to it until one is started.
         */
        sessionOpen: boolean;
        /** H-62: the cellar the server refused; cleared from `cellarId`. */
        refusedCellarId?: string;
        /** VF-13: the person picked "Don't add to a cellar". */
        noCellar: boolean;
        defaults?: OnboardingDefaults;
        /**
         * Why nothing was read, as words for a person (N07: chosen by
         * `aiOutcome`, never the server's message). Shown above the form.
         */
        extractionError?: AiOutcome;
        existingItemId?: string;
        /** The filed item's name, for the success sheet. */
        itemName?: string;
        /** Items the person said no to — never offered back. */
        declinedItemIds: readonly string[];
        /** N19: the catalogue item the label names, if there is one. */
        catalogMatch?: CatalogMatch;
        /**
         * DECISIONS 34 (2): the match the person said "Not this" to. Typing
         * its name and maker again warns, and "Add that one instead" files it.
         */
        declinedMatch?: CatalogMatch;
        /** G32/D12: what the front photo looks like in the catalogue. */
        imageMatches: readonly ExistingItem[];
        /**
         * X05: a back-label re-read's answer, for the draft card to fill
         * into fields the person has not touched. `id` changes per re-read.
         */
        refill?: { id: string; defaults: OnboardingDefaults };
        /** The back-label re-read could not be made. */
        rereadError?: AiOutcome | string;
        /**
         * The bottle being filed is a catalogue item (quick-add, a match, a
         * photo match), so the onboarding `analyze` opened is closed as
         * `MATCHED` once it is filed rather than left open forever.
         */
        filedMatch?: boolean;
        /** R-469: the code in hand as it was picked, for `keepCode`. */
        matchCode?: Barcode;
        /** YA-3: bottles that were in the cellar before this add. */
        alreadyIn?: number;
        /** This run has tried to file its bottles once. */
        addTried?: boolean;
        /** The cellar_items ID after adding item to cellar (used for redirect) */
        cellarItemId?: string;
        /**
         * R-32: the draft whose ids the bottles get, so a retry or another
         * device files none twice. A back-label re-read moves the session
         * (`itemOnboardingId`), not this.
         */
        filedAs: string;
        /** R-32: the draft opened here was finished or deleted already. */
        closedDraft?: ClosedDraft;
        /** H-77: how many bottles this is to land as. */
        quantity: number;
        /** Every bottle filed; `cellarItemId` is the first. */
        cellarItemIds?: readonly string[];
        /** Q1: the batch they went in as, and how many that put in. */
        batchId?: string;
        filedCount?: number;
        cellarId?: string;
        navigate: Navigate;
        retryCount: number;
        /** AI analysis confidence score (0-1) */
        confidence?: number;
        /** Whether quick add mode is enabled for this session */
        quickAddEnabled: boolean;
        itemType: ApiItemType;
        /**
         * ITEM-1: the kind the server's session was opened as. A typed
         * draft's kind can change on the form; the form saves it before
         * `confirm`, which creates the item in the session's kind.
         */
        sessionItemType?: ApiItemType;
        /** VM-1: `FetchDefaultsInput.kindGiven`. */
        kindGiven: boolean;
        draft?: DraftInput;
        resumed: boolean;
        /**
         * H5-202: the session's `reopenCount` when it was read; the close
         * of a matched bottle expects it (0 for a session started here).
         */
        reopenCount: number;
        /** R-95: `DefaultValuesResult.readAt`. */
        readAt?: string;
        /**
         * VN-1: the stored draft's own kind, cellar, and "none" chosen, as last
         * read. Like `readAt`, they are `filedAs`'s: a back-label re-read moves
         * the session and leaves them (R-280).
         */
        savedKind?: ApiItemType;
        savedIn: string | null;
        savedNone: boolean;
        /** The page fixed the cellar (`/cellars/<id>/…/add`): a draft's own
         * cellar does not replace it. */
        cellarPinned: boolean;
        onRestart?: () => void;
        /** Why the last step failed, when it did (upload, add to cellar). */
        error?: string;
        /** R-47: the cellar that refused the bottle: another is to be picked. */
        addRefusedBy?: string;
        /** The display photo could not be saved; the item was. */
        imageError?: string;
        /** MC-whichone: the session's catalogue look-alikes, counted. */
        candidateCount: number;
        /** The read named no kind of drink (ADD-43). */
        unknownKind: boolean;
        /** Decisions G: the first look-alike and how likely it is the same. */
        topCandidate?: TopCandidate;
        /** FR-2: the server says the duplicate check answered for this read. */
        duplicateChecked: boolean;
      };
      events:
        | {
            type: "COMPLETE";
            barcode?: Barcode;
            frontLabel?: string;
            existingItemId?: string;
            /** The chosen existing item's type and name (barcode chooser). */
            existingItemType?: ApiItemType;
            existingItemName?: string;
            displayImageDataUrl?: string;
            declinedItemIds?: readonly string[];
            /**
             * Decisions I: the router already uploaded this label photo, so
             * the read takes that file and nothing is sent twice.
             */
            frontLabelFileId?: string;
            /** F-6: the router's answer for this shot (`routedItemType`). */
            routedItemType?: ApiItemType | null;
            shot?: ShotFacts;
          }
        | { type: "SET_TYPE"; itemType: ApiItemType }
        /** `chosen`: the person picked it; a default or a refusal is not. */
        | { type: "SET_CELLAR"; cellarId: string | null; chosen?: boolean }
        | { type: "CLOSED"; closed: ClosedDraft }
        /** VN-1: the draft was read again, and the form follows it. */
        | {
            type: "FOLLOWED";
            readAt: string;
            savedKind: ApiItemType;
            savedIn: string | null;
            savedNone: boolean;
            /** The session's own, when that draft is still the session. */
            reopenCount?: number;
            sessionItemType?: ApiItemType;
            /** Its kind, when that was changed somewhere else. */
            itemType?: ApiItemType;
            sessionOpen?: true;
          }
        /** R-423: a typed form come back is the draft it was, not another. */
        | { type: "GO_ON_AS"; onboardingId: string }
        /** R-423: that draft has ended, so the typed form is a new drink's. */
        | { type: "START_FRESH" }
        /** R-47: the draft's cellar is not one the person can add to. */
        | { type: "REFUSE_CELLAR" }
        | { type: "SET_QUANTITY"; quantity: number }
        | {
            type: "CREATED";
            /** Absent when its bottles are in or owed and it couldn't be read. */
            itemId?: string;
            name?: string;
            /** R-397: the bottles that went in with it. */
            filed?: Pick<
              InsertCellarItemResult,
              "cellarItemIds" | "batchId" | "count"
            >;
          }
        | { type: "USE_MATCH"; code?: Barcode }
        | { type: "DISMISS_MATCH" }
        | { type: "USE_DECLINED_MATCH"; code?: Barcode }
        | { type: "USE_IMAGE_MATCH"; item: ExistingItem; code?: Barcode }
        | { type: "DISMISS_IMAGE_MATCHES" }
        | { type: "BACK_LABEL"; image: string }
        | { type: "SNAP_ANOTHER" }
        | { type: "DONE" }
        | { type: "CONFIRM" }
        | { type: "EDIT" }
        | { type: "RETRY" }
        /** `Which one?` answered None of these: the draft, in the form. */
        | { type: "NONE_OF_THESE" }
        | {
            type: "xstate.done.actor.imageSearch";
            output: ExistingItem[];
          }
        | { type: "xstate.error.actor.imageSearch"; error: unknown };
      actors:
        | {
            src: "uploadFiles";
            logic: typeof uploadFiles;
          }
        | {
            src: "insertCellarItem";
            logic: PromiseActorLogic<
              InsertCellarItemResult,
              InsertCellarItemInput
            >;
          }
        | {
            src: "fetchDefaults";
            logic: PromiseActorLogic<DefaultValuesResult, FetchDefaultsInput>;
          }
        | {
            src: "searchCatalog";
            logic: PromiseActorLogic<CatalogMatch | null, SearchCatalogInput>;
          }
        | {
            src: "searchByImage";
            logic: PromiseActorLogic<ExistingItem[], SearchByImageInput>;
          }
        | {
            src: "rereadLabels";
            logic: PromiseActorLogic<RereadLabelsResult, RereadLabelsInput>;
          }
        | {
            src: "uploadItemImage";
            logic: PromiseActorLogic<
              UploadItemImageResult,
              UploadItemImageInput
            >;
          }
        | {
            src: "closeOnboarding";
            logic: PromiseActorLogic<boolean, CloseOnboardingInput>;
          };
      delays: "catalogMatchTimeout";
    },
    context: ({ input }) => ({
      ...newSession(input.resumeId),
      quantity: 1,
      urqlClient: input.urqlClient,
      cellarId: input.cellarId ?? undefined,
      navigate: input.navigate,
      retryCount: 0,
      quickAddEnabled: true, // Enable quick add by default
      declinedItemIds: [],
      imageMatches: [],
      labelSent: false,
      wasRead: false,
      sessionOpen: false,
      noCellar: input.noCellar === true,
      itemType: input.itemType,
      kindGiven: input.kindGiven === true,
      savedIn: null,
      savedNone: false,
      draft: input.draft,
      resumed: input.resumeId !== undefined,
      reopenCount: 0,
      cellarPinned: input.cellarId !== undefined && input.cellarId !== null,
      frontLabel: input.resumePhoto,
      displayImageDataUrl: input.resumePhoto,
      ...(input.resumeId === undefined && input.retryFileId !== undefined
        ? {
            frontLabelFileId: input.retryFileId,
            displayImageFileId: input.retryFileId,
          }
        : {}),
      onRestart: input.onRestart,
      candidateCount: 0,
      unknownKind: false,
      duplicateChecked: false,
    }),
    on: {
      // The photo search runs beside the read and lands whenever it lands
      // (a late answer still leads the draft card). Never waited for.
      "xstate.done.actor.imageSearch": {
        actions: assign({
          imageMatches: ({ event, context }) =>
            event.output.filter(
              (match) => !context.declinedItemIds.includes(match.item.itemId),
            ),
        }),
      },
      // A photo search that failed is one with nothing to offer — never the
      // flow's failure (an unhandled child error would stop the machine).
      "xstate.error.actor.imageSearch": {},
      // Until the bottle is filed, the cellar is a default the person can
      // change (X05: defaulted, not asked).
      SET_CELLAR: {
        guard: ({ context }) => isNil(context.cellarItemId),
        actions: assign({
          cellarId: ({ event }) => event.cellarId ?? undefined,
          noCellar: ({ event }) =>
            event.cellarId === null && event.chosen === true,
        }),
      },
      SET_QUANTITY: {
        guard: ({ context }) => isNil(context.cellarItemId),
        actions: assign({ quantity: ({ event }) => event.quantity }),
      },
    },
    states: {
      init: {
        always: [
          { guard: ({ context }) => context.resumed, target: "analyze" },
          // `Try again` on a failed read: the stored photo, read afresh.
          {
            guard: ({ context }) => isNotNil(context.frontLabelFileId),
            actions: "startImageSearch",
            target: "analyze",
          },
          { target: "wizard" },
        ],
      },
      wizard: {
        on: {
          SET_TYPE: {
            actions: assign({ itemType: ({ event }) => event.itemType }),
          },
          COMPLETE: [
            {
              guard: ({ event }) =>
                isNil(event.existingItemId) &&
                isNotNil(event.frontLabel) &&
                isNotNil(event.frontLabelFileId),
              actions: [
                assign({
                  frontLabel: ({ event }) => event.frontLabel,
                  displayImageDataUrl: ({ event }) => event.frontLabel,
                  frontLabelFileId: ({ event }) => event.frontLabelFileId,
                  // N21: the display photo is the front label, so its file is.
                  displayImageFileId: ({ event }) => event.frontLabelFileId,
                  declinedItemIds: ({ event }) => event.declinedItemIds ?? [],
                  defaults: undefined,
                  catalogMatch: undefined,
                  routedItemType: ({ event }) => event.routedItemType,
                  shot: ({ event }) => event.shot,
                }),
                "startImageSearch",
              ],
              target: "analyze",
            },
            {
              guard: ({ event }) => isNil(event.existingItemId),
              actions: [
                assign({
                  barcode: ({ event }) => event.barcode,
                  frontLabel: ({ event }) => event.frontLabel,
                  // N21: the display photo is the front label.
                  displayImageDataUrl: ({ event }) => event.frontLabel,
                  declinedItemIds: ({ event }) => event.declinedItemIds ?? [],
                  defaults: undefined,
                  catalogMatch: undefined,
                  routedItemType: ({ event }) => event.routedItemType,
                  shot: ({ event }) => event.shot,
                }),
              ],
              target: "upload",
            },
            {
              guard: ({ event, context }) =>
                isNotNil(event.existingItemId) && isNotNil(context.cellarId),
              actions: "chooseExisting",
              target: "addItemToCellar",
            },
            {
              guard: ({ event }) => isNotNil(event.existingItemId),
              actions: "chooseExisting",
              target: "uploadImage",
            },
          ],
        },
      },
      upload: {
        invoke: {
          src: "uploadFiles",
          input: ({
            context: { backLabel, frontLabel, urqlClient, draft },
          }) => ({
            urqlClient,
            backLabel,
            frontLabel,
            ...(draft?.onSending === undefined
              ? {}
              : { onSending: draft.onSending }),
          }),
          onDone: {
            target: "analyze",
            actions: [
              assign({
                backLabelFileId: ({ event }) => event.output.backLabelFileId,
                frontLabelFileId: ({ event }) => event.output.frontLabelFileId,
                // N21: the display photo is the front label, so its file is.
                displayImageFileId: ({ event, context }) =>
                  context.displayImageDataUrl === context.frontLabel
                    ? event.output.frontLabelFileId
                    : undefined,
              }),
              // G32/D12: the same file is the photo-search query (X06: no
              // second upload of the same bytes).
              "startImageSearch",
            ],
          },
          // The photos could not be stored, so read nothing and go on to the
          // form — the session still opens, and the reason is shown.
          onError: {
            target: "analyze",
            actions: assign({
              frontLabelFileId: undefined,
              backLabelFileId: undefined,
              error: ({ event }) =>
                event.error instanceof Error
                  ? `The label photos could not be uploaded: ${event.error.message}`
                  : "The label photos could not be uploaded.",
            }),
          },
        },
      },
      retryAnalyze: {
        after: {
          100: [
            {
              guard: ({ context }) => context.retryCount < 2,
              target: "analyze",
              actions: assign({
                retryCount: ({ context }) => context.retryCount + 1,
              }),
            },
            // R-4: a blank form here would be saved over the real draft.
            { guard: ({ context }) => context.resumed, target: "unopened" },
            {
              actions: assign({
                defaults: () => emptyDefaults(),
              }),
              target: "form",
            },
          ],
        },
      },
      /**
       * R-4: a saved draft that couldn't be read: only Try again. R-32: or
       * one that was finished or deleted already (`closedDraft`).
       */
      unopened: {
        on: {
          RETRY: { target: "analyze", actions: assign({ retryCount: 0 }) },
        },
      },
      analyze: {
        invoke: {
          src: "fetchDefaults",
          input: ({
            context: {
              urqlClient,
              itemType,
              itemOnboardingId,
              barcode,
              backLabelFileId,
              frontLabelFileId,
              draft,
              frontLabel,
              resumed,
              cellarId,
              noCellar,
              routedItemType,
              kindGiven,
              shot,
            },
          }) => ({
            urqlClient,
            kindGiven,
            itemType,
            itemOnboardingId,
            barcode,
            backLabelFileId,
            frontLabelFileId,
            resumed,
            // A resumed draft already has its cellar.
            ...(resumed || !isNotNil(cellarId) ? {} : { cellarId }),
            ...(noCellar && !resumed ? { noCellar } : {}),
            ...(routedItemType === undefined ? {} : { routedItemType }),
            ...(shot === undefined ? {} : { shot }),
            // LB36: a saved draft is on To finish as it is.
            ...(resumed || draft?.leftReads === undefined
              ? {}
              : { leftReads: draft.leftReads }),
            draft:
              draft === undefined
                ? undefined
                : {
                    label: itemTypeLabel(itemType).toLowerCase(),
                    resumeHref: draft.resumeHref(
                      itemOnboardingId,
                      itemType,
                      cellarId,
                    ),
                    ...(frontLabel === undefined ? {} : { photo: frontLabel }),
                  },
          }),
          onError: {
            target: "retryAnalyze",
          },
          onDone: [
            {
              guard: ({ event }) => event.output.closed !== undefined,
              target: "unopened",
              actions: assign({
                closedDraft: ({ event }) => event.output.closed,
              }),
            },
            {
              target: "sorting",
              actions: [
                assign({
                  candidateCount: ({ event }) =>
                    event.output.candidateCount ?? 0,
                  unknownKind: ({ event }) => event.output.unknownKind === true,
                  quantity: ({ event, context }) =>
                    event.output.quantity ?? context.quantity,
                  // H5C-be-mig-1: only a resumed draft carries a count of its
                  // own; a session started here closes expecting 0.
                  reopenCount: ({ event, context }) =>
                    context.resumed ? (event.output.reopenCount ?? 0) : 0,
                  readAt: ({ event }) => event.output.readAt,
                  shot: ({ event, context }) =>
                    context.resumed ? event.output.shot : context.shot,
                  savedKind: ({ event, context }) =>
                    event.output.sessionItemType ??
                    event.output.itemType ??
                    context.itemType,
                  savedIn: ({ event }) => event.output.draftCellarId ?? null,
                  savedNone: ({ event }) => event.output.noCellar === true,
                  topCandidate: ({ event }) => event.output.topCandidate,
                  duplicateChecked: ({ event }) =>
                    event.output.duplicateChecked === true,
                  itemOnboardingId: ({ event }) =>
                    event.output.itemOnboardingId,
                  filedAs: ({ event }) => event.output.itemOnboardingId,
                  // F-227: the label's own kind, when the read moved to it.
                  itemType: ({ event, context }) =>
                    event.output.itemType ?? context.itemType,
                  sessionItemType: ({ event, context }) =>
                    event.output.sessionItemType ??
                    event.output.itemType ??
                    context.itemType,
                  defaults: ({ event }) => event.output.defaults,
                  confidence: ({ event }) => event.output.confidence,
                  extractionError: ({ event }) => event.output.extractionError,
                  sessionOpen: true,
                  refusedCellarId: ({ event, context }) =>
                    event.output.cellarRefused === true
                      ? context.cellarId
                      : undefined,
                  wasRead: ({ event }) => event.output.wasRead === true,
                  labelSent: ({ event, context }) =>
                    event.output.labelSent ??
                    (isNotNil(context.frontLabelFileId) ||
                      isNotNil(context.backLabelFileId)),
                  noCellar: ({ event, context }) =>
                    context.resumed
                      ? !context.cellarPinned && event.output.noCellar === true
                      : context.noCellar,
                  // F-59: a saved draft opens on the cellar it was saved
                  // against, not the last-used default set at mount.
                  cellarId: ({ event, context }) => {
                    if (event.output.cellarRefused === true) return undefined;
                    // VH-11: told to go in none, it does.
                    if (!context.cellarPinned && event.output.noCellar === true)
                      return undefined;
                    return context.cellarPinned ||
                      isNil(event.output.draftCellarId)
                      ? context.cellarId
                      : event.output.draftCellarId;
                  },
                }),
                // A resumed draft uploaded nothing here: its label's file is
                // the one the session stored (X06), and so is its display
                // photo, unless the page still holds a different capture.
                enqueueActions(({ context, event, enqueue }) => {
                  const stored = event.output.frontLabelFileId;
                  if (!context.resumed || isNotNil(context.frontLabelFileId)) {
                    return;
                  }
                  if (isNil(stored)) return;
                  enqueue.assign({
                    frontLabelFileId: stored,
                    displayImageFileId:
                      context.displayImageDataUrl === context.frontLabel
                        ? stored
                        : undefined,
                  });
                  enqueue("startImageSearch");
                }),
              ],
            },
          ],
        },
      },
      // Capture-Camera § The rule for a read (RA-2): what the read asks
      // before anything is looked up or filled in.
      sorting: {
        always: [
          // MC-whichone: two or more look-alikes ask `Which one?`, by the
          // server's list (no confidence threshold here, so a reranker's
          // "same item" answer drives it unchanged).
          {
            guard: ({ context }) => context.candidateCount >= 2,
            target: "asked",
          },
          // A photo shot here that could not be read: the strip says so and
          // the next photo replaces it. Before the kind's ask (F-63): a read
          // that failed named no kind because it read nothing.
          {
            guard: ({ context }) =>
              shotHere(context) && unreadable(context.extractionError),
            target: "unreadable",
          },
          // A photo shot here that named no kind asks `What is it?`.
          {
            guard: ({ context }) => shotHere(context) && context.unknownKind,
            target: "askedKind",
          },
          { target: "matching" },
        ],
      },
      // `Which one?`: a camera shot goes back to the camera with the ask on
      // the strip (the session lists on To finish by itself); a draft
      // reopened here shows the sheet over the page.
      asked: {
        on: {
          NONE_OF_THESE: {
            target: "form",
            actions: assign({ candidateCount: 0 }),
          },
        },
      },
      askedKind: {},
      unreadable: {},
      /** Decisions G: `Is this it?` waits on the strip and in To finish. */
      nearMatch: {},
      matching: {
        // The lookup is a convenience, so it never holds the form hostage: a
        // search that has not answered in time is the old path to the form.
        // (Leaving the state stops the invoked actor; its late answer is
        // dropped.)
        after: {
          catalogMatchTimeout: [
            {
              guard: ({ context }) => shotHere(context) && isNearMatch(context),
              target: "nearMatch",
            },
            { target: "form" },
          ],
        },
        invoke: {
          src: "searchCatalog",
          input: ({
            context: { urqlClient, itemType, defaults, declinedItemIds },
          }) => ({
            urqlClient,
            itemType,
            defaults: defaults ?? emptyDefaults(),
            excludeItemIds: declinedItemIds,
          }),
          onDone: [
            // High confidence + quick add enabled + a label was read → quickReview
            {
              guard: ({ context, event }) =>
                context.quickAddEnabled &&
                canQuickAdd({
                  labelSent: context.labelSent,
                  confidence: context.confidence,
                  defaults: context.defaults,
                  match: event.output,
                  // VF-13: with no cellar picked on purpose, a shot is saved
                  // and there is nothing to ask.
                  settled:
                    isNotNil(context.cellarId) ||
                    (shotHere(context) && context.noCellar),
                }),
              target: "quickReview",
              actions: assign({
                catalogMatch: ({ event }) => event.output ?? undefined,
              }),
            },
            // Decisions G: not an exact sure match, one likely look-alike:
            // `Is this it?` on the strip (the camera goes on).
            {
              guard: ({ context }) => shotHere(context) && isNearMatch(context),
              target: "nearMatch",
            },
            // Default → form, led by the match when there is one
            {
              target: "form",
              actions: assign({
                catalogMatch: ({ event }) => event.output ?? undefined,
              }),
            },
          ],
          // The lookup is a convenience: failing it is the old path.
          onError: { target: "form" },
        },
      },
      quickReview: {
        // The quick-add sheet sends CONFIRM. Only ever a bottle
        // of the matched catalogue item (N02): nothing here creates an item.
        on: {
          CONFIRM: [
            {
              guard: ({ context }) =>
                isNotNil(context.catalogMatch) && isNotNil(context.cellarId),
              actions: "useCatalogMatch",
              target: "addItemToCellar",
            },
            // The "Into" row was switched to "No cellar" while the card was
            // up (X05: the cellar is a default, changeable here): the match
            // is still the item — show it, file no bottle. Without this
            // branch the CONFIRM was dropped and the card sat on "Adding…".
            {
              guard: ({ context }) => isNotNil(context.catalogMatch),
              actions: "useCatalogMatch",
              target: "uploadImage",
            },
          ],
          // "Not this one": the form, without the match and without offering
          // it again.
          EDIT: {
            target: "form",
            actions: assign({
              quickAddEnabled: () => false,
              declinedMatch: ({ context }) =>
                context.catalogMatch ?? context.declinedMatch,
              catalogMatch: undefined,
              declinedItemIds: ({ context }) =>
                isNil(context.catalogMatch)
                  ? context.declinedItemIds
                  : [
                      ...context.declinedItemIds,
                      context.catalogMatch.item.itemId,
                    ],
            }),
          },
        },
      },
      form: {
        initial: "idle",
        on: {
          // R-32: finished on another device while this page was hidden.
          CLOSED: {
            target: "unopened",
            actions: assign({ closedDraft: ({ event }) => event.closed }),
          },
          FOLLOWED: {
            actions: assign(({ event: { type: _, itemType, ...read } }) => ({
              ...read,
              // Another kind's look-alikes are not its own.
              ...(itemType === undefined
                ? {}
                : { itemType, catalogMatch: undefined, imageMatches: [] }),
            })),
          },
          // What the server holds of it is read next, or started (V1-4).
          GO_ON_AS: {
            actions: assign(({ event }) => ({
              ...newSession(event.onboardingId),
              ...NOTHING_READ,
            })),
          },
          START_FRESH: {
            actions: assign(() => ({
              ...newSession(undefined),
              ...NOTHING_READ,
            })),
          },
          // As H-62's: it goes nowhere until a cellar is picked.
          REFUSE_CELLAR: {
            actions: assign({
              refusedCellarId: ({ context }) => context.cellarId,
              cellarId: undefined,
            }),
          },
          // F-4: a typed draft keeps its kind open on the form.
          SET_TYPE: {
            guard: ({ context }) => typedDraft(context),
            actions: assign({ itemType: ({ event }) => event.itemType }),
          },
          // N19: "Is it this one? +1 bottle" — the person tapped it.
          USE_MATCH: [
            {
              guard: ({ context }) =>
                isNotNil(context.catalogMatch) && isNotNil(context.cellarId),
              actions: "useCatalogMatch",
              target: "addItemToCellar",
            },
            {
              guard: ({ context }) => isNotNil(context.catalogMatch),
              actions: "useCatalogMatch",
              target: "uploadImage",
            },
          ],
          DISMISS_MATCH: {
            actions: assign({
              declinedMatch: ({ context }) =>
                context.catalogMatch ?? context.declinedMatch,
              catalogMatch: undefined,
              declinedItemIds: ({ context }) =>
                isNil(context.catalogMatch)
                  ? context.declinedItemIds
                  : [
                      ...context.declinedItemIds,
                      context.catalogMatch.item.itemId,
                    ],
            }),
          },
          // DECISIONS 34 (2): "Add that one instead" — the declined match
          // after all. Files a bottle of it; never creates an item.
          USE_DECLINED_MATCH: [
            {
              guard: ({ context }) =>
                isNotNil(context.declinedMatch) && isNotNil(context.cellarId),
              actions: ["restoreDeclinedMatch", "useCatalogMatch"],
              target: "addItemToCellar",
            },
            {
              guard: ({ context }) => isNotNil(context.declinedMatch),
              actions: ["restoreDeclinedMatch", "useCatalogMatch"],
              target: "uploadImage",
            },
          ],
          // G32/D12: one of the photo matches, tapped. Like USE_MATCH, it
          // files (or shows) a catalogue item; it never creates one.
          USE_IMAGE_MATCH: [
            {
              guard: ({ context }) => isNotNil(context.cellarId),
              actions: "useImageMatch",
              target: "addItemToCellar",
            },
            { actions: "useImageMatch", target: "uploadImage" },
          ],
          DISMISS_IMAGE_MATCHES: {
            actions: assign({
              imageMatches: [],
              declinedItemIds: ({ context }) => [
                ...context.declinedItemIds,
                ...context.imageMatches.map((match) => match.item.itemId),
              ],
            }),
          },
          CREATED: [
            // The server puts the draft's own label on it (R-333): only a
            // photo it has never seen is still to send, or any with no batch.
            {
              guard: ({ context, event }) =>
                event.filed !== undefined &&
                (event.itemId === undefined ||
                  (event.filed.batchId === undefined
                    ? isNil(context.displayImageDataUrl) &&
                      isNil(context.displayImageFileId)
                    : isNil(context.displayImageDataUrl) ||
                      isNotNil(context.displayImageFileId))),
              actions: "noteFiled",
              target: "finalPrompt",
            },
            {
              guard: ({ event }) => event.filed !== undefined,
              actions: "noteFiled",
              target: "uploadImage",
            },
            {
              actions: assign({
                existingItemId: ({ event }) => event.itemId,
                itemName: ({ event }) => event.name,
              }),
              target: "uploadImage",
            },
          ],
        },
        states: {
          idle: {
            on: {
              // X05/N21: the optional back label, read together with the
              // front under a fresh id (`start` is idempotent per id). The
              // answer is the draft itself (YA-1).
              BACK_LABEL: {
                target: "rereading",
                actions: assign({
                  backLabel: ({ event }) => event.image,
                  rereadError: undefined,
                }),
              },
            },
          },
          rereading: {
            invoke: {
              src: "rereadLabels",
              input: ({ context }) => ({
                urqlClient: context.urqlClient,
                itemType: context.itemType,
                barcode: context.barcode,
                frontLabelFileId: context.frontLabelFileId,
                backLabel: context.backLabel ?? "",
                cellarId: context.cellarId,
                noCellar: context.noCellar,
                heldId: context.filedAs,
                readAt: context.readAt,
                shot: context.shot,
              }),
              onDone: {
                target: "idle",
                actions: assign(({ event, context }) =>
                  event.output.extractionError !== undefined
                    ? {
                        rereadError: event.output.extractionError,
                        backLabelFileId: event.output.backLabelFileId,
                      }
                    : {
                        itemOnboardingId: event.output.itemOnboardingId,
                        // YA-1: the server reads it into the draft its front
                        // label is on, undone finishes and all.
                        reopenCount: event.output.reopenCount ?? 0,
                        sessionItemType:
                          event.output.sessionItemType ?? context.itemType,
                        backLabelFileId: event.output.backLabelFileId,
                        confidence: event.output.confidence,
                        labelSent: true,
                        wasRead:
                          context.wasRead || event.output.wasRead === true,
                        sessionOpen: true,
                        ...(event.output.readAt === undefined
                          ? {}
                          : { readAt: event.output.readAt }),
                        ...(event.output.cellarRefused === true
                          ? {
                              refusedCellarId: context.cellarId,
                              cellarId: undefined,
                            }
                          : {}),
                        refill: {
                          id: event.output.itemOnboardingId,
                          defaults: event.output.defaults,
                        },
                        extractionError: context.labelSent
                          ? context.extractionError
                          : undefined,
                      },
                ),
              },
              onError: {
                target: "idle",
                actions: assign({
                  rereadError: ({ event }) =>
                    event.error instanceof Error
                      ? event.error.message
                      : "The back label could not be read.",
                }),
              },
            },
          },
        },
      },
      addItemToCellar: {
        entry: assign({ error: undefined, addRefusedBy: undefined }),
        invoke: {
          src: "insertCellarItem",
          input: ({
            context: {
              existingItemId,
              itemType,
              cellarId,
              filedAs,
              quantity,
              filedMatch,
              urqlClient,
              displayImageDataUrl,
              displayImageFileId,
              draft,
            },
          }) => ({
            itemId: existingItemId ?? "",
            itemType,
            cellarId: cellarId ?? "",
            draftId: filedAs,
            quantity,
            isMatch: filedMatch === true,
            urqlClient,
            displayImage: displayImageDataUrl,
            displayImageFileId,
            ...(draft?.onAdding === undefined
              ? {}
              : { onAdding: draft.onAdding }),
          }),
          onDone: {
            target: "finalPrompt",
            actions: [
              assign({
                cellarItemId: ({ event }) => event.output.cellarItemIds[0],
                cellarItemIds: ({ event }) => event.output.cellarItemIds,
                batchId: ({ event }) => event.output.batchId,
                filedCount: ({ event }) => event.output.count,
                // After a try of this run's own, they are this add's.
                alreadyIn: ({ event, context }) =>
                  context.addTried === true ? 0 : (event.output.alreadyIn ?? 0),
              }),
              "closeMatchedOnboarding",
            ],
          },
          onError: [
            // VE-9: finished elsewhere, so nothing was filed here.
            {
              guard: ({ event }) => event.error instanceof DraftClosedError,
              target: "unopened",
              actions: assign({
                closedDraft: ({ event }) =>
                  event.error instanceof DraftClosedError
                    ? event.error.closed
                    : undefined,
              }),
            },
            {
              target: "addFailed",
              actions: assign({
                addTried: true,
                error: ({ event }) =>
                  event.error instanceof Error
                    ? event.error.message
                    : "Failed to add cellar item.",
                addRefusedBy: ({ event, context }) =>
                  event.error instanceof CellarRefused
                    ? context.cellarId
                    : undefined,
              }),
            },
          ],
        },
      },
      addFailed: {
        on: {
          RETRY: [
            // VH-7: "Don't add to a cellar", picked there: done with none.
            {
              guard: ({ context }) => isNil(context.cellarId),
              target: "uploadImage",
            },
            { target: "addItemToCellar" },
          ],
        },
      },
      uploadImage: {
        invoke: {
          src: "uploadItemImage",
          input: ({
            context: {
              existingItemId,
              displayImageDataUrl,
              displayImageFileId,
              urqlClient,
              itemType,
            },
          }) => ({
            itemId: existingItemId ?? "",
            itemType,
            displayImage: displayImageDataUrl,
            displayImageFileId,
            urqlClient,
          }),
          // The item was chosen either way; only its photo can have failed.
          onDone: {
            target: "finalPrompt",
            actions: "closeMatchedOnboarding",
          },
          onError: {
            target: "finalPrompt",
            actions: [
              assign({
                imageError: ({ event }) =>
                  event.error instanceof Error
                    ? event.error.message
                    : "The photo could not be saved.",
              }),
              "closeMatchedOnboarding",
            ],
          },
        },
      },
      // N21's real ending: the success sheet.
      finalPrompt: {
        on: {
          SNAP_ANOTHER: {
            actions: ({ context }) => {
              if (context.onRestart !== undefined) context.onRestart();
              else context.navigate.push(addAnotherHref(context.cellarId));
            },
            target: "done",
          },
          DONE: {
            actions: "goToResult",
            target: "leaving",
          },
        },
      },
      // F-36: on the way to the result, with the success sheet still up.
      // The sheet holds a history entry (`overlays/layers.ts`); unmounting it
      // in the same commit as the push runs `history.back()` ahead of Next's
      // own `pushState` and undoes the navigation. Held open here, the sheet
      // goes when the page does, and its entry is no longer the current one.
      leaving: {},
      done: {
        type: "final",
      },
    },
  },
  {
    delays: {
      catalogMatchTimeout: CATALOG_MATCH_TIMEOUT_MS,
    },
    actions: {
      chooseExisting: assign(({ event }) =>
        event.type === "COMPLETE"
          ? {
              existingItemId: event.existingItemId,
              displayImageDataUrl: event.displayImageDataUrl,
              itemName: event.existingItemName,
              filedMatch: false,
              ...(event.existingItemType === undefined
                ? {}
                : { itemType: event.existingItemType }),
            }
          : {},
      ),
      noteFiled: assign(({ event }) =>
        event.type === "CREATED"
          ? {
              existingItemId: event.itemId,
              itemName: event.name,
              cellarItemId: event.filed?.cellarItemIds[0],
              cellarItemIds: event.filed?.cellarItemIds,
              batchId: event.filed?.batchId,
              filedCount: event.filed?.count,
            }
          : {},
      ),
      restoreDeclinedMatch: assign(({ context }) => ({
        catalogMatch: context.declinedMatch,
      })),
      useCatalogMatch: assign(({ context, event }) => ({
        existingItemId: context.catalogMatch?.item.itemId,
        itemName: context.catalogMatch?.item.name,
        filedMatch: true,
        matchCode: "code" in event ? event.code : undefined,
      })),
      useImageMatch: assign(({ event }) =>
        event.type === "USE_IMAGE_MATCH"
          ? {
              existingItemId: event.item.item.itemId,
              itemName: event.item.item.name,
              itemType: event.item.type,
              filedMatch: true,
              matchCode: event.code,
            }
          : {},
      ),
      // Run after the assigns before it in the same list, so the label's
      // file id is already in the context.
      startImageSearch: enqueueActions(({ context, enqueue }) => {
        if (isNil(context.frontLabelFileId)) return;
        enqueue.spawnChild("searchByImage", {
          id: "imageSearch",
          input: {
            imageFileId: context.frontLabelFileId,
            urqlClient: context.urqlClient,
            itemType: context.itemType,
          },
        });
      }),
      goToResult: ({ context }) => {
        // In a cellar, the bottle; otherwise the item. One not read yet is
        // found from its draft.
        context.navigate.push(
          context.existingItemId === undefined
            ? `/add?draft=${context.itemOnboardingId}`
            : finishedHref({
                type: context.itemType,
                itemId: context.existingItemId,
                cellarId: context.cellarId,
                cellarItemId: context.cellarItemId,
              }),
        );
      },
      // Fire and forget: the bottle is filed, and closing the session is
      // bookkeeping the person need not wait on (`closeOnboarding` never
      // throws). Only when the bottle was a catalogue match — a created
      // item's session is closed by `confirmItemOnboarding` itself, and a
      // barcode-chooser pick never opened one.
      closeMatchedOnboarding: enqueueActions(({ context, enqueue }) => {
        if (context.filedMatch !== true) return;
        if (context.existingItemId !== undefined) {
          void keepCode(context.urqlClient, {
            onboardingId: context.itemOnboardingId,
            item: { id: context.existingItemId, type: context.itemType },
            ...(context.matchCode === undefined
              ? {}
              : { code: context.matchCode }),
          });
        }
        enqueue.spawnChild("closeOnboarding", {
          input: {
            urqlClient: context.urqlClient,
            itemOnboardingId: context.itemOnboardingId,
            expectedReopenCount: context.reopenCount,
          },
        });
      }),
    },
    actors: {
      uploadFiles,
      fetchDefaults,
      searchCatalog,
      searchByImage,
      rereadLabels,
      insertCellarItem,
      uploadItemImage,
      closeOnboarding,
    },
  },
);

/**
 * The capture step (X05): one live camera, framing the label while a barcode
 * is read off the same picture.
 *
 * - `framing`: a `BARCODE` is looked up (`searching`); the shutter
 *   (`CAPTURED`) is the front label and ends the step at once — the read
 *   starts there. `MANUAL` ends it with no photo (fill it in by hand).
 * - A barcode that names exactly one catalogue item puts it on a card on
 *   the viewfinder (Capture-Camera `barcode`, ADD-45): nothing is added
 *   until the card's `ADD` or the shutter (`CAPTURED`, whose photo is the
 *   bottle's). Another code takes the card down while it is looked up, so
 *   `Add` never files the last bottle for this one (CAPTURE-6); if it names
 *   another item, the card says what it replaced (`barcode-replaced`, ADD-47).
 * - A barcode that names nothing says so (`unknown`), and rides along with
 *   the photo or the typed draft.
 * - A barcode that names several opens the chooser (`chooseExisting`);
 *   picking one asks for an optional photo of it (`photo`), since it needs
 *   no read. "None of these" goes back to framing with those items
 *   declined.
 * - The shutter still works while a barcode lookup is in flight: the photo
 *   wins, and the lookup's late answer is dropped with the state.
 * - A different code read while framing or looking up replaces the one in
 *   hand and starts its lookup over; the same code read again is ignored.
 */
export const pictureOnboardingMachine = createMachine(
  {
    id: "onboarding-wizard-sub",
    initial: "framing",
    types: {} as {
      input: { urqlClient: Client; itemType?: ApiItemType };
      context: {
        barcode?: Barcode;
        frontLabelDataUrl?: string;
        displayImageDataUrl?: string;
        existingItems?: ExistingItem[];
        chosen?: ExistingItem;
        /** ADD-45: the one item a code named, on the viewfinder's card. */
        card?: ExistingItem;
        /** ADD-47: the card this one replaced, by name. */
        replaced?: string;
        /** The card taken down while another code is looked up. */
        lastCard?: ExistingItem;
        /** The code in hand names nothing in the catalogue (CAPTURE-31). */
        unknown?: boolean;
        /** Matches the person passed over with "None of these". */
        declinedItemIds: string[];
        urqlClient: Client;
        itemType?: ApiItemType;
      };
      events:
        | { type: "BARCODE"; barcode: Barcode }
        | { type: "CAPTURED"; image: string }
        | { type: "MANUAL" }
        | { type: "SKIP" }
        | { type: "BACK" }
        | { type: "CHOOSE_ITEM"; item: ExistingItem }
        | { type: "ADD" };
      actions: { type: "handleDone" } | { type: "takeBarcode" };
      guards: { type: "isNewBarcode" };
      actors: { src: "searchByBarcode"; logic: typeof searchByBarcode };
    },
    context: ({ input }) => ({
      urqlClient: input.urqlClient,
      itemType: input.itemType,
      declinedItemIds: [],
    }),
    states: {
      framing: {
        on: {
          BARCODE: {
            guard: "isNewBarcode",
            actions: "takeBarcode",
            target: "searching",
          },
          CAPTURED: [
            // The card's item, with this photo as its bottle's (N21).
            {
              guard: ({ context }) => isNotNil(context.card),
              actions: assign({
                chosen: ({ context }) => context.card,
                displayImageDataUrl: ({ event }) => event.image,
              }),
              target: "done",
            },
            {
              actions: assign({
                frontLabelDataUrl: ({ event }) => event.image,
              }),
              target: "done",
            },
          ],
          // The card's `Add`: its item, no photo.
          ADD: {
            guard: ({ context }) => isNotNil(context.card),
            actions: assign({ chosen: ({ context }) => context.card }),
            target: "done",
          },
          MANUAL: "done",
        },
      },
      searching: {
        on: {
          // Re-entered, so the lookup in flight is dropped for the new one.
          BARCODE: {
            guard: "isNewBarcode",
            actions: "takeBarcode",
            target: "searching",
            reenter: true,
          },
          CAPTURED: {
            actions: assign({
              frontLabelDataUrl: ({ event }) => event.image,
            }),
            target: "done",
          },
          MANUAL: "done",
        },
        invoke: {
          src: "searchByBarcode",
          input: ({ context: { barcode, urqlClient } }) => ({
            barcode,
            urqlClient,
          }),
          onDone: [
            {
              guard: ({ event }) => event.output.length === 1,
              target: "framing",
              actions: assign(({ context, event }) => {
                const next = event.output[0];
                const before = context.lastCard;
                return {
                  card: next,
                  lastCard: undefined,
                  replaced:
                    before !== undefined &&
                    next !== undefined &&
                    before.item.itemId !== next.item.itemId
                      ? before.item.name
                      : undefined,
                };
              }),
            },
            {
              guard: ({ event }) => not(isEmpty(event.output)),
              target: "chooseExisting",
              actions: assign({
                existingItems: ({ event }) => event.output,
              }),
            },
            {
              target: "framing",
              actions: assign({ lastCard: undefined, unknown: true }),
            },
          ],
          // A lookup that failed outright goes on like one that found
          // nothing, but does not say the code is unknown: it wasn't told.
          onError: { target: "framing" },
        },
      },
      chooseExisting: {
        on: {
          CHOOSE_ITEM: {
            actions: assign({ chosen: ({ event }) => event.item }),
            target: "photo",
          },
          SKIP: {
            target: "framing",
            actions: assign({
              declinedItemIds: ({ context }) => [
                ...context.declinedItemIds,
                ...(context.existingItems ?? []).map((x) => x.item.itemId),
              ],
            }),
          },
        },
      },
      photo: {
        on: {
          CAPTURED: {
            actions: assign({
              displayImageDataUrl: ({ event }) => event.image,
            }),
            target: "done",
          },
          SKIP: "done",
          BACK: "chooseExisting",
        },
      },
      done: {
        entry: ["handleDone"],
        type: "final",
      },
    },
  },
  {
    actors: { searchByBarcode },
    actions: {
      takeBarcode: assign(({ context, event }) =>
        event.type === "BARCODE"
          ? {
              barcode: event.barcode,
              card: undefined,
              lastCard: context.card ?? context.lastCard,
              replaced: undefined,
              unknown: false,
            }
          : {},
      ),
    },
    guards: {
      isNewBarcode: ({ context, event }) =>
        event.type === "BARCODE" &&
        event.barcode.text !== context.barcode?.text,
    },
  },
);
