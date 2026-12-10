/**
 * "Suggest details" (`providerItemSuggestions`: country and closed-vocabulary
 * attributes from a name and brand, no photo) answered by `gemini-decision-1`
 * instead: one `choice` per field in a single text-only call.
 *
 *   GEMINI_API_KEY=… bun src/eval/models/decision-suggestions.ts \
 *     [--max-usd 0.05] [--out decision-suggestions.jsonl]
 *
 * Writes rows in `suggestions-bakeoff.ts`'s shape, one variant per confidence
 * floor (`decision@0` keeps every choice; `decision@0.7` omits a field whose
 * confidence is under 0.7), so `score.ts --fields-only` scores them beside a
 * `suggestions-bakeoff.ts` run.
 */
import { appendFileSync } from "node:fs";
import { ITEM_ATTRIBUTE_KEY } from "@cellar-assistant/contracts";
import { LABELLED } from "../../../scripts/fixtures/corpus/labelled.ts";
import {
  allowedValues,
  CONSTRAINED_ITEM_ATTRIBUTES,
} from "../../lib/ai/vocabulary.ts";
import { NOT_DETERMINABLE } from "./decision-bakeoff.ts";
import { decide, type Question } from "./decisions.ts";
import { photos, vocabulary } from "./label-bakeoff.ts";

const FLOORS = [0, 0.5, 0.7, 0.9];

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

const human = (field: string): string =>
  field.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

const main = async () => {
  const maxUsd = Number(arg("max-usd") ?? "0.05");
  const out = arg("out") ?? "decision-suggestions.jsonl";
  const vocab = vocabulary();
  const items = photos().filter((p) => LABELLED[p.key]?.legible === true);
  let spent = 0;
  let next = 0;
  const worker = async () => {
    while (next < items.length && spent < maxUsd) {
      const job = items[next++];
      const label = job === undefined ? undefined : LABELLED[job.key];
      if (job === undefined || label === undefined) continue;
      const noun = job.type.toLowerCase();
      const questions: Record<string, Question> = {};
      for (const attribute of CONSTRAINED_ITEM_ATTRIBUTES[job.type]) {
        questions[attribute.field] = {
          type: "choice",
          instructions:
            `Which ${human(attribute.field)} is this ${noun}? Choose ` +
            `${NOT_DETERMINABLE} unless it is well known or follows clearly ` +
            "from the name and producer.",
          criteria: {
            ...Object.fromEntries(
              allowedValues(attribute, vocab).map((v) => [v, ""]),
            ),
            [NOT_DETERMINABLE]:
              "Cannot be told from the name and producer alone.",
          },
        };
      }
      const brand = label.brand === "" ? "" : ` by ${label.brand}`;
      try {
        const r = await decide(
          [{ type: "text", text: `A ${noun}: "${label.name}"${brand}.` }],
          questions,
        );
        spent += r.usd;
        for (const floor of FLOORS) {
          const bag: Record<string, unknown> = {};
          let country: unknown = null;
          for (const [field, a] of Object.entries(r.answers)) {
            if (a.type !== "choice" || a.choice === NOT_DETERMINABLE) continue;
            if (a.confidence < floor) continue;
            if (field === "country") country = a.choice;
            else bag[field] = a.choice;
          }
          appendFileSync(
            out,
            `${JSON.stringify({
              variant: `decision@${floor}`,
              key: job.key,
              type: job.type,
              ms: r.ms,
              usd: floor === 0 ? r.usd : 0,
              answer: { country, [ITEM_ATTRIBUTE_KEY[job.type]]: bag },
              decisions: floor === 0 ? r.answers : undefined,
            })}\n`,
          );
        }
      } catch (error) {
        appendFileSync(
          out,
          `${JSON.stringify({ variant: "decision@0", key: job.key, error: String(error) })}\n`,
        );
      }
      process.stderr.write(".");
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  console.error(`\nspent $${spent.toFixed(4)}`);
};

if (import.meta.main) await main();
