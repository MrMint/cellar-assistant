/**
 * L74 · the scripted provider, driven through the real seams: what each
 * scenario reads as, what an unknown key reads as (the seam's "nothing here"
 * or its failure, never an item), and that production refuses it.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Ctx } from "@cellar-assistant/contracts";
import { ConflictError, ValidationError } from "@cellar-assistant/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DECISION_SEAM_NAMES } from "../../actors/budget-actor.ts";
import {
  type Env,
  type FixtureConfig,
  readAIProviderConfig,
} from "./config.ts";
import { createAIProvider, resetAIProviderCache } from "./factory.ts";
import {
  createFixtureProvider,
  FIXTURE_ANSWERS,
  FIXTURE_SEAMS,
  type FixtureAnswers,
  type FixtureSeam,
  seamOf,
} from "./fixture.ts";
import type { ImageLoader } from "./images.ts";
import {
  FLAVOUR_TAGS_SCHEMA,
  INSIGHTS_SCHEMA,
  itemDefaultsSchema,
  itemSuggestionsSchema,
  MENU_EXTRACTION_SCHEMA,
  menuMatchSchema,
  PLACE_REVIEW_SCHEMA,
  RECIPE_PHOTO_SCHEMA,
} from "./prompts.ts";
import {
  LABEL_READS,
  providerFlavourTags,
  providerItemDefaults,
  providerMenuExtraction,
  providerMenuMatchVerifier,
} from "./seams.ts";
import type { AIProvider } from "./types.ts";
import {
  type ItemVocabulary,
  resetItemVocabulary,
  setItemVocabularyLoader,
} from "./vocabulary.ts";

const ctx: Ctx = { viewerId: null, kind: "system", requestId: "r-1" };

const VOCABULARY: ItemVocabulary = {
  beer_style: ["IPA", "STOUT"],
  coffee_cultivar: ["BOURBON"],
  country: ["ARGENTINA", "BELGIUM", "MEXICO"],
  sake_category: ["JUNMAI"],
  sake_rice_variety: ["YAMADA_NISHIKI"],
  sake_type: ["DRY"],
  spirit_type: ["TEQUILA"],
  tea_category: ["GREEN"],
  wine_style: ["RED", "WHITE"],
  wine_variety: ["MALBEC"],
};

beforeAll(() => setItemVocabularyLoader(async () => VOCABULARY));
afterAll(resetItemVocabulary);

const CONFIG: FixtureConfig = {
  provider: "fixture",
  embeddingModel: "fixture-embedding",
  embeddingDimensions: 8,
  models: { low: "fixture", medium: "fixture", high: "fixture" },
  timeoutMs: 1000,
};

const PHOTO = new Uint8Array([1, 2, 3]);
const loader: ImageLoader = async (_ctx, ids) => ids.map(() => PHOTO);

const STYLE_FIELD = {
  WINE: "style",
  BEER: "style",
  SPIRIT: "spiritType",
  COFFEE: "roastLevel",
} as const;

/** A provider whose scenario file holds `name`; `null` is "never written". */
const scripted = (
  name: string | null,
  answers?: FixtureAnswers,
): { provider: AIProvider; set: (next: string | null) => void } => {
  let raw = name === null ? null : JSON.stringify({ scenario: name, at: 1 });
  const provider = createFixtureProvider(CONFIG, {
    ...(answers === undefined ? {} : { answers }),
    scenario: () => raw,
  });
  return {
    provider,
    set: (next) => {
      raw =
        next === null
          ? null
          : JSON.stringify({ scenario: next, at: Math.random() });
    },
  };
};

const readLabel = (provider: AIProvider, itemType = "WINE") =>
  providerItemDefaults(() => provider, loader)(ctx, {
    itemType,
    frontLabelImageId: "front",
    backLabelImageId: null,
    barcode: null,
    barcodeType: null,
  } as Parameters<ReturnType<typeof providerItemDefaults>>[1]);

