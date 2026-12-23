import { fromPromise } from "xstate";
import { uploadFile } from "@/lib/api/files";
import { dataUrlToFile } from "@/lib/items/data-url";
import { readDraftNow, savedAs } from "../draft-bottles";
import { readDefaults } from "./fetchDefaults";
import type { RereadLabelsInput, RereadLabelsResult } from "./types";

/**
 * N21's optional "Add back label", after the snap-once read (X05).
 *
 * `startItemOnboarding` is idempotent per session — asked again under the
 * same id it answers with the stored read — so reading the back label is asked
 * under a **new** id, sent the front label already uploaded at the shutter
 * and the back one uploaded here. The server reads it into the draft that
 * front label has and answers with that draft (YA-1). It is one more model call, and only ever
 * because the person asked for it. The draft card then fills the answer into
 * the fields they have not touched (fill-empty-only, `extraction-merge.ts`).
 */
export const rereadLabels = fromPromise(
  async ({
    input: {
      urqlClient,
      itemType,
      barcode,
      frontLabelFileId,
      backLabel,
      cellarId,
      noCellar,
      heldId,
      readAt,
      shot,
    },
  }: {
    input: RereadLabelsInput;
  }): Promise<RereadLabelsResult> => {
    const file = dataUrlToFile(backLabel, "back-label.jpg");
    if (file === null)
      throw new Error("The back label photo could not be read.");
    const backLabelFileId = await uploadFile(urqlClient, file, "label-back");
    // R-306: the read moves the draft's time, so the form takes the answer's
    // over, but only when nobody saved the draft since the form read it.
    const before =
      readAt === undefined
        ? null
        : await readDraftNow(urqlClient, heldId).catch(() => null);
    const { answered, ...read } = await readDefaults({
      urqlClient,
      itemType,
      itemOnboardingId: crypto.randomUUID(),
      barcode,
      frontLabelFileId,
      backLabelFileId,
      ...(cellarId === undefined ? {} : { cellarId }),
      ...(noCellar ? { noCellar } : {}),
      ...(shot === undefined ? {} : { shot }),
    });
    const ours =
      before !== null &&
      before.updatedAt === readAt &&
      answered !== undefined &&
      read.itemOnboardingId === heldId &&
      answered.saved === savedAs(before);
    return {
      ...read,
      ...(ours ? { readAt: answered.updatedAt } : {}),
      backLabelFileId,
    };
  },
);
