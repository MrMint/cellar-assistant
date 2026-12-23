import type { Client } from "urql";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { Barcode } from "@/constants";
import type { AiOutcome } from "@/lib/ai/outcome";
import type { DraftMeta } from "@/lib/capture/draft-store";
import type { OnboardingDefaults } from "../adapter";
import type { LeftReads } from "../keep-left-read";

/**
 * `82450ad1:…/OnboardingWizard/actors/types.ts`, over the new API. Two
 * changes run through every input: `urqlClient` is still the client, but no
 * `userId` goes anywhere (the API reads the viewer from the session), and every
 * image is a data URL only until an actor turns it into a `File` for the
 * presigned upload (`lib/items/data-url.ts`).
 */

export type SearchByBarcodeInput = {
  barcode?: Barcode;
  urqlClient: Client;
};

/**
 * G32: the front label, already uploaded at the shutter, and the type being
 * added. The search reads the label's own file (X06: one upload, not a
 * second `image-search` copy of the same bytes).
 */
export type SearchByImageInput = {
  imageFileId?: string;
  urqlClient: Client;
  itemType?: ApiItemType;
};

export type InsertCellarItemInput = {
  urqlClient: Client;
  itemId: string;
  itemType: ApiItemType;
  cellarId: string;
  /** R-32: the draft the bottles are filed from, which names them. */
  draftId: string;
  /** How many. */
  quantity: number;
  /** A catalogue item's bottles, not one the draft's own confirm made. */
  isMatch?: boolean;
  displayImage?: string;
  /**
   * The display photo, already uploaded (the front label, N21): attached as
   * it is rather than uploaded again. Wins over `displayImage`.
   */
  displayImageFileId?: string;
  /** R-461: the add once it is on its way, for a page left meanwhile. */
  onAdding?: (adding: Promise<InsertCellarItemResult>) => void;
};

export type InsertCellarItemResult = {
  /** The new bottles' ids; empty when they couldn't be read. */
  cellarItemIds: readonly string[];
  /** Q1: the batch they went in as. */
  batchId?: string;
  /** How many there are, as the server says. */
  count: number;
  /** YA-3: how many of them an earlier add had put in before this one. */
  alreadyIn?: number;
};

export type UploadFilesInput = {
  urqlClient: Client;
  frontLabel?: string;
  backLabel?: string;
  /** R-452: hears of the upload, so leaving the page can see it through. */
  onSending?: (sending: Promise<UploadFilesResult>) => void;
};

export type UploadFilesResult = {
  frontLabelFileId?: string;
  backLabelFileId?: string;
};

/** C11: where and when a label was shot, kept with its draft. */
export type ShotFacts = {
  /** The place ＋ names: its page's, or one the person is surely at. */
  place?: { readonly id: string; readonly name: string };
  /** ISO. Absent for a photo picked from the library: not known. */
  photoTakenAt?: string;
};

export type FetchDefaultsInput = {
  urqlClient: Client;
  itemType: ApiItemType;
  /** Minted once per wizard, so a retry reuses the session (§8.4). */
  itemOnboardingId: string;
  barcode?: Barcode;
  frontLabelFileId?: string;
  backLabelFileId?: string;
  /** H-43: the cellar it is going into, stored with the session. */
  cellarId?: string;
  /** VN-4: "Don't add to a cellar", picked before the shot. */
  noCellar?: boolean;
  /**
   * F-6 (FR-3): the photo router's kind for this front label, or null when
   * it asked and was unsure; absent when no router saw the photo. Sent as
   * `routedItemType`, so the read does not ask (and charge) the type
   * question a second time.
   */
  routedItemType?: ApiItemType | null;
  shot?: ShotFacts;
  /**
   * X05: track the read in `captureDrafts` under the session id, so it
   * survives leaving the page ("Keep going in the background") and a return
   * adopts it instead of asking again.
   */
  draft?: DraftMeta;
  /**
   * F-59: the session is a saved draft being finished, so what the person
   * typed (`draftFields`) and the cellar it was aimed at are read back too.
   */
  resumed?: boolean;
  /** LB36: a page that goes meanwhile leaves the read on To finish. */
  leftReads?: LeftReads;
  /**
   * VM-1: `itemType` was said (`?type=`, or `What is it?`'s answer), so it is
   * the kind of a draft that has none of its own. Else it is only a guess.
   */
  kindGiven?: boolean;
};

/** X05/N21: the optional back label, read with the front under a new session. */
export type RereadLabelsInput = {
  urqlClient: Client;
  itemType: ApiItemType;
  barcode?: Barcode;
  /** The front label already uploaded at the shutter, if it was. */
  frontLabelFileId?: string;
  /** The back-label capture, as a data URL. */
  backLabel: string;
  /** H-43: the re-read is a new session, so it is told the cellar too. */
  cellarId?: string;
  noCellar?: boolean;
  /** The draft the form holds, and when it was read, if it was. */
  heldId: string;
  readAt?: string;
  shot?: ShotFacts;
};