describe("fixture provider · selection", () => {
  it("is chosen only by AI_PROVIDER=fixture, and unset still means no provider", () => {
    expect(readAIProviderConfig({ AI_PROVIDER: "fixture" }).provider).toBe(
      "fixture",
    );
    expect(() => readAIProviderConfig({})).toThrow(ConflictError);
    resetAIProviderCache();
    expect(createAIProvider({ env: { AI_PROVIDER: "fixture" } }).name).toBe(
      "fixture",
    );
    resetAIProviderCache();
  });

  it("refuses to load under NODE_ENV=production", () => {
    const env: Env = { AI_PROVIDER: "fixture", NODE_ENV: "production" };
    expect(() => readAIProviderConfig(env)).toThrow(ValidationError);
    expect(() => readAIProviderConfig(env)).toThrow(/NODE_ENV=production/);
    resetAIProviderCache();
    expect(() => createAIProvider({ env })).toThrow(ValidationError);
  });

  it("refuses to load under the production compose file", () => {
    // The prod overlay's actors block pins NODE_ENV, so whatever infra/.env
    // says about AI_PROVIDER, fixture there stops the boot.
    const compose = readFileSync(
      new URL("../../../../../infra/docker-compose.prod.yml", import.meta.url),
      "utf8",
    );
    const actors = /\n {2}actors:\n([\s\S]*?)\n {2}[a-z][\w-]*:\n/.exec(
      compose,
    )?.[1];
    expect(actors).toBeDefined();
    const pinned = /^ {6}NODE_ENV: (\S+)$/m.exec(actors ?? "")?.[1];
    expect(pinned).toBe("production");
    expect(() =>
      readAIProviderConfig({
        AI_PROVIDER: "fixture",
        NODE_ENV: pinned ?? "",
      }),
    ).toThrow(ValidationError);
  });
});

