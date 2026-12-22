/**
 * The bottle page's freshness card (ux-c L02): the window, where each end
 * came from, and the "This bottle" rows — and no window where the table has
 * no row and the owner gave no date (D29: never an estimate).
 */
import { describe, expect, test } from "bun:test";
import { BOTTLE_PRICE_MAX } from "@cellar-assistant/contracts";
import {
  draftOf,
  type FreshnessBottle,
  type FreshnessItem,
  formatPrice,
  freshnessDayText,
  freshnessFieldText,
  freshnessModel,
  freshnessPatch,
  localDay,
  PRICE_MAX,
  parsePrice,
  windowLine,
} from "./freshness";

const TODAY = "2026-11-22";

const bottle = (over: Partial<FreshnessBottle> = {}): FreshnessBottle => ({
  openAt: null,
  emptyAt: null,
  packagedOn: null,
  acquiredOn: null,
  drinkFrom: null,
  drinkUntil: null,
  priceAmount: null,
  priceCurrency: null,
  location: null,
  ...over,
});

const red2020: FreshnessItem = {
  type: "WINE",
  style: "RED",
  form: null,
  vintageYear: 2020,
};

const row = (model: ReturnType<typeof freshnessModel>, field: string) =>
  model.rows.find((r) => r.field === field);

describe("freshnessModel — sealed", () => {
  test("a red wine's typical window from its vintage", () => {
    const m = freshnessModel(bottle(), red2020, TODAY);
    expect(m.window).toEqual({
      from: "2022-01-01",
      fromSource: "typical",
      until: "2030-01-01",
      untilSource: "typical",
    });
    expect(m.heading).toBe("2022 – 2030");
    expect(m.status).toEqual({ label: "Ready now", tone: "good" });
    expect(m.sourceLine).toBe(
      "From: typical for red wine, 2 years from vintage. Until: typical for red wine, 10 years from vintage. Set your own to override.",
    );
    expect(row(m, "drinkUntil")?.value).toBe("Jan 2030 · typical");
    expect(row(m, "drinkUntil")?.source).toBe("typical");
  });

  test("the owner's date overrides its end, and says so", () => {
    const m = freshnessModel(
      bottle({ drinkFrom: "2024-03-01" }),
      red2020,
      TODAY,
    );
    expect(m.window?.fromSource).toBe("user");
    expect(row(m, "drinkFrom")?.value).toBe("Mar 2024 · yours");
    expect(m.sourceLine).toBe(
      "From: your date. Until: typical for red wine, 10 years from vintage. Set your own to override.",
    );
  });

  test("both ends the owner's: no override prompt", () => {
    const m = freshnessModel(
      bottle({ drinkFrom: "2024-03-01", drinkUntil: "2040-12-31" }),
      red2020,
      TODAY,
    );
    expect(m.sourceLine).toBe("From: your date. Until: your date.");
    expect(m.heading).toBe("2024 – 2040");
  });

  test("a style with no row and no date shows no window (no estimate)", () => {
    const m = freshnessModel(
      bottle({ acquiredOn: "2026-01-10" }),
      { type: "SPIRIT", style: "BOURBON", form: null, vintageYear: null },
      TODAY,
    );
    expect(m.window).toBeNull();
    expect(m.heading).toBeNull();
    expect(m.status).toBeNull();
    expect(m.bar).toBeNull();
    expect(m.sourceLine).toBeNull();
    expect(row(m, "drinkFrom")?.value).toBeNull();
    expect(row(m, "acquiredOn")?.value).toBe("Jan 10");
  });

  test("an IPA closing within three months reads Drink soon", () => {
    const m = freshnessModel(
      bottle({ packagedOn: "2026-10-01" }),
      { type: "BEER", style: "INDIA_PALE_ALE", form: null, vintageYear: null },
      TODAY,
    );
    expect(m.window?.until).toBe("2027-01-01");
    expect(m.heading).toBe("Oct 2026 – Jan 2027");
    expect(m.status?.tone).toBe("soon");
    expect(m.sourceLine).toContain("typical for IPA, 3 months from bottling");
  });

  test("not ready yet, and past its window", () => {
    const young = freshnessModel(
      bottle(),
      { ...red2020, vintageYear: 2025 },
      TODAY,
    );
    expect(young.status).toEqual({
      label: "Not ready until Jan 2027",
      tone: "wait",
    });
    const old = freshnessModel(
      bottle(),
      { ...red2020, vintageYear: 2010 },
      TODAY,
    );
    expect(old.status?.tone).toBe("past");
  });

  test("the bar puts today inside the axis and the window within it", () => {
    const m = freshnessModel(bottle(), red2020, TODAY);
    const bar = m.bar;
    expect(bar).not.toBeNull();
    if (bar === null) return;
    expect(bar.start).toBeGreaterThanOrEqual(0);
    expect(bar.start + bar.width).toBeLessThanOrEqual(100);
    expect(bar.today).toBeGreaterThan(bar.start);
    expect(bar.today).toBeLessThan(bar.start + bar.width);
    expect(bar.axisFrom).toBe("2020");
  });

  test("W-6: the axis ends on the owner's Drink until, not the padding past it", () => {
    const m = freshnessModel(
      bottle({ drinkUntil: "2026-12-31" }),
      red2020,
      TODAY,
    );
    expect(m.window?.untilSource).toBe("user");
    expect(m.bar?.axisTo).toBe("2026");
    // The board keeps the prompt while one end is still typical.
    expect(m.sourceLine).toBe(
      "From: typical for red wine, 2 years from vintage. Until: your date. Set your own to override.",
    );
  });
});

