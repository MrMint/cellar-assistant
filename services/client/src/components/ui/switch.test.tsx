/**
 * F-31 (QACHECK-4): a switch keeps its drawn size (52 x 32, sm 36 x 20) and
 * is tapped at 44 x 44 or more, through a transparent `after:` hit area.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Switch } from "./switch";

/** px of drawn size from a `data-[size=…]:h-N` / `w-N` class. */
const step = (cls: string, size: string, axis: "h" | "w") => {
  const m = cls.match(
    new RegExp(`data-\\[size=${size}\\]:${axis}-(\\d+(?:\\.\\d+)?)\\b`),
  );
  return m ? Number(m[1]) * 4 : 0;
};
const inset = (cls: string, size: string) => {
  const m = cls.match(
    new RegExp(`data-\\[size=${size}\\]:after:-inset-(\\d+(?:\\.\\d+)?)\\b`),
  );
  return m ? Number(m[1]) * 4 : 0;
};

describe("Switch hit area (F-31)", () => {
  for (const size of ["default", "sm"] as const)
    test(`${size}: drawn small, tapped at 44 or more`, () => {
      const html = renderToStaticMarkup(<Switch size={size} aria-label="x" />);
      const cls =
        html.match(/data-slot="switch"[^>]*class="([^"]*)"/)?.[1] ??
        html.match(/class="([^"]*)"[^>]*data-slot="switch"/)?.[1] ??
        "";
      assert.match(cls, /\brelative\b/);
      assert.match(cls, /\bafter:absolute\b/);
      const h = step(cls, size, "h");
      const w = step(cls, size, "w");
      assert.ok(h > 0 && w > 0, cls);
      // F-74 (QACHECK-2): the ::after is inset from the padding box, inside
      // the 1 px border, so the border comes off both sides first (the lane
      // measured 62 x 42 for 52 x 32 with -inset-1.5).
      const border = /(?:^|\s)border(?:\s|$)/.test(cls) ? 1 : 0;
      assert.equal(border, 1, cls);
      const hit = (px: number) => px - 2 * border + 2 * inset(cls, size);
      assert.ok(hit(h) >= 44, `${size} height ${hit(h)}: ${cls}`);
      assert.ok(hit(w) >= 44, `${size} width ${hit(w)}: ${cls}`);
    });
});
