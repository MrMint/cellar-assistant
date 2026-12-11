// a11y.ts against static pages: axe finds a known violation, a focus that paints nothing is
// named (judged after the transition settles, so a ring that fades in passes), a Tab past the last
// control reads as the browser's wrap, and a touch target under 44 px is named unless its hit area
// is extended.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { type Browser, chromium, type Page } from "playwright";
import { checkA11yPage, markWraps, runAxe, tabWalk } from "./a11y.ts";
import { dedupe, type Finding } from "./qa-report.ts";

let browser: Browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

const where = { route: "test", viewport: "desk", theme: "dark" } as const;

async function page(
  body: string,
  viewport = { width: 1280, height: 800 },
): Promise<Page> {
  const p = await browser.newPage({ viewport });
  await p.setContent(
    `<!doctype html><html lang="en"><head><title>t</title></head><body style="margin:0"><main>${body}</main></body></html>`,
  );
  return p;
}

const rules = (fs: readonly Finding[]) => fs.map((f) => f.rule);

describe("axe", () => {
  it("names a button with no accessible name", async () => {
    const p = await page(
      `<button id="x"><svg width="20" height="20"></svg></button>`,
    );
    const v = await runAxe(p);
    const hit = v.find((x) => x.id === "button-name");
    assert.ok(hit, `button-name not found in ${v.map((x) => x.id).join(", ")}`);
    assert.equal(hit.nodes[0]?.target, "#x");
    await p.close();
  });

  it("finds nothing on the same button once it has a name", async () => {
    const p = await page(
      `<button id="x" aria-label="Close"><svg width="20" height="20"></svg></button>`,
    );
    assert.deepEqual(
      (await runAxe(p)).map((x) => x.id),
      [],
    );
    await p.close();
  });

  it("ranks a critical violation a blocker", async () => {
    const p = await page(
      `<button id="x"><svg width="20" height="20"></svg></button>`,
    );
    const fs = await checkA11yPage(p, where, { tabs: 0, touch: false });
    const f = fs.find((x) => x.rule === "axe/button-name");
    assert.equal(f?.severity, "blocker");
    assert.equal(f?.selector, "#x");
    await p.close();
  });
});

describe("focus paint", () => {
  it("names a control whose focus paints nothing", async () => {
    const p = await page(`<style>button:focus{outline:none}</style>
      <button id="a" style="width:60px;height:60px">One</button>`);
    const fs = await checkA11yPage(p, where, { tabs: 3, touch: false });
    const f = fs.find((x) => x.rule === "focus-not-painted");
    assert.ok(f, rules(fs).join(", "));
    assert.equal(f.severity, "major");
    assert.equal(f.selector, "#a");
    await p.close();
  });

  it("reads a ring that fades in after a delay as painted, once it settles", async () => {
    const p = await page(`<style>
      button{outline:2px solid transparent;outline-offset:2px;transition:outline-color 300ms 200ms}
      button:focus-visible{outline-color:rgb(0, 160, 160)}</style>
      <button id="a" style="width:60px;height:60px">One</button>`);
    const fs = await checkA11yPage(p, where, { tabs: 3, touch: false });
    assert.deepEqual(
      fs.filter((x) => x.rule.startsWith("focus")),
      [],
    );
    await p.close();
  });

  it("reads a focus shown by its background as painted", async () => {
    const p =
      await page(`<style>button{outline:none;background:rgb(30,30,30);color:white}
      button:focus-visible{background:rgb(0,120,120)}</style>
      <button id="a" style="width:60px;height:60px">One</button>`);
    const fs = await checkA11yPage(p, where, { tabs: 3, touch: false });
    assert.deepEqual(rules(fs.filter((x) => x.rule.startsWith("focus"))), []);
    await p.close();
  });

  it("reads a body stop between the last and the first control as the wrap", async () => {
    const p = await page(`<button>One</button><button>Two</button>`);
    const stops = await tabWalk(p, { tabs: 4 });
    assert.equal(stops[2]?.atBody, true);
    assert.equal(stops[2]?.wrapped, true);
    assert.equal(stops[2]?.lost, false);
    await p.close();
  });

  it("keeps a body stop that is not at the wrap as lost", () => {
    const stops = markWraps([
      {
        n: 1,
        what: "button",
        first: true,
        last: false,
        atBody: false,
        lost: false,
      },
      {
        n: 2,
        what: "body",
        first: false,
        last: false,
        atBody: true,
        lost: true,
      },
      {
        n: 3,
        what: "button",
        first: false,
        last: false,
        atBody: false,
        lost: false,
      },
    ]);
    assert.equal(stops[1]?.lost, true);
    assert.equal(stops[1]?.wrapped, undefined);
  });
});

describe("touch targets", () => {
  const phone = { ...where, viewport: "phone" } as const;
  const vp = { width: 390, height: 844 };

  it("names a 20 px control as major, under WCAG 2.2's 24 px floor", async () => {
    const p = await page(
      `<button id="s" aria-label="Close" style="width:20px;height:20px;padding:0"></button>`,
      vp,
    );
    const f = (await checkA11yPage(p, phone, { tabs: 0, touch: true })).find(
      (x) => x.rule === "touch-target",
    );
    assert.equal(f?.severity, "major");
    assert.equal(f?.selector, "#s");
    await p.close();
  });

  it("names a 32 px control as minor", async () => {
    const p = await page(
      `<button id="s" aria-label="Close" style="width:32px;height:32px;padding:0"></button>`,
      vp,
    );
    const f = (await checkA11yPage(p, phone, { tabs: 0, touch: true })).find(
      (x) => x.rule === "touch-target",
    );
    assert.equal(f?.severity, "minor");
    await p.close();
  });

  it("passes a 44 px control, and a small one whose hit area a pseudo-element extends", async () => {
    const p = await page(
      `<style>.x{position:relative;width:24px;height:24px;padding:0;border:0}
        .x::before{content:"";position:absolute;inset:-12px}</style>
       <div style="padding:40px"><button aria-label="Big" style="width:44px;height:44px"></button>
       <button class="x" aria-label="Small"></button></div>`,
      vp,
    );
    const fs = await checkA11yPage(p, phone, { tabs: 0, touch: true });
    assert.deepEqual(
      fs.filter((x) => x.rule === "touch-target").map((x) => x.what),
      [],
    );
    await p.close();
  });
});

describe("report rows", () => {
  it("folds the same node failing the same rule across viewports and themes into one row", () => {
    const base = {
      tool: "a11y" as const,
      severity: "minor" as const,
      route: "home",
      rule: "touch-target",
      what: "32×32",
      selector: "#s",
    };
    const rows = dedupe([
      { ...base, viewport: "phone", theme: "dark" },
      { ...base, viewport: "phone", theme: "light" },
      { ...base, viewport: "desk", theme: "dark", severity: "major" },
      { ...base, selector: "#t", viewport: "phone", theme: "dark" },
    ]);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0]?.viewports, ["phone", "desk"]);
    assert.deepEqual(rows[0]?.themes, ["dark", "light"]);
    assert.equal(rows[0]?.severity, "major");
    assert.equal(rows[0]?.count, 3);
  });
});
