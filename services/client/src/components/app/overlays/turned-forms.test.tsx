/**
 * VQ-1 to VQ-8 over the real forms: a large phone turned on its side and back
 * (430 to 932 and back) keeps what was typed. `held-shape.test.tsx` has the
 * rule itself.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
delete (Element.prototype as { animate?: unknown }).animate;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/",
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
  useServerInsertedHTML: () => {},
}));

const answers: Record<string, unknown> = {
  WhereCellars: {
    me: { id: "me" },
    myCellars: { __typename: "CellarConnection", edges: [] },
  },
  BottleFreshness: {
    cellar: {
      __typename: "Cellar",
      id: "home",
      item: { __typename: "CellarItem", id: "b1" },
    },
  },
  GetTierListsForPlace: {
    place: {
      __typename: "Place",
      id: "p1",
      myInteraction: null,
      tierListEntries: { edges: [] },
    },
  },
  MyListOptionsPage: {
    me: { id: "me" },
    myTierLists: {
      __typename: "TierListConnection",
      pageInfo: { hasNextPage: false, endCursor: null },
      edges: [],
    },
  },
};
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const { operationName } = JSON.parse(String(init?.body));
  return new Response(JSON.stringify({ data: answers[operationName] ?? {} }), {
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const { act, Activity, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { ThisBottleDialog } = await import("@/components/item/ThisBottleDialog");
const { BrewGuideView } = await import("@/components/item/BrewGuideSection");
const { AddPlaceSheet } = await import("@/components/map/places/AddPlaceSheet");
const { AddToTierListModal } =
  await import("@/components/tier-list/AddToTierListModal");
const { LogDrinkSheet } = await import("@/components/drink-log/LogDrinkSheet");
const { WhereBlock } = await import("@/app/(authenticated)/(home)/WhereBlock");
const { PhoneOnly } =
  await import("@/app/(authenticated)/add/(index)/PhoneOnly");
const { phoneAddHeld } = await import("@/components/capture/add/cold-add");
const { useMediaQuery, breakpointUp } = await import("@/hooks/useMediaQuery");
const { openLayers, resetLayers } = await import("./layers");

const width = (px: number) => {
  // happy-dom takes every query for unmatched until its first resize.
  window.dispatchEvent(new Event("resize"));
  (
    window as unknown as {
      happyDOM: { setViewport: (size: { width: number }) => void };
    }
  ).happyDOM.setViewport({ width: px });
};
const turn = async (px: number) => {
  await act(async () => width(px));
  await wait();
};
const wait = (ms = 30) => act(() => new Promise((r) => setTimeout(r, ms)));

let root: ReturnType<typeof createRoot>;
const draw = async (node: React.ReactNode) => {
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
  });
  await act(async () =>
    root.render(<Provider value={client}>{node}</Provider>),
  );
  await wait();
};
const nameOf = (el: Element) =>
  el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "";
const press = async (name: RegExp) => {
  const button = [...document.querySelectorAll("button")].find((b) =>
    name.test(nameOf(b)),
  );
  assert.ok(button, `${name}: ${document.body.textContent}`);
  await act(async () => button.click());
  await wait();
};
/** The text fields on screen, in order. */
const fields = () => [
  ...document.querySelectorAll<HTMLInputElement>(
    'input:not([type="checkbox"], [type="radio"], [type="date"], [type="file"], [type="range"], [type="hidden"]), textarea',
  ),
];
const fill = async (input: HTMLInputElement | undefined, text: string) => {
  assert.ok(input);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input),
      "value",
    )?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
/** Turns the phone and back: `text` is in a field each time. */
const survives = async (...texts: string[]) => {
  for (const px of [932, 430]) {
    await turn(px);
    const now = fields().map((field) => field.value);
    for (const text of texts) assert.ok(now.includes(text), `${px}: ${now}`);
  }
};

beforeEach(() => {
  width(430);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  resetLayers();
});

