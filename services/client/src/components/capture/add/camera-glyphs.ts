import { createLucideIcon } from "lucide-react";

/**
 * Capture glyphs the app's icon set has no name for, drawn from the boards'
 * paths (Add-bottle `ICON.off`, FI1-20): a sparkle struck through, for
 * "Label reading isn’t set up" — the read is off, the shutter still works.
 */
export const ReadingOff = createLucideIcon("reading-off", [
  ["path", { d: "M3 3l18 18", key: "strike" }],
  [
    "path",
    {
      d: "M11 3l1.9 5.6 5.6 1.9-3.2 1.1M9.1 9.1l-5.6 1.4 5.6 1.9L11 18l1.4-4.2",
      key: "spark",
    },
  ],
]);

/** A thumb's failed mark (Capture-Camera `G.bang`): a bare "!". */
export const Bang = createLucideIcon("bang", [
  ["path", { d: "M12 6.5v7", key: "bar" }],
  ["path", { d: "M12 17.4h.01", key: "dot" }],
]);

/** A shop on the place-kind tiles (Capture-Place `shop`, H5-94): a bag. */
export const ShopBag = createLucideIcon("shop-bag", [
  ["path", { d: "M5 8h14l-1 12H6z", key: "bag" }],
  ["path", { d: "M9 8V6a3 3 0 0 1 6 0v2", key: "handle" }],
]);
