import { defaultCaptureCellarId } from "@/components/capture/home-cellar";

/**
 * The cellar the not-yours sheet offers instead (H5-189, FR-27): your home
 * cellar, as Home's where block names it; the first only when none is
 * marked home. Never simply the first, which is the most recently active.
 */
export const offeredCellar = <
  C extends { readonly id: string; readonly home?: boolean },
>(
  own: readonly C[],
): C | null => {
  const id = defaultCaptureCellarId(own);
  return own.find((cellar) => cellar.id === id) ?? null;
};
