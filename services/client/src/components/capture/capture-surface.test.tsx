/**
 * X06's capture surface under happy-dom: the mode row (last used, explicit
 * asks, a resumed draft), a photo carried in through the hand-off, and Menu
 * mode settling the menu's place — "At Cork & Barrel?" from the person's
 * position, one tap to send the held photo, or the picker — over a stubbed
 * `fetch` and a stubbed `navigator.geolocation`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const pushed: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => pushed.push(href),
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/add",
  useSearchParams: () => new URLSearchParams(),
}));

// Library picks skip the canvas (happy-dom has none): the photo as given.
let libraryPhoto = "data:image/jpeg;base64,/9j/AA==";
const libraryImage = await import("@/lib/camera/library-image");
mock.module("@/lib/camera/library-image", () => ({
  ...libraryImage,
  libraryImageToDataUrl: async () => libraryPhoto,
}));

// happy-dom's Web Animations calls motion's finish handler without `this`, and
// the offline strip animates in: motion falls back to its own frames.
delete (Element.prototype as { animate?: unknown }).animate;

window.matchMedia = ((query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }) as unknown as MediaQueryList) as typeof window.matchMedia;

// Madison, a few steps from Cork & Barrel.
const HERE = { latitude: 43.0747, longitude: -89.3842 };
Object.defineProperty(navigator, "geolocation", {
  configurable: true,
  value: {
    getCurrentPosition: (ok: PositionCallback) =>
      ok({ coords: HERE } as unknown as GeolocationPosition),
    watchPosition: (ok: PositionCallback) => {
      ok({ coords: HERE } as unknown as GeolocationPosition);
      return 1;
    },
    clearWatch: () => {},
  },
});
Object.defineProperty(navigator, "permissions", {
  configurable: true,
  value: { query: async () => ({ state: "granted", onchange: null }) },
});

type Sent = { operationName: string; variables: Record<string, unknown> };
const sent: Sent[] = [];
const place = (id: string, name: string, distanceMeters: number) => ({
  __typename: "NearbyPlace",
  distanceMeters,
  place: { __typename: "Place", id, name, primaryCategory: "wine_bar" },
});
/** Capabilities a test switches off (`menuScan: false`, …). */
let capsOff: Record<string, boolean> = {};
/**
 * The photo router's answers, in the order photos are classified (F-13); a
 * gate holds that answer until the test releases it.
 */
let routes: { kind: string; itemType?: string; gate?: Promise<void> }[] = [];
/** The scan's creation answers with nothing: the menu is not sent. */
let scanFails = false;
const answers: Record<string, (variables: Record<string, unknown>) => unknown> =
  {
    ClassifyCapturePhoto: async () => {
      const route = routes.shift();
      if (route?.gate !== undefined) await route.gate;
      return {
        classifyCapturePhoto: {
          __typename: "CapturePhotoClassification",
          kind: route?.kind ?? "OTHER",
          itemType: route?.itemType ?? null,
        },
      };
    },
    AiCapabilities: () => ({
      me: {
        __typename: "Viewer",
        id: "me",
        aiCapabilities: {
          __typename: "AiCapabilities",
          semanticSearch: true,
          imageSearch: true,
          labelRead: true,
          menuScan: true,
          recipePhoto: true,
          tierListInsights: true,
          detailSuggestions: true,
          photoRouting: false,
          flavourProfiles: false,
          duplicateCheck: false,
          ...capsOff,
        },
      },
    }),
    CaptureNearbyPlaces: () => ({
      me: {
        __typename: "Viewer",
        id: "me",
        nearbyPlaces: {
          __typename: "NearbyPlaceConnection",
          edges: [
            {
              __typename: "NearbyPlaceEdge",
              node: place("mill", "Old Mill", 900),
            },
            {
              __typename: "NearbyPlaceEdge",
              node: place("cork", "Cork & Barrel", 40),
            },
            {
              __typename: "NearbyPlaceEdge",
              node: place("ember", "Ember", 160),
            },
          ],
        },
      },
    }),
    CreateUploadTarget: () => ({
      createUploadTarget: {
        __typename: "UploadTarget",
        fileId: "file-menu",
        bucket: "b",
        key: "menu-scan/file-menu",
        uploadUrl: "http://localhost/upload/file-menu",
        expiresAt: "2030-01-01T00:00:00Z",
      },
    }),
    VerifyUpload: () => ({
      verifyUpload: {
        __typename: "File",
        id: "file-menu",
        bucket: "b",
        key: "menu-scan/file-menu",
        size: 3,
        mimeType: "image/jpeg",
        verifiedAt: "2030-01-01T00:00:00Z",
      },
    }),
    MapCreateMenuScan: (variables) =>
      scanFails
        ? { createMenuScan: null }
        : {
            createMenuScan: {
              __typename: "MenuScan",
              id: variables.menuScanId,
              processingStatus: "pending",
              matchStatus: "waiting",
              processingError: null,
              itemsDetected: 0,
              itemsMatched: 0,
              confidenceScore: null,
              placeId: "cork",
            },
          },
  };

