/**
 * Boot: install a real provider behind the seams, or refuse to pretend.
 *
 * Called once from `boot()` (`src/boot.ts`), before any actor is registered or
 * the server starts. Three outcomes, and
 * the middle one is the whole point of X1:
 *
 * | `AI_PROVIDER` | what happens |
 * |---|---|
 * | unset | nothing is installed. Every seam keeps its `unconfigured*` default and throws on use, naming itself. The host starts; non-AI features work. |
 * | set, and complete | every implementation in `SEAMS` installed. One log line naming the provider and its models. |
 * | set, but incomplete | **this throws, and the host does not start.** |
 *
 * Whatever `AI_PROVIDER` says, a malformed `AI_MODEL_PRICES`,
 * `AI_BUDGET_MAX_REQUESTS` or `OPENAI_COMPAT_FREE` also throws here. Empty is
 * not malformed: it means no overrides.
 *
 * The third row is the one a silent fallback gets wrong: answering
 * "credentials missing" with a `console.warn` and a mock service serves fake
 * data in production, and everything downstream carries on (`config.ts` has
 * the example). An operator who sets `AI_PROVIDER` has said
 * what they want; the only honest response to "…but the key is missing" is to
 * stop. `no-silent-fallback.test.ts` holds all three rows.
 */

import { NO_AI_CAPABILITIES } from "@cellar-assistant/contracts";
import type {
  DecisionSeam,
  GenerativeSeam,
} from "../../actors/budget-actor.ts";
import {
  DECISION_SEAM_NAMES,
  GENERATIVE_SEAMS,
  readModelBudgetPolicy,
} from "../../actors/budget-actor.ts";
import {
  providerTastePhraser,
  setTastePhraser,
} from "../../actors/taste-actor.ts";
import { setInsightsGenerator } from "../../actors/tier-list-actor.ts";
import { EMBEDDING_DIMENSIONS, setEmbedder } from "../embeddings.ts";
import { setFlavourTagSuggester } from "../flavour-tags.ts";
import {
  setDocumentImageEmbedder,
  setQueryImageEmbedder,
} from "../image-embeddings.ts";
import { setItemDefaultsProvider } from "../item-defaults.ts";
import { setItemSuggestionsProvider } from "../item-suggestions.ts";
import { setMenuExtractionProvider, setMenuMatchVerifier } from "../menu-ai.ts";
import { setPlaceReviewer } from "../place-review.ts";
import { setRecipePhotoExtractor } from "../recipe-photo-ai.ts";
import type { EmbeddingModelIdentity } from "../vectors.ts";
import { embeddingModelKey, setEmbeddingModel } from "../vectors.ts";
import type { ModelBudget, SeamModels } from "./budget.ts";
import { meteredDeciderFor, meteredProviderFor } from "./budget.ts";
import {
  capabilitiesForInstalledProvider,
  decisionCapabilities,
  setAiCapabilities,
} from "./capabilities.ts";
import type { EmbeddingInputDialect, Env } from "./config.ts";
import {
  readAIProviderConfig,
  readDeciderConfig,
  selectProvider,
} from "./config.ts";
import type { Decider, MeteredDecider } from "./decider-types.ts";
import type { DecisionSeamSpec } from "./decision-install.ts";
import {
  DECISION_IMPLS,
  DECISION_SEAMS,
  installDeciders,
} from "./decision-install.ts";
import { createAIProvider } from "./factory.ts";
import { createFixtureDecider } from "./fixture-decider.ts";
import { isGeminiEmbedding2 } from "./gemini.ts";
import { createGeminiDecider } from "./gemini-decisions.ts";
import type { ImageLoader } from "./images.ts";
import { daprImageLoader } from "./images.ts";
import { LLAMACPP_EMBEDDING_VARIANT } from "./openai-compatible.ts";
import {
  providerEmbedder,
  providerFlavourTags,
  providerImageEmbedder,
  providerInsightsGenerator,
  providerItemDefaults,
  providerItemSuggestions,
  providerMenuExtraction,
  providerMenuMatchVerifier,
  providerPlaceReviewer,
  providerRecipePhotoExtractor,
} from "./seams.ts";
import type { AIProvider, ProviderFor } from "./types.ts";

export type InstallResult =
  | {
      readonly installed: false;
      readonly reason: string;
      /** Whether the decider is installed (`GOOGLE_AI_API_KEY`, L4). */
      readonly decider?: boolean;
    }
  | {
      readonly installed: true;
      readonly decider?: boolean;
      readonly provider: string;
      readonly models: readonly string[];
    };

