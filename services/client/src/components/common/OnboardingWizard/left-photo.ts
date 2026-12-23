import type { Client } from "urql";
import { type NotifyOptions, notify } from "@/components/app/notify";
import { captureDrafts } from "@/components/capture/drafts";
import { markPhotos } from "@/components/capture/lost-photo";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { uploadFile } from "@/lib/api/files";
import { dataUrlToFile } from "@/lib/items/data-url";
import { readDefaults } from "./actors/fetchDefaults";
import type { FetchDefaultsInput } from "./actors/types";
import { finishLaterToast } from "./draft-save";
import { keepRead, type LeftReads } from "./keep-left-read";

/** The photo once it is up, and what the router said of it. */
type SentPhoto = {
  readonly fileId?: string | undefined;
  readonly itemType?: ApiItemType;
  readonly routedItemType?: ApiItemType | null;
};

/** What a photo still going up is read with, once it is. */
export type LeftPhoto = {
  /** Absent for one only the server holds. */
  readonly photo?: string;
  readonly read: Omit<
    FetchDefaultsInput,
    "urqlClient" | "draft" | "resumed" | "frontLabelFileId"
  >;
  readonly resumeHref: string;
  /** The upload already under way, or what came of it. */
  readonly sending: SentPhoto | Promise<SentPhoto>;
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
  leftReads: LeftReads,
  { photo, read, resumeHref }: LeftPhoto,
  fileId: string,
): Promise<void> => {
  const { itemType, itemOnboardingId: id } = read;
  const reading = captureDrafts.track(
    id,
    {
      label: itemTypeLabel(itemType).toLowerCase(),
      resumeHref,
      ...(photo === undefined ? {} : { photo }),
    },
    () =>
      readDefaults({
        ...read,
        urqlClient: client,
        frontLabelFileId: fileId,
        leftReads,
      }),
  );
  const readAs = await reading.then(
    // A read followed to another kind has a session of its own.
    (result) => result.itemOnboardingId ?? id,
    // Broken off, its photo may be with the server all the same: ask it.
    () => id,
  );
  await keepRead(leftReads, readAs);
  // To finish has it now, and says more than this read does.
  captureDrafts.release(id);
};

/**
 * R-452, R-461 (LB36): Add was left while a label photo was still going up, or
 * was being read. It goes on without the page, and one toast says how far it
 * is: kept only once it is.
 */
export const keepLeftPhoto = async (
  client: Client,
  left: LeftPhoto,
  {
    leftReads,
    openToFinish,
    onKept,
    userId,
  }: {
    leftReads: LeftReads;
    openToFinish: () => void;
    onKept: () => void;
    /** Whose photo it is: the next visit's, if the page goes first (LB43). */
    userId: string | null;
  },
): Promise<void> => {
  const say = (words: string, options: NotifyOptions = {}) =>
    void notify(words, {
      ...options,
      id: `left-photo-${left.read.itemOnboardingId}`,
    });
  let release = () => {};
  let sent: SentPhoto = left.sending instanceof Promise ? {} : left.sending;
  try {
    if (sent.fileId === undefined) {
      const [letGo, land] = [holdPage(), markPhotos(userId)];
      release = () => {
        letGo();
        land();
      };
      say("Saving the photo", { tone: "loading" });
      sent = await left.sending;
    }
    let { fileId } = sent;
    if (fileId === undefined) {
      const file = dataUrlToFile(left.photo ?? "", "front-label.jpg");
      if (file === null) throw new Error("no photo");
      fileId = await uploadFile(client, file, "label-front");
    }
    sent = { ...sent, fileId };
    // Closed from here on, the server keeps it (`watchRead`).
    release();
    say("Reading the label", { tone: "loading" });
    const { itemType = left.read.itemType, routedItemType } = sent;
    await keepPhoto(
      client,
      leftReads,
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
      // Its next words come under this id (R-590).
      keepOnAction: true,
      undo: () =>
        void keepLeftPhoto(
          client,
          { ...left, sending: sent },
          { leftReads, openToFinish, onKept, userId },
        ),
      durationMs: 60_000,
    });
  } finally {
    release();
  }
};
