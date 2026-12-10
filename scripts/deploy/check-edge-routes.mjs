#!/usr/bin/env node
// Edge-route parity: the production nginx edge forwards exactly the public
// routes the services serve.
//
//   docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml \
//     --env-file <env> config --format json | node scripts/deploy/check-edge-routes.mjs
//
// Run by scripts/deploy/prod-config-selftest.sh (stack-ci's `compose` job),
// which also feeds it broken renders and requires a refusal.
//
// Why: nginx-proxy forwards a path on the edge hostname only when it matches
// the VIRTUAL_PATH of `api` or `actors`; every other path is a 404 at the edge.
// Phase 5A added the api's `/tiles/places/{z}/{x}/{y}.mvt` and nobody added it
// to VIRTUAL_PATH, so the production map was empty while every other check
// was green. check-prod-config.mjs pins each VIRTUAL_PATH to its reviewed
// value; this pins the reviewed value to the code.
//
//   api     The routes come from services/api/src/routes.ts (API_ROUTES), the
//           list yoga.ts dispatches from. The api's VIRTUAL_PATH must be the
//           nginx regex `~ ^/(alt|alt|...)$`, and its alternatives must be
//           exactly one per route: a route with no alternative is unreachable
//           in production; an alternative with no route publishes a path the
//           api does not serve (or something wider than the route). Each
//           template becomes its alternative by a fixed rule: `{name}` is
//           `[0-9]+`, a `.` is `[.]`, other regex metacharacters are escaped.
//           Then, by evaluation: each route's example path is forwarded, and
//           none of the probe paths that no route serves is.
//   actors  The public prefix is better-auth's AUTH_BASE_PATH, read from
//           services/actors/src/auth/mount.ts (importing it loads
//           better-auth). VIRTUAL_PATH must be `^~ <AUTH_BASE_PATH>/`, and the
//           actor host's own paths (`/actors/...`, `/dapr/...`, `/healthz`)
//           must not be forwarded.
//
// Exit 0 parity holds, 1 a mismatch, 2 unusable input. No dependencies and no
// install: the TypeScript is loaded through Node's type stripping, and the one
// workspace import (`@cellar-assistant/contracts/...`) is resolved to its
// source by the hook below, from that package's own `exports`.
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const CONTRACTS = `${ROOT}packages/contracts/`;
const contractsExports = JSON.parse(
  readFileSync(`${CONTRACTS}package.json`, "utf8"),
).exports;

registerHooks({
  resolve(specifier, context, next) {
    const m = /^@cellar-assistant\/contracts(\/.*)?$/.exec(specifier);
    if (m === null) return next(specifier, context);
    const target = contractsExports[`.${m[1] ?? ""}`];
    if (typeof target !== "string") return next(specifier, context);
    return {
      url: pathToFileURL(`${CONTRACTS}${target}`).href,
      shortCircuit: true,
    };
  },
});

const fail = (code, message) => {
  console.error(`::error::check-edge-routes: ${message}`);
  process.exit(code);
};

let API_ROUTES;
try {
  ({ API_ROUTES } = await import(
    pathToFileURL(`${ROOT}services/api/src/routes.ts`).href
  ));
} catch (error) {
  fail(2, `could not load services/api/src/routes.ts: ${error.message}`);
}
const routes = Object.entries(API_ROUTES ?? {});
if (routes.length === 0) fail(2, "API_ROUTES is empty; nothing to compare.");

const mountSource = readFileSync(
  `${ROOT}services/actors/src/auth/mount.ts`,
  "utf8",
);
const authBase =
  /export const AUTH_BASE_PATH = "([^"]+)";/.exec(mountSource)?.[1] ??
  fail(
    2,
    "AUTH_BASE_PATH not found in services/actors/src/auth/mount.ts; update this reader.",
  );

let input = "";
for await (const chunk of process.stdin) input += chunk;
let services;
try {
  services = JSON.parse(input).services;
} catch {
  fail(2, "stdin is not a `docker compose config --format json` render.");
}
// `docker compose config` re-escapes a literal `$` as `$$`.
const vpath = (svc) =>
  services?.[svc]?.environment?.VIRTUAL_PATH?.replaceAll("$$", "$");