/** Holds the photo's PUT until released, when a test sets it. */
let uploadGate: Promise<void> | null = null;

globalThis.fetch = (async (url: unknown, init?: { body?: unknown }) => {
  if (String(url).includes("/upload/")) {
    if (uploadGate !== null) await uploadGate;
    return new Response(null, { status: 200 });
  }
  // Anything else that is not the API (the barcode reader's wasm) is absent.
  if (!String(url).includes("/api/graphql")) {
    return new Response(null, { status: 404 });
  }
  const body = JSON.parse(String(init?.body ?? "{}")) as {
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
  const data = (await answers[operationName]?.(variables)) ?? {};
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const React = await import("react");
const { act } = React;
type ReactNode = import("react").ReactNode;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { CaptureSurface } = await import("./CaptureSurface");
const { MenuCapture, MENU_SCOPE_CLASS } = await import("./MenuCapture");
const { RecipeCapture } = await import("./RecipeCapture");
const { photoHandoff } = await import("@/lib/capture/photo-handoff");
const { CAPTURE_PREFS_KEY, readCapturePrefs } =
  await import("@/lib/capture/capture-prefs");

const PHOTO = "data:image/jpeg;base64,/9j/AA==";

let client: InstanceType<typeof Client>;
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
    const label = b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "";
    return typeof name === "string" ? label === name : name.test(label);
  });
const click = async (el: Element | null | undefined) => {
  assert.ok(el, "element to click exists");
  await act(async () => {
    (el as HTMLElement).click();
  });
};
const heading = () => document.querySelector("h1")?.textContent ?? "";
const checkedMode = () =>
  document
    .querySelector(
      '[aria-label="What are you capturing?"] [aria-checked="true"]',
    )
    ?.textContent?.trim();
const settle = async () => {
  for (let i = 0; i < 6; i += 1) await flush(5);
};

beforeEach(() => {
  client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    requestPolicy: "network-only",
    // Queries as POST bodies, so the stub reads every operation one way.
    preferGetMethod: false,
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  sent.length = 0;
  pushed.length = 0;
  uploadGate = null;
  capsOff = {};
  routes = [];
  scanFails = false;
  window.localStorage.clear();
  window.localStorage.setItem("ca-units", "km");
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("CaptureSurface (X06): the mode row", () => {
  test("opens on the last mode used, and a switch is remembered", async () => {
    window.localStorage.setItem(
      CAPTURE_PREFS_KEY,
      JSON.stringify({ mode: "recipe" }),
    );
    await render(<CaptureSurface type="WINE" />);
    await settle();
    assert.equal(heading(), "Snap a recipe");
    assert.equal(checkedMode(), "Recipe");
    assert.ok(button("Close"), "Close is the way out");

    await click(
      [...document.querySelectorAll('[role="radio"]')].find(
        (el) => el.textContent?.trim() === "Menu",
      ),
    );
    await settle();
    assert.equal(heading(), "Scan a menu");
    assert.equal(readCapturePrefs().mode, "menu");
  });

  test("the surface root is a capture scope: dark with a picture, the page theme on a no-feed page (H5-10)", async () => {
    document.documentElement.setAttribute("data-theme", "light");
    try {
      for (const mode of ["bottle", "menu", "recipe"] as const) {
        window.localStorage.setItem(
          CAPTURE_PREFS_KEY,
          JSON.stringify({ mode }),
        );
        await render(<CaptureSurface type="WINE" />);
        await settle();
        const root = document.querySelector('[data-slot="capture-surface"]');
        const classes = root?.classList;
        // Capture-Camera § Theme: `keep-dark` exactly while a picture shows.
        const feed = root?.getAttribute("data-feed");
        assert.ok(feed === "picture" || feed === "none", `${mode}: ${feed}`);
        assert.equal(
          classes?.contains("keep-dark"),
          feed === "picture",
          `${mode}: keep-dark with feed ${feed}`,
        );
        // A real token: `--color-background` (globals.css), not `bg-bg`.
        assert.ok(classes?.contains("bg-background"), `${mode}: unpainted`);
        assert.ok(classes?.contains("text-ink"), `${mode}: ink not dark's`);
      }
    } finally {
      document.documentElement.removeAttribute("data-theme");
    }
  });

  test("an explicit ?mode= wins over the last used", async () => {
    window.localStorage.setItem(
      CAPTURE_PREFS_KEY,
      JSON.stringify({ mode: "recipe" }),
    );
    await render(<CaptureSurface type="WINE" mode="bottle" />);
    await settle();
    assert.equal(checkedMode(), "Label");
    assert.equal(heading(), "Add a bottle");
  });

  test("a photo carried in opens in its mode's preview, once", async () => {
    const token = photoHandoff.put(PHOTO);
    await render(
      <CaptureSurface type="WINE" mode="bottle" photoToken={token} />,
    );
    await settle();
    assert.ok(document.querySelector('[data-slot="capture-preview"]'));
    assert.equal(
      document
        .querySelector('[data-slot="capture-preview"] img')
        ?.getAttribute("src"),
      PHOTO,
    );
    assert.ok(button(/Read this label/));
    assert.equal(photoHandoff.has(token), false, "the token is spent");
  });
});

describe("MenuCapture (X06): a menu from anywhere", () => {
  test("asks 'At Cork & Barrel?'; Yes sends the held photo filed there", async () => {
    await render(<MenuCapture initialPhoto={PHOTO} />);
    await settle();
    const card = document.querySelector('[data-slot="menu-place"]');
    assert.match(card?.textContent ?? "", /At Cork & Barrel\?/);
    assert.match(card?.textContent ?? "", /40 m away/);

    await click(button(/^I.m here$/));
    await settle();
    const created = sent.find((s) => s.operationName === "MapCreateMenuScan");
    assert.ok(created, "the scan was created");
    const input = created.variables.input as {
      originalImageId: string;
      placeHint: Record<string, unknown>;
    };
    assert.equal(input.originalImageId, "file-menu");
    assert.deepEqual(input.placeHint, {
      placeId: "cork",
      latitude: HERE.latitude,
      longitude: HERE.longitude,
    });
    assert.match(pushed.at(-1) ?? "", /^\/map\/scans\//);
  });

  test("Somewhere else: the others nearest first; the passed-over guess is not sent", async () => {
    await render(<MenuCapture initialPhoto={PHOTO} />);
    await settle();
    await click(button("Somewhere else"));
    await settle();
    // The card behind no longer claims nothing is near: one was, and was
    // passed over.
    assert.match(
      document.querySelector('[data-slot="menu-place"]')?.textContent ?? "",
      /Pick it, or add it if it isn.t listed\./,
    );
    const dialog = document.querySelector('[role="dialog"]');
    assert.ok(dialog, "the picker is open");
    const names = [...dialog.querySelectorAll("li button")].map(
      (b) => b.textContent ?? "",
    );
    assert.equal(names.length, 2);
    assert.match(names[0] ?? "", /^Ember/);
    assert.match(names[1] ?? "", /^Old Mill/);
    await click(dialog.querySelector("li button"));
    await settle();
    const created = sent.find((s) => s.operationName === "MapCreateMenuScan");
    const hint = (created?.variables.input as { placeHint: unknown })
      ?.placeHint;
    assert.deepEqual(hint, {
      placeId: "ember",
      latitude: HERE.latitude,
      longitude: HERE.longitude,
    });
  });

  test("a place confirmed first: the card says so, and nothing is sent without a photo", async () => {
    await render(<MenuCapture />);
    await settle();
    await click(button(/^I.m here$/));
    await settle();
    assert.match(
      document.querySelector('[data-slot="menu-place"]')?.textContent ?? "",
      /At Cork & Barrel/,
    );
    assert.ok(button("Change"));
    assert.equal(
      sent.some((s) => s.operationName === "MapCreateMenuScan"),
      false,
    );
  });
});

describe("MenuCapture (X06): a send that outlives the surface", () => {
  test("the mode row steps aside while the photo goes up", async () => {
    let release = () => {};
    uploadGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await render(
      <MenuCapture initialPhoto={PHOTO} modeRow={<p data-slot="mode-row" />} />,
    );
    await settle();
    assert.ok(document.querySelector('[data-slot="mode-row"]'));
    await click(button(/^I.m here$/));
    await settle();
    assert.equal(document.querySelector('[data-slot="mode-row"]'), null);
    release();
    await settle();
  });

  test("closed mid-upload: the scan is still made, but nobody is pulled onto it", async () => {
    let release = () => {};
    uploadGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await render(<MenuCapture initialPhoto={PHOTO} />);
    await settle();
    await click(button(/^I.m here$/));
    await settle();
    // Close (or another tab) while the PUT is still in flight.
    await act(async () => root.unmount());
    release();
    await settle();
    assert.ok(
      sent.some((s) => s.operationName === "MapCreateMenuScan"),
      "the scan was created",
    );
    assert.deepEqual(pushed, [], "no navigation from an unmounted surface");
  });
});

describe("RecipeCapture (X06)", () => {
  test("a photo that does not decode says so instead of doing nothing", async () => {
    await render(<RecipeCapture initialPhoto="data:image/jpeg;base64," />);
    await settle();
    await click(button("Read this recipe"));
    await settle();
    assert.match(
      document.querySelector('[role="alert"]')?.textContent ?? "",
      /could not be read\. Retake it\./,
    );
    assert.equal(button("Read this recipe"), undefined);
    assert.equal(
      sent.some((s) => s.operationName === "CreateUploadTarget"),
      false,
    );
  });
});

describe("Capture-Camera frames in Menu and Recipe (J-22)", () => {
  test("menu-no-reading: the kit's frame, Add an item, no camera asked", async () => {
    capsOff = { menuScan: false };
    let added = 0;
    await render(<MenuCapture onAddItem={() => (added += 1)} />);
    await settle();
    const text = document.body.textContent ?? "";
    assert.match(text, /Menu reading isn’t set up/);
    assert.match(text, /Labels and places still work\./);
    assert.doesNotMatch(text, /Menus can't be read here/);
    assert.equal(button("Choose from your photos"), undefined);
    await click(button("Add an item"));
    assert.equal(added, 1);
  });

  test("recipe-no-reading: Write a recipe and Paste it, and no long hint", async () => {
    capsOff = { recipePhoto: false };
    await render(<RecipeCapture />);
    await settle();
    const text = document.body.textContent ?? "";
    assert.match(text, /Recipe reading isn’t set up/);
    assert.match(text, /You can still write one\./);
    assert.ok(button("Paste it"));
    await click(button("Write a recipe"));
    assert.equal(pushed.at(-1), "/recipes/new?from=type");
  });

  test("live recipe mode: Paste it in the shoot row, the 25-word hint gone", async () => {
    await render(<RecipeCapture />);
    await settle();
    assert.ok(button("Paste it"));
    assert.doesNotMatch(
      document.body.textContent ?? "",
      /A recipe card, a book page or a screenshot/,
    );
  });

  test("ADD-31: the place card's buttons are outlines, never a second solid", async () => {
    await render(<MenuCapture initialPhoto={PHOTO} />);
    await settle();
    const card = document.querySelector('[data-slot="menu-place"]');
    const buttons = [...(card?.querySelectorAll("button") ?? [])];
    assert.ok(buttons.length > 0);
    for (const b of buttons) {
      assert.doesNotMatch(b.className, /bg-primary/, b.textContent ?? "");
    }
  });

  test("ADD-33: a menu that was not sent says so on the strip, with Try again", async () => {
    scanFails = true;
    await render(<MenuCapture initialPhoto={PHOTO} />);
    await settle();
    await click(button(/^I.m here$/));
    await settle();
    const strip = document.querySelector('[data-slot="menu-not-sent"]');
    assert.match(strip?.textContent ?? "", /The menu wasn’t sent/);
    const retry = button("Try again");
    assert.ok(retry);
    assert.doesNotMatch(retry?.className ?? "", /bg-primary/);
  });
});

describe("CaptureSurface offline (W1-2, FR-5)", () => {
  test("a label shot offline waits on the strip; the camera stays, nothing throws", async () => {
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.error);
    window.addEventListener("error", onError);
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => false,
    });
    try {
      const token = photoHandoff.put(PHOTO);
      await render(
        <CaptureSurface type="WINE" mode="bottle" photoToken={token} />,
      );
      await settle();
      await click(button(/Read this label/));
      await settle();
      assert.deepEqual(errors, []);
      const strip = document.querySelector('[data-slot="capture-strip"]');
      assert.ok(strip, "the strip shows the shot");
      assert.equal(strip.getAttribute("data-status"), "waiting");
      assert.ok(document.querySelector('[data-slot="capture-camera"]'));
      // FI1-4: Done is the board's text button once a photo is on the strip.
      assert.equal(
        document.querySelector('[data-slot="capture-done"]')?.textContent,
        "Done",
      );
    } finally {
      window.removeEventListener("error", onError);
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        get: () => true,
      });
    }
  });
});

