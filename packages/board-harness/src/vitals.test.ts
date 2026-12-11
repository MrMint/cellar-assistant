// vitals.ts against pages this suite serves: a page with a long task and a layout shift breaks a
// budget and a calm one keeps it; a tap's next paint is read; a route with no budget is listed,
// and is a row only under --strict.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { type Browser, chromium } from "playwright";
import { landedElsewhere } from "./qa-page.ts";
import { parseRoutes } from "./qa-routes.ts";
import { judgeVitals, measureRoute, parseBudget } from "./vitals.ts";

let browser: Browser;
let server: Server;
let base: string;

const html = (body: string) =>
  `<!doctype html><html lang="en"><head><title>t</title></head><body style="margin:0">${body}</body></html>`;

const PAGES: Record<string, string> = {
  "/calm": html(
    `<h1>Calm</h1><p>A page that does nothing after it paints.</p>`,
  ),
  // A 400 ms task after first paint, and a block pushed down by an inserted banner.
  "/janky":
    html(`<h1>Janky</h1><p id="p">Text that the banner pushes down the page.</p>
    <script>
      setTimeout(() => { const t = performance.now(); while (performance.now() - t < 400) {} }, 150);
      setTimeout(() => {
        const b = document.createElement("div");
        b.style.height = "300px"; b.textContent = "banner";
        document.body.prepend(b);
      }, 300);
    </script>`),
  "/tap":
    html(`<button id="t" style="width:120px;height:60px">Busy</button><p id="o">0</p>
    <script>
      document.getElementById("t").addEventListener("pointerdown", () => {
        const t = performance.now(); while (performance.now() - t < 250) {}
        document.getElementById("o").textContent = "1";
      });
    </script>`),
};

before(async () => {
  browser = await chromium.launch();
  server = createServer((req, res) => {
    // A retired route: the server sends it on (Next's redirect() in a page), or the page does.
    if (req.url === "/retired") {
      res.writeHead(307, { location: "/calm" });
      res.end();
      return;
    }
    const body =
      req.url === "/moved"
        ? html(`<script>location.replace("/calm#waiting")</script>`)
        : PAGES[req.url ?? ""];
    res.writeHead(body === undefined ? 404 : 200, {
      "content-type": "text/html",
    });
    res.end(body ?? "not found");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  await browser?.close();
  await new Promise((r) => server?.close(r));
});

const budget = parseBudget(
  JSON.stringify({
    routes: {
      janky: { lcp: 2500, cls: 0.05, tbt: 100 },
      calm: { lcp: 2500, cls: 0.05, tbt: 100 },
      tap: { tap: 100 },
    },
  }),
  "test-budget",
);
const opts = {
  viewport: "desk" as const,
  theme: "dark" as const,
  throttle: false,
  afterMs: 600,
};

describe("vitals", () => {
  it("names a long task and a layout shift over budget", async () => {
    const m = await measureRoute(browser, { ...opts, base, path: "/janky" });
    assert.ok((m.tbt ?? 0) > 100, `tbt ${m.tbt}`);
    assert.ok((m.cls ?? 0) > 0.05, `cls ${m.cls}`);
    const r = judgeVitals("janky", "desk", "dark", m, budget, {
      strict: false,
    });
    assert.deepEqual(r.findings.map((f) => f.rule).sort(), [
      "vitals/cls",
      "vitals/tbt",
    ]);
    assert.ok(r.findings.every((f) => f.severity === "major"));
    assert.equal(r.unbudgeted, false);
  });

  it("finds nothing on a calm page inside the same budget", async () => {
    const m = await measureRoute(browser, { ...opts, base, path: "/calm" });
    assert.equal(typeof m.ttfb, "number");
    assert.equal(typeof m.fcp, "number");
    const r = judgeVitals("calm", "desk", "dark", m, budget, { strict: false });
    assert.deepEqual(r.findings, []);
  });

  it("reads a tap's next paint and judges it", async () => {
    const m = await measureRoute(browser, {
      ...opts,
      base,
      path: "/tap",
      taps: [{ name: "Busy", selector: "#t" }],
    });
    const tap = m.taps[0];
    assert.ok(
      tap?.nextPaint !== null && (tap?.nextPaint ?? 0) >= 200,
      JSON.stringify(tap),
    );
    const r = judgeVitals("tap", "desk", "dark", m, budget, { strict: false });
    assert.deepEqual(
      r.findings.map((f) => [f.rule, f.selector]),
      [["vitals/tap", "#t"]],
    );
  });

  it("lists a route with no budget, and makes it a row only under --strict", async () => {
    const m = await measureRoute(browser, { ...opts, base, path: "/calm" });
    const loose = judgeVitals("other", "desk", "dark", m, budget, {
      strict: false,
    });
    assert.equal(loose.unbudgeted, true);
    assert.deepEqual(loose.findings, []);
    const strict = judgeVitals("other", "desk", "dark", m, budget, {
      strict: true,
    });
    assert.deepEqual(
      strict.findings.map((f) => [f.rule, f.severity]),
      [["vitals/no-budget", "major"]],
    );
  });

  it("measures only the taps meant for the viewport", async () => {
    const m = await measureRoute(browser, {
      ...opts,
      base,
      path: "/tap",
      taps: [{ name: "Busy", selector: "#t", only: "phone" }],
    });
    assert.deepEqual(m.taps, []);
  });

  it("reads a tap's and a sheet opener's viewport, and a list of openers, from the routes file", () => {
    const [r] = parseRoutes(
      JSON.stringify({
        routes: [
          {
            name: "home",
            path: "/",
            taps: [{ name: "You", selector: "#y", only: "phone" }],
            sheets: [{ name: "Where", opener: ["#a", "#b"] }],
          },
        ],
      }),
      "routes",
    );
    assert.equal(r?.taps[0]?.only, "phone");
    assert.deepEqual(r?.sheets[0]?.opener, ["#a", "#b"]);
    assert.throws(
      () =>
        parseRoutes(
          JSON.stringify({
            routes: [
              {
                name: "x",
                path: "/",
                taps: [{ name: "t", selector: "#t", only: "tablet" }],
              },
            ],
          }),
          "routes",
        ),
      /taps\[0\]: "only" is phone or desk/,
    );
  });

  it("names where a redirected route landed, and nothing for one that stays", async () => {
    const m = await measureRoute(browser, { ...opts, base, path: "/retired" });
    assert.equal(landedElsewhere("/retired", m.landed), "/calm");
    const page = await browser.newPage();
    await page.goto(`${base}/moved`);
    await page.waitForURL(/calm/);
    assert.equal(landedElsewhere("/moved", page.url()), "/calm#waiting");
    assert.equal(landedElsewhere("/calm/", `${base}/calm`), null);
    assert.equal(landedElsewhere("/calm?x=1", `${base}/calm?x=1#top`), null);
    await page.close();
  });

  it("refuses a budget with an unknown metric", () => {
    assert.throws(
      () => parseBudget(JSON.stringify({ routes: { a: { lpc: 1 } } }), "b"),
      /b: routes\.a: unknown metric "lpc"/,
    );
  });
});
