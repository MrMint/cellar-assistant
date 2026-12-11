/**
 * Render tests for L2's list screens (Social-Lists board): the index card,
 * the New list / List details form, and the guards that keep a write from
 * being offered to someone who may not make it. Fixtures are demo-seed names.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, createRequest, Provider, ssrExchange } from "urql";
import { TooltipProvider } from "@/components/ui/tooltip";
import { stripStyleBlocks, textOf } from "@/test-support/markup";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/tier-lists",
  useSearchParams: () => new URLSearchParams(),
}));

const { ListCard } = await import("./lists/ListCard");
const { TierListForm } = await import("./TierListForm");
const { TierListTemplatesQuery } = await import("./queries");
const { ListDetailsSheet } = await import("./lists/ListSheets");
const { tierListOptionsFor } = await import("./adapter");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
// `TooltipProvider` stands in for the app's own (`AppClientProviders`).
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(
      <Provider value={client}>
        <TooltipProvider>{node}</TooltipProvider>
      </Provider>,
    ),
  );

const entry = (
  id: string,
  band: number,
  position: number,
  url?: string,
  placeholder: string | null = null,
) => ({
  id,
  band,
  position,
  entryType: "BEER",
  item: {
    __typename: "Beer" as const,
    id: `item-${id}`,
    type: "BEER",
    name: id,
    images: {
      edges:
        url === undefined
          ? []
          : [
              {
                node: {
                  id: `img-${id}`,
                  placeholder,
                  file: { id: `f-${id}`, url },
                },
              },
            ],
    },
  },
  place: null,
});

const card = (overrides: Record<string, unknown> = {}) =>
  ({
    __typename: "TierList",
    id: "tl-1",
    name: "Beers, ranked",
    privacy: "FRIENDS",
    listType: "beer",
    itemCount: 4,
    contentUpdatedAt: "2026-09-13T10:00:00.000Z",
    createdById: "me",
    createdBy: { id: "me", displayName: "Test", avatarUrl: null },
    top: {
      edges: [
        { node: entry("a", 5, 0, "https://files.example/a.jpg") },
        { node: entry("b", 5, 1) },
        { node: entry("c", 4, 0) },
        { node: entry("d", 2, 0) },
      ],
    },
    // F-85 / H-131: entries per band, bottom band first (5, 5, 4, 2).
    bandCounts: [0, 0, 1, 0, 1, 2],
    ...overrides,
  }) as never;

describe("ListCard: photo strip placeholder", () => {
  const top = (placeholder: string | null) => ({
    edges: ["a", "b", "c", "d"].map((id, i) => ({
      node: entry(id, 5, i, `https://files.example/${id}.jpg`, placeholder),
    })),
  });

  test("an item photo's stored placeholder blurs in under it", () => {
    const html = render(
      <ListCard list={card({ top: top("png;base64,AAAA") })} mine />,
    );
    assert.match(
      html,
      /background-image:url\(&quot;data:image\/png;base64,AAAA/,
    );
  });

  test("no placeholder, no background", () => {
    const html = render(<ListCard list={card({ top: top(null) })} mine />);
    assert.doesNotMatch(html, /background-image/);
  });
});

describe("ListCard: yours (Social-Lists 01)", () => {
  const html = render(<ListCard list={card()} mine />);

  test("the whole card links to the list, by name", () => {
    assert.match(html, /href="\/tier-lists\/tl-1"/);
    assert.match(textOf(html), /Beers, ranked/);
  });

  test("privacy word · count, then the top three names (LST-50)", () => {
    const text = textOf(html);
    assert.match(text, /Friends · 4 beers/);
    assert.match(text, /a · b · c/);
    assert.doesNotMatch(text, /Sep 13/);
  });

  test("no photo strip unless the top four all have a photo (LST-49)", () => {
    // The fixture's top four: one photo, three without.
    assert.doesNotMatch(html, /files\.example/);
    assert.doesNotMatch(html, /data-slot="rank-chip"/);
  });

  test("the photo strip: four photos, four cells, each with its rank chip", () => {
    const full = render(
      <ListCard
        list={card({
          top: {
            edges: ["a", "b", "c", "d"].map((id, i) => ({
              node: entry(id, 5, i, `https://files.example/${id}.jpg`),
            })),
          },
        })}
        mine
      />,
    );
    // Through the optimiser, at a strip cell's width.
    assert.match(
      full,
      /src="\/_next\/image\?url=https%3A%2F%2Ffiles\.example%2Fa\.jpg&amp;w=\d+/,
    );
    for (const rank of [1, 2, 3, 4]) {
      assert.match(full, new RegExp(`>#${rank}<`));
    }
  });

  test("an empty list: Private · Empty, no bar (LST-51, FR-7)", () => {
    const empty = render(
      <ListCard
        list={card({
          privacy: "PRIVATE",
          itemCount: 0,
          top: { edges: [] },
          bandCounts: [0, 0, 0, 0, 0, 0],
        })}
        mine
      />,
    );
    assert.match(textOf(empty), /Private · Empty/);
    assert.doesNotMatch(empty, /data-slot="band-strip"/);
  });

  test("the five-band bar: every band, an empty one as a stub", () => {
    const bands = [...html.matchAll(/data-band="(\d)"/g)]
      .map((m) => m[1])
      .filter((_, i, all) => i >= all.length - 5);
    assert.deepEqual(bands, ["5", "4", "3", "2", "1"]);
    assert.doesNotMatch(html, /data-slot="band-strip-rest"/);
  });

  test("a list past 100 entries is counted whole: no neutral rest", () => {
    const long = render(
      <ListCard
        list={card({ itemCount: 113, bandCounts: [0, 10, 20, 30, 40, 13] })}
        mine
      />,
    );
    assert.doesNotMatch(long, /data-slot="band-strip-rest"/);
    assert.match(long, /style="flex-grow:40"/);
    assert.match(textOf(long), /113 beers/);
  });
});

describe("ListCard: someone else's (compact)", () => {
  const html = render(
    <ListCard
      list={card({
        id: "tl-2",
        name: "Fridge favorites",
        createdById: "u2",
        createdBy: { id: "u2", displayName: "Test Two", avatarUrl: null },
        itemCount: 6,
      })}
      mine={false}
    />,
  );
  test("owner · count, no photo strip", () => {
    assert.match(textOf(html), /Test Two · 6 beers/);
    assert.doesNotMatch(html, /files\.example/);
    assert.match(html, /href="\/tier-lists\/tl-2"/);
  });
});

describe("TierListForm (Social-Lists 25, 08)", () => {
  test("New list: Kind chips in order, Name, Description, Who can see it", () => {
    const html = render(
      <TierListForm onSubmitted={() => {}} onCancel={() => {}} />,
    );
    const text = textOf(html);
    for (const label of ["Kind", "Name", "Description", "Who can see it"]) {
      assert.match(text, new RegExp(label));
    }
    const kinds = [
      "Places",
      "Beers",
      "Wines",
      "Spirits",
      "Coffees",
      "Teas",
      "Sake",
    ];
    const at = kinds.map((kind) => html.indexOf(`>${kind}<`));
    assert.ok(
      at.every((index, i) => index > (at[i - 1] ?? -1)),
      "kind order",
    );
    for (const option of ["Private", "Friends", "Public"]) {
      assert.match(html, new RegExp(`>${option}<`));
    }
    assert.match(html, /value="My places"/);
    assert.match(html, />Cancel</);
    assert.match(html, />Create list</);
  });

  test("List details: no Kind (set at creation), Save", () => {
    const html = render(
      <TierListForm
        id="tl-1"
        onSubmitted={() => {}}
        defaults={{
          name: "Beers, ranked",
          description: "",
          privacy: "FRIENDS",
          list_type: "beer",
        }}
      />,
    );
    assert.doesNotMatch(html, />Kind</);
    assert.match(html, /value="Beers, ranked"/);
    assert.match(html, />Save</);
  });
});

describe("only a list's maker is offered its writes", () => {
  const tierList = {
    id: "tl-1",
    name: "Beers, ranked",
    description: null,
    privacy: "FRIENDS",
    listType: "beer",
    itemCount: 4,
    createdById: "me",
  };
  const props = { open: true, onOpenChange: () => {}, tierList };

  test("List details (rename, privacy, delete) draws nothing for anyone else", () => {
    // Called as a function: the guard runs before any hook, so a stranger,
    // a signed-out viewer and an unknown viewer get null without a render.
    assert.equal(ListDetailsSheet({ ...props, viewerId: "u2" }), null);
    assert.equal(ListDetailsSheet({ ...props, viewerId: null }), null);
    assert.equal(ListDetailsSheet({ ...props, viewerId: undefined }), null);
    assert.notEqual(ListDetailsSheet({ ...props, viewerId: "me" }), null);
  });

  test("Add to a list never offers a list you do not own", () => {
    const options = tierListOptionsFor(
      [
        {
          id: "mine",
          name: "Beers, ranked",
          listType: "beer",
          createdById: "me",
        },
        {
          id: "theirs",
          name: "Fridge favorites",
          listType: "beer",
          createdById: "u2",
        },
        { id: "wine", name: "Wine shelf", listType: "wine", createdById: "me" },
      ],
      [],
      "me",
      "beer",
    );
    assert.deepEqual(
      options.map((option) => option.id),
      ["mine"],
    );
    assert.deepEqual(
      tierListOptionsFor(
        [{ id: "mine", name: "x", listType: "beer", createdById: "me" }],
        [],
        null,
        "beer",
      ),
      [],
    );
  });
});

describe("TierListForm on create (Q-87, LST-77)", () => {
  // The templates read answers at once, so the switch renders on the server.
  const templates = {
    me: {
      __typename: "User",
      id: "me",
      tierListTemplates: {
        __typename: "TierListTemplateConnection",
        edges: [
          {
            __typename: "TierListTemplateEdge",
            node: {
              __typename: "TierListTemplate",
              listType: "place",
              entryType: "PLACE",
              ratedCount: 12,
            },
          },
        ],
      },
    },
  };
  // `ssrExchange` hands its state out once, so each render gets a client.
  const rated = () =>
    new Client({
      url: "http://test.invalid/graphql",
      exchanges: [
        ssrExchange({
          isClient: true,
          initialState: {
            [createRequest(TierListTemplatesQuery, {}).key]: {
              data: JSON.stringify(templates),
            },
          },
        }),
      ],
    });
  const renderRated = (node: ReactNode) =>
    stripStyleBlocks(
      renderToStaticMarkup(
        <Provider value={rated()}>
          <TooltipProvider>{node}</TooltipProvider>
        </Provider>,
      ),
    );

  test("From my ratings starts off: no surprise fill (Q-87)", () => {
    const html = renderRated(<TierListForm onSubmitted={() => {}} />);
    assert.match(textOf(html), /From my ratings/);
    assert.match(html, /role="switch"[^>]*aria-checked="false"/);
  });

  test("a restored draft fills every field, the switch included", () => {
    const html = renderRated(
      <TierListForm
        onSubmitted={() => {}}
        fromRatings
        defaults={{
          name: "Weeknight bars",
          description: "Close to home",
          privacy: "FRIENDS",
          list_type: "place",
        }}
      />,
    );
    assert.match(html, /value="Weeknight bars"/);
    assert.match(html, /value="Close to home"/);
    assert.match(html, /role="switch"[^>]*aria-checked="true"/);
  });
});
