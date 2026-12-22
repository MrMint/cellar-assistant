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
import { beforeEach, describe, test } from "node:test";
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
const { createRoot } = await import("react-dom/client");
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
