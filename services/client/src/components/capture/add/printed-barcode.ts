import type { Barcode } from "@/constants";
import { displayBarcode } from "@/lib/items/barcode";

/**
 * VF-15: a code just scanned or typed, as its label prints it: 8 digits for
 * an EAN-8 (or a UPC-E), 12 for a UPC-A, 13 for an EAN-13. A reader says a
 * UPC-A with a zero in front, and only 8 digits in hand say which kind of
 * short code it was. What is looked up and saved is the code itself.
 */
export const printedBarcode = ({ text, type }: Barcode): string => {
  const code = text.trim();
  return /^\d{8}$/.test(code) ? code : displayBarcode(code, type);
};
