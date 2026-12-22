import type { Metadata } from "next";
import {
  type ComposerSource,
  RecipeComposer,
} from "@/components/recipe/editor/RecipeComposer";

/**
 * `/recipes/new` (X15): `?from=photo|paste|type`, or the three choices.
 * The ＋ chooser's Recipe row and the Bar page's New recipe both lead here.
 */
export const metadata: Metadata = { title: "New recipe" };

const SOURCES = new Set(["photo", "paste", "type"]);

export default async function NewRecipePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  // VF-4: links once said `?source=`; an old one still opens its box.
  const from = params.from ?? params.source;
  const source =
    typeof from === "string" && SOURCES.has(from)
      ? (from as Exclude<ComposerSource, null>)
      : null;
  // Keyed by the source: switching from Paste to Type is a new composer.
  return <RecipeComposer key={source ?? "choose"} source={source} />;
}
