import type { Client } from "urql";
import { type NotifyOptions, notify } from "@/components/app/notify";
import { captureDrafts } from "@/components/capture/drafts";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { uploadFile } from "@/lib/api/files";
import { dataUrlToFile } from "@/lib/items/data-url";
import { readDefaults } from "./actors/fetchDefaults";
import type { FetchDefaultsInput } from "./actors/types";
import { readDraftNow } from "./draft-bottles";
import {
  finishLaterToast,
  type SaveDraft,
  saveOnboardingDraft,
} from "./draft-save";

/** What a photo still going up is read with, once it is. */
export type LeftPhoto = {
  readonly photo: string;
  readonly read: Omit<
    FetchDefaultsInput,
    "urqlClient" | "draft" | "resumed" | "frontLabelFileId"
  >;
  readonly resumeHref: string;
  /** The upload already under way, and what the router said of it. */
  readonly sending: Promise<{
    readonly fileId?: string | undefined;
    readonly itemType?: ApiItemType;
    readonly routedItemType?: ApiItemType | null;
  }>;
};

/** What a run still sending its photo would have read it with. */
export const readOfRun = ({
  itemType,
  itemOnboardingId,
  kindGiven,
  noCellar,
  barcode,
  cellarId,
  routedItemType,
  shot,
}: LeftPhoto["read"]): LeftPhoto["read"] => ({
  itemType,
  itemOnboardingId,
  kindGiven,
  noCellar,
  barcode,
  cellarId,
  routedItemType,
  shot,
});

/**
 * Closing the page itself would end the upload, so the browser asks first.
 * Returns the release.
 */
export const holdPage = (): (() => void) => {
  const ask = (event: BeforeUnloadEvent) => event.preventDefault();
  window.addEventListener("beforeunload", ask);
  return () => window.removeEventListener("beforeunload", ask);
};

/** Reads the photo `fileId` holds and puts it on To finish. */
const keepPhoto = async (
  client: Client,
  save: SaveDraft,
  { photo, read, resumeHref }: LeftPhoto,
  fileId: string,
): Promise<void> => {
  const { itemType, itemOnboardingId: id, shot } = read;
  const result = await captureDrafts.track(
    id,
    { label: itemTypeLabel(itemType).toLowerCase(), resumeHref, photo },
    () =>
      readDefaults({ ...read, urqlClient: client, frontLabelFileId: fileId }),
  );
  // A read followed to another kind has a session of its own.
  const onboardingId = result.itemOnboardingId ?? id;
  // A photo that couldn't be read is on To finish by itself.
  const now = await readDraftNow(client, onboardingId);
  if (now?.status !== "FAILED") {
    await saveOnboardingDraft({
      save,
      type: result.itemType ?? itemType,
      onboardingId,
      cellarId: result.cellarRefused === true ? null : (read.cellarId ?? null),
      ...(read.noCellar === undefined ? {} : { noCellar: read.noCellar }),
      values: result.defaults.values,
      brandName: result.defaults.brandName,
      guessed: [],
      touched: new Set(),
      keepKind: result.unknownKind === true,
      ...(shot === undefined ? {} : { shot }),
    });
  }
  // To finish has it now, and says more than this read does.
  captureDrafts.release(id);
};

/**
 * R-452: Add was left while a label photo was still going up. The upload goes
 * on without it, and one toast says how far it is: kept only once it is.
 */
export const keepLeftPhoto = async (
  client: Client,
  left: LeftPhoto,
  {
    save,
    openToFinish,
    onKept,
  }: { save: SaveDraft; openToFinish: () => void; onKept: () => void },
): Promise<void> => {
  const say = (words: string, options: NotifyOptions = {}) =>
    void notify(words, {
      ...options,
      id: `left-photo-${left.read.itemOnboardingId}`,
    });
  const release = holdPage();
  let sent: Awaited<LeftPhoto["sending"]> = {};
  say("Saving the photo", { tone: "loading" });
  try {
    sent = await left.sending;
    let { fileId } = sent;
    if (fileId === undefined) {
      const file = dataUrlToFile(left.photo, "front-label.jpg");
      if (file === null) throw new Error("no photo");
      fileId = await uploadFile(client, file, "label-front");
    }
    sent = { ...sent, fileId };
    say("Reading the label", { tone: "loading" });
    const { itemType = left.read.itemType, routedItemType } = sent;
    await keepPhoto(
      client,
      save,
      {
        ...left,
        read: {
          ...left.read,
          itemType,
          ...(routedItemType === undefined ? {} : { routedItemType }),
        },
      },
      fileId,
    );
    const { message, actionLabel } = finishLaterToast({});
    say(message, { actionLabel, undo: openToFinish });
    onKept();
  } catch {
    say("The photo wasn’t saved", {
      tone: "error",
      description: "Try again before you close this page.",
      actionLabel: "Try again",
      undo: () =>
        void keepLeftPhoto(
          client,
          { ...left, sending: Promise.resolve(sent) },
          { save, openToFinish, onKept },
        ),
      durationMs: 60_000,
    });
  } finally {
    release();
  }
};
