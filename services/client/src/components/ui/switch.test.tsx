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
      assert.ok(h + 2 * inset(cls, size) >= 44, `${size} height: ${cls}`);
      assert.ok(w + 2 * inset(cls, size) >= 44, `${size} width: ${cls}`);
    });
});
