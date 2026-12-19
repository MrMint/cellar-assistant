// Route placeholders, resolved from a fixture's cast (MC-cast, L11). Takes the place of Fettle's
// placeholder pickers (node-red-config tools/review-harness/board-plan.mjs pick*, and step-run.mjs
// idResolver), which read ids through the health app's GraphQL with a dev bearer; ours come from
// `bun run dev:fixture --export-cast <file>` after each fixture group, so no token is needed.
//
//   {item:<name>}            an item's id, by name
//   {cellar:<owner>/<name>}  a cellar's id, by its owner's user key and its name
//   {tierList:<name>}        a tier list's id, by name ({tierList:<owner>/<name>} narrows by owner)
//   {place:<name>}           a place's id, by name
//   {recipe:<name>}          a recipe's id, by name
//   {user:<key>}             a user's id, by key
//   {brand:<name>}           a maker's id, by name (the cast's `brands`)
//   {scan:latest}            the newest scan's id (the cast's `scans`; {scan:<owner>/latest} narrows by owner)
//
// Names match ignoring case, with a curly apostrophe read as a straight one: exactly, else a unique
// prefix. A placeholder that names nothing, or several things, is an error saying what there is.
import { PLACEHOLDER_PATTERN, placeholderProblem } from "./manifest.ts";

/** MC-cast: `bun run dev:fixture --export-cast` JSON. Frozen for this build; added fields are fine. */
export interface Cast {
  readonly fixture: string;
  readonly today: string;
  readonly users: readonly {
    key: string;
    id: string;
    name: string;
    email: string;
  }[];
  readonly cellars: readonly {
    id: string;
    owner: string;
    name: string;
    bottleCount: number;
  }[];
  readonly items: readonly {
    id: string;
    type: string;
    name: string;
    producer?: string;
    vintage?: number;
    /** A non-vintage wine (export-cast, H-54): the boards draw "NV". */
    nv?: true;
  }[];
  readonly ratings: readonly { user: string; item: string; score: number }[];
  readonly tierLists: readonly {
    id: string;
    owner: string;
    name: string;
    bands: readonly unknown[];
  }[];
  readonly places: readonly { id: string; name: string }[];
  readonly recipes: readonly { id: string; name: string }[];
  readonly counts: Readonly<Record<string, number>>;
  /** Makers, by name (`/makers/{brand:…}`). Absent in an older cast. */
  readonly brands?: readonly { id: string; name: string }[];
  /** The fixture users' menu scans (MC-cast, FR-5); `owner` is a user key. Absent in an older cast. */
  readonly scans?: readonly {
    id: string;
    owner?: string;
    createdAt?: string;
  }[];
}

/** A cast file, checked for the lists the placeholders read. */
export function parseCast(text: string, name = "cast"): Cast {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(`${name}: not JSON (${(error as Error).message})`);
  }
  const c = json as Record<string, unknown> | null;
  if (c === null || typeof c !== "object")
    throw new Error(`${name}: a cast is an object`);
  for (const list of [
    "users",
    "cellars",
    "items",
    "tierLists",
    "places",
    "recipes",
    "scans",
    "brands",
  ]) {
    if (c[list] !== undefined && !Array.isArray(c[list]))
      throw new Error(`${name}: ${list} is a list`);
  }
  return {
    fixture: typeof c.fixture === "string" ? c.fixture : "",
    today: typeof c.today === "string" ? c.today : "",
    users: (c.users as Cast["users"]) ?? [],
    cellars: (c.cellars as Cast["cellars"]) ?? [],
    items: (c.items as Cast["items"]) ?? [],
    ratings: (c.ratings as Cast["ratings"]) ?? [],
    tierLists: (c.tierLists as Cast["tierLists"]) ?? [],
    places: (c.places as Cast["places"]) ?? [],
    recipes: (c.recipes as Cast["recipes"]) ?? [],
    counts: (c.counts as Cast["counts"]) ?? {},
    ...(Array.isArray(c.scans) ? { scans: c.scans as Cast["scans"] } : {}),
    ...(Array.isArray(c.brands) ? { brands: c.brands as Cast["brands"] } : {}),
  };
}

const fold = (s: string) => s.replace(/[‘’]/g, "'").toLowerCase().trim();

