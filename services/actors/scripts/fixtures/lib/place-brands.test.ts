/**
 * `seedPlaceBrands` (H-6) links a maker only to a place the viewer created: a place of the same
 * name someone else added is never touched. The fake database answers the stage's own queries,
 * so dropping the `created_by` scope from the place lookup fails here.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Q = { text: string; values: unknown[] };
const ME = "u-me";
let places: { id: string; name: string; created_by: string }[] = [];
const writes: Record<string, unknown>[] = [];

vi.mock("./api.ts", () => ({
  fixtureId: (k: string) => k,
  gql: (s: TemplateStringsArray) => s.join(""),
  run: vi.fn(
    async (_e: string, _doc: string, vars: Record<string, unknown>) => {
      writes.push(vars);
      return {};
    },
  ),
}));
vi.mock("./photos.ts", () => ({ uploadPhoto: vi.fn() }));
vi.mock("./db.ts", () => ({
  db: vi.fn(),
  exists: vi.fn(async () => true),
  userIdFor: vi.fn(async () => ME),
  sql: (s: TemplateStringsArray, ...values: unknown[]): Q => ({
    text: s.join("?"),
    values,
  }),
  one: vi.fn(async (q: Q) => {
    if (q.text.includes("from brands"))
      return { id: `b:${String(q.values[0])}` };
    if (!q.text.includes("from places")) return undefined;
    const [name, ...rest] = q.values;
    const scoped = q.text.includes("created_by");
    return places.find(
      (p) => p.name === name && (!scoped || p.created_by === rest[0]),
    );
  }),
}));

const { seedPlaceBrands, PLACE_BRANDS } = await import("./boards-seed.ts");

beforeEach(() => {
  writes.length = 0;
});

describe("seedPlaceBrands", () => {
  it("links each maker to the viewer's own place", async () => {
    places = PLACE_BRANDS.map((pb, i) => ({
      id: `p${i}`,
      name: pb.place,
      created_by: ME,
    }));
    expect(await seedPlaceBrands("me@x")).toBe(PLACE_BRANDS.length);
    expect(writes.map((w) => w.placeId)).toEqual(
      PLACE_BRANDS.map((_, i) => `p${i}`),
    );
  });

  it("never links a place someone else created, even one of the same name", async () => {
    places = PLACE_BRANDS.map((pb, i) => ({
      id: `x${i}`,
      name: pb.place,
      created_by: "u-other",
    }));
    expect(await seedPlaceBrands("me@x")).toBe(0);
    expect(writes).toEqual([]);
  });
});
