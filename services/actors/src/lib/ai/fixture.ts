/**
 * L74 · `AI_PROVIDER=fixture`: a scripted provider for the local and board
 * stacks only.
 *
 * It makes no call. Each `generateContent` is recognised by the schema its seam
 * sends (`seamOf`) and answered from `fixture-answers.json`, under a key the
 * board setup controls:
 *
 * 1. the sha256 of the request's first image, when `images` names it, so an
 *    uploaded fixture photo reads the same way every run; else
 * 2. the scenario the harness picked (`ai scenario <name>`), which it writes to
 *    `.review/ai-scenario.json` at the repo root — the worktree the actor host
 *    runs from, bind-mounted at `/workspace` in the lane's container.
 *
 * A key with no answer for the seam gets that seam's documented "nothing here"
 * (`ABSTAIN`): an illegible label, no menu, no match, a note with no taste. A
 * seam that has no such answer (place review, insights) and every embedding
 * without a checked-in seed throws a `ConflictError`, the same failure a
 * provider that is down produces. It never invents an item.
 *
 * A scenario's answer may be a list: successive photos take successive answers
 * (the capture queue's six photos). A photo is the `images` array a seam
 * loaded: a label read sends it in several calls and votes on them
 * (`./label-vote.ts`), and each of those calls gets the same answer, so the
 * vote is unanimous and the list moves on once per photo. The list restarts
 * whenever the harness writes the scenario file again. A label answer that
 * names another
 * kind than the one asked for does not advance it, because the client re-reads
 * that photo as the named kind (F-227) and that second call wants the same
 * answer.
 *
 * `readAIProviderConfig` refuses this provider under `NODE_ENV=production`.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import {
  ConflictError,
  ITEM_ATTRIBUTE_KEY,
  ITEM_TYPES,
} from "@cellar-assistant/contracts";
import type { DecisionSeam } from "../../actors/budget-actor.ts";
import type { FixtureConfig } from "./config.ts";
import answersFile from "./fixture-answers.json" with { type: "json" };
import type {
  AIProvider,
  EmbeddingRequest,
  EmbeddingResponse,
  GenerateContentRequest,
  GenerateContentResponse,
  JsonSchema,
} from "./types.ts";

export const FIXTURE_SEAMS = [
  "label",
  "suggestions",
  "menu",
  "menuMatch",
  "placeReview",
  "flavourTags",
  "insights",
  "recipe",
] as const;
export type FixtureSeam = (typeof FIXTURE_SEAMS)[number];

type Answer = Readonly<Record<string, unknown>>;

/*
 * The decision seams' scripted answers, read by `./fixture-decider.ts`; they
 * live here, with the rest of the answers file's shape.
 */
/** One question's scripted answer, as written in `fixture-answers.json`. */
export type ScriptedAnswer =
  | { readonly type: "noul"; readonly p: number; readonly value?: boolean }
  | { readonly type: "choice"; readonly value: string; readonly p: number }
  | {
      readonly type: "choice";
      /** Option reference → probability; the most probable is the value. */
      readonly probabilities: Readonly<Record<string, number>>;
    }
  | { readonly type: "score"; readonly value: number; readonly p: number };

/** One call's answers: question key (or `"*"`) → scripted answer. */
export type ScriptedDecision = Readonly<Record<string, ScriptedAnswer>>;

export type ScriptedDecisions = {
  readonly [S in DecisionSeam]?: ScriptedDecision | readonly ScriptedDecision[];
};

export type FixtureScenario = {
  readonly note?: string;
  /** The decision seams' scripted answers (`./fixture-decider.ts`). */
  readonly decisions?: ScriptedDecisions;
} & {
  readonly [S in FixtureSeam]?: Answer | readonly Answer[];
};
export type FixtureAnswers = {
  readonly scenarios: Readonly<Record<string, FixtureScenario>>;
  /** sha256 (hex) of an image's bytes → a scenario name. */
  readonly images: Readonly<Record<string, string>>;
  /** sha256 (hex) of an embedding's text → a seed its vector is derived from. */
  readonly embeddings: Readonly<Record<string, string>>;
};

export const FIXTURE_ANSWERS: FixtureAnswers =
  answersFile as unknown as FixtureAnswers;

/** Where `ai scenario <name>` writes; `packages/board-harness` names the same path. */
export const SCENARIO_FILE = new URL(
  "../../../../../.review/ai-scenario.json",
  import.meta.url,
);

/**
 * The top-level property only one seam's schema has. Item defaults and menu
 * extraction both open with `imageDescription`, so it is their legibility
 * verdicts that tell them apart.
 */
