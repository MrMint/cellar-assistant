/**
 * The openly licensed photos P7b and P10 run on (L10): Wikimedia Commons files
 * under CC0, PD, CC BY or CC BY-SA only, none showing a face or a private
 * label. No image bytes are committed: `fixtures/probe-images.json` holds each
 * file's URL, licence, author and sha256, `fixtures/ATTRIBUTION.md` credits
 * them, and this script downloads them into the gitignored `probe-images/`.
 *
 *   bun src/eval/models/fetch-probe-images.ts            # download + verify sha256
 *   bun src/eval/models/fetch-probe-images.ts --dry-run  # list what it would fetch
 *   bun src/eval/models/fetch-probe-images.ts --discover <out.json>
 *       # search Commons for candidates (licence-filtered) to curate by hand
 *   bun src/eval/models/fetch-probe-images.ts --attribution
 *       # rewrite fixtures/ATTRIBUTION.md from the manifest
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { arg, flag, MODELS_DIR, PROBE_IMAGES_DIR } from "./probe-lib.ts";

export type ProbeImageKind = "MENU" | "RECIPE" | "OTHER";

export type ProbeImage = {
  /** File name under `probe-images/`. */
  readonly file: string;
  readonly kind: ProbeImageKind;
  /** The Commons file page. */
  readonly page: string;
  /** The exact bytes fetched (a 960 px rendition). */
  readonly url: string;
  readonly license: string;
  readonly author: string;
  readonly sha256: string;
};

export const MANIFEST = join(MODELS_DIR, "fixtures/probe-images.json");
const ATTRIBUTION = join(MODELS_DIR, "fixtures/ATTRIBUTION.md");
const UA = "cellar-assistant-eval/1.0 (model evaluation; no redistribution)";

export const manifest = (): ProbeImage[] =>
  JSON.parse(readFileSync(MANIFEST, "utf8")) as ProbeImage[];

/** Downloaded probe images of one kind, path included. */
export const probeImages = (
  kind?: ProbeImageKind,
): (ProbeImage & { path: string })[] =>
  manifest()
    .filter((row) => kind === undefined || row.kind === kind)
    .map((row) => ({ ...row, path: join(PROBE_IMAGES_DIR, row.file) }));

const LICENSE_OK = /^(CC0|Public domain|PD|CC BY(-SA)? \d(\.\d)?)/i;

/** Text outside any `<…>`, brackets dropped; a scan, so a nested tag cannot reassemble. */
const stripHtml = (value: string): string => {
  let text = "";
  let depth = 0;
  for (const ch of value) {
    if (ch === "<") depth += 1;
    else if (ch === ">") depth = Math.max(0, depth - 1);
    else if (depth === 0) text += ch;
  }
  return text.replace(/\s+/g, " ").trim();
};

const QUERIES: Readonly<Record<ProbeImageKind, readonly string[]>> = {
  MENU: [
    "restaurant menu",
    "wine list restaurant",
    "beer menu board",
    "cocktail menu",
    "cafe menu board",
    "drinks menu bar",
    "coffee shop menu",
    "pub chalkboard menu",
  ],
  RECIPE: [
    "handwritten recipe",
    "recipe card",
    "cocktail recipe",
    "cookbook page recipe",
    "manuscript recipe book",
    "recipe typed",
  ],
  OTHER: [
    "wine glass on table",
    "coffee cup latte",
    "pint of beer glass",
    "vineyard rows",
    "cat sleeping",
    "bicycle parked",
    "receipt paper",
    "bookshelf",
    "kitchen counter",
    "street sign",
    "plate of food dish",
  ],
};

type CommonsPage = {
  title: string;
  imageinfo?: {
    thumburl?: string;
    mime?: string;
    width?: number;
    descriptionurl?: string;
    extmetadata?: Record<string, { value?: string }>;
  }[];
};

