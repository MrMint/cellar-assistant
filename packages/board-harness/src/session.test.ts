// Suite for session.ts: the web port, the :3003 refusal (L9), the message with nothing listening,
// and sign-in over HTTP against a server this test serves itself (L10).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  answers,
  boardStackEnv,
  nothingListening,
  refusal,
  signIn,
  webPortOf,
} from "./session.ts";

describe("the stack", () => {
  it("reads WEB_PORT from dev:env", () => {
    assert.equal(
      webPortOf(
        "export CELLAR_STACK_SLOT=17\nexport WEB_PORT=3340\nexport API_PORT=3341\n",
      ),
      "3340",
    );
    assert.equal(webPortOf("WEB_PORT=3000"), "3000");
    assert.equal(webPortOf("API_PORT=1"), null);
  });

  it("refuses a fixture run against :3003, and lets --no-fixture through (L9)", () => {
    assert.match(
      refusal("http://localhost:3003", { noFixture: false }) ?? "",
      /refusing a fixture run against :3003/,
    );
    assert.equal(refusal("http://localhost:3003", { noFixture: true }), null);
    assert.equal(refusal("http://localhost:3340", { noFixture: false }), null);
    assert.match(refusal("nope", { noFixture: true }) ?? "", /not a URL/);
  });

  it("names dev:client and bun run dev when nothing answers", async () => {
    assert.equal(await answers("http://127.0.0.1:9", 1_000), false);
    assert.match(
      nothingListening("http://localhost:3340"),
      /bun run dev:client.*bun run dev/,
    );
  });
});

describe("signIn", () => {
  it("posts the credentials with an origin and keeps the session as a storageState", async () => {
    let seen: { origin?: string; body?: string } = {};
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => {
        body += c;
      });
      req.on("end", () => {
        seen = { origin: req.headers.origin, body };
        if (req.url !== "/api/auth/sign-in/email" || !req.headers.origin) {
          res.writeHead(403).end("MISSING_OR_NULL_ORIGIN");
          return;
        }
        const ok = JSON.parse(body).password === "123456789";
        res
          .writeHead(
            ok ? 200 : 401,
            ok ? { "set-cookie": "session=s1; Path=/; HttpOnly" } : {},
          )
          .end("{}");
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const address = server.address();
    const base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
    try {
      const path = join(mkdtempSync(join(tmpdir(), "sign-in-")), "me.json");
      await signIn(base, "me@example.test", path);
      assert.equal(seen.origin, base);
      assert.deepEqual(JSON.parse(seen.body ?? "{}"), {
        email: "me@example.test",
        password: "123456789",
        rememberMe: true,
      });
      const state = JSON.parse(readFileSync(path, "utf8"));
      assert.equal(state.cookies[0].name, "session");
      await assert.rejects(
        signIn(base, "me@example.test", path, "wrong"),
        /sign-in as me@example.test answered 401/,
      );
    } finally {
      server.close();
    }
  });
});

describe("the board stack's AI (L74)", () => {
  it("runs dev:fixture with AI_PROVIDER=fixture over whatever the caller had", () => {
    const env = boardStackEnv({ AI_PROVIDER: "ollama", PATH: "/bin" });
    assert.equal(env.AI_PROVIDER, "fixture");
    assert.equal(env.PATH, "/bin");
    assert.equal(boardStackEnv({}).AI_PROVIDER, "fixture");
  });
});
