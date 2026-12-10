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
 * - undo: `removeItemFromCellar` for the bottle this run filed.
 */
import type { Client } from "urql";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { sendClose } from "@/components/common/OnboardingWizard/actors/closeOnboarding";
import { readDefaults } from "@/components/common/OnboardingWizard/actors/fetchDefaults";
import { attachDisplayImage } from "@/components/common/OnboardingWizard/actors/uploadItemImage";
import {
  catalogSearchText,
  findCatalogMatch,
} from "@/components/common/OnboardingWizard/catalog-match";
import { saveOnboardingDraft } from "@/components/common/OnboardingWizard/draft-save";
import {
  CATALOG_MATCH_LIMIT,
  CATALOG_MATCH_MAX_DISTANCE,
  OnboardingCatalogMatchQuery,
  SaveDraftMutation,
} from "@/components/common/OnboardingWizard/queries";
import { undoFiledBottle } from "@/components/common/OnboardingWizard/undo-file";
import { DiscardNeedsDetailsDraftMutation } from "@/components/drafts/queries";
import {
  itemCardFromFragment,
  primaryBrandName,
} from "@/components/item/ItemCard/adapter";
import { ItemCardFragment } from "@/components/item/ItemCard/fragments";
import { RemoveItemFromCellarMutation } from "@/lib/api/cellars";
import { uploadFile } from "@/lib/api/files";
import { readFragment } from "@/lib/api/graphql";
import { AddItemToCellarFromItemMutation } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { captureDrafts } from "../drafts";
import type { CaptureDeps } from "./captures";
import { type SettleDeps, settleRead } from "./settle";

/** Where a batch draft reopens: the cellar's own add page (`?draft=`). */
export const draftHref = (cellarId: string, onboardingId: string): string =>
  `/cellars/${encodeURIComponent(cellarId)}/items/add?draft=${encodeURIComponent(onboardingId)}`;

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
      if (!result.ok) return null;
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
      if (!added.ok) throw new Error(added.error.message);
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

/** Throw out a batch session a new read replaces, here and on the server. */
export function discardSession(client: Client, onboardingId: string): void {
  captureDrafts.release(onboardingId);
  void client
    .mutation(DiscardNeedsDetailsDraftMutation, { onboardingId })
    .toPromise()
    .catch(() => undefined);
}

/**
 * The live `CaptureDeps`: `itemType` is the kind a photo is first read as
 * (the last used); the read moves it when the label says otherwise (F-227).
 */
export function captureDepsFor(
  client: Client,
  itemType: ApiItemType,
): CaptureDeps {
  const settle = settleDepsFor(client);
  return {
    capture: async (file, { cellarId, photo, replaces }) => {
      const fileId = await uploadFile(client, file, "label-front");
      // F-178 (F-17, F-18): the session this photo replaces goes once it is
      // sent, as the phone's Retake does; a refused discard leaves it in To
      // finish, where it can still be thrown out.
      if (replaces !== undefined) discardSession(client, replaces);
      const id = crypto.randomUUID();
      let read: Awaited<ReturnType<typeof readDefaults>>;
      try {
        read = await captureDrafts.track(
          id,
          {
            label: itemType.toLowerCase(),
            resumeHref: draftHref(cellarId, id),
            ...(photo === undefined ? {} : { photo }),
          },
          () =>
            readDefaults({
              urqlClient: client,
              itemType,
              itemOnboardingId: id,
              frontLabelFileId: fileId,
            }),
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
      const outcome = await settleRead(read, { cellarId, itemType }, settle);
      if (outcome.kind === "added") {
        // The label as the bottle's picture, as the phone's run does; a
        // refusal leaves the bottle filed without one.
        await attachDisplayImage(
          client,
          outcome.itemId,
          outcome.itemType,
          undefined,
          fileId,
        ).catch(() => undefined);
      }
      return outcome;
    },
    undo: (bottle) =>
      undoFiledBottle(
        (variables) =>
          client.mutation(RemoveItemFromCellarMutation, variables).toPromise(),
        bottle,
      ),
    preview: (file) =>
      typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(file)
        : undefined,
  };
}
