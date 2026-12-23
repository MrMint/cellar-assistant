/**
 * DSA-91, Cellars-desktop `item-bottle`: "This bottle"'s Move. It offers
 * only your other cellars, never a finished bottle, and its write cannot
 * land anywhere else.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/beers/i" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const realAuth = { ...(await import("@/lib/api/auth-client")) };
mock.module("@/lib/api/auth-client", () => ({
  ...realAuth,
  useSession: () => ({ session: { user: { id: "me" } }, status: "ready" }),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, back: () => {} }),
  usePathname: () => "/beers/i",
  useSearchParams: () => new URLSearchParams(),
}));

const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Provider } = await import("urql");
const { makeApiClient } = await import("@/lib/api/urql-client");
const { moveFromDialog, ThisBottleDialog, thisBottleMoveTargets } =
  await import("./ThisBottleDialog");

const cellars = [
  { id: "home", name: "Home" },
  { id: "office", name: "Office" },
];
const bottle = { id: "b1", cellarId: "home", emptyAt: null };

describe("This bottle's Move", () => {
  test("offers your other cellars, not the bottle's own", () => {
    assert.deepEqual(thisBottleMoveTargets(cellars, bottle), [
      { id: "office", name: "Office" },
    ]);
  });

  test("a finished bottle offers no move", () => {
    assert.deepEqual(
      thisBottleMoveTargets(cellars, { ...bottle, emptyAt: "2026-01-01" }),
      [],
    );
  });

  test("a move to a cellar that is not one of yours sends nothing", async () => {
    const sent: unknown[] = [];
    const update = async (vars: unknown) => {
      sent.push(vars);
      return { data: undefined, error: undefined } as never;
    };
    const result = await moveFromDialog(update, {
      bottle,
      to: "someone-elses",
      cellars,
    });
    assert.equal(result.ok, false);
    assert.deepEqual(sent, []);
  });

  test("a move of a finished bottle sends nothing", async () => {
    const sent: unknown[] = [];
    const update = async (vars: unknown) => {
      sent.push(vars);
      return { data: undefined, error: undefined } as never;
    };
    const result = await moveFromDialog(update, {
      bottle: { ...bottle, emptyAt: "2026-01-01" },
      to: "office",
      cellars,
    });
    assert.equal(result.ok, false);
    assert.deepEqual(sent, []);
  });

  test("a move to one of your other cellars sends the bottle's cellar", async () => {
    const sent: unknown[] = [];
    const update = async (vars: unknown) => {
      sent.push(vars);
      return {
        data: { updateCellarItem: { __typename: "CellarItem" } },
        error: undefined,
      } as never;
    };
    const result = await moveFromDialog(update, {
      bottle,
      to: "office",
      cellars,
    });
    assert.equal(result.ok, true);
    assert.deepEqual(sent, [
      { cellarId: "home", cellarItemId: "b1", input: { cellarId: "office" } },
    ]);
  });
});

/** H-172: each opening shows this bottle as the server has it now. */
describe("what This bottle opens on (H-172)", () => {
  type Stored = { location: string; percentageRemaining: number };
  let stored: Record<string, Stored> = {};
  let refuse = false;
  let gone = false;
  const wrote: Record<string, unknown>[] = [];
  const item = (id: string) => ({
    __typename: "CellarItem",
    id,
    openAt: "2026-01-02T00:00:00Z",
    emptyAt: null,
    packagedOn: null,
    acquiredOn: "2026-01-01",
    drinkFrom: null,
    drinkUntil: null,
    priceAmount: null,
    priceCurrency: null,
    item: {
      __typename: "Beer",
      id: "i",
      type: "BEER",
      beerStyle: null,
    },
    ...stored[id],
  });
  const serve = async (_url: unknown, init?: RequestInit) => {
    const { query, variables: v } = JSON.parse(String(init?.body));
    let data: object;
    if (query.includes("mutation")) {
      wrote.push(v);
      if (!refuse) Object.assign(stored[v.cellarItemId] ?? {}, v.input);
      data = {
        updateCellarItem: refuse
          ? {
              __typename: "ForbiddenError",
              code: "FORBIDDEN",
              message: "Not yours",
              reason: null,
              retryAt: null,
            }
          : item(v.cellarItemId),
      };
    } else {
      data = {
        cellar: {
          __typename: "Cellar",
          id: v.cellarId,
          item: gone ? null : item(v.cellarItemId),
        },
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
    return new Response(JSON.stringify({ data }), {
      headers: { "content-type": "application/json" },
    });
  };
  let show: (open: boolean) => void = () => {};
  let pick: (id: string) => void = () => {};
  const Page = () => {
    const [open, setOpen] = useState(false);
    const [id, setId] = useState("b1");
    show = setOpen;
    pick = setId;
    return (
      <ThisBottleDialog
        open={open}
        onOpenChange={setOpen}
        itemType="BEER"
        bottle={{
          id,
          cellarId: "home",
          cellarName: "Home",
          emptyAt: null,
          // The page's own answer: older than a pour elsewhere.
          percentageRemaining: 100,
        }}
      />
    );
  };
  let root: ReturnType<typeof createRoot>;
  beforeEach(async () => {
    window.sessionStorage.clear();
    stored = {
      b1: { location: "Shelf 1", percentageRemaining: 100 },
      b2: { location: "Shelf 2", percentageRemaining: 100 },
    };
    refuse = false;
    gone = false;
    wrote.length = 0;
    const { client } = makeApiClient({ fetch: serve as typeof fetch });
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await act(async () =>
      root.render(
        <Provider value={client}>
          <Page />
        </Provider>,
      ),
    );
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = "";
  });
  const place = () =>
    [...document.querySelectorAll<HTMLInputElement>("form input")].find(
      (input) => /^(Shelf|Mine)/.test(input.value),
    );
  const until = async (what: string, done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i += 1) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    }
    assert.ok(done(), `${what}: ${document.body.textContent}`);
  };
  const open = async () => {
    await act(async () => show(true));
    assert.equal(place(), undefined, "no form before this opening's read");
    await until("the form", () => place() !== undefined);
  };
  const write = (text: string) =>
    act(async () => {
      const input = place();
      assert.ok(input);
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(input),
        "value",
      )?.set?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const save = () =>
    act(async () => {
      document
        .querySelector("form")
        ?.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });

  test("changed elsewhere since the last opening: the new place and level", async () => {
    await open();
    assert.equal(place()?.value, "Shelf 1");
    await act(async () => show(false));
    stored.b1 = { location: "Shelf 9", percentageRemaining: 40 };
    await open();
    assert.equal(place()?.value, "Shelf 9");
    assert.match(document.body.textContent ?? "", /40%/);
    await write("Mine");
    await save();
    await until("the write", () => wrote.length > 0);
    assert.deepEqual(wrote, [
      { cellarId: "home", cellarItemId: "b1", input: { location: "Mine" } },
    ]);
  });

  test("another bottle in the same dialog: its own fields, and its own write", async () => {
    await open();
    await act(async () => show(false));
    await act(async () => pick("b2"));
    await open();
    assert.equal(place()?.value, "Shelf 2");
    await write("Mine");
    await save();
    await until("the write", () => wrote.length > 0);
    assert.equal(wrote[0]?.cellarItemId, "b2");
    assert.equal(stored.b1?.location, "Shelf 1");
  });

  test("somebody else's bottle: refused in words, and nothing is changed", async () => {
    await open();
    refuse = true;
    await write("Mine");
    await save();
    await until("the refusal", () =>
      [...document.querySelectorAll('[role="alert"]')].some(
        (alert) => alert.textContent !== "",
      ),
    );
    assert.equal(stored.b1?.location, "Shelf 1");
    assert.equal(place()?.value, "Mine");
  });

  test("a bottle taken out elsewhere says so rather than its old fields", async () => {
    await open();
    await act(async () => show(false));
    gone = true;
    await act(async () => show(true));
    await until("the reason", () =>
      /Couldn’t load this/.test(document.body.textContent ?? ""),
    );
    assert.equal(place(), undefined);
  });
});
