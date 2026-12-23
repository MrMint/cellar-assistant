/**
 * H5-125: Make cellar closes the sheet and opens the new shelf. The sheet's
 * history entry is popped a tick after it closes (as a browser pops it), so
 * the push to the new shelf must wait for that pop: made earlier, it lands
 * on the sheet's entry and is popped away with it, and you stay on the
 * index. Also F-161: Edit's count names the cellar's noun, never "items".
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
let desk = false;
window.matchMedia = ((query: string) => ({
  matches: desk,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

/** F-13: what Settings › "Who sees your cellars" reads as; null = no answer. */
let savedPrivacy: string | null = null;
let answer: { data?: unknown } = {};
const sent: unknown[] = [];
let onWrite: ((variables: unknown) => { data?: unknown }) | null = null;
const queryName = (query: unknown): string =>
  (query as { definitions?: { name?: { value?: string } }[] }).definitions?.[0]
    ?.name?.value ?? "";
/** Reads go to a real client (VI-3). */
let live = false;
const realUrql = { ...(await import("urql")) };
mock.module("urql", () => ({
  ...realUrql,
  useClient: () =>
    // biome-ignore lint/correctness/useHookAtTopLevel: `live` holds for a whole test.
    live ? realUrql.useClient() : ({} as never),
  useQuery: (args: { query: unknown }) => {
    // biome-ignore lint/correctness/useHookAtTopLevel: `live` holds for a whole test.
    if (live) return realUrql.useQuery(args as never);
    const { query } = args;
    return [
      {
        fetching: false,
        data:
          queryName(query) === "NewCellarPrivacy" && savedPrivacy !== null
            ? {
                me: {
                  id: "me",
                  settings: { defaultCellarPrivacy: savedPrivacy },
                },
              }
            : undefined,
      },
      () => {},
    ];
  },
  useMutation: () => [
    { fetching: false },
    async (variables: unknown) => {
      sent.push(variables);
      return onWrite?.(variables) ?? answer;
    },
  ],
}));
const friendsOk = {
  rows: [] as unknown[],
  loading: false,
  failure: null as { message: string } | null,
  retry: () => {},
};
let friendsRead = friendsOk;
mock.module("./useAllFriends", () => ({
  useAllFriends: () => friendsRead,
}));
/** Where the router was asked to go. */
const moves: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: (href: string) => moves.push(href),
    refresh: () => {},
    back: () => moves.push("back"),
    prefetch: () => {},
  }),
  usePathname: () => "/cellars",
  useSearchParams: () => new URLSearchParams(),
}));

const viewer = { id: "a" as string | null };
const realAuth = { ...(await import("@/lib/api/auth-client")) };
mock.module("@/lib/api/auth-client", () => ({
  ...realAuth,
  useSession: () => ({
    session: viewer.id === null ? null : { user: { id: viewer.id } },
    status: "ready",
  }),
}));

const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { resetLayers, useOverlayLayer } =
  await import("@/components/app/overlays/layers");
const { makeApiClient } = await import("@/lib/api/urql-client");
const {
  CellarForm,
  CellarSheet,
  EditCellarSheet,
  NewCellarSheet,
  cellarCountLine,
  cellarWriteInput,
  newCellarDefaults,
  openAfterClose,
  useCloseToParent,
} = await import("./CellarForm");

/**
 * A history whose Back pops later, as a browser's does. F-153: the pop waits
 * for the test's `popBack()` rather than a timer, so a slow runner can never
 * land it (and the push after it) before the test looks.
 */
const fakeHistory = () => {
  const entries: { state: unknown }[] = [{ state: null }];
  let index = 0;
  let backs = 0;
  const h = window.history;
  const define = (name: string, value: unknown) =>
    Object.defineProperty(h, name, {
      configurable: true,
      writable: true,
      value,
    });
  Object.defineProperty(h, "state", {
    configurable: true,
    get: () => entries[index]?.state ?? null,
  });
  define("pushState", (state: unknown) => {
    entries.splice(index + 1);
    entries.push({ state });
    index += 1;
  });
  define("replaceState", (state: unknown) => {
    entries[index] = { state };
  });
  define("back", () => {
    backs += 1;
  });
  return {
    get index() {
      return index;
    },
    /** How many Backs wait to pop. */
    get pendingBacks() {
      return backs;
    },
    /** Pops every Back asked for so far, as the browser would. */
    popBack() {
      for (; backs > 0; backs -= 1) {
        if (index === 0) continue;
        index -= 1;
        window.dispatchEvent(new PopStateEvent("popstate"));
      }
    },
  };
};

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  resetLayers();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

