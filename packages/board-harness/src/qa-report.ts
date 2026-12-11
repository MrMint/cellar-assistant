// The rows every qa check reports, folded and ranked, and the report they are written to.
//
// A finding is one rule failing on one node, at one viewport in one theme. A row is the findings
// that share tool, route, rule and selector: the same node failing the same rule at phone and desk,
// dark and light, is one thing to fix, so it is one row naming every viewport and theme it was
// seen in, at the worst severity any of them had.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Severity = "blocker" | "major" | "minor";
export type Tool = "a11y" | "sheet" | "vitals";

/** Where a check ran: the route's name, `phone` or `desk`, and the theme the page showed. */
export interface Where {
  readonly route: string;
  readonly viewport: string;
  readonly theme: string;
}

export interface Finding extends Where {
  readonly tool: Tool;
  readonly severity: Severity;
  /** `axe/<id>`, `focus-not-painted`, `sheet-tab-escapes`, `vitals/lcp`, … */
  readonly rule: string;
  /** One line a person can act on. */
  readonly what: string;
  /** A selector for the node, or `""` when the finding is about the page. */
  readonly selector: string;
  /** A screenshot of the failure, when one was taken. */
  readonly shot?: string | null;
}

export interface Row {
  readonly tool: Tool;
  readonly severity: Severity;
  readonly route: string;
  readonly viewports: string[];
  readonly themes: string[];
  readonly rule: string;
  readonly what: string;
  readonly selector: string;
  /** How many findings the row folds. */
  readonly count: number;
  readonly shot: string | null;
}

export const SEVERITY_ORDER: Readonly<Record<Severity, number>> = {
  blocker: 0,
  major: 1,
  minor: 2,
};

/** The key a finding folds on. */
export const rowKey = (
  f: Pick<Finding, "tool" | "route" | "rule" | "selector">,
) => `${f.tool}\u0000${f.route}\u0000${f.rule}\u0000${f.selector}`;

/** Findings folded into rows (see the header) and ranked: severity, then rule, then route. */
export function dedupe(findings: readonly Finding[]): Row[] {
  const rows = new Map<string, Row>();
  for (const f of findings) {
    const key = rowKey(f);
    const had = rows.get(key);
    if (had === undefined) {
      rows.set(key, {
        tool: f.tool,
        severity: f.severity,
        route: f.route,
        viewports: [f.viewport],
        themes: [f.theme],
        rule: f.rule,
        what: f.what,
        selector: f.selector,
        count: 1,
        shot: f.shot ?? null,
      });
      continue;
    }
    const worse = SEVERITY_ORDER[f.severity] < SEVERITY_ORDER[had.severity];
    rows.set(key, {
      ...had,
      severity: worse ? f.severity : had.severity,
      what: worse ? f.what : had.what,
      viewports: had.viewports.includes(f.viewport)
        ? had.viewports
        : [...had.viewports, f.viewport],
      themes: had.themes.includes(f.theme)
        ? had.themes
        : [...had.themes, f.theme],
      count: had.count + 1,
      shot: had.shot ?? f.shot ?? null,
    });
  }
  return [...rows.values()].sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.rule.localeCompare(b.rule) ||
      a.route.localeCompare(b.route) ||
      a.selector.localeCompare(b.selector),
  );
}

export interface Report {
  readonly tool: Tool;
  readonly base: string;
  readonly at: string;
  readonly viewports: readonly string[];
  readonly themes: readonly string[];
  readonly rows: readonly Row[];
  /** Routes not run, each with why. */
  readonly skipped: readonly { route: string; why: string }[];
  /** A route that could not be checked at one viewport/theme. */
  readonly errors: readonly (Where & { error: string })[];
  /** Things a reader should know that are not failures (theme kept, writes dropped, …). */
  readonly notes: readonly string[];
  /** vitals: routes with no recorded budget (failures only under --strict). */
  readonly unbudgeted?: readonly string[];
  /** vitals: every measurement, budget or not. */
  readonly measures?: readonly unknown[];
}

const cell = (s: string) => s.replaceAll("|", "\\|").replace(/\s+/g, " ");

/** The report as Markdown: one table of rows, then skipped routes, errors and notes. */
export function renderMarkdown(r: Report): string {
  const counts = (["blocker", "major", "minor"] as const)
    .map((s) => `${r.rows.filter((x) => x.severity === s).length} ${s}`)
    .join(" · ");
  const md = [
    `# qa ${r.tool} · ${r.base}`,
    "",
    `${r.at} · viewports ${r.viewports.join(", ")} · themes ${r.themes.join(", ")} · ${counts}`,
    "",
  ];
  if (r.rows.length === 0) md.push("No rows.", "");
  else {
    md.push(
      "| severity | route | viewport | theme | rule | what | selector |",
      "|---|---|---|---|---|---|---|",
      ...r.rows.map(
        (x) =>
          `| ${x.severity} | ${cell(x.route)} | ${x.viewports.join(", ")} | ${x.themes.join(", ")} | ${cell(x.rule)} | ${cell(x.what)}${x.count > 1 ? ` (×${x.count})` : ""}${x.shot ? ` [shot](${x.shot})` : ""} | ${x.selector ? `\`${cell(x.selector)}\`` : ""} |`,
      ),
      "",
    );
  }
  if (r.unbudgeted && r.unbudgeted.length > 0)
    md.push(
      "## No budget recorded",
      "",
      "Measured, not judged (pass `--strict` to fail them). Record a budget in `vitals-budget.json`.",
      "",
      ...r.unbudgeted.map((u) => `- ${u}`),
      "",
    );
  if (r.skipped.length > 0)
    md.push(
      "## Skipped",
      "",
      ...r.skipped.map((s) => `- ${s.route}: ${s.why}`),
      "",
    );
  if (r.errors.length > 0)
    md.push(
      "## Not checked",
      "",
      ...r.errors.map(
        (e) => `- ${e.route} · ${e.viewport} · ${e.theme}: ${e.error}`,
      ),
      "",
    );
  if (r.notes.length > 0)
    md.push("## Notes", "", ...r.notes.map((n) => `- ${n}`), "");
  return md.join("\n");
}

/** Writes `report.json` and `report.md` under `out`; returns the Markdown's path. */
export function writeReport(out: string, report: Report): string {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 1));
  const md = join(out, "report.md");
  writeFileSync(md, renderMarkdown(report));
  return md;
}

/** Whether a run with these rows fails: any blocker or major. */
export const failing = (rows: readonly Row[]) =>
  rows.some((r) => r.severity !== "minor");
