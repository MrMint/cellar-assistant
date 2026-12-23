/**
 * What the `/me` hub reads beyond the session (D1, X18): the viewer's counts
 * (bottles, logs, places, tier lists), their own tier lists, pinned at the
 * top of Lists, and the friend requests waiting on them, for the badge on
 * Friends.
 *
 * Two documents, read side by side. Every part is optional to the page: a
 * failure in any renders what it would have shown anyway — no count row,
 * plain rows (`meHubFromResult`) — never an error over the hub. The counts
 * are their own document because `Viewer.counts` is a plain field: an error
 * there is a GraphQL error, which fails the whole operation, and it must not
 * take the pinned lists and the Friends badge down with it.
 */

import { friendsSinceLine } from "@/components/profile/adapter";
import type { TierListInsightsItem } from "@/components/tier-list/types";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql, type ResultOf } from "@/lib/api/graphql";

/** How many of the viewer's own tier lists sit pinned above "All tier lists". */
export const PINNED_TIER_LISTS = 3;

/** The API caps `first` at 100; past that the badge reads "99+". */
export const FRIEND_REQUESTS_PAGE = 100;

export const MeHubQuery = graphql(
  `
  query MeHub($pinned: Int!, $requests: Int!) {
    myTierLists(first: $pinned, section: MINE) {
      __typename
      ... on TierListConnection {
        totalCount
        edges {
          node {
            id
            name
            itemCount
          }
        }
      }
      ...ActorErrorFields
    }
    myFriendRequests(direction: INCOMING, first: $requests) {
      __typename
      ... on FriendRequestConnection {
        edges {
          node {
            id
            status
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** The header's count row (X18), read on its own — see the module doc. */
export const MeCountsQuery = graphql(`
  query MeCounts {
    me {
      id
      counts {
        bottles
        logs
        places
        tierLists
      }
    }
  }
`);

export type PinnedTierList = { id: string; name: string; itemCount: number };

/** `Viewer.counts` (X18): each the viewer's own. */
export type MeCounts = {
  bottles: number;
  logs: number;
  places: number;
  tierLists: number;
};

export type MeHubData = {
  /** The header's counts, or `null` when they could not be read. */
  counts?: MeCounts | null;
  /** The viewer's own tier lists, most recently changed first. */
  pinnedTierLists: PinnedTierList[];
  /** How many tier lists the viewer owns in all, when known. */
  tierListCount: number | null;
  /** Incoming friend requests still pending. */
  pendingFriendRequests: number;
};

export const EMPTY_ME_HUB: MeHubData = {
  counts: null,
  pinnedTierLists: [],
  tierListCount: null,
  pendingFriendRequests: 0,
};

/** The query's result → the hub's props. A failed half reads as empty. */
export const meHubFromResult = (
  data: ResultOf<typeof MeHubQuery> | null | undefined,
): MeHubData => {
  const lists = data?.myTierLists;
  const requests = data?.myFriendRequests;
  const listConnection =
    lists?.__typename === "TierListConnection" ? lists : null;
  return {
    counts: null,
    pinnedTierLists:
      listConnection?.edges.map(({ node }) => ({
        id: node.id,
        name: node.name,
        itemCount: node.itemCount,
      })) ?? [],
    tierListCount: listConnection?.totalCount ?? null,
    pendingFriendRequests:
      requests?.__typename === "FriendRequestConnection"
        ? requests.edges.filter(({ node }) => node.status === "PENDING").length
        : 0,
  };
};

/** `MeCounts`' result → the count row's numbers, or `null` (no row). */
export const meCountsFromResult = (
  data: ResultOf<typeof MeCountsQuery> | null | undefined,
): MeCounts | null => data?.me?.counts ?? null;

/** The badge's text: the count, capped where the page read stops. */
export const badgeText = (count: number): string =>
  count >= FRIEND_REQUESTS_PAGE ? `${FRIEND_REQUESTS_PAGE - 1}+` : `${count}`;

/** One tile of the header's count row: the number, and its noun. */
export type CountTile = { key: keyof MeCounts; value: number; noun: string };

const NOUNS: Record<keyof MeCounts, readonly [string, string]> = {
  bottles: ["bottle", "bottles"],
  logs: ["check-in", "check-ins"],
  places: ["place", "places"],
  tierLists: ["list", "lists"],
};

/**
 * The stat strip (Shell-Home Me, HOM-33): "225 bottles · 300 check-ins ·
 * 49 places · 5 lists", the board's nouns (WALK-13). A count of zero is not
 * shown, so a new account's Me has no row of zeros. Fixed order, so a cell
 * never moves when another one appears.
 */
export const countTiles = (counts: MeCounts | null | undefined): CountTile[] =>
  counts === null || counts === undefined
    ? []
    : (Object.keys(NOUNS) as (keyof MeCounts)[])
        .filter((key) => counts[key] > 0)
        .map((key) => {
          const [one, many] = NOUNS[key];
          return {
            key,
            value: counts[key],
            noun: counts[key] === 1 ? one : many,
          };
        });

/** Requests drawn as rows on the hub; the rest wait on Friends. */
export const REQUEST_ROWS = 3;

/** How far the "sent" count reads; past it the row says "20+ sent". */
export const SENT_REQUESTS_PAGE = 20;

/**
 * The hub's own extras (Shell-Home Me), a document of its own because the
 * shell reads `MeHubQuery` on every page for the Me badge: the Friends
 * count and the first friends the desktop column draws (H5C-me-1, 5 =
 * FRIEND_ROWS), the requests the viewer sent and is waiting on, and the requests
 * sent to the viewer, drawn as rows to answer in place. The pages are
 * literals, not variables: a variable `first` is costed at the cap
 * (`avatar.test.ts` runs its rule). 3 = REQUEST_ROWS, 20 = SENT_REQUESTS_PAGE.
 */
export const MeExtrasQuery = graphql(
  `
  query MeExtras {
    me {
      id
      profile {
        id
        displayName
        avatarUrl
      }
    }
    myFriends(first: 5) {
      __typename
      ... on FriendConnection {
        totalCount
        edges {
          node {
            since
            user {
              id
              displayName
              avatarUrl
            }
          }
        }
      }
      ...ActorErrorFields
    }
    sent: myFriendRequests(direction: OUTGOING, first: 20) {
      __typename
      ... on FriendRequestConnection {
        edges {
          node {
            id
            status
            user {
              id
              displayName
              avatarUrl
            }
          }
        }
      }
      ...ActorErrorFields
    }
    myFriendRequests(direction: INCOMING, first: 3) {
      __typename
      ... on FriendRequestConnection {
        edges {
          node {
            id
            status
            direction
            user {
              id
              displayName
              avatarUrl
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

export type HubRequest = {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
};

/** A person in the desktop Friends column (Home-desktop `me`). */
export type HubPerson = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  /** "Friends since March 2026", or "Request sent". */
  line: string;
};

/** Friends drawn in the desktop column; the rest are on Friends (See all). */
export const FRIEND_ROWS = 5;
/** Sent requests drawn after them. */
export const SENT_ROWS = 2;

export type MeExtras = {
  friends: number | null;
  /** Requests the viewer sent that are still pending, up to the page. */
  sent: number | null;
  /** Pending requests sent to the viewer, the only ones Accept can answer. */
  requests: HubRequest[];
  /**
   * H5C-me-1: the desktop column's people, friends then the requests the
   * viewer is waiting on (Home-desktop `me`). Empty when unread.
   */
  people: HubPerson[];
  /**
   * The viewer's saved name and picture. The session's copy can be a minute
   * old, so the header takes these first (PEOPLE-3). Null when unread.
   */
  profile: { displayName: string; avatarUrl: string | null } | null;
};

export const EMPTY_ME_EXTRAS: MeExtras = {
  friends: null,
  sent: null,
  requests: [],
  people: [],
  profile: null,
};

/** The extras' result → the hub's props; any failed part reads as absent. */
export const meExtrasFromResult = (
  data: ResultOf<typeof MeExtrasQuery> | null | undefined,
): MeExtras => {
  if (data === null || data === undefined) return EMPTY_ME_EXTRAS;
  const friends =
    data.myFriends.__typename === "FriendConnection" ? data.myFriends : null;
  const pendingSent =
    data.sent.__typename === "FriendRequestConnection"
      ? data.sent.edges.filter(({ node }) => node.status === "PENDING")
      : null;
  const sent = pendingSent?.length ?? null;
  const people: HubPerson[] = [
    ...(friends?.edges ?? []).slice(0, FRIEND_ROWS).map(({ node }) => ({
      userId: node.user.id,
      displayName: node.user.displayName,
      avatarUrl: node.user.avatarUrl ?? null,
      line: friendsSinceLine(String(node.since)),
    })),
    ...(pendingSent ?? []).slice(0, SENT_ROWS).map(({ node }) => ({
      userId: node.user.id,
      displayName: node.user.displayName,
      avatarUrl: node.user.avatarUrl ?? null,
      line: "Request sent",
    })),
  ];
  const requests =
    data.myFriendRequests.__typename === "FriendRequestConnection"
      ? data.myFriendRequests.edges
      : [];
  const profile = data.me?.profile ?? null;
  return {
    friends: friends?.totalCount ?? null,
    sent,
    people,
    profile:
      profile === null
        ? null
        : {
            displayName: profile.displayName,
            avatarUrl: profile.avatarUrl ?? null,
          },
    requests: requests
      .filter(
        ({ node }) =>
          node.status === "PENDING" && node.direction === "INCOMING",
      )
      .map(({ node }) => ({
        id: node.id,
        userId: node.user.id,
        displayName: node.user.displayName,
        avatarUrl: node.user.avatarUrl ?? null,
      })),
  };
};

/**
 * The Friends row's second line (Shell-Home Me): "3 friends · 1 sent", and
 * what is left to answer when there are more requests than rows. Empty when
 * nothing is known.
 */
export const friendsLine = ({
  friends,
  sent,
  moreRequests = 0,
}: {
  friends: number | null;
  sent: number | null;
  moreRequests?: number;
}): string => {
  const parts: string[] = [];
  if (friends !== null)
    parts.push(`${friends} ${friends === 1 ? "friend" : "friends"}`);
  if (sent !== null && sent > 0)
    parts.push(
      `${sent >= SENT_REQUESTS_PAGE ? `${SENT_REQUESTS_PAGE}+` : sent} sent`,
    );
  if (moreRequests > 0)
    parts.push(
      `${moreRequests} more ${moreRequests === 1 ? "request" : "requests"}`,
    );
  return parts.join(" · ");
};

/**
 * Me's "Your taste" numbers (Shell-Home Me): "149 ratings" on Taste profile
 * and "6 kinds tried" on Stamps. Read in the browser after the hub paints,
 * so the hub never waits on the stamps. The ratings are
 * `Viewer.counts.ratings` (H5-142, F-142): plain SQL with the taste
 * profile's own rule, so Me no longer wakes the model-backed `tasteProfile`
 * just to count.
 */
export const MeTasteQuery = graphql(
  `
  query MeTaste($timeZone: String!) {
    me {
      id
      counts {
        ratings
      }
    }
    breadthStamps {
      __typename
      ... on BreadthStamps {
        types {
          count
        }
      }
      ...ActorErrorFields
    }
    recapPeriods(kind: MONTH, timeZone: $timeZone) {
      __typename
      ... on QueryRecapPeriodsSuccess {
        data
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

export type MeTaste = {
  /** How many ratings the profile is drawn from, or null when unread. */
  ratings: number | null;
  /** Distinct kinds of drink tried (the TYPES stamp's count), or null. */
  kinds: number | null;
  /** The months with a recap, newest first, or null when unread. */
  recapMonths: readonly string[] | null;
};

export const meTasteFromResult = (
  data: ResultOf<typeof MeTasteQuery> | null | undefined,
): MeTaste => ({
  ratings: data?.me?.counts.ratings ?? null,
  kinds:
    data?.breadthStamps.__typename === "BreadthStamps"
      ? (data.breadthStamps.types?.count ?? 0)
      : null,
  recapMonths:
    data?.recapPeriods.__typename === "QueryRecapPeriodsSuccess"
      ? data.recapPeriods.data
      : null,
});

/**
 * "149 ratings, check-ins included"; nothing when unread. The count takes
 * scores given in check-ins too (decisions.md, "What counts as a rating"),
 * and Top rated does not, so it says so (FRESH-31).
 */
export const ratingsLine = (ratings: number | null): string | undefined =>
  ratings === null
    ? undefined
    : `${ratings} ${ratings === 1 ? "rating" : "ratings"}, check-ins included`;

/** "6 kinds tried"; nothing when unread or none yet. */
export const kindsLine = (kinds: number | null): string | undefined =>
  kinds === null || kinds === 0
    ? undefined
    : `${kinds} ${kinds === 1 ? "kind" : "kinds"} tried`;

/**
 * The Palate passport and its badges on Me's Stamps page (LST-22, RA-18:
 * they left the place list's Insights for Me). Drawn from every place the
 * viewer has ranked on their own place lists: the first ten lists, a
 * hundred entries each (10 × 100 rows, well under the row limit).
 */
export const MePassportQuery = graphql(
  `
  query MePassport {
    myTierLists(first: 10, section: MINE) {
      __typename
      ... on TierListConnection {
        edges {
          node {
            id
            listType
            items(first: 100) {
              edges {
                node {
                  id
                  band
                  place {
                    id
                    name
                    displayName
                    countryCode
                    region
                    primaryCategory
                  }
                }
              }
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * The passport's entries: each place once, at the best band any of the
 * viewer's place lists gives it. Item lists and failed reads add nothing;
 * null when the read failed (no passport drawn rather than an empty one).
 */
export const passportItemsFromResult = (
  data: ResultOf<typeof MePassportQuery> | null | undefined,
): TierListInsightsItem[] | null => {
  const lists = data?.myTierLists;
  if (lists?.__typename !== "TierListConnection") return null;
  const byPlace = new Map<string, TierListInsightsItem>();
  for (const { node: list } of lists.edges) {
    if (list.listType !== "place") continue;
    for (const { node } of list.items.edges) {
      const place = node.place;
      if (place === null || place === undefined) continue;
      const held = byPlace.get(place.id);
      if (held !== undefined && held.band >= node.band) continue;
      byPlace.set(place.id, {
        id: place.id,
        band: node.band,
        name: place.displayName ?? place.name,
        countryCode: place.countryCode ?? null,
        region: place.region ?? null,
        primaryCategory: place.primaryCategory ?? null,
      });
    }
  }
  return Array.from(byPlace.values());
};

/** SDL `PermissionType`: who sees a cellar. */
export type CellarPrivacy = "PRIVATE" | "FRIENDS" | "PUBLIC";

/**
 * Settings (Shell-Me 12) beyond this device: the account's default cellar
 * privacy (FR-21, H-126) and this month's AI and Places use (FR-22, H-132).
 * F-61: `SETTINGS_QUOTA_PAGE` asks for every row `myAiQuota` has (one per AI
 * meter, generative and decision, plus Places: 22 today), with room to grow.
 */
export const SettingsQuery = graphql(
  `
  query Settings {
    me {
      id
      settings {
        defaultCellarPrivacy
      }
    }
    myAiQuota(first: 50) {
      __typename
      ... on AiQuotaConnection {
        edges {
          node {
            kind
            service
            used
            limit
            resetsAt
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * "Who sees your cellars" (FR-21): the privacy a NEW cellar gets when it is
 * made without one. It never changes a cellar that already exists.
 */
export const SetDefaultCellarPrivacyMutation = graphql(
  `
  mutation SetDefaultCellarPrivacy($privacy: PermissionType!) {
    setDefaultCellarPrivacy(privacy: $privacy) {
      __typename
      ... on UserSettings {
        defaultCellarPrivacy
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** One allowance's use: calls counted of the cap, summed over its rows. */
export type Use = { used: number; limit: number };

const GROUPED = new Intl.NumberFormat("en-US");

/**
 * Usage's value (W3-13): "2,143 of 56,200", grouped the same on the
 * server and the client.
 */
export const usageLine = ({ used, limit }: Use): string =>
  `${GROUPED.format(used)} of ${GROUPED.format(limit)}`;

/**
 * One wording for each Account row (W3-13), on Me and on Settings, in the
 * board's words (FR-1): Settings holds theme, sound and units; Edit profile
 * the name, the picture and the sign-in email (shown, not changed there).
 */
export const SETTINGS_LINE = "Theme, sound, units";
export const EDIT_PROFILE_LINE = "Name, photo, email";

/**
 * F-61: the page `SettingsQuery` asks `myAiQuota` for, kept in the query text
 * (gql.tada needs a literal); `me-hub-data.test.ts` checks the two agree.
 */
export const SETTINGS_QUOTA_PAGE = 50;

/** One decision meter (FR-3): its own cap, listed apart from the AI figure. */
export type CheckUse = Use & { kind: string; label: string };

/**
 * The decision meters' names on Settings. A meter not named here still shows,
 * under its seam name with the underscores spaced.
 */
const CHECK_LABELS: Readonly<Record<string, string>> = {
  photo_decision: "Sorting photos",
  label_decision: "Label questions",
  suggestion_decision: "Suggestion checks",
  menu_match_decision: "Menu matching",
  place_review_decision: "Place review checks",
  flavour_tag_decision: "Flavor tags",
  flavour_profile_decision: "Flavor profile",
  duplicate_decision: "Duplicate checks",
  recipe_decision: "Recipe checks",
};

const DECISION_SUFFIX = "_decision";

/** `ai_model/photo_decision` → `photo_decision`; null for any other kind. */
const decisionSeamOf = (kind: string): string | null => {
  const seam = kind.slice(kind.indexOf("/") + 1);
  return seam.endsWith(DECISION_SUFFIX) ? seam : null;
};

const checkLabel = (seam: string): string => {
  const known = CHECK_LABELS[seam];
  if (known !== undefined) return known;
  const words = seam.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export type SettingsData = {
  /** Null until read (or when the read failed): the row shows no value. */
  defaultCellarPrivacy: CellarPrivacy | null;
  /**
   * FR-22: AI use and Places use side by side; null where there is no row.
   * `ai` is the generative seams together (what it meant before FR-3);
   * `checks` is each decision meter on its own line, so a refusal by one of
   * them has a visible reason (F-61).
   */
  usage: { ai: Use | null; places: Use | null; checks: CheckUse[] };
};

export const EMPTY_SETTINGS: SettingsData = {
  defaultCellarPrivacy: null,
  usage: { ai: null, places: null, checks: [] },
};

const sumOf = (rows: readonly Use[]): Use | null =>
  rows.length === 0
    ? null
    : rows.reduce(
        (sum, row) => ({
          used: sum.used + row.used,
          limit: sum.limit + row.limit,
        }),
        { used: 0, limit: 0 },
      );

/**
 * The Settings read → its rows. AI use is the generative seams together;
 * each decision meter (`*_decision`) is its own row (F-61, FR-3); Places is
 * its one `GOOGLE_PLACES` row (F-230). A refused quota read leaves Usage out
 * rather than showing zeros.
 */
export const settingsFromResult = (
  data: ResultOf<typeof SettingsQuery> | null | undefined,
): SettingsData => {
  if (data === null || data === undefined) return EMPTY_SETTINGS;
  const rows =
    data.myAiQuota.__typename === "AiQuotaConnection"
      ? data.myAiQuota.edges.map((edge) => edge.node)
      : [];
  const ai = rows.filter((row) => row.service !== "GOOGLE_PLACES");
  const checks = ai.flatMap((row) => {
    const seam = decisionSeamOf(row.kind);
    return seam === null
      ? []
      : [
          {
            kind: row.kind,
            label: checkLabel(seam),
            used: row.used,
            limit: row.limit,
          },
        ];
  });
  return {
    defaultCellarPrivacy: data.me?.settings.defaultCellarPrivacy ?? null,
    usage: {
      ai: sumOf(ai.filter((row) => decisionSeamOf(row.kind) === null)),
      places: sumOf(rows.filter((row) => row.service === "GOOGLE_PLACES")),
      checks,
    },
  };
};