/** Lets zero-delay timers run; never long enough for a fallback timer. */
const nextTask = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** `/cellars/add`: the sheet its route opens, and its Cancel. */
function RouteSheet() {
  const [open, setOpen] = useState(true);
  const close = useCloseToParent("/cellars");
  const cancel = () => {
    setOpen(false);
    close();
  };
  useOverlayLayer(open, cancel);
  return (
    <button type="button" onClick={cancel}>
      Cancel
    </button>
  );
}

describe("closing a route's sheet (R-91)", () => {
  for (const [behind, stack, goes] of [
    ["no page of ours", ["/cellars/add"], "/cellars"],
    ["the cellars", ["/cellars", "/cellars/add"], "back"],
  ] as const) {
    test(`with ${behind} behind it, it goes to ${goes}, once its own entry is off`, async () => {
      window.sessionStorage.setItem("ca:nav-stack", JSON.stringify(stack));
      moves.length = 0;
      const history = fakeHistory();
      await act(async () => root.render(<RouteSheet />));
      await settle();
      await act(async () => document.querySelector("button")?.click());
      await nextTask();
      assert.deepEqual(moves, [], "asked before the sheet's entry was off");
      await act(async () => history.popBack());
      await nextTask();
      assert.deepEqual(moves, [goes]);
      window.sessionStorage.clear();
    });
  }
});

/** An overlay as New cellar's sheet is one, with its Make cellar. */
function Sheet({ onOpen }: { onOpen: () => void }) {
  const [open, setOpen] = useState(true);
  useOverlayLayer(open, () => setOpen(false));
  return (
    <button
      type="button"
      onClick={() => openAfterClose(() => setOpen(false), onOpen)}
    >
      Make cellar
    </button>
  );
}

describe("New cellar (H5-125)", () => {
  test("Make cellar opens the new shelf after the sheet's entry is gone", async () => {
    const history = fakeHistory();
    const pushedAt: number[] = [];
    await act(async () =>
      root.render(<Sheet onOpen={() => pushedAt.push(history.index)} />),
    );
    await settle();
    assert.equal(history.index, 1, "the open sheet has its entry");
    await act(async () => document.querySelector("button")?.click());
    // The close's Back and the deferred push each wait a zero timer.
    await nextTask();
    assert.equal(history.pendingBacks, 1, "closing asks for Back");
    assert.deepEqual(pushedAt, [], "nothing is pushed onto the sheet's entry");
    await act(async () => history.popBack());
    await nextTask();
    assert.deepEqual(pushedAt, [0], "the push lands on the page's own entry");
  });
});

describe("New cellar's type (F-76, H5C-cellara-3)", () => {
  test("the title at the board's 24/28 light; labels t-head on a phone, the dialog's 13 px ink-2 from md", async () => {
    const { CELLAR_FORM_TITLE, CELLAR_FIELD_LABEL } =
      await import("./CellarForm");
    const title = CELLAR_FORM_TITLE.split(" ");
    assert.ok(title.includes("t-title") && title.includes("font-light"));
    assert.ok(!title.includes("t-large"), "not the page's large title");
    const label = CELLAR_FIELD_LABEL.split(" ");
    for (const cls of ["t-head", "md:t-cap", "md:text-ink-2"]) {
      assert.ok(label.includes(cls), cls);
    }
  });

  test("F-263 (walk-b N7): Where it is wears the same label style as Name", async () => {
    const { CELLAR_FIELD_LABEL, LocationField } = await import("./CellarForm");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { Client, Provider } = await import("urql");
    const client = new Client({ url: "http://test.invalid", exchanges: [] });
    const html = renderToStaticMarkup(
      <Provider value={client}>
        <LocationField
          place={null}
          onChange={() => {}}
          text=""
          onTextChange={() => {}}
          inputId="where"
          disabled={false}
        />
      </Provider>,
    );
    const legend = html.match(/<legend[^>]*class="([^"]*)"/)?.[1] ?? "";
    for (const cls of CELLAR_FIELD_LABEL.split(" ")) {
      assert.ok(legend.split(" ").includes(cls), cls);
    }
  });
});

