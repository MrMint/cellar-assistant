import type { Client } from "urql";
import { readsSoon } from "@/components/capture/which-one/read-soon";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { ItemFormValues } from "@/components/item/ItemForm";
import { announceSave } from "@/components/pwa/install-prompt";
import {
  ConfirmItemOnboardingMutation,
  EnsureBarcodeMutation,
  ItemSummaryQuery,
  LinkBarcodeItemMutation,
} from "@/lib/api/items";
import { SIGNED_OUT_MESSAGE, unwrapResult } from "@/lib/api/result";
import { barcodeProblem, normalizeBarcode } from "@/lib/items/barcode";
import { confirmInputFrom } from "../adapter";
import {
  AddConflict,
  DraftClosedError,
  requireNoneIn,
  throwIfClosed,
  whyRefused,
} from "../draft-bottles";

/**
 * How long to wait for the confirmed item to become readable, and how often to
 * ask. `confirmItemOnboarding` names ids for rows the outbox has not written
 * yet (§8.5); locally the row lands in about two seconds, and thirty covers a
 * retried outbox row or two.
 */
const POLL_INTERVAL_MS = 1500;
const POLL_TIMEOUT_MS = 30_000;

export type CreateOnboardedItemInput = {
  urqlClient: Client;
  type: ApiItemType;
  onboardingId: string;
  values: ItemFormValues;
  brandName: string;
  /** What the form's Barcode field holds when it is submitted. */
  barcode: string;
  /** The code the session was opened with (scanned), if any. */
  sessionBarcode?: string;
  /** DECISIONS 34: the guessed fields the person touched (server names). */
  confirmedFields?: readonly string[];
  /**
   * H-77: kept on the session, so the draft Undo brings back has the count
   * it was added with. The bottles themselves are filed by the next step.
   */
  quantity?: number;
  /** VH-11: "Don't add to a cellar", chosen. Kept on the draft for its Undo. */
  noCellar?: boolean;
  /**
   * VE-9: this form's own finish. `ours` turns true once a confirm sent here
   * went through or lost its answer, so a retry that finds the draft finished
   * is this form's own; found finished without that, somebody else did it.
   */
  finish?: { ours: boolean };
};

const BARCODE_NOT_SAVED =
  "The bottle was added, but its barcode wasn't. Clear the barcode and tap Add again.";

/**
 * Why the confirm was refused, in words for the person (L9): never the
 * server's message, which names columns. The session is always their own, so
 * one that is not found most likely means they are no longer signed in.
 */
const refusalWords = (code: string): string => {
  switch (code) {
    case "NOT_FOUND":
      return "You may be signed out. Sign in again; what you typed is still here.";
    case "VALIDATION":
      return "Some details can't be saved as they are. Check them and try again.";
    case "FORBIDDEN":
      return "You can't add to that cellar. Pick another one.";
    case "CONFLICT":
      return "This draft was already finished or discarded. Start a new one.";
    case "TRANSPORT":
      return "Couldn't reach the server. Try again when you're online.";
    default:
      return "That didn't go through. Try again in a moment.";
  }
};

/**
 * Until the confirmed item can be read: a bottle or a photo of it is refused
 * before then. Throws in words when it takes too long.
 */