describe("fixture provider · seams", () => {
  it("recognises every seam's schema, and nothing else", () => {
    const seen: Record<FixtureSeam, unknown> = {
      label: itemDefaultsSchema("WINE", VOCABULARY),
      suggestions: itemSuggestionsSchema("WINE", VOCABULARY, ["name"] as never),
      menu: MENU_EXTRACTION_SCHEMA,
      menuMatch: menuMatchSchema(["a", "b"]),
      placeReview: PLACE_REVIEW_SCHEMA,
      flavourTags: FLAVOUR_TAGS_SCHEMA,
      insights: INSIGHTS_SCHEMA,
      recipe: RECIPE_PHOTO_SCHEMA,
    };
    for (const seam of FIXTURE_SEAMS) {
      expect(seamOf(seen[seam] as never), seam).toBe(seam);
    }
    expect(seamOf(undefined)).toBeNull();
    expect(seamOf({ type: "object", properties: { x: {} } } as never)).toBe(
      null,
    );
  });

  it("sure: a wine the catalog holds, read as that wine", async () => {
    const result = await readLabel(scripted("sure").provider);
    expect(result.defaults.name).toBe("Norton Reserva Malbec");
    expect(result.detectedItemType).toBe("WINE");
    expect(result.confidence).toBeGreaterThan(0.9);
  });

  it("needs-you: a tequila asked as a wine names SPIRIT, then reads as the tequila", async () => {
    const { provider } = scripted("needs-you");
    const first = await readLabel(provider, "WINE");
    expect(first.detectedItemType).toBe("SPIRIT");
    expect(first.defaults).toEqual({});
    const again = await readLabel(provider, "SPIRIT");
    expect(again.defaults.name).toBe("Los Arcos Tequila");
  });

  it("ask-kind: words read, no kind", async () => {
    const result = await readLabel(scripted("ask-kind").provider);
    expect(result.detectedItemType).toBeNull();
    expect(result.defaults.name).toBe("House Reserve");
  });

  it("bad-photo: NOTHING_READ", async () => {
    await expect(
      readLabel(scripted("bad-photo").provider),
    ).rejects.toMatchObject({ reason: "NOTHING_READ" });
  });

  it("an unknown scenario, or none, reads nothing — never an item", async () => {
    for (const name of ["no-such-scenario", null]) {
      await expect(readLabel(scripted(name).provider)).rejects.toMatchObject({
        reason: "NOTHING_READ",
      });
    }
  });

  it("queue: successive photos take successive reads; a kind redirect does not advance", async () => {
    const { provider, set } = scripted("queue");
    const names: unknown[] = [];
    for (let i = 0; i < 4; i++) {
      const first = await readLabel(provider, "WINE");
      if (
        first.detectedItemType !== null &&
        first.detectedItemType !== "WINE"
      ) {
        const again = await readLabel(provider, first.detectedItemType);
        names.push(again.defaults.name);
      } else {
        names.push(first.defaults.name);
      }
    }
    expect(names).toEqual([
      "Norton Reserva Malbec",
      "Los Arcos Tequila",
      "Norton Reserva Malbec",
      "House Reserve",
    ]);
    // Writing the scenario again starts the list over.
    set("queue");
    expect((await readLabel(provider)).defaults.name).toBe(
      "Norton Reserva Malbec",
    );
  });

  it.each([
    [
      "haul",
      [
        ["COFFEE", "Gold Emblem French Vanilla"],
        ["SPIRIT", "Ron Zacapa Centenario XO"],
        ["WINE", "Norton Reserva Malbec"],
        ["BEER", "ÆRØ India Pale Ale"],
      ],
    ],
    [
      "bar-haul",
      [
        ["SPIRIT", "Ron Zacapa Centenario XO"],
        ["BEER", "Boon Oude Geuze Mariage Parfait"],
        ["BEER", "Rothaus Hefe Weizen Zäpfle"],
        ["BEER", "ÆRØ India Pale Ale"],
      ],
    ],
    [
      "bar-two",
      [
        ["SPIRIT", "Ron Zacapa Centenario XO"],
        ["WINE", "Norton Reserva Malbec"],
      ],
    ],
    [
      "home-haul",
      [
        ["SPIRIT", "Ron Zacapa Centenario XO"],
        ["BEER", "Boon Oude Geuze Mariage Parfait"],
        ["WINE", "Norton Reserva Malbec"],
      ],
    ],
    ["sure-beer", [["BEER", "ÆRØ India Pale Ale"]]],
    ["sure-weizen", [["BEER", "Rothaus Hefe Weizen Zäpfle"]]],
  ] as const)(
    "%s: each photo reads as the board's next drink, sure of its name",
    async (name, drinks) => {
      // The words of the real vocabularies these labels use.
      setItemVocabularyLoader(async () => ({
        ...VOCABULARY,
        beer_style: ["GEUZE", "HEFEWEIZEN", "INDIA_PALE_ALE"],
        country: [
          "ARGENTINA",
          "BELGIUM",
          "DENMARK",
          "GERMANY",
          "GUATEMALA",
          "UNITED_STATES",
        ],
        spirit_type: ["RUM"],
      }));
      try {
        const { provider } = scripted(name);
        for (const [type, drink] of drinks) {
          const { defaults } = await readLabel(provider, type);
          expect(defaults).toMatchObject({
            name: drink,
            fieldConfidence: { name: "sure", brandName: "sure" },
            [type.toLowerCase()]: {
              [STYLE_FIELD[type]]: expect.any(String),
            },
          });
        }
      } finally {
        setItemVocabularyLoader(async () => VOCABULARY);
      }
    },
  );

  it("queue: every vote read of one photo gets the same answer, so the vote is unanimous", async () => {
    const { provider } = scripted("queue");
    const contents: string[] = [];
    const recording: AIProvider = {
      ...provider,
      generateContent: async (request, quality) => {
        const response = await provider.generateContent(request, quality);
        contents.push(response.content);
        return response;
      },
    };
    const first = await readLabel(recording);
    expect(contents).toHaveLength(LABEL_READS);
    expect(new Set(contents).size).toBe(1);
    expect(first.defaults.name).toBe("Norton Reserva Malbec");
    expect(first.defaults.fieldConfidence).toEqual({
      name: "sure",
      brandName: "sure",
    });
    // The next photo is the next answer, not the second vote read's.
    contents.length = 0;
    const second = await readLabel(recording);
    expect(new Set(contents).size).toBe(1);
    expect(second.detectedItemType).toBe("SPIRIT");
  });

  it("an image's hash outranks the scenario", async () => {
    const hash = createHash("sha256").update(PHOTO).digest("hex");
    const answers: FixtureAnswers = {
      ...FIXTURE_ANSWERS,
      images: { [hash]: "sure" },
    };
    const result = await readLabel(scripted("bad-photo", answers).provider);
    expect(result.defaults.name).toBe("Norton Reserva Malbec");
  });

  it("menu: an unknown key is no menu; the menu scenario reads its lines", async () => {
    const request = {
      menuScanId: "s",
      originalImageId: "orig",
      processedImageId: null,
      placeId: null,
    } as Parameters<ReturnType<typeof providerMenuExtraction>>[1];
    const none = await providerMenuExtraction(
      () => scripted(null).provider,
      loader,
    )(ctx, request);
    expect(none.noMenuDetected).toBe(true);
    expect(none.lines).toHaveLength(0);

    const read = await providerMenuExtraction(
      () => scripted("menu").provider,
      loader,
    )(ctx, request);
    expect(read.lines.map((l) => l.name)).toContain("Norton Reserva Malbec");
  });

  it("menu match: $first takes the first offered key; unknown is no match", async () => {
    const offered = scripted("menu").provider;
    const raw = await offered.generateContent({
      prompt: "",
      schema: menuMatchSchema(["k1", "k2"]),
    });
    expect(JSON.parse(raw.content).acceptedKey).toBe("k1");
    const unknown = await scripted(null).provider.generateContent({
      prompt: "",
      schema: menuMatchSchema(["k1"]),
    });
    expect(JSON.parse(unknown.content).acceptedKey).toBe("none");
    expect(typeof providerMenuMatchVerifier).toBe("function");
  });

  it("flavour tags: an unknown key abstains", async () => {
    const answer = await providerFlavourTags(() => scripted(null).provider)(
      ctx,
      { note: "dark cherries and smoke", itemType: "WINE" } as never,
    );
    expect(answer).toEqual({ abstained: true, tags: [] });
  });

  it("place review and insights have no abstention: an unknown key fails", async () => {
    const { provider } = scripted(null);
    for (const schema of [PLACE_REVIEW_SCHEMA, INSIGHTS_SCHEMA]) {
      await expect(
        provider.generateContent({ prompt: "", schema }),
      ).rejects.toThrow(ConflictError);
    }
    await expect(
      provider.generateContent({ prompt: "", schema: undefined }),
    ).rejects.toThrow(ConflictError);
  });

  it("embeddings: a seeded hash answers a unit vector every run; anything else fails", async () => {
    const hash = createHash("sha256").update("hello").digest("hex");
    const answers: FixtureAnswers = {
      ...FIXTURE_ANSWERS,
      embeddings: { [hash]: "seed-1" },
    };
    const { provider } = scripted(null, answers);
    const a = await provider.generateEmbeddings({
      content: "hello",
      type: "text",
    });
    const b = await provider.generateEmbeddings({
      content: "hello",
      type: "text",
    });
    expect(a.embeddings).toHaveLength(8);
    expect(a.embeddings).toEqual(b.embeddings);
    expect(Math.hypot(...a.embeddings)).toBeCloseTo(1, 6);
    await expect(
      provider.generateEmbeddings({ content: "other", type: "text" }),
    ).rejects.toThrow(ConflictError);
  });

  it("every checked-in scenario names only known seams", () => {
    for (const [name, scenario] of Object.entries(FIXTURE_ANSWERS.scenarios)) {
      for (const key of Object.keys(scenario)) {
        if (key === "note") continue;
        if (key === "decisions") {
          for (const seam of Object.keys(scenario.decisions ?? {})) {
            expect(DECISION_SEAM_NAMES as readonly string[], name).toContain(
              seam,
            );
          }
          continue;
        }
        expect(FIXTURE_SEAMS as readonly string[], name).toContain(key);
      }
    }
  });
});
