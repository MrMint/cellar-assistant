// Suite for step-run.ts and tap.ts (ported from node-red-config tools/review-harness/step-run.test.mjs
// and tap.test.mjs): each setup verb run in a real browser against a page this test serves itself.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { type Browser, chromium } from "playwright";
import { currentAiScenario } from "./ai-scenario.ts";
import { act, reachStep, StepError, untilPattern } from "./step-run.ts";
import { aiOffBody, setFixtureClock } from "./stubs.ts";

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

const PROBE = `<!doctype html><html><body><p id="cam">cam ?</p><p id="geo">geo ?</p><p id="ai">ai ?</p><p id="now"></p>
<script>
const put = (id, t) => { document.getElementById(id).textContent = t; };
put('now', new Date(Date.now()).toISOString() + ' ' + document.cookie);
navigator.mediaDevices.getUserMedia({ video: true }).then((s) => put('cam', 'cam stream ' + s.getVideoTracks().length), (e) => put('cam', 'cam ' + e.name));
if (location.search.includes('geo')) navigator.geolocation.getCurrentPosition((p) => put('geo', location.search.includes('geo') && p.coords.latitude !== 0 ? 'geo at ' + p.coords.latitude + ',' + p.coords.longitude : 'geo here'), (e) => put('geo', 'geo ' + e.code));
fetch('/api/graphql', { method: 'POST', body: JSON.stringify({ query: 'query AiCapabilities { me { aiCapabilities { recipePhoto menuScan } } }' }) })
  .then((r) => r.json()).then((j) => put('ai', 'ai ' + j.data.me.aiCapabilities.recipePhoto + ' ' + j.data.me.aiCapabilities.menuScan));
</script></body></html>`;

// Sends a query and a mutation, and says what came back and whether the browser is online.
const API_PROBE = `<!doctype html><html><body><p id="q">q waiting</p><p id="m">m ?</p><p id="net">net ?</p>
<script>
const put = (id, t) => { document.getElementById(id).textContent = t; };
const send = (query) => fetch('/api/graphql', { method: 'POST', headers: { 'x-probe': '1' }, body: JSON.stringify({ query }) });
send('query Probe { me { id } }').then((r) => put('q', 'q ' + r.status), () => put('q', 'q dropped'));
send('mutation ProbeWrite { save }').then((r) => put('m', 'm ' + r.status), () => put('m', 'm dropped'));
put('net', navigator.onLine ? 'net online' : 'net offline');
addEventListener('offline', () => put('net', 'net offline'));
</script></body></html>`;

// hover, pick (a ⌘/Ctrl click) and drag (files held over the window or over one zone), phase 5C.
const VERBS = `<!doctype html><html><body>
<button id="hov" onmouseenter="this.textContent='Hovered'">Hover me</button>
<button id="pk" onclick="this.textContent=(event.metaKey||event.ctrlKey)?'Picked':'Plain'">Pick me</button>
<p id="win">win none</p>
<div id="zone" role="group" aria-label="Drop photos here" style="width:200px;height:80px">zone none</div>
<input id="photo" type="file" accept="image/*" hidden>
<input id="sheet" type="file" accept=".csv,.tsv" hidden onchange="this.files[0].text().then((t) => { document.getElementById('win').textContent = 'chose ' + this.files[0].name + ' ' + t.trim().split('\\n').length; })">
<script>
addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) document.getElementById('win').textContent = 'win ' + e.dataTransfer.items.length + ' ' + e.dataTransfer.items[0].type; });
document.getElementById('zone').addEventListener('dragenter', (e) => { e.preventDefault(); e.currentTarget.textContent = 'zone ' + e.dataTransfer.items.length; });
for (const el of document.querySelectorAll('*')) el.__reactProps$t = {};
</script></body></html>`;

// This file's own scenario: board-shot.test.ts runs beside it and clears the provider's.
const scenarioDir = mkdtempSync(join(tmpdir(), "step-run-scenario-"));
process.env.BOARD_AI_SCENARIO_FILE = join(scenarioDir, "ai-scenario.json");
after(() => rmSync(scenarioDir, { recursive: true, force: true }));

let server: Server;
let base = "";
let browser: Browser;
let mutations = 0;

