/**
 * What `geminiBody` puts in `generationConfig` besides the schema: the output
 * ceiling on every call, and a thinking level only when a seam asks for one.
 */
import { describe, expect, it } from "vitest";
import { GEMINI_MAX_OUTPUT_TOKENS, geminiBody } from "./gemini.ts";

type Config = {
  generationConfig: {
    maxOutputTokens?: number;
    thinkingConfig?: { thinkingLevel: string };
    responseMimeType?: string;
  };
};

describe("geminiBody generationConfig", () => {
  it("caps the output of every call, schema or not", () => {
    for (const request of [
      { prompt: "text only" },
      { prompt: "json", schema: { type: "object" as const, properties: {} } },
    ]) {
      const body = geminiBody(request, "vertex-ai") as Config;
      expect(body.generationConfig.maxOutputTokens).toBe(
        GEMINI_MAX_OUTPUT_TOKENS,
      );
    }
  });

  it("sends no thinking level unless the seam asks", () => {
    const body = geminiBody({ prompt: "x" }, "vertex-ai") as Config;
    expect(body.generationConfig.thinkingConfig).toBeUndefined();
  });

  it("sends LOW, never MINIMAL, which gemini-3.8-flash refuses", () => {
    const body = geminiBody(
      { prompt: "x", thinkingLevel: "low" },
      "google-ai",
    ) as Config;
    expect(body.generationConfig.thinkingConfig).toEqual({
      thinkingLevel: "LOW",
    });
  });

  it("keeps the JSON mode alongside the cap", () => {
    const body = geminiBody(
      { prompt: "x", schema: { type: "object", properties: {} } },
      "vertex-ai",
    ) as Config;
    expect(body.generationConfig.responseMimeType).toBe("application/json");
  });
});
