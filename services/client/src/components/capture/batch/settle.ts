/**
 * One photo of a batch, from its read to its row (Capture-Camera § The rule
 * for a read, as the phone's camera run applies it in `ItemOnboarding`):
 *
 * - a spent allowance or no reader stops the queue (L24);
 * - a photo with nothing on it fails ("Too blurry to read"), and a read
 *   that failed any other way fails too ("Couldn't read the label");
 * - two or more look-alikes, or one the server is sure of that wasn't filed,
 *   ask `Which one?` (the session lists on To finish by itself);
 * - no kind named asks `What is it?`, saved as a draft so it waits in To
 *   finish;
 * - a sure read of a catalogue item files a bottle of it at once (RA-2);
 * - a sure read the catalogue lacks is `New` (one tap, `Add new`);
 * - anything else asks `What is it?` in its kind, saved as a draft.
 *
 * Every write goes into the batch's own `cellarId` and names the session
 * this read opened: there is no other cellar or session in reach here.
 */
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { DefaultValuesResult } from "@/components/common/OnboardingWizard/actors/types";
import {
  canQuickAdd,
  type OnboardingDefaults,
} from "@/components/common/OnboardingWizard/adapter";
import type { CatalogMatch } from "@/components/common/OnboardingWizard/catalog-match";
import { isSureOfOne } from "@/components/common/OnboardingWizard/near-match";
import { isSureNew } from "../which-one/add-new";
import type { CaptureOutcome } from "./captures";

export type SettleDeps = {
  /**
   * The catalogue's exact match for the read, or null when it has none.
   * Throws {@link LostAnswer} when no answer came back.
   */
  lookUp: (
    itemType: ApiItemType,
    defaults: OnboardingDefaults,
  ) => Promise<CatalogMatch | null>;
  /**
   * File one bottle of `itemId` into `cellarId`; resolves the bottle's id.
   * Throws {@link LostAnswer} when no answer came back.
   */
  addBottle: (args: {
    cellarId: string;
    itemId: string;
    itemType: ApiItemType;
    cellarItemId: string;
  }) => Promise<string>;
  /** Close the session an existing item was filed from. */
  close: (onboardingId: string) => Promise<unknown>;
  /** Save the read as a draft in `cellarId`, so it waits in To finish. */
  saveDraft: (args: {
    onboardingId: string;
    cellarId: string;
    itemType: ApiItemType;
    defaults: OnboardingDefaults;
    keepKind: boolean;
  }) => Promise<unknown>;
};

/** L24: these stop the queue rather than fail one photo. */
const STOPS = new Set(["user-cap", "service-budget", "unavailable"]);

/**
 * R-36: no answer came back. A write may have landed: it is not a refusal, and
 * is sent again as the same bottle. A lookup (R-48) is not "no match".
 */
export class LostAnswer extends Error {}

const trimmed = (value: string | undefined): string | undefined => {
  const text = value?.trim();
  return text === undefined || text === "" ? undefined : text;
};

export async function settleRead(
  read: DefaultValuesResult,
  { cellarId, itemType: picked }: { cellarId: string; itemType: ApiItemType },
  deps: SettleDeps,
): Promise<CaptureOutcome> {
  const onboardingId = read.itemOnboardingId;
  const itemType = read.itemType ?? picked;
  const outcome = read.extractionError;
  if (outcome !== undefined && STOPS.has(outcome.kind)) {
    // `start` keeps a refused read as a failed draft with its photo.
    return {
      kind: "stop",
      title: outcome.title,
      detail: outcome.message,
      onboardingId,
      kept: true,
    };
  }
  // ADD-44 (`machines.ts` `unreadable`): nothing on the photo to read.
  if (outcome?.kind === "nothing-read" || outcome?.kind === "rejected") {
    return { kind: "failed", onboardingId, reason: "Too blurry to read" };
  }
  if (outcome?.kind === "looks-like-menu") {
    return { kind: "failed", onboardingId, reason: outcome.title };
  }
  // F-3: any other failure (the reader unreachable, no answer) read
  // nothing. Say so, rather than ask "What is it?" in the picked kind as
  // though the label had been read.
  if (outcome !== undefined) {
    return { kind: "failed", onboardingId, reason: "Couldn't read the label" };
  }
  const { defaults } = read;
  const read_ = {
    onboardingId,
    itemType,
    ...(trimmed(defaults.values.name) === undefined
      ? {}
      : { name: trimmed(defaults.values.name) }),
    ...(trimmed(defaults.brandName) === undefined
      ? {}
      : { maker: trimmed(defaults.brandName) }),
  };
  if ((read.candidateCount ?? 0) >= 2) return { kind: "which", ...read_ };

  const keep = async (keepKind: boolean) => {
    // Unsaved, the row still offers it; To finish will not until it is.
    await deps
      .saveDraft({ onboardingId, cellarId, itemType, defaults, keepKind })
      .catch(() => undefined);
  };
  if (read.unknownKind === true) {
    await keep(true);
    const { itemType: _kind, ...rest } = read_;
    return { kind: "what", ...rest };
  }

  const labelSent = read.labelSent ?? true;
  const match = await deps
    .lookUp(itemType, defaults)
    .catch((failure: unknown) => {
      if (failure instanceof LostAnswer) throw failure;
      return null;
    });
  if (
    match !== null &&
    canQuickAdd({
      labelSent,
      confidence: read.confidence,
      defaults,
      match,
      settled: true,
    })
  ) {
    const bottle = {
      cellarId,
      itemId: match.item.itemId,
      itemType: match.type,
      cellarItemId: draftBottleId(onboardingId, 0),
    };
    try {
      const cellarItemId = await deps
        .addBottle(bottle)
        .catch((failure: unknown) => {
          if (failure instanceof LostAnswer) return deps.addBottle(bottle);
          throw failure;
        });
      await deps.close(onboardingId).catch(() => undefined);
      return {
        kind: "added",
        onboardingId,
        itemId: match.item.itemId,
        itemType: match.type,
        name: match.item.name,
        cellarItemId,
      };
    } catch (failure) {
      if (failure instanceof LostAnswer) throw failure;
      // Refused: it waits as a draft instead, below.
    }
  }

  // LB42: that match is the person's to answer, and To finish asks it too.
  if (isSureOfOne(read)) return { kind: "which", ...read_ };

  const sure = isSureNew({
    shotHere: true,
    labelSent,
    confidence: read.confidence,
    unknownKind: false,
    hasCatalogMatch: match !== null,
    itemType,
    defaults,
  });
  await keep(false);
  return sure
    ? { kind: "new", ...read_, defaults }
    : { kind: "what", ...read_ };
}
