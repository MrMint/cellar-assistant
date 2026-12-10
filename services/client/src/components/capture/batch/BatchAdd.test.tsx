/**
 * F-239 (F-200): Home renders `HomeDropOverlay` now, so `HomeDropZone` is
 * gone; the add page's own drop zone owns its count line, "Drop 6 photos".
 */
import { describe, expect, mock, test } from "bun:test";
import { existsSync } from "node:fs";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { dropLabel } = await import("./BatchAdd");

describe("BatchAdd's drop count (F-239)", () => {
  test("counts the drag in photos", () => {
    expect(dropLabel(1)).toBe("Drop 1 photo");
    expect(dropLabel(6)).toBe("Drop 6 photos");
  });

  test("the unused HomeDropZone is deleted", () => {
    expect(
      existsSync(new URL("./HomeDropZone.tsx", import.meta.url).pathname),
    ).toBe(false);
  });
});
