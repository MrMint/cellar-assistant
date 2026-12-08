/**
 * The viewer's home cellar, one rule for the server's capture read and the
 * where sheet (`where.ts`, a client module): the oldest cellar they created
 * that holds anything, else the oldest one they created. The empty cellar
 * every account starts with is not home once you keep bottles elsewhere.
 *
 * Pure, with no client or server imports, so both sides can use it.
 */
export type HomeCandidate = {
  readonly id: string;
  readonly createdById: string;
  readonly createdAt: string;
  readonly itemCount?: number | null;
};

export const homeCellarIdOf = (
  nodes: readonly HomeCandidate[],
  viewerId: string | null | undefined,
): string | undefined => {
  if (viewerId == null) return undefined;
  const own = nodes
    .filter((node) => node.createdById === viewerId)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  return (own.find((node) => (node.itemCount ?? 0) > 0) ?? own[0])?.id;
};

/**
 * FR-27 (F-188): where a new bottle goes when nothing carried a cellar in —
 * the home cellar, as Home's where block and every board draw it; the last
 * used is on no board. The first cellar when none is marked home.
 */
export const defaultCaptureCellarId = (
  cellars: readonly { readonly id: string; readonly home?: boolean }[],
): string | null =>
  (cellars.find((cellar) => cellar.home === true) ?? cellars[0])?.id ?? null;