describe("freshnessModel — opened", () => {
  test("an open bottle's card is its open life; the rows keep the cellar window", () => {
    const m = freshnessModel(
      bottle({ openAt: "2026-11-20T19:00:00.000Z", drinkUntil: "2035-01-01" }),
      red2020,
      TODAY,
    );
    expect(m.window).toEqual({
      from: "2026-11-23",
      fromSource: "typical",
      until: "2026-11-25",
      untilSource: "typical",
    });
    expect(m.heading).toBe("Best by Nov 25");
    expect(m.status).toEqual({ label: "Fresh", tone: "good" });
    expect(m.sourceLine).toBe("Typical for red wine once open: 3–5 days.");
    expect(row(m, "drinkUntil")?.value).toBe("Jan 2035 · yours");
  });

  test("open past its days is past its best", () => {
    const m = freshnessModel(
      bottle({ openAt: "2026-11-01T19:00:00.000Z" }),
      red2020,
      TODAY,
    );
    expect(m.status?.tone).toBe("past");
  });

  test("a finished bottle shows the cellar window, not an open life", () => {
    const m = freshnessModel(
      bottle({ openAt: "2026-11-01", emptyAt: "2026-11-02" }),
      red2020,
      TODAY,
    );
    expect(m.heading).toBe("2022 – 2030");
  });
});

describe("rows", () => {
  test("empty values read as Add (null); price and place are the owner's", () => {
    const empty = freshnessModel(bottle(), red2020, TODAY);
    expect(row(empty, "price")?.value).toBeNull();
    expect(row(empty, "location")?.value).toBeNull();
    const full = freshnessModel(
      bottle({
        priceAmount: 58,
        priceCurrency: "EUR",
        location: "Rack B, row 3",
      }),
      red2020,
      TODAY,
    );
    expect(row(full, "price")?.value).toBe("€58.00");
    expect(row(full, "location")?.value).toBe("Rack B, row 3");
    expect(full.rows.map((r) => r.label)).toEqual([
      "Bought",
      "Bottled",
      "Drink from",
      "Drink until",
      "Price",
      "Where it lives",
    ]);
  });

  test("an unknown currency code still shows the amount", () => {
    expect(formatPrice(12.5, "ZZZ")).toMatch(/12\.50/);
  });
});

