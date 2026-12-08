/**
 * Catalogue flavour profiles and a person's lean (decisions build, part F).
 * Stub landed by the lead; `flavourbe` owns this file and adds the
 * `FlavourProfileActor` descriptor (L32).
 */
import type { ItemType } from "./items.ts";

export type FlavourLevel = 0 | 1 | 2 | 3 | 4;

export type ItemFlavourProfileDto = {
  /** One entry per axis of the item's type; `level` is `null` when the model was not sure (p < 0.5). */
  readonly axes: readonly {
    readonly axis: string;
    readonly level: FlavourLevel | null;
  }[];
  readonly lexiconVersion: number;
};

export type PersonFlavourProfileDto = {
  readonly byType: readonly {
    readonly type: ItemType;
    /** `lean` runs from −1 (toward the axis's low end) to 1 (toward its high end). */
    readonly axes: readonly { readonly axis: string; readonly lean: number }[];
    readonly items: number;
  }[];
};
