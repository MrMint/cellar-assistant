import { barcodeInHand } from "@/components/capture/add/cold-add";

/** H-78: the barcode this address still carries (`/add?barcode=`). */
export const addressBarcode = (): string | undefined => {
  if (window.location.pathname !== "/add") return undefined;
  const params = new URLSearchParams(window.location.search);
  return barcodeInHand((name) => params.get(name));
};

/** It went with a drink: the address drops it, so a refresh does too. */
export const spendAddressBarcode = (): void => {
  if (addressBarcode() === undefined) return;
  const url = new URL(window.location.href);
  url.searchParams.delete("barcode");
  window.history.replaceState(null, "", `${url.pathname}${url.search}`);
};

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
  window.history.replaceState(
    leaving ? window.history.state : null,
    "",
    `${url.pathname}${url.search}`,
  );
};
