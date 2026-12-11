/**
 * F-55 (WALK-B-11, H-10): the recipe group page's "Vote" / "Versions" is a
 * button that looks like one (an outlined button), not bare teal text.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }),
  usePathname: () => "/recipes/groups/g1",
  useSearchParams: () => new URLSearchParams(),
}));

let pickId: string | null = null;
mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async () => ({
    recipeGroup: {
      __typename: "RecipeGroup",
      id: "g1",
      name: "Negroni",
      recipeCount: 3,
      communityPickId: pickId,
      recipes: {
        edges: [
          { node: { id: "r1", createdAt: "2026-01-01T00:00:00Z" } },
          { node: { id: "r2", createdAt: "2026-02-01T00:00:00Z" } },
        ],
      },
    },
  }),
}));

// Only the card under the description is under test: draw the aside alone.
mock.module("@/components/recipe/RecipePage", () => ({
  RecipePage: ({ aside }: { aside?: ReactNode }) => <div>{aside}</div>,
}));

const { default: RecipeGroupPage } = await import(
  "@/app/(authenticated)/recipes/groups/[groupId]/page"
);

const render = async () =>
  renderToStaticMarkup(
    await RecipeGroupPage({ params: Promise.resolve({ groupId: "g1" }) }),
  );

const actionOf = (html: string, word: string): string => {
  const match = new RegExp(`<a\\b[^>]*>${word}</a>`).exec(html);
  assert.ok(match, `no ${word} link in ${html}`);
  return match[0];
};

describe("the recipe group page's Vote (F-55)", () => {
  test("with no pick, Vote is an outlined button to the versions page", async () => {
    pickId = null;
    const vote = actionOf(await render(), "Vote");
    assert.match(vote, /href="\/recipes\/groups\/g1\/versions"/);
    assert.match(vote, /data-variant="outline"/);
    assert.match(vote, /\bborder\b/);
    assert.doesNotMatch(vote, /\btext-act-ink\b/);
  });

  test("with a pick, Versions is the same outlined button", async () => {
    pickId = "r2";
    const versions = actionOf(await render(), "Versions");
    assert.match(versions, /data-variant="outline"/);
    assert.match(versions, /\bborder\b/);
  });
});
