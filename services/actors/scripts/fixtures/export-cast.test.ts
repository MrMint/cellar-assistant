/**
 * `exportCast` against a scripted API: places come from tier lists as well as place
 * interactions (C-2, FR-5), and the viewer's menu scans are exported (H-8). No stack needed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const answers = vi.hoisted(() => ({
  byUser: new Map<string, Record<string, unknown>>(),
}));

vi.mock("./lib/api.ts", async (importOriginal) => {
  const real = await importOriginal<typeof import("./lib/api.ts")>();
  return {
    ...real,
    call: async (email: string, query: string) => {
      const field = /\{\s*(\w+)/.exec(query.replace(/^query[^{]*/, ""))?.[1];
      const data = answers.byUser.get(email) ?? {};
      if (field === "me" && query.includes("favorites("))
        return { me: { favorites: data.favorites } };
      if (field === "me" && query.includes("wantToTry("))
        return { me: { wantToTry: data.wantToTry } };
      if (field === "me") return data.ME;
      return { [field ?? ""]: data[field ?? ""] };
    },
  };
});

const { castByName, exportCast } = await import("./export-cast.ts");

const conn = (typename: string, nodes: unknown[]) => ({
  __typename: typename,
  pageInfo: { hasNextPage: false, endCursor: null },
  edges: nodes.map((node) => ({ node })),
});

const tierEntry = (
  band: number,
  position: number,
  entry: { item?: unknown; place?: unknown },
) => ({
  id: `e-${band}-${position}`,
  band,
  position,
  entryType: entry.item ? "ITEM" : "PLACE",
  item: entry.item ?? null,
  place: entry.place ?? null,
});

function script(
  email: string,
  opts: {
    id: string;
    interactions?: unknown[];
    tierEntries?: unknown[];
    scans?: unknown[];
    rated?: unknown[];
    favorites?: unknown[];
    wantToTry?: unknown[];
    brands?: unknown[];
  },
) {
  answers.byUser.set(email, {
    ME: {
      me: {
        id: opts.id,
        email,
        profile: { displayName: email },
        counts: { bottles: 0, logs: 0, places: 0, tierLists: 1 },
      },
      needsDetailsCount: 0,
      myFriends: { __typename: "FriendConnection", totalCount: 0 },
    },
    myCellars: conn("CellarConnection", []),
    myTierLists: conn("TierListConnection", [
      { id: `t-${opts.id}`, name: `Places ${opts.id}`, createdById: opts.id },
    ]),
    tierList: {
      __typename: "TierList",
      items: conn("TierListItemConnection", opts.tierEntries ?? []),
    },
    myPlaceInteractions: conn(
      "PlaceInteractionConnection",
      opts.interactions ?? [],
    ),
    myRecipes: conn("RecipeConnection", []),
    myMenuScans: conn("MenuScanConnection", opts.scans ?? []),
    rankings: conn(
      "RankingsConnection",
      (opts.rated ?? []).map((item) => ({ item })),
    ),
    favorites: conn("ItemConnection", opts.favorites ?? []),
    wantToTry: conn("WantToTryConnection", opts.wantToTry ?? []),
    brands: conn("BrandConnection", opts.brands ?? []),
  });
}

const users = [
  { key: "me", email: "me@x.test", name: "Me" },
  { key: "test", email: "test@x.test", name: "Test" },
] as unknown as Parameters<typeof exportCast>[2];

beforeEach(() => answers.byUser.clear());

