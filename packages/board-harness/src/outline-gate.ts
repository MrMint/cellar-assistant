// Ported from node-red-config tools/outline-gate.ts (Fettle).
//
// The outline gate: a board step's outline against its route's, in order.
//
//   node outline-gate.ts <board-shot report.json> [--explained FILE] [--src DIR] [--out DIR]
//
// Both outlines come from the same extractor, board-shot's `outlineOf`: every labelled region,
// nav, header, footer, element with a role, heading, button, link and field, in document order, as
// `{ role, name, level? }`. report.json names each step's `outline.board` and `outline.route`.
//
// FIXED COPY AGAINST DATA. A board draws fixture data, so a name-for-name diff fails on every run.
// The rule that separates them: a name is FIXED COPY when it holds no digit and appears verbatim in
// the app's source (`services/client/src`, tests excluded), after `normalise` (board-rules.ts).
// "Add bottle" and "Cellars" are fixed; "3 bottles" and a wine's name are data. A fixed item must
// match by role and name; a data item matches any item of its role. `img` is left out on both
// sides: a board's inline icons carry roles the kit's glyphs hide.
//
// THE MATCH is a longest common subsequence over the two lists, so order counts, weighted so a
// fixed item is never traded for data ones. A fixed board item left unmatched is MISSING when the
// route has no item of that role and name at all, and OUT OF ORDER when it has one in the wrong
// place. Both fail unless `.review/outline-explained.json` lists the item (`[{ role, name, reason
// }]`, name "*" for every item of the role). Data items left unmatched, and route items the board
// does not draw, are counted, never failed: a fixture's rows are not the board's.
//
// Writes `outline.json` and `outline.md` to --out (default: the report's folder). Exits 1 on an
// unexplained finding, 2 on bad input. A step whose board or route outline is missing is counted as
// not compared, not failed: the pre-PR boards step fails an unpaired step itself.

import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { normalise } from "./board-rules.ts";
import { argsOf, sourceFiles } from "./cast-check.ts";

export interface OutlineItem {
  role: string;
  name: string;
  level?: number;
}

export interface Explained {
  role: string;
  name: string;
  reason: string;
}

export interface OutlineFinding {
  kind: "missing" | "out of order";
  role: string;
  name: string;
  /** Its position among the board's items, from 1. */
  at: number;
  explained?: string;
}

export interface OutlineResult {
  findings: OutlineFinding[];
  /** Board items matched in order. */
  matched: number;
  /** Board items compared (img left out). */
  compared: number;
  /** Data items on the board the route lacks: counted, not failed. */
  dataUnmatched: number;
  /** Route items the board does not draw. */
  extra: number;
}

const IGNORED = new Set(["img", "presentation", "none"]);
const key = (name: string) => normalise(name).trim();

/** A predicate over a name: fixed copy, by the rule in the header. */
export function fixedCopy(srcText: string): (name: string) => boolean {
  const haystack = normalise(srcText);
  return (name) => {
    const n = key(name);
    return n.length > 0 && !/\d/.test(n) && haystack.includes(n);
  };
}

const comparable = (items: readonly OutlineItem[]) =>
  items.filter((i) => !IGNORED.has(i.role));

export function compareOutlines(
  board: readonly OutlineItem[],
  route: readonly OutlineItem[],
  isFixed: (name: string) => boolean,
  explained: readonly Explained[] = [],
): OutlineResult {
  const b = comparable(board);
  const r = comparable(route);
  const n = b.length;
  const m = r.length;
  const fixed = b.map((i) => isFixed(i.name));
  const bi = (i: number) => b[i] as OutlineItem;
  const rj = (j: number) => r[j] as OutlineItem;
  const same = (i: number, j: number) =>
    bi(i).role === rj(j).role &&
    (!fixed[i] || key(bi(i).name) === key(rj(j).name));
  // A weighted LCS, walked back for the matched items: a fixed match outweighs every data match
  // together, so a data row never takes the place of the fixed control it shares a role with.
  const weight = (i: number) => (fixed[i] ? n + 1 : 1);
  const t = new Float64Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => t[i * (m + 1) + j] ?? 0;
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      t[i * (m + 1) + j] = Math.max(
        same(i, j) ? at(i + 1, j + 1) + weight(i) : 0,
        at(i + 1, j),
        at(i, j + 1),
      );
  const matchedBoard = new Set<number>();
  const matchedRoute = new Set<number>();
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (same(i, j) && at(i, j) === at(i + 1, j + 1) + weight(i)) {
      matchedBoard.add(i);
      matchedRoute.add(j);
      i++;
      j++;
    } else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  const findings: OutlineFinding[] = [];
  let dataUnmatched = 0;
  b.forEach((item, i) => {
    if (matchedBoard.has(i)) return;
    if (!fixed[i]) {
      dataUnmatched++;
      return;
    }
    const anywhere = r.some(
      (x) => x.role === item.role && key(x.name) === key(item.name),
    );
    const why = explained.find(
      (e) =>
        e.role === item.role &&
        (e.name === "*" || key(e.name) === key(item.name)),
    );
    findings.push({
      kind: anywhere ? "out of order" : "missing",
      role: item.role,
      name: item.name,
      at: i + 1,
      ...(why ? { explained: why.reason } : {}),
    });
  });
  return {
    findings,
    matched: matchedBoard.size,
    compared: n,
    dataUnmatched,
    extra: m - matchedRoute.size,
  };
}

