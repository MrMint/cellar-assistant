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
import type { ImportFrom } from "../import/mode";

/** The params whose presence makes `/add` the capture surface at any width. */
export const ADD_WORK_PARAMS = ["draft", "replaces", "retry", "photo"] as const;

type Read = (name: string) => string | null | undefined;

const present = (value: string | null | undefined): boolean =>
  value !== null && value !== undefined && value.trim() !== "";

/**
 * H-47: Want to try's "Add a drink", exactly `?cellar=none&want=1`: no
 * cellar, and what is saved goes on Want to try. Anything else is not it.
 */
export const wantsToTry = (read: Read): boolean =>
  read("cellar") === "none" && read("want") === "1";

/**
 * H-78: `?barcode=<8 to 14 digits>`, the code Search didn't know, in hand as
 * if the camera had just read it. Anything else is no barcode.
 */
export const barcodeInHand = (read: Read): string | undefined => {
  const code = read("barcode");
  const mode = read("mode");
  return code != null &&
    /^\d{8,14}$/.test(code) &&
    (!present(mode) || mode === "bottle")
    ? code
    : undefined;
};

/** Whether this `/add` carries work the capture surface resumes (F-10). */
export const addCarriesWork = (read: Read): boolean =>
  wantsToTry(read) ||
  barcodeInHand(read) !== undefined ||
  ADD_WORK_PARAMS.some((name) => present(read(name)));

/**
 * Where "Type it" and "Import a spreadsheet" go (imports' screen, J-44).
 * `from`: where Back goes, when that isn't Add.
 */
export const importHref = (
  mode: "type" | "import",
  cellarId: string | null,
  from?: ImportFrom,
): string => {
  const params = new URLSearchParams({ mode });
  if (cellarId !== null) params.set("cellar", cellarId);
  if (from !== undefined) params.set("from", from);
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

/**
 * F-205 (V2-fid-31): what imports' dialog opens with, read from
 * `/add?mode=` or `/add/import?mode=&cellar=&name=`, for the shell to open
 * it over the page behind (from `md` up) instead of over an empty route.
 */
export const importStartOf = (
  read: Read,
): { mode: "type" | "import"; cellar?: string; name?: string } => {
  const cellar = read("cellar");
  const name = read("name");
  return {
    // As the route reads it (`importModeOf`): anything but type imports.
    mode: read("mode") === "type" ? "type" : "import",
    ...(present(cellar) ? { cellar: cellar ?? "" } : {}),
    ...(present(name) ? { name: (name ?? "").trim() } : {}),
  };
};

let phoneAdds = 0;

/**
 * VQ-1: `/add` opened as the phone's camera is on screen, and stays that when
 * the phone is turned past `md`, with what was typed in it: until the
 * returned function is called, the shell leaves `/add` alone.
 */
export const holdPhoneAdd = (): (() => void) => {
  phoneAdds += 1;
  return () => {
    phoneAdds -= 1;
  };
};

export const phoneAddHeld = (): boolean => phoneAdds > 0;

/** An `/add` URL or one of its children (`/add/import`, `/add/wine`). */
const isAddPath = (location: string): boolean =>
  /^\/add(?:[/?#]|$)/.test(location);

/**
 * How a cold `/add` gets off `/add` before the dialog opens (F-207,
 * V2-b-12): `back` steps back to the page behind, `home` replaces `/add`
 * with Home. It steps back only to a page this document showed (`previous`,
 * `null` on a document that loaded at `/add`): a `back()` into another
 * document reloads the app and loses the dialog waiting for it. And never
 * onto an `/add` URL, which after Replace photo is the stale capture.
 */
export const coldAddLeave = ({
  canGoBack,
  previous,
}: {
  canGoBack: boolean;
  previous: string | null;
}): "back" | "home" =>
  canGoBack && previous !== null && !isAddPath(previous) ? "back" : "home";

/**
 * Back to Add from imports' screen (F-206, V2-b-11): the screen steps back
 * to the page Add was open over and asks, once, for Add to open there again
 * (with the cellar it had). The shell's Add takes it when it lands.
 */
let addReturn: { cellar?: string } | null = null;

export const reopenAddOnReturn = (cellar: string | undefined): void => {
  addReturn = cellar === undefined ? {} : { cellar };
};

export const takeAddReturn = (): { cellar?: string } | null => {
  const taken = addReturn;
  addReturn = null;
  return taken;
};
