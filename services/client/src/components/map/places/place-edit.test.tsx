/**
 * Editing your own place, and the duplicate check, in happy-dom over a
 * stubbed `fetch`: MAP-24 (the pin can be moved), MAP-32 (Close on the
 * title's row), MAP-33 (no "couldn't find an address" over an address),
 * MAP-11 (a like name across the city) and MAP-35 (the pinned foot).
 */
import { spyOn } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) {
  GlobalRegistrator.register({ url: "http://localhost/places/p1/edit" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = false;

type Point = { latitude: number; longitude: number };
const strip = await import("./AddPlaceMapStrip");
let start: Point | null = null;
let move: (point: Point) => void = () => {};
/** The map strip without WebGL: where it opens, and a drag by hand. */
const stripSpy = spyOn(strip, "AddPlaceMapStrip").mockImplementation(((props: {
  start: Point;
  onMove: (point: Point) => void;
}) => {
  start = props.start;
  move = props.onMove;
  return <div data-slot="add-place-strip" />;
}) as never);
after(() => stripSpy.mockRestore());

const toasts = await import("@/components/app/notify");
const said: { message: unknown; description: unknown }[] = [];
const notifySpy = spyOn(toasts, "notify").mockImplementation(((
  message: unknown,
  options?: { description?: unknown },
) => {
  said.push({ message, description: options?.description });
}) as never);
after(() => notifySpy.mockRestore());

const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { AppRouterContext } =
  await import("next/dist/shared/lib/app-router-context.shared-runtime");
const { CreatePlaceForm } = await import("./CreatePlaceForm");

let calls: { name: string; variables: Record<string, unknown> }[] = [];
const duplicate = (id: string, name: string, distanceMeters: number) => ({
  node: {
    placeId: id,
    name,
    distanceMeters,
    similarity: 1,
    place: null,
  },
});
const answer = (async (_url: unknown, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body)) as {
    operationName: string;
    variables: Record<string, unknown>;
  };
  calls.push({ name: body.operationName, variables: body.variables });
  const data: Record<string, unknown> =
    body.operationName === "MapDuplicatePlaces"
      ? {
          duplicatePlaces: {
            __typename: "DuplicatePlaceConnection",
            edges:
              body.variables.radiusMeters === 5000
                ? [duplicate("d1", "Copper Hen", 1900)]
                : [
                    duplicate("d2", "Copper Pot", 160),
                    duplicate("d1", "Copper Hen", 1900),
                  ],
          },
        }
      : body.operationName === "MapCreatePlace"
        ? {
            createPlace: {
              __typename: "CreatePlacePayload",
              place: { __typename: "Place", id: "n1", reviewStatus: "PENDING" },
              nearbyDuplicates: { __typename: "C", edges: [] },
            },
          }
        : {};
  return new Response(JSON.stringify({ data }), {
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (found: () => unknown, what: string, limitMs = 4_000) => {
  const deadline = Date.now() + limitMs;
  while (!found()) {
    if (Date.now() > deadline) {
      assert.fail(`${what}: ${document.body.textContent}`);
    }
    await wait(10);
  }
};
const text = () => document.body.textContent ?? "";

const at = { latitude: 43.07, longitude: -89.4 };
const edit = {
  placeId: "p1",
  reviewStatus: "PENDING" as const,
  rejectionReason: null,
  values: {
    name: "Corner Room",
    categories: ["wine_bar"],
    street_address: "12 Test St",
    locality: "Minneapolis",
    region: "",
    postcode: "",
    country_code: "",
    phone: "",
    website: "",
    description: "",
  },
};
const router = { push: () => {}, replace: () => {}, back: () => {} };

let root: ReturnType<typeof createRoot>;
const open = async (props: Record<string, unknown>) => {
  const client = new Client({
    url: "http://test.invalid/graphql",
    preferGetMethod: false,
    exchanges: [fetchExchange],
    fetch: answer,
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  root.render(
    <AppRouterContext.Provider value={router as never}>
      <Provider value={client}>
        <CreatePlaceForm {...at} {...props} />
      </Provider>
    </AppRouterContext.Provider>,
  );
  await waitFor(() => document.querySelector("form"), "the form");
};
const resubmit = async () => {
  await waitFor(
    () =>
      document.querySelector<HTMLButtonElement>('button[type="submit"]')
        ?.disabled === false,
    "Send for review",
  );
  document.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
  await waitFor(
    () => calls.some((c) => /Resubmit/.test(c.name)),
    "the resubmit",
  );
  return calls.find((c) => /Resubmit/.test(c.name))?.variables as {
    input: { location: unknown; streetAddress: unknown };
  };
};
/** The edited place must not wait on a choice about somebody else's. */
const confirmNew = async () => {
  const isNew = () =>
    [...document.querySelectorAll("button")].find((b) =>
      /new place/i.test(b.textContent ?? ""),
    );
  await waitFor(isNew, "the choice");
  isNew()?.click();
};

beforeEach(() => {
  calls = [];
  start = null;
});
afterEach(async () => {
  root.unmount();
  await wait(20);
  document.body.innerHTML = "";
});

test("MAP-24: a moved pin is what the edit sends, with the typed address kept", async () => {
  await open({ edit });
  assert.deepEqual(start, at);
  move({ latitude: 43.08, longitude: -89.41 });
  await wait(30);
  await confirmNew();
  const sent = await resubmit();
  assert.deepEqual(sent.input.location, { lat: 43.08, lng: -89.41 });
  assert.equal(sent.input.streetAddress, "12 Test St");
});

test("MAP-24: a map that only settled leaves the place where it was", async () => {
  await open({ edit });
  move({ latitude: at.latitude + 1e-12, longitude: at.longitude });
  await confirmNew();
  const sent = await resubmit();
  assert.deepEqual(sent.input.location, { lat: 43.07, lng: -89.4 });
});

test("MAP-32, MAP-33: Close shares the title's row; an address needs no excuse", async () => {
  await open({ edit });
  const row = document.querySelector("h1")?.parentElement;
  assert.ok(row?.querySelector('[aria-label="Back to place"]'));
  assert.doesNotMatch(text(), /Couldn’t find an address/);
});

test("MAP-11: the same name across the city is offered once, with its distance", async () => {
  await open({
    initialName: "Copper Hen",
    sheet: {
      onCancel: () => {},
      onOpenPlace: () => {},
      kept: { current: null },
    },
  });
  await waitFor(() => /Copper Pot/.test(text()), "the matches");
  assert.equal(text().match(/Copper Hen/g)?.length, 1);
  assert.ok(text().indexOf("Copper Hen") < text().indexOf("Copper Pot"));
  assert.match(text(), /1\.9\s*km|1\.2\s*mi/);
});

test("MAP-35: the phone's sheet keeps Add here pinned, with room under it", async () => {
  await open({
    sheet: {
      onCancel: () => {},
      onOpenPlace: () => {},
      kept: { current: null },
    },
  });
  const foot = document.querySelector('[data-slot="create-place-foot"]');
  assert.match(foot?.className ?? "", /(^| )sticky bottom-0/);
  assert.match(foot?.className ?? "", / pb-4/);
});

for (const [where, wide, line] of [
  [
    "a phone, where the form doesn't",
    false,
    "Only you see it until it’s checked.",
  ],
  ["a desktop, where the form has it", true, undefined],
] as const) {
  test(`R-563: the toast says who sees a new place on ${where}: ${line !== undefined}`, async () => {
    const real = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: wide,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as never;
    said.length = 0;
    try {
      const opened: string[] = [];
      await open({
        initialName: "Quiet Corner",
        sheet: {
          onCancel: () => {},
          onOpenPlace: (id: string) => opened.push(id),
          kept: { current: null },
        },
      });
      await confirmNew();
      [...document.querySelectorAll("button")]
        .find((b) => b.textContent === "Wine")
        ?.click();
      await wait(30);
      document
        .querySelector<HTMLButtonElement>('button[type="submit"]')
        ?.click();
      await waitFor(() => said.length > 0, "the toast");
      assert.deepEqual(said, [
        { message: "Saved Quiet Corner", description: line },
      ]);
    } finally {
      window.matchMedia = real;
    }
  });
}