describe("freshnessPatch", () => {
  const saved = bottle({
    acquiredOn: "2026-01-10",
    priceAmount: 58,
    priceCurrency: "EUR",
    location: "Rack B",
  });

  test("an untouched draft sends nothing", () => {
    expect(freshnessPatch(saved, draftOf(saved))).toEqual({
      ok: true,
      patch: {},
    });
  });

  test("only what changed; empty clears", () => {
    const result = freshnessPatch(saved, {
      ...draftOf(saved),
      acquiredOn: "",
      drinkUntil: "2030-06-01",
      location: "  Rack C  ",
    });
    expect(result).toEqual({
      ok: true,
      patch: { acquiredOn: null, drinkUntil: "2030-06-01", location: "Rack C" },
    });
  });

  test("the price pair travels together; a cleared price clears its currency", () => {
    expect(
      freshnessPatch(saved, { ...draftOf(saved), currency: "usd" }),
    ).toEqual({ ok: true, patch: { priceAmount: 58, priceCurrency: "USD" } });
    expect(freshnessPatch(saved, { ...draftOf(saved), price: "" })).toEqual({
      ok: true,
      patch: { priceAmount: null, priceCurrency: null },
    });
  });

  test("Opened (ITM-74): its own day sends nothing; a new day is that day; empty seals", () => {
    const open = bottle({ openAt: "2026-12-02T18:30:00Z" });
    const day = draftOf(open).openedOn;
    expect(day).toMatch(/^2026-12-0[23]$/);
    expect(freshnessPatch(open, draftOf(open))).toEqual({
      ok: true,
      patch: {},
    });
    const moved = freshnessPatch(open, {
      ...draftOf(open),
      openedOn: "2026-11-20",
    });
    expect(moved.ok).toBe(true);
    const sent = moved.ok ? moved.patch.openAt : undefined;
    expect(typeof sent).toBe("string");
    expect(draftOf(bottle({ openAt: sent ?? null })).openedOn).toBe(
      "2026-11-20",
    );
    expect(freshnessPatch(open, { ...draftOf(open), openedOn: "" })).toEqual({
      ok: true,
      patch: { openAt: null, percentageRemaining: 100 },
    });
    expect(draftOf(bottle()).openedOn).toBe("");
  });

  test("refuses what the server would", () => {
    const d = draftOf(bottle());
    expect(freshnessPatch(bottle(), { ...d, price: "12" }).ok).toBe(false);
    expect(
      freshnessPatch(bottle(), { ...d, price: "-1", currency: "EUR" }).ok,
    ).toBe(false);
    expect(
      freshnessPatch(bottle(), {
        ...d,
        drinkFrom: "2030-01-01",
        drinkUntil: "2029-01-01",
      }).ok,
    ).toBe(false);
    expect(
      freshnessPatch(bottle(), { ...d, location: "x".repeat(81) }).ok,
    ).toBe(false);
    for (const [price, currency, error] of [
      ["1,25,0", "USD", "Price is a number, 0 or more."],
      ["cheap", "USD", "Price is a number, 0 or more."],
      ["100000000", "USD", "That price is too high."],
      ["10", "ZZZ", "Choose a currency for the price."],
    ] as const) {
      expect(freshnessPatch(bottle(), { ...d, price, currency })).toEqual({
        ok: false,
        error,
      });
    }
  });

  test("a price as people type it (ITEM-18)", () => {
    expect(PRICE_MAX).toBe(BOTTLE_PRICE_MAX);
    for (const [typed, amount] of [
      ["48", 48],
      ["12.5", 12.5],
      ["12,50", 12.5],
      ["1,250", 1250],
      ["1,250.50", 1250.5],
      ["1.250,50", 1250.5],
      ["1 250,50", 1250.5],
      ["1,250,000.00", 1_250_000],
      [".5", 0.5],
      ["1,250,50", null],
      ["1.2.3", null],
      ["-1", null],
    ] as const) {
      expect([typed, parsePrice(typed)]).toEqual([typed, amount]);
    }
  });

  test("future dates are refused; Opened before Added is asked (ITEM-20, RESILIENCE-29)", () => {
    const now = new Date(2026, 11, 21, 9, 0);
    const d = draftOf(bottle());
    const patch = (over: Partial<typeof d>) =>
      freshnessPatch(bottle(), { ...d, ...over }, now);
    expect(patch({ openedOn: "2026-12-22" })).toEqual({
      ok: false,
      error: "Opened can’t be in the future.",
    });
    expect(patch({ acquiredOn: "9999-12-31" })).toEqual({
      ok: false,
      error: "Added can’t be in the future.",
    });
    // Today, before noon: now, never a time still to come.
    expect(patch({ openedOn: "2026-12-21" })).toEqual({
      ok: true,
      patch: { openAt: now.toISOString() },
    });
    const early = patch({ openedOn: "2025-01-01", acquiredOn: "2025-10-09" });
    expect(early.ok && early.ask).toMatch(/Opened is before Added/);
    // Dates that were already so are not asked about again.
    const old = bottle({
      openAt: "2025-01-01T12:00:00Z",
      acquiredOn: "2025-10-09",
    });
    expect(
      freshnessPatch(old, { ...draftOf(old), location: "Rack" }, now),
    ).toEqual({ ok: true, patch: { location: "Rack" } });
  });

  test("the level is sent only when it changed, and only for an open bottle (ITEM-13)", () => {
    const open = bottle({
      openAt: "2026-12-02T12:00:00Z",
      percentageRemaining: 80,
    });
    expect(freshnessPatch(open, draftOf(open))).toEqual({
      ok: true,
      patch: {},
    });
    expect(freshnessPatch(open, { ...draftOf(open), level: 35 })).toEqual({
      ok: true,
      patch: { percentageRemaining: 35 },
    });
    const sealed = bottle({ percentageRemaining: 100 });
    expect(freshnessPatch(sealed, { ...draftOf(sealed), level: 35 })).toEqual({
      ok: true,
      patch: {},
    });
    expect(
      freshnessPatch(open, { ...draftOf(open), openedOn: "", level: 35 }),
    ).toEqual({ ok: true, patch: { openAt: null, percentageRemaining: 100 } });
  });
});