export type InstallOptions = {
  readonly env?: Env;
  readonly provider?: AIProvider;
  readonly loadImages?: ImageLoader;
  /** Injected by `install.test.ts`; production always gets the sidecar hop. */
  readonly budget?: ModelBudget;
  /**
   * Injected by tests in place of the Gemini decider. Only consulted when
   * `GOOGLE_AI_API_KEY` is set: the key decides whether there is a decider.
   */
  readonly decider?: Decider;
};

/** What a builder's `decider` dependency is: one metered decider per seam. */
export type DeciderFactory = (seam: DecisionSeam) => MeteredDecider;

/**
 * One model seam, as installed: which kind of entity its spend is attributed
 * to (`api_usage_log.entity_type`), and how to put its implementation behind
 * a metered provider.
 */
export type SeamSpec = {
  readonly entityType?: string;
  readonly install: (provider: ProviderFor, loadImages: ImageLoader) => void;
};

/**
 * Every model seam, keyed by its budget name.
 *
 * `satisfies Record<ModelSeam, SeamSpec>` is the point of this being a table
 * rather than seven statements. `installSeams` used to make seven hand calls,
 * and one of them — `setPlaceReviewer` — was missing for as long as AI place
 * review was dark in production: the seam, the registry and the constructor
 * default all existed, and nothing filled them, behind a green suite (B5b). A
 * seam added to `MODEL_SEAMS` without a row here is now a compile error, and
 * so is a row for a seam the budget does not know.
 */
export const SEAMS = {
  embedding: {
    install: (provider, loadImages) =>
      setEmbedder(providerEmbedder(provider, loadImages)),
  },
  flavour_tags: {
    entityType: "check_in",
    install: (provider) =>
      setFlavourTagSuggester(providerFlavourTags(provider)),
  },
  // G32: the same implementation in two slots, each charged to its own seam
  // (`../image-embeddings.ts` says why).
  image_embedding: {
    entityType: "item_image",
    install: (provider, loadImages) =>
      setDocumentImageEmbedder(providerImageEmbedder(provider, loadImages)),
  },
  image_search: {
    install: (provider, loadImages) =>
      setQueryImageEmbedder(providerImageEmbedder(provider, loadImages)),
  },
  item_defaults: {
    entityType: "item_onboarding",
    install: (provider, loadImages) =>
      setItemDefaultsProvider(providerItemDefaults(provider, loadImages)),
  },
  item_suggestions: {
    entityType: "item_onboarding",
    install: (provider) =>
      setItemSuggestionsProvider(providerItemSuggestions(provider)),
  },
  menu_extraction: {
    entityType: "menu_scan",
    install: (provider, loadImages) =>
      setMenuExtractionProvider(providerMenuExtraction(provider, loadImages)),
  },
  menu_match: {
    entityType: "place_menu_item",
    install: (provider) =>
      setMenuMatchVerifier(providerMenuMatchVerifier(provider)),
  },
  place_review: {
    entityType: "place",
    install: (provider) => setPlaceReviewer(providerPlaceReviewer(provider)),
  },
  recipe_photo: {
    entityType: "recipe",
    install: (provider, loadImages) =>
      setRecipePhotoExtractor(
        providerRecipePhotoExtractor(provider, loadImages),
      ),
  },
  // L03 (H-10): the taste profile's one sentence. `TasteActor.profile` never
  // calls it on thin data and keeps the deterministic line on any throw.
  taste_phrase: {
    entityType: "taste_profile",
    install: (provider) => setTastePhraser(providerTastePhraser(provider)),
  },
  tier_list_insights: {
    entityType: "tier_list",
    install: (provider) =>
      setInsightsGenerator(providerInsightsGenerator(provider)),
  },
} satisfies Record<GenerativeSeam, SeamSpec>;

/**
 * The identity `embedding_model` records for this provider and model.
 *
 * The width is `EMBEDDING_DIMENSIONS`, not the configured
 * `AI_EMBEDDING_DIMENSIONS`: `EmbeddingActor` refuses any other, so no vector
 * of another width is ever stored. Images are embedded by
 * `gemini-embedding-2` on the two Google providers (`./gemini.ts`), and by
 * `openai-compatible` under the llama.cpp multimodal dialect
 * (`./openai-compatible.ts`, `createLlamacppEmbedder`).
 *
 * Under that dialect the model is written with a suffix —
 * `Qwen/Qwen3-VL-Embedding-2B#llamacpp-qwen3vl.v1-576` — naming the prompt
 * template's version and the image budget. Both change the vectors as surely
 * as the model does (the template moved a text vector to cosine 0.894; the
 * image budget moved an image vector to 0.962), so either change has to read
 * as a new model, which is what makes the re-embed job walk every row again.
 * The same model under the default `openai` dialect keeps its old key: its
 * vectors are text-only and untemplated, a different space.
 */
