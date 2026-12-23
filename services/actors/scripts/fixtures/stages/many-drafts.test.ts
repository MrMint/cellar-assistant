/**
 * What each of the 240 drafts lacks, read by the rule the server and the client count with
 * (`draftNeedOf`) from what the stage saves, so To finish's chips are the board's.
 */
import type { ItemOnboardingDto } from "@cellar-assistant/contracts";
import { draftNeedOf } from "@cellar-assistant/contracts/draft-needs";
import { describe, expect, it } from "vitest";
import {
  MANY_COUNTS,
  type ManyDraft,
  type ManyNeed,
  manyDrafts,
} from "../corpus/many.ts";
import { readAttribution } from "../lib/photos.ts";
import {
  confirmedOf,
  readOf,
  sourceOf,
  vintageAnswerOf,
} from "./many-drafts.ts";

const PHOTOGRAPHED = new Set(readAttribution().map((a) => a.item));

/** The row as the stage leaves it. */
const savedAs = (d: ManyDraft): ItemOnboardingDto => {
  const read = readOf(d);
  const photo =
    d.photo !== undefined && PHOTOGRAPHED.has(d.photo) ? "photo" : null;
  return {
    id: d.key,
    userId: "me",
    itemType: d.type,
    status: d.need === "PHOTO" ? "FAILED" : (read?.status ?? "NEEDS_DETAILS"),
    frontLabelImageId: photo,
    backLabelImageId: null,
    barcode: null,
    barcodeType: null,
    rawDefaults: null,
    defaults: read === null ? null : JSON.stringify(read.defaults),
    detectedItemType: read?.rawDefaults == null ? null : d.type,
    aiModel: null,
    confidence: null,
    lastReprocessResult: null,
    readFailure: d.need === "PHOTO" ? "PHOTO" : null,
    createdAt: "2026-12-02T18:00:00.000Z",
    updatedAt: "2026-12-02T18:00:00.000Z",
    cellarId: d.cellar,
    confirmedFields: confirmedOf(d),
    vintageAnswer: vintageAnswerOf(d),
    displayName: d.name ?? null,
    displayMaker: d.maker ?? null,
    imageId: photo,
    draftFields:
      d.need === "PHOTO"
        ? null
        : JSON.stringify({ name: d.name, attributes: d.attrs }),
    reopenCount: 0,
    source: sourceOf(d, photo !== null),
    quantity: d.quantity,
    noCellar: false,
    placeId: null,
    photoTakenAt: null,
  };
};

describe("many-drafts: what each draft needs", () => {
  const { drafts } = manyDrafts();

  it("is what the board's chip says, draft by draft", () => {
    const wrong = drafts
      .map((d) => [d.name ?? d.key, d.need, draftNeedOf(savedAs(d)) ?? "READY"])
      .filter(([, meant, counted]) => meant !== counted);
    expect(wrong).toEqual([]);
  });

  it("adds up to the board's counts", () => {
    const n = (need: ManyNeed) =>
      drafts.filter((d) => (draftNeedOf(savedAs(d)) ?? "READY") === need)
        .length;
    expect(n("READY")).toBe(MANY_COUNTS.ready);
    expect(n("NO_YEAR")).toBe(MANY_COUNTS.needs.NO_YEAR);
    expect(n("CHECK_NAME")).toBe(MANY_COUNTS.needs.CHECK_NAME);
    expect(n("NO_CELLAR")).toBe(MANY_COUNTS.needs.NO_CELLAR);
  });
});