describe("windowLine (ITEM-7)", () => {
  test("a wine by its vintage and style: past, or the month to drink it by", () => {
    expect(
      windowLine(bottle(), { ...red2020, vintageYear: 2006 }, TODAY),
    ).toMatch(/^Past its window, ended \w{3} 20\d\d, typical for this style$/);
    expect(windowLine(bottle(), red2020, TODAY)).toMatch(
      /^Drink by \w{3} 20\d\d, typical for this style$/,
    );
  });

  test("the owner's dates are theirs, and a wait says from when", () => {
    expect(
      windowLine(
        bottle({ drinkFrom: "2030-03-01", drinkUntil: "2035-03-01" }),
        red2020,
        TODAY,
      ),
    ).toBe("Drink from Mar 2030, your date");
  });

  test("no window, or a finished bottle: no line", () => {
    const unknown = { ...red2020, style: null, vintageYear: null };
    expect(windowLine(bottle(), unknown, TODAY)).toBeNull();
    expect(
      windowLine(bottle({ emptyAt: "2026-01-01T00:00:00Z" }), red2020, TODAY),
    ).toBeNull();
  });
});

describe("localDay (CR-12)", () => {
  test("the local calendar day, not the UTC one", () => {
    const tz = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      // 18:00 on 31 Dec in UTC-8 is 02:00 on 1 Jan UTC.
      const evening = new Date(Date.UTC(2026, 11, 31, 2 + 24, 0));
      expect(localDay(evening)).toBe("2026-12-31");
      expect(localDay(new Date(Date.UTC(2026, 0, 5, 12)))).toBe("2026-01-05");
    } finally {
      process.env.TZ = tz;
    }
  });
});