before(async () => {
  server = createServer((req, res) => {
    if (req.url === "/api/graphql" && req.headers["x-probe"] === undefined) {
      let body = "";
      req.on("data", (c) => {
        body += c;
      });
      req.on("end", () => {
        if (body.includes("aiCapabilities")) {
          res
            .writeHead(200, { "content-type": "application/json" })
            .end(
              '{"data":{"me":{"aiCapabilities":{"recipePhoto":true,"menuScan":true}}}}',
            );
          return;
        }
        mutations++;
        res
          .writeHead(200, { "content-type": "application/json" })
          .end('{"data":{}}');
      });
      return;
    }
    if (req.url?.startsWith("/verbs")) {
      res.writeHead(200, { "content-type": "text/html" }).end(VERBS);
      return;
    }
    if (req.url?.startsWith("/api-probe")) {
      res.writeHead(200, { "content-type": "text/html" }).end(API_PROBE);
      return;
    }
    if (req.url?.startsWith("/probe")) {
      res.writeHead(200, { "content-type": "text/html" }).end(PROBE);
      return;
    }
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

describe("camera, geolocation and ai stubs (phase 5A)", () => {
  it("fails the camera as busy, denies a position and turns the AI off, each over a reload", async () => {
    const context = await browser.newContext();
    const at = await reachStep(
      context,
      step([
        "camera notreadable",
        "geolocation deny",
        "ai off",
        "until ~ai false",
      ]),
      { base, route: "/probe?geo" },
    );
    assert.equal(
      await at.page.locator("#cam").textContent(),
      "cam NotReadableError",
    );
    assert.equal(await at.page.locator("#geo").textContent(), "geo 1");
    assert.equal(await at.page.locator("#ai").textContent(), "ai false false");
    assert.equal(at.writes(), 0);
    await context.close();
  });

  it("ai scenario writes the fixture provider's scenario, and the next step starts with none (L74)", async () => {
    const context = await browser.newContext();
    const at = await reachStep(context, step(["ai scenario sure"]), {
      base,
      route: "/probe",
    });
    assert.equal(currentAiScenario(), "sure");
    assert.equal(at.writes(), 0);
    await reachStep(context, step([]), { base, route: "/probe" });
    assert.equal(currentAiScenario(), null);
    await context.close();
  });

  it("denies the camera, finds none, or gives a fake stream", async () => {
    for (const [mode, want] of [
      ["denied", "cam NotAllowedError"],
      ["notfound", "cam NotFoundError"],
      ["fake", "cam stream 1"],
    ] as const) {
      const context = await browser.newContext();
      const at = await reachStep(
        context,
        step([`camera ${mode}`, "until ~cam "]),
        {
          base,
          route: "/probe",
        },
      );
      await at.page.waitForFunction(
        () => !document.getElementById("cam")?.textContent?.includes("?"),
      );
      assert.equal(await at.page.locator("#cam").textContent(), want, mode);
      await context.close();
    }
  });

  it("refuses a camera mode it does not know", async () => {
    const context = await browser.newContext();
    await assert.rejects(
      reachStep(context, step(["camera broken"]), { base, route: "/probe" }),
      (e: Error) =>
        e instanceof StepError && /names no camera mode/.test(e.message),
    );
    await context.close();
  });

  it("aiOffBody turns only aiCapabilities' flags false", () => {
    assert.deepEqual(
      aiOffBody({
        data: {
          me: {
            id: "u",
            admin: true,
            aiCapabilities: { a: true, b: false, __typename: "X" },
          },
        },
      }),
      {
        data: {
          me: {
            id: "u",
            admin: true,
            aiCapabilities: { a: false, b: false, __typename: "X" },
          },
        },
      },
    );
  });
});

describe("api and network (H5-19)", () => {
  it("api hold leaves queries unanswered and lets a mutation through", async () => {
    const context = await browser.newContext();
    const at = await reachStep(context, step(["api hold", "until m 200"]), {
      base,
      route: "/api-probe",
    });
    await at.page.waitForTimeout(300);
    assert.equal(await at.page.locator("#q").textContent(), "q waiting");
    await context.close();
  });

  it("api fail answers queries 503 and lets a mutation through", async () => {
    const context = await browser.newContext();
    const at = await reachStep(context, step(["api fail", "until q 503"]), {
      base,
      route: "/api-probe",
    });
    assert.equal(await at.page.locator("#m").textContent(), "m 200");
    await context.close();
  });

  it("network offline takes the browser offline where it stands", async () => {
    const context = await browser.newContext();
    const at = await reachStep(context, step(["network offline"]), {
      base,
      route: "/api-probe",
    });
    assert.equal(await at.page.locator("#net").textContent(), "net offline");
    await context.close();
  });

  it("storage sets a localStorage key, placeholders filled, then reloads", async () => {
    const context = await browser.newContext();
    const at = await reachStep(
      context,
      step(["storage ca-where-last-cellar = {cellar:me/Home Cellar}"]),
      {
        base,
        route: "/api-probe",
        fill: (p) => p.replace("{cellar:me/Home Cellar}", "cellar-1"),
      },
    );
    assert.equal(
      await at.page.evaluate(() =>
        window.localStorage.getItem("ca-where-last-cellar"),
      ),
      "cellar-1",
    );
    assert.equal(new URL(at.page.url()).pathname, "/api-probe");
    await context.close();
  });

  it("cookie sets a cookie on the page's origin, then reloads", async () => {
    const context = await browser.newContext();
    const at = await reachStep(
      context,
      step(["cookie user_location = 43.0762,-89.3849"]),
      { base, route: "/api-probe" },
    );
    const cookies = await context.cookies(base);
    assert.equal(
      cookies.find((c) => c.name === "user_location")?.value,
      "43.0762,-89.3849",
    );
    assert.match(
      await at.page.evaluate(() => document.cookie),
      /user_location=43\.0762,-89\.3849/,
    );
    await context.close();
  });

  it("refuses an api or network mode it does not know", async () => {
    const context = await browser.newContext();
    await assert.rejects(
      reachStep(context, step(["api slow"]), { base, route: "/api-probe" }),
      (e: Error) =>
        e instanceof StepError && /names no api mode/.test(e.message),
    );
    await context.close();
  });
});

describe("down (press without release)", () => {
  it("presses past the hold threshold and never releases", async () => {
    const context = await browser.newContext();
    const at = await reachStep(context, step(["down Hold me"]), {
      base,
      route: "/",
    });
    // The button flips to "Held" only on pointerup: still "Hold me" while the press is held.
    assert.equal(await at.page.locator("#held").textContent(), "Hold me");
    assert.ok(
      Number(await at.page.locator("#held").getAttribute("data-t")) > 0,
    );
    await at.page.mouse.up();
    assert.equal(await at.page.locator("#held").textContent(), "Held");
    await context.close();
  });
});

describe("hover, pick and drag (phase 5C manifest)", () => {
  it("hovers a named element without clicking it", async () => {
    const context = await browser.newContext();
    const at = await reachStep(context, step(["hover Hover me"]), {
      base,
      route: "/verbs",
    });
    assert.equal(await at.page.locator("#hov").textContent(), "Hovered");
    await context.close();
  });

  it("picks with the platform's multi-select modifier held, and a tap stays plain", async () => {
    const context = await browser.newContext();
    const at = await reachStep(context, step(["pick Pick me"]), {
      base,
      route: "/verbs",
    });
    assert.equal(await at.page.locator("#pk").textContent(), "Picked");
    await act(at.page, "tap Picked", {
      step: { label: "x" },
      visit: async () => {},
    });
    assert.equal(await at.page.locator("#pk").textContent(), "Plain");
    await context.close();
  });

  it("holds n image files over the window, or over the zone it names", async () => {
    const context = await browser.newContext();
    const at = await reachStep(context, step(["drag 3"]), {
      base,
      route: "/verbs",
    });
    assert.equal(
      await at.page.locator("#win").textContent(),
      "win 3 image/jpeg",
    );
    assert.equal(await at.page.locator("#zone").textContent(), "zone none");
    await act(at.page, "drag 2 onto Drop photos here", {
      step: { label: "x" },
      visit: async () => {},
    });
    assert.equal(await at.page.locator("#zone").textContent(), "zone 2");
    await context.close();
  });

  it("chooses an asset in the input that takes its kind of file", async () => {
    const context = await browser.newContext();
    const at = await reachStep(
      context,
      step(["choose cellar-200.csv", "until chose cellar-200.csv 201"]),
      { base, route: "/verbs" },
    );
    await assert.rejects(
      act(at.page, "choose fake-camera.y4m", {
        step: { label: "x" },
        visit: async () => {},
      }),
      (e: unknown) => e instanceof StepError && /no file input/.test(e.message),
    );
    await context.close();
  });

  it("geolocation <lat>,<lng> grants the permission and puts the browser there, over a reload", async () => {
    const context = await browser.newContext();
    const at = await reachStep(
      context,
      step(["geolocation 43.0747,-89.387", "until ~geo at"]),
      { base, route: "/probe?geo" },
    );
    assert.equal(
      await at.page.locator("#geo").textContent(),
      "geo at 43.0747,-89.387",
    );
    await context.close();
  });

  it("api hold writes leaves a mutation unanswered, so the page stays busy and nothing is written", async () => {
    const context = await browser.newContext();
    const before = mutations;
    const at = await reachStep(
      context,
      step(["api hold writes", "tap Save", "wait 300"]),
      { base, route: "/" },
    );
    assert.equal(await at.page.getByText("Saved").count(), 0);
    assert.equal(await at.page.getByText("Offline").count(), 0);
    assert.equal(at.writes(), 0);
    assert.equal(mutations, before);
    await context.close();
  });

  it("names the closest name when a hover, pick or drag target is missing", async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${base}/verbs`);
    for (const action of [
      "hover Hover you",
      "pick Pick you",
      "drag 1 onto Drop photo here",
    ]) {
      await assert.rejects(
        act(page, action, { step: { label: "x" }, visit: async () => {} }),
        (e: unknown) => e instanceof StepError && /closest/i.test(e.message),
      );
    }
    await context.close();
  });
});

describe("fixture clock (MC-clock)", () => {
  it("sets the ca-fixture-now cookie and freezes Date at the fixture day", async () => {
    const context = await browser.newContext();
    await setFixtureClock(context, base, "2026-12-02T18:00:00");
    const page = await context.newPage();
    await page.goto(`${base}/probe`);
    const text = (await page.locator("#now").textContent()) ?? "";
    assert.ok(
      text.startsWith(new Date("2026-12-02T18:00:00").toISOString()),
      text,
    );
    assert.match(text, /ca-fixture-now=2026-12-02T18%3A00%3A00/);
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
