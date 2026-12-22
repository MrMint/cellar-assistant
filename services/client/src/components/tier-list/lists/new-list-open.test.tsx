/**
 * New list, opened again (V2-b-8 / F-223) and its From my ratings row
 * (V2-fid-28 / F-218):
 *
 * - Cancel discards what was typed: the next New list opens blank, never on
 *   the kind an earlier cancelled open picked. A dismissal (Esc, outside, a
 *   swipe) still keeps the draft (LST-77).
 * - Focus arriving at the kind chips from outside lands on the checked chip,
 *   the group's one tab stop, never an unchecked chip (tabindex -1), so the
 *   dialog's opening focus reads the kind that is picked.
 * - From my ratings is drawn under who sees it whether or not the kind has
 *   ratings (Lists-desktop `new-list`); with none it is off and disabled, and
 *   says so, rather than missing.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/tier-lists" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, replace: () => {}, push: () => {} }),
  usePathname: () => "/tier-lists",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({ push: () => {}, replace: () => {}, back: () => {} }),
}));
mock.module("../actions", () => ({
  useTierListActions: () => ({
    addTierListAction: () => Promise.resolve({ success: true }),
    editTierListAction: () => Promise.resolve({ success: true }),
  }),
}));

const React = await import("react");
const viewer = { id: "u-1" as string | null };
const realAuth = { ...(await import("@/lib/api/auth-client")) };
mock.module("@/lib/api/auth-client", () => ({
  ...realAuth,
  useSession: () => ({
    session: viewer.id === null ? null : { user: { id: viewer.id } },
    status: "ready",
  }),
}));

const { act } = React;
const { createRoot, hydrateRoot } = await import("react-dom/client");
const { renderToString } = await import("react-dom/server");
const { Client, fetchExchange, Provider } = await import("urql");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { TierListForm } = await import("../TierListForm");
const { NewListSheet } = await import("./ListSheets");
const { newListDraftKey, readDraft } = await import("./new-list-draft");

/** What every query answers; null leaves it unanswered. */
let answers: object | null = null;
const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [fetchExchange],
  fetch: (async () =>
    answers === null
      ? new Promise<Response>(() => {})
      : new Response(JSON.stringify({ data: answers }), {
          headers: { "content-type": "application/json" },
        })) as never,
});

async function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (next: React.ReactNode) =>
    act(async () => {
      root.render(
        <Provider value={client}>
          <TooltipProvider>{next}</TooltipProvider>
        </Provider>,
      );
    });
  await render(node);
  return {
    host,
    render,
    unmount: () => act(() => root.unmount()),
  };
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const radios = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[role="radio"]'));
const chip = (label: string) => {
  const found = radios().find((r) => r.textContent?.trim() === label);
  assert.ok(found, `no ${label} chip`);
  return found;
};
const button = (label: string) => {
  const found = Array.from(document.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === label,
  );
  assert.ok(found, `no ${label} button`);
  return found;
};