describe("W-20 · a tin of tea is not a bottle", () => {
  test("the rows say Packed, Best from and Best by", () => {
    const m = freshnessModel(
      bottle(),
      { type: "TEA", style: "oolong", form: null, vintageYear: null },
      TODAY,
    );
    expect(row(m, "packagedOn")?.label).toBe("Packed");
    expect(row(m, "drinkFrom")?.label).toBe("Best from");
    expect(row(m, "drinkUntil")?.label).toBe("Best by");
  });
  test("a wine keeps Bottled and Drink until", () => {
    const m = freshnessModel(bottle(), red2020, TODAY);
    expect(row(m, "packagedOn")?.label).toBe("Bottled");
    expect(row(m, "drinkUntil")?.label).toBe("Drink until");
  });
});

describe("freshnessDayText (FI2-26)", () => {
  const now = new Date(2026, 11, 8);
  test("the board's words, never mm/dd/yyyy", () => {
    expect(freshnessDayText("2025-10-09", now)).toBe("Oct 9, 2025");
    expect(freshnessDayText("2026-12-02", now)).toBe("Dec 2");
  });
  test("unset or unreadable is empty, for Choose", () => {
    expect(freshnessDayText("", now)).toBe("");
    expect(freshnessDayText("2025-02-30", now)).toBe("");
    expect(freshnessDayText("10/09/2025", now)).toBe("");
  });
});

describe("freshnessFieldText (F-84, W-b-21)", () => {
  test("This bottle's fields all carry the year, this year's too, so Added, Opened and Drink until read alike", () => {
    expect(freshnessFieldText("2025-10-09")).toBe("Oct 9, 2025");
    expect(freshnessFieldText("2026-12-02")).toBe("Dec 2, 2026");
    expect(freshnessFieldText(`${new Date().getFullYear()}-01-05`)).toBe(
      `Jan 5, ${new Date().getFullYear()}`,
    );
  });
  test("unset or unreadable is empty, for Choose", () => {
    expect(freshnessFieldText("")).toBe("");
    expect(freshnessFieldText("2025-02-30")).toBe("");
  });
});

describe("V2-7: a price as it was saved, and with its sign", () => {
  const priced = (priceAmount: number | null, priceCurrency: string | null) =>
    bottle({ priceAmount, priceCurrency });
  test("a saved price reopens as money, and saving it again changes nothing", () => {
    expect(draftOf(priced(1250.5, "USD")).price).toBe("1250.50");
    expect(draftOf(priced(48, "USD")).price).toBe("48");
    const b = priced(1250.5, "USD");
    expect(freshnessPatch(b, draftOf(b))).toEqual({ ok: true, patch: {} });
  });
  test("a sign before or after is read", () => {
    const b = priced(null, null);
    for (const [price, currency, amount] of [
      ["$48", "USD", 48],
      ["$1,250.50", "CAD", 1250.5],
      ["12,50 €", "EUR", 12.5],
    ] as const) {
      expect(freshnessPatch(b, { ...draftOf(b), price, currency })).toEqual({
        ok: true,
        patch: { priceAmount: amount, priceCurrency: currency },
      });
    }
  });
  test("another currency's sign is refused, never saved as this one", () => {
    const b = priced(null, null);
    expect(
      freshnessPatch(b, { ...draftOf(b), price: "€48", currency: "USD" }),
    ).toEqual({
      ok: false,
      error: "The price says € but the currency is USD. Change one of them.",
    });
    for (const price of ["$", "$$48", "$-1", "$4$8"]) {
      expect(
        freshnessPatch(b, { ...draftOf(b), price, currency: "USD" }).ok,
      ).toBe(false);
    }
  });
});
