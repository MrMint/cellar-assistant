"use client";

import { useActor } from "@xstate/react";
import { usePathname } from "next/navigation";
import { includes, isNotNil } from "ramda";
import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useClient, useMutation, useQuery } from "urql";
import { BottomSheet } from "@/components/app/BottomSheet";
import { ErrorState } from "@/components/app/EmptyState";
import { Camera, ErrorIcon, Scan, Warning } from "@/components/app/icons";
import {
  canGoBack,
  pageBehind,
  previousPathOutside,
} from "@/components/app/nav-history";
import { notify } from "@/components/app/notify";
import {
  afterHistorySettles,
  overlayEntries,
} from "@/components/app/overlays/layers";
import { OfflineStrip } from "@/components/app/overlays/OfflineStrip";
import { TypeChip } from "@/components/app/TypeChip";
import { useNavigate } from "@/components/app/useNavigate";
import { phoneAddHeld } from "@/components/capture/add/cold-add";
import { DoneButton } from "@/components/capture/add/DoneButton";
import { settleCheckedIn } from "@/components/capture/batch/registry";
import { CaptureCamera } from "@/components/capture/CaptureCamera";
import {
  CaptureHeader,
  CapturePhotoPreview,
  CaptureScope,
  useNoFeedPage,
} from "@/components/capture/CaptureChrome";
import {
  type AddableCellar,
  CellarPicker,
} from "@/components/capture/CellarPicker";
import { captureDrafts } from "@/components/capture/drafts";
import { defaultCaptureCellarId } from "@/components/capture/home-cellar";
import { useTakeBack } from "@/components/capture/import/take-back";
import { markPhotos } from "@/components/capture/lost-photo";
import {
  CaptureFileUrlQuery,
  ClassifyCapturePhotoMutation,
} from "@/components/capture/queries";
import { routePhoto } from "@/components/capture/route/route-photo";
import { SuccessSheet } from "@/components/capture/SuccessSheet";
import { TypePicker } from "@/components/capture/TypePicker";
import { makeItProblem } from "@/components/capture/which-one/add-batch";
import {
  type AddedNew,
  type AddedNewBottles,
  addNew,
  addNewBottles,
} from "@/components/capture/which-one/add-new";
import { CaptureStrip } from "@/components/capture/which-one/CaptureStrip";
import { IsThisSheet } from "@/components/capture/which-one/IsThisSheet";
import { KindSheet } from "@/components/capture/which-one/KindSheet";
import {
  nextToSend,
  sendEvents,
  shouldWait,
  type Waiting,
  waitingEntry,
} from "@/components/capture/which-one/offline-queue";
import { PhotosSheet } from "@/components/capture/which-one/PhotosSheet";
import { QuickAddSheet } from "@/components/capture/which-one/QuickAddSheet";
import { quickAddWords } from "@/components/capture/which-one/quick-add";
import { readsSoon } from "@/components/capture/which-one/read-soon";
import { NO_CELLAR } from "@/components/capture/which-one/resume-failed";
import { SteadyTaps } from "@/components/capture/which-one/SteadyTaps";
import {
  isToFinish,
  LOOKS_LIKE_MENU,
  type StripEntry,
} from "@/components/capture/which-one/strip";
import {
  keepCode,
  readUnsaved,
  sayUnsaved,
  type TypedDetails,
} from "@/components/capture/which-one/unsaved";
import { useMakeIt } from "@/components/capture/which-one/use-make-it";
import { useUndoAdd } from "@/components/capture/which-one/use-undo-add";
import { WhichOneSheet } from "@/components/capture/which-one/WhichOneSheet";
import type { WhichOneRow } from "@/components/capture/which-one/which-one-rows";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { leaveForLater } from "@/components/drafts/left-for-later";
import { addedWords, draftCellarId } from "@/components/drafts/needs";
import {
  ConfirmNeedsDetailsDraftMutation,
  DiscardNeedsDetailsDraftMutation,
} from "@/components/drafts/queries";
import { typeWords } from "@/components/drink-log/type-words";
import { addCountWords } from "@/components/item/add-to-cellar";
import { useShowing } from "@/components/make/leave";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ADD_WANTED_HREF } from "@/components/want-to-try/adapter";
import { useWantAdded } from "@/components/want-to-try/useWantAdded";
import type { Barcode } from "@/constants";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { useOnHide } from "@/hooks/useOnHide";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { isOffered, useAiCapabilities } from "@/lib/ai/capabilities";
import { useSession } from "@/lib/api/auth-client";
import { RemoveItemFromCellarMutation } from "@/lib/api/cellars";
import { ReopenDraftMutation } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { opensBackLabel } from "@/lib/capture/back-label";
import { useOpenBackLabel } from "@/lib/capture/back-label-intent";
import {
  defaultItemType,
  readCapturePrefs,
  rememberCapturePrefs,
} from "@/lib/capture/capture-prefs";
import { BACKGROUND_AFTER_MS, draftIdFrom } from "@/lib/capture/draft-store";
import {
  captureHrefWithPhoto,
  photoHandoff,
} from "@/lib/capture/photo-handoff";
import { feedback } from "@/lib/feedback";
import { createLatestOnly, type LatestOnly } from "@/lib/latest-only";
import { AiStatus } from "../AiStatus";
import { AnimationShowcase, type ShowcaseStage } from "../AnimationShowcase";
import { closeSettled, sendClose } from "./actors/closeOnboarding";
import { readDefaults } from "./actors/fetchDefaults";
import type {
  DefaultValuesResult,
  InsertCellarItemResult,
  ShotFacts,
  UploadFilesResult,
} from "./actors/types";
import {
  type ExistingItem,
  emptyDefaults,
  finishedHref,
  type OnboardingDefaults,
  routedAnswerOf,
} from "./adapter";
import {
  addressBarcode,
  addressTyping,
  sayTyping,
  spendAddressBarcode,
} from "./address-barcode";
import { CatalogMatchPrompt } from "./CatalogMatchPrompt";
import { ClosedDraftState } from "./ClosedDraftState";
import { type CatalogMatch, catalogMatchSummary } from "./catalog-match";
import {
  AlreadyAddedError,
  closedDraft,
  DraftClosedError,
  type DraftNow,
  findAlreadyAdded,
  type Looked,
  readDraftNow,
  whyRefused,
  within,
} from "./draft-bottles";
import {
  finishLaterToast,
  saveOnboardingDraft,
  TO_FINISH_HREF,
} from "./draft-save";
import { type OnboardingResult, OnboardingWizard } from "./index";
import { keepRead, whenPageGoes } from "./keep-left-read";
import { landOn } from "./land-on";
import { type Adding, type AddOutcome, sayLeftAdd } from "./left-add";
import {
  holdPage,
  keepLeftPhoto,
  type LeftPhoto,
  readOfRun,
} from "./left-photo";
import { MatchList } from "./MatchList";
import { OnboardingMachine, typedDraft, unreadableReason } from "./machines";
import {
  type HalfTyped,
  type HeldDrink,
  OnboardingItemForm,
} from "./OnboardingItemForm";
import { OwnedBottlesQuery, SaveDraftMutation } from "./queries";
import { addKnown, afterUndoneBottle, type KnownItem } from "./strip-answers";
import { stripAskOf } from "./strip-ask";
import {
  type ChosenDraft,
  type FiledBottle,
  filedBottleOf,
  SomeStayed,
  type UndoProgress,
  UndoUnfinished,
  undoFinish,
  undoLanding,
} from "./undo-file";
import { useAlreadyAdded } from "./use-already-added";
import { useDraftWrite } from "./useDraftWrite";
import { useLeftReads } from "./useLeftReads";
import { useStripCheckIn } from "./useStripCheckIn";
import { WhereTo } from "./WhereTo";

export type ItemOnboardingProps = {
  /** The type to read the label as: the route's, or the first default. */
  type: ApiItemType;
  /** A cellar the route pins the bottle to. */
  cellarId?: string;
  /** Its name, for the success sheet, when the page has it. */
  cellarName?: string;
  /** Generic entries (`/add`): the person picks the type (last used first). */
  chooseType?: boolean;
  /** `type` came from the entry (`?type=`), so the last used does not replace it. */
  typeExplicit?: boolean;
  /**
   * The cellars the viewer may add to: the title is then their picker, over
   * a pinned cellar too (L3). The default is the home cellar (FR-27).
   */
  cellars?: readonly AddableCellar[];
  /** `?draft=<id>`: reopen a read left running in the background. */
  resumeId?: string;
  /**
   * `?cellar=<id>` beside `?draft=` (F-59): the cellar the bottle was aimed
   * at when its read was left running, in place of the last used. One of
   * `cellars`, or it is ignored.
   */
  resumeCellarId?: string;
  /**
   * `?replaces=<draft id>` (F-178, To finish's `Retake`): the failed draft
   * this visit's shot replaces. It is discarded once a label shot is sent,
   * never before, so leaving the camera without one keeps it.
   */
  replaces?: string;
  /** Before the title: the capture surface's Close (X06). */
  leading?: ReactNode;
  /**
   * Right under the camera while framing: the capture surface's mode row,
   * Bottle · Menu · Recipe (X06). Gone once the shutter has fired.
   */
  modeRow?: ReactNode;
  /**
   * A label photo carried in (photo search's fallback, X06): shown in the
   * camera's place with the type row, and read on "Read this label".
   */
  initialPhoto?: string;
  /** When it was taken; absent when only picked, as from the library. */
  initialPhotoTakenAt?: string;
  /**
   * The read said "menu" (`surfaceKind`): switch to Menu mode with the same
   * photo. Without it, the photo is carried to `/add?mode=menu`.
   */
  onScanAsMenu?: (photo: string | undefined) => void;
  /**
   * HOM-52: where ＋ was pressed (`/add?place=`), shown as a second line
   * under the title.
   */
  contextPlace?: { id: string; name: string };
  /**
   * C2: at a place, a drink the photo is sure of waits on the strip for Check
   * in or Add. The first Add of the visit ends it: the rest go in as at home.
   */
  waits?: boolean;
  /**
   * H-47: `?cellar=none&want=1` (Want to try's "Add a drink"): starts on
   * "Don't add to a cellar", and what is saved goes on Want to try. Picking
   * a cellar is having it, so then it doesn't.
   */
  want?: boolean;
  /** `?barcode=` (H-78): a code in hand, as if the camera had read it. */
  barcode?: string;
  /**
   * `?retry=<file id>` (Capture-Place `resume-failed`, `Try again`): read a
   * failed draft's stored label again, in a new session.
   */
  retryFileId?: string;
  /**
   * Decisions I: the photo router is on and sorting (`Auto`, or a tab it
   * lit). Each label shot goes to the router before anything is read.
   */
  routing?: boolean;
  /**
   * The photo belongs to another mode: the router said so (`by: "router"`),
   * or the person answered `What is it?` with Menu or Recipe.
   */
  onMove?: (
    to: "menu" | "recipe",
    photo: string,
    by: "router" | "person",
  ) => void;
  /** The router found a label: its tab is lit (`✦ Label`). */
  onRoutedLabel?: () => void;
  /**
   * A photo handed over from another mode to be read as a label at once
   * (`Not a menu?` → Wine): its kind, when the person picked one.
   */
  readNow?: { photo: string; itemType?: ApiItemType };
};

/**
 * Adding a bottle: snap once, read at the shutter, a draft card, a real
 * ending (X05, N21). One component over all six types; "Snap another"
 * starts a fresh run in place.
 */
/** A bottle filed this visit, for the camera's tray (Capture-Camera 04). */
type Filed = {
  name: string;
  href: string;
  photo?: string;
  /** The bottle kept, when one was: what Undo takes back out. */
  bottle?: FiledBottle;
  /** The person is on another page by now, and stays there. */
  away?: boolean;
};

const idsOf = (id: string | undefined): readonly string[] =>
  id === undefined ? [] : [id];

/**
 * VH-12, VM-6: with one refused and at most one other left, each way on is a
 * button saying what it does (`WhereTo`), so a tap does it.
 */
const asButtons = (
  cellars: readonly AddableCellar[],
  refusedBy: string | undefined,
): boolean =>
  refusedBy !== undefined &&
  cellars.filter(({ id }) => id !== refusedBy).length <= 1;

/** "2019 · Red · Ridge": what is said under a catalog drink's name. */
const matchMeta = ({ item, brandName }: CatalogMatch): string =>
  quickAddWords({
    vintage: item.vintage,
    style: item.subtitle,
    maker: brandName,
  }).meta;

/** VN-1: how long a tap waits for the draft to be read again. */
const LOOK_MS = 4_000;

/** Q1: a photo's own add, for the strip's count and "Make it 6". */
const countOf = ({
  batchId,
  count,
}: {
  batchId?: string;
  count?: number;
}): Pick<StripEntry, "batchId" | "count"> => ({
  ...(batchId === undefined ? {} : { batchId }),
  ...(count === undefined ? {} : { count }),
});

export type VisitEntry = StripEntry & {
  /** Added: the bottle Undo takes back out. */
  bottle?: FiledBottle;
  /** Where its bottle goes (the camera title's cellar when it was shot). */
  cellarId?: string;
  /** New: the read, which `Add new` creates the item from. */
  defaults?: OnboardingDefaults;
  /** New: how many were asked for on Is this it?, before `Not this`. */
  quantity?: number;
  /** New: its draft save (To finish lists it as New), awaited before Add new. */
  saved?: Promise<unknown>;
  /**
   * F-26: a read short of sure, in a known kind: Finish opens its draft form
   * (not the kind sheet), once the draft is saved.
   */
  opensForm?: boolean;
  /** Decisions I: to be read as a label by the next run at the camera. */
  toRead?: boolean;
  /**
   * F-11 (CC-3): the router sent this photo to Menu or Recipe. The camera
   * moves once no other photo is still being routed or waiting to be read,
   * since the move unmounts this strip and those have nothing saved yet.
   */
  moveTo?: "menu" | "recipe";
  /**
   * F-15 (N49): the router could not tell. The photo is read as a label in
   * the session's kind, so it has a server row: a read naming no kind lists
   * as UNKNOWN_KIND in To finish (5B's path) until a kind is picked.
   */
  routerAsk?: boolean;
  /** F-15: this `What is it?` has its own draft (`id` is its session). */
  drafted?: boolean;
  /**
   * F-60: the router's own kind for a label it routed, null when it was sure
   * of a label but not of the kind. Kept apart from `itemType`, which stays
   * the camera's kind, so the router's doubt reaches the read as a doubt.
   */
  routedType?: ApiItemType | null;
  /** p-camera-1: shot for no cellar, because the person picked that. */
  noCellar?: boolean;
  /** p-camera-2: the failed photo this shot was retaken for. */
  replaces?: string;
  /** C11: where and when it was shot. */
  shot?: ShotFacts;
  /** A saved draft, finished later: here and now are another moment. */
  later?: boolean;
  /** The catalog item it is: a match, or what its add made. */
  item?: KnownItem;
  /** C2: it waited for an answer, so Undo asks again and doesn't drop it. */
  waited?: boolean;
  /** Its draft is finished: a bottle added now is on top of a check-in. */
  closed?: boolean;
  /** Never sent, so no draft of it is open. */
  noDraft?: boolean;
  /** New, from its form: what the check-in makes the drink from. */
  details?: HeldDrink["details"];
  /** The code in hand as it was checked in, "" for none. */
  code?: Barcode;
  /** What the form was typed with, for a drink the catalog had (R-511). */
  typed?: TypedDetails;
  /** `bottle` before the check-in on it, for the Undo of that. */
  bottleWas?: FiledBottle;
  /** After its check-in, from the strip: Undo leaves these as they are. */
  rated?: boolean;
  opened?: boolean;
};

/** A look-alike picked, or checked in: which drink the photo is. */
const knownAs = (row: WhichOneRow) => ({
  name: row.item.name,
  itemType: row.item.type,
  item: { id: row.item.id, type: row.item.type },
  meta: row.meta,
});

const shotFacts = (
  place: ShotFacts["place"],
  photoTakenAt: string | undefined,
): ShotFacts | undefined =>
  place === undefined && photoTakenAt === undefined
    ? undefined
    : {
        ...(place === undefined ? {} : { place }),
        ...(photoTakenAt === undefined ? {} : { photoTakenAt }),
      };

/**
 * A photo that waited on the strip waits in To finish too, under its own
 * session, so Undo on what it became puts it back there (L5).
 */
const draftOf = (entry: VisitEntry) => ({
  resumed: true,
  itemOnboardingId: entry.id,
});

/** R-607: the catalog's drink it was added as, for its Undo to name. */
const pickedAs = (item: { id: string; name: string; type: ApiItemType }) => ({
  existingItemId: item.id,
  itemName: item.name,
  itemType: item.type,
  filedMatch: true,
});

/** What an Undo of a drink made from the label takes back. */
const filedNewOf = (
  entry: VisitEntry,
  added: AddedNew | AddedNewBottles,
  cellarId: string | null | undefined,
): FiledBottle | undefined =>
  filedBottleOf(
    { ...added, cellarId, ...draftOf(entry) },
    "chosen" in added ? added.chosen : undefined,
  );