describe("Who sees where a cellar is (V3-4, L18)", () => {
  for (const place of [null, { id: "p1", name: "Home" }]) {
    test(`the form says so ${place === null ? "before" : "after"} a place is picked`, async () => {
      const { LocationField } = await import("./CellarForm");
      const { renderToStaticMarkup } = await import("react-dom/server");
      const { Client, Provider } = await import("urql");
      const client = new Client({ url: "http://test.invalid", exchanges: [] });
      const html = renderToStaticMarkup(
        <Provider value={client}>
          <LocationField
            place={place}
            onChange={() => {}}
            text=""
            onTextChange={() => {}}
            inputId="where"
            disabled={false}
          />
        </Provider>,
      );
      assert.match(html, /Only you, co-owners and friends see this\./);
    });
  }
});

describe("New cellar's Co-owners (F-286)", () => {
  const markup = async (value: string[]) => {
    const { CoOwnersField } = await import("./CellarForm");
    const { renderToStaticMarkup } = await import("react-dom/server");
    return renderToStaticMarkup(
      <CoOwnersField
        id="co"
        friends={[{ id: "u2", displayName: "Bo", avatarUrl: "" }]}
        value={value}
        onOpen={() => {}}
      />,
    );
  };
  const classesOf = (html: string, pattern: RegExp) =>
    (html.match(pattern)?.[1] ?? "").split(" ");

  test("from md it is the board's row: glyph, the words Co-owners, who, chevron", async () => {
    const html = await markup([]);
    const row =
      html.match(
        /<button[^>]*data-slot="co-owner-row"[\s\S]*?<\/button>/,
      )?.[0] ?? "";
    assert.ok(row, "one row button");
    assert.match(row, /aria-label="Co-owners: none"/);
    // The row's own words and glyph, shown from md.
    assert.match(row, /<svg[^>]*class="[^"]*\bmd:block\b/);
    assert.match(
      row,
      /<span[^>]*class="[^"]*\bmd:inline\b[^"]*"[^>]*>Co-owners</,
    );
    assert.match(row, />None</);
    const cls = classesOf(row, /^<button[^>]*class="([^"]*)"/);
    for (const c of ["md:rounded-none", "md:border-x-0", "md:bg-transparent"])
      assert.ok(cls.includes(c), c);
    assert.ok(cls.includes("border-edge-2"), "keeps a 3:1 boundary");
  });

  test("the field label above it is the phone's only", async () => {
    const html = await markup(["u2"]);
    const label = classesOf(html, /<label[^>]*class="([^"]*)"[^>]*>Co-owners/);
    assert.ok(label.includes("md:hidden"));
    assert.match(html, /aria-label="Co-owners: Bo"/);
  });
});

describe("Edit cellar's count (F-161)", () => {
  test("bottles or bags, never items", () => {
    assert.equal(cellarCountLine(28, ["WINE", "BEER"]), "28 bottles");
    assert.equal(cellarCountLine(1), "1 bottle");
    assert.equal(cellarCountLine(24, ["COFFEE", "TEA"]), "24 bags");
    assert.equal(cellarCountLine(0), "Empty");
  });
});

/**
 * L29: the cellar's location (`placeId`, H5-186). A write sends a place only
 * when the person chose one: a new cellar with none sends no key, and Edit
 * sends `placeId` only when the field was changed, so saving a rename never
 * clears or overwrites a place the form could not read.
 */