describe("To finish's Retake (F-178)", () => {
  const REPLACES = "99999999-9999-4999-8999-999999999999";
  const discards = () =>
    sent
      .filter((s) => s.operationName === "DiscardNeedsDetailsDraft")
      .map((s) => s.variables.onboardingId);

  test("the failed draft stays until a shot is sent, then goes once", async () => {
    const token = photoHandoff.put(PHOTO);
    await render(
      <CaptureSurface
        type="WINE"
        mode="bottle"
        photoToken={token}
        replaces={REPLACES}
      />,
    );
    await settle();
    assert.deepEqual(discards(), [], "opening the camera drops nothing");
    await click(button(/Read this label/));
    await settle();
    assert.deepEqual(discards(), [REPLACES]);
  });

  test("leaving the camera without a shot keeps the failed draft", async () => {
    await render(
      <CaptureSurface type="WINE" mode="bottle" replaces={REPLACES} />,
    );
    await settle();
    await act(async () => root.unmount());
    root = createRoot(container);
    assert.deepEqual(discards(), []);
  });
});

describe("a cellar's own add page (FI1-17)", () => {
  const surface = (
    <CaptureSurface
      type="WINE"
      typeExplicit
      pinned={{
        cellarId: "c1",
        cellarName: "Home Cellar",
        chooseType: false,
      }}
      closeHref="/cellars/c1"
    />
  );

  test("keeps the mode row; the bottle goes to that cellar", async () => {
    await render(surface);
    await settle();
    assert.ok(
      document.querySelector('[aria-label="What are you capturing?"]'),
      "the mode row",
    );
    assert.equal(checkedMode(), "Label");
    assert.match(heading(), /Add to Home Cellar/);
  });

  test("OWNER-3: the title is the same picker as everywhere else, with no x to press", async () => {
    answers.WhereCellars = () => ({
      me: { __typename: "Viewer", id: "me" },
      myCellars: {
        __typename: "CellarConnection",
        edges: ["c1", "c2"].map((id) => ({
          __typename: "CellarEdge",
          node: {
            __typename: "Cellar",
            id,
            name: id === "c1" ? "Home Cellar" : "Basement Racks",
            createdAt: "2025-01-01T00:00:00Z",
            createdById: "me",
            coOwnerIds: [],
            itemCount: 1,
            itemCounts: {
              __typename: "ItemCounts",
              wine: 1,
              beer: 0,
              spirit: 0,
              coffee: 0,
              tea: 0,
              sake: 0,
            },
            createdBy: null,
            coOwners: { __typename: "UserConnection", edges: [] },
            place: null,
          },
        })),
      },
    });
    try {
      await render(surface);
      await settle();
      const picker = document.querySelector('h1 [data-slot="cellar-picker"]');
      assert.match(picker?.textContent ?? "", /Add to Home Cellar/);
      assert.equal(button(/^Don.t add to|^Clear|^Remove/), undefined);
      await click(picker);
      await settle();
      const options = [...document.querySelectorAll('[role="option"]')];
      assert.match(options.at(-1)?.textContent ?? "", /^Don.t add to a cellar/);
      await click(options[1]);
      await settle();
      assert.match(heading(), /Add to Basement Racks/);
    } finally {
      delete answers.WhereCellars;
    }
  });

  test("CAPTURE-34: at a place, the place is a line under where it goes", async () => {
    await render(
      <CaptureSurface
        type="WINE"
        mode="bottle"
        cellars={[{ id: "c1", name: "Home Cellar" }]}
        contextPlace={{ id: "p1", name: "Corner Bar" }}
        fromPlacePage
      />,
    );
    await settle();
    assert.match(heading(), /Add to Home Cellar.*At Corner Bar/);
    assert.ok(document.querySelector('h1 [data-slot="cellar-picker"]'));
  });

  test("C5: a place that is only near is not named on Label", async () => {
    await render(
      <CaptureSurface
        type="WINE"
        mode="bottle"
        cellars={[{ id: "c1", name: "Home Cellar" }]}
        contextPlace={{ id: "p1", name: "Corner Bar" }}
      />,
    );
    await settle();
    assert.match(heading(), /Add to Home Cellar/);
    assert.doesNotMatch(heading(), /Corner Bar/);
  });
});

