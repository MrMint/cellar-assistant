/** VF-4: Paste it and Type it open their box, from new links and old ones. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ComposerSource } from "@/components/recipe/editor/RecipeComposer";

const { default: NewRecipePage } = await import("./page");

const sourceFor = async (params: Record<string, string>) => {
  const page = await NewRecipePage({ searchParams: Promise.resolve(params) });
  return (page.props as { source: ComposerSource }).source;
};

test("?from= opens its box, and so does an old ?source= link", async () => {
  assert.equal(await sourceFor({ from: "paste" }), "paste");
  assert.equal(await sourceFor({ source: "paste" }), "paste");
  assert.equal(await sourceFor({ source: "type" }), "type");
  assert.equal(await sourceFor({ from: "photo", source: "type" }), "photo");
  assert.equal(await sourceFor({ source: "elsewhere" }), null);
  assert.equal(await sourceFor({}), null);
});
