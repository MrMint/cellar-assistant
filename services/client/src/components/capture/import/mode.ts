/**
 * Which J-44 table `/add/import` opens. Plain data with no `"use client"`,
 * so the server page reads `?mode=` without importing a client module.
 */
export type ImportMode = "type" | "import";

/**
 * Where a phone opened the import from, when that isn't Add (R-388): a
 * cellar's ⋯ menu, or Type it. Its Back goes there.
 */
export type ImportFrom = "cellar" | "type";

export const importFromOf = (
  from: string | undefined,
): ImportFrom | undefined =>
  from === "cellar" || from === "type" ? from : undefined;

/** `?mode=type` is the table; anything else is the spreadsheet import. */
export const importModeOf = (mode: string | undefined): ImportMode =>
  mode === "type" ? "type" : "import";