describe("MenuCapture with a preset place (H5-79, F-24)", () => {
  test("a place carried in is settled: no 'At …?' question, Change still offered", async () => {
    await render(<MenuCapture place={{ id: "preset", name: "Corner Bar" }} />);
    await settle();
    const card =
      document.querySelector('[data-slot="menu-place"]')?.textContent ?? "";
    assert.match(card, /At Corner Bar/);
    assert.doesNotMatch(card, /\?/);
    assert.match(card, /Change/);
  });

  test("the viewfinder is full-bleed: the scope adds no side padding back", () => {
    assert.match(MENU_SCOPE_CLASS, /-mx-4/);
    assert.doesNotMatch(MENU_SCOPE_CLASS, /\bpx-/);
  });
});

describe("the photo router on (F-13: CC-2, CC-3)", () => {
  const ops = () => sent.map((s) => s.operationName);
  const pick = async (photo: string) => {
    libraryPhoto = photo;
    const input =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    assert.ok(input, "the library input");
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [new File(["x"], "a.jpg", { type: "image/jpeg" })],
    });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
  };
  const pinnedSurface = (
    <CaptureSurface
      type="WINE"
      typeExplicit
      pinned={{ cellarId: "c1", cellarName: "Home Cellar", chooseType: false }}
    />
  );
  beforeEach(() => {
    capsOff = { photoRouting: true };
    answers.OnboardingStart = (variables) => ({
      startItemOnboarding: {
        __typename: "ItemOnboarding",
        id: variables.onboardingId,
        itemType: "WINE",
        status: "NEEDS_DETAILS",
        defaults: { name: "Norton Reserva Malbec" },
        confidence: 0.95,
        barcode: null,
        barcodeType: null,
        frontLabelImageId: "file-menu",
        backLabelImageId: null,
        aiModel: null,
        userId: "me",
        createdAt: "2026-12-02T00:00:00Z",
        updatedAt: "2026-12-02T00:00:00Z",
        cellarId: null,
        draftFields: null,
        detectedItemType: "WINE",
        candidates: { edges: [] },
      },
    });
  });
  afterEach(() => {
    delete answers.OnboardingStart;
  });

  test("CAPTURE-28: Auto is remembered over the last mode", async () => {
    window.localStorage.setItem(
      CAPTURE_PREFS_KEY,
      JSON.stringify({ mode: "menu" }),
    );
    await render(<CaptureSurface type="WINE" />);
    await settle();
    await click(
      [...document.querySelectorAll('[role="radio"]')].find((el) =>
        /Auto/.test(el.textContent ?? ""),
      ),
    );
    await settle();
    assert.equal(readCapturePrefs().mode, "bottle");
  });

  test("CC-2: a photo moved from Menu to a kind keeps the pinned cellar", async () => {
    routes = [{ kind: "MENU" }];
    await render(pinnedSurface);
    await settle();
    await pick("data:image/jpeg;base64,/9j/QkJC");
    assert.equal(heading(), "Scan a menu");
    await click(button("Not a menu?"));
    await settle();
    await click(button(/^Wine/));
    for (let i = 0; i < 4; i += 1) await settle();
    const save = sent.find((s) => s.operationName === "SaveOnboardingDraft");
    assert.ok(save, "the read was kept as a draft");
    assert.equal(
      (save.variables.input as { cellarId: unknown }).cellarId,
      "c1",
      "into the pinned cellar, not dropped",
    );
  });

  test("CC-3: a menu answer waits for a label still being routed", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    routes = [{ kind: "LABEL", itemType: "WINE", gate }, { kind: "MENU" }];
    await render(pinnedSurface);
    await settle();
    await settle();
    await pick("data:image/jpeg;base64,/9j/QUFB");
    await pick("data:image/jpeg;base64,/9j/QkJC");
    await settle();
    assert.notEqual(heading(), "Scan a menu", "the label is still in flight");
    assert.equal(
      document.querySelectorAll('[data-slot="capture-strip"]').length > 0,
      true,
    );
    assert.equal(ops().includes("OnboardingStart"), false);
    await act(async () => release());
    for (let i = 0; i < 4; i += 1) await settle();
    assert.ok(ops().includes("OnboardingStart"), "the label was read");
    assert.ok(
      ops().includes("SaveOnboardingDraft"),
      "and kept before the move",
    );
    assert.equal(heading(), "Scan a menu", "then the camera moved");
  });

  test("F-15 (N49): a can't-tell photo is read and kept as a draft for To finish", async () => {
    routes = [{ kind: "OTHER" }];
    const start = answers.OnboardingStart;
    answers.OnboardingStart = (variables) => {
      const answer = start?.(variables) as {
        startItemOnboarding: Record<string, unknown>;
      };
      return {
        startItemOnboarding: {
          ...answer.startItemOnboarding,
          detectedItemType: null,
        },
      };
    };
    await render(pinnedSurface);
    await settle();
    await pick("data:image/jpeg;base64,/9j/QkJC");
    for (let i = 0; i < 4; i += 1) await settle();
    const read = sent.find((s) => s.operationName === "OnboardingStart");
    assert.ok(read, "the photo was read as a label");
    assert.equal(
      (read.variables.input as { itemType: unknown }).itemType,
      "WINE",
      "in the session's kind",
    );
    const save = sent.find((s) => s.operationName === "SaveOnboardingDraft");
    assert.ok(save, "a server row, so To finish lists it");
    assert.equal(
      save.variables.input && read.variables.onboardingId,
      (save.variables.input as { onboardingId: unknown }).onboardingId,
    );
    const text = document.body.textContent ?? "";
    assert.match(text, /What is it\?/);
    assert.match(text, /Couldn’t tell/);
  });
});
