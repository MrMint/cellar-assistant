/**
 * The batch's writes, bound to a urql client: the same calls the phone's
 * camera run makes, one photo at a time, with no wizard around them.
 *
 * - send: `uploadFile` (presigned PUT), then `readDefaults`
 *   (`startItemOnboarding` under a session minted here), tracked in
 *   `captureDrafts` so a read outlives the dialog (X05);
 * - look up: the catalogue search `searchCatalog` runs (N19);
 * - file: `addItemToCellar`, with the label as the bottle's display image;
 * - keep: `saveDraft`, so an ask waits in To finish;
 * - undo: the bottle this run filed comes back out, and the draft an
 *   `Add new` finished goes back to To finish (`undoFinish`).
 */
import type { Client } from "urql";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  closeSettled,
  sendClose,
} from "@/components/common/OnboardingWizard/actors/closeOnboarding";
import { readDefaults } from "@/components/common/OnboardingWizard/actors/fetchDefaults";
import { attachDisplayImage } from "@/components/common/OnboardingWizard/actors/uploadItemImage";
import {
  type CatalogMatch,
  catalogSearchText,
  findCatalogMatch,
} from "@/components/common/OnboardingWizard/catalog-match";
import { saveOnboardingDraft } from "@/components/common/OnboardingWizard/draft-save";
import {
  keepRead,
  type LeftReads,
  OUTLIVES,
  watchPage,
} from "@/components/common/OnboardingWizard/keep-left-read";
import {
  CATALOG_MATCH_LIMIT,
  CATALOG_MATCH_MAX_DISTANCE,
  OnboardingCatalogMatchQuery,
  SaveDraftMutation,
  SettleBottleMutation,
} from "@/components/common/OnboardingWizard/queries";
import {
  SomeStayed,
  type TakeBack,
  type UndoProgress,
  undoFinish,
} from "@/components/common/OnboardingWizard/undo-file";
import {
  itemCardFromFragment,
  primaryBrandName,
} from "@/components/item/ItemCard/adapter";
import { ItemCardFragment } from "@/components/item/ItemCard/fragments";
import { RemoveItemFromCellarMutation } from "@/lib/api/cellars";
import { uploadFile } from "@/lib/api/files";
import { readFragment } from "@/lib/api/graphql";
import {
  AddItemToCellarFromItemMutation,
  ReopenDraftMutation,
} from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { captureDrafts } from "../drafts";
import { takeBackBatch } from "../which-one/add-batch";
import type { CaptureDeps, CaptureOutcome } from "./captures";
import { LostAnswer, type SettleDeps, settleRead } from "./settle";

/**
 * Where a batch draft reopens: the cellar's own add page (`?draft=`), in the
 * kind the read gave it (CAPTURE-9), when it gave one.
 */
export const draftHref = (
  cellarId: string,
  onboardingId: string,
  itemType?: ApiItemType,
): string =>
  `/cellars/${encodeURIComponent(cellarId)}/items/add?draft=${encodeURIComponent(onboardingId)}${itemType === undefined ? "" : `&type=${itemType}`}`;

/** What a browser can always decode, so a failure means it isn't a photo. */
const DECODES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/** CAPTURE-24: a file named or typed as a photo may still not be one. */
const isPhoto = async (file: File): Promise<boolean> => {
  if (file.size === 0) return false;
  if (!DECODES.has(file.type) || typeof createImageBitmap !== "function")
    return true;
  try {
    (await createImageBitmap(file)).close();
    return true;
  } catch {
    return false;
  }
};

