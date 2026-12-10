/**
 * Which J-44 table `/add/import` opens. Plain data with no `"use client"`,
 * so the server page reads `?mode=` without importing a client module.
 */
export type ImportMode = "type" | "import";

/** `?mode=type` is the table; anything else is the spreadsheet import. */
export const importModeOf = (mode: string | undefined): ImportMode =>
  mode === "type" ? "type" : "import";
