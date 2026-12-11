/**
 * WCAG contrast for the kit's palette (LIGHT § 1, its rulings and additions),
 * measured on the values the app ships: `lib/tokens.ts` (which `globals.css`
 * mirrors: `tokens-parity.test.ts`) and the tint `TypeChip` puts behind a
 * type's text.
 *
 * Text needs 4.5:1 (AA, normal size). The surfaces text sits on are bg, card
 * (surface-1) and raised (surface-2); sel (surface-3) is the pressed and
 * selected state. Non-text marks (glyphs, act fills, input boundaries, gold
 * stars, hearts) need 3:1. The light figures LIGHT § 1 quotes are asserted to
 * the hundredth, so a value change that moves one shows up here.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { itemTypeTokens } from "@/components/app/TypeChip";
import {
  bandColor,
  color,
  ITEM_TYPE_ORDER,
  itemTypeColor,
  itemTypeColorLight,
  kindColor,
  kindColorLight,
  light,
  MAP_KIND_ORDER,
  onKind,
  type Palette,
} from "../tokens";

const AA = 4.5;
const NON_TEXT = 3;

function channels(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  assert.ok(m, `${hex} is not a #rrggbb colour`);
  const n = m[1] ?? "";
  return [0, 2, 4].map((i) => Number.parseInt(n.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG 2 contrast ratio of two opaque colours. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

/** `fg` at `alpha` composited over the opaque `bg` (sRGB, as browsers do). */
function over(fg: string, alpha: number, bg: string): string {
  const f = channels(fg);
  const b = channels(bg);
  return `#${f
    .map((v, i) =>
      Math.round(v * alpha + (b[i] ?? 0) * (1 - alpha))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function surfaces(p: Palette) {
  return { bg: p.bg, card: p.surface1, raised: p.surface2 } as const;
}

function assertMin(
  fgName: string,
  fg: string,
  on: Readonly<Record<string, string>>,
  min = AA,
) {
  for (const [name, bg] of Object.entries(on)) {
    const ratio = contrast(fg, bg);
    assert.ok(
      ratio >= min,
      `${fgName} ${fg} on ${name} ${bg} is ${ratio.toFixed(2)}:1, under ${min}:1`,
    );
  }
}

function typeChips(
  p: Palette,
  hues: typeof itemTypeColor,
  theme: string,
): void {
  for (const type of ITEM_TYPE_ORDER) {
    const { text, deep } = hues[type];
    assertMin(`${theme} ${type} text`, text, surfaces(p));
    const alpha = /\/(\d+)$/.exec(itemTypeTokens[type].tintClass);
    assert.ok(alpha, `${type}: tintClass carries an alpha`);
    const a = Number(alpha[1]) / 100;
    for (const [name, bg] of Object.entries(surfaces(p))) {
      const ratio = contrast(text, over(deep, a, bg));
      assert.ok(
        ratio >= AA,
        `${theme} ${type} chip on ${name}: ${ratio.toFixed(2)}:1 (tint ${a})`,
      );
    }
  }
}

describe("palette contrast: light (LIGHT § 1)", () => {
  const on = [light.bg, light.surface1, light.surface2, light.surface3];
  // [token, value, ratio on bg, card, raised, sel] — LIGHT § 1's column.
  const quoted: [keyof Palette, number[]][] = [
    ["ink1", [16.5, 18.1, 15.0, 13.3]],
    ["ink2", [8.3, 9.1, 7.6, 6.7]],
    ["ink3", [6.3, 6.9, 5.8, 5.1]],
    ["glyph", [3.9, 4.3, 3.6, 3.1]],
    ["actInk", [5.6, 6.2, 5.1, 4.5]],
    ["gold", [4.0, 4.3, 3.6, 3.2]],
    ["heart", [4.6, 5.0, 4.2, 3.7]],
    ["danger", [6.0, 6.5, 5.4, 4.8]],
    ["edge2", [3.48, 3.81, 3.17]],
    ["dash", [3.06, 3.35]],
    ["accent", [3.79, 4.16, 3.45, 3.05]],
  ];

  test("every figure LIGHT § 1 quotes, on bg / card / raised / sel", () => {
    for (const [key, figures] of quoted) {
      figures.forEach((figure, i) => {
        const ratio = contrast(light[key], on[i] ?? "");
        // Quoted to one or two decimals (the kit rounds loosely: glyph on raised is 3.546, quoted 3.6).
        const places = String(figure).split(".")[1]?.length ?? 0;
        const tolerance = places >= 2 ? 0.006 : 0.06;
        assert.ok(
          Math.abs(ratio - figure) <= tolerance,
          `light ${key} on surface ${i}: ${ratio.toFixed(3)}, LIGHT says ${figure}`,
        );
      });
    }
  });

  test("text tiers read at AA on bg, card and raised; ink-3 and act-ink on sel too", () => {
    for (const key of ["ink1", "ink2", "ink3", "actInk", "danger"] as const)
      assertMin(`light ${key}`, light[key], surfaces(light));
    assertMin("light ink3", light.ink3, { sel: light.surface3 });
    assertMin("light actInk", light.actInk, { sel: light.surface3 });
  });

  test("non-text marks reach 3:1 where they are used", () => {
    assertMin(
      "light glyph",
      light.glyph,
      { bg: light.bg, card: light.surface1, raised: light.surface2 },
      NON_TEXT,
    );
    // Input boundaries (ruling 1) on the three surfaces fields sit on.
    assertMin("light edge-2", light.edge2, surfaces(light), NON_TEXT);
    // Gold is accepted at 3:1 on raised and below on sel (ruling 2).
    assertMin("light gold", light.gold, surfaces(light), NON_TEXT);
    // O-9 / A11Y-7: the act fill holds 3:1 on all four surfaces, sel too
    // (the item page's action bar sits on sel).
    assertMin(
      "light act fill",
      light.accent,
      { ...surfaces(light), sel: light.surface3 },
      NON_TEXT,
    );
    assertMin(
      "light dash",
      light.dash,
      { bg: light.bg, card: light.surface1 },
      NON_TEXT,
    );
  });

  test("on-act on act, and the action ink on its fill", () => {
    // CEL-74: the label on a primary ("Check in") reads at AA.
    const ratio = contrast(light.onAccent, light.accent);
    assert.ok(Math.abs(ratio - 4.66) <= 0.006, `on-act on act ${ratio}`);
    assertMin("light on-act", light.onAccent, { act: light.accent });
  });

  test("the toast stays dark: its ink and action read on its fill", () => {
    assertMin("toast ink", light.toastInk, { toast: light.toast });
    assertMin("toast act", light.toastAct, { toast: light.toast });
  });

  test("ink on every band reads (5.7 to 11.5:1), both themes", () => {
    for (const band of [5, 4, 3, 2, 1] as const) {
      assertMin(`on-band on k${band}`, light.onBand, { band: bandColor[band] });
      assertMin(`on-band on k${band}`, color.onBand, { band: bandColor[band] });
    }
  });

  test("legacy roles kept for existing screens: brand ink, success, types", () => {
    assertMin("light brand-ink", light.brandInk, surfaces(light));
    assertMin("light success", light.success, surfaces(light));
    assertMin("light ink on brand", light.onGlass, { brand: light.brand });
    typeChips(light, itemTypeColorLight, "light");
  });
});

describe("palette contrast: dark", () => {
  test("the text tiers read on bg, card and raised; ink-1 and ink-2 on sel", () => {
    for (const key of [
      "ink1",
      "ink2",
      "ink3",
      "actInk",
      "danger",
      "gold",
    ] as const)
      assertMin(`dark ${key}`, color[key], surfaces(color));
    assertMin("dark ink1", color.ink1, { sel: color.surface3 });
    assertMin("dark ink2", color.ink2, { sel: color.surface3 });
  });

  test("the ruling-3 fixes: dash lightened, glyph at 3:1 off sel", () => {
    assert.ok(Math.abs(contrast(color.dash, color.bg) - 3.86) <= 0.006);
    assert.ok(Math.abs(contrast(color.dash, color.surface1) - 3.3) <= 0.006);
    assertMin("dark glyph", color.glyph, surfaces(color), NON_TEXT);
    assertMin(
      "dark edge-2",
      color.edge2,
      { bg: color.bg, card: color.surface1 },
      NON_TEXT,
    );
  });

  test("act is a fill with dark ink, never white", () => {
    assertMin("on-act on act", color.onAccent, { act: color.accent });
    assert.ok(
      contrast("#ffffff", color.accent) < AA,
      "white on act fails, which is why the ink is --ca-on-accent",
    );
    assertMin("dark act fill", color.accent, surfaces(color), NON_TEXT);
  });

  test("teal on glass reads", () => {
    // Glass is 86 % of #111015 over a photo; on its own colour it is the floor.
    assertMin("act-on-glass", color.actOnGlass, { glass: color.bg });
    assertMin("on-glass", color.onGlass, { glass: color.bg });
  });

  test("legacy roles kept for existing screens: brand ink, success, types", () => {
    assertMin("dark brand-ink", color.brandInk, surfaces(color));
    assertMin("dark success", color.success, surfaces(color));
    assertMin("dark ink on brand", color.ink1, { brand: color.brand });
    assertMin("bg on solid danger", color.bg, { danger: color.danger });
    typeChips(color, itemTypeColor, "dark");
  });
});

const themes = [
  ["dark", color],
  ["light", light],
] as const;

describe("control boundaries (A11Y-1, A11Y-2, A11Y-20)", () => {
  // KIT R8 control table: a control's outline is edge-2 on bg and card, and
  // ink-3 on raised and sel (KIT l.315, done in globals.css by redefining
  // --ca-edge-2 and --ca-dash inside those surfaces: control-outlines.test.ts).
  for (const [theme, p] of themes) {
    test(`${theme}: every control outline holds 3:1 on bg, card, raised and sel`, () => {
      assertMin(
        `${theme} edge-2`,
        p.edge2,
        { bg: p.bg, card: p.surface1 },
        NON_TEXT,
      );
      assertMin(
        `${theme} ink-3 (edge-2 on raised)`,
        p.ink3,
        { raised: p.surface2, sel: p.surface3 },
        NON_TEXT,
      );
    });

    test(`${theme}: a selected control is clearly distinct (ink outline on sel)`, () => {
      // RA-16(1): sel fill with a 1 px ink outline. The ring is what tells it
      // apart, so it holds 3:1 against the fill and the surfaces around it.
      assertMin(
        `${theme} selected ring`,
        p.ink1,
        { sel: p.surface3, ...surfaces(p) },
        NON_TEXT,
      );
    });

    test(`${theme}: on-act on act reads at AA (CEL-74)`, () => {
      assertMin(`${theme} on-act`, p.onAccent, { act: p.accent });
    });

    test(`${theme}: danger reads as danger, not body text (A11Y-9, O-9)`, () => {
      assertMin(`${theme} danger`, p.danger, surfaces(p));
      // 1.55:1 against ink-1 read as plain text; #ff8a80 is 2.28.
      assertMin(`${theme} danger against ink-1`, p.danger, { ink: p.ink1 }, 2);
    });

    test(`${theme}: a skeleton reads as a skeleton on bg and card (STATES-15)`, () => {
      assertMin(`${theme} skel`, p.skel, { bg: p.bg, card: p.surface1 }, 1.4);
    });
  }
});

/**
 * The basemap's own paint at z16 (the CARTO styles the app draws, as sampled
 * for the mapperf proto/v4 palette): every kind colour is the boundary of a
 * pin or a dot drawn straight on these.
 */
const BASEMAP = {
  dark: {
    road: "#535666",
    "minor road": "#414758",
    building: "#393939",
    water: "#2c353c",
    park: "#0e0e0e",
  },
  light: {
    road: "#ffffff",
    "road case": "#dddddd",
    building: "#dfdfdf",
    water: "#d4dadc",
    park: "#f2f6f1",
  },
} as const;

describe("map kind colours (mapperf L19)", () => {
  for (const [theme, kinds, ink] of [
    ["dark", kindColor, onKind.dark],
    ["light", kindColorLight, onKind.light],
  ] as const) {
    test(`${theme}: every kind holds 3:1 on every basemap sample`, () => {
      for (const kind of MAP_KIND_ORDER) {
        assertMin(
          `${theme} kind ${kind}`,
          kinds[kind],
          BASEMAP[theme],
          NON_TEXT,
        );
      }
    });
    test(`${theme}: the glyph ink holds 3:1 on every kind's fill`, () => {
      for (const kind of MAP_KIND_ORDER) {
        assertMin(`${theme} on-kind`, ink, { [kind]: kinds[kind] }, NON_TEXT);
      }
    });
  }
});
