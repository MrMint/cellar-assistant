import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { print } from "graphql";
import {
  badgeText,
  countTiles,
  EMPTY_ME_EXTRAS,
  EMPTY_ME_HUB,
  friendsLine,
  MeExtrasQuery,
  MeTasteQuery,
  meCountsFromResult,
  meExtrasFromResult,
  meHubFromResult,
  meTasteFromResult,
  SETTINGS_QUOTA_PAGE,
  SettingsQuery,
  settingsFromResult,
} from "./me-hub-data";

describe("Me's taste numbers (H5-142, F-142)", () => {
  test("the ratings are Viewer.counts.ratings; the AI-backed tasteProfile is not read", () => {
    const text = print(MeTasteQuery);
    assert.doesNotMatch(text, /tasteProfile/);
    assert.match(text, /counts\s*\{\s*ratings\s*\}/);
    assert.deepEqual(
      meTasteFromResult({
        me: { id: "u1", counts: { ratings: 149 } },
        breadthStamps: { __typename: "BreadthStamps", types: { count: 6 } },
        recapPeriods: {
          __typename: "QueryRecapPeriodsSuccess",
          data: ["2026-11"],
        },
      } as Parameters<typeof meTasteFromResult>[0]),
      { ratings: 149, kinds: 6, recapMonths: ["2026-11"] },
    );
    assert.deepEqual(meTasteFromResult(null), {
      ratings: null,
      kinds: null,
      recapMonths: null,
    });
  });
});

describe("meHubFromResult", () => {
  test("pinned lists, their total, and only PENDING incoming requests", () => {
    const data = meHubFromResult({
      myTierLists: {
        __typename: "TierListConnection",
        totalCount: 5,
        edges: [{ node: { id: "t1", name: "Reds", itemCount: 3 } }],
      },
      myFriendRequests: {
        __typename: "FriendRequestConnection",
        edges: [
          { node: { id: "r1", status: "PENDING" } },
          { node: { id: "r2", status: "ACCEPTED" } },
          { node: { id: "r3", status: "PENDING" } },
        ],
      },
    } as unknown as Parameters<typeof meHubFromResult>[0]);
    assert.deepEqual(data, {
      counts: null,
      pinnedTierLists: [{ id: "t1", name: "Reds", itemCount: 3 }],
      tierListCount: 5,
      pendingFriendRequests: 2,
    });
  });

  test("a failed half reads as empty, not as an error", () => {
    const data = meHubFromResult({
      myTierLists: { __typename: "InternalError", message: "x" },
      myFriendRequests: { __typename: "ForbiddenError", message: "x" },
    } as unknown as Parameters<typeof meHubFromResult>[0]);
    assert.deepEqual(data, EMPTY_ME_HUB);
    assert.deepEqual(meHubFromResult(null), EMPTY_ME_HUB);
  });
});

describe("meCountsFromResult", () => {
  test("the viewer's counts, or null when there is no viewer or no data", () => {
    const counts = { bottles: 4, logs: 9, places: 2, tierLists: 5 };
    assert.deepEqual(meCountsFromResult({ me: { id: "u1", counts } }), counts);
    assert.equal(meCountsFromResult({ me: null }), null);
    assert.equal(meCountsFromResult(null), null);
  });
});

describe("countTiles", () => {
  test("names each noun, singular at one, in a fixed order", () => {
    assert.deepEqual(
      countTiles({ bottles: 53, logs: 1, places: 14, tierLists: 2 }).map(
        (tile) => `${tile.value} ${tile.noun}`,
      ),
      ["53 bottles", "1 check-in", "14 places", "2 lists"],
    );
  });

  test("a zero count is not a tile; nothing known is no row", () => {
    assert.deepEqual(
      countTiles({ bottles: 0, logs: 3, places: 0, tierLists: 1 }).map(
        (tile) => tile.key,
      ),
      ["logs", "tierLists"],
    );
    assert.deepEqual(
      countTiles({ bottles: 0, logs: 0, places: 0, tierLists: 0 }),
      [],
    );
    assert.deepEqual(countTiles(null), []);
  });
});

describe("badgeText", () => {
  test("the count, capped where the read stops", () => {
    assert.equal(badgeText(1), "1");
    assert.equal(badgeText(42), "42");
    assert.equal(badgeText(100), "99+");
  });
});