/** That drink on the strip, and its page: the draft's own when it wasn't read. */
const madeOf = (
  draftId: string,
  added:
    | AddedNewBottles
    | (Pick<AddedNew, "itemType"> & { itemId?: string; cellarItemId?: string }),
  cellarId: string | null | undefined,
): Pick<VisitEntry, "item" | "href" | "batchId" | "count"> => {
  const { itemId, itemType, cellarItemId } = added;
  return {
    ...("count" in added ? countOf(added) : {}),
    ...(itemId === undefined
      ? { href: `/add?draft=${draftId}` }
      : {
          item: { id: itemId, type: itemType },
          href: finishedHref({
            type: itemType,
            itemId,
            cellarId: cellarId ?? undefined,
            cellarItemId,
          }),
        }),
  };
};

/** The same Undo again, where the first one stopped halfway. */
const tryAgain = (error: unknown, undo: () => void) =>
  error instanceof UndoUnfinished ? { actionLabel: "Try again", undo } : {};

/** What an Undo that worked says. */
const undoneWords = (
  bottle: FiledBottle,
  stayed: string | null,
  want: boolean,
): string => {
  if (bottle.cellarId !== null) {
    return stayed ?? "Taken back out · back on To finish";
  }
  // H-47: added with no cellar from Want to try, it went there.
  return `${stayed ?? "Back on To finish"}${want ? " · still on Want to try" : ""}`;
};

/** WM-2: a draft that goes in no cellar comes back with that pick. */
const pickedBefore = ({
  resumeCellarId,
}: Pick<ItemOnboardingProps, "resumeCellarId">): string | null | undefined =>
  resumeCellarId === NO_CELLAR ? null : undefined;

/** The pages this form opens a `?draft=` on; it is a dialog over any other. */
const ADD_PAGE =
  /^\/(add(\/(?!import|unavailable)[^/]+)?|cellars\/[^/]+\/[^/]+\/add)\/?$/;