/** One line per finding. A fixed name is the app's own copy, never fixture data. */
export function findingLine(label: string, f: OutlineFinding): string {
  return `- ${label}: ${f.role} "${f.name}" (board item ${f.at}) ${f.kind} on the route${f.explained ? `  explained: ${f.explained}` : ""}`;
}

export interface OutlineStep {
  label: string;
  board: readonly OutlineItem[] | null;
  route: readonly OutlineItem[] | null;
}

export interface OutlineReport {
  failed: boolean;
  summary: string;
  steps: ({ label: string } & OutlineResult)[];
  /** Steps with no board or no route outline. */
  notCompared: string[];
  detail: string[];
}

/** Every paired step's comparison, and a summary of counts only. */
export function checkOutlines(
  steps: readonly OutlineStep[],
  isFixed: (name: string) => boolean,
  explained: readonly Explained[] = [],
): OutlineReport {
  const read: {
    label: string;
    board: readonly OutlineItem[];
    route: readonly OutlineItem[];
  }[] = [];
  const notCompared: string[] = [];
  for (const s of steps) {
    if (s.board !== null && s.route !== null)
      read.push({ label: s.label, board: s.board, route: s.route });
    else notCompared.push(s.label);
  }
  const all = read.map((s) => ({
    label: s.label,
    ...compareOutlines(s.board, s.route, isFixed, explained),
  }));
  const findings = all.flatMap((x) =>
    x.findings.map((f) => ({ label: x.label, f })),
  );
  const open = findings.filter((x) => x.f.explained === undefined);
  const count = (kind: OutlineFinding["kind"]) =>
    open.filter((x) => x.f.kind === kind).length;
  const summary = `outline: ${read.length} of ${steps.length} steps compared, ${count("missing")} fixed items missing, ${count("out of order")} out of order, ${findings.length - open.length} explained`;
  return {
    failed: open.length > 0,
    summary,
    steps: all,
    notCompared,
    detail: findings.map((x) => findingLine(x.label, x.f)),
  };
}

/** A JSON outline file: an array of items, or null when absent or unreadable. */
export function readOutline(
  path: string | null | undefined,
): OutlineItem[] | null {
  if (!path || !existsSync(path)) return null;
  try {
    const v: unknown = JSON.parse(readFileSync(path, "utf8"));
    return Array.isArray(v) ? (v as OutlineItem[]) : null;
  } catch {
    return null;
  }
}

/** `.review/outline-explained.json`: `[{ role, name, reason }]`; entries without a reason are dropped. */
export function parseExplained(text: string): Explained[] {
  const v: unknown = JSON.parse(text);
  if (!Array.isArray(v)) throw new Error("outline-explained must be an array");
  return v.filter(
    (e): e is Explained =>
      typeof e === "object" &&
      e !== null &&
      typeof e.role === "string" &&
      typeof e.name === "string" &&
      typeof e.reason === "string" &&
      e.reason.trim() !== "",
  );
}

export function markdownOf(r: OutlineReport): string {
  return `${[
    "# Outline gate",
    "",
    `${r.summary}.`,
    ...(r.notCompared.length > 0
      ? [
          "",
          "Not compared (no board or route outline):",
          ...r.notCompared.map((l) => `- ${l}`),
        ]
      : []),
    ...(r.detail.length > 0 ? ["", "## Findings", "", ...r.detail] : []),
  ].join("\n")}\n`;
}

/* ── main ─────────────────────────────────────────────────────────────────────────────── */

const USAGE =
  "usage: node outline-gate.ts <board-shot report.json> [--explained FILE] [--src DIR] [--out DIR]";

const DEFAULT_SRC = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../services/client/src",
);

function main(): number {
  const { flags, positional } = argsOf(process.argv.slice(2));
  const reportFile = positional[0];
  if (
    !reportFile ||
    !existsSync(reportFile) ||
    !statSync(reportFile).isFile()
  ) {
    console.error(USAGE);
    return 2;
  }
  const report = JSON.parse(readFileSync(reportFile, "utf8")) as {
    steps?: {
      label: string;
      outline?: { board: string | null; route: string | null };
    }[];
  };
  if (!Array.isArray(report.steps)) {
    console.error(`outline-gate: ${reportFile} has no steps array`);
    return 2;
  }
  const explainedFile =
    flags.explained ?? join(".review", "outline-explained.json");
  let explained: Explained[] = [];
  if (existsSync(explainedFile)) {
    try {
      explained = parseExplained(readFileSync(explainedFile, "utf8"));
    } catch (e) {
      console.error(`outline-gate: ${explainedFile}: ${String(e)}`);
      return 2;
    }
  }
  const src = sourceFiles(flags.src ?? DEFAULT_SRC)
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  const result = checkOutlines(
    report.steps.map((s) => ({
      label: s.label,
      board: readOutline(s.outline?.board),
      route: readOutline(s.outline?.route),
    })),
    fixedCopy(src),
    explained,
  );
  const out = flags.out ?? dirname(reportFile);
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "outline.json"),
    JSON.stringify({ report: resolve(reportFile), ...result }, null, 1),
  );
  writeFileSync(join(out, "outline.md"), markdownOf(result));
  console.log(`outline-gate: ${result.summary} → ${join(out, "outline.md")}`);
  return result.failed ? 1 : 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main();
