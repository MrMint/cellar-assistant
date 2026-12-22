/**
 * A friend row's second line (F-51, the Friends board): the newest thing you
 * may see them do, "Ranked Demo Pinot #1 · 2h ago". Null with none, and the
 * row falls back to "Friends since".
 */
import { formatDistance } from "@/lib/items/distance";

export type FriendActivity = {
  readonly kind: "ADDED" | "CHECKED_IN" | "REVIEWED" | "TIER_LISTED";
  readonly occurredAt: string;
  readonly rank: number | null;
  readonly item: { readonly name: string } | null;
  readonly place: {
    readonly name: string;
    readonly displayName?: string | null;
  } | null;
  /** A check-in's entry: a drink made from a recipe has no item. */
  readonly checkIn?: {
    readonly recipe: { readonly name: string } | null;
  } | null;
};

const VERB = {
  ADDED: "Added",
  CHECKED_IN: "Checked in",
  REVIEWED: "Rated",
  TIER_LISTED: "Ranked",
} as const;

export const friendActivityLine = (
  activity: FriendActivity | null,
  now: number | null,
): string | null => {
  if (activity === null) return null;
  const subject =
    activity.item?.name ??
    (activity.place === null
      ? null
      : (activity.place.displayName ?? activity.place.name));
  // A check-in names an item or a recipe; a recipe since deleted has no name.
  const made = activity.kind === "CHECKED_IN" && activity.item === null;
  const what = [
    made ? "Made" : VERB[activity.kind],
    made ? (activity.checkIn?.recipe?.name ?? "a recipe") : subject,
    activity.kind === "TIER_LISTED" && activity.rank !== null
      ? `#${activity.rank}`
      : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" ");
  const ago = now === null ? "" : formatDistance(activity.occurredAt, now);
  return ago === "" ? what : `${what} · ${ago} ago`;
};