export function settleDepsFor(client: Client): SettleDeps {
  return {
    lookUp: async (itemType, defaults) => {
      const text = catalogSearchText({
        name: defaults.values.name,
        brandName: defaults.brandName,
      });
      if (text === null) return null;
      const response = await client
        .query(
          OnboardingCatalogMatchQuery,
          {
            text,
            itemTypes: [itemType],
            first: CATALOG_MATCH_LIMIT,
            limit: CATALOG_MATCH_LIMIT,
            maxDistance: CATALOG_MATCH_MAX_DISTANCE,
          },
          { requestPolicy: "network-only" },
        )
        .toPromise();
      const result = unwrapResult(
        response.data?.itemSearch,
        "ItemSearchConnection",
      );
      if (!result.ok) {
        if (result.error.code === "TRANSPORT") throw new LostAnswer();
        return null;
      }
      return findCatalogMatch({
        type: itemType,
        values: defaults.values,
        brandName: defaults.brandName,
        excludeItemIds: [],
        maxDistance: CATALOG_MATCH_MAX_DISTANCE,
        candidates: result.data.edges.map(({ node }) => {
          const card = readFragment(ItemCardFragment, node.item);
          return {
            item: itemCardFromFragment(node.item),
            type: card.type,
            source: "search" as const,
            distance: node.distance ?? undefined,
            brandName: primaryBrandName(card),
          };
        }),
      });
    },
    addBottle: async ({ cellarId, itemId, itemType, cellarItemId }) => {
      const response = await client
        .mutation(AddItemToCellarFromItemMutation, {
          cellarId,
          input: { cellarItemId, item: { id: itemId, type: itemType } },
        })
        .toPromise();
      const added = unwrapResult(response.data?.addItemToCellar, "CellarItem");
      if (!added.ok) {
        throw added.error.code === "TRANSPORT"
          ? new LostAnswer()
          : new Error(added.error.code);
      }
      return added.data.id;
    },
    close: (onboardingId) => sendClose(client, onboardingId),
    saveDraft: ({ onboardingId, cellarId, itemType, defaults, keepKind }) =>
      saveOnboardingDraft({
        save: (variables) =>
          client.mutation(SaveDraftMutation, variables).toPromise(),
        type: itemType,
        onboardingId,
        cellarId,
        values: defaults.values,
        brandName: defaults.brandName,
        guessed: [],
        touched: new Set(),
        keepKind,
      }),
  };
}

/**
 * R-565 (LB50): `deps` for one read, watched until it is settled. Should the
 * page go meanwhile, the draft is kept, or its bottle goes in: never both.
 */
const watchSettle = (
  client: Client,
  leftReads: LeftReads,
  onboardingId: string,
  deps: SettleDeps,
): { deps: SettleDeps; end: (lost: boolean) => void } => {
  const keep = () => void keepRead(leftReads, onboardingId).catch(() => {});
  let end = watchPage(keep);
  /** A write failed that settling goes on without. */
  let missed = false;
  const next = (go: () => void) => {
    end(false);
    end = watchPage(go);
  };
  return {
    deps: {
      ...deps,
      addBottle: async (bottle) => {
        const { cellarId, itemId, itemType, cellarItemId } = bottle;
        // The same bottle again, then the draft closed if it is in.
        next(
          () =>
            void client
              .mutation(
                SettleBottleMutation,
                {
                  cellarId,
                  input: { cellarItemId, item: { id: itemId, type: itemType } },
                  save: { onboardingId },
                },
                OUTLIVES,
              )
              .toPromise(),
        );
        try {
          const id = await deps.addBottle(bottle);
          next(keep);
          return id;
        } catch (failure) {
          if (!(failure instanceof LostAnswer)) next(keep);
          throw failure;
        }
      },
      close: async (id) => {
        const closed = await deps.close(id);
        missed = closed === false;
        return closed;
      },
      saveDraft: async (draft) => {
        missed = true;
        await deps.saveDraft(draft);
        missed = false;
      },
    },
    end: (lost) => end(lost || missed),
  };
};

/**
 * The live `CaptureDeps`: `itemType` is the kind a photo is first read as
 * (the last used); the read moves it when the label says otherwise (F-227).
 */