describe("turning the phone keeps what was typed", () => {
  test("VQ-2: This bottle", async () => {
    await draw(
      <ThisBottleDialog
        open
        onOpenChange={() => {}}
        itemType="WINE"
        bottle={{
          id: "b1",
          cellarId: "home",
          cellarName: "Home",
          emptyAt: null,
        }}
      />,
    );
    const [first, second] = fields();
    await fill(first, "12");
    await fill(second, "34");
    await survives("12", "34");
  });

  test("VQ-3: Your numbers", async () => {
    await draw(
      <BrewGuideView itemType="COFFEE" itemId="i1" guide={null} prefs={null} />,
    );
    await press(/^Add yours$/);
    const four = fields();
    assert.equal(four.length, 4);
    for (const [i, field] of four.entries()) await fill(field, `${i + 1}1`);
    await survives("11", "21", "31", "41");
  });

  test("VQ-5: a new list's name in Add to a list", async () => {
    await draw(
      <AddToTierListModal
        open
        onClose={() => {}}
        entityId="p1"
        entityType="place"
        entityName="Larkspur"
      />,
    );
    await press(/^New place list$/);
    await fill(fields()[0], "Patios");
    await survives("Patios");
  });

  for (const [row, opener] of [
    ["VQ-6: Check in's flavor", /^Add flavor$/],
    ["VQ-7: Check in's place search", /^Where$/],
  ] as const) {
    test(row, async () => {
      await draw(
        <LogDrinkSheet
          open
          onOpenChange={() => {}}
          subject={{ itemType: "WINE", itemId: "w1", itemName: "Barolo" }}
        />,
      );
      const before = new Set(fields());
      await press(opener);
      await fill(
        fields().find((field) => !before.has(field)),
        "Lark",
      );
      await survives("Lark");
    });
  }

  test("VQ-8: Home's place search", async () => {
    await draw(<WhereBlock />);
    await press(/Pick a place/);
    await fill(fields()[0], "Lark");
    await survives("Lark");
  });
});

describe("VQ-4: Add a place", () => {
  let cancelled = 0;
  function MapWithSheet() {
    const desktop = useMediaQuery(breakpointUp("md"));
    return (
      <AddPlaceSheet
        latitude={43}
        longitude={-89}
        initialName=""
        desktop={desktop}
        onCancel={() => {
          cancelled += 1;
        }}
        onOpenPlace={() => {}}
      />
    );
  }
  const slot = (name: string) =>
    document.querySelector(`[data-slot="${name}"]`) !== null;
  const barPressed = () =>
    [...document.querySelectorAll('[aria-pressed="true"]')].some((b) =>
      nameOf(b).startsWith("Bar"),
    );

  test("the name and the kind go over to the dialog, which then stays", async () => {
    await draw(<MapWithSheet />);
    assert.ok(slot("add-place-sheet"));
    await fill(fields()[0], "The Lark");
    await press(/^Bar$/);
    await survives("The Lark");
    assert.ok(slot("add-place-dialog"));
    assert.ok(barPressed());
    // Back has one layer to close, and it is this one.
    assert.equal(openLayers(), 1);
    cancelled = 0;
    await act(async () => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    assert.equal(cancelled, 1);
  });
});

describe("VQ-1: /add stays the camera it opened as", () => {
  function Form() {
    const [name, setName] = useState("");
    return (
      <input value={name} onChange={(event) => setName(event.target.value)} />
    );
  }
  const page = (visible: boolean) =>
    draw(
      <Activity mode={visible ? "visible" : "hidden"}>
        <PhoneOnly>
          <Form />
        </PhoneOnly>
      </Activity>,
    );

  test("turned with a bottle typed, the form stays and the shell is told", async () => {
    await page(true);
    await fill(fields()[0], "Muga");
    assert.equal(phoneAddHeld(), true);
    await survives("Muga");
  });

  test("opened at a desktop width it draws nothing and holds nothing", async () => {
    width(1440);
    await page(true);
    assert.equal(fields().length, 0);
    assert.equal(phoneAddHeld(), false);
  });

  test("a page left is let go: the next visit takes that visit's width", async () => {
    await page(true);
    await turn(932);
    await page(false);
    assert.equal(phoneAddHeld(), false);
    await page(true);
    assert.equal(fields().length, 0);
    assert.equal(phoneAddHeld(), false);
    await page(false);
    await turn(430);
    await page(true);
    assert.equal(fields().length, 1);
    assert.equal(phoneAddHeld(), true);
  });

  test("a page hidden while the width changes does not hold the old one", async () => {
    await page(true);
    await page(false);
    await turn(932);
    await page(true);
    assert.equal(fields().length, 0);
    assert.equal(phoneAddHeld(), false);
  });
});
