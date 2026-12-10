/**
 * The shelf tile's verdict foot (fix round shelfa):
 * - F-126 (FR-10, Q-23): on a friend's shelf the tile shows the owner's
 *   rating, read-only and named for them; a tap on it writes nothing.
 * - F-128 (FR-9): your own tile's rate sheet is the one half-star scale and
 *   shows the true current value, never a rounded one.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1/items" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, prefetch: () => {} }),
  usePathname: () => "/cellars/c1/items",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/app/notify", () => ({
  notify: (message: string) => message,
}));

/** Every mutation the tile sends, by operation name. */
const sent: string[] = [];
const opName = (doc: unknown): string =>
  (doc as { definitions?: { name?: { value?: string } }[] }).definitions?.[0]
    ?.name?.value ?? "";
mock.module("urql", () => ({
  useQuery: ({ variables }: { variables: { itemId?: string } }) => [
    {
      fetching: false,
      data: {
        item: {
          __typename: "QueryItemSuccess",
          data: {
            __typename: "Beer",
            id: variables?.itemId,
            myReview: { id: "r0", score: 2 },
          },
        },
      },
    },
    () => {},
  ],
  useMutation: (doc: unknown) => [
    {},
    async () => {
      sent.push(opName(doc));
      return { data: undefined };
    },
  ],
  useClient: () => ({}),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ListTile, ShelfVisitorContext } = await import("./ListTile");
const { ListOverlayContext } = await import("./rate");
type Bottle = Parameters<typeof ListTile>[0]["bottle"];

const bottle: Bottle = {
  key: "b1",
  itemId: "i1",
  type: "BEER",
  name: "Demo Ale",
  maker: null,
  makerId: null,
  year: null,
  style: null,
  photoUrl: null,
  photoPlaceholder: null,
  plate: null,
  // The viewer's own rating, and the owner's: only one may show.
  rating: 2,
  ownerRating: 4.5,
  publicScore: null,
  publicCount: null,
  favorite: false,
  open: false,
  percent: 100,
  count: 1,
  match: null,
  note: null,
  noteDate: null,
  addedAt: null,
  href: "/cellars/c1/beers/b1",
};

/** Overlay writes the tile reaches; any call is a write. */
const overlayCalls: string[] = [];
const overlay = {
  set: (itemId: string, field: string) => {
    overlayCalls.push(`${field}:${itemId}`);
    return 1;
  },
  settle: () => {},
  drop: () => {},
};

const container = document.createElement("div");
document.body.append(container);
const root = createRoot(container);
let mount = 0;
const render = (given: Bottle, visitor: { ownerName: string | null } | null) =>
  act(async () =>
    root.render(
      <ListOverlayContext.Provider value={overlay}>
        <ShelfVisitorContext.Provider value={visitor}>
          <ListTile key={mount} bottle={given} onPeek={() => {}} />
        </ShelfVisitorContext.Provider>
      </ListOverlayContext.Provider>,
    ),
  );
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

describe("ListTile verdict foot", () => {
  beforeEach(() => {
    mount += 1;
    sent.length = 0;
    overlayCalls.length = 0;
  });

  test("F-126: a friend's tile shows the owner's rating, named for them, in ink-2", async () => {
    await render(bottle, { ownerName: "Sam" });
    const rating = container.querySelector(
      '[data-slot="cellar-tile-owner-rating"]',
    );
    assert.equal(rating?.getAttribute("aria-label"), "Sam's rating 4.5 stars");
    assert.match(rating?.textContent ?? "", /4\.5/);
    assert.doesNotMatch(container.textContent ?? "", /2\.0/);
    assert.equal(
      rating?.querySelector('[data-slot="stars"]')?.getAttribute("data-tone"),
      "other",
    );
    assert.equal(
      container.querySelector('[data-slot="cellar-tile-rate"]'),
      null,
    );
  });

  test("F-126: a tap on a friend's tile rating opens nothing and writes nothing", async () => {
    await render(bottle, { ownerName: "Sam" });
    const rating = container.querySelector(
      '[data-slot="cellar-tile-owner-rating"]',
    ) as HTMLElement | null;
    assert.ok(rating);
    await act(async () => rating.click());
    await settle();
    assert.equal(document.querySelector('[role="radiogroup"]'), null);
    assert.deepEqual(overlayCalls, []);
    assert.deepEqual(sent, []);
  });

  test("F-126: a friend's unrated item draws no stars, even when you rated it", async () => {
    await render({ ...bottle, ownerRating: null }, { ownerName: "Sam" });
    assert.equal(container.querySelector('[data-slot="stars"]'), null);
    assert.equal(
      container.querySelector('[data-slot="cellar-tile-rate"]'),
      null,
    );
  });

  test("F-128: your own tile's sheet is half stars and shows 4.5 as 4.5", async () => {
    await render({ ...bottle, rating: 4.5 }, null);
    const button = container.querySelector(
      '[data-slot="cellar-tile-rate"]',
    ) as HTMLElement | null;
    assert.equal(
      button?.getAttribute("aria-label"),
      "Your rating 4.5, change it",
    );
    await act(async () => button?.click());
    await settle();
    const radios = [
      ...document.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ];
    assert.deepEqual(
      radios.map((radio) => Number(radio.value)),
      [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5],
    );
    assert.deepEqual(
      radios.filter((radio) => radio.checked).map((radio) => radio.value),
      ["4.5"],
    );
  });
});