export function captureDepsFor(
  client: Client,
  itemType: ApiItemType,
  /** `useTakeBack`'s, for a bottle the server has still to file (R-6). */
  takeBack: TakeBack,
  /** `useLeftReads`': keeps a read the page goes during, or throws one out. */
  leftReads?: LeftReads,
): CaptureDeps {
  const settle = settleDepsFor(client);
  type Read = Awaited<ReturnType<typeof readDefaults>>;
  /**
   * R-36: photos read, whose bottle (or lookup) got no answer: only that is
   * resent. R-48: `match` is the bottle decided on, never looked up again.
   */
  type Held = {
    file: File;
    fileId: string;
    read: Read;
    match?: CatalogMatch | null;
  };
  const unanswered = new Map<string, Held>();
  /** H-165: how far each bottle's Undo got, so trying again finishes it. */
  const undone = new Map<string, UndoProgress>();
  const settleRow = async (
    rowId: string,
    held: Held,
    cellarId: string,
  ): Promise<CaptureOutcome> => {
    let outcome: CaptureOutcome;
    const watch =
      leftReads === undefined
        ? undefined
        : watchSettle(client, leftReads, held.read.itemOnboardingId, settle);
    try {
      outcome = await settleRead(
        held.read,
        { cellarId, itemType },
        {
          ...(watch?.deps ?? settle),
          lookUp: async (...asked) => {
            held.match ??= await settle.lookUp(...asked);
            return held.match;
          },
        },
      );
      watch?.end(false);
    } catch (failure) {
      watch?.end(true);
      if (!(failure instanceof LostAnswer)) throw failure;
      unanswered.set(rowId, held);
      return {
        kind: "stop",
        title: "The connection dropped",
        detail: "This bottle may not be added yet. Try again to finish it.",
      };
    }
    unanswered.delete(rowId);
    if (outcome.kind === "added") {
      // The label as the bottle's picture, as the phone's run does; a
      // refusal leaves the bottle filed without one.
      await attachDisplayImage(
        client,
        outcome.itemId,
        outcome.itemType,
        undefined,
        held.fileId,
      ).catch(() => undefined);
    }
    return outcome;
  };
  return {
    capture: async (file, { cellarId, rowId, photo, replaces, onSent }) => {
      const held = unanswered.get(rowId);
      if (held?.file === file) return settleRow(rowId, held, cellarId);
      if (!(await isPhoto(file)))
        return { kind: "failed", reason: "This file isn't a photo" };
      const fileId = await uploadFile(client, file, "label-front");
      onSent?.();
      // F-178 (F-17, F-18): the session this photo replaces goes once it is
      // sent, as the phone's Retake does; a refused discard leaves it in To
      // finish, where it can still be thrown out.
      if (replaces !== undefined) {
        captureDrafts.release(replaces);
        void leftReads?.drop({ onboardingId: replaces });
      }
      const id = crypto.randomUUID();
      let read: Read;
      try {
        read = await captureDrafts.track(
          id,
          {
            label: itemType.toLowerCase(),
            resumeHref: draftHref(cellarId, id),
            ...(photo === undefined ? {} : { photo }),
          },
          () =>
            readDefaults(
              {
                urqlClient: client,
                itemType,
                itemOnboardingId: id,
                frontLabelFileId: fileId,
                cellarId,
                ...(leftReads === undefined ? {} : { leftReads }),
              },
              true,
              // CAPTURE-25: this screen has no form "below".
              "type it, or press Done to keep the photos in To finish",
            ),
        );
      } catch {
        // L24: no answer from the reader at all stops the queue.
        // The session it started is replaced when this photo is resent.
        return {
          kind: "stop",
          title: "The label reader isn't answering",
          detail: "The rest wait here. Try again in a moment.",
          onboardingId: id,
        };
      }
      // H-62: the cellar is not one this person can add to, and every photo
      // here is for it, so the run stops and says that.
      if (read.cellarRefused === true) {
        return {
          kind: "stop",
          title: "You can't add to this cellar",
          detail: "Pick another cellar, then add these photos again.",
          onboardingId: id,
        };
      }
      return settleRow(rowId, { file, fileId, read }, cellarId);
    },
    undo: async (bottle) => {
      const key = bottle.batchId ?? bottle.cellarItemId ?? "";
      const progress = undone.get(key) ?? {};
      undone.set(key, progress);
      const words = await undoFinish(
        {
          remove: (variables) =>
            client
              .mutation(RemoveItemFromCellarMutation, variables)
              .toPromise(),
          takeBack,
          undoAdd: (batchId) => takeBackBatch(client, batchId),
          reopen: (variables) =>
            client.mutation(ReopenDraftMutation, variables).toPromise(),
          save: (variables) =>
            client.mutation(SaveDraftMutation, variables).toPromise(),
          closeSettled,
        },
        bottle,
        progress,
      );
      undone.delete(key);
      if (progress.stayed === true) throw new SomeStayed(words ?? "");
    },
    preview: (file) =>
      typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(file)
        : undefined,
  };
}
