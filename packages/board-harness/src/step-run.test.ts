// Suite for step-run.ts and tap.ts (ported from node-red-config tools/review-harness/step-run.test.mjs
// and tap.test.mjs): each setup verb run in a real browser against a page this test serves itself.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import { type Browser, chromium } from "playwright";
import { act, reachStep, StepError, untilPattern } from "./step-run.ts";

const PAGE = `<!doctype html><html><head><title>t</title></head><body>
<h1>Bench</h1>
<button onclick="document.body.insertAdjacentHTML('beforeend','<p>Nothing here yet</p>')">Empty the crate</button>
<button onclick="fetch('/api/graphql',{method:'POST',body:JSON.stringify({query:'mutation SaveThing { save }'})}).then(()=>document.body.insertAdjacentHTML('beforeend','<p>Saved</p>'),()=>document.body.insertAdjacentHTML('beforeend','<p>Offline</p>'))">Save</button>
<button id="held" onpointerdown="this.dataset.t=Date.now()" onpointerup="if(Date.now()-this.dataset.t>500)this.textContent='Held'">Hold me</button>
<label for="name">Name</label><input id="name">
<label for="kind">Kind</label><select id="kind"><option>Red</option><option>White</option></select>
<p id="motion"></p><script>document.getElementById('motion').textContent=matchMedia('(prefers-reduced-motion: reduce)').matches?'calm':'moving'</script>
<a href="/other">Other</a>
<script>/* stands in for React's hydration mark, which a tap waits for */for(const el of document.querySelectorAll('*'))el.__reactProps$t={}</script>
</body></html>`;

let server: Server;
let base = "";
let browser: Browser;
let mutations = 0;

before(async () => {
  server = createServer((req, res) => {
    if (req.url === "/api/graphql") {
      mutations++;
      res
        .writeHead(200, { "content-type": "application/json" })
        .end('{"data":{}}');
      return;
    }
    res
      .writeHead(200, { "content-type": "text/html" })
      .end(req.url === "/other" ? "<h1>Other page</h1>" : PAGE);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.close();
});

const step = (setup: string[]) => ({ label: 'Bench "x"', setup });

describe("reachStep", () => {
  it("taps, fills, selects and waits until text shows", async () => {
    const context = await browser.newContext();
    const at = await reachStep(
      context,
      step([
        "tap Empty the crate",
        "until Nothing here yet",
        "fill Name = Alpha",
        "select Kind = White",
      ]),
      {
        base,
        route: "/",
      },
    );
    assert.equal(await at.page.locator("#name").inputValue(), "Alpha");
    assert.equal(await at.page.locator("#kind").inputValue(), "White");
    assert.equal(at.writes(), 0);
    await context.close();
  });

  it("holds a press long enough to count as a hold", async () => {
    const context = await browser.newContext();
    const at = await reachStep(context, step(["hold Hold me"]), {
      base,
      route: "/",
    });
    assert.equal(await at.page.locator("#held").textContent(), "Held");
    await context.close();
  });

  it("counts a write and names its operation", async () => {
    const context = await browser.newContext();
    const before = mutations;
    const at = await reachStep(context, step(["tap Save", "until Saved"]), {
      base,
      route: "/",
    });
    assert.equal(at.writes(), 1);
    assert.equal(at.firstWrite(), "/api/graphql (SaveThing)");
    assert.equal(mutations, before + 1);
    await context.close();
  });

  it("drops the next mutation after offline (L13), and fails a step whose offline caught nothing", async () => {
    const context = await browser.newContext();
    const before = mutations;
    const at = await reachStep(
      context,
      step(["offline", "tap Save", "until Offline"]),
      { base, route: "/" },
    );
    assert.equal(mutations, before);
    assert.equal(at.writes(), 0);
    await assert.rejects(
      reachStep(context, step(["offline", "tap Empty the crate"]), {
        base,
        route: "/",
      }),
      /offline did not catch a write/,
    );
    await context.close();
  });

  it("goes to another path, and reloads under reduced motion", async () => {
    const context = await browser.newContext();
    const at = await reachStep(context, step(["motion reduce"]), {
      base,
      route: "/",
    });
    assert.equal(await at.page.locator("#motion").textContent(), "calm");
    const gone = await reachStep(context, step(["goto /{x}"]), {
      base,
      route: "/",
      fill: (p) => p.replace("{x}", "other"),
    });
    assert.equal(new URL(gone.page.url()).pathname, "/other");
    await context.close();
  });

  it("names the step, the action and the closest name when a target is missing", async () => {
    const context = await browser.newContext();
    await assert.rejects(
      reachStep(context, step(["tap Sav"]), { base, route: "/" }),
      (error: Error) => {
        assert.ok(error instanceof StepError);
        assert.match(
          error.message,
          /^Bench "x": tap "Sav": .*\(closest: "Save"\)/,
        );
        return true;
      },
    );
    await assert.rejects(
      reachStep(context, step(["until Never"]), {
        base,
        route: "/",
        untilMs: 300,
      }),
      /until "Never": never showed in 0 s/,
    );
    await assert.rejects(
      reachStep(context, step(["fill Nope = x"]), { base, route: "/" }),
      /no field labelled that/,
    );
    const page = await context.newPage();
    await assert.rejects(
      act(page, "swipe left", { step: { label: "S" }, visit: async () => {} }),
      /is not a setup action/,
    );
    await context.close();
  });
});

describe("untilPattern", () => {
  it("anchors an exact name, contains a loose one, and folds apostrophes", () => {
    assert.ok(untilPattern("Saved").test(" saved "));
    assert.ok(!untilPattern("Saved").test("Saved it"));
    assert.ok(untilPattern("~Saved").test("Saved it"));
    assert.ok(untilPattern("Sam's pick").test("Sam’s pick"));
  });
});