describe("meExtrasFromResult", () => {
  const someone = { id: "u7", displayName: "Someone", avatarUrl: null };
  const result = (requests: unknown[], sent: unknown[] = []) =>
    ({
      myFriends: { __typename: "FriendConnection", totalCount: 3 },
      sent: { __typename: "FriendRequestConnection", edges: sent },
      myFriendRequests: {
        __typename: "FriendRequestConnection",
        edges: requests,
      },
    }) as unknown as Parameters<typeof meExtrasFromResult>[0];

  test("friends, and only the viewer's sent requests still pending", () => {
    const extras = meExtrasFromResult(
      result(
        [],
        [
          { node: { id: "s1", status: "PENDING", user: someone } },
          { node: { id: "s2", status: "DECLINED", user: someone } },
        ],
      ),
    );
    assert.equal(extras.friends, 3);
    assert.equal(extras.sent, 1);
  });

  test("Accept is offered only on a pending request someone sent the viewer", () => {
    // An outgoing request is the viewer's own: accepting it would make a
    // friendship the other person never agreed to (the wrong write).
    const extras = meExtrasFromResult(
      result([
        {
          node: {
            id: "in",
            status: "PENDING",
            direction: "INCOMING",
            user: { id: "u1", displayName: "Test Two", avatarUrl: null },
          },
        },
        {
          node: {
            id: "out",
            status: "PENDING",
            direction: "OUTGOING",
            user: { id: "u2", displayName: "Someone", avatarUrl: null },
          },
        },
        {
          node: {
            id: "done",
            status: "ACCEPTED",
            direction: "INCOMING",
            user: { id: "u3", displayName: "Other", avatarUrl: null },
          },
        },
      ]),
    );
    assert.deepEqual(
      extras.requests.map((request) => request.id),
      ["in"],
    );
  });

  test("a failed read is no counts and no requests, never an error", () => {
    const extras = meExtrasFromResult(null);
    assert.deepEqual(extras, EMPTY_ME_EXTRAS);
  });

  test("H5C-me-1: the Friends column's people, read, not only their count", () => {
    const extras = meExtrasFromResult({
      ...result(
        [],
        [
          {
            node: {
              id: "s1",
              status: "PENDING",
              user: { id: "u9", displayName: "Theo", avatarUrl: null },
            },
          },
          {
            node: {
              id: "s2",
              status: "DECLINED",
              user: { id: "u8", displayName: "Gone", avatarUrl: null },
            },
          },
        ],
      ),
      myFriends: {
        __typename: "FriendConnection",
        totalCount: 3,
        edges: [
          {
            node: {
              since: "2026-03-02T00:00:00.000Z",
              user: { id: "u2", displayName: "Maya", avatarUrl: "/m.png" },
            },
          },
        ],
      },
    } as unknown as Parameters<typeof meExtrasFromResult>[0]);
    assert.deepEqual(extras.people, [
      {
        userId: "u2",
        displayName: "Maya",
        avatarUrl: "/m.png",
        line: "Friends since Mar 2026",
      },
      {
        userId: "u9",
        displayName: "Theo",
        avatarUrl: null,
        line: "Request sent",
      },
    ]);
  });

  test("H5C-me-1: the read asks for people, a page the column draws", () => {
    const source = print(MeExtrasQuery);
    assert.match(source, /myFriends\(first: 5\)/);
    assert.match(source, /edges\s*{\s*node\s*{\s*since\s*user\s*{/);
  });
});

describe("friendsLine", () => {
  test("the board's line: friends, then sent", () => {
    assert.equal(friendsLine({ friends: 3, sent: 1 }), "3 friends · 1 sent");
    assert.equal(friendsLine({ friends: 1, sent: 0 }), "1 friend");
    assert.equal(friendsLine({ friends: null, sent: null }), "");
    assert.equal(
      friendsLine({ friends: 2, sent: 20, moreRequests: 1 }),
      "2 friends · 20+ sent · 1 more request",
    );
  });
});

describe("settingsFromResult usage (F-61)", () => {
  // As `myQuota` answers today: twelve generative meters, nine decision
  // meters, then Places, 22 rows.
  const GENERATIVE = [
    "embedding",
    "flavour_tags",
    "image_embedding",
    "image_search",
    "item_defaults",
    "item_suggestions",
    "menu_extraction",
    "menu_match",
    "place_review",
    "recipe_photo",
    "taste_phrase",
    "tier_list_insights",
  ];
  const DECISIONS = [
    "photo_decision",
    "label_decision",
    "suggestion_decision",
    "menu_match_decision",
    "place_review_decision",
    "flavour_tag_decision",
    "flavour_profile_decision",
    "duplicate_decision",
    "recipe_decision",
  ];
  const node = (
    kind: string,
    service: string,
    used: number,
    limit: number,
  ) => ({
    node: {
      kind,
      service,
      used,
      limit,
      resetsAt: "2027-01-01T00:00:00.000Z",
    },
  });
  const rows = [
    ...GENERATIVE.map((seam) => node(`ai_model/${seam}`, "AI_MODEL", 1, 10)),
    ...DECISIONS.map((seam) =>
      node(
        `ai_model/${seam}`,
        "AI_MODEL",
        seam === "photo_decision" ? 15 : 2,
        15,
      ),
    ),
    node("google_places", "GOOGLE_PLACES", 30, 500),
  ];
  const data = {
    me: { id: "me", settings: { defaultCellarPrivacy: "PRIVATE" } },
    myAiQuota: { __typename: "AiQuotaConnection", edges: rows },
  } as unknown as Parameters<typeof settingsFromResult>[0];

  test("the query asks for every row the server has", () => {
    assert.ok(rows.length <= SETTINGS_QUOTA_PAGE);
    assert.match(
      print(SettingsQuery),
      new RegExp(`myAiQuota\\(first: ${SETTINGS_QUOTA_PAGE}\\)`),
    );
  });

  test("Places keeps its row behind 21 AI meters", () => {
    assert.deepEqual(settingsFromResult(data).usage.places, {
      used: 30,
      limit: 500,
    });
  });

  test("AI is the generative meters only, as before FR-3", () => {
    assert.deepEqual(settingsFromResult(data).usage.ai, {
      used: 12,
      limit: 120,
    });
  });

  test("each decision meter is its own row, so the one at its limit is named", () => {
    const { checks } = settingsFromResult(data).usage;
    assert.equal(checks.length, DECISIONS.length);
    const full = checks.filter((check) => check.used >= check.limit);
    assert.deepEqual(
      full.map((check) => [check.kind, check.label]),
      [["ai_model/photo_decision", "Sorting photos"]],
    );
    assert.ok(checks.every((check) => !check.label.includes("_")));
  });
});
