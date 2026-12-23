/**
 * The Pour sheet in a DOM (happy-dom, X03), over a stubbed `fetch` so what
 * each tap *sends* is the assertion: the level is a slider that a glass
 * preset moves; a pour logs the drink and then sets the level (opening a
 * sealed bottle); its Undo deletes the log and puts the bottle back; the
 * last pour asks "Finished it?" instead of writing a level; and who and
 * when are not asked here (RA-14): they are the Check in sheet's.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let changes = 0;
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
  }),
  usePathname: () => "/cellars/c1",
  useSearchParams: () => new URLSearchParams(),
}));

/** A phone: no min-width query matches; motion is not reduced. */
// The viewport's width: a phone unless a test says desktop.
let width = 390;
const turned = new Set<() => void>();
window.matchMedia = ((query: string) => {
  const min = /min-width:\s*(\d+)px/.exec(query);
  return {
    matches: min !== null && width >= Number(min[1]),
    media: query,
    onchange: null,
    addEventListener: (
      _: string,
      heard: (event: { matches: boolean }) => void,
    ) => {
      turned.add(() =>
        heard({ matches: min !== null && width >= Number(min[1]) }),
      );
    },
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
}) as typeof window.matchMedia;

const POURED_AT = "2026-10-08T19:30:00.000Z";

type Sent = { operationName: string; variables: Record<string, unknown> };
const sent: Sent[] = [];
/** One test's answers over the defaults: a value, or one built from variables. */
let override: Record<string, unknown> = {};
/** Who `/api/auth/get-session` says is signed in (F-57). */
let viewer: string | null = "me";
/** The bottle as the server holds it, which refuses a write from another level. */
type Stored = {
  __typename: "CellarItem";
  id: string;
  percentageRemaining: number;
  openAt: string | null;
  emptyAt: string | null;
};
let stored: Stored | null = null;
const poured = (v: Record<string, unknown>) => {
  const conflict = (code: string, reason: string | null) => ({
    __typename: code === "CONFLICT" ? "ConflictError" : "NotFoundError",
    code,
    reason,
    retryAt: null,
    message: "no",
  });
  if (stored === null) return conflict("NOT_FOUND", null);
  if (stored.emptyAt !== null) return conflict("CONFLICT", "BOTTLE_FINISHED");
  if (v.expectedPercentage !== stored.percentageRemaining) {
    return conflict("CONFLICT", "LEVEL_CHANGED");
  }
  stored.percentageRemaining = Number(v.percentageRemaining);
  if (v.openAt === null) stored.openAt = null;
  else stored.openAt ??= (v.openAt as string | undefined) ?? null;
  return { ...stored };
};
globalThis.fetch = (async (url: unknown, init?: { body?: unknown }) => {
  if (String(url).includes("/get-session")) {
    const session =
      viewer === null
        ? null
        : {
            user: {
              id: viewer,
              email: `${viewer}@example.com`,
              emailVerified: true,
              name: viewer,
              image: null,
              role: "user",
            },
            session: { id: `s-${viewer}`, expiresAt: "2099-01-01T00:00:00Z" },
          };
    return new Response(JSON.stringify(session), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  // urql sends a query as a GET (its parameters in the URL) and a mutation
  // as a POST body.
  const params = new URL(String(url), "http://localhost").searchParams;
  const body = (
    init?.body === undefined
      ? {
          query: params.get("query") ?? undefined,
          operationName: params.get("operationName") ?? undefined,
          variables: JSON.parse(params.get("variables") ?? "{}"),
        }
      : JSON.parse(String(init.body))
  ) as {
    query?: string;
    operationName?: string;
    variables?: Record<string, unknown>;
  };
  const operationName =
    body.operationName ??
    /(?:mutation|query)\s+(\w+)/.exec(body.query ?? "")?.[1] ??
    "";
  const variables = body.variables ?? {};
  sent.push({ operationName, variables });
  const answers: Record<string, unknown> = {
    // Rate it reads the check-in before it saves (VJ-4).
    ItemDrinkLog: {
      item: {
        __typename: "QueryItemSuccess",
        data: {
          __typename: "Wine",
          id: variables.itemId,
          checkIns: { totalCount: 0, edges: [] },
        },
      },
    },
    LogDrink: {
      logDrink: {
        __typename: "LoggedDrinkPayload",
        drinkerCount: 1,
        entryIds: [variables.id],
        entry: {
          __typename: "ItemCheckIn",
          id: variables.id,
          createdAt: POURED_AT,
          score: null,
          note: null,
          tags: [],
          isMine: true,
          canRemove: true,
          fromCellar: true,
          userId: "me",
          createdById: "me",
          companionIds: [],
          user: null,
          companions: { edges: [] },
          place: null,
          photo: null,
        },
      },
    },
    SetCellarItemPercentage: { setCellarItemPercentage: poured(variables) },
    PourBottleLevel: {
      cellar: {
        __typename: "Cellar",
        id: variables.cellarId,
        item: stored === null ? null : { ...stored },
      },
    },
    DeleteDrinkLog: {
      deleteDrinkLog: {
        __typename: "DeletedDrinkLogPayload",
        ids: [variables.id],
      },
    },
    EmptyCellarItem: {
      emptyCellarItem: {
        __typename: "CellarItem",
        id: variables.cellarItemId,
      },
    },
    PourFollowUp: {
      me: { id: "me" },
      item: {
        __typename: "QueryItemSuccess",
        data: {
          __typename: "Wine",
          id: "w1",
          myReview: null,
          tierListEntries: {
            edges: [
              {
                node: {
                  __typename: "TierListItem",
                  id: "e1",
                  band: 3,
                  tierList: {
                    __typename: "TierList",
                    id: "t1",
                    name: "Best reds",
                    createdById: "me",
                  },
                },
              },
              {
                node: {
                  __typename: "TierListItem",
                  id: "e9",
                  band: 1,
                  tierList: {
                    __typename: "TierList",
                    id: "t9",
                    name: "Sam's list",
                    createdById: "sam",
                  },
                },
              },
            ],
          },
        },
      },
    },
    AddItemReview: {
      addItemReview: {
        __typename: "ItemReview",
        id: "r1",
        itemId: "w1",
        itemType: "WINE",
        score: 5,
        text: null,
        userId: "me",
        createdAt: POURED_AT,
        updatedAt: POURED_AT,
      },
    },
    PourTierListBand: {
      tierList: {
        __typename: "TierList",
        id: "t1",
        items: {
          pageInfo: { hasNextPage: false },
          edges: [
            {
              node: {
                __typename: "TierListItem",
                id: "e1",
                band: 3,
                position: 0,
              },
            },
            {
              node: {
                __typename: "TierListItem",
                id: "e5",
                band: 5,
                position: 1,
              },
            },
            {
              node: {
                __typename: "TierListItem",
                id: "e4",
                band: 5,
                position: 0,
              },
            },
          ],
        },
      },
    },
    ReorderBand: {
      reorderTierListBand: {
        __typename: "ReorderBandPayload",
        band: 5,
        seq: 6,
      },
    },
    // Another device made the same move just after: its edit is on top (H-30).
    PourTierListHistory: {
      tierList: {
        __typename: "TierList",
        id: "t1",
        editHistory: {
          __typename: "TierListEditHistory",
          undo: {
            __typename: "TierListEdit",
            seq: 7,
            kind: "MOVE",
            fromBand: 3,
            toBand: 5,
          },
        },
      },
    },
    MyFriends: {
      myFriends: {
        __typename: "FriendConnection",
        edges: [
          {
            node: {
              user: { id: "sam", displayName: "Sam", avatarUrl: null },
            },
          },
        ],
      },
    },
  };
  if (operationName in override) {
    const given = override[operationName];
    const answer =
      typeof given === "function"
        ? await (given as (v: Record<string, unknown>) => unknown)(variables)
        : given;
    return new Response(JSON.stringify(answer), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  return new Response(JSON.stringify({ data: answers[operationName] ?? {} }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const React = await import("react");
const { act } = React;
type ReactNode = import("react").ReactNode;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { PourSheet } = await import("./PourSheet");
const { Toaster } = await import("@/components/app/Toaster");

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  requestPolicy: "network-only",
});

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const render = async (node: ReactNode) => {
  await act(async () =>
    root.render(<Provider value={client}>{node}</Provider>),
  );
};
const flush = async (ms = 0) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};
const button = (name: string | RegExp) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => {
    const text = b.textContent?.trim() ?? "";
    return typeof name === "string"
      ? text === name || b.getAttribute("aria-label") === name
      : name.test(text);
  });
const click = async (el: Element | null | undefined) => {
  assert.ok(el, "element to click exists");
  await act(async () => {
    (el as HTMLElement).click();
  });
};
const slider = () => {
  const found = document.querySelector<HTMLElement>('[role="slider"]');
  assert.ok(found, "the level is a slider");
  return found;
};
const ops = (name: string) => sent.filter((s) => s.operationName === name);

let closes = 0;
const sheet = (bottle: {
  start?: "rate";
  percentageRemaining: number;
  openAt: string | null;
}) => {
  const { start: _start, ...held } = bottle;
  stored ??= { __typename: "CellarItem", id: "b1", emptyAt: null, ...held };
  return (
    <>
      <PourSheet
        open
        onOpenChange={(next) => {
          if (!next) closes += 1;
        }}
        bottle={{ cellarId: "c1", cellarItemId: "b1", ...bottle }}
        subject={{ itemType: "WINE", itemId: "w1", itemName: "Barolo 2016" }}
        friends={[{ id: "sam", displayName: "Sam", avatarUrl: null }]}
        onChanged={() => {
          changes += 1;
        }}
      />
      <Toaster />
    </>
  );
};

beforeEach(() => {
  stored = null;
  width = 390;
  sent.length = 0;
  changes = 0;
  closes = 0;
  viewer = "me";
  override = {};
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("PourSheet", () => {
  test("starts on a glass; presets and keys move the level", async () => {
    await render(
      sheet({ percentageRemaining: 60, openAt: "2026-10-01T00:00:00Z" }),
    );
    await flush(20);
    assert.equal(slider().getAttribute("aria-valuenow"), "40");
    assert.equal(slider().getAttribute("aria-valuemax"), "60");
    assert.equal(
      slider().getAttribute("aria-valuetext"),
      "40% left, pouring 20%",
    );
    assert.ok(button("Pour 150 ml"), "the button names the glass");
    // Q-63: a slider that reads as a number, not a bottle picture.
    assert.equal(slider().getAttribute("aria-label"), "Level after this pour");
    assert.equal(document.querySelector('[data-slot="pour-container"]'), null);
    // The pour in its unit.
    assert.match(document.body.textContent ?? "", /left · pouring 150 ml/);
    assert.equal(
      document
        .querySelector('[data-preset="glass"]')
        ?.getAttribute("aria-checked"),
      "true",
    );

    await click(document.querySelector('[data-preset="taste"]'));
    assert.equal(slider().getAttribute("aria-valuenow"), "50");
    assert.ok(button("Pour 75 ml"));

    await click(document.querySelector('[data-preset="rest"]'));
    assert.equal(slider().getAttribute("aria-valuenow"), "0");
    assert.ok(button("Pour the last of it"));

    await act(async () => {
      slider().dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
      );
    });
    assert.equal(slider().getAttribute("aria-valuenow"), "1");
    await act(async () => {
      slider().dispatchEvent(
        new KeyboardEvent("keydown", { key: "End", bubbles: true }),
      );
    });
    // Back where it was: nothing to pour, so nothing to press.
    assert.equal(slider().getAttribute("aria-valuenow"), "60");
    assert.equal(button("Pour")?.disabled, true);
  });

  test("the first pour logs it, then opens the bottle at the pour's time; Undo reverses both", async () => {
    await render(sheet({ percentageRemaining: 100, openAt: null }));
    await flush(20);
    await click(button("Pour 150 ml"));
    await flush(50);

    const [log] = ops("LogDrink");
    assert.ok(log, "logDrink was sent");
    assert.deepEqual(log.variables.input, {
      item: { type: "WINE", id: "w1" },
      bottle: { cellarId: "c1", cellarItemId: "b1" },
    });
    const [level] = ops("SetCellarItemPercentage");
    assert.ok(level, "then the level");
    assert.deepEqual(level.variables, {
      cellarId: "c1",
      cellarItemId: "b1",
      percentageRemaining: 80,
      expectedPercentage: 100,
      openAt: POURED_AT,
    });
    assert.match(
      document.body.textContent ?? "",
      /Poured and checked in · 80% left/,
    );
    assert.ok(changes > 0, "the page is re-read");

    await click(button("Undo"));
    await flush(50);
    assert.deepEqual(ops("DeleteDrinkLog")[0]?.variables, {
      id: log.variables.id,
    });
    assert.equal(stored?.percentageRemaining, 100);
    assert.equal(stored?.openAt, null);
  });

  test("the last pour writes 0% and closes with Undo; Finished it? is the card's, not the sheet's (FI2-7)", async () => {
    await render(
      sheet({ percentageRemaining: 15, openAt: "2026-10-01T00:00:00Z" }),
    );
    await flush(20);
    // 15% is less than a glass: the sheet starts on the last of it.
    assert.equal(slider().getAttribute("aria-valuenow"), "0");
    await click(button("Pour the last of it"));
    await flush(50);
    assert.equal(ops("LogDrink").length, 1);
    assert.deepEqual(
      ops("SetCellarItemPercentage")[0]?.variables,
      {
        cellarId: "c1",
        cellarItemId: "b1",
        percentageRemaining: 0,
        expectedPercentage: 15,
      },
      "this bottle's level, at 0, so the card behind is not stale",
    );
    assert.equal(ops("EmptyCellarItem").length, 0, "never finished here");
    assert.doesNotMatch(document.body.textContent ?? "", /Finished it\?/);
    assert.equal(button("Not yet"), undefined);
    assert.ok(closes > 0, "the sheet closes");
    assert.ok(changes > 0, "the page is re-read");
    assert.match(
      document.body.textContent ?? "",
      /Poured the rest and checked in/,
    );

    await click(button("Undo"));
    await flush(50);
    assert.equal(ops("DeleteDrinkLog").length, 1);
    assert.equal(stored?.percentageRemaining, 15);
  });

  test("Rate it on the toast rates the pour's own check-in (ITEM-11)", async () => {
    await render(sheet({ percentageRemaining: 100, openAt: null }));
    await flush(20);
    await click(button("Pour 150 ml"));
    await flush(50);
    const [log] = ops("LogDrink");
    await click(
      [...document.querySelectorAll("button")].find((b) =>
        /Rate it: /.test(b.textContent ?? ""),
      ),
    );
    await flush(50);
    await click(document.querySelector('input[aria-label^="4 stars,"]'));
    await click(button("Save"));
    await flush(50);
    assert.deepEqual(ops("UpdateDrinkLog")[0]?.variables, {
      id: log?.variables.id,
      input: { score: 4 },
    });
    assert.equal(ops("LogDrink").length, 1, "no second entry");
  });

  test("R-252: a flavor being typed after Rate it is kept as the phone is turned", async () => {
    const anchor = document.body.appendChild(document.createElement("button"));
    // The bottle as the server holds it.
    sheet({ percentageRemaining: 100, openAt: null });
    function Bottle() {
      const [open, setOpen] = React.useState(true);
      return (
        <PourSheet
          open={open}
          onOpenChange={setOpen}
          bottle={{
            cellarId: "c1",
            cellarItemId: "b1",
            percentageRemaining: 100,
            openAt: null,
            anchor,
          }}
          subject={{ itemType: "WINE", itemId: "w1", itemName: "Barolo 2016" }}
        />
      );
    }
    await render(
      <>
        <Bottle />
        <Toaster />
      </>,
    );
    await flush(20);
    await click(button("Pour 150 ml"));
    await flush(50);
    await click(
      [...document.querySelectorAll("button")].find((b) =>
        /Rate it: /.test(b.textContent ?? ""),
      ),
    );
    await flush(50);
    await click(button("Add flavor"));
    const flavor = () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-label="Add flavor"]',
      );
    const field = flavor();
    assert.ok(field);
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(field),
        "value",
      )?.set?.call(field, "Leather");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    for (const px of [932, 390]) {
      width = px;
      await act(async () => {
        for (const tell of turned) tell();
      });
      await flush(40);
      assert.equal(flavor()?.value, "Leather", `${px}`);
    }
  });

  test("a bottle at 0% that was never finished pours the last of it", async () => {
    await render(
      sheet({ percentageRemaining: 0, openAt: "2026-10-01T00:00:00Z" }),
    );
    await flush(20);
    const pour = button("Pour the last of it");
    assert.equal(pour?.disabled, false);
    await click(pour);
    await flush(50);
    assert.equal(ops("LogDrink").length, 1);
    assert.equal(stored?.percentageRemaining, 0);
    assert.equal(ops("SetCellarItemPercentage").length, 1);
  });

  test("VC-3: the sheet starts from the level the bottle is at now", async () => {
    const node = sheet({ percentageRemaining: 100, openAt: null });
    stored = {
      __typename: "CellarItem",
      id: "b1",
      percentageRemaining: 80,
      openAt: "2026-10-01T00:00:00Z",
      emptyAt: null,
    };
    await render(node);
    await flush(20);
    assert.equal(slider().getAttribute("aria-valuemax"), "80");
    assert.equal(slider().getAttribute("aria-valuenow"), "60");
  });

  test("VC-3: a pour made while the sheet was open keeps its glass, and Undo gives back only this one", async () => {
    await render(
      sheet({ percentageRemaining: 100, openAt: "2026-10-01T00:00:00Z" }),
    );
    await flush(20);
    assert.ok(stored);
    stored.percentageRemaining = 80;
    await click(button("Pour 150 ml"));
    await flush(50);
    assert.equal(stored.percentageRemaining, 60);
    assert.equal(ops("LogDrink").length, 1, "one check-in for the one pour");
    assert.match(document.body.textContent ?? "", /60% left/);
    await click(button("Undo"));
    await flush(50);
    assert.equal(stored.percentageRemaining, 80);
    assert.match(document.body.textContent ?? "", /Pour undone/);
  });

  test("VC-3: Undo on a bottle finished since says so and leaves it finished", async () => {
    await render(
      sheet({ percentageRemaining: 15, openAt: "2026-10-01T00:00:00Z" }),
    );
    await flush(20);
    await click(button("Pour the last of it"));
    await flush(50);
    assert.ok(stored);
    stored.emptyAt = POURED_AT;
    await click(button("Undo"));
    await flush(50);
    assert.equal(stored.percentageRemaining, 0);
    assert.match(document.body.textContent ?? "", /was finished since/);
  });

  for (const [since, words] of [
    ["finished", /Checked in.*finished since, so its level stayed as it is/],
    ["taken out of the cellar", /Checked in.*isn’t in the cellar any more/],
  ] as const) {
    test(`R-133: a pour on a bottle ${since} while the sheet was open closes, says it checked in, and Undo takes back only that`, async () => {
      await render(
        sheet({ percentageRemaining: 60, openAt: "2026-10-01T00:00:00Z" }),
      );
      await flush(20);
      assert.ok(stored);
      if (since === "finished") stored.emptyAt = POURED_AT;
      else stored = null;
      await click(button("Pour 150 ml"));
      await flush(50);
      assert.ok(closes > 0, "the sheet stayed open");
      const toast = document.querySelector("[data-sonner-toast]");
      assert.match(toast?.textContent ?? "", words);
      const [log] = ops("LogDrink");
      const writes = ops("SetCellarItemPercentage").length;
      await click(button("Undo"));
      await flush(50);
      assert.deepEqual(
        ops("DeleteDrinkLog").map((o) => o.variables),
        [{ id: log?.variables.id }],
      );
      assert.equal(
        ops("SetCellarItemPercentage").length,
        writes,
        "Undo wrote a level",
      );
      assert.match(document.body.textContent ?? "", /Check-in removed/);
    });
  }

  test("R-133: a bottle found finished as the sheet opens saves nothing and says so there", async () => {
    stored = {
      __typename: "CellarItem",
      id: "b1",
      percentageRemaining: 60,
      openAt: null,
      emptyAt: POURED_AT,
    };
    await render(sheet({ percentageRemaining: 60, openAt: null }));
    await flush(20);
    assert.match(
      document.querySelector('[data-slot="pour-level-error"]')?.textContent ??
        "",
      /finished since, so there is no level to change/,
    );
    assert.equal(button("Try again")?.disabled, true);
    assert.equal(ops("LogDrink").length, 0);
    assert.equal(closes, 0);
  });

  test("a failed level says so inline and the primary becomes Try again (FI2-20)", async () => {
    override = {
      SetCellarItemPercentage: { errors: [{ message: "offline" }] },
    };
    await render(
      sheet({ percentageRemaining: 60, openAt: "2026-10-01T00:00:00Z" }),
    );
    await flush(20);
    await click(button("Pour 150 ml"));
    await flush(50);
    const line = document.querySelector('[data-slot="pour-level-error"]');
    assert.equal(line?.textContent?.trim(), "The level didn’t save.");
    assert.equal(line?.getAttribute("role"), "alert");
    assert.ok(button("Try again"), "the primary is Try again");
    assert.equal(button("Pour 150 ml"), undefined);
    assert.equal(closes, 0);

    // Try again is the same log (its id), then the level.
    override = {};
    await click(button("Try again"));
    await flush(50);
    const logs = ops("LogDrink");
    assert.equal(logs.length, 2);
    assert.equal(logs[0]?.variables.id, logs[1]?.variables.id);
    assert.ok(closes > 0);
  });

  test("a failed log says the same line, never a boxed server error (FI2-20)", async () => {
    override = { LogDrink: { errors: [{ message: "offline" }] } };
    await render(
      sheet({ percentageRemaining: 15, openAt: "2026-10-01T00:00:00Z" }),
    );
    await flush(20);
    await click(button("Pour the last of it"));
    await flush(50);
    assert.match(document.body.textContent ?? "", /The level didn’t save\./);
    assert.doesNotMatch(document.body.textContent ?? "", /offline/);
    assert.ok(button("Try again"));
    assert.equal(ops("SetCellarItemPercentage").length, 0);
  });

  test("the slider is the board's: ink fill and a white ringed thumb, no type hue (FI2-26)", async () => {
    await render(
      sheet({ percentageRemaining: 100, openAt: "2026-10-01T00:00:00Z" }),
    );
    await flush(20);
    const level = document.querySelector('[data-slot="pour-level"]');
    const markup = level?.outerHTML ?? "";
    assert.match(markup, /\bbg-ink-2\b/, "ink fill");
    assert.doesNotMatch(markup, /bg-type-/);
    assert.match(slider().className, /\bbg-on-glass\b/);
    assert.match(slider().className, /0_0_0_1px/, "ringed");
    assert.doesNotMatch(slider().className, /\bbg-ink\b/);
  });

  test("unselected amount rows keep a 3:1 outline (W2-5)", async () => {
    await render(
      sheet({ percentageRemaining: 100, openAt: "2026-10-01T00:00:00Z" }),
    );
    await flush(20);
    const rows = [
      ...document.querySelectorAll<HTMLElement>("[data-preset]"),
    ].filter((row) => row.getAttribute("aria-checked") === "false");
    assert.ok(rows.length >= 2);
    for (const row of rows) {
      assert.ok(row.classList.contains("border-edge-2"), row.textContent ?? "");
      assert.equal(row.classList.contains("border-edge"), false);
    }
  });

  test("the Pour sheet asks no who and no when: those are Check in's (RA-14, ITM-57)", async () => {
    window.localStorage.setItem(
      "ca.pour.lastCompanions:me",
      JSON.stringify([{ id: "sam", displayName: "Sam", avatarUrl: null }]),
    );
    await render(
      sheet({ percentageRemaining: 60, openAt: "2026-10-01T00:00:00Z" }),
    );
    await flush(20);
    for (const gone of ["Just me", "me + Sam", "With friends", "Now"])
      assert.equal(button(gone), undefined, `no ${gone}`);
    assert.doesNotMatch(document.body.textContent ?? "", /\bWho\b|\bWhen\b/);
    await click(button("Pour 150 ml"));
    await flush(50);
    const input = ops("LogDrink")[0]?.variables.input as Record<
      string,
      unknown
    >;
    assert.equal("companionIds" in input, false);
    assert.equal("drankAt" in input, false);
  });

  test("opened on rate (the card's Finished): the review, then the band sheet on your own lists", async () => {
    await render(
      sheet({
        start: "rate",
        percentageRemaining: 0,
        openAt: "2026-10-01T00:00:00Z",
      }),
    );
    await flush(80);
    assert.match(document.body.textContent ?? "", /How was it\?/);
    assert.equal(ops("LogDrink").length, 0, "rating logs nothing");
    assert.equal(ops("EmptyCellarItem").length, 0, "the card finished it");

    const five = document.querySelector<HTMLInputElement>(
      'input[type="radio"][value="5"]',
    );
    await click(five);
    // Not rated before: the primary saves what the stars say.
    await click(button("Save 5.0"));
    await flush(80);
    const [review] = ops("AddItemReview");
    const rating = review?.variables.input as { score?: number } | undefined;
    assert.equal(rating?.score, 5, "the rating is the item's review");

    // F2b's band sheet, for the viewer's own list only, showing where the
    // drink really sits (ruling 3): #3 · Good on Best reds, with the counts.
    const sheetEl = document.querySelector('[data-slot="band-sheet"]');
    assert.ok(sheetEl, "the band sheet opens");
    assert.match(document.body.textContent ?? "", /#3 · Good · Best reds/);
    assert.doesNotMatch(document.body.textContent ?? "", /Sam's list/);
    const radios = [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[data-slot="band-sheet"] [role="radio"]',
      ),
    ];
    assert.equal(
      radios.find((r) => r.getAttribute("aria-checked") === "true")
        ?.textContent,
      "Good1 wine",
      "the current band is checked, with its count",
    );
    await click(radios.find((r) => r.textContent?.startsWith("Outstanding")));
    await flush(50);
    assert.deepEqual(ops("ReorderBand")[0]?.variables, {
      tierListId: "t1",
      band: 5,
      orderedIds: ["e4", "e5", "e1"],
      // H5-165: the row that moved, so the list's Undo names it.
      movedId: "e1",
    });

    // Its Undo names the move it made (D4's expectedSeq), never the other
    // device's identical one on top (H-30).
    const toast = [
      ...document.querySelectorAll<HTMLElement>("[data-sonner-toast]"),
    ].find((t) => /Moved to Outstanding · #3 · /.test(t.textContent ?? ""));
    assert.ok(toast, "the move's toast");
    await click(
      [...toast.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "Undo",
      ),
    );
    await flush(50);
    assert.deepEqual(ops("UndoTierListEdit")[0]?.variables, {
      tierListId: "t1",
      expectedSeq: 6,
    });
  });

  test("H-171: How was it? opens on this drink's rating as it is now, never on an older answer", async () => {
    const scores: Record<string, number> = { w1: 2, w2: 3 };
    const changes: Record<string, unknown>[] = [];
    let refuse = false;
    override = {
      PourFollowUp: async (v: Record<string, unknown>) => ({
        data: {
          me: { id: await new Promise((r) => setTimeout(r, 30, "me")) },
          item: {
            __typename: "QueryItemSuccess",
            data: {
              __typename: "Wine",
              id: v.itemId,
              myReview: {
                __typename: "ItemReview",
                id: `r-${v.itemId}`,
                score: scores[String(v.itemId)],
              },
              tierListEntries: { edges: [] },
            },
          },
        },
      }),
      UpdateItemReview: (v: Record<string, unknown>) => {
        changes.push(v);
        return {
          data: {
            updateItemReview: refuse
              ? {
                  __typename: "ForbiddenError",
                  code: "FORBIDDEN",
                  message: "Only its writer can change a rating.",
                }
              : { __typename: "ItemReview", id: v.reviewId, score: 5 },
          },
        };
      },
    };
    const show = (open: boolean, itemId: string) =>
      render(
        <PourSheet
          open={open}
          onOpenChange={() => {}}
          bottle={{
            cellarId: "c1",
            cellarItemId: "b1",
            openAt: null,
            percentageRemaining: 0,
            start: "rate",
          }}
          subject={{ itemType: "WINE", itemId, itemName: itemId }}
        />,
      );
    const waits = async () => {
      assert.doesNotMatch(document.body.textContent ?? "", /you gave it/);
      assert.equal(button(/^Keep /), undefined);
      await flush(80);
    };
    await show(true, "w1");
    await waits();
    assert.ok(button("Keep 2.0"));
    await show(false, "w1");
    scores.w1 = 4;
    await show(true, "w1");
    await waits();
    assert.ok(button("Keep 4.0"));
    await show(false, "w1");
    await show(true, "w2");
    await waits();
    assert.ok(button("Keep 3.0"));

    // Somebody else's: refused in words, and the sheet stays.
    refuse = true;
    await click(document.querySelector('input[type="radio"][value="5"]'));
    await click(button("Save 5.0"));
    await flush(80);
    assert.match(document.body.textContent ?? "", /Only its writer/);
    assert.equal(changes.length, 1);
    assert.equal(changes[0]?.itemId, "w2");
    assert.equal(changes[0]?.reviewId, "r-w2");
  });

  test("a band step that cannot read its list says so and moves on (F-158)", async () => {
    override = { PourTierListBand: { errors: [{ message: "offline" }] } };
    await toBandStep();
    assert.equal(
      document.querySelector('[data-slot="band-sheet"]'),
      null,
      "no band sheet for a list it could not read",
    );
    assert.match(document.body.textContent ?? "", /Couldn’t open Best reds/);
    assert.equal(closes, 1, "the sheet is closed, not left open with nothing");
  });

  test("Remove from list goes at once, with Undo that names the removal (RSH-17)", async () => {
    override = {
      RemoveItemFromTierList: {
        data: {
          removeTierListItem: {
            __typename: "RemovedTierListItem",
            id: "e1",
            seq: 9,
          },
        },
      },
    };
    await toBandStep();
    await click(button("Remove from list"));
    await flush(50);
    assert.doesNotMatch(
      document.body.textContent ?? "",
      /Remove it from Best reds\?/,
      "no confirm: a removal is undoable",
    );
    assert.deepEqual(ops("RemoveItemFromTierList")[0]?.variables, {
      tierListId: "t1",
      id: "e1",
    });
    assert.equal(closes, 1, "the last list done, the pour is done");
    const toast = [
      ...document.querySelectorAll<HTMLElement>("[data-sonner-toast]"),
    ].find((t) => /Removed from Best reds/.test(t.textContent ?? ""));
    assert.ok(toast, "the removal's toast");
    await click(
      [...toast.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "Undo",
      ),
    );
    await flush(50);
    assert.deepEqual(ops("UndoTierListEdit")[0]?.variables, {
      tierListId: "t1",
      expectedSeq: 9,
    });
  });

  test("a removal answered without its edit's number offers no Undo (H-30)", async () => {
    override = {
      RemoveItemFromTierList: {
        data: {
          removeTierListItem: { __typename: "RemovedTierListItem", id: "e1" },
        },
      },
    };
    // An older API: which edit it was is not guessed from the list's history.
    await toBandStep();
    await click(button("Remove from list"));
    await flush(50);
    const toast = [
      ...document.querySelectorAll<HTMLElement>("[data-sonner-toast]"),
    ].find((t) => /Removed from Best reds/.test(t.textContent ?? ""));
    assert.ok(toast);
    assert.equal(
      [...toast.querySelectorAll("button")].some(
        (b) => b.textContent?.trim() === "Undo",
      ),
      false,
    );
  });

  test("keeping it where it is on the first list moves on to the next (F-159)", async () => {
    override = {
      PourFollowUp: { data: followUpOnTwoLists() },
      PourTierListBand: (v: Record<string, unknown>) => ({
        data: {
          tierList: {
            __typename: "TierList",
            id: v.tierListId,
            items: {
              pageInfo: { hasNextPage: false },
              edges: [
                {
                  node: {
                    __typename: "TierListItem",
                    id: v.tierListId === "t1" ? "e1" : "e2",
                    band: 3,
                    position: 0,
                  },
                },
              ],
            },
          },
        },
      }),
    };
    await toBandStep();
    assert.match(document.body.textContent ?? "", /· Best reds/);
    await click(currentBand());
    await flush(50);
    assert.match(document.body.textContent ?? "", /· Weeknight wines/);
    assert.equal(ops("ReorderBand").length, 0, "keeping moves nothing");
    await click(currentBand());
    await flush(30);
    assert.equal(closes, 1);
  });
});

/** The checked band row: "keep it where it is". */
const currentBand = () =>
  document.querySelector<HTMLElement>(
    '[data-slot="band-sheet"] [role="radio"][aria-checked="true"]',
  );

/** Opened on rate (the card's Finished), rate 5: the band step opens. */
const toBandStep = async () => {
  await render(
    sheet({
      start: "rate",
      percentageRemaining: 0,
      openAt: "2026-10-01T00:00:00Z",
    }),
  );
  await flush(80);
  await click(
    document.querySelector<HTMLInputElement>('input[type="radio"][value="5"]'),
  );
  await click(button("Save 5.0"));
  await flush(80);
};

const followUpOnTwoLists = () => ({
  me: { id: "me" },
  item: {
    __typename: "QueryItemSuccess",
    data: {
      __typename: "Wine",
      id: "w1",
      myReview: null,
      tierListEntries: {
        edges: [
          { id: "e1", list: "t1", name: "Best reds" },
          { id: "e2", list: "t2", name: "Weeknight wines" },
        ].map((entry) => ({
          node: {
            __typename: "TierListItem",
            id: entry.id,
            band: 3,
            tierList: {
              __typename: "TierList",
              id: entry.list,
              name: entry.name,
              createdById: "me",
            },
          },
        })),
      },
    },
  },
});

describe("PourSheet from md, under its Pour… button (DSA-93)", () => {
  test("a popover of sizes; its pour logs from that bottle and no other", async () => {
    width = 1440;
    const anchor = document.createElement("button");
    anchor.textContent = "Pour…";
    document.body.appendChild(anchor);
    await render(
      <PourSheet
        open
        onOpenChange={() => {}}
        bottle={{
          cellarId: "c1",
          cellarItemId: "b1",
          percentageRemaining: 100,
          openAt: "2026-10-01T00:00:00Z",
          anchor,
        }}
        subject={{ itemType: "WINE", itemId: "w1", itemName: "Barolo 2016" }}
      />,
    );
    await flush(20);
    const popover = document.querySelector('[data-slot="pour-popover"]');
    assert.ok(popover);
    // V1-27: never taller than its room in a low window, and it scrolls.
    assert.match(
      popover.className,
      /max-h-\(--radix-popover-content-available-height\)/,
    );
    assert.match(popover.className, /overflow-y-auto/);
    // No dialog, and no silhouette slider: the sizes are the control.
    assert.equal(document.querySelector('[role="slider"]'), null);
    assert.equal(document.querySelector('[data-slot="pour-sheet"]'), null);
    const glass = document.querySelector('[data-preset="glass"]');
    assert.equal(glass?.getAttribute("aria-checked"), "true");
    assert.match(glass?.textContent ?? "", /Glass 150 ml/);
    assert.match(document.body.textContent ?? "", /80%/);

    await click(button("Pour 150 ml"));
    await flush(50);
    const logs = sent.filter((op) => op.operationName === "LogDrink");
    assert.equal(logs.length, 1);
    assert.deepEqual(
      (logs[0]?.variables.input as { bottle?: unknown } | undefined)?.bottle,
      {
        cellarId: "c1",
        cellarItemId: "b1",
      },
    );
    const levels = sent.filter(
      (op) => op.operationName === "SetCellarItemPercentage",
    );
    assert.equal(levels.length, 1);
    assert.equal(levels[0]?.variables.cellarId, "c1");
    assert.equal(levels[0]?.variables.cellarItemId, "b1");
  });

  for (const [from, to] of [
    [430, 932],
    [1440, 700],
  ] as const) {
    test(`R-276: opened at ${from}, it keeps its shape and the amount at ${to}`, async () => {
      width = from;
      const anchor = document.body.appendChild(
        document.createElement("button"),
      );
      const Bottle = () => (
        <PourSheet
          open
          onOpenChange={(next) => {
            if (!next) closes += 1;
          }}
          bottle={{
            cellarId: "c1",
            cellarItemId: "b1",
            percentageRemaining: 100,
            openAt: "2026-10-01T00:00:00Z",
            anchor,
          }}
          subject={{ itemType: "WINE", itemId: "w1", itemName: "Barolo 2016" }}
        />
      );
      await render(<Bottle />);
      await flush(20);
      const shape = () =>
        document.querySelector('[data-slot="pour-popover"]') !== null
          ? "popover"
          : document.querySelector('[data-slot="pour-sheet"]') !== null
            ? "sheet"
            : "none";
      const opened = shape();
      assert.equal(opened, from === 430 ? "sheet" : "popover");
      const presets = () =>
        [...document.querySelectorAll<HTMLElement>("[data-preset]")].map(
          (one) => one.getAttribute("aria-checked"),
        );
      const large = presets().lastIndexOf("false");
      await click(document.querySelectorAll("[data-preset]")[large]);
      const picked = presets();
      assert.equal(picked[large], "true");
      for (const px of [to, from]) {
        width = px;
        await act(async () => {
          for (const tell of turned) tell();
        });
        await flush(40);
        assert.equal(shape(), opened, `${px}`);
        assert.deepEqual(presets(), picked, `${px}`);
      }
      assert.equal(closes, 0);
      assert.equal(ops("LogDrink").length, 0);
    });
  }

  test("without its button it stays the dialog", async () => {
    width = 1440;
    await render(sheet({ percentageRemaining: 60, openAt: null }));
    await flush(20);
    assert.equal(document.querySelector('[data-slot="pour-popover"]'), null);
    assert.ok(document.querySelector('[data-slot="pour-sheet"]'));
  });
});
