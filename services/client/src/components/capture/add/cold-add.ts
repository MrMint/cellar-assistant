/**
 * L22 · what a cold `/add` URL means from `md` up, where Add is the 560
 * dialog over a page rather than a route.
 *
 * Most `/add` URLs only ask for Add (＋, N, search's "Add it", To finish's
 * "Add an item"): the shell steps back to the page behind and opens the
 * dialog over it, carrying `?cellar=` into its title. Two kinds are not the
 * dialog:
 *
 * - `?mode=type|import` is imports' screen (J-44), so it goes straight there.
 * - A URL carrying work (`?draft=`, `?replaces=`, `?retry=`, `?photo=`: To
 *   finish's More fields, Back label and Replace photo, a photo handed in
 *   from search) is the capture surface itself, which the dialog has no way
 *   to resume; the route draws it at every width (F-10, C-add-2).
 */

/** The params whose presence makes `/add` the capture surface at any width. */
export const ADD_WORK_PARAMS = ["draft", "replaces", "retry", "photo"] as const;

type Read = (name: string) => string | null | undefined;

const present = (value: string | null | undefined): boolean =>
  value !== null && value !== undefined && value.trim() !== "";

/** Whether this `/add` carries work the capture surface resumes (F-10). */
export const addCarriesWork = (read: Read): boolean =>
  ADD_WORK_PARAMS.some((name) => present(read(name)));

/** Where "Type it" and "Import a spreadsheet" go (imports' screen, J-44). */
export const importHref = (
  mode: "type" | "import",
  cellarId: string | null,
): string => {
  const params = new URLSearchParams({ mode });
  if (cellarId !== null) params.set("cellar", cellarId);
  return `/add/import?${params.toString()}`;
};

export type ColdAdd =
  /** The route draws the capture surface; the shell does nothing. */
  | { readonly kind: "route" }
  /** Replace `/add` with imports' screen. */
  | { readonly kind: "import"; readonly href: string }
  /** Step back off `/add`, then open the dialog over the page there. */
  | { readonly kind: "dialog"; readonly cellar: string | undefined };

/** What the shell does with a cold `/add` from `md` up. */
export const coldAdd = (read: Read): ColdAdd => {
  if (addCarriesWork(read)) return { kind: "route" };
  const cellar = read("cellar");
  const carried = present(cellar) ? (cellar ?? undefined) : undefined;
  const mode = read("mode");
  if (mode === "type" || mode === "import") {
    return { kind: "import", href: importHref(mode, carried ?? null) };
  }
  return { kind: "dialog", cellar: carried };
};
