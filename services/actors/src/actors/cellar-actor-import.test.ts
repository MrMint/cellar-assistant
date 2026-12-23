/**
 * J-44 (MC-import): `CellarActor.importMatches` and `importItems` against the
 * test database. The write paths' refusals — a stranger, a cellar the caller
 * may see but not add to, over 500 rows, a bad row, a replay — each assert
 * that nothing was written, not only that the call threw.
 */
import { randomUUID } from "node:crypto";
import {
  type Ctx,
  IMPORT_BOTTLES_MAX,
  IMPORT_ROWS_MAX,
  type ImportCellarItemsInput,
  type ImportCellarItemsResultDto,
  type ImportWriteRow,
  onboardingCandidatesOf,
  type PermissionType,
  toFinishReasonOf,
  userCtx,
} from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import { afterAll, describe, expect, it } from "vitest";
import { importCellarItemId, importDraftId } from "../lib/cellar-import.ts";
import type { DbOrTx } from "../lib/db.ts";
import {
  activate,
  closeTestDb,
  createActor,
  refusalOf,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "../lib/testing.ts";
import { CellarActor } from "./cellar-actor.ts";
import { DraftsCollectionActor } from "./drafts-collection-actor.ts";
import { ItemOnboardingActor } from "./item-onboarding-actor.ts";

const newCellarActor = (id: string, db: DbOrTx): CellarActor =>
  new CellarActor(
    new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" }),
    new ActorId(id),
    db,
    async () => {
      throw new Error("no embedder: import matching makes no model call");
    },
  );

const seedCellar = async (
  db: DbOrTx,
  createdById: string,
  options: { privacy?: PermissionType; coOwnerIds?: readonly string[] } = {},
): Promise<string> => {
  const id = randomUUID();
  await db.execute(sql`
    insert into public.cellars (id, name, created_by_id, privacy)
    values (${id}::uuid, 'Import cellar', ${createdById}::uuid,
            ${options.privacy ?? "PRIVATE"}::permission_type)
  `);
  for (const userId of options.coOwnerIds ?? []) {
    await db.execute(sql`
      insert into public.cellar_owners (cellar_id, user_id)
      values (${id}::uuid, ${userId}::uuid)
    `);
  }
  return id;
};

/** A wine with a dated vintage (wines need an onboarding and a style). */
const seedWine = async (
  db: DbOrTx,
  createdById: string,
  name: string,
  vintage: string | null,
): Promise<string> => {
  await db.execute(
    sql`insert into public.wine_style (value) values ('RED') on conflict do nothing`,
  );
  const onboardingId = randomUUID();
  await db.execute(sql`
    insert into public.item_onboardings (id, user_id, item_type)
    values (${onboardingId}::uuid, ${createdById}::uuid, 'WINE')
  `);
  const id = randomUUID();
  await db.execute(sql`
    insert into public.wines (id, name, created_by_id, vintage, style, item_onboarding_id)
    values (${id}::uuid, ${name}, ${createdById}::uuid, ${vintage}::date, 'RED',
            ${onboardingId}::uuid)
  `);
  return id;
};

const seedBeer = async (
  db: DbOrTx,
  createdById: string,
  name: string,
): Promise<string> => {
  const onboardingId = randomUUID();
  await db.execute(sql`
    insert into public.item_onboardings (id, user_id, item_type)
    values (${onboardingId}::uuid, ${createdById}::uuid, 'BEER')
  `);
  const id = randomUUID();
  await db.execute(sql`
    insert into public.beers (id, name, created_by_id, item_onboarding_id)
    values (${id}::uuid, ${name}, ${createdById}::uuid, ${onboardingId}::uuid)
  `);
  return id;
};

/** What an import can have written: bottles in the cellar, import drafts anywhere. */
const written = async (
  db: DbOrTx,
  cellarId: string,
): Promise<{ bottles: number; drafts: number }> => {
  const { rows } = await db.execute<{ bottles: number; drafts: number }>(sql`
    select
      (select count(*)::int from public.cellar_items
        where cellar_id = ${cellarId}::uuid) as bottles,
      (select count(*)::int from public.item_onboardings
        where source = 'import') as drafts
  `);
  return rows[0] ?? { bottles: -1, drafts: -1 };
};

const { skip } = await resolveTestDatabase();

describe.skipIf(skip)("CellarActor import (J-44, MC-import)", () => {
  afterAll(closeTestDb);

  describe("importMatches", () => {
    it("is MATCH on one exact name and vintage, CHECK on look-alikes, NEW on none", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const w2019 = await seedWine(
          db,
          owner,
          "Quillmarsh Ridge Syrah",
          "2019-01-01",
        );
        const w2020 = await seedWine(
          db,
          owner,
          "Quillmarsh Ridge Syrah",
          "2020-01-01",
        );
        await seedWine(
          db,
          owner,
          "Quillmarsh Ridge Syrah Reserve",
          "2020-01-01",
        );
        const beer = await seedBeer(db, owner, "Thornwick Hollow Porter");
        const actor = await activate(newCellarActor(cellarId, db));

        const matches = await actor.importMatches(userCtx(owner, "m"), [
          {
            rowIndex: 0,
            name: "quillmarsh  ridge syrah",
            itemType: "WINE",
            vintage: 2020,
          },
          { rowIndex: 1, name: "Quillmarsh Ridge Syrah", itemType: "WINE" },
          { rowIndex: 2, name: "Thornwick Hollow Porter" },
          { rowIndex: 3, name: "Zzyzx Unheard Of Bottling" },
          {
            rowIndex: 4,
            name: "Quillmarsh Ridge Syrah",
            itemType: "WINE",
            vintage: 2011,
          },
          { rowIndex: 5, name: "   " },
        ]);

        expect(matches.map((m) => [m.rowIndex, m.status])).toEqual([
          [0, "MATCH"],
          [1, "CHECK"],
          [2, "MATCH"],
          [3, "NEW"],
          [4, "NEW"],
          [5, "NEW"],
        ]);
        const [vintaged, unsure, porter] = matches;
        expect(vintaged?.candidates[0]).toMatchObject({
          itemId: w2020,
          itemType: "WINE",
          vintage: 2020,
        });
        expect(vintaged?.candidates.map((c) => c.itemId)).not.toContain(w2019);
        expect(unsure?.candidates.length).toBeLessThanOrEqual(3);
        expect(unsure?.candidates.map((c) => c.itemId)).toEqual(
          expect.arrayContaining([w2019, w2020]),
        );
        expect(porter?.candidates[0]).toMatchObject({
          itemId: beer,
          itemType: "BEER",
          vintage: null,
        });
        for (const match of matches) {
          for (const c of match.candidates) {
            expect(c.score).toBeGreaterThan(0);
            expect(c.score).toBeLessThanOrEqual(1);
          }
        }
      });
    });

    it("F-1: a row with no vintage is CHECK, never MATCH, against a dated wine", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const dated = await seedWine(
          db,
          owner,
          "Ashcombe Lone Vineyard",
          "2018-01-01",
        );
        const actor = await activate(newCellarActor(cellarId, db));

        const matches = await actor.importMatches(userCtx(owner, "f1"), [
          { rowIndex: 0, name: "Ashcombe Lone Vineyard", itemType: "WINE" },
          { rowIndex: 1, name: "Ashcombe Lone Vineyard" },
          {
            rowIndex: 2,
            name: "Ashcombe Lone Vineyard",
            itemType: "WINE",
            vintage: 2018,
          },
        ]);

        expect(matches.map((m) => [m.rowIndex, m.status])).toEqual([
          [0, "CHECK"],
          [1, "CHECK"],
          [2, "MATCH"],
        ]);
        expect(matches[0]?.candidates[0]?.itemId).toBe(dated);
      });
    });

    it("H-179: a row that says NV is MATCH on the drink with no year, never on a dated one", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        // More years of one name than an ordinary row reads.
        for (let year = 1980; year < 2010; year++) {
          await seedWine(db, owner, "Ashcombe Brut", `${year}-01-01`);
        }
        const nv = await seedWine(db, owner, "Ashcombe Brut", null);
        await seedWine(db, owner, "Dunmere Dated Cuvee", "2015-01-01");
        const beer = await seedBeer(db, owner, "Thornwick Hollow Porter");
        const actor = await activate(newCellarActor(cellarId, db));

        const matches = await actor.importMatches(userCtx(owner, "nv"), [
          { rowIndex: 0, name: "Ashcombe Brut", nonVintage: true },
          { rowIndex: 1, name: "Dunmere Dated Cuvee", nonVintage: true },
          { rowIndex: 2, name: "Thornwick Hollow Porter", nonVintage: true },
          // What an app that never sends it gets: the question, as before.
          { rowIndex: 3, name: "Ashcombe Brut" },
          { rowIndex: 4, name: "Ashcombe Brut", nonVintage: false },
        ]);

        expect(matches.map((m) => m.status)).toEqual([
          "MATCH",
          "NEW",
          "MATCH",
          "CHECK",
          "CHECK",
        ]);
        expect(matches[0]?.candidates.map((c) => c.itemId)).toEqual([nv]);
        expect(matches[2]?.candidates[0]?.itemId).toBe(beer);

        await expect(
          actor.importMatches(userCtx(owner, "both"), [
            {
              rowIndex: 7,
              name: "Ashcombe Brut",
              vintage: 2001,
              nonVintage: true,
            },
          ]),
        ).rejects.toThrow("row 7: a year is a vintage or nonVintage, not both");
      });
    });

    it("R-336: is sure only of the same maker's drink, and says whose each is", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const seedBy = async (maker: string | null, name: string) => {
          const id = await seedWine(db, owner, name, "2019-01-01");
          if (maker !== null) {
            await db.execute(sql`
              with b as (insert into public.brands (name) values (${maker}) returning id)
              insert into public.item_brands (brand_id, wine_id, is_primary)
              select id, ${id}::uuid, true from b`);
          }
          return id;
        };
        const reserva = await seedBy("Quillmarsh Bodega", "Ossuary Reserva");
        const nobody = await seedBy(null, "Wrenfield Unsigned");
        const mine = await seedBy("Thornwick Estate", "Tollgate Malbec");
        await seedBy("Hollow Estate", "Tollgate Malbec");
        const actor = await activate(newCellarActor(cellarId, db));
        const ask = async (name: string, maker?: string | null) => {
          const [match] = await actor.importMatches(userCtx(owner, "m"), [
            {
              rowIndex: 0,
              name,
              itemType: "WINE",
              vintage: 2019,
              ...(maker === undefined ? {} : { maker }),
            },
          ]);
          const [first] = match?.candidates ?? [];
          return [match?.status, first?.itemId, first?.maker];
        };

        expect(await ask("Ossuary Reserva", "quillmarsh  bodega")).toEqual([
          "MATCH",
          reserva,
          "Quillmarsh Bodega",
        ]);
        // R-395: a plainly different maker's drink is no match at all.
        expect(await ask("Ossuary Reserva", "Another House")).toEqual([
          "NEW",
          undefined,
          undefined,
        ]);
        expect((await ask("Ossuary Reserva", ""))[0]).toBe("CHECK");
        expect((await ask("Wrenfield Unsigned", "Another House"))[0]).toBe(
          "CHECK",
        );
        expect(await ask("Wrenfield Unsigned", "")).toEqual([
          "MATCH",
          nobody,
          undefined,
        ]);
        // Two of one name and year: its maker says which.
        expect((await ask("Tollgate Malbec"))[0]).toBe("CHECK");
        expect(await ask("Tollgate Malbec", "Thornwick Estate")).toEqual([
          "MATCH",
          mine,
          "Thornwick Estate",
        ]);
        // A client that sends none is answered as before.
        expect((await ask("Ossuary Reserva"))[0]).toBe("MATCH");
      });
    });

    it("F-4: finds the asked vintage among more same-name vintages than it reads", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const seeded: { id: string; year: number }[] = [];
        for (let year = 1980; year < 2010; year++) {
          seeded.push({
            id: await seedWine(
              db,
              owner,
              "Brackenfold Estate Merlot",
              `${year}-01-01`,
            ),
            year,
          });
        }
        // Equal scores tie-break on the id, so the greatest id reads last.
        const last = [...seeded].sort((a, b) => b.id.localeCompare(a.id))[0];
        const actor = await activate(newCellarActor(cellarId, db));

        const [match] = await actor.importMatches(userCtx(owner, "f4"), [
          {
            rowIndex: 0,
            name: "Brackenfold Estate Merlot",
            itemType: "WINE",
            vintage: last?.year ?? 0,
          },
        ]);

        expect(match?.status).toBe("MATCH");
        expect(match?.candidates[0]).toMatchObject({
          itemId: last?.id,
          vintage: last?.year,
        });
      });
    });

    it("refuses a stranger, a cellar they may only see, and over 500 rows", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const stranger = await seedUser(db);
        const hidden = await seedCellar(db, owner);
        const shown = await seedCellar(db, owner, { privacy: "PUBLIC" });
        const row = [{ rowIndex: 0, name: "Anything" }];

        const hiddenActor = await activate(newCellarActor(hidden, db));
        expect(
          (
            await refusalOf(
              () => hiddenActor.importMatches(userCtx(stranger, "s"), row),
              hidden,
            )
          ).code,
        ).toBe("NOT_FOUND");
        const shownActor = await activate(newCellarActor(shown, db));
        expect(
          (
            await refusalOf(
              () => shownActor.importMatches(userCtx(stranger, "s"), row),
              shown,
            )
          ).code,
        ).toBe("FORBIDDEN");

        const tooMany = Array.from({ length: IMPORT_ROWS_MAX + 1 }, (_, i) => ({
          rowIndex: i,
          name: `Row ${i}`,
        }));
        expect(
          (
            await refusalOf(
              () => hiddenActor.importMatches(userCtx(owner, "o"), tooMany),
              hidden,
            )
          ).code,
        ).toBe("VALIDATION");
      });
    });
  });

  describe("what is already there (VF-5)", () => {
    const NAME = "Quillmarsh Ridge Syrah";

    it("counts a match's unfinished bottles in this cellar only", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const elsewhere = await seedCellar(db, owner);
        const wine = await seedWine(db, owner, NAME, "2020-01-01");
        const beer = await seedBeer(db, owner, "Thornwick Hollow Porter");
        for (const [where, quantity] of [
          [cellarId, 7],
          [elsewhere, 4],
        ] as const) {
          const cellar = await activate(newCellarActor(where, db));
          await cellar.importItems(userCtx(owner, "h"), {
            importId: randomUUID(),
            rows: [
              {
                rowIndex: 0,
                itemId: wine,
                itemType: "WINE",
                name: NAME,
                quantity,
              },
            ],
          });
        }
        await db.execute(sql`
          update public.cellar_items set empty_at = now()
          where id = (select id from public.cellar_items
                      where cellar_id = ${cellarId}::uuid limit 1)
        `);
        const actor = await activate(newCellarActor(cellarId, db));
        const matches = await actor.importMatches(userCtx(owner, "h"), [
          { rowIndex: 0, name: NAME, itemType: "WINE", vintage: 2020 },
          { rowIndex: 1, name: "Thornwick Hollow Porter" },
        ]);
        expect(matches.map((m) => [m.status, m.inCellar])).toEqual([
          ["MATCH", 6],
          ["MATCH", 0],
        ]);
        expect(matches[1]?.candidates[0]?.itemId).toBe(beer);
      });
    });

    it("LB22: a drink of that name and year is had, unless another maker's", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const actor = await activate(newCellarActor(cellarId, db));
        const CASES: readonly (readonly [
          theirs: string | null,
          ours: string | undefined,
          status: string,
          inCellar: number,
        ])[] = [
          ["Bodega Quillmarsh", "Bodegas Quillmarsh", "MATCH", 1],
          ["Domaine Thornwick", "Dom. Thornwick", "MATCH", 1],
          ["Château d’Ossuary", "Chateau d'Ossuary", "MATCH", 1],
          ["Wren & Hook", "Wren and Hook", "MATCH", 1],
          ["Same Maker", "same  maker", "MATCH", 1],
          [null, "Some Maker", "CHECK", 1],
          ["Has Maker", "", "CHECK", 1],
          ["Bodega Hollow", "Bodega", "CHECK", 1],
          // R-395: a plainly different maker's is no look-alike.
          ["Château Tollgate", "Château Brackenfold", "NEW", 0],
          // A client that sends none is answered as before (LB18).
          ["Any Maker", undefined, "MATCH", 1],
        ];
        // No two alike, so each has the one look-alike.
        const names = (
          "Quillmarsh Thornwick Ossuary Wrenfield Bramblecote Fernhollow " +
          "Gristmill Juniperus Kestrelby Dunlavin"
        ).split(" ");
        const wines: string[] = [];
        for (const [i, [theirs]] of CASES.entries()) {
          const id = await seedWine(db, owner, names[i] ?? "", "2020-01-01");
          wines.push(id);
          if (theirs !== null) {
            await db.execute(sql`
              with b as (insert into public.brands (name) values (${theirs}) returning id)
              insert into public.item_brands (brand_id, wine_id, is_primary)
              select id, ${id}::uuid, true from b`);
          }
        }
        await actor.importItems(userCtx(owner, "h"), {
          importId: randomUUID(),
          rows: wines.map((itemId, rowIndex) => ({
            rowIndex,
            itemId,
            itemType: "WINE",
            name: names[rowIndex] ?? "",
            quantity: 1,
          })),
        });
        const ask = async (vintage: number) =>
          (
            await actor.importMatches(
              userCtx(owner, "h"),
              CASES.map(([, ours], rowIndex) => ({
                rowIndex,
                name: names[rowIndex] ?? "",
                itemType: "WINE",
                vintage,
                ...(ours === undefined ? {} : { maker: ours }),
              })),
            )
          ).map((m) => [m.status, m.inCellar]);
        expect(await ask(2020)).toEqual(
          CASES.map(([, , status, inCellar]) => [status, inCellar]),
        );
        // Another year is another drink.
        expect((await ask(2019)).map(([, inCellar]) => inCellar)).toEqual(
          CASES.map(() => 0),
        );
      });
    });

    it("LB22: a draft in To finish is had, unless another maker's", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const actor = await activate(newCellarActor(cellarId, db));
        const row = {
          rowIndex: 0,
          itemType: "WINE",
          name: "Unlisted Cuvée",
          vintage: 2018,
        } as const;
        await importAsTheApiDoes(db, actor, userCtx(owner, "d"), {
          importId: randomUUID(),
          rows: [{ ...row, maker: "Bodega Quillmarsh", quantity: 1 }],
        });
        const makers = ["Bodegas Quillmarsh", "", "Bodega Hollow", undefined];
        const matches = await actor.importMatches(
          userCtx(owner, "d"),
          makers.map((maker, rowIndex) => ({
            ...row,
            rowIndex,
            ...(maker === undefined ? {} : { maker }),
          })),
        );
        expect(matches.map((m) => m.draftWaiting)).toEqual([
          true,
          true,
          false,
          true,
        ]);
      });
    });

    it("says a new row's draft is waiting by name and year, and never tells of a co-owner's", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const coOwner = await seedUser(db);
        const cellarId = await seedCellar(db, owner, { coOwnerIds: [coOwner] });
        const actor = await activate(newCellarActor(cellarId, db));
        await importAsTheApiDoes(db, actor, userCtx(owner, "d"), {
          importId: randomUUID(),
          rows: [
            {
              rowIndex: 0,
              itemType: "WINE",
              name: "Unlisted Cuvée",
              vintage: 2018,
              quantity: 1,
            },
            {
              rowIndex: 1,
              itemType: "TEA",
              name: "Unlisted Oolong",
              vintage: 2018,
              quantity: 1,
            },
          ],
        });
        const asked = [
          {
            rowIndex: 0,
            name: "unlisted  cuvée",
            itemType: "WINE",
            vintage: 2018,
          },
          {
            rowIndex: 1,
            name: "Unlisted Cuvée",
            itemType: "WINE",
            vintage: 2019,
          },
          { rowIndex: 2, name: "Unlisted Cuvée", itemType: "WINE" },
          {
            rowIndex: 3,
            name: "Another Cuvée",
            itemType: "WINE",
            vintage: 2018,
          },
          // A tea keeps no year, so its name alone says it.
          { rowIndex: 4, name: "Unlisted Oolong", itemType: "TEA" },
        ] as const;
        const waiting = async (who: string) =>
          (await actor.importMatches(userCtx(who, "d"), asked)).map(
            (m) => m.draftWaiting,
          );
        expect(await waiting(owner)).toEqual([true, false, false, false, true]);
        expect(await waiting(coOwner)).toEqual(asked.map(() => false));
      });
    });
  });

  describe("takeBackImportDraft (VF-3)", () => {
    const setUp = async (db: DbOrTx) => {
      const owner = await seedUser(db);
      const other = await seedUser(db);
      const cellarId = await seedCellar(db, owner, { coOwnerIds: [other] });
      const cellar = await activate(newCellarActor(cellarId, db));
      const input: ImportCellarItemsInput = {
        importId: randomUUID(),
        rows: [0, 1].map((rowIndex) => ({
          rowIndex,
          itemType: "WINE" as const,
          name: `Unlisted ${rowIndex}`,
          quantity: 1,
        })),
      };
      const again = () =>
        importAsTheApiDoes(db, cellar, userCtx(owner, "u"), input);
      const ids = (await again()).rows.map((row) => row.draftId ?? "");
      // One transaction, so `now()` stands still: the import was an hour ago.
      await db.execute(sql`set local session_replication_role = replica`);
      await db.execute(sql`
        update public.item_onboardings
        set created_at = created_at - interval '1 hour',
            updated_at = updated_at - interval '1 hour'
        where source = 'import' and user_id = ${owner}::uuid
      `);
      await db.execute(sql`set local session_replication_role = origin`);
      const draft = (id: string | undefined) =>
        activate(createActor(ItemOnboardingActor, id ?? "", db));
      const listed = async () => {
        const toFinish = await activate(
          createActor(DraftsCollectionActor, owner, db),
        );
        return (await toFinish.toFinish(userCtx(owner, "u"), {})).map(
          (row) => row.id,
        );
      };
      return { owner, other, ids, draft, listed, again };
    };

    it("takes a draft off To finish, once, and a replay does not bring it back", async () => {
      await withTestDb(async (db) => {
        const { owner, ids, draft, listed, again } = await setUp(db);
        const ctx = userCtx(owner, "u");
        const first = await draft(ids[0]);
        expect(await first.takeBackImportDraft(ctx)).toEqual({
          outcome: "removed",
        });
        expect(await first.takeBackImportDraft(ctx)).toEqual({
          outcome: "gone",
        });
        expect(await listed()).toEqual([ids[1]]);
        await again();
        expect(await listed()).toEqual([ids[1]]);
      });
    });

    it("leaves a draft changed since, and one no import made", async () => {
      await withTestDb(async (db) => {
        const { owner, ids, draft, listed } = await setUp(db);
        const ctx = userCtx(owner, "u");
        const changed = await draft(ids[0]);
        await changed.saveDraft(ctx, {
          fields: {
            name: "Named by hand",
            description: null,
            country: null,
            brandName: null,
            attributes: null,
          },
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        });
        expect(await changed.takeBackImportDraft(ctx)).toEqual({
          outcome: "kept",
        });
        // Replica: no trigger, so only its source tells it from the import's.
        await db.execute(sql`set local session_replication_role = replica`);
        await db.execute(
          sql`update public.item_onboardings set source = 'capture' where id = ${ids[1]}::uuid`,
        );
        await db.execute(sql`set local session_replication_role = origin`);
        expect(await (await draft(ids[1])).takeBackImportDraft(ctx)).toEqual({
          outcome: "kept",
        });
        expect([...(await listed())].sort()).toEqual([...ids].sort());
      });
    });

    it("refuses a stranger and a co-owner of the cellar", async () => {
      await withTestDb(async (db) => {
        const { other, ids, draft, listed } = await setUp(db);
        const stranger = await seedUser(db);
        for (const who of [other, stranger]) {
          const id = ids[0] ?? "";
          const held = await draft(id);
          expect(
            await refusalOf(
              () => held.takeBackImportDraft(userCtx(who, "s")),
              id,
            ),
          ).toMatchObject({ code: "NOT_FOUND" });
        }
        expect(await listed()).toHaveLength(2);
      });
    });
  });

  describe("importItems + openImportDraft (the API's sequence)", () => {
    it("VF-2: keeps the file's maker on the draft as a read's, and makes no brand", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const actor = await activate(newCellarActor(cellarId, db));
        const brands = async () =>
          (
            await db.execute<{ n: number }>(
              sql`select count(*)::int as n from public.brands`,
            )
          ).rows[0]?.n;
        const before = await brands();
        const row = {
          rowIndex: 0,
          itemType: "WINE",
          name: "Unlisted Cuvée",
          maker: "  Quillmarsh   Estate ",
          quantity: 1,
        } as const;
        const result = await importAsTheApiDoes(
          db,
          actor,
          userCtx(owner, "k"),
          {
            importId: randomUUID(),
            rows: [row],
          },
        );
        const { rows } = await db.execute<{
          display_maker: string;
          brand: string;
        }>(sql`
          select display_maker, draft_fields ->> 'brandName' as brand
          from public.item_onboardings where id = ${result.rows[0]?.draftId}::uuid
        `);
        expect(rows).toEqual([
          { display_maker: "Quillmarsh Estate", brand: "Quillmarsh Estate" },
        ]);
        expect(await brands()).toBe(before);

        // Too long is refused before anything is written.
        const drafts = (await written(db, cellarId)).drafts;
        expect(
          await refusalOf(
            () =>
              actor.importItems(userCtx(owner, "k"), {
                importId: randomUUID(),
                rows: [{ ...row, maker: "m".repeat(501) }],
              }),
            cellarId,
          ),
        ).toMatchObject({ code: "VALIDATION" });
        expect((await written(db, cellarId)).drafts).toBe(drafts);
      });
    });

    it("R-121: a row nobody answered asks Which one? in To finish, even of one look-alike or no kind", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const dated = await seedWine(
          db,
          owner,
          "Ashcombe Lone Vineyard",
          "2018-01-01",
        );
        const twins = [
          await seedWine(db, owner, "Quillmarsh Ridge Syrah", "2019-01-01"),
          await seedWine(db, owner, "Quillmarsh Ridge Syrah", "2020-01-01"),
        ];
        const actor = await activate(newCellarActor(cellarId, db));
        const row = { quantity: 1, askWhichOne: true } as const;
        const result = await importAsTheApiDoes(
          db,
          actor,
          userCtx(owner, "w"),
          {
            importId: randomUUID(),
            rows: [
              {
                ...row,
                rowIndex: 0,
                itemType: "WINE",
                name: "Ashcombe Lone Vineyard",
              },
              {
                ...row,
                rowIndex: 1,
                itemType: null,
                name: "Quillmarsh Ridge Syrah",
              },
              // Not asked for, and nothing to ask about.
              {
                ...row,
                rowIndex: 2,
                itemType: "WINE",
                name: "Ashcombe Lone Vineyard",
                askWhichOne: false,
              },
              {
                ...row,
                rowIndex: 3,
                itemType: "WINE",
                name: "Zzyzx Unheard Of",
              },
            ],
          },
        );
        const toFinish = await activate(
          createActor(DraftsCollectionActor, owner, db),
        );
        const listed = new Map(
          (await toFinish.toFinish(userCtx(owner, "w"), {})).map((d) => [
            d.id,
            d,
          ]),
        );
        const drafts = result.rows.map((r) => listed.get(r.draftId ?? ""));
        expect(drafts.map((d) => d?.reason)).toEqual([
          "WHICH_ONE",
          "WHICH_ONE",
          "UNFINISHED",
          "UNFINISHED",
        ]);
        const kept = (d: (typeof drafts)[number]) =>
          onboardingCandidatesOf(d?.defaults).map((c) => c.item.id);
        expect(kept(drafts[0])).toEqual([dated]);
        expect([...kept(drafts[1])].sort()).toEqual([...twins].sort());

        // "None of these": the kind is still unknown, so that is asked next.
        const second = await activate(
          createActor(ItemOnboardingActor, drafts[1]?.id ?? "", db),
        );
        await second.saveDraft(userCtx(owner, "w"), {
          fields: { name: "Quillmarsh Ridge Syrah" },
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        });
        const after = (await toFinish.toFinish(userCtx(owner, "w"), {})).find(
          (d) => d.id === drafts[1]?.id,
        );
        expect(after?.reason).toBe("UNKNOWN_KIND");
      });
    });

    it("adds a matched row's bottles and saves an unmatched row as an import draft To finish counts", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const wine = await seedWine(
          db,
          owner,
          "Quillmarsh Ridge Syrah",
          "2020-01-01",
        );
        const actor = await activate(newCellarActor(cellarId, db));
        const importId = randomUUID();

        const result = await importAsTheApiDoes(
          db,
          actor,
          userCtx(owner, "i"),
          {
            importId,
            rows: [
              {
                rowIndex: 0,
                itemId: wine,
                itemType: "WINE",
                name: "Quillmarsh",
                quantity: 3,
              },
              {
                rowIndex: 1,
                itemType: "WINE",
                name: "Unlisted Cuvée",
                vintage: 2018,
                quantity: 2,
              },
            ],
          },
        );

        expect(result.added).toBe(3);
        expect(result.toFinish).toBe(1);
        const draftId = importDraftId(owner, cellarId, importId, 1);
        expect(result.rows).toEqual([
          {
            rowIndex: 0,
            cellarItemId: importCellarItemId(cellarId, importId, 0, 0),
            cellarItemIds: [0, 1, 2].map((n) =>
              importCellarItemId(cellarId, importId, 0, n),
            ),
            draftId: null,
          },
          { rowIndex: 1, cellarItemId: null, cellarItemIds: [], draftId },
        ]);
        // CAPTURE-13: the row's count waits on the draft.
        const { rows: counted } = await db.execute<{ quantity: number }>(
          sql`select quantity from public.item_onboardings where id = ${draftId}::uuid`,
        );
        expect(counted).toEqual([{ quantity: 2 }]);

        const { rows: bottles } = await db.execute<{
          wine_id: string;
          source_type: string;
          created_by: string;
        }>(sql`
          select wine_id::text, source_type, created_by::text
          from public.cellar_items where cellar_id = ${cellarId}::uuid
        `);
        expect(bottles).toHaveLength(3);
        expect(
          bottles.every(
            (b) =>
              b.wine_id === wine &&
              b.source_type === "import" &&
              b.created_by === owner,
          ),
        ).toBe(true);

        const { rows: drafts } = await db.execute<{
          user_id: string;
          status: string;
          cellar_id: string;
          source: string;
          display_name: string;
          vintage_answer: string;
          front_label_image_id: string | null;
          draft_fields: {
            name: string;
            attributes: Record<string, string> | null;
          };
        }>(sql`
          select user_id::text, status, cellar_id::text, source, display_name,
                 vintage_answer, front_label_image_id::text, draft_fields
          from public.item_onboardings where id = ${draftId}::uuid
        `);
        expect(drafts).toEqual([
          expect.objectContaining({
            user_id: owner,
            status: "NEEDS_DETAILS",
            cellar_id: cellarId,
            source: "import",
            display_name: "Unlisted Cuvée",
            vintage_answer: "VINTAGE",
            front_label_image_id: null,
          }),
        ]);
        expect(drafts[0]?.draft_fields.attributes).toEqual({
          vintage: "2018-01-01",
        });

        const toFinish = await activate(
          createActor(DraftsCollectionActor, owner, db),
        );
        const ctx = userCtx(owner, "t");
        expect(await toFinish.toFinishCount(ctx, { cellarId })).toBe(1);
        expect(await toFinish.toFinishCount(ctx, {})).toBe(1);
        const listed = await toFinish.toFinish(ctx, { cellarId });
        expect(listed.map((row) => [row.id, row.source, row.reason])).toEqual([
          [draftId, "import", "UNFINISHED"],
        ]);
      });
    });

    it("V2-1: a row whose kind nobody said is kept, asks what it is, and lands its count as the kind picked", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const ctx = userCtx(owner, "i");
        const actor = await activate(newCellarActor(cellarId, db));
        const result = await importAsTheApiDoes(db, actor, ctx, {
          importId: randomUUID(),
          rows: [
            {
              rowIndex: 0,
              itemType: null,
              name: "Something typed",
              vintage: 2019,
              quantity: 2,
            },
          ],
        });
        const draftId = result.rows[0]?.draftId ?? "";
        const draft = await activate(
          createActor(ItemOnboardingActor, draftId, db),
        );
        const kept = await draft.get(ctx);
        expect(toFinishReasonOf(kept, false)).toBe("UNKNOWN_KIND");
        expect(kept.draftFields).toContain("2019");
        const picked = await draft.saveDraft(ctx, {
          cellarId,
          itemType: "BEER",
          fields: { name: "Something typed" },
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
        });
        expect(toFinishReasonOf(picked, false)).toBe("UNFINISHED");
        expect(picked).toMatchObject({ itemType: "BEER", quantity: 2 });

        // A bottle of a catalogue item still names its kind.
        expect(
          await refusalOf(
            () =>
              actor.importItems(ctx, {
                importId: randomUUID(),
                rows: [
                  {
                    rowIndex: 0,
                    itemId: randomUUID(),
                    itemType: null,
                    name: "Q",
                    quantity: 1,
                  },
                ],
              }),
            cellarId,
          ),
        ).toMatchObject({ code: "VALIDATION" });
      });
    });

    it("writes nothing twice when (importId, rowIndex) is replayed", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const wine = await seedWine(
          db,
          owner,
          "Quillmarsh Ridge Syrah",
          "2020-01-01",
        );
        const actor = await activate(newCellarActor(cellarId, db));
        const importId = randomUUID();
        const rows: ImportWriteRow[] = [
          {
            rowIndex: 0,
            itemId: wine,
            itemType: "WINE",
            name: "Q",
            quantity: 2,
          },
          { rowIndex: 1, itemType: "BEER", name: "New Porter", quantity: 1 },
        ];
        const ctx = userCtx(owner, "a");

        const first = await importAsTheApiDoes(db, actor, ctx, {
          importId,
          rows,
        });
        expect(await written(db, cellarId)).toEqual({ bottles: 2, drafts: 1 });
        // A retry after a lost response, a second click, a fresh activation.
        const again = await importAsTheApiDoes(db, actor, ctx, {
          importId,
          rows,
        });
        const fresh = await activate(newCellarActor(cellarId, db));
        await importAsTheApiDoes(db, fresh, ctx, {
          importId,
          rows: [...rows].reverse(),
        });
        expect(await written(db, cellarId)).toEqual({ bottles: 2, drafts: 1 });
        expect(again).toEqual(first);

        // A draft the owner deleted is not brought back by a replay.
        await db.execute(sql`
          update public.item_onboardings set status = 'DISCARDED'
          where id = ${importDraftId(owner, cellarId, importId, 1)}::uuid
        `);
        await importAsTheApiDoes(db, fresh, ctx, { importId, rows });
        const { rows: status } = await db.execute<{ status: string }>(sql`
          select status from public.item_onboardings where source = 'import'
        `);
        expect(status).toEqual([{ status: "DISCARDED" }]);

        // Another import of the same file is another import.
        await importAsTheApiDoes(db, actor, ctx, {
          importId: randomUUID(),
          rows,
        });
        expect(await written(db, cellarId)).toEqual({ bottles: 4, drafts: 2 });
      });
    });

    it("F-38: a replay brings back no bottle removed since", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const wine = await seedWine(
          db,
          owner,
          "Quillmarsh Ridge Syrah",
          "2020-01-01",
        );
        const actor = await activate(newCellarActor(cellarId, db));
        const ctx = userCtx(owner, "f38");
        const importId = randomUUID();
        const rows: ImportWriteRow[] = [
          {
            rowIndex: 0,
            itemId: wine,
            itemType: "WINE",
            name: "Q",
            quantity: 2,
          },
          { rowIndex: 1, itemType: "BEER", name: "Kept Porter", quantity: 1 },
        ];
        const first = await importAsTheApiDoes(db, actor, ctx, {
          importId,
          rows,
        });
        await actor.removeItem(
          ctx,
          importCellarItemId(cellarId, importId, 0, 1),
        );
        expect(await written(db, cellarId)).toEqual({ bottles: 1, drafts: 1 });

        const again = await importAsTheApiDoes(db, actor, ctx, {
          importId,
          rows,
        });
        // F-62, F-75 (FR-10): the answer says what is held, per row. Row 0
        // holds one of the two it sends, which reads as a quantity raised
        // since the first try, so it is not called added.
        expect(again).toEqual({
          ...first,
          added: 0,
          rows: [
            {
              rowIndex: 0,
              cellarItemId: null,
              cellarItemIds: [],
              draftId: null,
            },
            first.rows[1],
          ],
        });
        expect(await written(db, cellarId)).toEqual({ bottles: 1, drafts: 1 });

        // Every bottle removed: the import's draft still says it was written.
        await actor.removeItem(
          ctx,
          importCellarItemId(cellarId, importId, 0, 0),
        );
        await importAsTheApiDoes(
          db,
          await activate(newCellarActor(cellarId, db)),
          ctx,
          { importId, rows },
        );
        expect(await written(db, cellarId)).toEqual({ bottles: 0, drafts: 1 });
      });
    });

    it("F-62: a send that failed part-way, rows edited, a resend: nothing new is written and the answer says so", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const wine = await seedWine(
          db,
          owner,
          "Quillmarsh Ridge Syrah",
          "2020-01-01",
        );
        const porter = await seedBeer(db, owner, "Kept Porter");
        const actor = await activate(newCellarActor(cellarId, db));
        const ctx = userCtx(owner, "f62");
        const importId = randomUUID();
        // The bottles commit, then row 1's draft fails to open: the API
        // answers an error, so the cellar's answer never reaches the person.
        await actor.importItems(ctx, {
          importId,
          rows: [
            {
              rowIndex: 0,
              itemId: wine,
              itemType: "WINE",
              name: "Q",
              quantity: 1,
            },
            { rowIndex: 1, itemType: "BEER", name: "Porter", quantity: 1 },
          ],
        });
        expect(await written(db, cellarId)).toEqual({ bottles: 1, drafts: 0 });

        // The person sets row 0 to x2, picks a match for row 1, sends again.
        const again = await importAsTheApiDoes(db, actor, ctx, {
          importId,
          rows: [
            {
              rowIndex: 0,
              itemId: wine,
              itemType: "WINE",
              name: "Q",
              quantity: 2,
            },
            {
              rowIndex: 1,
              itemId: porter,
              itemType: "BEER",
              name: "Porter",
              quantity: 1,
            },
          ],
        });
        // The page is a replay (F-38 keeps it per page): nothing new lands,
        // and no row is called added: row 0 holds one of the two it now
        // sends (F-75), row 1 holds none.
        expect(await written(db, cellarId)).toEqual({ bottles: 1, drafts: 0 });
        expect(again).toEqual({
          added: 0,
          toFinish: 0,
          rows: [
            {
              rowIndex: 0,
              cellarItemId: null,
              cellarItemIds: [],
              draftId: null,
            },
            {
              rowIndex: 1,
              cellarItemId: null,
              cellarItemIds: [],
              draftId: null,
            },
          ],
        });
      });
    });

    it("F-75: a resend after a row's match changed or was cleared calls neither added, and opens no draft", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const wine = await seedWine(
          db,
          owner,
          "Quillmarsh Ridge Syrah",
          "2020-01-01",
        );
        const other = await seedWine(
          db,
          owner,
          "Larkfield Gamay",
          "2021-01-01",
        );
        const porter = await seedBeer(db, owner, "Kept Porter");
        const actor = await activate(newCellarActor(cellarId, db));
        const ctx = userCtx(owner, "f75");
        const importId = randomUUID();
        // The bottles commit; the API's answer never reaches the person.
        await actor.importItems(ctx, {
          importId,
          rows: [
            {
              rowIndex: 0,
              itemId: wine,
              itemType: "WINE",
              name: "Q",
              quantity: 1,
            },
            {
              rowIndex: 1,
              itemId: wine,
              itemType: "WINE",
              name: "Q",
              quantity: 1,
            },
            {
              rowIndex: 2,
              itemId: porter,
              itemType: "BEER",
              name: "P",
              quantity: 1,
            },
          ],
        });
        expect(await written(db, cellarId)).toEqual({ bottles: 3, drafts: 0 });

        // Row 0 now names another wine, row 1 is cleared, row 2 is as sent.
        const again = await importAsTheApiDoes(db, actor, ctx, {
          importId,
          rows: [
            {
              rowIndex: 0,
              itemId: other,
              itemType: "WINE",
              name: "Q",
              quantity: 1,
            },
            { rowIndex: 1, itemType: "WINE", name: "Q", quantity: 1 },
            {
              rowIndex: 2,
              itemId: porter,
              itemType: "BEER",
              name: "P",
              quantity: 1,
            },
          ],
        });
        expect(await written(db, cellarId)).toEqual({ bottles: 3, drafts: 0 });
        expect(again).toEqual({
          added: 1,
          toFinish: 0,
          rows: [
            {
              rowIndex: 0,
              cellarItemId: null,
              cellarItemIds: [],
              draftId: null,
            },
            {
              rowIndex: 1,
              cellarItemId: null,
              cellarItemIds: [],
              draftId: null,
            },
            {
              rowIndex: 2,
              cellarItemId: importCellarItemId(cellarId, importId, 2, 0),
              cellarItemIds: [importCellarItemId(cellarId, importId, 2, 0)],
              draftId: null,
            },
          ],
        });
      });
    });

    it("F-39: refuses more than IMPORT_BOTTLES_MAX bottles a call, writing nothing", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const wine = await seedWine(
          db,
          owner,
          "Quillmarsh Ridge Syrah",
          "2020-01-01",
        );
        const actor = await activate(newCellarActor(cellarId, db));
        const ctx = userCtx(owner, "f39");
        const rowsOf = (total: number): ImportWriteRow[] =>
          Array.from({ length: Math.ceil(total / 99) }, (_, i) => ({
            rowIndex: i,
            itemId: wine,
            itemType: "WINE" as const,
            name: "Q",
            quantity: Math.min(99, total - i * 99),
          }));
        const refusal = await refusalOf(
          () =>
            actor.importItems(ctx, {
              importId: randomUUID(),
              rows: rowsOf(IMPORT_BOTTLES_MAX + 1),
            }),
          cellarId,
        );
        expect(refusal.code).toBe("VALIDATION");
        expect(await written(db, cellarId)).toEqual({ bottles: 0, drafts: 0 });

        const result = await actor.importItems(ctx, {
          importId: randomUUID(),
          rows: rowsOf(IMPORT_BOTTLES_MAX),
        });
        expect(result.added).toBe(IMPORT_BOTTLES_MAX);
      });
    });

    it("F-2: opens the draft under the name the cellar checked, spacing collapsed", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const actor = await activate(newCellarActor(cellarId, db));
        const name = `Wide${" ".repeat(600)}Spaced Porter`;

        const result = await importAsTheApiDoes(
          db,
          actor,
          userCtx(owner, "f2"),
          {
            importId: randomUUID(),
            rows: [{ rowIndex: 0, itemType: "BEER", name, quantity: 1 }],
          },
        );

        const { rows } = await db.execute<{ display_name: string }>(sql`
          select display_name from public.item_onboardings
          where id = ${result.rows[0]?.draftId ?? randomUUID()}::uuid
        `);
        expect(rows).toEqual([{ display_name: "Wide Spaced Porter" }]);
      });
    });

    it("F-3: a replay counts a bottle moved to another cellar as held, and opens the drafts", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const elsewhere = await seedCellar(db, owner);
        const wine = await seedWine(
          db,
          owner,
          "Quillmarsh Ridge Syrah",
          "2020-01-01",
        );
        const actor = await activate(newCellarActor(cellarId, db));
        const ctx = userCtx(owner, "f3");
        const importId = randomUUID();
        const rows: ImportWriteRow[] = [
          {
            rowIndex: 0,
            itemId: wine,
            itemType: "WINE",
            name: "Q",
            quantity: 1,
          },
          { rowIndex: 1, itemType: "BEER", name: "Fresh Porter", quantity: 1 },
        ];
        // The first try wrote the bottle, then failed before its draft.
        await actor.importItems(ctx, { importId, rows });
        await db.execute(sql`
          update public.cellar_items set cellar_id = ${elsewhere}::uuid
          where id = ${importCellarItemId(cellarId, importId, 0, 0)}::uuid
        `);

        const again = await importAsTheApiDoes(
          db,
          await activate(newCellarActor(cellarId, db)),
          ctx,
          { importId, rows },
        );

        expect(again.rows.map((r) => r.rowIndex)).toEqual([0, 1]);
        expect(await written(db, cellarId)).toEqual({ bottles: 0, drafts: 1 });
        expect(await written(db, elsewhere)).toEqual({ bottles: 1, drafts: 1 });
      });
    });

    it("lets a co-owner import, as the bottles' and draft's owner", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const coOwner = await seedUser(db);
        const cellarId = await seedCellar(db, owner, { coOwnerIds: [coOwner] });
        const actor = await activate(newCellarActor(cellarId, db));
        const result = await importAsTheApiDoes(
          db,
          actor,
          userCtx(coOwner, "c"),
          {
            importId: randomUUID(),
            rows: [
              { rowIndex: 0, itemType: "TEA", name: "Hill Tea", quantity: 1 },
            ],
          },
        );
        const { rows } = await db.execute<{ user_id: string }>(sql`
          select user_id::text from public.item_onboardings
          where id = ${result.rows[0]?.draftId ?? randomUUID()}::uuid
        `);
        expect(rows).toEqual([{ user_id: coOwner }]);
      });
    });

    it("refuses a stranger and a cellar they may only see, writing nothing", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const stranger = await seedUser(db);
        const wine = await seedWine(
          db,
          owner,
          "Quillmarsh Ridge Syrah",
          "2020-01-01",
        );
        const rows: ImportWriteRow[] = [
          {
            rowIndex: 0,
            itemId: wine,
            itemType: "WINE",
            name: "Q",
            quantity: 1,
          },
          { rowIndex: 1, itemType: "WINE", name: "Draft", quantity: 1 },
        ];
        for (const [privacy, code] of [
          ["PRIVATE", "NOT_FOUND"],
          ["PUBLIC", "FORBIDDEN"],
          ["FRIENDS", "NOT_FOUND"],
        ] as const) {
          const cellarId = await seedCellar(db, owner, { privacy });
          const actor = await activate(newCellarActor(cellarId, db));
          const ctx = userCtx(stranger, "s");
          const refusal = await refusalOf(
            () => actor.importItems(ctx, { importId: randomUUID(), rows }),
            cellarId,
          );
          expect([privacy, refusal.code]).toEqual([privacy, code]);
          // The draft half alone, aimed at the same cellar, is refused too.
          const draft = await activate(
            createActor(ItemOnboardingActor, randomUUID(), db),
          );
          const draftRefusal = await refusalOf(
            () =>
              draft.openImportDraft(ctx, {
                cellarId,
                itemType: "WINE",
                name: "Draft",
              }),
            cellarId,
          );
          expect([privacy, draftRefusal.code]).toEqual([privacy, "NOT_FOUND"]);
          expect(await written(db, cellarId)).toEqual({
            bottles: 0,
            drafts: 0,
          });
        }
      });
    });

    it("answers somebody else's draft at the id as absent, changing nothing", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const other = await seedUser(db);
        const mine = await seedCellar(db, owner);
        const theirs = await seedCellar(db, other);
        const draftId = randomUUID();
        const draft = await activate(
          createActor(ItemOnboardingActor, draftId, db),
        );
        await draft.openImportDraft(userCtx(owner, "o"), {
          cellarId: mine,
          itemType: "BEER",
          name: "Mine",
        });
        const refusal = await refusalOf(
          () =>
            draft.openImportDraft(userCtx(other, "x"), {
              cellarId: theirs,
              itemType: "BEER",
              name: "Theirs",
            }),
          draftId,
        );
        expect(refusal.code).toBe("NOT_FOUND");
        const { rows } = await db.execute<{
          user_id: string;
          cellar_id: string;
          display_name: string;
        }>(sql`
          select user_id::text, cellar_id::text, display_name
          from public.item_onboardings where id = ${draftId}::uuid
        `);
        expect(rows).toEqual([
          { user_id: owner, cellar_id: mine, display_name: "Mine" },
        ]);
      });
    });

    it("refuses over 500 rows and any bad row before writing a single one", async () => {
      await withTestDb(async (db) => {
        const owner = await seedUser(db);
        const cellarId = await seedCellar(db, owner);
        const wine = await seedWine(
          db,
          owner,
          "Quillmarsh Ridge Syrah",
          "2020-01-01",
        );
        const actor = await activate(newCellarActor(cellarId, db));
        const ctx = userCtx(owner, "o");
        const good: ImportWriteRow = {
          rowIndex: 0,
          itemId: wine,
          itemType: "WINE",
          name: "Q",
          quantity: 1,
        };
        const tooMany = Array.from({ length: IMPORT_ROWS_MAX + 1 }, (_, i) => ({
          ...good,
          rowIndex: i,
        }));
        const bad: readonly [string, ImportWriteRow][] = [
          ["NOT_FOUND", { ...good, rowIndex: 1, itemId: randomUUID() }],
          // The item exists, but not as the kind the row says.
          ["NOT_FOUND", { ...good, rowIndex: 1, itemType: "BEER" }],
          ["VALIDATION", { ...good, rowIndex: 1, quantity: 0 }],
          ["VALIDATION", { ...good, rowIndex: 1, quantity: 100 }],
          ["VALIDATION", { ...good, rowIndex: 0 }],
          [
            "VALIDATION",
            { rowIndex: 1, itemType: "WINE", name: "  ", quantity: 1 },
          ],
          ["VALIDATION", { ...good, rowIndex: 1, vintage: 20 }],
        ];
        expect(
          (
            await refusalOf(
              () =>
                actor.importItems(ctx, {
                  importId: randomUUID(),
                  rows: tooMany,
                }),
              cellarId,
            )
          ).code,
        ).toBe("VALIDATION");
        for (const [code, row] of bad) {
          const refusal = await refusalOf(
            () =>
              actor.importItems(ctx, {
                importId: randomUUID(),
                rows: [good, row],
              }),
            cellarId,
          );
          expect([row, refusal.code]).toEqual([row, code]);
        }
        expect(
          (
            await refusalOf(
              () =>
                actor.importItems(ctx, {
                  importId: "not-a-uuid",
                  rows: [good],
                }),
              cellarId,
            )
          ).code,
        ).toBe("VALIDATION");
        const draft = await activate(
          createActor(ItemOnboardingActor, randomUUID(), db),
        );
        for (const input of [
          { cellarId, itemType: "WINE" as const, name: " " },
          { cellarId, itemType: "WINE" as const, name: "A", vintage: 20 },
        ]) {
          expect(
            (await refusalOf(() => draft.openImportDraft(ctx, input), cellarId))
              .code,
          ).toBe("VALIDATION");
        }
        expect(await written(db, cellarId)).toEqual({ bottles: 0, drafts: 0 });
      });
    });
  });

  describe("takeBackItems (CAPTURE-15)", () => {
    const setUp = async (
      db: DbOrTx,
      options: { privacy?: PermissionType; coOwner?: boolean } = {},
    ) => {
      const owner = await seedUser(db);
      const other = await seedUser(db);
      const cellarId = await seedCellar(db, owner, {
        privacy: options.privacy ?? "PRIVATE",
        coOwnerIds: options.coOwner === true ? [other] : [],
      });
      const beer = await seedBeer(db, owner, "Saltmarsh Pale");
      const cellar = await activate(newCellarActor(cellarId, db));
      const result = await cellar.importItems(userCtx(owner, "r"), {
        importId: randomUUID(),
        rows: [
          {
            rowIndex: 0,
            itemId: beer,
            itemType: "BEER",
            name: "Saltmarsh Pale",
            vintage: null,
            quantity: 4,
          },
        ],
      });
      const ids = result.rows[0]?.cellarItemIds ?? [];
      return { owner, other, cellarId, cellar, ids, beer };
    };
    const [NONE, NOWHERE]: [readonly string[], string] = [[], randomUUID()];

    it("takes back every bottle of an import, and a repeat finds them missing", async () => {
      await withTestDb(async (db) => {
        const { owner, cellarId, cellar, ids } = await setUp(db);
        const ctx = userCtx(owner, "r");
        expect(ids).toHaveLength(4);
        // Asked twice over: a duplicate is one bottle.
        expect(await cellar.takeBackItems(ctx, [...ids, ...ids])).toEqual({
          removed: ids,
          kept: NONE,
          missing: NONE,
        });
        expect((await written(db, cellarId)).bottles).toBe(0);
        expect(await cellar.takeBackItems(ctx, ids)).toEqual({
          removed: NONE,
          kept: NONE,
          missing: ids,
        });
        expect(await cellar.takeBackItems(ctx, [])).toEqual({
          removed: NONE,
          kept: NONE,
          missing: NONE,
        });
      });
    });

    it("leaves a bottle opened, part drunk or logged since, even one the actor has not read back", async () => {
      await withTestDb(async (db) => {
        const { owner, cellarId, cellar, ids, beer } = await setUp(db);
        const [opened, partDrunk, logged, sealed] = ids;
        // Written behind the actor's back: the delete decides, not its copy.
        await db.execute(
          sql`update public.cellar_items set open_at = now() where id = ${opened}::uuid`,
        );
        await db.execute(
          sql`update public.cellar_items set percentage_remaining = 60 where id = ${partDrunk}::uuid`,
        );
        await db.execute(sql`
          insert into public.check_ins (user_id, created_by_id, group_id, cellar_item_id, beer_id)
          values (${owner}::uuid, ${owner}::uuid, ${randomUUID()}::uuid, ${logged}::uuid, ${beer}::uuid)
        `);
        expect(await cellar.takeBackItems(userCtx(owner, "r"), ids)).toEqual({
          removed: [sealed],
          kept: [opened, partDrunk, logged],
          missing: NONE,
        });
        expect((await written(db, cellarId)).bottles).toBe(3);
      });
    });

    it("never follows a bottle moved to another cellar, nor tells one there from an id naming nothing", async () => {
      await withTestDb(async (db) => {
        const { owner, other, cellar, ids } = await setUp(db);
        const mine = await seedCellar(db, owner);
        const theirs = await setUp(db);
        expect(theirs.owner).not.toBe(other);
        await db.execute(
          sql`update public.cellar_items set cellar_id = ${mine}::uuid where id = ${ids[0]}::uuid`,
        );
        const asked = [ids[0] ?? "", theirs.ids[0] ?? "", NOWHERE];
        expect(await cellar.takeBackItems(userCtx(owner, "r"), asked)).toEqual({
          removed: NONE,
          kept: NONE,
          missing: asked,
        });
        expect((await written(db, mine)).bottles).toBe(1);
        expect((await written(db, theirs.cellarId)).bottles).toBe(4);
      });
    });

    it("lets a co-owner, and refuses a stranger and someone who may only see the cellar", async () => {
      await withTestDb(async (db) => {
        const shared = await setUp(db, { coOwner: true });
        expect(
          (
            await shared.cellar.takeBackItems(
              userCtx(shared.other, "r"),
              shared.ids,
            )
          ).removed,
        ).toHaveLength(4);

        const hidden = await setUp(db);
        expect(
          await refusalOf(
            () =>
              hidden.cellar.takeBackItems(
                userCtx(hidden.other, "r"),
                hidden.ids,
              ),
            hidden.cellarId,
          ),
        ).toMatchObject({ code: "NOT_FOUND" });
        expect((await written(db, hidden.cellarId)).bottles).toBe(4);

        const friends = await setUp(db, { privacy: "FRIENDS" });
        await db.execute(sql`
          insert into public.friends (user_id, friend_id)
          values (${friends.owner}::uuid, ${friends.other}::uuid),
                 (${friends.other}::uuid, ${friends.owner}::uuid)
        `);
        expect(
          await refusalOf(
            () =>
              friends.cellar.takeBackItems(
                userCtx(friends.other, "r"),
                friends.ids,
              ),
            friends.cellarId,
          ),
        ).toMatchObject({ code: "FORBIDDEN" });
        expect((await written(db, friends.cellarId)).bottles).toBe(4);
      });
    });

    it("refuses over the cap, or a malformed id, taking nothing", async () => {
      await withTestDb(async (db) => {
        const { owner, cellarId, cellar, ids } = await setUp(db);
        const ctx = userCtx(owner, "r");
        for (const asked of [
          [
            ...ids,
            ...Array.from({ length: IMPORT_BOTTLES_MAX - 3 }, () =>
              randomUUID(),
            ),
          ],
          [...ids, "not-an-id"],
        ]) {
          expect(
            await refusalOf(() => cellar.takeBackItems(ctx, asked), cellarId),
          ).toMatchObject({ code: "VALIDATION" });
        }
        expect((await written(db, cellarId)).bottles).toBe(4);
      });
    });
  });
});

/**
 * `importCellarItems`'s resolver, actor for actor: the cellar checks every row
 * and writes the bottles, then each draft is opened at the id it answered.
 */
async function importAsTheApiDoes(
  db: DbOrTx,
  cellar: CellarActor,
  ctx: Ctx,
  input: ImportCellarItemsInput,
): Promise<ImportCellarItemsResultDto> {
  const cellarId = (await cellar.get(ctx)).id;
  const result = await cellar.importItems(ctx, input);
  for (const row of result.rows) {
    const sent = input.rows.find((r) => r.rowIndex === row.rowIndex);
    if (row.draftId === null || sent === undefined) continue;
    const draft = await activate(
      createActor(ItemOnboardingActor, row.draftId, db),
    );
    await draft.openImportDraft(ctx, {
      cellarId,
      itemType: sent.itemType,
      name: sent.name,
      maker: sent.maker ?? null,
      vintage: sent.vintage ?? null,
      quantity: sent.quantity,
      askWhichOne: sent.askWhichOne ?? false,
    });
  }
  return result;
}