describe("Cellar location write (L29)", () => {
  const base = {
    name: "  Garage  ",
    privacy: "FRIENDS",
    co_owners: ["u2"],
  } as const;
  const place = { id: "p1", name: "Corner shop" };

  test("a new cellar with no place sends no placeId", () => {
    const input = cellarWriteInput(
      { ...base, co_owners: [...base.co_owners], place: null },
      { editing: false, placeChanged: false },
    );
    assert.deepEqual(input, {
      name: "Garage",
      privacy: "FRIENDS",
      coOwnerIds: ["u2"],
    });
    assert.equal("placeId" in input, false);
  });

  test("a new cellar sends the chosen place's id", () => {
    const input = cellarWriteInput(
      { ...base, co_owners: [], place },
      { editing: false, placeChanged: true },
    );
    assert.equal(input.placeId, "p1");
  });

  test("Edit with the place untouched sends no placeId", () => {
    const input = cellarWriteInput(
      { ...base, co_owners: [], place },
      { editing: true, placeChanged: false },
    );
    assert.equal("placeId" in input, false);
  });

  test("Edit with the place unread never writes one", () => {
    const input = cellarWriteInput(
      { ...base, co_owners: [], place: undefined },
      { editing: true, placeChanged: true },
    );
    assert.equal("placeId" in input, false);
  });

  test("Edit that removes the place clears it with null", () => {
    const input = cellarWriteInput(
      { ...base, co_owners: [], place: null },
      { editing: true, placeChanged: true },
    );
    assert.equal(input.placeId, null);
  });

  test("RESILIENCE-8: Edit sends only what changed since the form opened", () => {
    const was = { name: "Garage", privacy: "FRIENDS", co_owners: ["u2", "u3"] };
    const edit = (over: object) =>
      cellarWriteInput(
        { ...was, place, ...over } as Parameters<typeof cellarWriteInput>[0],
        {
          editing: true,
          placeChanged: false,
          was: was as NonNullable<
            Parameters<typeof cellarWriteInput>[1]["was"]
          >,
        },
      );
    assert.deepEqual(edit({ name: "Shed" }), { name: "Shed" });
    assert.deepEqual(edit({ privacy: "PRIVATE" }), { privacy: "PRIVATE" });
    assert.deepEqual(edit({ co_owners: ["u3"] }), { coOwnerIds: ["u3"] });
    assert.deepEqual(edit({ co_owners: ["u3", "u2"] }), {}, "the same people");
  });

  test("Edit that picks another place sends that id", () => {
    const input = cellarWriteInput(
      { ...base, co_owners: [], place: { id: "p2", name: "Lake house" } },
      { editing: true, placeChanged: true },
    );
    assert.equal(input.placeId, "p2");
  });
});

describe("New cellar's privacy follows Settings (F-13, FR-4)", () => {
  const checked = () =>
    [...document.querySelectorAll('[role="radio"][aria-checked="true"]')].map(
      (radio) => radio.textContent ?? "",
    );

  for (const [saved, label] of [
    ["PRIVATE", "Private"],
    ["FRIENDS", "Friends"],
    ["PUBLIC", "Public"],
  ] as const) {
    test(`"Who sees your cellars: ${label}" opens New cellar on ${label}`, async () => {
      savedPrivacy = saved;
      await act(async () =>
        root.render(<NewCellarSheet open onOpenChange={() => {}} />),
      );
      await settle();
      const on = checked();
      assert.equal(on.length, 1, "one privacy chip is selected");
      assert.match(on[0] ?? "", new RegExp(label));
    });
  }

  test("unread, it starts Private, never wider", () => {
    assert.equal(newCellarDefaults(null).privacy, "PRIVATE");
    assert.equal(newCellarDefaults(undefined).privacy, "PRIVATE");
    assert.equal(newCellarDefaults("PUBLIC").privacy, "PUBLIC");
  });
});