const SEAM_MARKERS: readonly (readonly [string, FixtureSeam])[] = [
  ["labelIsLegible", "label"],
  ["recognised", "suggestions"],
  ["menuIsLegible", "menu"],
  ["acceptedKey", "menuMatch"],
  ["approved", "placeReview"],
  ["noteDescribesTaste", "flavourTags"],
  ["palateProfile", "insights"],
  ["recipeIsLegible", "recipe"],
];

const propertiesOf = (schema: JsonSchema | undefined): Answer => {
  const properties = (schema as { properties?: unknown } | undefined)
    ?.properties;
  return typeof properties === "object" && properties !== null
    ? (properties as Answer)
    : {};
};

export const seamOf = (schema: JsonSchema | undefined): FixtureSeam | null => {
  const properties = propertiesOf(schema);
  for (const [marker, seam] of SEAM_MARKERS) {
    if (marker in properties) return seam;
  }
  return null;
};

/**
 * Each seam's documented "nothing here", or `null` where the seam has none and
 * a failure is the honest answer.
 */
const ABSTAIN: Readonly<Record<FixtureSeam, Answer | null>> = {
  // `requireLegibleLabel` → `NOTHING_READ`: the client's bad-photo row.
  label: {
    imageDescription: "No fixture answer for this photo.",
    labelIsLegible: false,
    name: "",
    confidence: 0,
  },
  // `abstained: true`, no values.
  suggestions: { productNote: "", recognised: false },
  // `noMenuDetected: true`.
  menu: {
    imageDescription: "No fixture answer for this photo.",
    menuIsLegible: false,
    rawText: "",
    confidence: 0,
    items: [],
  },
  menuMatch: {
    acceptedKey: "none",
    confidence: 0,
    reasoning: "No fixture answer.",
  },
  placeReview: null,
  // `NO_FLAVOUR_TAGS`.
  flavourTags: { noteDescribesTaste: false, tags: [] },
  insights: null,
  // `NOTHING_READ`.
  recipe: {
    imageDescription: "No fixture answer for this photo.",
    recipeIsLegible: false,
    name: "",
    confidence: 0,
  },
};

export const sha256 = (bytes: Uint8Array | string): string =>
  createHash("sha256").update(bytes).digest("hex");

export type ScenarioSource = () => string | null;

/**
 * The raw scenario file, or `null` when the harness has not written one. A
 * file that cannot be read or parsed throws: no catch in this directory may
 * turn a failure into an answer (`no-silent-fallback.test.ts`).
 */
export const scenarioFileSource: ScenarioSource = () =>
  existsSync(SCENARIO_FILE) ? readFileSync(SCENARIO_FILE, "utf8") : null;

/** The scenario the harness named in the scenario file's text, if any. */
export const scenarioName = (raw: string | null): string | null => {
  if (raw === null) return null;
  const parsed: unknown = JSON.parse(raw);
  const name = (parsed as { scenario?: unknown } | null)?.scenario;
  return typeof name === "string" && name !== "" ? name : null;
};

/** The kind `itemDefaultsSchema` was built for, read off its attribute bag. */
const requestedKind = (schema: JsonSchema | undefined): string | null => {
  const properties = propertiesOf(schema);
  for (const kind of ITEM_TYPES) {
    if (ITEM_ATTRIBUTE_KEY[kind] in properties) return kind;
  }
  return null;
};

const redirectsKind = (answer: Answer, asked: string | null): boolean => {
  const named = answer.labelItemType;
  return (
    asked !== null &&
    typeof named === "string" &&
    (ITEM_TYPES as readonly string[]).includes(named) &&
    named !== asked
  );
};

const offeredKeys = (schema: JsonSchema | undefined): readonly string[] => {
  const accepted = propertiesOf(schema).acceptedKey as
    | { enum?: unknown }
    | undefined;
  return Array.isArray(accepted?.enum)
    ? accepted.enum.filter((k): k is string => typeof k === "string")
    : [];
};

/**
 * `"$first"` as a menu match's `acceptedKey` is the first key offered: the
 * candidates' keys are minted per scan, so a checked-in answer cannot name one.
 */
const resolveMenuMatch = (answer: Answer, schema: JsonSchema | undefined) => {
  if (answer.acceptedKey !== "$first") return answer;
  const first = offeredKeys(schema).find((k) => k !== "none");
  return first === undefined
    ? ABSTAIN.menuMatch
    : { ...answer, acceptedKey: first };
};