export const ItemOnboarding = (props: ItemOnboardingProps) => {
  const { barcode: searched } = props;
  const navigate = useNavigate();
  const pathname = usePathname();
  const [run, setRun] = useState(0);
  // Capture-Camera `.qbar`: every photo this visit, held here, not in the
  // run, so the strip outlives each run the shutter starts.
  const [entries, setEntries] = useState<readonly VisitEntry[]>([]);
  // F-11: the run that took a routed label to read; it is busy until the
  // next run starts (its result is on the strip by then).
  const [takenBy, setTakenBy] = useState<number | null>(null);
  // F-15: the run that took a router's can't-tell to read.
  const [askTakenBy, setAskTakenBy] = useState<number | null>(null);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [asking, setAsking] = useState<VisitEntry | null>(null);
  const [kind, setKind] = useState<ApiItemType | undefined>(undefined);
  const urqlClient = useClient();
  const userId = useSession().session?.user?.id ?? null;
  const refresh = useBackgroundRefresh();
  const [, classify] = useMutation(ClassifyCapturePhotoMutation);
  const leftReads = useLeftReads();
  const replaceEntry = useCallback(
    (id: string, next: (entry: VisitEntry) => VisitEntry | null) =>
      setEntries((before) =>
        before.flatMap((entry) => {
          if (entry.id !== id) return [entry];
          const replaced = next(entry);
          return replaced === null ? [] : [replaced];
        }),
      ),
    [],
  );
  // Decisions I: a shot goes to the router. It sits on the strip as
  // `Reading the photo` until the router answers: a label waits there to be
  // read (in the kind the photo shows), a menu or a recipe moves the camera,
  // and anything else (OTHER, below the floor, a failed call) asks.
  const { onMove, onRoutedLabel } = props;
  // R-452: the answers on their way, for a photo the strip is left with.
  const routes = useRef(new Map<string, ReturnType<typeof routePhoto>>());
  const routeShot = useCallback(
    (shot: {
      photo: string;
      itemType: ApiItemType;
      cellarId?: string;
      cellarName?: string;
      noCellar?: boolean;
      replaces?: string;
      shot?: ShotFacts;
    }) => {
      const id = `routing-${crypto.randomUUID()}`;
      setEntries((before) => [...before, { id, status: "routing", ...shot }]);
      const routed = routePhoto(urqlClient, classify, shot.photo);
      routes.current.set(id, routed);
      void routed.then(({ answer, fileId }) => {
        if (!routes.current.has(id)) return;
        if (answer.to === "menu" || answer.to === "recipe") {
          const moveTo = answer.to;
          replaceEntry(id, (entry) => ({ ...entry, moveTo }));
          return;
        }
        if (answer.to === "label") {
          replaceEntry(id, (entry) => ({
            ...entry,
            status: "reading",
            routed: true,
            routedType: answer.itemType,
            toRead: true,
            ...(fileId === undefined ? {} : { fileId }),
            ...(answer.itemType === null ? {} : { itemType: answer.itemType }),
          }));
          onRoutedLabel?.();
          return;
        }
        // F-15 (N49): can't tell is read as a label in the session's kind
        // (no kind given), so it gets a server row like 5B's ask: a read
        // naming no kind comes back as `What is it?` with its draft.
        replaceEntry(id, ({ itemType: _kind, ...entry }) => ({
          ...entry,
          status: "reading",
          routerAsk: true,
          toRead: true,
          ...(fileId === undefined ? {} : { fileId }),
        }));
      });
    },
    [urqlClient, classify, replaceEntry, onRoutedLabel],
  );
  const moved = useRef(false);
  // R-452: so is a photo with the router, or one it answered for that no run
  // has started reading. Nothing on the server lists it yet.
  useOnHide(() => {
    if (moved.current) return;
    for (const entry of entries) {
      const { id, photo, shot } = entry;
      const routed = routes.current.get(id);
      const waiting = entry.status === "routing" || entry.toRead === true;
      if (photo === undefined || routed === undefined || !waiting) continue;
      routes.current.delete(id);
      replaceEntry(id, () => null);
      const onboardingId = crypto.randomUUID();
      const itemType = entry.itemType ?? props.type;
      const query = new URLSearchParams({ draft: onboardingId });
      void keepLeftPhoto(
        urqlClient,
        {
          photo,
          read: {
            itemType,
            itemOnboardingId: onboardingId,
            ...(entry.cellarId === undefined
              ? {}
              : { cellarId: entry.cellarId }),
            ...(entry.noCellar === true ? { noCellar: true } : {}),
            ...(shot === undefined ? {} : { shot }),
          },
          resumeHref: `/add?${query.toString()}`,
          sending: routed.then(({ answer, fileId }) => ({
            fileId,
            ...(answer.to === "label" && answer.itemType !== null
              ? { itemType: answer.itemType }
              : {}),
            ...(fileId === undefined
              ? {}
              : {
                  routedItemType:
                    answer.to === "label" ? answer.itemType : null,
                }),
          })),
        },
        {
          userId,
          leftReads,
          openToFinish: () => navigate.push(TO_FINISH_HREF),
          onKept: () => {
            if (entry.replaces !== undefined) onShotSent(entry.replaces);
            refresh();
          },
        },
      );
    }
  });
  // R-513: the strip's photos that no draft holds yet.
  const unsent = entries.filter(
    ({ photo, status, toRead }) =>
      photo !== undefined && (status === "routing" || toRead === true),
  ).length;
  useEffect(
    () => (unsent > 0 ? markPhotos(userId, unsent) : undefined),
    [unsent, userId],
  );
  // F-11 (CC-3): the move waits for the photos still in flight on the strip.
  const pendingMove = entries.find((entry) => entry.moveTo !== undefined);
  const inFlight =
    takenBy === run ||
    entries.some(
      (entry) =>
        entry.moveTo === undefined &&
        (entry.status === "routing" || entry.toRead === true),
    );
  useEffect(() => {
    if (pendingMove?.moveTo === undefined || inFlight || moved.current) return;
    const { photo } = pendingMove;
    if (photo === undefined) return;
    moved.current = true;
    replaceEntry(pendingMove.id, () => null);
    onMove?.(pendingMove.moveTo, photo, "router");
  }, [pendingMove, inFlight, replaceEntry, onMove]);
  // VF-8: the photo a shot replaces: the address’s draft, or the failed one
  // last retaken from the strip.
  const replacing = useRef(idsOf(props.replaces));
  // Drafts whose replacement is sent, but which wouldn't go.
  const undiscarded = useRef<readonly string[]>([]);
  // p-camera-2: the shutter says which photo its shot stands in for, one
  // each, and anything else off the camera ends the Retake.
  const takeReplaced = useCallback((shot: boolean) => {
    const [id, ...rest] = replacing.current;
    replacing.current = shot ? rest : [];
    return shot ? id : undefined;
  }, []);
  // A photo handed over from Menu or Recipe (`Not a menu?`): read it here.
  const handed = useRef(false);
  useEffect(() => {
    if (handed.current || props.readNow === undefined) return;
    handed.current = true;
    const { photo, itemType } = props.readNow;
    const replaces = takeReplaced(true);
    const shot = shotFacts(props.contextPlace, undefined);
    setEntries((before) => [
      ...before,
      {
        id: `handed-${crypto.randomUUID()}`,
        status: "reading",
        toRead: true,
        photo,
        ...(itemType === undefined ? {} : { itemType }),
        ...(replaces === undefined ? {} : { replaces }),
        ...(shot === undefined ? {} : { shot }),
      },
    ]);
  }, [props.readNow, props.contextPlace, takeReplaced]);
  const routedNext = entries.find((entry) => entry.toRead === true);
  const takeRouted = useCallback(
    (id: string) => {
      setTakenBy(run);
      setAskTakenBy(
        entries.find((entry) => entry.id === id)?.routerAsk === true
          ? run
          : null,
      );
      replaceEntry(id, () => null);
    },
    [replaceEntry, run, entries],
  );
  // F-178: the draft a Retake replaces goes once a shot is sent (each run's
  // shutter, so it is held here). A failed discard is tried at the next shot.
  const discardDraft = useDraftWrite(DiscardNeedsDetailsDraftMutation);
  const onShotSent = useCallback(
    (replaced: string | undefined) => {
      const ids = [...undiscarded.current, ...idsOf(replaced)];
      undiscarded.current = [];
      for (const id of ids) {
        void discardDraft({ onboardingId: id }).then((result) => {
          if (result.error !== undefined) {
            undiscarded.current = [...undiscarded.current, id];
          }
        });
      }
    },
    [discardDraft],
  );
  // p-camera-2: left without a shot, a Retake replaces nothing. The one the
  // address names is asked again whenever that address shows.
  useOnHide(() => {
    replacing.current = replacing.current.filter((id) => id === props.replaces);
  });
  const [, removeFromCellar] = useMutation(RemoveItemFromCellarMutation);
  const reopenDraft = useDraftWrite(ReopenDraftMutation);
  const saveCount = useDraftWrite(SaveDraftMutation);
  const takeBack = useTakeBack();
  const undoAdd = useUndoAdd();
  // F-212: a resumed draft's sheet stays up while Undo runs; one tap only.
  const undoing = useRef(false);
  // XA-5: how far each Undo got, so a second tap finishes it. R-307: of one
  // add, not of a bottle's id, which the next add of the draft can have too.
  const undone = useRef(new WeakMap<FiledBottle, UndoProgress>());
  const progressOf = useCallback((bottle: FiledBottle): UndoProgress => {
    const progress = undone.current.get(bottle) ?? {};
    undone.current.set(bottle, progress);
    return progress;
  }, []);
  // R-316: an Undo that worked is over; its button can outlive it.
  const takenOut = useRef(new WeakSet<FiledBottle>());
  const undoAdded = useCallback(
    async (filed: Filed) => {
      if (filed.bottle === undefined || undoing.current) return;
      if (takenOut.current.has(filed.bottle)) return;
      undoing.current = true;
      const progress = progressOf(filed.bottle);
      try {
        // F-209: a finished To finish draft comes back with its bottle gone.
        const stayed = await undoFinish(
          {
            remove: (variables) => removeFromCellar(variables),
            takeBack,
            undoAdd,
            reopen: (variables) => reopenDraft(variables),
            save: (variables) => saveCount(variables),
            closeSettled,
          },
          filed.bottle,
          progress,
        );
        takenOut.current.add(filed.bottle);
        feedback("success");
        notify(
          filed.bottle.draftId === undefined
            ? "Taken back out"
            : undoneWords(filed.bottle, stayed, props.want === true),
        );
        if (progress.noDraft === true && showing.current === undefined) {
          // R-308: To finish has nothing of it, so the camera is next.
          if (latestRun.current === run) {
            setSpentBarcode(searched);
            spendAddressBarcode();
            setRun(run + 1);
          }
          return;
        }
        // F-212: a resumed draft lands back on To finish, where it now is.
        if (filed.away === true) return;
        const landing = undoLanding(filed.bottle);
        if (landing.to !== "href") return;
        // From the add page as every way out of it goes (R-622). From the
        // drink's page, gone now with its bottle, in its place.
        landOn(
          overlayEntries() > 0
            ? navigate
            : { ...navigate, push: navigate.replace },
          landing.href,
        );
      } catch (error) {
        feedback("refuse");
        notify(
          error instanceof Error ? error.message : "That bottle stayed in.",
          {
            tone: "error",
            ...tryAgain(error, () => void latestUndo.current(filed)),
          },
        );
      } finally {
        undoing.current = false;
      }
    },
    [
      removeFromCellar,
      reopenDraft,
      saveCount,
      navigate,
      takeBack,
      undoAdd,
      props.want,
      progressOf,
      run,
      searched,
    ],
  );
  const latestUndo = useRef(undoAdded);
  latestUndo.current = undoAdded;
  // The strip's Undo: no toast while the camera is open (the strip says
  // it), but for a refusal, since the bottle stayed in, and a finished draft,
  // since it goes back to To finish and not onto the strip (R-7).
  const undoEntry = useCallback(
    async (entry: VisitEntry) => {
      const { bottle } = entry;
      if (bottle === undefined || entry.busy) return;
      replaceEntry(entry.id, (now) => ({ ...now, busy: true }));
      try {
        const stayed = await undoFinish(
          {
            remove: (variables) => removeFromCellar(variables),
            takeBack,
            undoAdd,
            reopen: (variables) => reopenDraft(variables),
            save: (variables) => saveCount(variables),
            closeSettled,
          },
          bottle,
          progressOf(bottle),
        );
        takenOut.current.add(bottle);
        feedback("success");
        replaceEntry(entry.id, afterUndoneBottle);
        // Asking again on the strip, only what stayed is news.
        if (
          bottle.draftId !== undefined &&
          (stayed !== null || afterUndoneBottle(entry) === null)
        ) {
          notify(undoneWords(bottle, stayed, props.want === true));
        }
      } catch (error) {
        feedback("refuse");
        // Undone, with some still in: this photo has no more to undo.
        replaceEntry(entry.id, (now) => {
          if (!(error instanceof SomeStayed)) return { ...now, busy: false };
          if (now.checkIn === undefined) return null;
          return {
            ...now,
            busy: false,
            bottle: undefined,
            bottleWas: undefined,
            checkIn: { ...now.checkIn, under: false },
          };
        });
        notify(
          error instanceof Error ? error.message : "That bottle stayed in.",
          { tone: "error" },
        );
      }
    },
    [
      removeFromCellar,
      replaceEntry,
      reopenDraft,
      saveCount,
      takeBack,
      undoAdd,
      props.want,
      progressOf,
    ],
  );
  // ADD-39/56: `Add new` creates the read item from its own session, into
  // the cellar it was shot for; the ghost button spins while it is in flight.
  const confirmOnboarding = useDraftWrite(ConfirmNeedsDetailsDraftMutation);
  // H-47: a photo filed from the strip with no cellar goes there too.
  const wantAdded = useWantAdded();
  const wantFiled = useCallback(
    (
      entry: VisitEntry,
      item: { itemType: ApiItemType; itemId: string; name?: string },
    ) => {
      if (props.want === true && entry.cellarId === undefined) {
        void wantAdded(item);
      }
    },
    [props.want, wantAdded],
  );
  const saysAdded = useAlreadyAdded();
  const alreadyAdded = useRef(saysAdded);
  alreadyAdded.current = saysAdded;
  /** R-443: whether a check-in whose answer was lost had finished it. */
  const foundIn = useRef<(id: string) => Promise<boolean>>(async () => false);
  // Two taps before the strip redraws: the first is the one that adds.
  const addingNew = useRef(new Set<string>());
  const addNewEntry = useCallback(
    async (entry: VisitEntry) => {
      const { defaults, itemType } = entry;
      if (entry.busy || defaults === undefined || itemType === undefined) {
        return;
      }
      if (addingNew.current.has(entry.id)) return;
      addingNew.current.add(entry.id);
      replaceEntry(entry.id, (now) => ({ ...now, busy: true }));
      try {
        // Its draft first, so the confirm finds the session saved.
        await entry.saved?.catch(() => undefined);
        const add = {
          confirm: (variables: Parameters<typeof confirmOnboarding>[0]) =>
            confirmOnboarding(variables),
          onboardingId: entry.id,
          itemType,
          defaults,
        };
        const added: AddedNew | AddedNewBottles =
          entry.cellarId === undefined
            ? await addNew({ ...add, cellarId: null })
            : await addNewBottles({
                ...add,
                client: urqlClient,
                save: (variables) => saveCount(variables),
                cellarId: entry.cellarId,
                quantity: entry.quantity ?? 1,
              });
        refresh();
        feedback("success");
        void readUnsaved(urqlClient, {
          onboardingId: entry.id,
          item: { id: added.itemId, type: added.itemType },
        }).then(
          (unsaved) => sayUnsaved(added.itemType, unsaved),
          () => {},
        );
        if (added.itemId !== undefined) {
          const { itemId, itemType } = added;
          const name = defaults.values.name.trim();
          wantFiled(entry, { itemId, itemType, name });
        }
        replaceEntry(entry.id, (now) => ({
          ...now,
          status: "added",
          busy: false,
          itemType: added.itemType,
          ...madeOf(entry.id, added, now.cellarId),
          ...(() => {
            const bottle = filedNewOf(entry, added, now.cellarId);
            return bottle === undefined ? {} : { bottle };
          })(),
        }));
      } catch (caught) {
        if (await foundIn.current(entry.id)) {
          replaceEntry(entry.id, (now) => ({ ...now, busy: false }));
          notify("It’s checked in already. Add puts in a bottle.");
          return;
        }
        const error = await whyRefused(readsSoon(urqlClient), entry.id, caught);
        feedback("refuse");
        replaceEntry(entry.id, (now) => ({ ...now, busy: false }));
        if (error instanceof AlreadyAddedError) {
          alreadyAdded.current.say(error);
          return;
        }
        notify(error instanceof Error ? error.message : "It wasn't added.", {
          tone: "error",
        });
      } finally {
        addingNew.current.delete(entry.id);
      }
    },
    [
      confirmOnboarding,
      saveCount,
      replaceEntry,
      wantFiled,
      urqlClient,
      refresh,
    ],
  );
  // C2: `Add` on a drink the photo was sure of, or on one checked in.
  // Two taps before the strip redraws: only the newer one files.
  const adding = useRef(new Map<string, LatestOnly>());
  const addKnownEntry = useCallback(
    async (entry: VisitEntry) => {
      const { cellarId } = entry;
      if (entry.busy || cellarId === undefined) return;
      const gate = adding.current.get(entry.id) ?? createLatestOnly();
      adding.current.set(entry.id, gate);
      const isNewest = gate.begin();
      replaceEntry(entry.id, (now) => ({ ...now, busy: true }));
      try {
        await entry.saved?.catch(() => undefined);
        const known = await addKnown(urqlClient, entry, cellarId, isNewest);
        if (known === null) return;
        const { item, ...added } = known;
        const [cellarItemId] = added.cellarItemIds;
        refresh();
        feedback("success");
        rememberCapturePrefs({ cellarId });
        const bottle = filedBottleOf({
          cellarId,
          cellarItemId,
          cellarItemIds: added.cellarItemIds,
          batchId: added.batchId,
          ...pickedAs({ name: entry.name ?? "", ...item }),
          // Checked in, its draft stays finished whatever becomes of this.
          ...(entry.closed === true ? {} : draftOf(entry)),
        });
        replaceEntry(entry.id, ({ checkIn, ...now }) => ({
          ...now,
          status: "added",
          busy: false,
          closed: true,
          item,
          ...countOf(added),
          href: finishedHref({
            type: item.type,
            itemId: item.id,
            cellarId,
            cellarItemId,
          }),
          ...(bottle === undefined ? {} : { bottle }),
          ...(checkIn === undefined
            ? {}
            : { checkIn: { ...checkIn, under: true } }),
        }));
      } catch (error) {
        feedback("refuse");
        replaceEntry(entry.id, (now) => ({ ...now, busy: false }));
        if (error instanceof AlreadyAddedError) {
          alreadyAdded.current.say(error);
          return;
        }
        notify(error instanceof Error ? error.message : "It wasn't added.", {
          tone: "error",
        });
      }
    },
    [replaceEntry, urqlClient, refresh],
  );
  const addEntry = useCallback(
    (entry: VisitEntry) =>
      entry.status === "new" ? addNewEntry(entry) : addKnownEntry(entry),
    [addNewEntry, addKnownEntry],
  );
  // C2: after one Add the rest of the visit lands as at home. What an earlier
  // visit added (＋ was put away since) says nothing of this one.
  const [addedBefore, setAddedBefore] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  useOnHide(() =>
    setAddedBefore(
      new Set(
        entries
          .filter(({ status, busy }) => status === "added" || busy === true)
          .map(({ id }) => id),
      ),
    ),
  );
  const waitsHere =
    props.waits === true &&
    !entries.some(
      ({ id, status, cellarId }) =>
        status === "added" && cellarId !== undefined && !addedBefore.has(id),
    );
  // ADD-53: offline, the shutter stays live and each label shot waits on
  // the strip; back online, they are sent one at a time, as they were shot.
  const online = useOnlineStatus();
  const queued = nextToSend(entries, online);
  const takeQueued = useCallback(
    (id: string) => replaceEntry(id, () => null),
    [replaceEntry],
  );
  const [howManyId, setHowManyId] = useState<string | null>(null);
  const [resumeId, setResumeId] = useState(() => draftIdFrom(props.resumeId));
  const [resumePhoto, setResumePhoto] = useState<string | undefined>(undefined);
  // L3: the cellar picked in the title stays picked for the next bottle of
  // this visit (null: none), rather than falling back to the default.
  const [picked, setPicked] = useState(() => pickedBefore(props));
  // CAPTURE-5: each run restarts on hide, and React also runs that cleanup
  // when a new run replaces it. Only the run on screen may restart, or the
  // draft just reopened (`resumeDraft`) is dropped for a plain camera.
  const latestRun = useRef(run);
  // R-609: the address may carry it a moment longer, under a closing sheet.
  // R-618: spent for this visit only; the next may bring the same code.
  const [spentBarcode, setSpentBarcode] = useState<string>();
  latestRun.current = run;
  // V1-2: Next keeps this page mounted, so a second entry (another draft's
  // `Edit details`, a `Retake`) only changes these props. The new entry is
  // followed here, not by a remount, which would drop the strip. What was
  // half typed is kept first; if it can't be, it stays on screen, and the
  // entry is followed the next time the page is shown.
  const halfTyped = useRef<HalfTyped>(null);
  const askedDraft = draftIdFrom(props.resumeId);
  const {
    retryFileId: askedRetry,
    replaces: askedReplaces,
    barcode: askedBarcode,
    resumeCellarId: askedCellar,
  } = props;
  const askedKey = [askedDraft, askedRetry, askedReplaces, askedBarcode].join(
    "|",
  );
  const followed = useRef(askedKey);
  // The run an entry's one-time props (`?retry=`) belong to.
  const [entryRun, setEntryRun] = useState(0);
  const showing = useRef(resumeId);
  showing.current = resumeId;
  useEffect(() => {
    if (followed.current === askedKey) return;
    const follow = () => {
      followed.current = askedKey;
      replacing.current = idsOf(askedReplaces);
    };
    if (
      askedDraft === showing.current &&
      askedRetry === undefined &&
      askedReplaces === undefined &&
      askedBarcode === undefined
    ) {
      // `resumeDraft` or `restart` got here first; this is their address.
      follow();
      return;
    }
    const open = () => {
      follow();
      setResumePhoto(undefined);
      setKind(undefined);
      setSpentBarcode(undefined);
      setPicked(pickedBefore({ resumeCellarId: askedCellar }));
      setResumeId(askedDraft);
      setEntryRun(latestRun.current + 1);
      setRun(latestRun.current + 1);
    };
    const form = halfTyped.current;
    if (form === null || !form.typed) {
      open();
      return;
    }
    let live = true;
    void form.keep().then((saved) => {
      if (!live) return;
      if (saved === "closed") {
        notify(
          "The draft you were filling in was already finished or deleted.",
        );
        open();
        return;
      }
      if (!saved) {
        notify("This isn’t saved yet. Close it, then try again.", {
          tone: "error",
        });
        return;
      }
      notify("Kept in To finish");
      open();
    });
    return () => {
      live = false;
    };
  }, [
    askedKey,
    askedDraft,
    askedRetry,
    askedReplaces,
    askedBarcode,
    askedCellar,
  ]);
  // R-623: on a desktop this page is up only for the draft or the barcode in
  // its address, so a check-in leaves that there: the strip says it, and
  // undoes it, on this page. Shown again, the page follows its address anew.
  const staysUp = useRef(false);
  useOnHide(() => {
    if (!staysUp.current) return;
    staysUp.current = false;
    followed.current = "";
  });
  const onlyForAddress = pathname === "/add" && !phoneAddHeld();
  const nextRun = useCallback(() => {
    if (latestRun.current !== run) return;
    // Drop `?draft=`: the next run is a new bottle, still for Want to try
    // when Add came from there (H-47).
    // R-249: once the sheet closing now is off the history, or the finished
    // draft's address stays under this one.
    if (resumeId !== undefined && !staysUp.current) {
      afterHistorySettles(() =>
        navigate.replace(props.want === true ? ADD_WANTED_HREF : pathname),
      );
    }
    setResumeId(undefined);
    setKind(undefined);
    setRun((n) => n + 1);
  }, [run, resumeId, navigate, pathname, props.want]);
  const restart = useCallback(() => {
    // H-78: the barcode in hand went with the drink this run put away.
    if (latestRun.current === run) {
      setSpentBarcode(searched);
      if (!staysUp.current) spendAddressBarcode();
    }
    nextRun();
  }, [run, nextRun, searched]);
  // Check in, from the strip, a Photos row or whatever asked: one sheet.
  const latestEntries = useRef(entries);
  latestEntries.current = entries;
  const entryNow = useCallback(
    (id: string) => latestEntries.current.find((entry) => entry.id === id),
    [],
  );
  const checks = useStripCheckIn({
    replaceEntry,
    entryNow,
    ...(props.contextPlace === undefined
      ? {}
      : { contextPlace: props.contextPlace }),
    onCheckedIn: (entry) => {
      if (entry.status === "checked") settleCheckedIn(entry.id);
      setAsking(null);
      if (entryNow(entry.id) !== undefined) {
        replaceEntry(entry.id, () => entry);
        return;
      }
      // From a draft's own page or its form: it is on the strip now, and the
      // camera is next. What the form held went with the check-in.
      halfTyped.current?.forget();
      sayTyping(false);
      captureDrafts.release(entry.id);
      setEntries((before) => [...before, entry]);
      staysUp.current = onlyForAddress;
      restart();
    },
    onFoundIn: (entry) => {
      if (entry.status === "checked") settleCheckedIn(entry.id);
      if (entryNow(entry.id) !== undefined) {
        setAsking((now) => (now?.id === entry.id ? null : now));
        replaceEntry(entry.id, () => entry);
        return;
      }
      // Its form or its draft's page goes, if that is still what is up.
      captureDrafts.release(entry.id);
      setEntries((before) => [...before, entry]);
      if (halfTyped.current?.id !== entry.id && showing.current !== entry.id) {
        return;
      }
      halfTyped.current?.forget();
      sayTyping(false);
      staysUp.current = onlyForAddress;
      restart();
    },
  });
  foundIn.current = checks.foundIn;
  const undoLast = useCallback(
    (entry: VisitEntry) =>
      entry.checkIn !== undefined && entry.checkIn.under !== true
        ? checks.undo(entry)
        : undoEntry(entry),
    [checks.undo, undoEntry],
  );
  // A resumed draft put away saved or filed is read afresh when the same
  // address opens again; its `?draft=` stays.
  const reread = useCallback(() => {
    if (latestRun.current === run) setRun(run + 1);
  }, [run]);
  // H-62: the cellar the server said this person can't add to.
  const [refused, setRefused] = useState<string | undefined>(undefined);
  const onCellarRefused = useCallback((name: string) => {
    setPicked(null);
    setRefused(name);
    notify(`You can’t add to ${name}. Pick another cellar.`, {
      id: "cellar-refused",
      tone: "error",
    });
  }, []);
  const pickCellar = useCallback((cellarId: string | null) => {
    setPicked(cellarId);
    setRefused(undefined);
  }, []);
  // `None of these` and `What is it?`'s answer: the photo's draft, reopened
  // here as the draft sheet (in the kind picked, when one was).
  const resumeDraft = useCallback(
    (id: string, as?: ApiItemType) => {
      // The answer changed the draft since it was read: read it back, or the
      // look-alikes just turned down are asked again. Its photo stays.
      setResumePhoto(captureDrafts.get(id)?.meta.photo);
      captureDrafts.release(id);
      const query = new URLSearchParams({ draft: id });
      if (as !== undefined) query.set("type", as);
      // R-249: the sheet that answered closes first (now, not at the next
      // render), and the address changes once it is off the history.
      flushSync(() => setAsking(null));
      afterHistorySettles(() =>
        navigate.replace(`${pathname}?${query.toString()}`),
      );
      setResumeId(id);
      setKind(as);
      setRun((n) => n + 1);
    },
    [navigate, pathname],
  );
  // The strip's and the Photos sheet's Finish: the ask's sheet, or, for a
  // read short of sure in a known kind (F-26), its draft form, once saved.
  const finishEntry = useCallback(
    (entry: VisitEntry) => {
      if (!entry.opensForm) {
        setAsking(entry);
        return;
      }
      void (entry.saved ?? Promise.resolve())
        .catch(() => undefined)
        .then(() => {
          replaceEntry(entry.id, () => null);
          resumeDraft(entry.id, entry.itemType);
        });
    },
    [replaceEntry, resumeDraft],
  );
  // `Done` (and X) with asks open: they wait in To finish, and it says so.
  const leave = useCallback(
    (cellarId: string | undefined) => {
      const waiting = entries.filter(isToFinish).length;
      if (waiting > 0) {
        notify(`${waiting} in To finish`, {
          actionLabel: waiting === 1 ? "Finish it" : "Finish them",
          undo: () => navigate.push(TO_FINISH_HREF),
        });
      }
      // Back to where ＋ was tapped, as Close goes; opened cold, to where the
      // bottles went.
      if (canGoBack()) {
        navigate.back();
        return;
      }
      const lastAdded = entries.findLast((entry) => entry.status === "added");
      landOn(
        navigate,
        cellarId !== undefined
          ? `/cellars/${cellarId}/items`
          : (lastAdded?.href ?? TO_FINISH_HREF),
      );
    },
    [entries, navigate],
  );
  // R-38: a photo shot with no cellar asks where, unless none was the answer
  // the person gave (a refused cellar was not one they chose to leave).
  const askWhere =
    props.want === true || (picked === null && refused === undefined)
      ? {}
      : { cellars: props.cellars };
  const wentTo = (into: string | null) => ({
    cellarId: into ?? undefined,
    cellarName: [
      ...(props.cellars ?? []),
      { id: props.cellarId, name: props.cellarName },
    ].find((cellar) => cellar.id === into)?.name,
  });
  /** The added photo whose sheet is up (Capture-Quantity `how-many`). */
  const howMany = entries.find((entry) => entry.id === howManyId);
  const makeIt = useMakeIt();
  const makeItEntry = async (
    entry: VisitEntry,
    count: number,
  ): Promise<string | null> => {
    if (entry.batchId === undefined) return makeItProblem(null);
    return makeIt(entry.batchId, count, (inNow) => {
      if (inNow === null) {
        // Nobody can say how many: no number on the strip, and no sheet of it.
        replaceEntry(entry.id, (now) => ({ ...now, countUnread: true }));
        setHowManyId(null);
        notify("Couldn’t save. Checking how many are in.", { tone: "error" });
        return;
      }
      replaceEntry(entry.id, ({ countUnread: _, ...now }) => ({
        ...now,
        count: inNow,
        quantity: inNow,
        ...(now.bottle === undefined || now.bottle.cellarId === null
          ? {}
          : { bottle: { ...now.bottle, madeIt: inNow } }),
      }));
      refresh();
    });
  };
  // At a place the ask only says which drink it is; the strip then asks what
  // to do with it. With no cellar, its own Add still asks where.
  const picksOnly = waitsHere && asking?.cellarId !== undefined;
  const pickRow = (row: WhichOneRow) => {
    if (asking === null) return;
    replaceEntry(asking.id, (entry) => ({
      ...entry,
      ...knownAs(row),
      status: "answer",
      waited: true,
    }));
    setAsking(null);
  };
  /** The label's own drink, which the catalog lacks. */
  const readAsNew = (entry: VisitEntry, quantity?: number): VisitEntry => ({
    ...entry,
    status: "new",
    ...(quantity === undefined ? {} : { quantity }),
    name: entry.defaults?.values.name.trim() || entry.name,
    ...(entry.defaults?.brandName.trim()
      ? { maker: entry.defaults.brandName.trim() }
      : {}),
    ...(waitsHere ? { checkInLeads: true, waited: true } : {}),
  });
  const strip =
    entries.length === 0 ? undefined : (
      <CaptureStrip
        entries={entries}
        onOpenPhotos={() => setPhotosOpen(true)}
        onFinish={(entry) => finishEntry(entry)}
        onAddNew={(entry) => void addEntry(entry)}
        onUndo={(entry) => void undoLast(entry)}
        onHowMany={(entry) => setHowManyId(entry.id)}
        onCheckIn={checks.checkIn}
        onOpenIt={checks.openIt}
        onRate={checks.rate}
      />
    );
  return (
    // R-455: a second tap where a sheet stood is not one on what is under it.
    <SteadyTaps
      layout={[asking?.id, asking?.status, photosOpen, howManyId].join()}
    >
      <ItemOnboardingRun
        key={run}
        {...props}
        {...(kind === undefined ? {} : { type: kind, typeExplicit: true })}
        resumeId={resumeId}
        resumePhoto={resumePhoto}
        pickedCellarId={picked}
        barcode={searched === spentBarcode ? undefined : searched}
        onPickCellar={pickCellar}
        refusedCellar={refused}
        onCellarRefused={onCellarRefused}
        halfTypedRef={halfTyped}
        onReread={reread}
        // A carried photo is the first bottle's; "Snap another" is a new one.
        initialPhoto={run === 0 ? props.initialPhoto : undefined}
        retryFileId={run === entryRun ? props.retryFileId : undefined}
        onShotSent={onShotSent}
        takeReplaced={takeReplaced}
        onRestart={restart}
        waitsHere={waitsHere}
        onCheckIn={checks.checkIn}
        onVisitOver={() => {
          // R-302: the next bottle's run took this one's place, so the visit
          // goes on, and so does what was picked for it.
          if (latestRun.current !== run) return;
          setPicked(undefined);
          setRefused(undefined);
          setSpentBarcode(undefined);
          // Left at the camera: a barcode in the address wasn't used.
          nextRun();
        }}
        strip={strip}
        resultCount={entries.length}
        shotCount={entries.filter(({ photo }) => photo !== undefined).length}
        onLeave={leave}
        onResult={(entry) =>
          setEntries((before) => [
            ...before,
            // F-15: the router's can't-tell, read with no kind named, keeps
            // its `Couldn't tell` ask; its Finish answers the saved draft.
            askTakenBy === run &&
            entry.status === "what" &&
            entry.opensForm !== true
              ? { ...entry, routed: true, drafted: true }
              : entry,
          ])
        }
        onUndoFiled={undoAdded}
        online={online}
        queued={queued}
        onTakeQueued={takeQueued}
        routing={props.routing === true && online}
        onRoute={routeShot}
        routedNext={routedNext}
        onTakeRouted={takeRouted}
      />
      <PhotosSheet
        open={photosOpen}
        onOpenChange={setPhotosOpen}
        entries={entries}
        onFinish={(entry) => {
          setPhotosOpen(false);
          finishEntry(entry);
        }}
        onAddNew={(entry) => void addEntry(entry)}
        onUndo={(entry) => void undoLast(entry)}
        onCheckIn={checks.checkIn}
        onOpenAdded={(entry) => {
          setPhotosOpen(false);
          setHowManyId(entry.id);
        }}
        onRetake={(entry) => {
          // One Retake at a time: the newest takes the first one's place.
          replacing.current = [entry.id];
          replaceEntry(entry.id, () => null);
          setPhotosOpen(false);
        }}
        onDone={() => leave(entries.at(-1)?.cellarId)}
      />
      {howMany !== undefined && (
        <SuccessSheet
          open
          overCamera
          itemType={howMany.itemType ?? props.type}
          itemName={howMany.name}
          cellarName={howMany.cellarName ?? "your cellar"}
          added={howMany.count ?? 1}
          photo={howMany.photo}
          onMakeIt={(count) => makeItEntry(howMany, count)}
          onUndo={() => {
            setHowManyId(null);
            void undoEntry(howMany);
          }}
          onSnapAnother={() => setHowManyId(null)}
          onClose={() => setHowManyId(null)}
          onDone={() => {
            setHowManyId(null);
            if (howMany.href !== undefined) navigate.push(howMany.href);
          }}
        />
      )}
      {asking !== null && asking.status === "which" && (
        <WhichOneSheet
          open
          onOpenChange={(open) => {
            if (!open) setAsking(null);
          }}
          onboardingId={asking.id}
          cellarId={asking.cellarId ?? null}
          cellarName={asking.cellarName}
          {...askWhere}
          photo={asking.photo}
          read={{
            ...(asking.maker === undefined ? {} : { maker: asking.maker }),
            ...(asking.name === undefined ? {} : { name: asking.name }),
          }}
          onAdded={(filed, into) => {
            wantFiled(asking, {
              itemType: filed.item.type,
              itemId: filed.item.id,
              name: filed.item.name,
            });
            replaceEntry(asking.id, (entry) => ({
              ...entry,
              status: "added",
              name: filed.item.name,
              itemType: filed.item.type,
              item: { id: filed.item.id, type: filed.item.type },
              ...countOf(filed),
              ...wentTo(into),
              href: finishedHref({
                type: filed.item.type,
                itemId: filed.item.id,
                cellarId: into ?? undefined,
                cellarItemId: filed.cellarItemId,
              }),
              bottle: filedBottleOf({
                cellarId: into,
                cellarItemId: filed.cellarItemId,
                cellarItemIds: filed.cellarItemIds,
                batchId: filed.batchId,
                ...pickedAs(filed.item),
                ...draftOf(entry),
              }),
            }));
          }}
          onNoneOfThese={() => {
            replaceEntry(asking.id, () => null);
            resumeDraft(asking.id);
          }}
          onCheckIn={(row) => checks.checkIn({ ...asking, ...knownAs(row) })}
          {...(picksOnly ? { onPick: pickRow } : {})}
        />
      )}
      {asking !== null && asking.status === "isthis" && (
        <IsThisSheet
          open
          onOpenChange={(open) => {
            if (!open) setAsking(null);
          }}
          onboardingId={asking.id}
          cellarId={asking.cellarId ?? null}
          cellarName={asking.cellarName}
          {...askWhere}
          photo={asking.photo}
          itemType={asking.itemType ?? props.type}
          defaults={asking.defaults}
          onAddedRead={(added, into) => {
            if (added.itemId !== undefined) {
              const { itemId, itemType, name } = added;
              wantFiled(asking, { itemId, itemType, name });
            }
            replaceEntry(asking.id, (entry) => ({
              ...entry,
              status: "added",
              name: added.name,
              itemType: added.itemType,
              ...wentTo(into),
              ...madeOf(entry.id, added, into),
              ...(() => {
                const bottle = filedNewOf(entry, added, into);
                return bottle === undefined ? {} : { bottle };
              })(),
            }));
          }}
          onAddedCandidate={(filed, into) => {
            wantFiled(asking, {
              itemType: filed.item.type,
              itemId: filed.item.id,
              name: filed.item.name,
            });
            replaceEntry(asking.id, (entry) => ({
              ...entry,
              status: "added",
              name: filed.item.name,
              itemType: filed.item.type,
              item: { id: filed.item.id, type: filed.item.type },
              ...countOf(filed),
              ...wentTo(into),
              href: finishedHref({
                type: filed.item.type,
                itemId: filed.item.id,
                cellarId: into ?? undefined,
                cellarItemId: filed.cellarItemId,
              }),
              bottle: filedBottleOf({
                cellarId: into,
                cellarItemId: filed.cellarItemId,
                cellarItemIds: filed.cellarItemIds,
                batchId: filed.batchId,
                ...pickedAs(filed.item),
                ...draftOf(entry),
              }),
            }));
          }}
          {...(picksOnly
            ? {
                onPick: (picked) => {
                  if (picked !== "read") {
                    pickRow(picked);
                    return;
                  }
                  replaceEntry(asking.id, (entry) => readAsNew(entry));
                },
              }
            : {})}
          // N22 c: `Not this` makes the read New (`New · Add new`).
          onNotThis={(quantity) =>
            replaceEntry(asking.id, (entry) => readAsNew(entry, quantity))
          }
          onEdit={() => {
            replaceEntry(asking.id, () => null);
            resumeDraft(asking.id, asking.itemType);
          }}
        />
      )}
      <KindSheet
        open={asking !== null && asking.status === "what"}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
        photo={asking?.photo}
        name={asking?.name}
        {...(asking?.routed === true || asking?.menu === true
          ? {
              ...(asking.menu === true
                ? { from: LOOKS_LIKE_MENU, modes: ["menu"] as const }
                : {
                    from: "Couldn’t tell from the photo",
                    modes: ["menu", "recipe"] as const,
                  }),
              onPickMode: (mode: "menu" | "recipe") => {
                const { photo } = asking;
                replaceEntry(asking.id, () => null);
                setAsking(null);
                // F-15: not a bottle after all; its draft leaves To finish.
                if (asking.drafted === true) {
                  void (asking.saved ?? Promise.resolve())
                    .catch(() => undefined)
                    .then(() => discardDraft({ onboardingId: asking.id }));
                }
                if (photo !== undefined) onMove?.(mode, photo, "person");
              },
            }
          : {})}
        onPick={(picked) => {
          if (asking === null) return;
          setAsking(null);
          // The router's ask has no draft yet: the photo is read here now,
          // as the kind picked, from the file the router already has.
          if (asking.routed === true && asking.drafted !== true) {
            replaceEntry(asking.id, (entry) => ({
              ...entry,
              status: "reading",
              routed: false,
              toRead: true,
              itemType: picked,
            }));
            return;
          }
          replaceEntry(asking.id, () => null);
          resumeDraft(asking.id, picked);
        }}
      />
      {checks.sheet}
    </SteadyTaps>
  );
};