describe("what is typed is kept (L7)", () => {
  const nameField = () =>
    document.querySelector<HTMLInputElement>('input[aria-label="Name"]');
  const type = (value: string) =>
    act(async () => {
      const input = nameField();
      assert.ok(input);
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(input),
        "value",
      )?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const press = (label: string) =>
    act(async () => {
      [...document.querySelectorAll("button")]
        .find((button) => button.textContent?.trim() === label)
        ?.click();
    });
  /** Edit cellar, over what the cellar reads as now. */
  const edit = (
    key: string,
    now: { name: string; privacy: "PRIVATE" | "PUBLIC" },
  ) =>
    act(async () =>
      root.render(
        <CellarForm
          key={key}
          id="c1"
          friends={[]}
          defaults={{ ...now, co_owners: [], place: null }}
          onSubmitted={() => {}}
          onCancel={() => {}}
        />,
      ),
    );

  beforeEach(() => {
    window.sessionStorage.clear();
    viewer.id = "a";
    savedPrivacy = null;
    sent.length = 0;
    answer = {};
  });

  test("DESK-13: a name typed in New cellar survives the sheet and dialog swap", async () => {
    const sheet = (key: string) =>
      act(async () =>
        root.render(<NewCellarSheet key={key} open onOpenChange={() => {}} />),
      );
    await sheet("dialog");
    await settle();
    await type("Garage");
    await sheet("sheet");
    await settle();
    assert.equal(nameField()?.value, "Garage");
    assert.match(document.body.textContent ?? "", /Your draft/);
    await press("Cancel");
    await sheet("again");
    await settle();
    assert.equal(nameField()?.value, "");
  });

  test("RESILIENCE-12: an edit comes back, and saves only what was typed", async () => {
    await edit("first", { name: "Home", privacy: "PRIVATE" });
    await type("House");
    // Made Public elsewhere before the form opens again.
    await edit("second", { name: "Home", privacy: "PUBLIC" });
    assert.equal(nameField()?.value, "House");
    await press("Save");
    assert.deepEqual(sent, [{ cellarId: "c1", input: { name: "House" } }]);
  });

  test("R-43: a name typed before the session answers keeps the older draft's audience", async () => {
    window.sessionStorage.setItem(
      "ca.draft:a:cellar:c1",
      JSON.stringify({ name: "Older", privacy: "PUBLIC" }),
    );
    viewer.id = null;
    await edit("late", { name: "Home", privacy: "PRIVATE" });
    await type("House");
    viewer.id = "a";
    await edit("late", { name: "Home", privacy: "PRIVATE" });
    assert.equal(nameField()?.value, "House");
    await press("Save");
    assert.deepEqual(sent, [
      { cellarId: "c1", input: { name: "House", privacy: "PUBLIC" } },
    ]);
  });

  test("a newer read behind the open form is not sent as an edit (RESILIENCE-8)", async () => {
    await edit("same", { name: "Home", privacy: "PRIVATE" });
    await type("House");
    await edit("same", { name: "Home", privacy: "PUBLIC" });
    await press("Save");
    assert.deepEqual(sent, [{ cellarId: "c1", input: { name: "House" } }]);
  });

  test("RESILIENCE-9: signed out, Save says so, offers Sign in and keeps the name for its writer alone", async () => {
    answer = {
      data: {
        updateCellar: {
          __typename: "NotFoundError",
          code: "NOT_FOUND",
          reason: "SIGNED_OUT",
          message: "You’re signed out. Sign in again.",
        },
      },
    };
    await edit("first", { name: "Home", privacy: "PRIVATE" });
    await type("House");
    await press("Save");
    await settle();
    const page = document.body.textContent ?? "";
    assert.match(page, /You’re signed out\. Sign in again\./);
    assert.doesNotMatch(page, /doesn't exist|Check your connection/);
    assert.ok(
      [...document.querySelectorAll("button")].some(
        (button) => button.textContent === "Sign in",
      ),
    );
    assert.equal(nameField()?.value, "House");
    viewer.id = "b";
    await edit("theirs", { name: "Home", privacy: "PRIVATE" });
    assert.equal(nameField()?.value, "Home");
    viewer.id = "a";
    await edit("back", { name: "Home", privacy: "PRIVATE" });
    assert.equal(nameField()?.value, "House");
  });
});

describe("the form's sheet (VA-3, VA-4)", () => {
  const open = async () => {
    await act(async () =>
      root.render(
        <CellarSheet open onOpenChange={() => {}} title="Edit cellar">
          <CellarForm
            id="c1"
            friends={[]}
            defaults={{ name: "Home", privacy: "PRIVATE", co_owners: [] }}
            onSubmitted={() => {}}
            onCancel={() => {}}
          />
        </CellarSheet>,
      ),
    );
    await settle();
  };
  const save = () =>
    [...document.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "Save",
    );
  beforeEach(() => {
    window.sessionStorage.clear();
    viewer.id = "a";
    sent.length = 0;
    answer = {};
  });

  test("VA-3: from md Cancel and Save sit in the footer, outside what scrolls, and still save", async () => {
    desk = true;
    try {
      await open();
      const button = save();
      assert.ok(button?.closest('[data-slot="dialog-footer"]'));
      assert.equal(button.closest('[data-slot="dialog-body"]'), null);
      // The head stays over the scrolling fields, and Close over the head.
      assert.match(
        document.querySelector('[role="dialog"]')?.className ?? "",
        /\[aria-label=Close\]\]:z-20/,
      );
      assert.match(
        document.querySelector('[data-slot="dialog-body"]')?.className ?? "",
        /overflow-y-auto/,
      );
      assert.equal(
        button.getAttribute("form"),
        document.querySelector("form")?.id,
      );
      await act(async () => {
        const input = document.querySelector<HTMLInputElement>(
          'input[aria-label="Name"]',
        );
        assert.ok(input);
        Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(input),
          "value",
        )?.set?.call(input, "House");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => button.click());
      await settle();
      assert.deepEqual(sent, [{ cellarId: "c1", input: { name: "House" } }]);
    } finally {
      desk = false;
    }
  });

  test("VK-5: on a phone a refused save brings the reason and Save into view", async () => {
    await open();
    await act(async () => {
      const input = document.querySelector<HTMLInputElement>(
        'input[aria-label="Name"]',
      );
      assert.ok(input);
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(input),
        "value",
      )?.set?.call(input, "House");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    answer = {
      data: {
        updateCellar: {
          __typename: "ForbiddenError",
          code: "FORBIDDEN",
          reason: null,
          retryAt: null,
          message: "Only its owners can change this cellar.",
        },
      },
    };
    const shown: Element[] = [];
    const real = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this);
    };
    try {
      await act(async () => save()?.click());
      await settle();
    } finally {
      Element.prototype.scrollIntoView = real;
    }
    const box = shown.find((element) => element.contains(save() ?? null));
    assert.ok(box, "scrolled to Save");
    assert.match(box.textContent ?? "", /Only its owners/);
  });

  test("k-cellars-1: a refused save says why beside Save, once, and never as saved", async () => {
    desk = true;
    try {
      await open();
      await act(async () => {
        const input = document.querySelector<HTMLInputElement>(
          'input[aria-label="Name"]',
        );
        assert.ok(input);
        Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(input),
          "value",
        )?.set?.call(input, "House");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      answer = {
        data: {
          updateCellar: {
            __typename: "ForbiddenError",
            code: "FORBIDDEN",
            reason: null,
            retryAt: null,
            message: "Only its owners can change this cellar.",
          },
        },
      };
      await act(async () => save()?.click());
      await settle();
      const alerts = document.querySelectorAll('[role="alert"]');
      assert.equal(alerts.length, 1);
      assert.match(alerts[0]?.textContent ?? "", /Only its owners/);
      assert.ok(alerts[0]?.closest('[data-slot="dialog-footer"]'));
      // Above the buttons, and Save is there to press again.
      assert.ok(
        (alerts[0]?.compareDocumentPosition(save() as Node) ?? 0) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      );
    } finally {
      desk = false;
    }
  });

  test("VA-4: below md the sheet is a centred 560 at most, its buttons in the form", async () => {
    await open();
    assert.ok(save()?.closest("form"));
    assert.ok(document.querySelector('[class*="sm:max-md:max-w-[560px]"]'));
  });
});

/**
 * H-170: the real urql client and graphcache, and a server whose co-owners
 * change elsewhere while Edit is closed, or open.
 */
describe("Edit cellar's co-owners (H-170)", () => {
  const people = ["bo", "cy", "di"];
  let cellar = { name: "Home", coOwnerIds: ["bo", "cy"] };
  let refuse = false;
  let down = false;
  const wrote: { cellarId: string; input: { coOwnerIds?: string[] } }[] = [];
  const serve = async (_url: unknown, init?: RequestInit) => {
    const { query } = JSON.parse(String(init?.body));
    if (down) throw new TypeError("Failed to fetch");
    const node = () => ({
      __typename: "Cellar",
      id: "c1",
      privacy: "PRIVATE",
      createdById: "a",
      createdBy: { __typename: "UserProfile", id: "a", displayName: "Ann" },
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      itemCount: 0,
      finishedCount: 0,
      itemCounts: null,
      place: null,
      ...cellar,
      coOwners: {
        __typename: "UserProfileConnection",
        edges: cellar.coOwnerIds.map((id) => ({
          __typename: "UserProfileEdge",
          node: {
            __typename: "UserProfile",
            id,
            displayName: id,
            avatarUrl: null,
          },
        })),
      },
    });
    const data = query.includes("query MyCellarNames")
      ? { myCellars: { __typename: "CellarConnection", edges: [] } }
      : { cellar: node() };
    await new Promise((r) => setTimeout(r, 30));
    return new Response(JSON.stringify({ data }), {
      headers: { "content-type": "application/json" },
    });
  };
  let show: (open: boolean) => void = () => {};
  const Page = () => {
    const [open, setOpen] = useState(true);
    show = setOpen;
    return <EditCellarSheet open={open} onOpenChange={setOpen} cellarId="c1" />;
  };
  const buttonOf = (words: RegExp) =>
    [...document.querySelectorAll<HTMLElement>("button, [role=checkbox]")].find(
      (each) =>
        words.test(each.textContent ?? "") ||
        words.test(each.getAttribute("aria-label") ?? ""),
    );
  const until = async (what: string, done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i += 1) {
      await act(() => new Promise((r) => setTimeout(r, 10)));
    }
    assert.ok(done(), `${what}: ${document.body.textContent}`);
  };
  const press = (words: RegExp) =>
    act(async () => {
      const found = buttonOf(words);
      assert.ok(found, `${words}: ${document.body.textContent}`);
      found.click();
    });
  const form = () => document.querySelector("form");
  beforeEach(async () => {
    window.sessionStorage.clear();
    viewer.id = "a";
    live = true;
    refuse = false;
    down = false;
    cellar = { name: "Home", coOwnerIds: ["bo", "cy"] };
    wrote.length = 0;
    friendsRead = {
      ...friendsOk,
      rows: people.map((id) => ({ id, displayName: id, avatarUrl: "" })),
    };
    onWrite = (variables) => {
      const { input } = variables as (typeof wrote)[number];
      wrote.push(variables as (typeof wrote)[number]);
      if (refuse) {
        return {
          data: {
            updateCellar: {
              __typename: "ForbiddenError",
              code: "FORBIDDEN",
              reason: null,
              retryAt: null,
              message: "Only its maker can change its co-owners.",
            },
          },
        };
      }
      cellar = { ...cellar, ...input };
      return { data: { updateCellar: { __typename: "Cellar", id: "c1" } } };
    };
    const { client } = makeApiClient({ fetch: serve as typeof fetch });
    await act(async () =>
      root.render(
        <realUrql.Provider value={client}>
          <Page />
        </realUrql.Provider>,
      ),
    );
    await until("the form", () => form() !== null);
  });
  afterEach(() => {
    live = false;
    onWrite = null;
    friendsRead = friendsOk;
  });
  const toggle = async (name: string) => {
    await press(/^Co-owners/);
    await press(new RegExp(`${name}$`));
    await press(/^Done$/);
  };

  test("opened again, it starts from who shares it now", async () => {
    await act(async () => show(false));
    cellar = { name: "Garage", coOwnerIds: ["cy"] };
    await act(async () => show(true));
    assert.equal(form(), null, "no form on the older answer");
    await until("the form", () => form() !== null);
    assert.equal(
      document.querySelector<HTMLInputElement>("form input")?.value,
      "Garage",
    );
  });

  test("one added here: one removed elsewhere meanwhile stays removed", async () => {
    cellar.coOwnerIds = ["cy"];
    await toggle("di");
    await press(/^Save$/);
    await until("the write", () => wrote.length > 0);
    assert.deepEqual(wrote[0], {
      cellarId: "c1",
      input: { coOwnerIds: ["cy", "di"] },
    });
  });

  test("one removed here: one added elsewhere meanwhile stays", async () => {
    cellar.coOwnerIds = ["bo", "cy", "di"];
    await toggle("bo");
    await press(/^Save$/);
    await until("the write", () => wrote.length > 0);
    assert.deepEqual(wrote[0]?.input, { coOwnerIds: ["cy", "di"] });
  });

  test("a kept draft holds the change, so it puts nobody back either", async () => {
    await toggle("di");
    await act(async () => show(false));
    cellar.coOwnerIds = ["cy"];
    await act(async () => show(true));
    await until("the form", () => form() !== null);
    assert.match(document.body.textContent ?? "", /Your draft/);
    await press(/^Save$/);
    await until("the write", () => wrote.length > 0);
    assert.deepEqual(wrote[0]?.input, { coOwnerIds: ["cy", "di"] });
  });

  test("the co-owners can't be read at Save: nothing is sent, and the form stays", async () => {
    await toggle("di");
    down = true;
    await press(/^Save$/);
    await until("the reason", () =>
      /Couldn’t save this cellar/.test(document.body.textContent ?? ""),
    );
    assert.deepEqual(wrote, []);
    assert.ok(form());
    down = false;
    await press(/^Save$/);
    await until("the write", () => wrote.length > 0);
    assert.deepEqual(wrote[0]?.input, { coOwnerIds: ["bo", "cy", "di"] });
  });

  test("somebody who didn't make it: refused in words, nobody added", async () => {
    await toggle("di");
    refuse = true;
    await press(/^Save$/);
    await until("the refusal", () =>
      /Only its maker/.test(document.body.textContent ?? ""),
    );
    assert.deepEqual(cellar.coOwnerIds, ["bo", "cy"]);
  });
});

