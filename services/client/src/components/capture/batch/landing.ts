/**
 * MC-landed (L25, G-13): where Done goes and what the toast says.
 *
 * Done lands on the shelf the batch went into, with
 * `?landed=<cellarItemId,…>` (at most {@link MAX_LANDED}) naming the bottles
 * this run filed; cellarb draws them under "Added today" with the New tag.
 * Add-desktop `landed`: every photo settled, the toast "Added <name> ·
 * Undo". `kept`: some wait, the toast "2 kept in To finish · View".
 */
import { TO_FINISH_HREF } from "@/components/common/OnboardingWizard/draft-save";
import type { CaptureRow } from "./captures";

export const MAX_LANDED = 50;

/** The search param cellarb reads. */
export const LANDED_PARAM = "landed";

/** The shelf of `cellarId`, marking `cellarItemIds` as just added. */
export const landedHref = (
  cellarId: string,
  cellarItemIds: readonly string[],
): string => {
  const shelf = `/cellars/${encodeURIComponent(cellarId)}/items`;
  const ids = cellarItemIds.slice(0, MAX_LANDED);
  return ids.length === 0
    ? shelf
    : `${shelf}?${LANDED_PARAM}=${ids.map(encodeURIComponent).join(",")}`;
};

/** The `?landed=` ids, as given (cellarb's half): at most fifty, no blanks. */
export const parseLanded = (
  value: string | string[] | null | undefined,
): string[] => {
  const raw = Array.isArray(value) ? value.join(",") : (value ?? "");
  const ids = raw
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");
  return ids
    .filter((id, index) => ids.indexOf(id) === index)
    .slice(0, MAX_LANDED);
};

export type Landing = {
  href: string;
  toast:
    | { kind: "added"; message: string; undoLabel: string; rowIds: string[] }
    | { kind: "kept"; message: string; href: string }
    /** F-17: a stopped run's photos that were never sent, and nothing kept. */
    | { kind: "unsent"; message: string }
    | null;
};

/** Undone, and its draft is back in To finish. */
const isBack = (row: CaptureRow): boolean =>
  row.status === "undone" && row.draftDone === true;

const photos = (n: number): string => `${n} ${n === 1 ? "photo" : "photos"}`;

/**
 * What Done does with this run's rows. A run still going sends what waits
 * (it ends in To finish); a stopped run never will (F-17), so a waiting
 * photo the server hasn't kept is said as "not sent", never counted as kept.
 * `late`: said over some other page than the shelf that shows what was added,
 * so that is counted too (R-600).
 */
export function landing(
  cellarId: string,
  rows: readonly CaptureRow[],
  { stopped = false, late = false }: { stopped?: boolean; late?: boolean } = {},
): Landing {
  const added = rows.filter(
    (row) => row.status === "added" && row.cellarItemId !== undefined,
  );
  const href = landedHref(
    cellarId,
    added
      .filter((row) => (row.cellarId ?? cellarId) === cellarId)
      .map((row) => row.cellarItemId ?? ""),
  );
  // Waiting on the person, or still reading: both end up in To finish. A
  // failed photo with no session never reached the server.
  const unsent = rows.filter(
    (row) =>
      (stopped && row.status === "waiting" && row.kept !== true) ||
      (row.status === "failed" && row.onboardingId === undefined),
  ).length;
  const kept =
    rows.filter(
      (row) =>
        (row.status !== "added" &&
          row.status !== "undone" &&
          row.status !== "over") ||
        isBack(row),
    ).length - unsent;
  const notSent = unsent > 0 ? `${photos(unsent)} not sent` : null;
  if (kept > 0) {
    return {
      href,
      toast: {
        kind: "kept",
        message: [
          `${kept} kept in To finish`,
          late && added.length > 0 ? `${added.length} added` : null,
          notSent,
        ]
          .filter((part) => part !== null)
          .join(" · "),
        href: TO_FINISH_HREF,
      },
    };
  }
  if (notSent !== null)
    return { href, toast: { kind: "unsent", message: notSent } };
  if (added.length === 0) return { href, toast: null };
  const [only] = added;
  const name = added.length === 1 ? only?.name : undefined;
  return {
    href,
    toast: {
      kind: "added",
      message:
        name === undefined ? `Added ${added.length} bottles` : `Added ${name}`,
      undoLabel:
        name === undefined
          ? `Undo adding ${added.length} bottles`
          : `Undo adding ${name}`,
      rowIds: added.map((row) => row.id),
    },
  };
}
