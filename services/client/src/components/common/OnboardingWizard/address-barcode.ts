import { onOverlayEntry, onPageEntry } from "@/components/app/overlays/layers";
import { barcodeInHand, phoneAddHeld } from "@/components/capture/add/cold-add";

/** H-78: the barcode this address still carries (`/add?barcode=`). */
export const addressBarcode = (): string | undefined => {
  if (window.location.pathname !== "/add") return undefined;
  const params = new URLSearchParams(window.location.search);
  return barcodeInHand((name) => params.get(name));
};

/** It went with a drink: the address drops it, so a refresh does too. */
export const spendAddressBarcode = (): void => {
  if (addressBarcode() === undefined) return;
  // On a desktop this page is up only for the barcode: without it the shell
  // takes the page away, and the sheet that says it was added with it.
  if (onOverlayEntry() && !phoneAddHeld()) {
    onPageEntry(spendAddressBarcode);
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.delete("barcode");
  rewrite(url);
  if (onOverlayEntry()) onPageEntry(spendAddressBarcode);
};

/**
 * This page's address, and the router told. R-609: an entry a sheet holds
 * keeps the sheet's mark, or closing it would leave one page too many behind.
 */
const rewrite = (url: URL, quietly = false): void =>
  window.history.replaceState(
    quietly ? window.history.state : onOverlayEntry() ? markFor(url) : null,
    "",
    `${url.pathname}${url.search}`,
  );

/**
 * The sheet's mark, which names the address it is for. Without Next's own
 * keys, or it takes the write for its own and isn't told: its next refresh
 * would then push the address it still has.
 */
const markFor = (url: URL): unknown =>
  Object.fromEntries(
    Object.entries(window.history.state as Record<string, unknown>)
      .filter(([key]) => !key.startsWith("_"))
      .map(([key, value]) => [
        key,
        value === window.location.href ? url.href : value,
      ]),
  );

const TYPING = "typing";

/** R-105: this address came back from signing in to a half-typed form. */
export const addressTyping = (): boolean =>
  window.location.pathname === "/add" &&
  new URLSearchParams(window.location.search).has(TYPING);

/**
 * R-105: signing in comes back to the address, which says nothing of a form
 * opened by hand. Said before a save that may find the session ended, and
 * taken back once it is through.
 *
 * R-509: `leaving`, the router isn't told. It draws each address change, and
 * one drawn as the person leaves writes this page's address back over the one
 * they left for. Next leaves alone a write that carries its own state.
 */
export const sayTyping = (
  typing: boolean,
  { leaving = false }: { leaving?: boolean } = {},
): void => {
  if (window.location.pathname !== "/add" || typing === addressTyping()) return;
  const url = new URL(window.location.href);
  if (typing) url.searchParams.set(TYPING, "1");
  else url.searchParams.delete(TYPING);
  rewrite(url, leaving);
  if (!leaving && onOverlayEntry()) onPageEntry(() => sayTyping(typing));
};
