/**
 * CELLAR-21: a cellar's card says who can look and where it is. A friend's
 * card says nothing about who can, and a place only when the server sent one:
 * it answers null to a viewer who may not see it (cellar-actor.test.ts, "a
 * viewer who may not see the owner's unshared place reads no place").
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToString } from "react-dom/server";
import { CellarIndexCard } from "./CellarIndexCard";
import { indexCardFromNode } from "./index-card";

const node = (place: unknown) =>
  ({
    id: "c1",
    name: "The long shelf in the back of the lake house garage",
    privacy: "FRIENDS",
    place,
    createdBy: {
      __typename: "User",
      id: "sam",
      name: "Sam",
      displayName: "Sam",
      image: null,
    },
    createdById: "sam",
    coOwnerIds: [],
    coOwners: [],
    itemCounts: { beer: 1, wine: 0, spirit: 0, coffee: 0, tea: 0, sake: 0 },
  }) as never;
const lake = {
  __typename: "Place",
  id: "p1",
  name: "Lake house",
  displayName: null,
};
const line = (place: unknown, viewer: string) => {
  const html = renderToString(
    <CellarIndexCard card={indexCardFromNode(node(place), viewer)} />,
  );
  return (
    html
      .match(/data-slot="cellar-access"[^>]*>(.*?)<\/(?:p|span|div)>/)?.[1]
      ?.split(/<[^>]*>/)
      .join("") ?? null
  );
};

describe("a cellar card's access line", () => {
  test("the owner reads who can look, and where", () => {
    assert.equal(line(lake, "sam"), "Your friends can look · Lake house");
    assert.equal(line(null, "sam"), "Your friends can look");
  });

  test("a friend reads the place only when the server sent it", () => {
    assert.equal(line(lake, "alex"), "Lake house");
    assert.equal(line(null, "alex"), null);
  });
});
