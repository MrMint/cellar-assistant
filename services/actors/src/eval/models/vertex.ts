/**
 * A bare Vertex `generateContent` caller for model evals: it signs in with the
 * machine's Application Default Credentials (`gcloud auth application-default
 * login`), not a service-account key, and it exposes the knobs the production
 * provider deliberately does not send (`thinkingLevel`, `mediaResolution`), so
 * an eval can measure what turning them would cost and buy.
 *
 * Not imported by the actor host. Run from an eval script only.
 */
import { execFileSync } from "node:child_process";
import { geminiBody } from "../../lib/ai/gemini.ts";
import type { GenerateContentRequest } from "../../lib/ai/types.ts";

export type Variant = {
  readonly model: string;
  /** Omitted: the model thinks at its own default, as production does. */
  readonly thinkingLevel?: "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";
  readonly mediaResolution?:
    | "MEDIA_RESOLUTION_LOW"
    | "MEDIA_RESOLUTION_MEDIUM"
    | "MEDIA_RESOLUTION_HIGH";
};

export const variantName = (v: Variant): string =>
  [
    v.model,
    v.thinkingLevel === undefined
      ? "think:default"
      : `think:${v.thinkingLevel}`,
    v.mediaResolution === undefined
      ? "res:default"
      : `res:${v.mediaResolution.replace("MEDIA_RESOLUTION_", "")}`,
  ].join(" ");

export type Usage = {
  readonly prompt: number;
  readonly output: number;
  readonly thoughts: number;
};

export type CallResult = {
  readonly text: string;
  readonly usage: Usage;
  readonly ms: number;
};

/** USD per million tokens, standing (2027) rates; thinking bills as output. */
export const RATES: Readonly<Record<string, { in: number; out: number }>> = {
  "gemini-3.5-flash": { in: 1.5, out: 9 },
  "gemini-3.8-flash": { in: 1.5, out: 7.5 },
  "gemini-3.5-flash-lite": { in: 0.3, out: 2.5 },
  "gemini-3.1-flash-lite": { in: 0.25, out: 1.5 },
};

export const costUsd = (model: string, u: Usage): number => {
  const rate = RATES[model];
  if (rate === undefined) throw new Error(`no rate for ${model}`);
  return (u.prompt * rate.in + (u.output + u.thoughts) * rate.out) / 1e6;
};

let token: { value: string; at: number } | null = null;
const accessToken = (): string => {
  if (token !== null && Date.now() - token.at < 30 * 60_000) return token.value;
  const value = execFileSync(
    "gcloud",
    ["auth", "application-default", "print-access-token"],
    { encoding: "utf8" },
  ).trim();
  token = { value, at: Date.now() };
  return value;
};

const project = (): string => {
  const fromEnv = process.env.EVAL_GCP_PROJECT;
  if (fromEnv !== undefined && fromEnv !== "") return fromEnv;
  return execFileSync("gcloud", ["config", "get-value", "project"], {
    encoding: "utf8",
  }).trim();
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const generate = async (
  variant: Variant,
  request: GenerateContentRequest,
): Promise<CallResult> => {
  const body = geminiBody(request, "vertex-ai") as {
    generationConfig?: Record<string, unknown>;
  };
  body.generationConfig = {
    ...(body.generationConfig ?? {}),
    ...(variant.thinkingLevel === undefined
      ? {}
      : { thinkingConfig: { thinkingLevel: variant.thinkingLevel } }),
    ...(variant.mediaResolution === undefined
      ? {}
      : { mediaResolution: variant.mediaResolution }),
  };
  const url =
    `https://aiplatform.googleapis.com/v1/projects/${project()}/locations/global` +
    `/publishers/google/models/${variant.model}:generateContent`;
  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    const response = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken()}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const ms = Date.now() - started;
    if ((response.status === 429 || response.status >= 500) && attempt < 5) {
      await sleep(2000 * 2 ** attempt);
      continue;
    }
    const raw = (await response.json()) as Record<string, unknown>;
    if (!response.ok) {
      throw new Error(
        `${variantName(variant)}: ${response.status} ${JSON.stringify(raw).slice(0, 400)}`,
      );
    }
    const meta = (raw.usageMetadata ?? {}) as Record<
      string,
      number | undefined
    >;
    const candidates = (raw.candidates ?? []) as {
      content?: { parts?: { text?: string; thought?: boolean }[] };
    }[];
    const text = (candidates[0]?.content?.parts ?? [])
      .filter((p) => p.thought !== true)
      .map((p) => p.text ?? "")
      .join("");
    return {
      text,
      ms,
      usage: {
        prompt: meta.promptTokenCount ?? 0,
        output: meta.candidatesTokenCount ?? 0,
        thoughts: meta.thoughtsTokenCount ?? 0,
      },
    };
  }
};
