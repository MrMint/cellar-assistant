import type { Metadata } from "next";
import { loadAddableCellars } from "@/components/capture/addable-cellars";
import { ImportRoute } from "@/components/capture/import/ImportRoute";
import { importFromOf, importModeOf } from "@/components/capture/import/mode";

export const metadata: Metadata = { title: "Import" };

const one = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/**
 * J-44 · `/add/import?mode=type|import&cellar=<id>`: where the Add dialog's
 * "Type it" and "Import a spreadsheet" go (L22: imports owns this cold-load
 * route). The cellars are only those the viewer may add to, so a carried id
 * naming anyone else's cellar is never the target.
 */
export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const cellars = await loadAddableCellars();
  return (
    <ImportRoute
      mode={importModeOf(one(params.mode))}
      cellars={cellars}
      carriedCellarId={one(params.cellar)}
      from={importFromOf(one(params.from))}
    />
  );
}