describe("New list, opened again", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    viewer.id = "u-1";
    document.body.innerHTML = "";
  });

  test("F-223: Cancel discards the picked kind; the next open is blank", async () => {
    const sheet = (open: boolean) => (
      <NewListSheet open={open} onOpenChange={(next) => opens.push(next)} />
    );
    const opens: boolean[] = [];
    const view = await mount(sheet(true));
    await settle();
    await act(async () => chip("Beers").click());
    assert.equal(chip("Beers").getAttribute("aria-checked"), "true");
    await act(async () => button("Cancel").click());
    assert.deepEqual(opens, [false]);
    assert.equal(
      readDraft(window.sessionStorage, newListDraftKey("u-1")),
      null,
      "the draft is kept",
    );
    await view.render(sheet(false));
    await settle();
    await view.render(sheet(true));
    await settle();
    assert.equal(chip("Wines").getAttribute("aria-checked"), "true");
    assert.equal(chip("Beers").getAttribute("aria-checked"), "false");
    await view.unmount();
  });

  test("kept as you type, for the person who typed it", async () => {
    const sheet = <NewListSheet open onOpenChange={() => {}} />;
    window.sessionStorage.setItem(
      "ca:new-list-draft",
      JSON.stringify({ name: "Whose?", list_type: "beer" }),
    );
    const view = await mount(sheet);
    await settle();
    assert.equal(window.sessionStorage.length, 0, "the unkeyed draft is left");
    await act(async () => chip("Beers").click());
    // The session ends and somebody else signs in, on the same open sheet.
    viewer.id = null;
    await view.render(<NewListSheet open onOpenChange={() => {}} />);
    await act(async () => chip("Spirits").click());
    viewer.id = "u-2";
    await view.render(<NewListSheet open onOpenChange={() => {}} />);
    await settle();
    assert.equal(chip("Wines").getAttribute("aria-checked"), "true");
    assert.doesNotMatch(document.body.textContent ?? "", /Your draft/);
    assert.equal(
      readDraft(window.sessionStorage, newListDraftKey("u-2")),
      null,
    );
    await view.unmount();
    // A reload, and the first person back.
    viewer.id = "u-1";
    const again = await mount(sheet);
    await settle();
    assert.equal(chip("Spirits").getAttribute("aria-checked"), "true");
    assert.match(document.body.textContent ?? "", /Your draft/);
    await again.unmount();
  });

  test("R-24: a name typed before the session answered is kept", async () => {
    viewer.id = null;
    const sheet = (open: boolean) => (
      <NewListSheet open={open} onOpenChange={() => {}} />
    );
    const name = () => {
      const input =
        document.querySelector<HTMLInputElement>('input[id$="-name"]');
      assert.ok(input, "no name field");
      return input;
    };
    const view = await mount(sheet(true));
    await settle();
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(name()),
        "value",
      )?.set?.call(name(), "Fridays");
      name().dispatchEvent(new Event("input", { bubbles: true }));
    });
    assert.equal(window.sessionStorage.length, 0, "kept for nobody");
    viewer.id = "u-1";
    await view.render(sheet(true));
    await view.render(sheet(false));
    await settle();
    await view.render(sheet(true));
    await settle();
    assert.equal(name().value, "Fridays");
    assert.match(document.body.textContent ?? "", /Your draft/);
    await view.unmount();
  });

  test("R-43: a name typed before the session answered goes over the older draft, keeping its focus", async () => {
    const key = newListDraftKey("u-1") ?? "";
    const older = {
      name: "Older",
      description: "For the party",
      privacy: "FRIENDS",
      list_type: "beer",
      fromRatings: false,
    };
    window.sessionStorage.setItem(key, JSON.stringify(older));
    viewer.id = null;
    const sheet = () => <NewListSheet open onOpenChange={() => {}} />;
    const field = (name: string) => {
      const input = document.querySelector<HTMLInputElement>(
        `input[id$="-${name}"]`,
      );
      assert.ok(input, `no ${name} field`);
      return input;
    };
    const view = await mount(sheet());
    await settle();
    const typing = field("name");
    await act(async () => {
      typing.focus();
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(typing),
        "value",
      )?.set?.call(typing, "Fridays");
      typing.dispatchEvent(new Event("input", { bubbles: true }));
    });
    viewer.id = "u-1";
    await view.render(sheet());
    await settle();
    assert.equal(field("name"), typing, "the field typed in is another one");
    assert.equal(document.activeElement, typing);
    assert.equal(typing.value, "Fridays");
    assert.equal(field("description").value, "For the party");
    assert.equal(chip("Beers").getAttribute("aria-checked"), "true");
    assert.match(document.body.textContent ?? "", /Your draft/);
    assert.deepEqual(readDraft(window.sessionStorage, key), {
      ...older,
      name: "Fridays",
    });
    await view.unmount();
  });

  test("F-223: focus arriving at the chips lands on the checked one", async () => {
    const view = await mount(
      <TierListForm
        onSubmitted={() => {}}
        defaults={{ name: "", list_type: "beer", privacy: "PRIVATE" }}
      />,
    );
    const places = chip("Places");
    assert.equal(places.getAttribute("tabindex"), "-1");
    await act(async () => places.focus());
    assert.equal(document.activeElement, chip("Beers"));
    await view.unmount();
  });

  test("F-223: the arrows still move between chips", async () => {
    const view = await mount(
      <TierListForm
        onSubmitted={() => {}}
        defaults={{ name: "", list_type: "beer", privacy: "PRIVATE" }}
      />,
    );
    await act(async () => chip("Beers").focus());
    await act(async () => {
      chip("Beers").dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    assert.equal(document.activeElement, chip("Wines"));
    await view.unmount();
  });

  test("START-31: a new list opens on the kind rated most", async () => {
    const templates = (counts: Record<string, number>) => ({
      me: {
        __typename: "Viewer",
        id: "me",
        tierListTemplates: {
          edges: Object.entries(counts).map(([listType, ratedCount]) => ({
            node: { listType, ratedCount },
          })),
        },
      },
    });
    answers = templates({ place: 1, beer: 6, wine: 2 });
    try {
      const sheet = (open: boolean) => (
        <NewListSheet open={open} onOpenChange={() => {}} />
      );
      const view = await mount(sheet(true));
      await settle();
      assert.equal(chip("Beers").getAttribute("aria-checked"), "true");
      const name = () =>
        document.querySelector<HTMLInputElement>('input[id$="-name"]')?.value;
      assert.equal(name(), "My beers");
      await view.unmount();
    } finally {
      answers = null;
    }
  });

  test("F-218: From my ratings sits under who sees it with no ratings, off and disabled", async () => {
    const view = await mount(<TierListForm onSubmitted={() => {}} />);
    const text = view.host.textContent ?? "";
    assert.match(text, /From my ratings/);
    assert.match(text, /No wines rated yet/);
    assert.ok(
      text.indexOf("Who sees it") < text.indexOf("From my ratings"),
      "under who sees it",
    );
    const toggle = view.host.querySelector('[role="switch"]');
    assert.ok(toggle, "no switch");
    assert.equal(toggle.getAttribute("aria-checked"), "false");
    assert.ok(toggle.hasAttribute("disabled"), "a switch with nothing to add");
    await view.unmount();
  });
});