describe("VI-3: a read that failed offline", () => {
  const goes = (online: boolean) =>
    act(async () => {
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        get: () => online,
      });
      window.dispatchEvent(new Event(online ? "online" : "offline"));
      await new Promise((r) => setTimeout(r, 40));
    });
  const buttonOf = (words: string) =>
    [...document.querySelectorAll("button")].find(
      (each) => each.textContent?.trim() === words,
    );

  test("Edit cellar says so with a way to ask again, and opens once online", async () => {
    live = true;
    let edits = 0;
    const client = new realUrql.Client({
      url: "http://test.invalid/graphql",
      preferGetMethod: false,
      exchanges: [realUrql.fetchExchange],
      fetch: (async (_url: unknown, init?: RequestInit) => {
        const { operationName } = JSON.parse(String(init?.body));
        if (operationName === "CellarEdit") edits += 1;
        if (!navigator.onLine) throw new TypeError("Failed to fetch");
        const cellar = {
          __typename: "Cellar",
          id: "c1",
          name: "Basement Racks",
          privacy: "PRIVATE",
          createdById: "a",
          createdBy: { id: "a", displayName: "Ann" },
          coOwnerIds: [],
          coOwners: { edges: [] },
          itemCount: 0,
          finishedCount: 0,
          place: null,
        };
        return new Response(JSON.stringify({ data: { cellar } }), {
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch,
    });
    try {
      await goes(false);
      await act(async () => {
        root.render(
          <realUrql.Provider value={client}>
            <EditCellarSheet open onOpenChange={() => {}} cellarId="c1" />
          </realUrql.Provider>,
        );
        await new Promise((r) => setTimeout(r, 40));
      });
      assert.match(
        document.body.textContent ?? "",
        /Couldn’t open this cellar/,
      );
      assert.ok(buttonOf("Try again"));
      const before = edits;
      await goes(true);
      await settle();
      assert.equal(edits, before + 1, "asked once, not in a loop");
      assert.equal(
        document.querySelector<HTMLInputElement>("form input")?.value,
        "Basement Racks",
      );
    } finally {
      live = false;
      await goes(true);
    }
  });

  test("New cellar asks for the friends again once online, and leaves the form up", async () => {
    let retries = 0;
    friendsRead = {
      ...friendsOk,
      failure: { message: "Couldn’t reach the server." },
      retry: () => {
        retries += 1;
      },
    };
    const sheet = () =>
      act(async () => {
        root.render(<NewCellarSheet open onOpenChange={() => {}} />);
      });
    try {
      await goes(false);
      await sheet();
      await settle();
      const name = document.querySelector("form input");
      assert.ok(name);
      assert.equal(retries, 0);
      await goes(true);
      assert.equal(retries, 1);
      friendsRead = { ...friendsRead, loading: true };
      await sheet();
      assert.equal(document.querySelector("form input"), name, "still typing");
      await act(async () => buttonOf("Try again")?.click());
      assert.equal(retries, 2);
    } finally {
      friendsRead = friendsOk;
      await goes(true);
    }
  });
});