const search = async (query: string): Promise<CommonsPage[]> => {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: `${query} filetype:bitmap`,
    gsrnamespace: "6",
    gsrlimit: "30",
    prop: "imageinfo",
    iiprop: "url|mime|size|extmetadata",
    iiurlwidth: "960",
    iiextmetadatafilter: "LicenseShortName|Artist",
  });
  for (let attempt = 1; attempt <= 5; attempt++) {
    const response = await fetch(
      `https://commons.wikimedia.org/w/api.php?${params}`,
      { headers: { "user-agent": UA } },
    );
    const raw = await response.text();
    try {
      const body = JSON.parse(raw) as {
        query?: { pages?: Record<string, CommonsPage> };
      };
      return Object.values(body.query?.pages ?? {});
    } catch {
      console.error(`"${query}": ${response.status}, retrying`);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
  return [];
};

const discover = async (out: string) => {
  const seen = new Set<string>();
  const rows: Omit<ProbeImage, "file" | "sha256">[] = [];
  for (const [kind, queries] of Object.entries(QUERIES) as [
    ProbeImageKind,
    readonly string[],
  ][]) {
    for (const query of queries) {
      for (const page of await search(query)) {
        const info = page.imageinfo?.[0];
        const license = info?.extmetadata?.LicenseShortName?.value ?? "";
        if (
          info?.thumburl === undefined ||
          !/jpeg|png/.test(info.mime ?? "") ||
          !LICENSE_OK.test(license) ||
          seen.has(page.title)
        ) {
          continue;
        }
        seen.add(page.title);
        rows.push({
          kind,
          page: info.descriptionurl ?? "",
          url: info.thumburl,
          license,
          author: stripHtml(info.extmetadata?.Artist?.value ?? "unknown"),
        });
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  writeFileSync(out, JSON.stringify(rows, null, 2));
  console.log(`${rows.length} candidates → ${out}`);
};

const download = async (url: string): Promise<Buffer> => {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers: { "user-agent": UA } });
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    if (attempt >= 8) throw new Error(`${response.status} for ${url}`);
    // Commons rate-limits thumbnail renders (429); back off and retry.
    const after = Number(response.headers.get("retry-after") ?? "0");
    await new Promise((r) =>
      setTimeout(r, Math.max(after * 1000, 5000 * attempt)),
    );
  }
};

const sha256 = (bytes: Buffer): string =>
  createHash("sha256").update(bytes).digest("hex");

/**
 * `--pin <candidates.json>`: download each candidate, name it, record its
 * sha256 and write the manifest. Used once, after curation.
 */
const pin = async (file: string) => {
  const rows = JSON.parse(readFileSync(file, "utf8")) as Omit<
    ProbeImage,
    "file" | "sha256"
  >[];
  mkdirSync(PROBE_IMAGES_DIR, { recursive: true });
  const counters: Record<string, number> = {};
  const out: ProbeImage[] = [];
  for (const row of rows) {
    const n = (counters[row.kind] ?? 0) + 1;
    counters[row.kind] = n;
    const ext = row.url.toLowerCase().includes(".png") ? "png" : "jpg";
    const name = `${row.kind.toLowerCase()}_${String(n).padStart(3, "0")}.${ext}`;
    const path = join(PROBE_IMAGES_DIR, name);
    const fresh = !existsSync(path);
    let bytes: Buffer;
    try {
      bytes = fresh ? await download(row.url) : readFileSync(path);
    } catch (error) {
      // Names are by position, so a skipped row keeps the rest stable; a
      // rerun picks it up.
      console.error(`skipped ${name}: ${String(error).slice(0, 160)}`);
      continue;
    }
    if (fresh) writeFileSync(path, bytes);
    out.push({ file: name, ...row, sha256: sha256(bytes) });
    writeFileSync(MANIFEST, `${JSON.stringify(out, null, 2)}\n`);
    if (fresh) await new Promise((r) => setTimeout(r, 3000));
  }
  writeFileSync(MANIFEST, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`pinned ${out.length} → ${MANIFEST}`);
};

const attribution = () => {
  const lines = [
    "# Probe image attribution",
    "",
    "Photos the decisions-build probes (P7b, P10) run on, from Wikimedia Commons",
    "under CC0, public domain, CC BY or CC BY-SA (L10). No image bytes are in",
    "the repo: `fetch-probe-images.ts` downloads each 960 px rendition below",
    "into the gitignored `probe-images/` and checks its sha256 against",
    "`probe-images.json`. Used unmodified, for model evaluation only.",
    "",
    "| File | Kind | Source | Author | Licence |",
    "|---|---|---|---|---|",
    ...manifest().map(
      (row) =>
        `| ${row.file} | ${row.kind} | [${decodeURIComponent(row.page.split("/").pop() ?? row.page).replace(/\|/g, "/")}](${row.page}) | ${row.author.replace(/\|/g, "/").slice(0, 80)} | ${row.license} |`,
    ),
    "",
  ];
  writeFileSync(ATTRIBUTION, lines.join("\n"));
  console.log(`wrote ${ATTRIBUTION}`);
};

const fetchAll = async (dryRun: boolean) => {
  const rows = manifest();
  mkdirSync(PROBE_IMAGES_DIR, { recursive: true });
  let fetched = 0;
  let bad = 0;
  for (const row of rows) {
    const path = join(PROBE_IMAGES_DIR, row.file);
    if (existsSync(path) && sha256(readFileSync(path)) === row.sha256) continue;
    if (dryRun) {
      console.log(`would fetch ${row.file} ← ${row.url}`);
      continue;
    }
    const bytes = await download(row.url);
    if (sha256(bytes) !== row.sha256) {
      console.error(`sha256 mismatch for ${row.file}; not saved`);
      bad++;
      continue;
    }
    writeFileSync(path, bytes);
    fetched++;
    await new Promise((r) => setTimeout(r, 300));
  }
  console.log(
    `${rows.length} in manifest, ${fetched} fetched, ${bad} mismatched`,
  );
  if (bad > 0) process.exitCode = 1;
};

if (import.meta.main) {
  const discoverOut = arg("discover");
  const pinFrom = arg("pin");
  if (discoverOut !== undefined) await discover(discoverOut);
  else if (pinFrom !== undefined) await pin(pinFrom);
  else if (flag("attribution")) attribution();
  else await fetchAll(flag("dry-run"));
}
