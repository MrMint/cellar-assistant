/**
 * F-26 (W1-5, FR-6): what a camera shot's read becomes once the run reaches
 * the draft form. Capture-Camera § The rule for a read: "An ask opens only
 * from the strip, the Photos sheet or To finish. It never opens by itself
 * while the person is shooting. The full form is never the first thing
 * shown." So a read shot here never shows the form by itself:
 *
 * - `new`: a sure read the catalog does not hold (ADD-39): one tap, Add new.
 * - `check`: anything less (a `check` field, a lone catalog guess, a floor
 *   not met): an ask on the strip whose Finish opens the draft form.
 * - `null`: not a fresh camera read (typed, reopened from To finish or the
 *   strip, or a label never sent): the form is what was asked for.
 *
 * A read with no kind never gets here (`askedKind`), nor does one that
 * matched several (`asked`).
 */

import { isSureNew } from "@/components/capture/which-one/add-new";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { OnboardingDefaults } from "./adapter";

export type StripAsk = "new" | "check";

export const stripAskOf = (read: {
  /** Shot on this camera, this visit (not a reopened draft). */
  shotHere: boolean;
  labelSent: boolean;
  confidence: number | undefined;
  unknownKind: boolean;
  hasCatalogMatch: boolean;
  itemType: ApiItemType;
  defaults: OnboardingDefaults | undefined;
}): StripAsk | null => {
  if (!read.shotHere || !read.labelSent || read.defaults === undefined) {
    return null;
  }
  return isSureNew(read) ? "new" : "check";
};