/**
 * R-190: a cold load on a desktop draws the phone's sheet, then the dialog,
 * so the form typed into is replaced by another. Once the width is known, an
 * open form stays the same one as the window crosses 900 px (VQ-2 to VQ-8).
 */
describe("R-190: New list keeps what was typed, whatever the width does", () => {
  const width = Object.assign(new EventTarget(), { matches: false });
  const resize = (wide: boolean) =>
    act(async () => {
      width.matches = wide;
      width.dispatchEvent(
        Object.assign(new Event("change"), { matches: wide }),
      );
    });
  const real = window.matchMedia;
  beforeEach(() => {
    window.sessionStorage.clear();
    document.body.innerHTML = "";
    width.matches = false;
    window.matchMedia = (() => width) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = real;
  });
  const field = (name: string) => {
    const found = document.querySelector<HTMLInputElement>(
      `input[id$="-${name}"]`,
    );
    assert.ok(found, `no ${name} field`);
    return found;
  };
  const type = (name: string, text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(field(name)),
        "value",
      )?.set?.call(field(name), text);
      field(name).dispatchEvent(new Event("input", { bubbles: true }));
    });
  const sheet = () => <NewListSheet open onOpenChange={() => {}} />;

  for (const id of ["u-1", null]) {
    test(`all of it stays, ${id === null ? "before the session answers" : "signed in"}`, async () => {
      viewer.id = id;
      const view = await mount(sheet());
      await settle();
      const first = field("name");
      await type("name", "Fridays");
      await type("description", "With Ana");
      await act(async () => chip("Beers").click());
      first.focus();
      await resize(true);
      assert.equal(field("name"), first, "the form is the same one");
      assert.equal(document.activeElement, first);
      assert.equal(field("name").value, "Fridays");
      assert.equal(field("description").value, "With Ana");
      assert.equal(chip("Beers").getAttribute("aria-checked"), "true");
      await act(async () => chip("Wines").click());
      assert.equal(field("name").value, "Fridays");
      await resize(false);
      assert.equal(field("name").value, "Fridays");
      assert.equal(chip("Wines").getAttribute("aria-checked"), "true");
      viewer.id = "u-1";
      await view.render(sheet());
      await settle();
      assert.equal(
        readDraft(window.sessionStorage, newListDraftKey("u-1"))?.name,
        "Fridays",
      );
      await view.unmount();
    });
  }

  test("a cold desktop load: typed in the sheet, it is in the dialog drawn after", async () => {
    viewer.id = "u-1";
    width.matches = true;
    const page = (
      <React.Suspense fallback={null}>
        <Provider value={client}>
          <TooltipProvider>{sheet()}</TooltipProvider>
        </Provider>
      </React.Suspense>
    );
    const host = document.body.appendChild(document.createElement("div"));
    host.innerHTML = renderToString(page);
    // Typed as soon as the field shows, before the width's own render.
    const drawn: { field: Element; shape: string | null | undefined }[] = [];
    const watch = new MutationObserver(() => {
      const input =
        document.querySelector<HTMLInputElement>('input[id$="-name"]');
      if (input === null || drawn.some((d) => d.field === input)) return;
      const shape = input.closest('[role="dialog"]')?.getAttribute("data-slot");
      drawn.push({ field: input, shape });
      if (drawn.length > 1) return;
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(input),
        "value",
      )?.set?.call(input, "Fridays");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    watch.observe(document.body, { childList: true, subtree: true });
    // Outside act, which would run both renders before anyone could type.
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    env.IS_REACT_ACT_ENVIRONMENT = false;
    const root = hydrateRoot(host, page);
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.deepEqual(
        drawn.map((d) => d.shape),
        ["bottom-sheet", "dialog-content"],
      );
      assert.equal(field("name").value, "Fridays");
    } finally {
      watch.disconnect();
      root.unmount();
      await new Promise((resolve) => setTimeout(resolve, 20));
      env.IS_REACT_ACT_ENVIRONMENT = true;
    }
  });

  test("a name the form wrote still follows the kind", async () => {
    viewer.id = "u-1";
    const view = await mount(sheet());
    await settle();
    await act(async () => chip("Beers").click());
    await resize(true);
    assert.equal(field("name").value, "My beers");
    await act(async () => chip("Teas").click());
    assert.equal(field("name").value, "My teas");
    await view.unmount();
  });

  test("an older draft that came late doesn't come back over what followed", async () => {
    const key = newListDraftKey("u-1") ?? "";
    window.sessionStorage.setItem(
      key,
      JSON.stringify({ name: "Older", list_type: "beer" }),
    );
    viewer.id = null;
    const view = await mount(sheet());
    await settle();
    await type("name", "Fridays");
    viewer.id = "u-1";
    await view.render(sheet());
    await settle();
    await type("name", "Saturdays");
    await resize(true);
    assert.equal(field("name").value, "Saturdays");
    assert.equal(chip("Beers").getAttribute("aria-checked"), "true");
    assert.equal(readDraft(window.sessionStorage, key)?.name, "Saturdays");
    await view.unmount();
  });

  test("a kind picked and nothing typed is still kept", async () => {
    viewer.id = "u-1";
    const view = await mount(sheet());
    await settle();
    await act(async () => chip("Beers").click());
    await resize(true);
    assert.equal(
      readDraft(window.sessionStorage, newListDraftKey("u-1"))?.list_type,
      "beer",
    );
    await view.unmount();
  });

  test("nobody else's: the next person's form is blank at any width", async () => {
    viewer.id = "u-1";
    const view = await mount(sheet());
    await settle();
    await type("name", "Fridays");
    viewer.id = "u-2";
    await view.render(sheet());
    await settle();
    await resize(true);
    assert.equal(field("name").value, "My wines");
    assert.equal(
      readDraft(window.sessionStorage, newListDraftKey("u-2")),
      null,
    );
    await view.unmount();
  });
});
