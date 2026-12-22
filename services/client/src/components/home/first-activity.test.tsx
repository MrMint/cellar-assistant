/**
 * START-16: a new person's phone Home draws Activity only once they have a
 * friend; from `lg` it is always there (`home-empty`).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

let friends: number | null = 0;
mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async () => {
    if (friends === null) throw new Error("down");
    return {
      me: null,
      myFriends: { __typename: "FriendConnection", totalCount: friends },
    };
  },
}));
const { FirstActivity } = await import("./sections");

const boxFor = async (count: number | null) => {
  friends = count;
  return renderToStaticMarkup(await FirstActivity({ children: "rows" }));
};

describe("a new person's Activity on a phone (START-16)", () => {
  test("shown with a friend, desktop only without one or when the read fails", async () => {
    assert.equal(await boxFor(1), '<div class="contents">rows</div>');
    const desktopOnly = '<div class="hidden lg:contents">rows</div>';
    assert.equal(await boxFor(0), desktopOnly);
    assert.equal(await boxFor(null), desktopOnly);
  });
});