/** A unit vector, a pure function of the seed. */
export const seededVector = (seed: string, dimensions: number): number[] => {
  const values: number[] = [];
  for (let block = 0; values.length < dimensions; block++) {
    const digest = createHash("sha256").update(`${seed}#${block}`).digest();
    for (
      let i = 0;
      i + 1 < digest.length && values.length < dimensions;
      i += 2
    ) {
      values.push(((digest.readUInt16BE(i) / 0xffff) * 2 - 1) as number);
    }
  }
  const norm = Math.hypot(...values) || 1;
  return values.map((v) => v / norm);
};

export type FixtureProviderOptions = {
  readonly answers?: FixtureAnswers;
  readonly scenario?: ScenarioSource;
};

export const createFixtureProvider = (
  config: FixtureConfig,
  options: FixtureProviderOptions = {},
): AIProvider => {
  const answers = options.answers ?? FIXTURE_ANSWERS;
  const readScenario = options.scenario ?? scenarioFileSource;
  // Where each seam is in a listed answer, for the scenario file as last read.
  let cursor: { stamp: string | null; next: Map<FixtureSeam, number> } = {
    stamp: null,
    next: new Map(),
  };
  // The listed answer each photo was given, by seam. One label read is
  // `LABEL_READS` calls that share one loaded `images` array, then a vote
  // (`./label-vote.ts`); every call for that photo gets the same answer, so
  // the vote is unanimous and the list advances once per photo, not per call.
  // A kind redirect re-loads the photo, so its re-read is a new key.
  const served = new WeakMap<object, Map<FixtureSeam, Answer>>();

  const pick = (
    seam: FixtureSeam,
    request: GenerateContentRequest,
  ): Answer | null => {
    const image = request.images?.[0];
    const byImage =
      image === undefined ? undefined : answers.images[sha256(image)];
    const raw = byImage === undefined ? readScenario() : null;
    const name = byImage ?? scenarioName(raw);
    const scenario = name === null ? undefined : answers.scenarios[name];
    const entry = scenario?.[seam];
    if (entry === undefined) return null;
    if (!Array.isArray(entry)) return entry as Answer;

    const list = entry as readonly Answer[];
    const stamp = `${name}\n${raw ?? ""}`;
    if (cursor.stamp !== stamp) cursor = { stamp, next: new Map() };
    const photo = request.images;
    const earlier = photo === undefined ? undefined : served.get(photo);
    const again = earlier?.get(seam);
    if (again !== undefined) return again;
    const at = cursor.next.get(seam) ?? 0;
    const answer = list[at % list.length];
    if (answer === undefined) return null;
    if (photo !== undefined) {
      served.set(photo, (earlier ?? new Map()).set(seam, answer));
    }
    if (
      !(
        seam === "label" && redirectsKind(answer, requestedKind(request.schema))
      )
    ) {
      cursor.next.set(seam, at + 1);
    }
    return answer;
  };

  const generateContent = async (
    request: GenerateContentRequest,
  ): Promise<GenerateContentResponse> => {
    const started = Date.now();
    const seam = seamOf(request.schema);
    if (seam === null) {
      throw new ConflictError(
        "the fixture AI provider does not recognise this request's schema, " +
          "so it has no answer for it (services/actors/src/lib/ai/fixture.ts).",
      );
    }
    const scripted = pick(seam, request);
    const answer =
      scripted === null
        ? ABSTAIN[seam]
        : seam === "menuMatch"
          ? resolveMenuMatch(scripted, request.schema)
          : scripted;
    if (answer === null) {
      throw new ConflictError(
        `the fixture AI provider has no ${seam} answer for this request ` +
          "(no image or scenario names one in fixture-answers.json).",
      );
    }
    return {
      content: JSON.stringify(answer),
      metadata: {
        model: config.models.high,
        provider: "fixture",
        processingTime: Date.now() - started,
      },
    };
  };

  const generateEmbeddings = async (
    request: EmbeddingRequest,
  ): Promise<EmbeddingResponse> => {
    const key = sha256(
      [request.content, ...(request.images ?? []).map((i) => sha256(i))].join(
        "\n",
      ),
    );
    const seed = answers.embeddings[key];
    if (seed === undefined) {
      throw new ConflictError(
        "the fixture AI provider has no embedding for this input " +
          "(fixture-answers.json `embeddings` holds no seed for its hash).",
      );
    }
    const dimensions = request.dimensions ?? config.embeddingDimensions;
    return {
      embeddings: seededVector(seed, dimensions),
      metadata: {
        model: config.embeddingModel,
        dimensions,
        provider: "fixture",
      },
    };
  };

  return {
    name: "fixture",
    generateContent,
    generateEmbeddings,
    getAvailableQualities: () => ["low", "medium", "high"],
  };
};
