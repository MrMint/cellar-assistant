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