describe("exportCast", () => {
  it("exports rated items outside cellars and lists, favourites and want-to-try (H-27)", async () => {
    const tea = {
      id: "i-tea",
      type: "TEA",
      name: "Green",
      brands: null,
      myReview: { score: 4 },
    };
    const sake = {
      id: "i-sake",
      type: "SAKE",
      name: "Junmai",
      brands: null,
      myReview: { score: 4.5 },
    };
    const fav = { id: "i-fav", type: "BEER", name: "Saison", brands: null };
    script("me@x.test", {
      id: "u-me",
      rated: [tea, sake],
      favorites: [fav, tea],
      wantToTry: [
        { kind: "SAKE", item: sake, place: null, recipe: null },
        { kind: "PLACE", item: null, place: { id: "p-1", name: "Bar" } },
        { kind: "RECIPE", item: null, recipe: { id: "r-1", name: "Sour" } },
      ],
    });
    script("test@x.test", { id: "u-test" });
    const cast = await exportCast("f", "2026-11-20", users);
    expect(cast.ratings).toEqual([
      { user: "me", item: "i-sake", score: 4.5 },
      { user: "me", item: "i-tea", score: 4 },
    ]);
    expect(cast.items.map((i) => i.type).sort()).toEqual([
      "beer",
      "sake",
      "tea",
    ]);
    expect(cast.favorites).toEqual([
      { user: "me", item: "i-fav" },
      { user: "me", item: "i-tea" },
    ]);
    expect(cast.wantToTry).toEqual([
      { user: "me", kind: "place", id: "p-1" },
      { user: "me", kind: "recipe", id: "r-1" },
      { user: "me", kind: "sake", id: "i-sake" },
    ]);
    expect(cast.places).toEqual([{ id: "p-1", name: "Bar" }]);
    expect(cast.recipes).toEqual([{ id: "r-1", name: "Sour" }]);
    expect(cast.counts.favorites).toBe(2);
    expect(cast.counts.wantToTry).toBe(3);
  });

  it("marks a wine with a null vintage NV, and neither a dated wine nor a beer (H-54)", async () => {
    const nv = { id: "i-nv", type: "WINE", name: "Brut", vintage: null };
    const dated = {
      id: "i-19",
      type: "WINE",
      name: "Zin",
      vintage: "2019-01-01",
    };
    const beer = { id: "i-beer", type: "BEER", name: "Saison" };
    script("me@x.test", { id: "u-me", rated: [nv, dated, beer] });
    script("test@x.test", { id: "u-test" });
    const cast = await exportCast("f", "2026-11-20", users);
    const byId = new Map(cast.items.map((i) => [i.id, i]));
    expect(byId.get("i-nv")).toMatchObject({ nv: true });
    expect(byId.get("i-nv")).not.toHaveProperty("vintage");
    expect(byId.get("i-19")).toMatchObject({ vintage: 2019 });
    expect(byId.get("i-19")).not.toHaveProperty("nv");
    expect(byId.get("i-beer")).not.toHaveProperty("nv");
  });

  it("exports the makers index by name, an empty maker included (FI-14 brand-empty)", async () => {
    script("me@x.test", {
      id: "u-me",
      brands: [
        { id: "b-2", name: "Zeta Cellars" },
        { id: "b-1", name: "Alder Distilling" },
      ],
    });
    script("test@x.test", { id: "u-test" });
    const cast = await exportCast("f", "2026-11-20", users);
    expect(cast.brands).toEqual([
      { id: "b-1", name: "Alder Distilling" },
      { id: "b-2", name: "Zeta Cellars" },
    ]);
    expect(cast.counts.brands).toBe(2);
  });

  it("lists tier-listed places, not only place interactions, once each (C-2)", async () => {
    script("me@x.test", {
      id: "u-me",
      interactions: [{ place: { id: "p-saved", name: "Saved Bar" } }],
      tierEntries: [
        tierEntry(5, 0, { place: { id: "p-ranked", name: "Ranked Cafe" } }),
        tierEntry(5, 1, { place: { id: "p-saved", name: "Saved Bar" } }),
        tierEntry(4, 0, {
          item: { id: "i-1", type: "WINE", name: "Red", brands: null },
        }),
      ],
    });
    script("test@x.test", { id: "u-test" });
    const cast = await exportCast("f", "2026-11-20", users);
    expect(cast.places).toEqual([
      { id: "p-ranked", name: "Ranked Cafe" },
      { id: "p-saved", name: "Saved Bar" },
    ]);
    expect(cast.counts.places).toBe(2);
    expect(cast.items.map((i) => i.id)).toEqual(["i-1"]);
  });

  it("exports each user's menu scans, oldest first, and an empty list when there are none (H-8)", async () => {
    script("me@x.test", {
      id: "u-me",
      scans: [
        {
          id: "s-2",
          createdAt: "2026-11-02T00:00:00Z",
          scannedAt: null,
          processingStatus: "failed",
        },
        {
          id: "s-1",
          createdAt: "2026-11-05T00:00:00Z",
          scannedAt: "2026-11-01T00:00:00Z",
          processingStatus: "completed",
        },
      ],
    });
    script("test@x.test", {
      id: "u-test",
      scans: [{ id: "s-3", createdAt: "2026-11-03T00:00:00Z" }],
    });
    const cast = await exportCast("f", "2026-11-20", users);
    expect(cast.scans).toEqual([
      {
        id: "s-1",
        owner: "me",
        status: "completed",
        createdAt: "2026-11-01T00:00:00Z",
      },
      {
        id: "s-2",
        owner: "me",
        status: "failed",
        createdAt: "2026-11-02T00:00:00Z",
      },
      { id: "s-3", owner: "test", createdAt: "2026-11-03T00:00:00Z" },
    ]);
    expect(cast.counts.scans).toBe(3);
    const named = castByName(cast) as { scans: { id: string }[] };
    expect(named.scans.map((s) => s.id).sort()).toEqual([
      "scan:me:0",
      "scan:me:1",
      "scan:test:0",
    ]);

    script("me@x.test", { id: "u-me" });
    script("test@x.test", { id: "u-test" });
    expect((await exportCast("f", "2026-11-20", users)).scans).toEqual([]);
  });
});
