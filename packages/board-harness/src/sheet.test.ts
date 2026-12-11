// sheet.ts against static pages: a sheet that arrives, takes focus, holds Tab, closes on Escape and
// hands focus back passes; one that does none of that is named for each; a sheet whose entrance
// runs past the budget is named; an opener that opens nothing is a blocker.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { type Browser, chromium, type Page } from "playwright";
import { checkSheet } from "./sheet.ts";

let browser: Browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

const where = { route: "test", viewport: "phone", theme: "dark" } as const;

async function page(body: string): Promise<Page> {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await p.setContent(
    `<!doctype html><html lang="en"><head><title>t</title></head><body style="margin:0">${body}</body></html>`,
  );
  return p;
}

/** A sheet: rises over `ms`; `good` moves focus in, holds Tab, closes on Escape, returns focus. */
const sheetPage = (good: boolean, ms = 250) => `
  <style>
    #d{position:fixed;left:0;right:0;bottom:0;height:400px;background:#222;
       transform:translateY(100%);transition:transform ${ms}ms ease-out}
    #d.up{transform:none}
  </style>
  <button id="open">Filters</button><a href="#x">Elsewhere</a>
  <script>
    const open = document.getElementById("open");
    let opener = null;
    open.addEventListener("click", () => {
      opener = document.activeElement;
      const d = document.createElement("div");
      d.id = "d"; d.setAttribute("role", "dialog"); d.setAttribute("aria-label", "Filters");
      d.innerHTML = '<button id="one">One</button><button id="two">Two</button>';
      document.body.append(d);
      requestAnimationFrame(() => requestAnimationFrame(() => d.classList.add("up")));
      if (${good}) {
        d.querySelector("button").focus();
        d.addEventListener("keydown", (e) => {
          if (e.key === "Escape") { d.remove(); opener?.focus(); return; }
          if (e.key !== "Tab") return;
          const all = [...d.querySelectorAll("button")];
          const i = all.indexOf(document.activeElement);
          e.preventDefault();
          all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
        });
      }
    });
  </script>`;

describe("checkSheet", () => {
  it("passes a sheet that takes focus, holds Tab, closes on Escape and returns focus", async () => {
    const p = await page(sheetPage(true));
    const r = await checkSheet(p, "#open", { where });
    assert.deepEqual(
      r.findings.map((f) => `${f.rule}: ${f.what}`),
      [],
    );
    assert.ok(
      r.entranceMs !== null && r.entranceMs < 600,
      String(r.entranceMs),
    );
    await p.close();
  });

  it("names a sheet that leaves focus behind, lets Tab out and ignores Escape", async () => {
    const p = await page(sheetPage(false));
    const r = await checkSheet(p, "#open", { where });
    const rules = r.findings.map((f) => f.rule);
    assert.ok(rules.includes("sheet-focus-not-moved"), rules.join(", "));
    assert.ok(rules.includes("sheet-tab-escapes"), rules.join(", "));
    assert.ok(rules.includes("sheet-escape-does-not-close"), rules.join(", "));
    assert.ok(r.findings.every((f) => f.selector === "#open"));
    await p.close();
  });

  it("names an entrance that runs past the budget", async () => {
    const p = await page(sheetPage(true, 1200));
    const r = await checkSheet(p, "#open", { where, budgetMs: 600 });
    const f = r.findings.find((x) => x.rule === "sheet-entrance-slow");
    assert.ok(f, r.findings.map((x) => x.rule).join(", "));
    assert.equal(f.severity, "minor");
    await p.close();
  });

  it("names an opener that opens nothing as a blocker", async () => {
    const p = await page(`<button id="open">Filters</button>`);
    const r = await checkSheet(p, "#open", { where, arriveMs: 800 });
    assert.deepEqual(
      r.findings.map((f) => [f.rule, f.severity]),
      [["sheet-did-not-open", "blocker"]],
    );
    await p.close();
  });

  it("opens through whichever of several openers the page shows (a state that varies)", async () => {
    const p = await page(sheetPage(true));
    const r = await checkSheet(p, ["#youre-at", "#open"], { where });
    assert.deepEqual(
      r.findings.map((f) => `${f.rule}: ${f.what}`),
      [],
    );
    await p.close();
  });

  it("names an opener the page does not show", async () => {
    const p = await page(`<p>nothing</p>`);
    const r = await checkSheet(p, "#open", { where });
    assert.deepEqual(
      r.findings.map((f) => f.rule),
      ["sheet-opener-missing"],
    );
    await p.close();
  });
});