export type RereadLabelsResult = DefaultValuesResult & {
  backLabelFileId?: string;
};

/** N19: the read label, looked up in the catalogue. */
export type SearchCatalogInput = {
  urqlClient: Client;
  itemType: ApiItemType;
  defaults: OnboardingDefaults;
  /** Items the person already declined (the barcode chooser's "Create New"). */
  excludeItemIds: readonly string[];
};

export type ClosedDraft = {
  how: "finished" | "deleted";
  onboardingId: string;
};

export interface DefaultValuesResult {
  defaults: OnboardingDefaults;
  itemOnboardingId: string;
  confidence: number;
  /**
   * Why nothing was read — no label, a photograph that is not one, no
   * provider, a spent allowance — as `aiOutcome`'s words (N07), never the
   * server's message. Not fatal: the session row exists and confirm works,
   * which is what makes typing it in by hand a real path.
   */
  extractionError?: AiOutcome;
  /**
   * Whether a label photograph reached the read — from the session itself
   * when it answered (so a resumed draft knows), else from what was sent.
   */
  labelSent?: boolean;
  /** The label read found something. */
  wasRead?: boolean;
  /**
   * The front label's file, as the session stored it. A draft resumed after
   * a full reload has lost the capture itself; this is how it gets its photo
   * back (X06), and what its bottle's display image is attached from.
   */
  frontLabelFileId?: string;
  /** F-59: the cellar a resumed draft was saved against, when it has one. */
  draftCellarId?: string;
  /** VH-11: the resumed draft was told "Don't add to a cellar". */
  noCellar?: boolean;
  /** R-95: when the resumed draft last changed, as it was read. */
  readAt?: string;
  /** LB51: the drinks turned down for the resumed draft. */
  refusedItemIds?: readonly string[];
  /** R-306: the session as a new read of it answered: `savedAs`, and when. */
  answered?: { saved: string; updatedAt: string };
  /** Where and when a resumed draft's photo was taken, as it was saved. */
  shot?: ShotFacts;
  /** H-77: how many bottles a resumed draft lands as, 1 to 99. */
  quantity?: number;
  /**
   * F-227: the kind the label was read as when the read moved it off the
   * picked one (F-77's `detectedItemType`): the wizard goes on as this kind,
   * in the session `itemOnboardingId` names. Absent: the picked kind stands.
   */
  itemType?: ApiItemType;
  /**
   * H-62: the server refused the cellar this was aimed at (it is not one the
   * viewer may add to). It was read with no cellar instead, so the person
   * picks another; the photo is not at fault.
   */
  cellarRefused?: boolean;
  /** The kind the server's session holds, when it is not `itemType`'s. */
  sessionItemType?: ApiItemType;
  /**
   * MC-whichone: how many catalogue look-alikes the session holds
   * (`ItemOnboarding.candidates`). Two or more is `Which one?`; the sheet
   * itself reads the list, by the server's order, with no threshold here.
   */
  candidateCount?: number;
  /**
   * The read found words on a label but named no kind of drink
   * (`detectedItemType` null): `What is it?` (ADD-43).
   */
  unknownKind?: boolean;
  /** The session's `reopenCount` as the read returned it (H5-202). */
  reopenCount?: number;
  /**
   * R-32: the saved draft was finished or deleted already, here or on another
   * device: it has no form to show.
   */
  closed?: ClosedDraft;
  /**
   * Decisions G: the first look-alike, in the duplicate check's order, with
   * how likely it is the same item. With one at p ≥ 0.9 that is not an exact
   * match, the camera asks `Is this it?`.
   */
  topCandidate?: TopCandidate;
  /**
   * FR-2 (CC-4): the duplicate check answered for this read, so
   * `topCandidate.confidence` is its probability of being the same item.
   */
  duplicateChecked?: boolean;
}

export type UploadItemImageInput = {
  urqlClient: Client;
  itemId: string;
  itemType: ApiItemType;
  displayImage?: string;
  /** As on {@link InsertCellarItemInput}. */
  displayImageFileId?: string;
};

export type UploadItemImageResult = {
  imageId?: string;
};

/** The session `analyze` opened, closed because an existing item was filed. */
export type CloseOnboardingInput = {
  urqlClient: Client;
  itemOnboardingId: string;
  /**
   * H5-202 (H5C-be-mig-1): the session's `reopenCount` when this page
   * decided to close it: 0 for a session the wizard started, the draft's
   * own count when it was resumed. A session reopened since is left open.
   */
  expectedReopenCount?: number;
};

/**
 * The first look-alike: its name, how likely it is the same item, and its
 * year when it has one (F-8: a read of another year asks `Is this it?`).
 */
export type TopCandidate = { name: string; confidence: number; year?: string };