export const embeddingModelIdentity = (
  provider: AIProvider["name"],
  model: string,
  embeddingInput: EmbeddingInputDialect = "openai",
): EmbeddingModelIdentity => {
  const llamacpp =
    provider === "openai-compatible" &&
    embeddingInput === "llamacpp-multimodal";
  return {
    key: embeddingModelKey({
      provider,
      model: llamacpp ? `${model}#${LLAMACPP_EMBEDDING_VARIANT}` : model,
      dimensions: EMBEDDING_DIMENSIONS,
    }),
    acceptsImages:
      llamacpp ||
      ((provider === "vertex-ai" || provider === "google-ai") &&
        isGeminiEmbedding2(model)),
  };
};

/**
 * Wire every seam in {@link SEAMS} onto an already-built provider.
 *
 * **Every seam gets its own metered binding** (X1c). `meteredProviderFor`
 * charges `BudgetActor` before the call and settles the measurement after, so
 * the table's rows are also the places model spend is accounted for — there
 * is no other path to a provider, because a seam factory takes a
 * `ProviderFor` and this function is the only thing that builds one.
 *
 * The seam name is the `api_budget_config.endpoint`, so the caps are
 * per-seam: an operator can raise menu extraction without raising embeddings,
 * and a loop in one seam cannot spend another's allowance.
 */
export const installSeams = (
  provider: AIProvider,
  loadImages: ImageLoader = daprImageLoader,
  models: SeamModels = modelsFor(provider),
  budget?: ModelBudget,
  embeddingInput: EmbeddingInputDialect = "openai",
  decider: DeciderFactory | null = null,
  /**
   * Whether the moved seams take their decision-backed implementations. The
   * fixture decider (`./fixture-decider.ts`) backs only the decision-only
   * features, so a fixture stack's moved seams keep the generative fixture's
   * scripted answers (`installAI`).
   */
  moveSeams = true,
): void => {
  // Not a seam, but installed with the embedder and from the same answer:
  // which embedding every vector this process writes is recorded as, and what
  // `regenerateVector` compares a stored vector's `embedding_model` against.
  const identity = embeddingModelIdentity(
    provider.name,
    models.embedding,
    embeddingInput,
  );
  setEmbeddingModel(identity);
  // N07/D25: what a client may offer, decided from the same answer.
  setAiCapabilities(
    capabilitiesForInstalledProvider({
      embeddingAcceptsImages: identity.acceptsImages,
      deciderInstalled: decider !== null,
    }),
  );
  for (const seam of GENERATIVE_SEAMS) {
    const spec: SeamSpec = SEAMS[seam];
    const metered = meteredProviderFor(provider, seam, models, {
      ...(budget === undefined ? {} : { budget }),
      ...(spec.entityType === undefined ? {} : { entityType: spec.entityType }),
    });
    // L5: a moved seam takes its decision-backed implementation when there is
    // a decider and its builder offers one; otherwise today's generative one.
    const moved = DECISION_IMPLS[seam];
    if (
      decider !== null &&
      moveSeams &&
      moved?.tryInstall({ decider, generative: metered, loadImages }) === true
    ) {
      continue;
    }
    spec.install(metered, loadImages);
  }
};

/**
 * The model ids a price is quoted against, when the caller passed a provider
 * instead of an environment (`installSeams` called directly, and the tests).
 *
 * A provider does not expose the models it resolved — `AIProvider` is three
 * methods and a name — so this cannot be read off it. The names only reach the
 * ledger's `metadata` and the rate table's prefix match, so an unknown name
 * prices at `UNKNOWN_PAID_RATE` for a paid provider and at zero for a free
 * one, which is the safe pair of answers. `installAI` passes the real ones.
 */
const modelsFor = (provider: AIProvider): SeamModels => ({
  low: `${provider.name}:unknown`,
  medium: `${provider.name}:unknown`,
  high: `${provider.name}:unknown`,
  embedding: `${provider.name}:unknown`,
});

/**
 * Put the scripted fixture decider behind every decision seam, one per seam
 * (a request does not name its seam) and each behind its own meter, as
 * `installDeciders` does for the real one. Returns the per-seam factory.
 */
const installFixtureDeciders = (budget?: ModelBudget): DeciderFactory => {
  const bySeam = new Map<DecisionSeam, MeteredDecider>();
  const metered: DeciderFactory = (seam) => {
    const known = bySeam.get(seam);
    if (known !== undefined) return known;
    const spec: DecisionSeamSpec = DECISION_SEAMS[seam];
    const made = meteredDeciderFor(createFixtureDecider(seam), seam, {
      ...(budget === undefined ? {} : { budget }),
      ...(spec.entityType === undefined ? {} : { entityType: spec.entityType }),
    });
    bySeam.set(seam, made);
    return made;
  };
  for (const seam of DECISION_SEAM_NAMES) {
    DECISION_SEAMS[seam].install(metered(seam));
  }
  return metered;
};

