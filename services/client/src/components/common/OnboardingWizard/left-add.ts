import type { Client } from "urql";
import {
  dismissNotification,
  type NotifyOptions,
  notify,
} from "@/components/app/notify";
import type { AddedNewBottles } from "@/components/capture/which-one/add-new";
import { readsSoon } from "@/components/capture/which-one/read-soon";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { addedWords } from "@/components/drafts/needs";
import { containerCountLabel } from "@/components/drink-log/type-words";
import { closedDraft, readDraftNow } from "./draft-bottles";
import type { ChosenDraft } from "./undo-file";

/** What became of an Add on the form. */
export type AddOutcome =
  | {
      readonly how: "added";
      readonly itemId: string | undefined;
      readonly itemType: ApiItemType;
      /** Its bottles, when it went in a cellar. */
      readonly filed?: AddedNewBottles & { readonly unsaved?: unknown };
      /** All but the barcode typed for it. */
      readonly noBarcode?: boolean;
    }
  /** Something had to be asked or put right first, so nothing was sent. */
  | {
      readonly how: "stopped";
      /** Puts it on To finish, with its number; false when it couldn't. */
      readonly keep: () => Promise<boolean | "closed">;
    }
  | {
      readonly how: "failed";
      readonly words: string;
      /** The draft was saved first. */
      readonly saved: boolean;
    }
  /** The draft ended somewhere else, or was in: its words are all there is. */
  | { readonly how: "over"; readonly words: string }
  /** It has a message of its own. */
  | { readonly how: "said" };

/** An Add on its way. */
export type Adding = {
  readonly onboardingId: string;
  readonly itemType: ApiItemType;
  readonly name: string;
  /** How many bottles; null is a drink with none. */
  readonly quantity: number | null;
  readonly cellarId: string | null;
  /** What the form held, for Undo; a drink the read was sure of had none. */
  readonly chosen?: ChosenDraft;
  readonly outcome: Promise<AddOutcome>;
};

/**
 * R-456: the form was left while its Add was on its way. That can't be called
 * back, so it says what is under way, and in the same place what came of it.
 */
export const sayLeftAdd = async (
  client: Client,
  adding: Adding,
  {
    undoOf,
    openDraft,
    openForm,
    onAdded,
  }: {
    undoOf: (
      added: Extract<AddOutcome, { how: "added" }>,
    ) => (() => void) | undefined;
    openDraft: () => void;
    /** What was typed is there still. */
    openForm: () => void;
    onAdded: (added: Extract<AddOutcome, { how: "added" }>) => void;
  },
): Promise<void> => {
  const { name, itemType, quantity, onboardingId } = adding;
  const id = `left-add-${onboardingId}`;
  const say = (words: string, options: NotifyOptions = {}) =>
    void notify(words, { ...options, id });
  const waits = { actionLabel: "Open it", undo: openDraft };
  const typedStill = (words: string) =>
    say(words, {
      tone: "error",
      description: "What you typed is still on Add.",
      actionLabel: "Open it",
      undo: openForm,
    });
  const count =
    quantity === null ? null : containerCountLabel(itemType, quantity);
  say(`Adding ${count ?? (name || "it")}`, { tone: "loading" });

  const outcome = await adding.outcome;
  switch (outcome.how) {
    case "said":
      dismissNotification(id);
      return;
    case "over":
      say(outcome.words);
      return;
    case "added": {
      const undo = undoOf(outcome);
      const words = addedWords(name, quantity !== null, {
        itemType,
        quantity: outcome.filed?.count ?? quantity ?? 1,
      });
      say(
        outcome.noBarcode === true ? `${words}, without its barcode` : words,
        undo === undefined ? {} : { undo },
      );
      onAdded(outcome);
      return;
    }
    case "stopped": {
      const kept = await outcome.keep();
      if (kept === true) say("Not added yet. Kept in To finish.", waits);
      else if (kept === "closed")
        say("This draft was finished or deleted somewhere else.");
      else typedStill("Not added");
      return;
    }
    case "failed": {
      if (!outcome.saved) {
        typedStill(outcome.words);
        return;
      }
      const now = await readDraftNow(readsSoon(client), onboardingId).catch(
        () => undefined,
      );
      if (closedDraft(onboardingId, now ?? null)?.how === "finished") {
        say(addedWords(name, quantity !== null, { itemType }), {
          actionLabel: "View",
          undo: openDraft,
        });
        return;
      }
      say(outcome.words, {
        tone: "error",
        description:
          now === undefined
            ? "If it didn’t go in, it’s in To finish."
            : "It’s in To finish.",
        ...waits,
      });
    }
  }
};
