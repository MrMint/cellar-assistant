/**
 * Item type from a photo, before the label read: can `gemini-decision-1` tell
 * a wine from a beer, spirit, coffee, sake or tea, so onboarding can pick the
 * right prompt and schema without asking the person first?
 *
 *   GEMINI_API_KEY=… bun src/eval/models/decision-type.ts [--no-llm]
 *     [--resolution low|medium] [--max-usd 0.2]
 *
 * Ground truth is the fixture photo's own type (its key's prefix), so every
 * photo counts, including the 15 whose label cannot be read. The baseline is
 * production's label model asked the same one question with an enum schema.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ITEM_TYPES } from "@cellar-assistant/contracts";
import { LABELLED } from "../../../scripts/fixtures/corpus/labelled.ts";
import { decide } from "./decisions.ts";
import { photos } from "./label-bakeoff.ts";
import { costUsd, generate } from "./vertex.ts";

const PHOTOS = join(import.meta.dirname, "../../../scripts/fixtures/photos");

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

const NONE = "NONE";
const QUESTION =
  "What kind of drink is the product in this photo? NONE if it shows no " +
  "wine, beer, spirit, coffee, sake or tea.";

const main = async () => {
  const resolution = (arg("resolution") ?? "low") as "low" | "medium";
  const maxUsd = Number(arg("max-usd") ?? "0.2");
  const withLlm = !process.argv.includes("--no-llm");
  const jobs = photos();
  const types = [...ITEM_TYPES];
  type Row = {
    key: string;
    want: string;
    legible: boolean;
    got: Record<
      string,
      { type: string; conf: number; ms: number; usd: number }
    >;
  };
  const rows: Row[] = [];
  let spent = 0;
  let next = 0;
  const worker = async () => {
    while (next < jobs.length && spent < maxUsd) {
      const job = jobs[next++];
      if (job === undefined) return;
      const data = readFileSync(join(PHOTOS, job.file));
      const row: Row = {
        key: job.key,
        want: job.type,
        legible: LABELLED[job.key]?.legible === true,
        got: {},
      };
      const d = await decide(
        [
          {
            type: "image",
            data: data.toString("base64"),
            mime_type: "image/jpeg",
            resolution,
          },
        ],
        {
          type: {
            type: "choice",
            instructions: QUESTION,
            criteria: {
              ...Object.fromEntries(types.map((t) => [t, ""])),
              [NONE]: "No drink of these kinds is shown.",
            },
          },
        },
      );
      spent += d.usd;
      const a = d.answers.type;
      if (a?.type === "choice") {
        row.got.decision = {
          type: a.choice,
          conf: a.confidence,
          ms: d.ms,
          usd: d.usd,
        };
      }
      if (withLlm) {
        const variant = {
          model: "gemini-3.5-flash-lite",
          thinkingLevel: "LOW",
        } as const;
        const r = await generate(variant, {
          prompt: QUESTION,
          images: [new Uint8Array(data)],
          schema: {
            type: "object",
            properties: { type: { type: "string", enum: [...types, NONE] } },
            required: ["type"],
          },
        });
        const usd = costUsd(variant.model, r.usage);
        spent += usd;
        let got = "?";
        try {
          got = (JSON.parse(r.text) as { type: string }).type;
        } catch {}
        row.got["flash-lite"] = { type: got, conf: 1, ms: r.ms, usd };
      }
      rows.push(row);
      process.stderr.write(".");
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  console.error("");
  for (const policy of ["decision", "flash-lite"]) {
    const scored = rows.filter((r) => r.got[policy]);
    if (scored.length === 0) continue;
    const right = (rs: Row[]) =>
      rs.filter((r) => r.got[policy]?.type === r.want).length;
    const ms = scored.map((r) => r.got[policy]?.ms ?? 0).sort((a, b) => a - b);
    const usd = scored.reduce((s, r) => s + (r.got[policy]?.usd ?? 0), 0);
    console.log(
      `${policy}: ${right(scored)}/${scored.length} right ` +
        `(readable ${right(scored.filter((r) => r.legible))}/${scored.filter((r) => r.legible).length}, ` +
        `unreadable ${right(scored.filter((r) => !r.legible))}/${scored.filter((r) => !r.legible).length}), ` +
        `p50 ${ms[Math.floor(ms.length / 2)]} ms, ${((100 * usd) / scored.length).toFixed(4)}¢ each`,
    );
    if (policy === "decision") {
      for (const floor of [0.7, 0.9]) {
        const sure = scored.filter((r) => (r.got.decision?.conf ?? 0) >= floor);
        console.log(
          `  confidence ≥ ${floor}: ${sure.length} photos, ${right(sure)} right`,
        );
      }
    }
    for (const r of scored.filter((x) => x.got[policy]?.type !== x.want)) {
      console.log(
        `  wrong: ${r.key} is ${r.want}, said ${r.got[policy]?.type}` +
          (policy === "decision"
            ? ` (${r.got.decision?.conf.toFixed(2)})`
            : ""),
      );
    }
  }
};

if (import.meta.main) await main();
