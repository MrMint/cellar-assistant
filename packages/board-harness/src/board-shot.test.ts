// Suite for the board-shot CLI: `check`, `boards` on the synthetic boards in test-fixtures/ (the
// real board shape: a `start` enum, a `theme` enum and `$preview`), `routes` against a page this
// test serves itself, and `pairs`. Nothing here reads the owner's boards (L1) or touches a stack.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pngSize } from "./lib.ts";

const CLI = fileURLToPath(new URL("./board-shot.ts", import.meta.url));
const FIXTURES = fileURLToPath(new URL("../test-fixtures/", import.meta.url));
const MANIFEST = join(FIXTURES, "boards", "manifest.json");
const FIXTURE_LIST = join(FIXTURES, "fixtures.json");
const CAST = join(FIXTURES, "cast.json");

const run = (args: string[], env: Record<string, string> = {}) =>
  new Promise<{ code: number; out: string; err: string }>((done) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      { env: { ...process.env, ...env }, timeout: 240_000 },
      (error, out, err) =>
        done({ code: error ? Number(error.code ?? 1) : 0, out, err }),
    );
  });

// The app stand-in: sign-in, a page per route, a mutation endpoint, and a theme that follows the
// system scheme the way the client's "phone" theme does. Buttons carry React's hydration mark.
const page = (
  body: string,
) => `<!doctype html><html><head><meta name="viewport" content="width=device-width">
<style>html{color-scheme:light}html[data-theme=dark]{color-scheme:dark;background:#000;color:#fff}</style>
<script>const m=matchMedia('(prefers-color-scheme: dark)');const t=()=>document.documentElement.dataset.theme=m.matches?'dark':'light';t();m.addEventListener('change',t)</script>
</head><body><main>${body}</main><script>for(const el of document.querySelectorAll('*'))el.__reactProps$t={}</script></body></html>`;
const HOME = page(`<h1>Bench</h1>
<button onclick="document.querySelector('main').insertAdjacentHTML('beforeend','<p>Nothing here yet</p>')">Empty the crate</button>
<button onclick="fetch('/api/graphql',{method:'POST',body:JSON.stringify({query:'mutation SaveThing { save }'})})">Save</button>`);

let server: Server;
let base = "";
let signIns = 0;
const work = mkdtempSync(join(tmpdir(), "board-shot-"));
const out = join(work, "out");
const env = { BOARD_SHOT_CACHE: join(work, "cache") };

before(async () => {
  server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      if (req.url === "/api/auth/sign-in/email") {
        signIns++;
        res.writeHead(200, { "set-cookie": "session=s; Path=/" }).end("{}");
      } else if (req.url === "/api/graphql")
        res.writeHead(200, { "content-type": "application/json" }).end("{}");
      else if (req.url === "/")
        res.writeHead(200, { "content-type": "text/html" }).end(HOME);
      else if (req.url === "/items/i-1")
        res
          .writeHead(200, { "content-type": "text/html" })
          .end(page("<h1>Alpha Red</h1>"));
      else res.writeHead(404).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
});
after(() => server?.close());