// One nginx `location` modifier + argument, evaluated against a request path
// (nginx matches the normalised URI, query string excluded).
const locationMatches = (location, path) => {
  const m = /^(=|\^~|~\*|~)?\s*(\S.*)$/.exec(location);
  const [, mod = "", arg] = m;
  if (mod === "=") return path === arg;
  if (mod === "~") return new RegExp(arg).test(path);
  if (mod === "~*") return new RegExp(arg, "i").test(path);
  return path.startsWith(arg);
};

const errors = [];

// --- api -------------------------------------------------------------------
const escapeRe = (s) =>
  s.replace(/[.\\^$*+?()|[\]{}]/g, (c) => (c === "." ? "[.]" : `\\${c}`));
const templateToAlternative = (template) =>
  template
    .slice(1)
    .split(/(\{[a-z]+\})/i)
    .map((part) => (/^\{[a-z]+\}$/i.test(part) ? "[0-9]+" : escapeRe(part)))
    .join("");
const templateToExample = (template) =>
  template.replace(/\{[a-z]+\}/gi, "0");

const apiPath = vpath("api");
const apiShape = /^~ \^\/\((.*)\)\$$/.exec(apiPath ?? "");
if (apiShape === null) {
  errors.push(
    `api.VIRTUAL_PATH is ${JSON.stringify(apiPath)}; expected the form "~ ^/(alt|alt|...)$" with one alternative per API_ROUTES entry.`,
  );
} else {
  const have = new Set(apiShape[1].split("|"));
  const want = new Map(
    routes.map(([name, template]) => [templateToAlternative(template), name]),
  );
  for (const [alt, name] of want) {
    if (!have.has(alt)) {
      errors.push(
        `api route ${name} (${API_ROUTES[name]}) is not forwarded by the edge: add "${alt}" to the api's VIRTUAL_PATH in infra/docker-compose.prod.yml (and EDGE_PATHS in scripts/deploy/check-prod-config.mjs).`,
      );
    }
  }
  for (const alt of have) {
    if (!want.has(alt)) {
      errors.push(
        `api.VIRTUAL_PATH forwards "${alt}", which is no route in services/api/src/routes.ts: remove it, or add the route there.`,
      );
    }
  }
  for (const [name, template] of routes) {
    const example = templateToExample(template);
    if (!locationMatches(apiPath, example)) {
      errors.push(
        `api.VIRTUAL_PATH does not forward ${example} (route ${name}).`,
      );
    }
  }
}

// --- actors ----------------------------------------------------------------
const actorsPath = vpath("actors");
const wantActors = `^~ ${authBase}/`;
if (actorsPath !== wantActors) {
  errors.push(
    `actors.VIRTUAL_PATH is ${JSON.stringify(actorsPath)}; better-auth is mounted at ${authBase} (services/actors/src/auth/mount.ts), so the edge must forward exactly "${wantActors}".`,
  );
}
if (
  actorsPath !== undefined &&
  !locationMatches(actorsPath, `${authBase}/get-session`)
) {
  errors.push(`actors.VIRTUAL_PATH does not forward ${authBase}/get-session.`);
}

// --- paths no route serves must stay at the edge ---------------------------
const unrouted = [
  "/",
  "/actors/MapActor/x/method/tile",
  "/dapr/config",
  "/healthz/",
  "/graphql/",
  "/graphqlx",
  "/api/graphql",
  `${authBase}`,
  "/tiles/places/0/0/0.png",
  "/tiles/places/0/0/0.mvt/x",
  "/tiles/places/a/0/0.mvt",
  "/tiles/other/0/0/0.mvt",
  "/metrics",
];
for (const path of unrouted) {
  for (const svc of ["api", "actors"]) {
    const location = vpath(svc);
    // An unset VIRTUAL_PATH is "/" to nginx-proxy: everything.
    if (location === undefined || locationMatches(location, path)) {
      errors.push(
        `${svc}.VIRTUAL_PATH forwards ${path}, which no public route serves.`,
      );
    }
  }
}

for (const why of errors) console.error(`::error::edge-routes: ${why}`);
if (errors.length > 0) process.exit(1);
console.log(
  `check-edge-routes: ok — api forwards exactly ${routes
    .map(([, t]) => t)
    .join(", ")}; actors forwards ${authBase}/*; ${unrouted.length} unrouted paths refused.`,
);