/** The one of `list` named `name`: exactly, else a unique prefix. Throws saying what there is. */
function pickOne<T>(
  list: readonly T[],
  name: string,
  nameOf: (t: T) => string,
  what: string,
): T {
  const want = fold(name);
  const exact = list.filter((t) => fold(nameOf(t)) === want);
  const hits =
    exact.length > 0
      ? exact
      : list.filter((t) => fold(nameOf(t)).startsWith(want));
  if (hits.length === 1 && hits[0] !== undefined) return hits[0];
  const shown = (l: readonly T[]) =>
    l
      .slice(0, 8)
      .map((t) => `"${nameOf(t)}"`)
      .join(", ") + (l.length > 8 ? `, and ${l.length - 8} more` : "");
  if (hits.length === 0)
    throw new Error(
      `no ${what} named "${name}"${list.length > 0 ? ` (there are ${shown(list)})` : ` (the cast has no ${what})`}`,
    );
  throw new Error(`${hits.length} ${what}s match "${name}": ${shown(hits)}`);
}

/** One placeholder's value from the cast. */
export function resolvePlaceholder(
  kind: string,
  arg: string,
  cast: Cast,
): string {
  const problem = placeholderProblem(`{${kind}:${arg}}`);
  if (problem !== null) throw new Error(problem);
  const a = decodeURIComponent(arg).trim();
  switch (kind) {
    case "item":
      return pickOne(cast.items, a, (i) => i.name, "item").id;
    case "place":
      return pickOne(cast.places, a, (p) => p.name, "place").id;
    case "recipe":
      return pickOne(cast.recipes, a, (r) => r.name, "recipe").id;
    case "brand":
      if (cast.brands === undefined)
        throw new Error(
          "the cast has no brands list: re-export it with `bun run dev:fixture --export-cast`",
        );
      return pickOne(cast.brands, a, (b) => b.name, "brand").id;
    case "user":
      return pickOne(cast.users, a, (u) => u.key, "user").id;
    case "cellar":
    case "tierList": {
      const slash = a.indexOf("/");
      const list: readonly { id: string; owner: string; name: string }[] =
        kind === "cellar" ? cast.cellars : cast.tierLists;
      const what = kind === "cellar" ? "cellar" : "tier list";
      if (slash === -1) {
        if (kind === "cellar")
          throw new Error(`write {cellar:<owner>/<name>}, not {cellar:${a}}`);
        return pickOne(list, a, (t) => t.name, what).id;
      }
      const owner = a.slice(0, slash).trim();
      const user = cast.users.find((u) => fold(u.key) === fold(owner));
      const mine = list.filter(
        (t) =>
          fold(t.owner) === fold(owner) ||
          (user !== undefined && t.owner === user.id),
      );
      if (mine.length === 0)
        throw new Error(`no ${what} owned by "${owner}" in the cast`);
      return pickOne(mine, a.slice(slash + 1), (t) => t.name, what).id;
    }
    case "scan": {
      const slash = a.indexOf("/");
      const owner = slash === -1 ? null : a.slice(0, slash).trim();
      if ((slash === -1 ? a : a.slice(slash + 1).trim()) !== "latest")
        throw new Error(
          `write {scan:latest} or {scan:<owner>/latest}, not {scan:${a}}`,
        );
      const scans = (cast.scans ?? []).filter(
        (s) => owner === null || fold(s.owner ?? "") === fold(owner),
      );
      const last = [...scans]
        .sort((x, y) =>
          String(x.createdAt ?? "").localeCompare(String(y.createdAt ?? "")),
        )
        .at(-1);
      if (last === undefined)
        throw new Error(
          cast.scans === undefined
            ? "the cast has no scans list: re-export it with `bun run dev:fixture --export-cast`"
            : owner === null
              ? "the cast lists no scans: this fixture makes none"
              : `the cast lists no scans owned by "${owner}"`,
        );
      return last.id;
    }
    default:
      throw new Error(`cannot read placeholder {${kind}:${arg}}`);
  }
}

/** `text` with every placeholder filled from `cast` (null: none can be, and any placeholder is an error). */
export function fillPlaceholders(text: string, cast: Cast | null): string {
  return text.replace(
    PLACEHOLDER_PATTERN,
    (token, kind: string, arg: string) => {
      if (cast === null)
        throw new Error(
          `${token} needs a cast: apply a fixture, or pass --cast <file> with --no-fixture`,
        );
      return encodeURIComponent(resolvePlaceholder(kind, arg, cast));
    },
  );
}
