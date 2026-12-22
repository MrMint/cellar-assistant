import { describe, expect, test } from "bun:test";
import { withHome } from "./addable-cellars";
import { defaultCaptureCellarId, homeCellarIdOf } from "./home-cellar";
import { LAST_CELLAR_KEY, lastCellarNow, rememberLastCellar } from "./where";

const node = (
  id: string,
  createdAt: string,
  itemCount: number,
  createdById = "me",
) => ({ id, createdAt, itemCount, createdById });

describe("the home cellar (FR-27, F-188)", () => {
  test("the oldest own cellar that holds anything", () => {
    expect(
      homeCellarIdOf(
        [
          node("racks", "2024-03-01", 4),
          node("empty", "2023-01-01", 0),
          node("home", "2023-06-01", 20),
          node("friends", "2022-01-01", 9, "friend"),
        ],
        "me",
      ),
    ).toBe("home");
  });

  test("else the oldest own cellar; none without a viewer", () => {
    const nodes = [node("b", "2024-01-01", 0), node("a", "2023-01-01", 0)];
    expect(homeCellarIdOf(nodes, "me")).toBe("a");
    expect(homeCellarIdOf(nodes, null)).toBeUndefined();
  });

  test("capture defaults to home, not the first or the last used", () => {
    const cellars = withHome(
      [
        { id: "racks", name: "Basement Racks" },
        { id: "home", name: "Home Cellar" },
      ],
      "home",
    );
    expect(cellars.map((cellar) => cellar.home === true)).toEqual([
      false,
      true,
    ]);
    expect(defaultCaptureCellarId(cellars)).toBe("home");
    expect(defaultCaptureCellarId([{ id: "only" }])).toBe("only");
    expect(defaultCaptureCellarId([])).toBeNull();
  });
});

describe("the last cellar counts for this visit only (CAPTURE-35)", () => {
  const memory = () => {
    const kept = new Map<string, string>();
    return {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    };
  };
  const install = (name: "localStorage" | "sessionStorage") => {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: memory(),
    });
  };

  test("a cellar visited in another session is not where a bottle goes now", () => {
    install("localStorage");
    install("sessionStorage");
    rememberLastCellar("racks");
    expect(lastCellarNow()).toBe("racks");
    // The app is closed and opened again: the session is new.
    install("sessionStorage");
    expect(localStorage.getItem(LAST_CELLAR_KEY)).toBe("racks");
    expect(lastCellarNow()).toBeNull();
    // Visiting the same cellar again counts.
    rememberLastCellar("racks");
    expect(lastCellarNow()).toBe("racks");
  });
});
