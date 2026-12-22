/**
 * The Activity feed's chips and `/activity`'s URL for them (O-5, RA-19(2),
 * L47, H5-118). Pure, with no client import, so the server page and Me's hub
 * can read them (`feed.ts` re-exports them for the client parts).
 */
import type { VariablesOf } from "@/lib/api/graphql";
import type { HomeFriendsFeedQuery } from "./queries";

type FeedVariables = VariablesOf<typeof HomeFriendsFeedQuery>;
/** `friendsFeed(authors:)`: ALL, VIEWER or FRIENDS. */
export type FeedAuthors = NonNullable<FeedVariables["authors"]>;
/** `friendsFeed(kinds:)`'s element. */
export type FeedKind = NonNullable<FeedVariables["kinds"]>[number];

/**
 * The feed's chips (O-5, RA-19(2), L47): whose activity, mapped to
 * `friendsFeed(authors:)`. Home and `/activity` both read `ALL` first.
 */
export const AUTHOR_CHIPS = ["All", "You", "Friends"] as const;
export type AuthorChip = (typeof AUTHOR_CHIPS)[number];
export const AUTHORS_OF_CHIP = {
  All: "ALL",
  You: "VIEWER",
  Friends: "FRIENDS",
} as const satisfies Record<AuthorChip, FeedAuthors>;

/**
 * `/activity`'s kind chips (L47: they live there alone): what kind of thing
 * happened, mapped to `friendsFeed(kinds:)` so the filter pages with the
 * feed. "Had" is a logged drink (drawn "Checked in", {@link chipLabel});
 * "Rated" is every row with stars: the server adds the starred check-ins to
 * `REVIEWED` when check-ins are not asked for (HOME-8).
 */
export const ACTIVITY_CHIPS = [
  "All",
  "Rated",
  "Ranked",
  "Had",
  "Added",
] as const;
export type ActivityChip = (typeof ACTIVITY_CHIPS)[number];
export const KINDS_OF_CHIP = {
  All: [],
  Rated: ["REVIEWED"],
  Ranked: ["TIER_LISTED"],
  Had: ["CHECKED_IN"],
  Added: ["ADDED"],
} as const satisfies Record<ActivityChip, readonly FeedKind[]>;

/** A kind chip's word (HOME-9): the rows' own. The URL keeps `kind=had`. */
export const chipLabel = (chip: ActivityChip): string =>
  chip === "Had" ? "Checked in" : chip;

/**
 * `/activity`'s chips from its URL (H5-118): `?who=you|friends` and
 * `?kind=rated|ranked|had|added`, so a door can open the page already
 * narrowed (Me's check-ins tile: your own check-ins). Anything else is All.
 */
export const activityChipsOf = (params: {
  who?: string | string[];
  kind?: string | string[];
}): { author: AuthorChip; chip: ActivityChip } => {
  const pick = <T extends string>(
    value: string | string[] | undefined,
    from: readonly T[],
  ): T | undefined =>
    typeof value === "string"
      ? from.find((name) => name.toLowerCase() === value.toLowerCase())
      : undefined;
  return {
    author: pick(params.who, AUTHOR_CHIPS) ?? "All",
    chip: pick(params.kind, ACTIVITY_CHIPS) ?? "All",
  };
};

/** The `/activity` URL that opens on these chips; plain when both are All. */
export const activityHref = (
  author: AuthorChip,
  chip: ActivityChip,
): string => {
  const query = new URLSearchParams();
  if (author !== "All") query.set("who", author.toLowerCase());
  if (chip !== "All") query.set("kind", chip.toLowerCase());
  const search = query.toString();
  return search === "" ? "/activity" : `/activity?${search}`;
};
