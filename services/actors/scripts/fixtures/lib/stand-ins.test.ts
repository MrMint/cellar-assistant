/**
 * The stand-in loader writes nothing unless every stand-in resolves to a wine (phase 5A seed):
 * a renamed or missing item fails the stage before the first upload, never half-attaches.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const writes: string[] = [];
vi.mock("./api.ts", () => ({
  fixtureId: (k: string) => k,
  gql: (s: TemplateStringsArray) => s.join(""),
  run: vi.fn(
    async (_email: string, doc: string, vars: Record<string, unknown>) => {
      writes.push(`${/mutation (\w+)/.exec(doc)?.[1]} ${JSON.stringify(vars)}`);
      return { uploadUrl: "http://upload.invalid/x" };
    },
  ),
}));
vi.mock("./db.ts", () => ({
  exists: vi.fn(async () => true),
  sql: () => "",
}));

const { loadStandIns, STAND_INS } = await import("./photos.ts");

beforeEach(() => {
  writes.length = 0;
});

describe("loadStandIns", () => {
  it("attaches each stand-in to the item its name resolves to", async () => {
    const n = await loadStandIns("me@x", (name) => ({
      id: `id:${name}`,
      type: "WINE",
    }));
    expect(n).toBe(STAND_INS.length);
    expect(writes).toHaveLength(STAND_INS.length);
    expect(writes[0]).toContain(`"itemId":"id:${STAND_INS[0]?.name}"`);
    expect(writes[0]).toContain(
      `"fileId":"photo:stand-in:${STAND_INS[0]?.name}"`,
    );
  });

  it("writes nothing when the last name does not resolve", async () => {
    const last = STAND_INS.at(-1)?.name;
    await expect(
      loadStandIns("me@x", (name) =>
        name === last ? undefined : { id: `id:${name}`, type: "WINE" },
      ),
    ).rejects.toThrow(/unknown item/);
    expect(writes).toEqual([]);
  });

  it("writes nothing when a name resolves to an item of another type", async () => {
    await expect(
      loadStandIns("me@x", (name) => ({
        id: `id:${name}`,
        type: name === STAND_INS.at(-1)?.name ? "BEER" : "WINE",
      })),
    ).rejects.toThrow(/not a wine/);
    expect(writes).toEqual([]);
  });
});