describe("board-shot check", () => {
  it("passes the synthetic manifest, and names each problem with its entry's index", async () => {
    const ok = await run([
      "check",
      "--manifest",
      MANIFEST,
      "--fixtures",
      FIXTURE_LIST,
    ]);
    assert.equal(ok.code, 0, ok.err);
    assert.match(ok.out, /4 steps check out/);
    const bad = join(work, "bad.json");
    writeFileSync(
      bad,
      JSON.stringify({
        steps: [
          {
            board: "Crates",
            step: "Full",
            route: "/",
            viewport: "phone",
            fixture: "tiny",
          },
          {
            board: "Crate",
            step: "Half",
            route: "/",
            viewport: "phone",
            fixture: "tiny",
          },
          {
            board: "Crate",
            step: "Empty",
            route: "/",
            viewport: "phone",
            fixture: "huge",
          },
        ],
      }),
    );
    const r = await run([
      "check",
      "--manifest",
      bad,
      "--boards",
      join(FIXTURES, "boards"),
      "--fixtures",
      FIXTURE_LIST,
    ]);
    assert.equal(r.code, 1);
    assert.match(r.err, /steps\[0\]: unknown board "Crates"/);
    assert.match(r.err, /steps\[1\]: unknown state "Half" on Crate/);
    assert.match(r.err, /steps\[2\]: unknown fixture "huge"/);
    writeFileSync(
      bad,
      JSON.stringify({
        steps: [
          {
            board: "Crate",
            step: "Full",
            route: "/",
            viewport: "phone",
            fixture: "tiny",
            setup: ["clock 07:30"],
          },
        ],
      }),
    );
    const health = await run([
      "check",
      "--manifest",
      bad,
      "--boards",
      join(FIXTURES, "boards"),
      "--fixtures",
      FIXTURE_LIST,
    ]);
    assert.match(health.err, /steps\[0\]: .*clock is a Fettle health verb/);
  });
});

