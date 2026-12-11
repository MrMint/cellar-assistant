/**
 * Lists-desktop (J-49): the index from `md` (DSB-44..53) and New list in
 * its 560 dialog. The phone's markup stays; the desktop's is the `md:` half
 * of the same elements. Fixtures are demo-seed names.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { TooltipProvider } from "@/components/ui/tooltip";
import { stripStyleBlocks, textOf } from "@/test-support/markup";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/tier-lists",
  useSearchParams: () => new URLSearchParams(),
}));

const { ListCard } = await import("./ListCard");
const { ListPins } = await import("./ListPins");
const { ListsIndexLoading } = await import("./ListsIndexLoading");
const { TierListForm } = await import("../TierListForm");
const { TierListsPage, jumpSections, indexFailed, LISTS_INDEX_KEYS } =
  await import("../TierListsPage");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(
      <Provider value={client}>
        <TooltipProvider>{node}</TooltipProvider>
      </Provider>,
    ),
  );

const entry = (id: string, position: number, url?: string) => ({
  id,
  band: 5,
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
                  placeholder: null,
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
      edges: ["a", "b", "c", "d"].map((id, i) => ({ node: entry(id, i) })),
    },
    bandCounts: [0, 0, 0, 0, 0, 4],
    ...overrides,
  }) as never;

const seed = (rows: unknown[], totalCount = rows.length) => ({
  page: { rows, endCursor: null, hasNextPage: false, totalCount },
  failure: null,
});
const failed = {
  page: { rows: [], endCursor: null, hasNextPage: false },
  failure: { __typename: "ActorError", code: "TRANSPORT", reason: null },
};
const friendCard = card({
  id: "tl-f",
  name: "Fridge favorites",
  createdById: "u2",
  createdBy: { id: "u2", displayName: "Test Two", avatarUrl: null },
});
const full = {
  MINE: seed([card()], 5),
  FRIENDS: seed([friendCard], 3),
  DISCOVER: seed([]),
};
const pins = { topRated: 12, favorites: 0, wantToTry: 3 };

describe("Lists-desktop index (J-49)", () => {
  test("DSB-44: a 280 column holds the pins and the Sections jump list", () => {
    const html = render(<TierListsPage sections={full as never} pins={pins} />);
    assert.match(html, /<aside aria-label="Pinned" class="[^"]*md:w-\[280px\]/);
    assert.match(html, /<nav aria-label="Pinned lists">/);
    const nav = html.match(
      /<nav aria-label="Sections on this page"[\s\S]*?<\/nav>/,
    )?.[0];
    assert.ok(nav, "the Sections panel");
    // Discover holds nothing, so it is not a place to jump to.
    assert.match(nav, /href="#lists-mine" aria-label="Yours, 5 lists"/);
    assert.match(
      nav,
      /href="#lists-friends" aria-label="From friends, 3 lists"/,
    );
    assert.doesNotMatch(nav, /lists-discover/);
    assert.match(html, /<section aria-label="Your lists" id="lists-mine"/);
    assert.match(html, /id="lists-friends"/);
  });

  test("jumpSections and indexFailed read the seeds", () => {
    assert.deepEqual(
      jumpSections(full as never).map((s) => [s.title, s.count]),
      [
        ["Yours", 5],
        ["From friends", 3],
      ],
    );
    const oneFailed = { ...full, FRIENDS: failed };
    assert.deepEqual(
      jumpSections(oneFailed as never).map((s) => s.section),
      ["MINE"],
    );
    assert.equal(indexFailed(oneFailed as never), false);
    assert.equal(
      indexFailed({ MINE: failed, FRIENDS: failed, DISCOVER: failed } as never),
      true,
    );
  });

  test("DSB-45: every section's cards sit in one 300-min grid", () => {
    const html = render(<TierListsPage sections={full as never} pins={pins} />);
    const grids = html.match(/data-slot="list-grid" class="[^"]*"/g) ?? [];
    assert.equal(grids.length, 2);
    for (const grid of grids) {
      assert.match(
        grid,
        /md:grid-cols-\[repeat\(auto-fill,minmax\(300px,1fr\)\)\]/,
      );
    }
  });

  test("DSB-45/46: one card design from md: no strip, top names, initials in the meta", () => {
    const four = card({
      top: {
        edges: ["a", "b", "c", "d"].map((id, i) => ({
          node: entry(id, i, `https://files.example/${id}.jpg`),
        })),
      },
    });
    const mine = render(<ListCard list={four} mine />);
    // The phone's photo strip is gone from md.
    assert.match(mine, /class="grid grid-cols-4 gap-0\.5 md:hidden"/);
    assert.match(mine, /md:min-h-\[164px\]/);
    const theirs = render(<ListCard list={friendCard} mine={false} />);
    assert.match(theirs, /md:min-h-\[164px\]/);
    // Their top names show from md, and their initials sit in the meta line.
    assert.match(
      theirs,
      /data-slot="list-card-top" class="[^"]*\bhidden\b[^"]*md:line-clamp-2"[^>]*>a · b · c</,
    );
    assert.match(
      theirs,
      /<span aria-hidden="true" class="hidden md:inline-flex">/,
    );
    assert.match(textOf(theirs), /TT/);
    // Light names, 22/26 from md (t-section is 22/26 at 300).
    assert.match(theirs, /<h3 class="[^"]*font-light[^"]*md:t-section"/);
  });

  test("DSB-49: a first run reads 0 on the pins from md, No lists yet, no Sections", () => {
    const empty = { MINE: seed([]), FRIENDS: seed([]), DISCOVER: seed([]) };
    const html = render(
      <TierListsPage
        sections={empty as never}
        pins={{ topRated: 0, favorites: 0, wantToTry: 0 }}
      />,
    );
    assert.match(textOf(html), /No lists yet/);
    // Three 0s from md, drawn by CSS so a phone's text never holds them (LST-48).
    const zeros = [...html.matchAll(/data-slot="pin-count-zero"[^>]*>/g)];
    assert.equal(zeros.length, 3);
    for (const [zero] of zeros) {
      assert.match(
        zero,
        /md:inline md:before:content-\[(?:'|&#x27;)0(?:'|&#x27;)\]/,
      );
    }
    assert.doesNotMatch(textOf(html.slice(0, html.indexOf("</nav>"))), /\b0\b/);
    assert.doesNotMatch(html, /Sections on this page/);
  });

  test("index-error: every section failed draws one error; the pins stay, without counts", () => {
    const html = render(
      <TierListsPage
        sections={{ MINE: failed, FRIENDS: failed, DISCOVER: failed } as never}
        pins={pins}
      />,
    );
    assert.match(textOf(html), /Couldn’t load your lists/);
    assert.match(html, />Try again</);
    assert.match(html, />Top rated</);
    assert.doesNotMatch(html, />12</);
    assert.doesNotMatch(html, /Couldn’t load these/);
  });

  test("index-loading: pins with a skeleton per count, and skeleton cards from md", () => {
    const pinsHtml = render(<ListPins counts={pins} loading />);
    assert.equal(
      [...pinsHtml.matchAll(/data-slot="pin-count-wait"/g)].length,
      3,
    );
    assert.doesNotMatch(pinsHtml, />12</);
    const html = render(<ListsIndexLoading />);
    assert.match(html, /data-slot="lists-index-loading" class="hidden md:flex/);
    assert.match(html, /role="status" aria-label="Loading your lists"/);
    assert.equal(
      [...html.matchAll(/data-slot="list-card-skeleton"/g)].length,
      8,
    );
  });

  test("C is New list and / searches lists, in the keys dialog", () => {
    assert.deepEqual(
      LISTS_INDEX_KEYS.rows.map((row) => row.keys),
      ["J K", "Enter", "C", "/"],
    );
  });
});

describe("New list in the 560 dialog (DSB-52/53)", () => {
  test("chips wrap from md; the privacy line; Optional; the ⌘↩ keycap", () => {
    const html = render(
      <TierListForm onSubmitted={() => {}} onCancel={() => {}} />,
    );
    assert.match(html, /md:flex-wrap md:overflow-visible/);
    assert.match(html, />Only you can open the link</);
    assert.match(html, /placeholder="Optional"/);
    assert.match(html, /data-slot="submit-keys"[\s\S]*?>⌘<[\s\S]*?>↩</);
    assert.match(html, /aria-keyshortcuts="Meta\+Enter Control\+Enter"/);
  });
});
