/**
 * `ItemSearchActor` — C1 (§2.3).
 *
 * Three of C1's five acceptance criteria are proved here:
 *
 *  - **ranking order is asserted, not just row counts** — the item vector
 *    search places three items at *known* cosine distances (0, 0.293, 1) and
 *    asserts the exact sequence, plus the distances themselves;
 *  - **one activation, one query, many pages** — two differently-paged calls
 *    return the same result set and `searchRuns` stays at 1;
 *  - **the viewer is not in this actor's key**, so owner, friend and stranger
 *    get identical rows (§1.6's catalog case) while an anonymous caller is
 *    refused.
 */
import type { Ctx, ItemSearchInput } from "@cellar-assistant/contracts";
import {
  BudgetExceededError,
  ConflictError,
  ForbiddenError,
  itemSearchActorId,
  ValidationError,
} from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { DbOrTx } from "../lib/db.ts";
import type { EmbedQuery } from "../lib/embedding-client.ts";
import { hnswScans, steerToIndexScans } from "../lib/hnsw-testing.ts";
import {
  blendedVector,
  seedBeer,
  seedFriendship,
  seedItemVector,
  seedWine,
  unitVector,
} from "../lib/search-testing.ts";
import {
  closeTestDb,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "../lib/testing.ts";
import {
  embeddingUnavailable,
  ItemSearchActor,
  LEXICAL_THRESHOLD,
} from "./item-search-actor.ts";

const { skip } = await resolveTestDatabase();

const userCtx = (viewerId: string, requestId = "r"): Ctx => ({
  viewerId,
  kind: "user",
  requestId,
});

const newActor = (
  input: ItemSearchInput,
  db: DbOrTx,
  viewerId: string | null,
  embed: EmbedQuery = async () => unitVector(0),
): ItemSearchActor =>
  new ItemSearchActor(
    new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" }),
    new ActorId(itemSearchActorId(input, viewerId)),
    db,
    embed,
  );

/**
 * `hits[0]!.score` reads better but trips biome's `noNonNullAssertion`,
 * and the repo's style forbids `!`. This fails the test with a useful
 * message instead of a `TypeError` when the row is not there.
 */
const at = <T>(rows: readonly T[], index: number): T => {
  const row = rows[index];
  if (row === undefined) {
    throw new Error(
      `expected a result at index ${index}, got ${rows.length} rows`,
    );
  }
  return row;
};

describe.skipIf(skip)("ItemSearchActor (§2.3)", () => {
  afterAll(closeTestDb);

  /* ------------------------------------------------------------------ */
  /* Ranking                                                             */
  /* ------------------------------------------------------------------ */

  describe("ranking order (C1 acceptance)", () => {
    it("orders by cosine distance, with the exact distances the vectors imply", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        // Axis 0 is the query. `blendedVector(0, 1, 1/3)` sits 30° off it, so
        // its cosine distance is 1 - cos(30°) ≈ 0.13397; axis 1 is orthogonal,
        // distance exactly 1. Three known, strictly increasing distances.
        const exact = await seedWine(db, owner, "Exact");
        const near = await seedWine(db, owner, "Near");
        const far = await seedWine(db, owner, "Far");
        await seedItemVector(db, exact, unitVector(0));
        await seedItemVector(db, near, blendedVector(0, 1, 1 / 3));
        await seedItemVector(db, far, unitVector(1));

        const input: ItemSearchInput = { text: "pinot noir" };
        const actor = newActor(input, db, owner);
        const hits = await actor.all(userCtx(owner), input);

        expect(hits.map((hit) => hit.name)).toEqual(["Exact", "Near", "Far"]);
        expect(hits[0]?.distance).toBeCloseTo(0, 3);
        expect(hits[1]?.distance).toBeCloseTo(1 - Math.cos(Math.PI / 6), 3);
        expect(hits[2]?.distance).toBeCloseTo(1, 3);
        // Strictly increasing — the property a ranking claim actually needs.
        const distanceAt = (index: number) => at(hits, index).distance ?? 2;
        expect(distanceAt(0)).toBeLessThan(distanceAt(1));
        expect(distanceAt(1)).toBeLessThan(distanceAt(2));
      });
    });

    it("breaks a distance tie by name, so paging by offset is stable", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        // Identical vectors: distance ties exactly. Without the name tie-break
        // the two rows could swap between turns and an offset cursor would
        // skip or repeat one. (`now()` is constant inside `withTestDb`, so
        // `created_at` cannot be the tie-break either — B1's harness note.)
        for (const name of ["Beta", "Alpha", "Gamma"]) {
          const wine = await seedWine(db, owner, name);
          await seedItemVector(db, wine, unitVector(0));
        }
        const input: ItemSearchInput = { text: "anything" };
        const actor = newActor(input, db, owner);
        expect(
          (await actor.all(userCtx(owner), input)).map((hit) => hit.name),
        ).toEqual(["Alpha", "Beta", "Gamma"]);
      });
    });

    it("drops rows beyond maxDistance", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const near = await seedWine(db, owner, "Near");
        const far = await seedWine(db, owner, "Far");
        await seedItemVector(db, near, unitVector(0));
        await seedItemVector(db, far, unitVector(1));

        const input: ItemSearchInput = { text: "q", maxDistance: 0.5 };
        const actor = newActor(input, db, owner);
        expect(
          (await actor.all(userCtx(owner), input)).map((hit) => hit.name),
        ).toEqual(["Near"]);
      });
    });

    it("filters by item type across the six tables", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const wine = await seedWine(db, owner, "A Wine");
        const beer = await seedBeer(db, owner, "A Beer");
        await seedItemVector(db, wine, unitVector(0));
        await seedItemVector(db, beer, unitVector(0));

        const all: ItemSearchInput = { text: "q" };
        expect(
          (await newActor(all, db, owner).all(userCtx(owner), all)).map(
            (hit) => hit.type,
          ),
        ).toEqual(["BEER", "WINE"]);

        const beersOnly: ItemSearchInput = { text: "q", itemTypes: ["BEER"] };
        const hits = await newActor(beersOnly, db, owner).all(
          userCtx(owner),
          beersOnly,
        );
        expect(hits).toEqual([
          {
            type: "BEER",
            id: beer.id,
            name: "A Beer",
            distance: 0,
            // A text search: the name did not match "q", so the vector alone
            // found it — and still reports how well its name matched (N08).
            lexicalSimilarity: 0,
          },
        ]);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* N08: the lexical arm, fused by rank                                 */
  /* ------------------------------------------------------------------ */

  describe("hybrid retrieval (N08)", () => {
    /**
     * The failure it exists for: the embedding puts some other bottle
     * nearest, and the one whose name was typed second. Agreement between the
     * two rankings puts the named one first.
     */
    it("ranks the item whose name matches above a nearer vector that does not", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const elder = await seedBeer(db, owner, "Pliny the Elder");
        const nearer = await seedBeer(db, owner, "Some Other IPA");
        await seedItemVector(db, nearer, unitVector(0));
        await seedItemVector(db, elder, blendedVector(0, 1, 1 / 3));

        const input: ItemSearchInput = { text: "pliny the elder" };
        const hits = await newActor(input, db, owner).all(
          userCtx(owner),
          input,
        );
        expect(hits.map((hit) => hit.name)).toEqual([
          "Pliny the Elder",
          "Some Other IPA",
        ]);
        // Each hit still reports its own vector distance and how well its
        // name matched; only the named one matched above the threshold.
        expect(at(hits, 0).distance).toBeCloseTo(1 - Math.cos(Math.PI / 6), 3);
        expect(at(hits, 0).lexicalSimilarity).toBe(1);
        expect(at(hits, 1).distance).toBeCloseTo(0, 3);
        expect(at(hits, 1).lexicalSimilarity).toBeLessThan(LEXICAL_THRESHOLD);
        expect(hits[0]?.id).toBe(elder.id);
      });
    });

    it("finds a misspelt name the vector cutoff dropped, with its real distance", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const laphroaig = await seedWine(db, owner, "Laphroaig 10 Year Old");
        await seedItemVector(db, laphroaig, unitVector(1));
        const input: ItemSearchInput = { text: "laphroig", maxDistance: 0.5 };
        const hits = await newActor(input, db, owner).all(
          userCtx(owner),
          input,
        );
        // Distance 1 is past the 0.5 cutoff, which bounds the vector arm only.
        expect(hits.map((hit) => hit.id)).toEqual([laphroaig.id]);
        expect(at(hits, 0).distance).toBeCloseTo(1, 3);
        expect(at(hits, 0).lexicalSimilarity).toBeGreaterThan(0.5);
      });
    });

    it("leads with the exact name when a longer name contains it as a word", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const duvel = await seedBeer(db, owner, "Duvel");
        const tripel = await seedBeer(db, owner, "Duvel Tripel Hop Citra");
        // The vector prefers the longer name; both names contain "duvel".
        await seedItemVector(db, tripel, unitVector(0));
        await seedItemVector(db, duvel, blendedVector(0, 1, 1 / 3));
        const input: ItemSearchInput = { text: "duvel" };
        const hits = await newActor(input, db, owner).all(
          userCtx(owner),
          input,
        );
        expect(hits.map((hit) => hit.id)).toEqual([duvel.id, tripel.id]);
      });
    });

    it("respects the type filter in the lexical arm too", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const wine = await seedWine(db, owner, "Pliny Wine");
        const beer = await seedBeer(db, owner, "Pliny Beer");
        await seedItemVector(db, wine, unitVector(1));
        await seedItemVector(db, beer, unitVector(1));
        const input: ItemSearchInput = { text: "pliny", itemTypes: ["BEER"] };
        const hits = await newActor(input, db, owner).all(
          userCtx(owner),
          input,
        );
        expect(hits.map((hit) => hit.id)).toEqual([beer.id]);
      });
    });

    /**
     * The only way a text search reaches an item that was never embedded —
     * on the shared dev database, 70 of 77 teas. It has no distance to
     * report, and it sorts after every hit that has one at the same score.
     */
    it("L12: ignores accents, in the name and in the phrase", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const accented = await seedWine(db, owner, "Château Pétrus");
        const plain = await seedWine(db, owner, "Cotes du Rhone");
        const find = async (text: string) =>
          (await newActor({ text }, db, owner).all(userCtx(owner), { text }))
            .filter((hit) => (hit.lexicalSimilarity ?? 0) >= LEXICAL_THRESHOLD)
            .map((hit) => hit.id);
        expect(await find("chateau petrus")).toEqual([accented.id]);
        expect(await find("Côtes du Rhône")).toEqual([plain.id]);
      });
    });

    it("finds a name match that has no vector yet, with a null distance", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const unembedded = await seedWine(db, owner, "Unembedded Pinot");
        const embedded = await seedWine(db, owner, "Embedded Pinot");
        await seedItemVector(db, embedded, unitVector(1));
        const input: ItemSearchInput = { text: "pinot" };
        const hits = await newActor(input, db, owner).all(
          userCtx(owner),
          input,
        );
        expect(hits.map((hit) => hit.id)).toEqual([embedded.id, unembedded.id]);
        expect(at(hits, 1).distance).toBeNull();
        expect(at(hits, 1).lexicalSimilarity).toBe(1);
      });
    });

    /**
     * The lexical arm lists only its own `limit`, so a name can match the
     * phrase as well as the listed ones and still be left off it. The hit the
     * vector brought in must still say how well its name matched, or
     * `planCandidates` would read "not listed" as "no name match" and let the
     * listed sibling win by name.
     */
    it("scores the name of a vector hit the lexical arm crowded out", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const exact = await seedWine(db, owner, "Caymus Cabernet");
        const longer = await seedWine(db, owner, "Caymus Cabernet Sauvignon");
        const longest = await seedWine(
          db,
          owner,
          "Caymus Cabernet Sauvignon Special Selection 2019",
        );
        await seedItemVector(db, longest, unitVector(0));
        await seedItemVector(db, exact, unitVector(1));
        // `longer` has no vector: the lexical arm's second and last place.
        const input: ItemSearchInput = {
          text: "caymus cabernet",
          limit: 2,
          maxDistance: 1.5,
        };
        const hits = await newActor(input, db, owner).all(
          userCtx(owner),
          input,
        );
        expect(hits.map((hit) => hit.id)).toEqual([exact.id, longest.id]);
        expect(hits.map((hit) => hit.lexicalSimilarity)).toEqual([1, 1]);
        expect(hits.some((hit) => hit.id === longer.id)).toBe(false);
      });
    });

    it("a caller-supplied vector has no phrase, so no lexical arm", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const wine = await seedWine(db, owner, "Vector Only");
        await seedItemVector(db, wine, unitVector(0));
        const input: ItemSearchInput = { vector: unitVector(0) };
        const [hit] = await newActor(input, db, owner).all(
          userCtx(owner),
          input,
        );
        expect(hit).toEqual({
          type: "WINE",
          id: wine.id,
          name: "Vector Only",
          distance: 0,
        });
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* Narrowed search (X12)                                               */
  /* ------------------------------------------------------------------ */

  describe("a narrowed search (X12)", () => {
    /**
     * The query vector is axis 0. The named beer sits on it; the same
     * brewery's other beer 0.012 away (within the gap); its sibling by name
     * far away; an unrelated beer at 0.29 — nearer than the sibling, and
     * exactly the padding a narrowed search drops.
     */
    const seedPliny = async (db: DbOrTx, owner: string) => {
      const elder = await seedBeer(db, owner, "Pliny the Elder");
      const younger = await seedBeer(db, owner, "Pliny the Younger");
      const blindPig = await seedBeer(db, owner, "Blind Pig");
      const unrelated = await seedBeer(db, owner, "Some Other IPA");
      await seedItemVector(db, elder, unitVector(0));
      await seedItemVector(db, blindPig, blendedVector(0, 1, 0.1));
      await seedItemVector(db, unrelated, blendedVector(0, 1, 0.5));
      await seedItemVector(db, younger, blendedVector(0, 1, 0.8));
      return { elder, younger, blindPig, unrelated };
    };

    it("keeps the name matches and the near neighbours, and drops the padding", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const { elder, younger, blindPig, unrelated } = await seedPliny(
          db,
          owner,
        );
        const plain: ItemSearchInput = { text: "pliny the elder" };
        const all = await newActor(plain, db, owner).all(userCtx(owner), plain);
        expect(all.map((hit) => hit.id)).toContain(unrelated.id);

        const input: ItemSearchInput = {
          text: "pliny the elder",
          narrow: true,
        };
        const hits = await newActor(input, db, owner).all(
          userCtx(owner),
          input,
        );
        expect(hits.map((hit) => hit.id).sort()).toEqual(
          [elder.id, younger.id, blindPig.id].sort(),
        );
        expect(at(hits, 0).id).toBe(elder.id);
      });
    });

    it("leaves a descriptive search, which names nothing, as it was", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        await seedPliny(db, owner);
        const plain: ItemSearchInput = { text: "hoppy west coast" };
        const narrowed: ItemSearchInput = { ...plain, narrow: true };
        const a = await newActor(plain, db, owner).all(userCtx(owner), plain);
        const b = await newActor(narrowed, db, owner).all(
          userCtx(owner),
          narrowed,
        );
        expect(b.map((hit) => hit.id)).toEqual(a.map((hit) => hit.id));
        expect(b).toHaveLength(4);
      });
    });

    it("is part of the key only when set", () => {
      const base: ItemSearchInput = { text: "pliny" };
      expect(itemSearchActorId({ ...base, narrow: false }, null)).toBe(
        itemSearchActorId(base, null),
      );
      expect(itemSearchActorId({ ...base, narrow: true }, null)).not.toBe(
        itemSearchActorId(base, null),
      );
    });
  });

  /* ------------------------------------------------------------------ */
  /* No embedding (D25 parity)                                           */
  /* ------------------------------------------------------------------ */

  describe("a phrase that cannot be embedded (D25)", () => {
    const unconfigured: EmbedQuery = async () => {
      throw new ConflictError("no embedding provider", "AI_UNCONFIGURED");
    };

    it("returns name matches, ranked by name, with no distances", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const exact = await seedWine(db, owner, "Duvel");
        const longer = await seedWine(db, owner, "Duvel Tripel Hop Citra");
        await seedWine(db, owner, "Chimay Blue");
        await seedItemVector(db, longer, unitVector(0));
        const input: ItemSearchInput = { text: "duvel" };
        const hits = await newActor(input, db, owner, unconfigured).all(
          userCtx(owner),
          input,
        );
        expect(hits.map((hit) => hit.id)).toEqual([exact.id, longer.id]);
        expect(hits.map((hit) => hit.distance)).toEqual([null, null]);
        expect(at(hits, 0).lexicalSimilarity).toBe(1);
      });
    });

    it("finds a misspelt name and keeps the type filter", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        await seedWine(db, owner, "Guinness Reserve");
        const beer = await seedBeer(db, owner, "Guinness Draught");
        const input: ItemSearchInput = {
          text: "guiness draught",
          itemTypes: ["BEER"],
        };
        const hits = await newActor(input, db, owner, unconfigured).all(
          userCtx(owner),
          input,
        );
        expect(hits.map((hit) => hit.id)).toEqual([beer.id]);
      });
    });

    it("does not hold a name-only answer: the next turn tries the embedding again", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        await seedWine(db, owner, "Pinot Retry");
        let calls = 0;
        const flaky: EmbedQuery = async () => {
          calls += 1;
          if (calls === 1)
            throw new ConflictError("ollama could not be reached");
          return unitVector(0);
        };
        const input: ItemSearchInput = { text: "pinot retry" };
        const actor = newActor(input, db, owner, flaky);
        await actor.all(userCtx(owner), input);
        await actor.all(userCtx(owner), input);
        expect(calls).toBe(2);
        expect(actor.searchRuns).toBe(2);
        // …and once it embeds, that answer is held as usual.
        await actor.all(userCtx(owner), input);
        expect(actor.searchRuns).toBe(2);
      });
    });

    it("still throws a refusal that is about the request", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const input: ItemSearchInput = { text: "anything" };
        const refusing: EmbedQuery = async () => {
          throw new ValidationError("cannot embed that");
        };
        await expect(
          newActor(input, db, owner, refusing).all(userCtx(owner), input),
        ).rejects.toBeInstanceOf(ValidationError);
      });
    });

    it("classifies which failures mean 'no embedding right now'", () => {
      expect(
        embeddingUnavailable(new ConflictError("x", "AI_UNCONFIGURED")),
      ).toBe(true);
      expect(embeddingUnavailable(new ConflictError("provider failed"))).toBe(
        true,
      );
      expect(
        embeddingUnavailable(
          new BudgetExceededError("cap", "SERVICE_BUDGET", null),
        ),
      ).toBe(true);
      expect(embeddingUnavailable(new Error("sidecar timed out"))).toBe(true);
      expect(embeddingUnavailable(new ValidationError("bad"))).toBe(false);
      expect(embeddingUnavailable(new ForbiddenError("no"))).toBe(false);
    });
  });

  /* ------------------------------------------------------------------ */
  /* The HNSW index path                                                 */
  /* ------------------------------------------------------------------ */

  describe("served by item_vectors' HNSW index (../lib/hnsw.ts)", () => {
    const INDEX = "item_vectors_vector_hnsw_idx";

    it("uses the cosine HNSW index once the cheap plans are taken away", async () => {
      await withTestDb(async (db) => {
        const { rows } = await db.execute<{ n: number }>(
          sql`select count(*)::int as n from pg_indexes
              where schemaname = 'public' and indexname = ${INDEX}
                and indexdef like '%halfvec_cosine_ops%'`,
        );
        expect(rows[0]?.n).toBe(1);

        const owner = await seedUser(db);
        const wine = await seedWine(db, owner, "Indexed");
        await seedItemVector(db, wine, unitVector(0));
        await steerToIndexScans(db);

        const before = await hnswScans(db, INDEX);
        const input: ItemSearchInput = { text: "q" };
        const hits = await newActor(input, db, owner).all(
          userCtx(owner),
          input,
        );
        expect(hits.map((hit) => hit.name)).toEqual(["Indexed"]);
        // The old `DISTINCT ON (<six columns>) … ORDER BY <six columns>,
        // distance` shape cannot be served by this index under any setting,
        // so this stays at `before` for it.
        expect(await hnswScans(db, INDEX)).toBeGreaterThan(before);
      });
    });

    it("returns the exact ranked, type-filtered answer through the index", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        // Wines crowd the query's neighbourhood; the one beer is farther
        // than every wine, so a filter applied after the LIMIT would lose it
        // and the iterative scan must keep going to find it.
        for (const [index, name] of ["W1", "W2", "W3", "W4"].entries()) {
          const wine = await seedWine(db, owner, name);
          await seedItemVector(db, wine, blendedVector(0, 1, index / 20));
        }
        const exact = await seedWine(db, owner, "Exact");
        const near = await seedWine(db, owner, "Near");
        const far = await seedWine(db, owner, "Far");
        await seedItemVector(db, exact, unitVector(0));
        await seedItemVector(db, near, blendedVector(0, 1, 1 / 3));
        await seedItemVector(db, far, unitVector(1));
        const beer = await seedBeer(db, owner, "Lone Beer");
        await seedItemVector(db, beer, blendedVector(0, 1, 1 / 2));
        await steerToIndexScans(db);

        const all: ItemSearchInput = { text: "q" };
        expect(
          (await newActor(all, db, owner).all(userCtx(owner), all)).map(
            (hit) => hit.name,
          ),
        ).toEqual([
          "Exact",
          "W1",
          "W2",
          "W3",
          "W4",
          "Near",
          "Lone Beer",
          "Far",
        ]);

        const beers: ItemSearchInput = { text: "q", itemTypes: ["BEER"] };
        const hits = await newActor(beers, db, owner).all(
          userCtx(owner),
          beers,
        );
        expect(hits.map((hit) => hit.name)).toEqual(["Lone Beer"]);
        expect(at(hits, 0).distance).toBeCloseTo(1 - Math.cos(Math.PI / 4), 3);

        const capped: ItemSearchInput = { text: "q", limit: 2 };
        expect(
          (await newActor(capped, db, owner).all(userCtx(owner), capped)).map(
            (hit) => hit.name,
          ),
        ).toEqual(["Exact", "W1"]);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* §1.5 keying and caching                                             */
  /* ------------------------------------------------------------------ */

  describe("one activation runs the query once and pages it (§1.5)", () => {
    it("returns the same set for two different pagination requests, querying once", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        for (const [index, name] of ["A", "B", "C", "D", "E"].entries()) {
          const wine = await seedWine(db, owner, name);
          await seedItemVector(db, wine, blendedVector(0, 1, index / 10));
        }

        const input: ItemSearchInput = { text: "pinot noir" };
        const embed = vi.fn<EmbedQuery>(async () => unitVector(0));
        const actor = newActor(input, db, owner, embed);
        const ctx = userCtx(owner);

        const first = await actor.results(ctx, input, {
          first: 2,
          after: null,
        });
        const second = await actor.results(ctx, input, {
          first: 2,
          after: first.entries.at(-1)?.cursor ?? null,
        });
        const third = await actor.results(ctx, input, {
          first: 5,
          after: null,
        });

        expect(first.entries.map((e) => e.node.name)).toEqual(["A", "B"]);
        expect(second.entries.map((e) => e.node.name)).toEqual(["C", "D"]);
        // The 5-at-once page is the concatenation of the paged reads: one
        // result set, sliced three ways.
        expect(third.entries.map((e) => e.node.name)).toEqual([
          "A",
          "B",
          "C",
          "D",
          "E",
        ]);
        expect(actor.searchRuns).toBe(1);
        expect(embed).toHaveBeenCalledTimes(1);
      });
    });

    it("refuses an input that does not hash to its own id", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const actor = newActor({ text: "pinot noir" }, db, owner);
        await expect(
          actor.all(userCtx(owner), { text: "chardonnay" }),
        ).rejects.toThrow(ValidationError);
        expect(actor.searchRuns).toBe(0);
      });
    });

    it("is addressed identically for two viewers — the key has no viewer", async () => {
      await withTestDb(async (db) => {
        const a = await seedUser(db);
        const b = await seedUser(db);
        const input: ItemSearchInput = { text: "pinot noir" };
        expect(itemSearchActorId(input, a)).toBe(itemSearchActorId(input, b));
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* §1.6 three viewers                                                  */
  /* ------------------------------------------------------------------ */

  describe("owner / friend / stranger (§1.6 catalog case)", () => {
    it("returns identical rows to all three, and refuses an anonymous caller", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const friend = await seedUser(db);
        const stranger = await seedUser(db);
        await seedFriendship(db, owner, friend);
        const wine = await seedWine(db, owner, "Shared Catalog Wine");
        await seedItemVector(db, wine, unitVector(0));

        const input: ItemSearchInput = { text: "q" };
        const seen = [];
        for (const viewer of [owner, friend, stranger]) {
          const actor = newActor(input, db, viewer);
          seen.push(await actor.all(userCtx(viewer), input));
        }
        expect(seen[0]).toEqual(seen[1]);
        expect(seen[1]).toEqual(seen[2]);
        expect(seen[0]?.[0]?.name).toBe("Shared Catalog Wine");

        const anonymous = newActor(input, db, null);
        await expect(
          anonymous.all(
            { viewerId: null, kind: "user", requestId: "r" },
            input,
          ),
        ).rejects.toThrow(ForbiddenError);
      });
    });

    it("refuses an anonymous caller on a *warm* activation (regression)", async () => {
      // Found on the compose stack, not in a unit test: with the visibility
      // check inside `runSearch`, the first call authorised and cached and
      // every later call was served from the cache with no check at all — an
      // anonymous request got a full result set back. `SearchActorBase` now
      // runs `authorize` before the cache, on every turn.
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const wine = await seedWine(db, owner, "Warm Cache Wine");
        await seedItemVector(db, wine, unitVector(0));

        const input: ItemSearchInput = { text: "q" };
        // The key has no viewer, so the owner and an anonymous caller address
        // *the same activation* — which is exactly the dangerous case.
        const actor = newActor(input, db, null);
        expect(await actor.all(userCtx(owner), input)).toHaveLength(1);
        expect(actor.searchRuns).toBe(1);

        await expect(
          actor.all({ viewerId: null, kind: "user", requestId: "r" }, input),
        ).rejects.toThrow(ForbiddenError);
        // …and the warm result set is still there for the caller who may see it.
        expect(await actor.all(userCtx(owner), input)).toHaveLength(1);
        expect(actor.searchRuns).toBe(1);
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* Input shape                                                         */
  /* ------------------------------------------------------------------ */

  describe("text or vector, never both", () => {
    it("takes a caller-supplied vector without embedding (the image path)", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const wine = await seedWine(db, owner, "By Image");
        await seedItemVector(db, wine, unitVector(3));

        const input: ItemSearchInput = { vector: unitVector(3) };
        const embed = vi.fn<EmbedQuery>(async () => unitVector(0));
        const actor = newActor(input, db, owner, embed);
        const hits = await actor.all(userCtx(owner), input);

        expect(hits.map((h) => h.name)).toEqual(["By Image"]);
        expect(embed).not.toHaveBeenCalled();
      });
    });

    it("refuses neither, and refuses both", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        for (const input of [
          {} as ItemSearchInput,
          { text: "q", vector: unitVector(0) } as ItemSearchInput,
        ]) {
          const actor = newActor(input, db, owner);
          await expect(actor.all(userCtx(owner), input)).rejects.toThrow(
            ValidationError,
          );
        }
      });
    });
  });

  /* ------------------------------------------------------------------ */
  /* Section totals (MC-search, L3)                                      */
  /* ------------------------------------------------------------------ */

  describe("section totals: a semantic section is capped, never a limit shown as a total", () => {
    const seedThree = async (db: DbOrTx, owner: string) => {
      for (const name of ["Alpha", "Beta", "Gamma"]) {
        const wine = await seedWine(db, owner, name);
        await seedItemVector(db, wine, unitVector(0));
      }
    };

    it("is the full count when every match fits under the cap", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        await seedThree(db, owner);
        const input: ItemSearchInput = { text: "anything", limit: 3 };
        const page = await newActor(input, db, owner).results(
          userCtx(owner),
          input,
          { first: 1, after: null },
        );
        expect(page.entries).toHaveLength(1);
        expect(page.totalCount).toBe(3);
        expect(page.totalIsLowerBound).toBe(false);
      });
    });

    it("is the cap, as a lower bound, when there are more matches than it", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        await seedThree(db, owner);
        for (const narrow of [false, true]) {
          const input: ItemSearchInput = {
            text: "anything",
            limit: 2,
            ...(narrow ? { narrow } : {}),
          };
          const actor = newActor(input, db, owner);
          const page = await actor.results(userCtx(owner), input, {
            first: 10,
            after: null,
          });
          // The row read past the cap proves "more" and is never served.
          expect(page.entries.map((e) => e.node.name)).toEqual([
            "Alpha",
            "Beta",
          ]);
          expect(await actor.all(userCtx(owner), input)).toHaveLength(2);
          expect(page.totalCount).toBe(2);
          expect(page.totalIsLowerBound).toBe(true);
        }
      });
    });
  });
});