export const waitForItem = async (
  urqlClient: Client,
  itemId: string,
  type: ApiItemType,
): Promise<void> => {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  for (;;) {
    const found = unwrapResult(
      (
        await urqlClient
          .query(
            ItemSummaryQuery,
            { itemId, type },
            { requestPolicy: "network-only" },
          )
          .toPromise()
      ).data?.item,
      "QueryItemSuccess",
    );
    if (found.ok) return;
    if (Date.now() >= deadline) {
      throw new Error(
        "Saved, but the item is still being written. Press Add again in a moment — it will pick up where it left off.",
      );
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
};

/**
 * The old `{T}Form` create path (`insert_{type}s_one`, barcode `on_conflict`,
 * then `ensureAndLinkBrand` in the background) as the new API does it:
 *
 * 1. `confirmItemOnboarding` — the item, its brand (`brandName`, resolved
 *    find-or-create server-side) and, for a scanned code, its barcode. Safe to
 *    re-send: the ids are derived from the onboarding id.
 * 2. Poll `item(type:, id:)` until the outbox has written the row — the next
 *    step (`addItemToCellar`, `attachItemImage`) needs it to exist, and a
 *    redirect straight to it lands on "not found" half the time.
 * 3. A code typed into the Barcode field that is not the scanned one goes
 *    through `ensureBarcode` + `linkBarcodeItem` with no type (X11) — after
 *    the poll, because `linkItem` authorises against the item's creator.
 *
 * Throws with a message for the form's root error. Every step is idempotent,
 * so submitting again after a failure resumes rather than duplicates.
 */
export const createOnboardedItem = async ({
  urqlClient,
  type,
  onboardingId,
  values,
  brandName,
  barcode,
  sessionBarcode,
  confirmedFields,
  quantity,
  noCellar = false,
  finish = { ours: false },
}: CreateOnboardedItemInput): Promise<string> => {
  const typed = normalizeBarcode(barcode);
  const problem = typed === "" ? null : barcodeProblem(typed);
  if (problem !== null) {
    throw new Error(`${problem} Clear the barcode field to save without one.`);
  }

  if (!finish.ours) await requireNoneIn(readsSoon(urqlClient), onboardingId);

  const confirmed = unwrapResult(
    (
      await urqlClient
        .mutation(ConfirmItemOnboardingMutation, {
          onboardingId,
          input: {
            ...confirmInputFrom(type, values, brandName),
            ...(confirmedFields === undefined
              ? {}
              : { confirmedFields: [...confirmedFields] }),
            ...(quantity === undefined ? {} : { quantity }),
            ...(noCellar ? { noCellar } : {}),
          },
        })
        .toPromise()
    ).data?.confirmItemOnboarding,
    "ConfirmedItemOnboarding",
  );
  if (!confirmed.ok) {
    if (confirmed.error.code === "TRANSPORT") finish.ours = true;
    if (confirmed.error.code === "CONFLICT") {
      await throwIfClosed(urqlClient, onboardingId);
      throw await whyRefused(
        readsSoon(urqlClient),
        onboardingId,
        new AddConflict(refusalWords(confirmed.error.code)),
      );
    }
    throw new Error(
      confirmed.error.reason === "SIGNED_OUT"
        ? SIGNED_OUT_MESSAGE
        : refusalWords(confirmed.error.code),
    );
  }
  const { itemId, alreadyFinished } = confirmed.data;
  if (alreadyFinished && !finish.ours) {
    throw new DraftClosedError({ how: "finished", onboardingId });
  }
  finish.ours = true;

  await waitForItem(urqlClient, itemId, type);

  // The item exists: that is the save the install prompt waits for (N15) —
  // announced here, before the barcode, so a barcode that fails to link
  // (reported below as "the item was saved; the barcode was not") still
  // counts.
  announceSave();

  if (typed !== "" && typed !== normalizeBarcode(sessionBarcode ?? "")) {
    const ensured = unwrapResult(
      (
        await urqlClient
          .mutation(EnsureBarcodeMutation, { code: typed, type: null })
          .toPromise()
      ).data?.ensureBarcode,
      "Barcode",
    );
    if (!ensured.ok) {
      throw new Error(BARCODE_NOT_SAVED);
    }
    const linked = unwrapResult(
      (
        await urqlClient
          .mutation(LinkBarcodeItemMutation, {
            code: typed,
            itemId,
            itemType: type,
          })
          .toPromise()
      ).data?.linkBarcodeItem,
      "LinkedBarcodeItem",
    );
    if (!linked.ok) {
      throw new Error(BARCODE_NOT_SAVED);
    }
  }

  return itemId;
};
