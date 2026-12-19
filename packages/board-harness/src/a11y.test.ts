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

  it("reads a ring painted on the control's ::after as painted (a stretched link)", async () => {
    // Tailwind's `focus-visible:after:outline-2`: the ring is the pseudo-element's, not the node's.
    const p = await page(`<style>
      .row{position:relative;width:300px;height:56px}
      .row a{outline:none}
      .row a::after{content:"";position:absolute;inset:0;outline:0 solid transparent}
      .row a:focus-visible::after{outline:2px solid rgb(0, 160, 160)}</style>
      <div class="row"><a id="a" href="#x">Ridge</a></div>`);
    const fs = await checkA11yPage(p, where, { tabs: 3, touch: false });
    assert.deepEqual(rules(fs.filter((x) => x.rule.startsWith("focus"))), []);
    await p.close();
  });

  it("reads a ring drawn by a :focus-within wrapper as painted (a search field)", async () => {
    const p = await page(`<style>
      .wrap{width:300px;height:44px;border:1px solid rgb(80,80,80);display:flex}
      .wrap:focus-within{outline:2px solid rgb(0, 160, 160)}
      .wrap input{outline:none;border:0;background:transparent;flex:1}</style>
      <div class="wrap"><span><input id="q" aria-label="Search"></span></div>`);
    const fs = await checkA11yPage(p, where, { tabs: 3, touch: false });
    assert.deepEqual(rules(fs.filter((x) => x.rule.startsWith("focus"))), []);
    await p.close();
  });

  it("still names a control whose wrapper and pseudo-elements paint nothing on focus", async () => {
    const p = await page(`<style>
      a{outline:none}
      a::after{content:"";position:absolute;inset:0}</style>
      <div style="position:relative;width:300px;height:56px"><span><a id="a" href="#x">Ridge</a></span></div>`);
    const fs = await checkA11yPage(p, where, { tabs: 3, touch: false });
    assert.deepEqual(rules(fs.filter((x) => x.rule.startsWith("focus"))), [
      "focus-not-painted",
    ]);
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

  const targets = async (body: string) => {
    const p = await page(body, vp);
    const fs = await checkA11yPage(p, phone, { tabs: 0, touch: true });
    await p.close();
    return fs.filter((x) => x.rule === "touch-target").map((x) => x.what);
  };

  it("passes a title link on a row's top line whose ::after stretches over the row", async () => {
    // The rankings row: a 20 px tall title at the top of a 56 px row; the link's ::after covers the row.
    assert.deepEqual(
      await targets(`<style>.row{position:relative;width:343px;height:56px;margin:200px 16px}
        .row a{display:block;width:120px;height:20px;line-height:20px}
        .row a::after{content:"";position:absolute;inset:0}</style>
        <div class="row"><a href="#x">Ridge Lytton Springs</a><p style="margin:0">Zinfandel</p></div>`),
      [],
    );
  });

  it("looks through chrome from elsewhere drawn over a stretched row (a tab bar it scrolled under)", async () => {
    // /map phone: the list cannot scroll its last rows to the middle, and the tab bar covers them.
    assert.deepEqual(
      await targets(`<style>.row{position:relative;width:343px;height:56px;margin:780px 16px 0}
        .row button{display:block;width:150px;height:22px;padding:0;border:0}
        .row button::after{content:"";position:absolute;inset:0}
        nav{position:fixed;left:0;right:0;bottom:0;height:64px;background:#111}</style>
        <div class="row"><button>Copper Still</button><p style="margin:0">Cocktail bar</p></div>
        <nav aria-label="Tabs"></nav>`),
      [],
    );
  });

  it("judges a stretched row a sheet clips at its peek by the row's boxes", async () => {
    // /map phone: the place list sits in a sheet resting at its peek, which clips the row.
    assert.deepEqual(
      await targets(`<style>.peek{height:30px;overflow:hidden;margin:300px 0 0}
        .row{position:relative;width:343px;height:56px;margin:0 16px}
        .row button{display:block;width:150px;height:22px;padding:0;border:0}
        .row button::after{content:"";position:absolute;inset:0}</style>
        <div class="peek"><div class="row"><button>Copper Still</button><p style="margin:0">Cocktail bar</p></div></div>`),
      [],
    );
  });

  it("passes a switch whose <label for> makes the whole row its target", async () => {
    assert.deepEqual(
      await targets(`<div style="display:flex;width:343px;margin:200px 16px">
        <label for="sw" style="flex:1;min-height:48px;display:flex;align-items:center">Sound and haptics</label>
        <button id="sw" role="switch" aria-checked="false" style="width:36px;height:20px;padding:0"></button></div>`),
      [],
    );
  });

  it("measures a labelled input by the input, not by its label's text", async () => {
    // /sign-in: "Email" is 36×19 of text above a 343×44 field.
    assert.deepEqual(
      await targets(`<div style="margin:16px"><label for="e">Email</label>
        <input id="e" type="email" style="display:block;box-sizing:border-box;width:343px;height:44px"></div>`),
      [],
    );
  });

  it("still names a small control whose ::after covers only itself", async () => {
    const what =
      await targets(`<style>.x{position:relative;display:block;width:120px;height:20px;margin:200px 16px}
      .x::after{content:"";position:absolute;inset:0}</style><a class="x" href="#x">Ridge</a>`);
    assert.equal(what.length, 1, what.join(", "));
    assert.match(what[0] ?? "", /120×20/);
  });

  it("exempts a small link inside a sentence (WCAG 2.5.8's inline exception)", async () => {
    assert.deepEqual(
      await targets(
        `<p style="margin:200px 16px">Read the <a href="#x">terms</a> before you sign.</p>`,
      ),
      [],
    );
  });

  it("does not count hidden text as the sentence a small link sits in (innerText, F-6)", async () => {
    const what = await targets(
      `<p style="margin:200px 16px"><a href="#x">terms</a><span style="display:none">a sentence nobody sees</span></p>`,
    );
    assert.equal(what.length, 1, what.join(", "));
  });
});

describe("axe name mismatch", () => {
  it("drops label-content-name-mismatch when the only unmatched text is aria-hidden", async () => {
    const p = await page(
      `<a href="#me" aria-label="Me" style="display:block;width:64px"><span aria-hidden="true">T</span><span aria-hidden="true">Me</span></a>`,
    );
    const fs = await checkA11yPage(p, where, { tabs: 0, touch: false });
    assert.deepEqual(
      rules(fs).filter((r) => r === "axe/label-content-name-mismatch"),
      [],
    );
    await p.close();
  });

  it("keeps it when visible text is missing from the name", async () => {
    const p = await page(
      `<a href="#r" aria-label="Ridge Lytton Springs, New" style="display:block">Ridge Lytton Springs<span>New · 4 days ago</span></a>`,
    );
    const fs = await checkA11yPage(p, where, { tabs: 0, touch: false });
    assert.ok(
      rules(fs).includes("axe/label-content-name-mismatch"),
      rules(fs).join(", "),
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