const ItemOnboardingRun = ({
  type,
  cellarId: pinnedCellarId,
  cellarName: pinnedCellarName,
  chooseType = false,
  typeExplicit = false,
  cellars,
  resumeId,
  resumeCellarId,
  leading,
  modeRow,
  initialPhoto,
  initialPhotoTakenAt,
  onScanAsMenu,
  onRestart,
  strip,
  resultCount = 0,
  shotCount = 0,
  onLeave,
  onResult,
  onUndoFiled,
  waitsHere = false,
  onCheckIn,
  contextPlace,
  resumePhoto,
  pickedCellarId,
  onPickCellar,
  onVisitOver,
  retryFileId,
  online = true,
  queued,
  onTakeQueued,
  onShotSent,
  takeReplaced,
  routing = false,
  onRoute,
  routedNext,
  onTakeRouted,
  halfTypedRef: halfTyped,
  onReread,
  refusedCellar,
  onCellarRefused,
  want = false,
  barcode: barcodeInHand,
}: ItemOnboardingProps & {
  /** What the draft form holds, for X and for a new entry to keep first. */
  halfTypedRef: RefObject<HalfTyped | null>;
  /** The resumed draft is read again from the server. */
  onReread: () => void;
  /** H-62: the name of the cellar that was refused, until another is picked. */
  refusedCellar?: string;
  onCellarRefused: (name: string) => void;
  onRestart: () => void;
  /** Decisions I: the shutter's photo goes to the router, not the read. */
  routing?: boolean;
  /** A shot for the router, with the kind and cellar the camera showed. */
  onRoute?: (shot: {
    photo: string;
    itemType: ApiItemType;
    cellarId?: string;
    cellarName?: string;
    noCellar?: boolean;
    replaces?: string;
    shot?: ShotFacts;
  }) => void;
  /** The first photo the router (or the person) sent to the label read. */
  routedNext?: VisitEntry;
  /** This run took `routedNext`: off the strip, it reads here now. */
  onTakeRouted?: (id: string) => void;
  /** F-178: a label shot was sent to be read. */
  /** `replaced`: the failed photo's draft this shot was retaken for. */
  onShotSent?: (replaced: string | undefined) => void;
  /** Which draft the shot at the shutter replaces; `false`: it is no shot. */
  takeReplaced?: (shot: boolean) => string | undefined;
  /** ADD-53: the browser's connection; offline, a label shot waits. */
  online?: boolean;
  /** Online again: the first shot waiting, for this run to send. */
  queued?: Waiting;
  /** This run took `queued`: off the strip, it reads here now. */
  onTakeQueued?: (id: string) => void;
  /** The photo of a draft reopened here, whose tracked read was let go. */
  resumePhoto?: string;
  /** The cellar picked this visit: null is none, undefined never picked. */
  pickedCellarId?: string | null;
  onPickCellar: (cellarId: string | null) => void;
  /** The page was put away: the next visit starts clean. */
  onVisitOver: () => void;
  /** The capture strip, on the viewfinder from the first photo on. */
  strip?: ReactNode;
  /** What is on the strip this visit: `Done` shows from the first. */
  resultCount?: number;
  /** How many of those are photos. */
  shotCount?: number;
  /** `Done`: leave the camera for where the bottles went. */
  onLeave?: (cellarId: string | undefined) => void;
  /** A camera shot's result, for the strip. */
  onResult?: (entry: VisitEntry) => void;
  onUndoFiled?: (filed: Filed) => void;
  /** `waits`, until the visit's first Add. */
  waitsHere?: boolean;
  /** Check in, from what this run shows: its sheet, then the camera. */
  onCheckIn?: (entry: VisitEntry) => void;
}) => {
  const urqlClient = useClient();
  const userId = useSession().session?.user?.id ?? null;
  const saveDraft = useDraftWrite(SaveDraftMutation);
  const leftReads = useLeftReads();
  const navigate = useNavigate();
  const pathname = usePathname();
  const capabilities = useAiCapabilities();
  const refresh = useBackgroundRefresh();

  const resumeHref = useCallback(
    (id: string, itemType: ApiItemType, cellarId?: string) => {
      const query = new URLSearchParams({ draft: id });
      // Aimed off the page's own cellar, it reopens on the page with none.
      // WM-6: so does one started in the dialog over another page.
      const moved =
        !ADD_PAGE.test(pathname) ||
        (pinnedCellarId !== undefined && cellarId !== pinnedCellarId);
      if (chooseType || moved) query.set("type", itemType);
      if (cellarId !== undefined && (pinnedCellarId === undefined || moved)) {
        query.set("cellar", cellarId);
      }
      return `${moved ? "/add" : pathname}?${query.toString()}`;
    },
    [chooseType, pathname, pinnedCellarId],
  );

  // R-452: the label photo on its way up.
  const sending = useRef<Promise<UploadFilesResult> | null>(null);
  // R-461: the bottle of a drink the read was sure of, on its way in.
  const landing = useRef<Promise<InsertCellarItemResult> | null>(null);
  const [state, send] = useActor(OnboardingMachine, {
    input: {
      urqlClient,
      cellarId: pinnedCellarId,
      // It only goes to what was added.
      navigate: { ...navigate, push: (href) => landOn(navigate, href) },
      itemType: type,
      kindGiven: typeExplicit,
      draft: {
        resumeHref,
        onSending: (now) => {
          sending.current = now;
        },
        leftReads,
        onAdding: (now) => {
          landing.current = now;
        },
      },
      resumeId,
      resumePhoto:
        resumeId === undefined
          ? undefined
          : (captureDrafts.get(resumeId)?.meta.photo ?? resumePhoto),
      retryFileId,
      // A stored photo is read at once, before any SET_CELLAR.
      noCellar: pickedCellarId === null && refusedCellar === undefined,
      onRestart,
    },
  });
  const { context } = state;
  const itemType = context.itemType;
  // VM-1: until a draft is read, its kind is only the page's guess.
  const kindKnown =
    resumeId === undefined || context.sessionItemType !== undefined;
  const cellarName =
    context.cellarId === pinnedCellarId && pinnedCellarName !== undefined
      ? pinnedCellarName
      : cellars?.find((cellar) => cellar.id === context.cellarId)?.name;

  // Next keeps `/add` mounted, hidden, after Close (Cache Components'
  // Activity), so the next open came back to this run's camera step, the
  // barcode read last time and all. Leaving the camera step starts the next
  // visit clean. A resumed draft (`?draft=`) and a run past the shutter keep
  // what they have: that is the person's work.
  const atCamera = state.matches("wizard");
  // W1-2: a run restarts once. An offline shot restarts it at the camera;
  // its unmount must not restart the run that replaced it (React #185).
  const restarted = useRef(false);
  // START-1: left with its draft kept, so the next visit is a new bottle.
  const kept = useRef(false);
  /** X is on its way out: waiting for the draft to be kept, or gone. */
  const leaving = useRef(false);
  const showing = useShowing();
  // R-456: the form's Add while it is on its way.
  const adding = useRef<Adding | null>(null);
  /** Left with it on its way: said over the page they are on then. */
  const leaveAdding = (left: Adding) => {
    kept.current = true;
    void sayLeftAdd(urqlClient, left, {
      undoOf: ({ filed }) => {
        const bottle = filedBottleOf(
          {
            cellarId: left.cellarId,
            cellarItemId: filed?.cellarItemId,
            cellarItemIds: filed?.cellarItemIds,
            batchId: filed?.batchId,
            filedMatch: filed?.unsaved != null,
            resumed: context.resumed,
            sessionOpen: true,
            itemOnboardingId: left.onboardingId,
          },
          left.chosen,
        );
        return bottle === undefined || onUndoFiled === undefined
          ? undefined
          : () =>
              onUndoFiled({ name: left.name, href: "", bottle, away: true });
      },
      openDraft: () =>
        navigate.push(
          resumeHref(
            left.onboardingId,
            left.itemType,
            left.cellarId ?? undefined,
          ),
        ),
      openForm: () =>
        navigate.push(
          context.resumed
            ? resumeHref(left.onboardingId, left.itemType)
            : "/add?typing=1",
        ),
      onAdded: ({ itemId, itemType }) => {
        refresh();
        if (want && left.cellarId === null && itemId !== undefined) {
          void wantAdded({ itemType, itemId, name: left.name });
        }
      },
    });
  };
  /** R-461: the same for the bottle of a drink the read was sure of. */
  const leaveLanding = (added: Promise<InsertCellarItemResult>) => {
    const {
      itemOnboardingId: id,
      existingItemId,
      matchCode,
      matchTyped,
    } = context;
    leaveAdding({
      onboardingId: id,
      itemType,
      name: context.itemName ?? itemTypeLabel(itemType),
      quantity: context.quantity,
      cellarId: context.cellarId ?? null,
      ...(chosen.current === undefined ? {} : { chosen: chosen.current }),
      outcome: added.then(
        ({ cellarItemIds, batchId, count }): AddOutcome => {
          // The bottle is in, so its read asks nothing; and the code in hand
          // goes on the drink, or is said not to have (R-504). Left, the
          // machine does neither (its `closeMatchedOnboarding`).
          if (existingItemId !== undefined) {
            void keepCode(urqlClient, {
              onboardingId: id,
              item: { id: existingItemId, type: itemType },
              ...(matchCode === undefined ? {} : { code: matchCode }),
              ...(matchTyped === undefined ? {} : { typed: matchTyped }),
            });
          }
          void sendClose(urqlClient, id, context.reopenCount);
          return {
            how: "added",
            itemId: existingItemId,
            itemType,
            filed: {
              itemType,
              cellarItemIds,
              count,
              ...(cellarItemIds[0] === undefined
                ? {}
                : { cellarItemId: cellarItemIds[0] }),
              ...(batchId === undefined ? {} : { batchId }),
            },
          };
        },
        async (refused: unknown): Promise<AddOutcome> => ({
          how: "failed",
          words: refused instanceof Error ? refused.message : "Not added",
          saved: await keepRead(leftReads, id).then(
            () => true,
            () => false,
          ),
        }),
      ),
    });
  };
  const uploading = state.value === "upload";
  useEffect(() => (uploading ? holdPage() : undefined), [uploading]);
  // R-513: hidden first, a phone closes it without asking.
  useEffect(
    () => (uploading ? markPhotos(userId) : undefined),
    [uploading, userId],
  );
  // LB36: a label read that is no draft yet, so nothing lists it.
  const { frontLabel, frontLabelFileId } = context;
  const unkept =
    resumeId === undefined &&
    (frontLabel !== undefined || frontLabelFileId !== undefined);
  const readingLabel =
    unkept && includes(state.value, ["analyze", "retryAnalyze", "matching"]);
  const landsSure =
    unkept && state.value === "addItemToCellar" && adding.current === null;
  // The read watches over itself while it is on its way (`watchRead`).
  const pageKeeps = landsSure || (readingLabel && state.value === "matching");
  useEffect(
    () =>
      pageKeeps
        ? whenPageGoes(() => {
            keepRead(leftReads, context.itemOnboardingId).catch(() => {});
          })
        : undefined,
    [pageKeeps, leftReads, context.itemOnboardingId],
  );
  /**
   * R-452, LB36: left before its photo was up, or read: it goes up, and is
   * kept, anyway.
   */
  const leavePhoto = (sent: LeftPhoto["sending"]) => {
    kept.current = true;
    // One that never went up was read as no photo at all: that isn't it.
    const id =
      readingLabel && frontLabelFileId === undefined
        ? crypto.randomUUID()
        : context.itemOnboardingId;
    void keepLeftPhoto(
      urqlClient,
      {
        ...(frontLabel === undefined ? {} : { photo: frontLabel }),
        read: { ...readOfRun(context), itemOnboardingId: id },
        resumeHref: resumeHref(id, itemType, context.cellarId),
        sending: sent,
      },
      {
        userId,
        leftReads,
        openToFinish: () => navigate.push(TO_FINISH_HREF),
        onKept: refresh,
      },
    );
  };
  useOnHide(() => {
    leaving.current = false;
    if (restarted.current) return;
    if (uploading && unkept && sending.current !== null) {
      leavePhoto(
        sending.current.then((sent) => ({ fileId: sent.frontLabelFileId })),
      );
    } else if (readingLabel) {
      leavePhoto({ fileId: frontLabelFileId });
    } else if (landsSure && landing.current !== null) {
      leaveLanding(landing.current);
    }
    // XB-5: added, so Back finds no sheet that says so again.
    const added = includes(state.value, ["finalPrompt", "leaving", "done"]);
    if (adding.current !== null && !added) leaveAdding(adding.current);
    if (resumeId !== undefined) {
      if (
        kept.current ||
        added ||
        includes(state.value, ["unopened", "asked"])
      ) {
        onReread();
      }
      return;
    }
    if (atCamera || kept.current || added) onVisitOver();
  });
  // R-32: shown again (Next only hid it), a draft finished meanwhile on
  // another device has no form any more.
  // n-drafts-client-2, -4: the cellar is the person's own pick. A draft has
  // its own until one is picked here; a new bottle keeps the visit's.
  const [pickedHere, setPickedHere] = useState(false);
  const cellarPicked =
    pickedHere ||
    (resumeId === undefined &&
      pickedCellarId !== undefined &&
      refusedCellar === undefined);
  const ownPick = useRef(cellarPicked);
  ownPick.current = cellarPicked;
  const pickCellar = (cellarId: string | null) => {
    setPickedHere(true);
    onPickCellar(cellarId);
    send({ type: "SET_CELLAR", cellarId, chosen: true });
  };
  // VH-1: what the draft's form held when its bottle was added, for Undo.
  const chosen = useRef<ChosenDraft | undefined>(undefined);
  const filedHere = useRef<FiledBottle | undefined>(undefined);
  const noteChosen = () => {
    chosen.current = halfTyped.current?.chosen();
    filedHere.current = undefined;
  };
  // VN-1: a look-alike's Add looks at the draft once more too, and one that
  // ended somewhere else says so in its own screen, whichever button it was
  // (VN-2): with no cellar, nothing after this would ask.
  const [checking, setChecking] = useState(false);
  /**
   * The code in hand: typed on the form, or scanned (none: the draft's own),
   * and what else the form was typed with.
   */
  const inHand = (): { code?: Barcode; typed?: TypedDetails } => {
    const typed = halfTyped.current?.code();
    const { barcode: scanned } = context;
    const code = typed === undefined ? scanned : { text: typed };
    const details = halfTyped.current?.details();
    return {
      ...(code === undefined ? {} : { code }),
      ...(details === undefined ? {} : { typed: details }),
    };
  };
  const addLookAlike = async (
    event:
      | { type: "USE_MATCH" }
      | { type: "USE_DECLINED_MATCH" }
      | { type: "USE_IMAGE_MATCH"; item: ExistingItem },
    /** What this tab kept of the typing goes with it. */
    typedOver = false,
  ) => {
    // The form's own Add is on its way: one tap, one add.
    if (checking || halfTyped.current?.busy) return;
    // Before the form lets go of what was typed.
    const held = inHand();
    setChecking(true);
    let found: Looked;
    try {
      found = await look.current(false);
    } finally {
      setChecking(false);
    }
    if (found === "changed") {
      feedback("refuse");
      return;
    }
    if (typedOver || found !== "same") halfTyped.current?.forget();
    if (found !== "same") {
      send({ type: "CLOSED", closed: found });
      return;
    }
    const itemId =
      event.type === "USE_IMAGE_MATCH"
        ? event.item.item.itemId
        : (event.type === "USE_MATCH"
            ? context.catalogMatch
            : context.declinedMatch
          )?.item.itemId;
    // WM-1: with no cellar nothing after this would ask either.
    setChecking(true);
    const refused = await findAlreadyAdded(
      readsSoon(urqlClient),
      context.filedAs,
      itemId,
    );
    setChecking(false);
    if (refused instanceof DraftClosedError) {
      halfTyped.current?.forget();
      send({ type: "CLOSED", closed: refused.closed });
      return;
    }
    if (refused !== null) {
      feedback("refuse");
      alreadyAdded.say(refused);
      return;
    }
    noteChosen();
    send({ ...event, ...held });
  };
  const alreadyAdded = useAlreadyAdded();
  const inForm = state.matches("form");
  const formShown = useRef(false);
  const readAt = useRef(context.readAt);
  readAt.current = context.readAt;
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  /** Whether the draft, read again, differs from what is on the screen. */
  const followDraft = (
    now: DraftNow,
    read: DefaultValuesResult,
    /** R-423: a typed form back on its own draft. */
    own = false,
  ): boolean => {
    const form = halfTyped.current;
    if (form === null) return false;
    const saved = context.savedKind;
    // A kind the person picked here stays, as a field they typed in does.
    const kindMoved = now.itemType !== saved && now.itemType !== itemType;
    const newKind =
      kindMoved && itemType === saved
        ? (read.itemType ?? now.itemType)
        : undefined;
    const into =
      now.cellarId ??
      (now.noCellar || want ? null : defaultCaptureCellarId(cellars ?? []));
    const cellarSaid =
      pinnedCellarId === undefined &&
      (now.cellarId !== context.savedIn || now.noCellar !== context.savedNone);
    const serverHasNewer = own && form.asSent();
    let changed = false;
    // Now, not at the next render: what is kept next is what it holds.
    flushSync(() => {
      send({
        type: "FOLLOWED",
        readAt: now.updatedAt,
        savedKind: now.itemType,
        savedIn: now.cellarId,
        savedNone: now.noCellar,
        ...(own ? { sessionOpen: true } : {}),
        ...(context.itemOnboardingId === context.filedAs
          ? { reopenCount: now.reopenCount, sessionItemType: now.itemType }
          : {}),
        ...(newKind === undefined ? {} : { itemType: newKind }),
      });
      if (cellarSaid && (!ownPick.current || serverHasNewer)) {
        send({ type: "SET_CELLAR", cellarId: into, chosen: now.noCellar });
      }
      changed = form.follow({
        defaults: read.defaults,
        quantity: now.quantity,
        otherKind: (newKind ?? itemType) !== (read.itemType ?? now.itemType),
        newKind,
        moved: kindMoved || (cellarSaid && into !== (context.cellarId ?? null)),
        own,
      });
    });
    return changed;
  };
  const latestFollow = useRef(followDraft);
  latestFollow.current = followDraft;
  // R-423: the draft a typed form became, once a save of it was sent, here or
  // before the page was left. `known`: the server said what it is by now.
  const goingOn = useRef<{ id: string; known: boolean } | null>(null);
  const lookAtOwn = async (shownAgain: boolean): Promise<Looked> => {
    const own = goingOn.current;
    if (own === null || (own.known && !shownAgain)) return "same";
    if (shownAgain && halfTyped.current?.busy) return "same";
    const { id } = own;
    const found = await within(
      (async () => {
        const now = await readDraftNow(urqlClient, id);
        const ended = closedDraft(id, now);
        if (ended !== undefined) return ended;
        if (now === null) return "none";
        // Never saved: what was typed is only here.
        if (now.status !== "NEEDS_DETAILS") return { now, read: null };
        const read = await readDefaults(
          {
            urqlClient,
            itemType: now.itemType,
            itemOnboardingId: id,
            resumed: true,
          },
          false,
        );
        return read.closed ?? { now, read };
      })(),
      LOOK_MS,
    );
    if (found === undefined || !here.current || goingOn.current !== own) {
      return "same";
    }
    own.known = true;
    if (found === "none") return "same";
    if ("how" in found) {
      // A tap finds out for itself, and says so.
      if (!shownAgain) return found;
      goingOn.current = null;
      flushSync(() => {
        send({ type: "START_FRESH" });
        halfTyped.current?.clear();
      });
      return "changed";
    }
    if (found.read !== null) {
      latestFollow.current(found.now, found.read, true);
      return "same";
    }
    send({
      type: "FOLLOWED",
      readAt: found.now.updatedAt,
      savedKind: found.now.itemType,
      savedIn: found.now.cellarId,
      savedNone: found.now.noCellar,
      reopenCount: found.now.reopenCount,
      sessionItemType: found.now.itemType,
      sessionOpen: true,
    });
    return "same";
  };
  const lookNow = async (shownAgain: boolean): Promise<Looked> => {
    if (!online || halfTyped.current === null) return "same";
    if (resumeId === undefined) return lookAtOwn(shownAgain);
    // The draft `readAt` was read from. R-248: another one than the address
    // names when the label was read again as another kind. R-280: not the
    // session a back label was read into, which nobody else has.
    const held = context.filedAs;
    const found = await within(
      (async () => {
        const now = await readDraftNow(urqlClient, held);
        const closed = closedDraft(held, now);
        if (closed !== undefined) return closed;
        if (now === null || now.updatedAt === readAt.current) return "same";
        // R-248: a label's own read has no `readAt`. Until it is saved as a
        // draft, nobody else can have changed it.
        if (readAt.current === undefined && now.status !== "NEEDS_DETAILS") {
          return "same";
        }
        // R-95: nothing was done here yet, so it is read afresh.
        if (
          shownAgain &&
          held === resumeId &&
          context.itemOnboardingId === held &&
          !halfTyped.current?.typed &&
          !ownPick.current
        ) {
          return "reread";
        }
        const read = await readDefaults(
          {
            urqlClient,
            itemType: now.itemType,
            itemOnboardingId: held,
            resumed: true,
          },
          false,
        );
        return read.closed ?? { now, read };
      })(),
      LOOK_MS,
    );
    if (found === undefined || !here.current || found === "same") return "same";
    if (found === "reread") {
      onReread();
      return "changed";
    }
    if ("how" in found) return found;
    // n-drafts-client-4: what the person did here stays, field by field; the
    // rest follows the draft.
    return latestFollow.current(found.now, found.read) ? "changed" : "same";
  };
  // One look at a time: who asks meanwhile gets its answer.
  const looking = useRef<Promise<Looked> | null>(null);
  const look = useRef<(shownAgain: boolean) => Promise<Looked>>(
    async () => "same",
  );
  look.current = (shownAgain) => {
    looking.current ??= lookNow(shownAgain)
      // A look that broke says nothing of the draft.
      .catch((): Looked => "same")
      .finally(() => {
        looking.current = null;
      });
    return looking.current;
  };
  useEffect(() => {
    if (!inForm) return;
    if (!formShown.current) {
      formShown.current = true;
      return;
    }
    void look.current(true).then((found) => {
      if (typeof found === "object") send({ type: "CLOSED", closed: found });
    });
  }, [inForm, send]);
  // VN-1: another tab or window may have changed it while this one waited.
  useEffect(() => {
    if (!inForm || resumeId === undefined) return;
    const again = () => {
      if (document.visibilityState === "hidden" || halfTyped.current?.busy) {
        return;
      }
      void look.current(false).then((found) => {
        const form = halfTyped.current;
        if (typeof found !== "object" || form === null || form.busy) return;
        if (found.how === "finished" && form.ours()) return;
        send({ type: "CLOSED", closed: found });
      });
    };
    window.addEventListener("focus", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("focus", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [inForm, resumeId, send, halfTyped]);
  // R-47: as To finish has it (R-37), a draft in a cellar the person can't
  // add to has none: it is said, and the picker shows, before Add.
  const noAdding =
    inForm &&
    context.resumed &&
    context.cellarId !== undefined &&
    context.cellarId !== pinnedCellarId &&
    draftCellarId({ cellarId: context.cellarId }, cellars ?? []) === null;
  useEffect(() => {
    if (noAdding) send({ type: "REFUSE_CELLAR" });
  }, [noAdding, send]);
  // H-62: said once, when the read comes back without its cellar.
  const { refusedCellarId } = context;
  const toldRefused = useRef(false);
  useEffect(() => {
    if (refusedCellarId === undefined || toldRefused.current) return;
    toldRefused.current = true;
    onCellarRefused(
      cellars?.find((cellar) => cellar.id === refusedCellarId)?.name ??
        (refusedCellarId === pinnedCellarId ? pinnedCellarName : undefined) ??
        "that cellar",
    );
  }, [
    refusedCellarId,
    cellars,
    pinnedCellarId,
    pinnedCellarName,
    onCellarRefused,
  ]);
  // The scanner's code, as read off the label — not a stored (canonical)
  // one, so it is shown and sent as printed.
  const { barcode: scanned } = context;
  // V1-4: opened offline, the form has no session to save to: start it (the
  // same id, so a second start is the same session) before the first save.
  const startedHere = useRef<string | null>(null);
  const openSession = async () => {
    const id = context.itemOnboardingId;
    if (context.sessionOpen || startedHere.current === id) return;
    try {
      await readDefaults(
        {
          urqlClient,
          itemType,
          itemOnboardingId: id,
          barcode: scanned,
          frontLabelFileId: context.frontLabelFileId,
          backLabelFileId: context.backLabelFileId,
          ...(context.shot === undefined ? {} : { shot: context.shot }),
        },
        false,
      );
    } catch {
      throw new Error("Not saved. Check your connection and try again.");
    }
    startedHere.current = id;
  };

  // A label photo carried in (X06): read on the person's tap, so the type
  // row can be set first. "Retake" drops it for the live camera.
  const [carried, setCarried] = useState<string | undefined>(initialPhoto);

  // Defaults that live in this browser (X05: last used, never a classifier),
  // applied after mount so the server render and hydration agree.
  const applied = useRef(false);
  useEffect(() => {
    if (applied.current) return;
    applied.current = true;
    const prefs = readCapturePrefs();
    if (chooseType && resumeId === undefined) {
      const next = defaultItemType(typeExplicit ? type : null, prefs);
      if (next !== type) send({ type: "SET_TYPE", itemType: next });
    }
    if (pickedCellarId !== undefined) {
      send({
        type: "SET_CELLAR",
        cellarId: pickedCellarId,
        // H-62: a refused cellar is not one the person chose to leave.
        chosen: refusedCellar === undefined,
      });
    } else if (pinnedCellarId === undefined && cellars !== undefined) {
      // F-59: a draft reopens on its own cellar (and the read's answer,
      // for one saved with "Finish later", replaces this when it lands).
      // ADD-17/WALK-8/H5-67: without a draft, `?cellar=` is where ＋ was
      // pressed, so it is the default over the last used.
      const resumed = cellars.find(
        (cellar) => cellar.id === resumeCellarId,
      )?.id;
      send({
        type: "SET_CELLAR",
        // FR-27 (F-188): else the home cellar, never the last used.
        cellarId: want ? null : (resumed ?? defaultCaptureCellarId(cellars)),
      });
    } else if (pinnedCellarId === undefined && resumeId === undefined) {
      // WM-2: the desktop dialog on "Don't add to a cellar" names none.
      send({ type: "SET_CELLAR", cellarId: null, chosen: true });
    }
  }, [
    chooseType,
    typeExplicit,
    resumeId,
    resumeCellarId,
    type,
    pinnedCellarId,
    pickedCellarId,
    refusedCellar,
    cellars,
    want,
    send,
  ]);

  // H-47: what was saved with no cellar goes on Want to try, once.
  const wantAdded = useWantAdded();
  const wanted = useRef(false);
  useEffect(() => {
    if (!want || wanted.current || state.value !== "finalPrompt") return;
    if (
      context.existingItemId === undefined ||
      context.cellarId !== undefined
    ) {
      return;
    }
    wanted.current = true;
    void wantAdded({
      itemType,
      itemId: context.existingItemId,
      name: context.itemName,
    });
  }, [
    want,
    state.value,
    itemType,
    context.existingItemId,
    context.itemName,
    context.cellarId,
    wantAdded,
  ]);

  // ADD-45: this run's bottle came off the viewfinder's barcode card.
  const cardShot = useRef(false);
  const handleOnComplete = useCallback(
    ({
      existingItemId,
      existingItemType,
      existingItemName,
      barcode,
      frontLabelDataUrl,
      photoTakenAt,
      displayImageDataUrl,
      declinedItemIds,
      fromCard,
      waited,
    }: OnboardingResult & { waited?: Waiting }) => {
      // p-camera-2: a shot that waited brings the one it replaces.
      const replaces =
        waited === undefined
          ? takeReplaced?.(frontLabelDataUrl !== undefined)
          : waited.replaces;
      const shot =
        waited === undefined
          ? shotFacts(contextPlace, photoTakenAt)
          : waited.shot;
      const { itemType, cellarId, noCellar } = waited ?? {
        itemType: context.itemType,
        cellarId: context.cellarId,
        noCellar: context.noCellar,
      };
      // ADD-53: offline, the label waits on the strip and the shutter
      // stays live (a fresh run), with the kind and cellar shot for.
      if (
        frontLabelDataUrl !== undefined &&
        shouldWait(online, { frontLabelDataUrl, existingItemId, barcode })
      ) {
        feedback("press");
        onResult?.(
          waitingEntry({
            photo: frontLabelDataUrl,
            itemType: context.itemType,
            cellarId: context.cellarId,
            noCellar: context.noCellar,
            ...(replaces === undefined ? {} : { replaces }),
            ...(shot === undefined ? {} : { shot }),
          }),
        );
        restarted.current = true;
        onRestart();
        return;
      }
      // Decisions I: with the router on, a label photo goes to the router
      // first, off the screen: the camera stays live for the next one, and
      // the strip says `Reading the photo` until it has gone where it goes.
      if (
        routing &&
        frontLabelDataUrl !== undefined &&
        existingItemId === undefined &&
        barcode === undefined &&
        onRoute !== undefined
      ) {
        feedback("press");
        onRoute({
          photo: frontLabelDataUrl,
          itemType: itemType ?? context.itemType,
          ...(cellarId === undefined
            ? {}
            : {
                cellarId,
                cellarName:
                  cellarId === context.cellarId
                    ? cellarName
                    : cellars?.find(({ id }) => id === cellarId)?.name,
              }),
          ...(noCellar ? { noCellar: true } : {}),
          ...(replaces === undefined ? {} : { replaces }),
          ...(shot === undefined ? {} : { shot }),
        });
        restarted.current = true;
        onRestart();
        return;
      }
      rememberCapturePrefs({ mode: "bottle", itemType: context.itemType });
      cardShot.current = fromCard === true;
      send({
        type: "COMPLETE",
        barcode,
        frontLabel: frontLabelDataUrl,
        existingItemId,
        existingItemType,
        existingItemName,
        displayImageDataUrl,
        declinedItemIds,
        ...(shot === undefined ? {} : { shot }),
      });
      if (frontLabelDataUrl !== undefined) onShotSent?.(replaces);
    },
    [
      send,
      context.itemType,
      context.cellarId,
      context.noCellar,
      cellarName,
      cellars,
      online,
      onResult,
      onRestart,
      onShotSent,
      takeReplaced,
      routing,
      onRoute,
      contextPlace,
    ],
  );

  // Decisions I: a photo the router found to be a label (or one the person
  // answered `What is it?` for) is read here, from the file it already has,
  // in the kind it was given and into the cellar it was shot for.
  const sentRouted = useRef(false);
  useEffect(() => {
    if (routedNext === undefined || !atCamera || sentRouted.current) return;
    const { photo, fileId } = routedNext;
    if (photo === undefined) return;
    sentRouted.current = true;
    onTakeRouted?.(routedNext.id);
    if (routedNext.itemType !== undefined) {
      send({ type: "SET_TYPE", itemType: routedNext.itemType });
    }
    // F-10 (CC-2): a routed shot carries the cellar it was shot for (none
    // is a choice too). A photo handed over from Menu or Recipe carries
    // none, so it keeps this run's: the default, or the pinned cellar.
    if (routedNext.routed === true || routedNext.cellarId !== undefined) {
      send({
        type: "SET_CELLAR",
        cellarId: routedNext.cellarId ?? null,
        chosen: routedNext.noCellar === true,
      });
    }
    rememberCapturePrefs({ mode: "bottle" });
    // With no file yet (a photo handed over from Menu), the run uploads it.
    send({
      type: "COMPLETE",
      frontLabel: photo,
      ...(fileId === undefined ? {} : { frontLabelFileId: fileId }),
      // F-6: the router already asked the type question for this photo.
      ...routedAnswerOf(routedNext),
      ...(routedNext.shot === undefined ? {} : { shot: routedNext.shot }),
    });
    onShotSent?.(routedNext.replaces);
  }, [routedNext, atCamera, onTakeRouted, send, onShotSent]);

  // R-105: back from signing in to a form opened by hand: that form again,
  // over the text this tab kept.
  const typedAgain = useRef(false);
  useEffect(() => {
    if (typedAgain.current || !atCamera || resumeId !== undefined) return;
    if (!chooseType || !addressTyping()) return;
    typedAgain.current = true;
    const code = addressBarcode();
    handleOnComplete(code === undefined ? {} : { barcode: { text: code } });
  }, [atCamera, resumeId, chooseType, handleOnComplete]);

  // ADD-53: back online, a run at the camera sends the first waiting shot
  // as it was shot (its kind, its cellar), then the next run the next.
  const sentQueued = useRef(false);
  useEffect(() => {
    if (queued === undefined || !atCamera || sentQueued.current) return;
    sentQueued.current = true;
    onTakeQueued?.(queued.id);
    for (const event of sendEvents(queued)) send(event);
    handleOnComplete({
      frontLabelDataUrl: queued.photo,
      waited: queued,
    });
  }, [queued, atCamera, onTakeQueued, send, handleOnComplete]);

  // "Keep going in the background" (X05), offered once the read has run
  // BACKGROUND_AFTER_MS from the shutter.
  const reading = includes(state.value, [
    "upload",
    "analyze",
    "retryAnalyze",
    "matching",
  ]);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!reading) return;
    const timer = setTimeout(() => setSlow(true), BACKGROUND_AFTER_MS);
    return () => clearTimeout(timer);
  }, [reading]);

  const awayHref =
    context.cellarId === undefined ? "/" : `/cellars/${context.cellarId}/items`;
  const keepGoingInBackground = () => {
    if (uploading || readingLabel) {
      // Leaving sees it through, and says so (R-452, LB36).
      navigate.push(awayHref);
      return;
    }
    const id = context.itemOnboardingId;
    const label = kindKnown ? itemTypeLabel(itemType).toLowerCase() : "draft";
    const href = resumeHref(id, itemType, context.cellarId);
    const tracked = captureDrafts.background(id, (draft) => {
      // A typed refusal (nothing read, a menu, a spent allowance) settles
      // "ready" too — with an outcome instead of a reading. Only a reading
      // is "read".
      const refusal =
        draft.settled.state === "ready"
          ? draft.settled.value.extractionError
          : undefined;
      if (draft.settled.state === "ready" && refusal === undefined) {
        notify(`Your ${label} is read`, {
          description: "The draft is waiting for you to check it.",
          undo: () => navigate.push(href),
          actionLabel: "Review",
          durationMs: 15_000,
        });
      } else if (refusal !== undefined) {
        notify(refusal.title, {
          description: `Your ${label} draft is waiting — ${
            refusal.kind === "looks-like-menu"
              ? "scan it as a menu, or retake it."
              : "fill the details in yourself."
          }`,
          undo: () => navigate.push(href),
          actionLabel: "Review",
          durationMs: 15_000,
        });
      } else {
        notify(`The ${label} label couldn't be read`, {
          description: "You can fill the details in yourself.",
          undo: () => navigate.push(href),
          actionLabel: "Fill it in",
          tone: "error",
          durationMs: 15_000,
        });
      }
    });
    if (tracked) navigate.push(awayHref);
  };

  // Remember where bottles go, and forget the draft once it is filed.
  useEffect(() => {
    if (state.value !== "finalPrompt") return;
    captureDrafts.release(context.itemOnboardingId);
    spendAddressBarcode();
    sayTyping(false);
    // V1-10: filed, its draft is off To finish.
    refresh();
    // From any add path: the last cellar a bottle went into is the default
    // next time (here, on /add and on the item page's sheet).
    if (context.cellarId !== undefined) {
      rememberCapturePrefs({ cellarId: context.cellarId });
    }
  }, [state.value, context.itemOnboardingId, context.cellarId, refresh]);

  // Capture-Camera § The rule for a read: a bottle shot from the camera
  // lands on the strip (name · Added to Home Cellar · Undo) and the camera
  // stays open for the next one; "Done" leaves. A typed one (no photo)
  // opens its page. No toast while the camera is open — except
  // `photo-not-saved`, which the board draws as one.
  /** The number "Make it 6" left in, once it was tapped. */
  const [madeIt, setMadeIt] = useState<number | null>(null);
  const makeIt = useMakeIt();
  const filedOnce = useRef(false);
  const shotFromCamera = context.frontLabel !== undefined;
  useEffect(() => {
    if (state.value !== "finalPrompt" || filedOnce.current) return;
    // A bottle from the barcode card lands on the strip too (ADD-45).
    if (!(shotFromCamera || cardShot.current)) return;
    const itemId = context.existingItemId;
    if (itemId === undefined && context.filedCount === undefined) return;
    filedOnce.current = true;
    const name = context.itemName ?? itemTypeLabel(itemType);
    const made = madeOf(
      context.itemOnboardingId,
      {
        itemType,
        ...(itemId === undefined ? {} : { itemId }),
        cellarItemId: context.cellarItemId,
      },
      context.cellarId,
    );
    feedback("success");
    if (context.imageError !== undefined) {
      notify("Added, photo not saved", { tone: "error" });
    }
    onResult?.({
      id: context.itemOnboardingId,
      status: "added",
      name,
      itemType,
      // Under the name in Check in's sheet, as when it waited.
      ...(itemId !== undefined && context.catalogMatch?.item.itemId === itemId
        ? { meta: matchMeta(context.catalogMatch) }
        : {}),
      ...made,
      ...(context.frontLabelFileId === undefined
        ? {}
        : { fileId: context.frontLabelFileId }),
      ...(context.displayImageDataUrl === undefined
        ? {}
        : { photo: context.displayImageDataUrl }),
      // R-440: a check-in on it is still where and when it was shot.
      ...(context.shot === undefined ? {} : { shot: context.shot }),
      ...(context.cellarId === undefined
        ? {}
        : { cellarId: context.cellarId, cellarName }),
      ...countOf({ batchId: context.batchId, count: context.filedCount }),
      ...(() => {
        const bottle = filedBottleOf(
          {
            cellarId: context.cellarId,
            cellarItemId: context.cellarItemId,
            cellarItemIds: context.cellarItemIds,
            batchId: context.batchId,
            resumed: context.resumed,
            sessionOpen: context.sessionOpen,
            filedMatch: context.filedMatch,
            existingItemId: context.existingItemId,
            itemName: context.itemName,
            itemType: context.itemType,
            alreadyIn: context.alreadyIn,
            itemOnboardingId: context.itemOnboardingId,
            // s-addform-2: as its form held it, for the draft Undo puts back.
          },
          chosen.current,
        );
        return bottle === undefined ? {} : { bottle };
      })(),
    });
    send({ type: "SNAP_ANOTHER" });
  }, [
    state.value,
    shotFromCamera,
    context.existingItemId,
    context.itemOnboardingId,
    context.frontLabelFileId,
    context.itemName,
    context.cellarId,
    context.cellarItemId,
    context.itemType,
    context.cellarItemIds,
    context.batchId,
    context.filedCount,
    context.imageError,
    context.catalogMatch,
    context.displayImageDataUrl,
    context.shot,
    context.resumed,
    context.sessionOpen,
    context.filedMatch,
    context.alreadyIn,
    cellarName,
    itemType,
    onResult,
    send,
  ]);

  /** This photo as the strip shows it, once it is a drink the catalog has. */
  const matched = useCallback((): VisitEntry | null => {
    const { catalogMatch, cellarId, displayImageDataUrl, shot } = context;
    if (catalogMatch === undefined) return null;
    const { item } = catalogMatch;
    return {
      id: context.itemOnboardingId,
      status: "answer",
      waited: true,
      name: item.name,
      itemType,
      item: { id: item.itemId, type: itemType },
      meta: matchMeta(catalogMatch),
      ...(displayImageDataUrl === undefined
        ? {}
        : { photo: displayImageDataUrl }),
      ...(context.frontLabelFileId === undefined
        ? {}
        : { fileId: context.frontLabelFileId }),
      ...(cellarId === undefined ? {} : { cellarId, cellarName }),
      ...(shot === undefined ? {} : { shot }),
    };
  }, [context, itemType, cellarName]);

  // RA-2: a sure read of an item the catalogue holds lands without a form.
  // Shot from the camera, the quick-add card is not shown: it files at
  // once, and the strip's Undo takes it back. C2: at a place it waits there
  // for its answer instead, kept as a draft until it has one.
  const settledOnce = useRef(false);
  useEffect(() => {
    if (state.value !== "quickReview" || !shotFromCamera || context.resumed) {
      return;
    }
    if (settledOnce.current) return;
    const waiting =
      waitsHere && context.cellarId !== undefined ? matched() : null;
    if (waiting === null || onResult === undefined) {
      send({ type: "CONFIRM" });
      return;
    }
    settledOnce.current = true;
    const read = context.defaults ?? emptyDefaults();
    const saved = saveOnboardingDraft({
      save: (variables) => saveDraft(variables),
      type: itemType,
      onboardingId: context.itemOnboardingId,
      cellarId: context.cellarId ?? null,
      values: read.values,
      brandName: read.brandName,
      guessed: [],
      touched: new Set(),
      // R-510: put off, To finish asks about the drink the strip names.
      ...(waiting.item === undefined ? {} : { match: waiting.item }),
      ...(context.shot === undefined ? {} : { shot: context.shot }),
    });
    // Unsaved, it still waits on the strip, and its answer needs no draft.
    saved.then(refresh, () => undefined);
    onResult({ ...waiting, saved });
    onRestart();
  }, [
    state.value,
    shotFromCamera,
    context,
    waitsHere,
    matched,
    itemType,
    saveDraft,
    refresh,
    onResult,
    onRestart,
    send,
  ]);

  // A camera shot that asks (`Which one?`, `What is it?`) or could not be
  // read goes onto the strip, and the camera is back for the next photo.
  // The ask waits on the strip and in To finish: never opened by itself.
  const askedOnce = useRef(false);
  useEffect(() => {
    const status =
      state.value === "asked"
        ? "which"
        : state.value === "nearMatch"
          ? "isthis"
          : state.value === "askedKind"
            ? "what"
            : state.value === "unreadable"
              ? "failed"
              : null;
    if (status === null || askedOnce.current) return;
    if (!shotFromCamera || context.resumed) return;
    askedOnce.current = true;
    const values = context.defaults?.values;
    const topName = context.topCandidate?.name.trim();
    // `Is this it?` names the look-alike (the strip's line); its sheet shows
    // the read beside it.
    const name =
      (status === "isthis" ? topName : undefined) ||
      values?.name.trim() ||
      undefined;
    const maker = context.defaults?.brandName.trim() || undefined;
    // F-63: a failed photo says why (a reader that failed, not a blur).
    const reason =
      status === "failed"
        ? unreadableReason(context.extractionError)
        : undefined;
    const menu = context.extractionError?.kind === "looks-like-menu";
    // V1-10: an ask lists on To finish by itself.
    refresh();
    // C-4: no feedback when a read arrives; only a touch gets one.
    onResult?.({
      id: context.itemOnboardingId,
      status,
      ...(menu ? { menu, drafted: true } : {}),
      ...(reason === undefined ? {} : { reason }),
      ...(name === undefined ? {} : { name }),
      ...(maker === undefined ? {} : { maker }),
      ...(context.shot === undefined ? {} : { shot: context.shot }),
      ...(context.resumed ? { later: true } : {}),
      ...(context.frontLabelFileId === undefined
        ? {}
        : { fileId: context.frontLabelFileId }),
      ...(context.displayImageDataUrl === undefined
        ? {}
        : { photo: context.displayImageDataUrl }),
      ...(context.cellarId === undefined
        ? {}
        : { cellarId: context.cellarId, cellarName }),
      ...(status === "isthis"
        ? {
            itemType,
            ...(context.defaults === undefined
              ? {}
              : { defaults: context.defaults }),
          }
        : {}),
    });
    if (status === "what" && context.defaults !== undefined) {
      // UNKNOWN_KIND lists on To finish as a saved draft: keep it, in its
      // own (unknown) kind, so Finish later and Done leave it waiting there.
      void saveOnboardingDraft({
        save: (variables) => saveDraft(variables),
        type: itemType,
        onboardingId: context.itemOnboardingId,
        cellarId: context.cellarId ?? null,
        noCellar: context.noCellar,
        values: context.defaults.values,
        brandName: context.defaults.brandName,
        guessed: [],
        touched: new Set(),
        keepKind: true,
        ...(context.shot === undefined ? {} : { shot: context.shot }),
      }).catch(() => {
        // The strip still holds it; To finish will not until it is saved.
      });
    }
    onRestart();
  }, [
    state.value,
    shotFromCamera,
    context.resumed,
    context.defaults,
    context.itemOnboardingId,
    context.frontLabelFileId,
    context.displayImageDataUrl,
    context.cellarId,
    context.noCellar,
    cellarName,
    itemType,
    context.topCandidate,
    context.extractionError,
    context.shot,
    saveDraft,
    refresh,
    onResult,
    onRestart,
  ]);

  // F-26 (FR-6): a read shot here never opens the form by itself. A sure
  // read the catalog does not hold goes onto the strip as `New · <kind> ·
  // <maker>` with one tap, `Add new` (ADD-39); anything less is an ask whose
  // Finish opens the draft form. Either way its draft is saved so that,
  // unanswered, it waits in To finish.
  const readAsk = state.matches("form")
    ? stripAskOf({
        shotHere: shotFromCamera && !context.resumed,
        labelSent: context.labelSent,
        confidence: context.confidence,
        unknownKind: context.unknownKind,
        hasCatalogMatch:
          context.catalogMatch !== undefined ||
          context.declinedMatch !== undefined,
        itemType,
        defaults: context.defaults,
      })
    : null;
  // H-62: with its cellar refused, one tap would file it nowhere: it asks.
  const stripAsk =
    readAsk === "new" && refusedCellarId !== undefined ? "check" : readAsk;
  const newOnce = useRef(false);
  useEffect(() => {
    if (stripAsk === null || newOnce.current) return;
    const { defaults } = context;
    if (defaults === undefined) return;
    newOnce.current = true;
    // VF-9: a menu is asked about, never opened as a drink's empty form.
    const menu = context.extractionError?.kind === "looks-like-menu";
    const name = defaults.values.name.trim();
    const maker = defaults.brandName.trim() || undefined;
    const saved = saveOnboardingDraft({
      save: (variables) => saveDraft(variables),
      type: itemType,
      onboardingId: context.itemOnboardingId,
      cellarId: context.cellarId ?? null,
      noCellar: context.noCellar,
      values: defaults.values,
      brandName: defaults.brandName,
      guessed: [],
      touched: new Set(),
      ...(context.shot === undefined ? {} : { shot: context.shot }),
    });
    // Unsaved, it is still on the strip; `Add new` reports its own refusal.
    saved.catch(() => undefined);
    // C-4: no feedback here; a read arriving is not a touch, and the strip
    // entry appearing is the signal.
    onResult?.({
      id: context.itemOnboardingId,
      // `check` asks `What is it?` in its known kind: Finish opens the form.
      status: stripAsk === "new" ? "new" : "what",
      ...(name === "" ? {} : { name }),
      itemType,
      ...(stripAsk === "new"
        ? {
            defaults,
            ...(waitsHere ? { checkInLeads: true, waited: true } : {}),
          }
        : menu
          ? { menu, drafted: true }
          : { opensForm: true }),
      saved,
      ...(maker === undefined ? {} : { maker }),
      ...(context.shot === undefined ? {} : { shot: context.shot }),
      ...(context.resumed ? { later: true } : {}),
      ...(context.frontLabelFileId === undefined
        ? {}
        : { fileId: context.frontLabelFileId }),
      ...(context.displayImageDataUrl === undefined
        ? {}
        : { photo: context.displayImageDataUrl }),
      ...(context.cellarId === undefined
        ? {}
        : { cellarId: context.cellarId, cellarName }),
    });
    onRestart();
  }, [
    stripAsk,
    context,
    itemType,
    cellarName,
    waitsHere,
    saveDraft,
    onResult,
    onRestart,
  ]);

  // `Done` (R8 §5, FI1-4): the board's plain text button in the shoot row's
  // last slot, from the first photo on; it leaves for where the bottles went.
  const trayButton =
    resultCount === 0 ? undefined : (
      <DoneButton
        label={
          shotCount === 0
            ? "Done"
            : `Done, ${shotCount} ${shotCount === 1 ? "photo" : "photos"}`
        }
        onClick={() => onLeave?.(context.cellarId)}
      />
    );

  // Quick add files another bottle of the matched catalogue item (N02). It
  // creates nothing: the machine only reaches quickReview with a match.
  const { catalogMatch } = context;
  // CAPTURE-42: how many of it you have, once the bottle is in the cellar.
  const [{ data: ownedData }] = useQuery({
    query: OwnedBottlesQuery,
    variables: { itemId: context.existingItemId ?? "", type: itemType },
    pause:
      state.value !== "finalPrompt" ||
      shotFromCamera ||
      context.existingItemId === undefined ||
      !isNotNil(context.cellarId),
    requestPolicy: "network-only",
  });
  const owned =
    ownedData?.item?.__typename === "QueryItemSuccess"
      ? (ownedData.item.data.myBottles.totalCount ?? undefined)
      : undefined;
  const handleQuickAddConfirm = useCallback(async (): Promise<
    string | undefined
  > => {
    send({ type: "CONFIRM" });
    return catalogMatch?.item.itemId;
  }, [catalogMatch, send]);
  const handleQuickAddEdit = useCallback(() => {
    send({ type: "EDIT" });
  }, [send]);

  // "Finish later" (MC-drafts, L41): the draft is the account's now; the
  // in-memory tracker lets go of it, and the person goes back to where the
  // bottle is aimed.
  const finishedLater = () => {
    kept.current = true;
    captureDrafts.release(context.itemOnboardingId);
    if (context.cellarId !== undefined) {
      rememberCapturePrefs({ cellarId: context.cellarId });
    }
    // R-625: opened from To finish, it goes back there for the next one.
    const behind = pageBehind(overlayEntries());
    const cameFrom =
      behind?.path ?? previousPathOutside(window.location.pathname);
    const landsOn =
      context.cellarId === undefined || cameFrom === TO_FINISH_HREF
        ? TO_FINISH_HREF
        : `/cellars/${context.cellarId}/items`;
    if (landsOn === TO_FINISH_HREF && context.itemOnboardingId !== undefined) {
      leaveForLater(context.itemOnboardingId);
    }
    const toast = finishLaterToast({
      cellarName,
      resumeHref: resumeHref(
        context.itemOnboardingId,
        itemType,
        context.cellarId,
      ),
      landsOn,
    });
    // The form already fired feedback("success") for the save. With no
    // cellar the app lands on To finish itself, so View would go nowhere
    // (F-35): the toast then has no action.
    const action = toast.action;
    notify(
      toast.message,
      action === null
        ? {}
        : {
            actionLabel: action.label,
            undo: () => navigate.push(action.href),
          },
    );
    landOn(navigate, landsOn);
  };

  // START-1: X over a half-typed bottle keeps it in To finish first, then
  // closes. The click is held before Close hears it, and pressed again once
  // the draft is saved. If it can't be saved the form stays and says so, and
  // the next X leaves without it. V1-4: that holds only while the connection
  // is as it was when it said so: back online, X saves (or warns again).
  const discardKept = useDraftWrite(DiscardNeedsDetailsDraftMutation);
  const passing = useRef(false);
  const warnedWhile = useRef<"online" | "offline" | null>(null);
  const keepBeforeClose = (event: MouseEvent<HTMLDivElement>) => {
    const form = halfTyped.current;
    if (passing.current) return;
    const close = (event.target as Element).closest<HTMLElement>("button, a");
    if (close === null) return;
    // LB49: a second tap leaves without waiting; a third is one too many.
    if (leaving.current) {
      if (!showing.leave()) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (form === null || !form.typed) return;
    // R-456: it is going in, and leaving says so.
    if (adding.current !== null) return;
    const connection = online ? "online" : "offline";
    if (!online && warnedWhile.current === connection) {
      warnedWhile.current = null;
      form.forget();
      return;
    }
    leaving.current = true;
    const since = showing.begin();
    const leaveNow = () => {
      warnedWhile.current = null;
      leaving.current = true;
      showing.leave();
      passing.current = true;
      close.click();
      passing.current = false;
    };
    event.preventDefault();
    event.stopPropagation();
    void form.keep().then((saved) => {
      const now = since();
      if (now === "here") leaving.current = false;
      // VH-4: it ended elsewhere; the page says so in the form's place.
      if (saved === "closed") return;
      if (!saved) {
        // Left meanwhile, what was typed stays in this tab, as said.
        if (now !== "here") return;
        if (warnedWhile.current === connection) {
          if (!form.signedOut()) form.forget();
          leaveNow();
          return;
        }
        warnedWhile.current = connection;
        // R-105: it said so already, and what was typed stays in this tab.
        if (form.signedOut()) return;
        notify("Not saved. Close again to leave without it.", {
          tone: "error",
        });
        return;
      }
      if (now === "gone") {
        // Hidden before it was kept: the next visit is a new bottle too.
        if (resumeId === undefined) onVisitOver();
        else onReread();
      } else if (now !== "again") kept.current = true;
      const onboardingId = context.itemOnboardingId;
      captureDrafts.release(onboardingId);
      notify(
        "Kept in To finish",
        context.resumed
          ? {}
          : {
              actionLabel: "Discard",
              undo: () =>
                void discardKept({ onboardingId }).then(({ data }) => {
                  if (!unwrapResult(data?.discardDraft, "ItemOnboarding").ok)
                    notify("It’s still in To finish.", { tone: "error" });
                }),
            },
      );
      if (now === "here") leaveNow();
    });
  };
  const closing =
    leading === undefined ? undefined : (
      <div className="contents" onClickCapture={keepBeforeClose}>
        {leading}
      </div>
    );

  const [backOpen, setBackOpen] = useState(false);
  // H5-5: `/add?draft=…&back=1` (To finish's `Back label`) opens the
  // back-label camera once, when the reopened draft's form first shows.
  const openBackLabel = useOpenBackLabel();
  const backAsked = useRef(false);
  const atForm = state.matches("form") && stripAsk === null;
  useEffect(() => {
    if (
      !opensBackLabel({
        asked: openBackLabel,
        opened: backAsked.current,
        atForm,
        labelSent: context.labelSent === true,
        hasBackLabel: context.backLabelFileId !== undefined,
      })
    )
      return;
    backAsked.current = true;
    setBackOpen(true);
  }, [openBackLabel, atForm, context.labelSent, context.backLabelFileId]);
  // `Which one?` over a reopened draft: whether its close was an answer.
  const answered = useRef(false);
  const inCellar = isNotNil(context.cellarId);
  const typeLabel = itemTypeLabel(itemType);
  // Not over a cellar that isn't theirs to add to: it would read "the
  // catalog" for a bottle that goes there.
  const canPick = cellars !== undefined && cellars.length > 0;
  const showCellarPicker =
    canPick &&
    (context.cellarId === undefined ||
      cellars.some((cellar) => cellar.id === context.cellarId));

  const stages: ShowcaseStage[] =
    context.frontLabel === undefined
      ? []
      : [
          {
            label: uploading ? "Saving the photo" : "Photo saved",
            state: uploading ? "active" : "done",
          },
          {
            label: "Reading the label",
            state:
              state.value === "upload"
                ? "pending"
                : includes(state.value, ["analyze", "retryAnalyze"])
                  ? "active"
                  : "done",
          },
          {
            label: "Looking for it in your catalog",
            state: state.value === "matching" ? "active" : "pending",
          },
        ];

  const menuOutcome = context.extractionError?.kind === "looks-like-menu";

  // A draft resumed after a full reload has lost its capture; the session's
  // label file is its photo now (X06).
  const [{ data: storedPhoto }] = useQuery({
    query: CaptureFileUrlQuery,
    variables: { id: context.frontLabelFileId ?? "" },
    pause:
      context.frontLabel !== undefined ||
      context.frontLabelFileId === undefined,
  });
  const storedPhotoUrl = (() => {
    const file = unwrapResult(storedPhoto?.file, "File");
    return file.ok ? file.data.url : undefined;
  })();
  const labelPhoto = context.frontLabel ?? storedPhotoUrl;
  const displayPhoto =
    context.displayImageDataUrl ??
    (context.displayImageFileId !== undefined &&
    context.displayImageFileId === context.frontLabelFileId
      ? storedPhotoUrl
      : undefined);
  /** What this run shows, for its Check in. Its photo may be a stored one. */
  const shown = {
    id: context.itemOnboardingId,
    ...(context.shot === undefined ? {} : { shot: context.shot }),
    ...(context.resumed ? { later: true } : {}),
    ...(displayPhoto === undefined ? {} : { photo: displayPhoto }),
    ...(context.frontLabelFileId === undefined
      ? {}
      : { fileId: context.frontLabelFileId }),
    ...(isNotNil(context.cellarId)
      ? { cellarId: context.cellarId, cellarName }
      : {}),
    ...(context.sessionOpen || context.resumed || context.labelSent
      ? {}
      : { noDraft: true }),
  };

  // X05/X06: the read said "menu" — Menu mode, with the same photo.
  const scanAsMenu = () => {
    const photo = context.frontLabel?.startsWith("data:")
      ? context.frontLabel
      : undefined;
    if (onScanAsMenu !== undefined) {
      onScanAsMenu(photo);
      return;
    }
    navigate.push(
      photo === undefined
        ? "/add?mode=menu"
        : captureHrefWithPhoto("menu", photoHandoff.put(photo)),
    );
  };

  // Capture-Camera 01: the title says where the bottle goes, and is the
  // "Add to" picker itself when the person may choose.
  const goesTo =
    state.value === "unopened" ? (
      "Draft"
    ) : state.value === "addFailed" && canPick ? (
      // The cellar is picked beside Try again.
      `Add a ${typeWords(itemType).container}`
    ) : showCellarPicker ? (
      <CellarPicker
        cellars={cellars ?? []}
        value={context.cellarId ?? null}
        onValueChange={pickCellar}
        leaveWarning={
          state.matches("form")
            ? "What you've typed isn't saved. Finish later keeps it in To finish."
            : undefined
        }
      />
    ) : cellarName !== undefined ? (
      `Add to ${cellarName}`
    ) : !kindKnown ? (
      "Draft"
    ) : chooseType ? (
      `Add a ${typeWords(itemType).container}`
    ) : (
      `Add ${typeLabel.toLowerCase()}`
    );
  // HOM-52, L3: ＋ pressed at a place says so under where the bottle goes.
  const title =
    contextPlace === undefined ? (
      goesTo
    ) : (
      <span className="flex min-w-0 flex-col items-center pb-1">
        {typeof goesTo === "string" ? (
          <span className="t-head max-w-full truncate text-ink">{goesTo}</span>
        ) : (
          goesTo
        )}
        <span className="t-cap max-w-full truncate text-ink-2">
          At {contextPlace.name}
        </span>
      </span>
    );
  const framing = state.value === "wizard";
  // CAPTURE-45: the surface around is dark for the camera's picture; past the
  // camera it takes the page's theme, except while a shot taken here is read
  // (the camera is back in a moment, and the page must not flash light).
  useNoFeedPage(!framing && (atForm || !shotFromCamera || context.resumed));

  return (
    <div className="flex flex-col gap-4">
      {framing ? (
        // Capture-Camera § Theme: dark while the camera has a picture, the
        // page's theme on a no-feed page, header and dock with it (H5-9).
        <CaptureScope className="-mx-4">
          <CaptureHeader leading={closing} title={title} />
          <div className="relative flex w-full flex-col gap-3">
            {/* CAPTURE-30: over the picture, so the shutter keeps its place.
                The desktop dialog (no Close of ours) leaves it to the shell. */}
            {leading !== undefined && (
              <OfflineStrip
                placed
                className="pointer-events-none absolute inset-x-3 top-3 z-20"
              />
            )}
            {carried !== undefined ? (
              <>
                <CapturePhotoPreview
                  photo={carried}
                  alt="Your label, as snapped"
                  onRetake={() => setCarried(undefined)}
                >
                  <Button
                    onClick={() =>
                      handleOnComplete({
                        frontLabelDataUrl: carried,
                        ...(initialPhotoTakenAt === undefined
                          ? {}
                          : { photoTakenAt: initialPhotoTakenAt }),
                      })
                    }
                  >
                    <Scan aria-hidden />
                    Read this label
                  </Button>
                </CapturePhotoPreview>
                <div className="px-2 pb-4">{modeRow}</div>
              </>
            ) : (
              <OnboardingWizard
                onComplete={handleOnComplete}
                itemType={itemType}
                inCellar={inCellar}
                belowCamera={modeRow}
                tray={trayButton}
                strip={strip}
                readingOff={
                  isOffered(capabilities, "labelRead")
                    ? undefined
                    : "Label reading isn’t set up"
                }
                barcodeInHand={barcodeInHand}
              />
            )}
          </div>
        </CaptureScope>
      ) : (
        <>
          <CaptureHeader leading={closing} title={title} />
          {leading !== undefined && <OfflineStrip placed />}
        </>
      )}

      {reading && (
        <div className="flex w-full max-w-[600px] flex-col gap-3">
          {labelPhoto !== undefined && (
            <div className="flex items-center gap-3">
              {/* The photo stays in view from the shutter on: the read is
                  about *this* picture (design §5 moment 2, before its
                  dissolve). */}
              {/* biome-ignore lint/performance/noImgElement: the local capture (data URL), or its stored file's presigned URL. */}
              <img
                src={labelPhoto}
                alt="Your label, as snapped"
                className="h-16 w-12 shrink-0 rounded-md object-cover"
              />
              {kindKnown && <TypeChip type={itemType} />}
            </div>
          )}
          <AnimationShowcase
            // A draft being opened has a kind, or is about to say it.
            {...(resumeId === undefined
              ? {}
              : { itemType: kindKnown ? itemType : null })}
            statusText={
              context.frontLabel === undefined
                ? "Opening the form…"
                : state.value === "upload"
                  ? "Saving the photo…"
                  : state.value === "matching"
                    ? "Looking it up…"
                    : "Reading the label…"
            }
            stages={stages}
          >
            {slow && includes(state.value, ["analyze", "retryAnalyze"]) && (
              <div className="flex flex-col items-center gap-2 text-center">
                <p className="t-cap text-ink-2">
                  Still reading — a label can take up to a minute. You
                  don&rsquo;t have to wait here.
                </p>
                <Button variant="secondary" onClick={keepGoingInBackground}>
                  Keep going in the background
                </Button>
              </div>
            )}
          </AnimationShowcase>
        </div>
      )}

      {state.value === "unopened" && context.closedDraft !== undefined && (
        <ClosedDraftState
          closed={context.closedDraft}
          cellars={cellars}
          cellarId={context.cellarId}
          onReopened={onReread}
        />
      )}

      {state.value === "unopened" && context.closedDraft === undefined && (
        <ErrorState
          title="Couldn’t open this draft"
          reason="Check your connection. If it was finished or deleted somewhere else, it won’t open."
          action={
            <Button variant="outline" onClick={() => send({ type: "RETRY" })}>
              Try again
            </Button>
          }
        />
      )}

      {includes(state.value, ["addItemToCellar", "uploadImage"]) && (
        <AnimationShowcase
          itemType={itemType}
          statusText={`Adding your ${typeWords(itemType).container}…`}
        />
      )}

      {state.value === "addFailed" && (
        <div className="w-full sm:w-1/2">
          <Alert variant="destructive">
            <ErrorIcon aria-hidden />
            <AlertDescription className="gap-2">
              <p>{context.error}</p>
              {canPick && (
                <WhereTo
                  cellars={cellars.filter(
                    ({ id }) => id !== context.addRefusedBy,
                  )}
                  value={context.noCellar ? null : context.cellarId}
                  onValueChange={(cellarId) => {
                    onPickCellar(cellarId);
                    send({ type: "SET_CELLAR", cellarId, chosen: true });
                    if (asButtons(cellars, context.addRefusedBy))
                      send({ type: "RETRY" });
                  }}
                />
              )}
              <Button onClick={() => send({ type: "RETRY" })}>Try again</Button>
            </AlertDescription>
          </Alert>
        </div>
      )}

      {state.value === "quickReview" && isNotNil(catalogMatch) && (
        // PLC-78 (Capture-Place `quick-add`): the hit as a sheet, named in
        // the catalogue's words — not the label read's, nor raw enum codes.
        <QuickAddSheet
          words={quickAddWords({
            ...(inCellar ? { cellarName: cellarName ?? "your cellar" } : {}),
            vintage: catalogMatch.item.vintage,
            style: catalogMatch.item.subtitle,
            maker: catalogMatch.brandName,
          })}
          name={catalogMatch.item.name}
          itemType={itemType}
          photo={displayPhoto}
          inCellar={inCellar}
          quantity={context.quantity}
          onQuantity={(quantity) => send({ type: "SET_QUANTITY", quantity })}
          onConfirm={() => void handleQuickAddConfirm()}
          onNotThis={handleQuickAddEdit}
          {...(onCheckIn === undefined
            ? {}
            : {
                onCheckIn: () => {
                  const drink = matched();
                  if (drink !== null) onCheckIn({ ...drink, ...shown });
                },
              })}
        />
      )}

      {state.matches("form") && stripAsk === null && (
        <div data-slot="draft-card" className="flex flex-col gap-4">
          <div className="flex max-w-[600px] items-center gap-3">
            {labelPhoto !== undefined && (
              // biome-ignore lint/performance/noImgElement: the local capture (data URL), or its stored file's presigned URL.
              <img
                src={labelPhoto}
                alt="Your label, as snapped"
                className="h-20 w-15 shrink-0 rounded-md object-cover"
              />
            )}
            {chooseType && typedDraft(context) ? (
              // F-4: "Type it" read nothing, so the kind is the person's
              // to say here, as the type row says it before a shot.
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {context.resumed && <p className="t-micro text-ink-3">Draft</p>}
                <TypePicker
                  value={itemType}
                  onValueChange={(next) =>
                    send({ type: "SET_TYPE", itemType: next })
                  }
                />
              </div>
            ) : (
              <div className="flex min-w-0 flex-col gap-1">
                <p className="t-micro text-ink-3">Draft</p>
                <TypeChip type={itemType} />
              </div>
            )}
          </div>
          {isNotNil(context.error) && (
            <Alert className="max-w-[600px]">
              <Warning aria-hidden />
              <AlertDescription className="text-ink">
                <p>{context.error}</p>
              </AlertDescription>
            </Alert>
          )}
          {refusedCellar !== undefined && context.cellarId === undefined && (
            <Alert className="max-w-[600px]">
              <Warning aria-hidden />
              <AlertDescription className="text-ink">
                <p>
                  You can&rsquo;t add to {refusedCellar}. Pick another cellar at
                  the top.
                </p>
              </AlertDescription>
            </Alert>
          )}
          {context.labelSent && isNotNil(context.extractionError) && (
            <div className="flex max-w-[600px] flex-col gap-2">
              <AiStatus outcome={context.extractionError} />
              {menuOutcome && (
                // X05: the label read said "menu" — at zero extra calls; X06:
                // Menu mode takes the same photo, no second shot.
                <div className="flex flex-wrap gap-2">
                  <Button onClick={scanAsMenu}>
                    <Scan aria-hidden />
                    Scan it as a menu
                  </Button>
                  <Button variant="ghost" onClick={() => onRestart()}>
                    Retake
                  </Button>
                </div>
              )}
            </div>
          )}
          {isNotNil(context.catalogMatch) ? (
            <CatalogMatchPrompt
              match={context.catalogMatch}
              inCellar={inCellar}
              adds={addCountWords(itemType, context.quantity)}
              disabled={checking}
              onUse={() => void addLookAlike({ type: "USE_MATCH" })}
              onDismiss={() => send({ type: "DISMISS_MATCH" })}
            />
          ) : (
            context.imageMatches.length > 0 && (
              <div className="flex max-w-[600px] flex-col gap-2">
                <MatchList
                  label="Looks like"
                  matches={context.imageMatches}
                  inCellar={inCellar}
                  quantity={context.quantity}
                  disabled={checking}
                  onChoose={(item) =>
                    void addLookAlike({ type: "USE_IMAGE_MATCH", item })
                  }
                />
                <Button
                  variant="ghost"
                  className="self-start"
                  onClick={() => send({ type: "DISMISS_IMAGE_MATCHES" })}
                >
                  None of these — it&rsquo;s new
                </Button>
              </div>
            )
          )}
          {context.labelSent && context.backLabelFileId === undefined && (
            <div className="flex max-w-[600px] flex-col gap-2">
              {state.matches({ form: "rereading" }) ? (
                <p
                  role="status"
                  className="flex items-center gap-2 t-cap text-ai"
                >
                  <Spinner aria-hidden className="size-4" />
                  Reading the back label…
                </p>
              ) : (
                <Button
                  variant="secondary"
                  className="self-start"
                  onClick={() => setBackOpen(true)}
                >
                  <Camera aria-hidden />
                  Add back label
                </Button>
              )}
            </div>
          )}
          {context.rereadError !== undefined && (
            <div className="max-w-[600px]">
              {typeof context.rereadError === "string" ? (
                <Alert>
                  <Warning aria-hidden />
                  <AlertDescription className="text-ink">
                    <p>{context.rereadError}</p>
                  </AlertDescription>
                </Alert>
              ) : (
                <AiStatus
                  outcome={{
                    ...context.rereadError,
                    title: "The back label wasn't read",
                  }}
                />
              )}
            </div>
          )}
          <OnboardingItemForm
            type={itemType}
            sessionItemType={context.sessionItemType}
            {...(chooseType && typedDraft(context)
              ? {
                  onKind: (next: ApiItemType) =>
                    send({ type: "SET_TYPE", itemType: next }),
                }
              : {})}
            onAdding={(now) => {
              adding.current = now;
            }}
            halfTypedRef={halfTyped}
            itemOnboardingId={context.itemOnboardingId}
            openSession={openSession}
            keptAs={
              context.resumed || context.labelSent
                ? context.itemOnboardingId
                : ["new", scanned?.text].filter(isNotNil).join(":")
            }
            want={want}
            defaultValues={context.defaults ?? emptyDefaults()}
            refill={context.refill}
            sessionBarcode={scanned?.text}
            onCreated={(itemId, name, filed) => {
              noteChosen();
              send({
                type: "CREATED",
                name,
                ...(itemId === undefined ? {} : { itemId }),
                ...(filed === undefined ? {} : { filed }),
              });
            }}
            onClosed={(closed) => send({ type: "CLOSED", closed })}
            {...(showCellarPicker
              ? { onCellarRefused: () => send({ type: "REFUSE_CELLAR" }) }
              : {})}
            cellarId={context.cellarId ?? null}
            noCellar={context.noCellar}
            cellarPicked={cellarPicked}
            onKeptCellar={(cellarId) => {
              if (
                showCellarPicker &&
                (cellarId === null ||
                  cellars?.some(({ id }) => id === cellarId) === true)
              ) {
                pickCellar(cellarId);
              }
            }}
            quantity={context.quantity}
            resumed={context.resumed}
            onQuantity={(quantity) => send({ type: "SET_QUANTITY", quantity })}
            onSavedForLater={finishedLater}
            checkInLeads={waitsHere}
            {...(onCheckIn === undefined
              ? {}
              : {
                  onCheckIn: ({ values, brandName, details }) =>
                    onCheckIn({
                      ...shown,
                      noDraft: false,
                      status: "new",
                      name: values.name.trim(),
                      itemType,
                      defaults: {
                        ...(context.defaults ?? emptyDefaults()),
                        values,
                        brandName,
                      },
                      details,
                      ...inHand(),
                      ...(brandName.trim() === ""
                        ? {}
                        : { maker: brandName.trim() }),
                      ...(waitsHere
                        ? { checkInLeads: true, waited: true }
                        : {}),
                    }),
                })}
            declinedMatch={
              context.declinedMatch === undefined
                ? undefined
                : {
                    name: context.declinedMatch.item.name,
                    brandName: context.declinedMatch.brandName,
                    summary: catalogMatchSummary(context.declinedMatch),
                  }
            }
            onUseDeclined={() =>
              void addLookAlike({ type: "USE_DECLINED_MATCH" }, true)
            }
            {...(onCheckIn === undefined
              ? {}
              : {
                  onCheckInTypedMatch: (match) =>
                    onCheckIn({
                      ...shown,
                      // What was typed may have become a draft since.
                      noDraft:
                        shown.noDraft === true &&
                        goingOn.current === null &&
                        startedHere.current !== context.itemOnboardingId,
                      status: "answer",
                      name: match.item.name,
                      itemType: match.type,
                      item: { id: match.item.itemId, type: match.type },
                      meta: matchMeta({ ...match, exact: true }),
                      ...inHand(),
                      ...(waitsHere ? { waited: true } : {}),
                    }),
                })}
            onUseTypedMatch={(item) =>
              void addLookAlike({ type: "USE_IMAGE_MATCH", item }, true)
            }
            {...(resumeId === undefined
              ? {
                  onGoOn: (onboardingId: string | null) => {
                    if (onboardingId === null) {
                      goingOn.current = null;
                      send({ type: "START_FRESH" });
                      return;
                    }
                    goingOn.current = { id: onboardingId, known: false };
                    send({ type: "GO_ON_AS", onboardingId });
                    void look.current(true);
                  },
                  onSaving: () => {
                    goingOn.current ??= {
                      id: context.itemOnboardingId,
                      known: true,
                    };
                  },
                }
              : {})}
            lookAgain={() => look.current(false)}
            checking={checking}
            inCellar={inCellar}
            declinedItemIds={context.declinedItemIds}
          />
          <BottomSheet
            open={backOpen}
            onOpenChange={setBackOpen}
            title="Back label"
            description="It's read together with the front, into the fields you haven't filled."
          >
            <div className="pb-2">
              {backOpen && (
                <CaptureCamera
                  shutterLabel="Take a photo of the back label"
                  onCapture={(image) => {
                    setBackOpen(false);
                    send({ type: "BACK_LABEL", image });
                  }}
                />
              )}
            </div>
          </BottomSheet>
        </div>
      )}

      {state.value === "asked" && (!shotFromCamera || context.resumed) && (
        // H5-3: a `Which one?` draft reopened here (from To finish) asks
        // over the page; Finish later leaves it waiting in To finish.
        <WhichOneSheet
          open
          onOpenChange={(open) => {
            if (!open && !answered.current) landOn(navigate, TO_FINISH_HREF);
          }}
          onboardingId={context.itemOnboardingId}
          cellarId={context.cellarId ?? null}
          cellarName={cellarName}
          // R-1: not when no cellar is the answer already given.
          {...(want || pickedCellarId === null || context.noCellar
            ? {}
            : { cellars })}
          photo={labelPhoto}
          read={{
            itemType,
            maker: context.defaults?.brandName.trim() || undefined,
            name: context.defaults?.values.name.trim() || undefined,
          }}
          {...(onCheckIn === undefined
            ? {}
            : {
                onCheckIn: (row) =>
                  onCheckIn({ ...shown, status: "answer", ...knownAs(row) }),
              })}
          onAdded={(filed, into) => {
            answered.current = true;
            const href = finishedHref({
              type: filed.item.type,
              itemId: filed.item.id,
              cellarId: into ?? undefined,
              cellarItemId: filed.cellarItemId,
            });
            const bottle = filedBottleOf({
              ...context,
              cellarId: into,
              cellarItemId: filed.cellarItemId,
              cellarItemIds: filed.cellarItemIds,
              batchId: filed.batchId,
              ...pickedAs(filed.item),
            });
            const { name } = filed.item;
            notify(
              addedWords(name, into !== null, {
                itemType: filed.item.type,
                quantity: filed.count,
              }),
              bottle === undefined || onUndoFiled === undefined
                ? {}
                : { undo: () => onUndoFiled({ name, href, bottle }) },
            );
            landOn(navigate, href);
          }}
          onNoneOfThese={() => {
            answered.current = true;
            send({ type: "NONE_OF_THESE" });
          }}
        />
      )}

      <SuccessSheet
        open={
          (state.value === "finalPrompt" || state.value === "leaving") &&
          !shotFromCamera
        }
        itemType={itemType}
        itemName={context.itemName}
        cellarName={inCellar ? (cellarName ?? "your cellar") : undefined}
        // Only a drink made here is new to the catalog.
        known={context.filedMatch !== undefined}
        owned={owned}
        added={madeIt ?? context.filedCount}
        // An add that had landed before keeps its own number.
        asked={madeIt ?? context.quantity}
        {...(context.batchId === undefined
          ? {}
          : {
              onMakeIt: (count: number) =>
                makeIt(context.batchId ?? "", count, (inNow) => {
                  if (inNow === null) return;
                  setMadeIt(inNow);
                  refresh();
                }),
            })}
        alreadyIn={context.alreadyIn}
        photo={displayPhoto}
        imageError={context.imageError}
        onSnapAnother={() => send({ type: "SNAP_ANOTHER" })}
        onUndo={
          onUndoFiled !== undefined && filedBottleOf(context) !== undefined
            ? () => {
                // One add, one bottle: a second tap goes on from the first.
                const filed = filedBottleOf(context, chosen.current);
                filedHere.current ??=
                  madeIt === null || filed == null || filed.cellarId === null
                    ? filed
                    : { ...filed, madeIt };
                const bottle = filedHere.current;
                // F-212: only a fresh capture goes back to the camera; a
                // resumed draft stays on this sheet until Undo lands it on
                // To finish (and stays here if the bottle stayed in).
                if (
                  bottle === undefined ||
                  undoLanding(bottle).to === "camera"
                ) {
                  send({ type: "SNAP_ANOTHER" });
                }
                // The next visit starts clean, not on this sheet.
                else kept.current = true;
                onUndoFiled({
                  name: context.itemName ?? itemTypeLabel(itemType),
                  href: "",
                  bottle,
                });
              }
            : undefined
        }
        onDone={() => {
          if (state.value === "finalPrompt") send({ type: "DONE" });
        }}
      />
    </div>
  );
};
