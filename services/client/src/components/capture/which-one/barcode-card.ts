/**
 * The barcode card's words (Capture-Camera `barcode`, `barcode-replaced`;
 * ADD-45, ADD-47). Plain functions (`barcode-card.test.ts`).
 */
import type { ExistingItem } from "@/components/common/OnboardingWizard/adapter";

export type BarcodeCardWords = {
  title: string;
  /** The kit meta line: `year · style`, what the catalog knows. */
  sub: string;
  /** `Replaced <name>` when a second code took the first one's place. */
  was?: string;
  addText: string;
  addLabel: string;
};

export const barcodeCard = (
  card: ExistingItem,
  replaced?: string,
): BarcodeCardWords => {
  const { name, vintage, subtitle } = card.item;
  return {
    title: name,
    sub: [vintage, subtitle]
      .filter((part): part is string => part !== undefined && part !== "")
      .join(" · "),
    ...(replaced === undefined || replaced === name
      ? {}
      : { was: `Replaced ${replaced}` }),
    addText: "Add",
    addLabel: `Add: ${name}`,
  };
};