export const installAI = (options: InstallOptions = {}): InstallResult => {
  const env = options.env ?? process.env;

  // The budget's own overrides, validated before anything else and whether or
  // not a provider is configured: `BudgetActor` reads them on every
  // activation, and it meters Google Places too, so a typo here used to boot a
  // healthy-looking host whose every budget call — autocomplete included —
  // then threw. Not caught, for the same reason the provider config below is
  // not: it must stop the boot. See `readModelBudgetPolicy`.
  readModelBudgetPolicy(env);

  // L4/L18: the decider, from `GOOGLE_AI_API_KEY` alone and before the
  // `AI_PROVIDER` early return — it does not depend on a generative provider.
  // The key is never logged: the log line names the model, not the secret.
  const deciderConfig = readDeciderConfig(env);
  const decider =
    deciderConfig === null
      ? null
      : (options.decider ?? createGeminiDecider(deciderConfig));
  // With no key, a fixture stack gets the scripted decider instead, so its
  // decision-only features can be shot without one. `readAIProviderConfig`
  // runs first because it is what refuses `AI_PROVIDER=fixture` in
  // production: that refusal stops the boot before a fixture decider exists.
  const fixture =
    decider === null &&
    selectProvider(env) === "fixture" &&
    readAIProviderConfig(env).provider === "fixture";
  const deciderFor = fixture
    ? installFixtureDeciders(options.budget)
    : installDeciders(decider, options.budget);
  if (decider !== null) {
    console.log("[ai] decider gemini-decision-1 installed (GOOGLE_AI_API_KEY)");
  } else if (fixture) {
    console.log(
      "[ai] fixture decider installed (AI_PROVIDER=fixture, no decider key)",
    );
  }

  // Throws on a value that is not one of the three — a typo is a
  // misconfiguration, not a request to run without a model.
  const selected = selectProvider(env);
  if (selected === null && options.provider === undefined) {
    // L18: with no generative provider, a moved seam whose builder needs none
    // still installs its decision-backed implementation; the rest stay
    // unconfigured.
    const decisionOnly = new Set<GenerativeSeam>();
    if (deciderFor !== null) {
      for (const seam of GENERATIVE_SEAMS) {
        const installed = DECISION_IMPLS[seam]?.tryInstall({
          decider: deciderFor,
          generative: null,
          loadImages: options.loadImages ?? daprImageLoader,
        });
        if (installed === true) decisionOnly.add(seam);
      }
    }
    // FR-7 (CB-10): a capability says what works. A seam the decider alone
    // backs answers rather than throwing AI_UNCONFIGURED, so its feature is
    // offered: Suggest details (`item_suggestions`). Flavour tags
    // (`flavour_tags`) install the same way and have no capability of their
    // own to set; the client offers them without one.
    setAiCapabilities({
      ...NO_AI_CAPABILITIES,
      ...decisionCapabilities(deciderFor !== null),
      detailSuggestions: decisionOnly.has("item_suggestions"),
    });
    const reason =
      "AI_PROVIDER is unset, so no AI provider is wired. Semantic search, " +
      "menu scanning, recipe photos, item onboarding, tier-list insights and " +
      "user place review will each fail with their own error naming this. Set " +
      "AI_PROVIDER=ollama for a local model with no credentials — see " +
      "services/actors/README.md.";
    console.warn(`[ai] ${reason}`);
    return { installed: false, reason, decider: deciderFor !== null };
  }

  // Throws if a required value for the selected provider is missing. Not
  // caught: an incomplete configuration must stop the boot.
  const config = readAIProviderConfig(env);
  const provider = options.provider ?? createAIProvider({ env });
  installSeams(
    provider,
    options.loadImages,
    { ...config.models, embedding: config.embeddingModel },
    options.budget,
    config.provider === "openai-compatible" ? config.embeddingInput : "openai",
    deciderFor,
    !fixture,
  );

  const models = [
    `embed=${config.embeddingModel}@${config.embeddingDimensions}`,
    ...(config.provider === "openai-compatible" &&
    config.embeddingInput === "llamacpp-multimodal"
      ? [`embed-input=llamacpp-multimodal#${LLAMACPP_EMBEDDING_VARIANT}`]
      : []),
    `low=${config.models.low}`,
    `medium=${config.models.medium}`,
    `high=${config.models.high}`,
  ];
  console.log(`[ai] provider ${provider.name}; ${models.join(" ")}`);
  return {
    installed: true,
    provider: provider.name,
    models,
    decider: deciderFor !== null,
  };
};