describe("board-shot boards, routes and pairs", () => {
  it("renders each state in each theme the board draws, with its outline and text", async () => {
    const r = await run(
      [
        "boards",
        "--manifest",
        MANIFEST,
        "--fixtures",
        FIXTURE_LIST,
        "--out",
        out,
      ],
      env,
    );
    assert.equal(r.code, 0, r.err);
    const frames = join(out, "frames");
    for (const f of [
      "Crate.full.light.png",
      "Crate.full.dark.png",
      "Crate.empty.dark.png",
      "Crate.sam-s-pick.light.png",
      "Crate-desktop.list.dark.png",
    ])
      assert.ok(existsSync(join(frames, f)), f);
    assert.equal(
      existsSync(join(frames, "Crate-desktop.list.light.png")),
      false,
    );
    assert.deepEqual(
      pngSize(readFileSync(join(frames, "Crate.full.light.png"))),
      { width: 780, height: 1688 },
    );
    assert.deepEqual(
      pngSize(readFileSync(join(frames, "Crate-desktop.list.dark.png"))),
      { width: 2560, height: 1600 },
    );
    const outline = readFileSync(
      join(frames, "Crate.full.outline.json"),
      "utf8",
    );
    assert.match(outline, /Bottles/);
    assert.match(
      readFileSync(join(frames, "Crate.empty.text.txt"), "utf8"),
      /Nothing here yet/,
    );
    assert.match(
      readFileSync(join(frames, "Crate.sam-s-pick.text.txt"), "utf8"),
      /Tray open/,
    );
    const again = await run(
      [
        "boards",
        "--manifest",
        MANIFEST,
        "--fixtures",
        FIXTURE_LIST,
        "--out",
        out,
      ],
      env,
    );
    assert.match(again.out, /unchanged/);
  });

  it("shoots a board after its own first load has played", async () => {
    const dir = join(FIXTURES, "boards-loading");
    const loadOut = join(work, "loading");
    const r = await run(
      [
        "boards",
        "--manifest",
        join(dir, "manifest.json"),
        "--fixtures",
        FIXTURE_LIST,
        "--out",
        loadOut,
      ],
      env,
    );
    assert.equal(r.code, 0, r.err);
    assert.match(
      readFileSync(join(loadOut, "frames", "Loader.ready.text.txt"), "utf8"),
      /Ranked list/,
    );
    assert.match(
      readFileSync(join(loadOut, "frames", "Loader.held.text.txt"), "utf8"),
      /Skeleton rows/,
    );
    assert.match(r.out, /! Loader "Held" dark: held at 1500 ms/);
  });

  it("shoots each route in both themes from one sign-in, placeholders from the cast", async () => {
    const r = await run(
      [
        "routes",
        "--manifest",
        MANIFEST,
        "--fixtures",
        FIXTURE_LIST,
        "--no-fixture",
        "--cast",
        CAST,
        "--base-url",
        base,
        "--out",
        out,
      ],
      env,
    );
    assert.equal(r.code, 0, `${r.out}\n${r.err}`);
    assert.equal(signIns, 1);
    const routes = join(out, "routes");
    for (const f of [
      "Crate.full.light.png",
      "Crate.full.dark.png",
      "Crate.empty.light.png",
      "Crate.empty.dark.png",
      "Crate-desktop.list.dark.png",
    ])
      assert.ok(existsSync(join(routes, f)), f);
    assert.equal(existsSync(join(routes, "Crate.sam-s-pick.light.png")), false);
    assert.match(
      readFileSync(join(routes, "Crate.full.text.txt"), "utf8"),
      /Alpha Red/,
    );
    assert.match(
      readFileSync(join(routes, "Crate.empty.text.txt"), "utf8"),
      /Nothing here yet/,
    );
    const report = JSON.parse(readFileSync(join(out, "report.json"), "utf8"));
    const full = report.steps.find(
      (s: { label: string }) => s.label === 'Crate "Full"',
    );
    assert.equal(full.user, "me");
    assert.ok(report.boardOnly.includes('Crate "Sam’s pick"'));
  });

  it("pairs each step, a row per theme", async () => {
    const r = await run(["pairs", "--out", out], env);
    assert.equal(r.code, 0, r.err);
    const pair = pngSize(readFileSync(join(out, "pairs", "Crate.full.png")));
    assert.ok(pair.width >= 780 && pair.height >= 1688, JSON.stringify(pair));
    assert.ok(existsSync(join(out, "pairs", "Crate-desktop.list.png")));
  });

  it("fails a step whose setup wrote without being marked writes", async () => {
    const dir = mkdtempSync(join(work, "unmarked-"));
    copyFileSync(
      join(FIXTURES, "boards", "phone", "Crate.dc.html"),
      join(dir, "Crate.dc.html"),
    );
    const manifest = join(dir, "manifest.json");
    writeFileSync(
      manifest,
      JSON.stringify({
        steps: [
          {
            board: "Crate",
            step: "Full",
            route: "/",
            viewport: "phone",
            fixture: "tiny",
            setup: ["tap Save"],
          },
        ],
      }),
    );
    const r = await run(
      [
        "routes",
        "--manifest",
        manifest,
        "--fixtures",
        FIXTURE_LIST,
        "--no-fixture",
        "--cast",
        CAST,
        "--base-url",
        base,
        "--out",
        join(dir, "out"),
      ],
      env,
    );
    assert.equal(r.code, 1);
    assert.match(
      r.err,
      /setup wrote: Crate "Full" \(first \/api\/graphql \(SaveThing\)\)/,
    );
    const report = JSON.parse(
      readFileSync(join(dir, "out", "report.json"), "utf8"),
    );
    assert.deepEqual(report.setupWrote, ['Crate "Full"']);
  });
});

describe("board-shot routes refuses", () => {
  it("a fixture run against the shared client on :3003 (L9)", async () => {
    const r = await run([
      "routes",
      "--manifest",
      MANIFEST,
      "--fixtures",
      FIXTURE_LIST,
      "--base-url",
      "http://localhost:3003",
    ]);
    assert.equal(r.code, 2);
    assert.match(r.err, /:3003/);
  });

  it("a base URL with nothing listening, naming dev:client and bun run dev", async () => {
    const r = await run([
      "routes",
      "--manifest",
      MANIFEST,
      "--fixtures",
      FIXTURE_LIST,
      "--no-fixture",
      "--cast",
      CAST,
      "--base-url",
      "http://127.0.0.1:9",
    ]);
    assert.notEqual(r.code, 0);
    assert.match(r.err, /bun run dev:client/);
  });
});
