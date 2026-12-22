/**
 * R-55: Remove friend's dialog names all that goes. What the server hides from
 * someone who is no longer a friend (`packages/policy`): their check-ins
 * (`canSeeCheckIn`), and their FRIENDS cellars, lists and recipes.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";

type Owned = {
  id: string;
  name: string;
  createdById: string;
  coOwnerIds: string[];
};
let owned: { cellars: Owned[]; more?: boolean } | null = null;
let asked = "";
const realUrql = { ...(await import("urql")) };
mock.module("urql", () => ({
  ...realUrql,
  useQuery: ({ query }: { query: unknown }) => {
    asked = realUrql.stringifyDocument(query as never);
    return [
      {
        fetching: owned === null,
        data:
          owned === null
            ? undefined
            : {
                myCellars: {
                  __typename: "CellarConnection",
                  pageInfo: { hasNextPage: owned.more === true },
                  edges: owned.cellars.map((node) => ({ node })),
                },
              },
      },
      () => {},
    ];
  },
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => "/users/u-2",
  useSearchParams: () => new URLSearchParams(),
}));
let description = "";
mock.module("@/components/app/ConfirmSheet", () => ({
  ConfirmSheet: (props: { description: string }) => {
    description = props.description;
    return null;
  },
}));
const { RemoveFriend } = await import("./RemoveFriend");

const GOES =
  "You stop seeing each other’s check-ins, and friends-only cellars, lists and recipes.";
const said = (answer: typeof owned) => {
  owned = answer;
  renderToStaticMarkup(
    <Provider value={new Client({ url: "http://test.invalid", exchanges: [] })}>
      <RemoveFriend userId="u-2" name="Maya" />
    </Provider>,
  );
  return description;
};
const cellar = (name: string, createdById: string, coOwnerIds: string[]) => ({
  id: name,
  name,
  createdById,
  coOwnerIds,
});

test("the dialog names check-ins, cellars, lists and recipes", () => {
  const mine = [cellar("Attic", "me", []), cellar("Shed", "me", ["u-3"])];
  assert.equal(said({ cellars: [] }), GOES);
  assert.equal(said({ cellars: mine }), GOES, "someone else's is not theirs");
});

test("i-lists-5: a cellar you both own is named, whoever made it", () => {
  const words = said({
    cellars: [
      cellar("Home Cellar", "me", ["u-2"]),
      cellar("Maya’s", "u-2", ["me"]),
      cellar("The club", "u-3", ["me", "u-2"]),
      cellar("Attic", "me", ["u-3"]),
    ],
  });
  assert.equal(
    words,
    `${GOES} You and Maya still own Home Cellar, Maya’s, and The club together. To change that, open Edit cellar there.`,
  );
});

test("i-lists-5: while it is not known, the words are still true", () => {
  const maybe = `${GOES} A cellar you both own stays shared until you change that in Edit cellar.`;
  assert.equal(said(null), maybe);
  assert.equal(said({ cellars: [], more: true }), maybe);
});

test("i-lists-5: it reads the viewer's own cellars only", () => {
  said({ cellars: [] });
  assert.match(asked, /myCellars\([^)]*section: MINE/);
  assert.doesNotMatch(asked, /friendProfile|user\(/);
});
