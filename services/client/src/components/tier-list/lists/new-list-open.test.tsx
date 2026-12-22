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
 * - From my ratings is drawn under who can see it whether or not the kind has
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
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { Client, fetchExchange, Provider } = await import("urql");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { TierListForm } = await import("../TierListForm");
const { NewListSheet } = await import("./ListSheets");
const { NEW_LIST_DRAFT_KEY, readDraft } = await import("./new-list-draft");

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
    window.sessionStorage.removeItem(NEW_LIST_DRAFT_KEY);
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
    assert.equal(readDraft(window.sessionStorage), null, "the draft is kept");
    await view.render(sheet(false));
    await settle();
    await view.render(sheet(true));
    await settle();
    assert.equal(chip("Wines").getAttribute("aria-checked"), "true");
    assert.equal(chip("Beers").getAttribute("aria-checked"), "false");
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

  test("F-218: From my ratings sits under who can see it with no ratings, off and disabled", async () => {
    const view = await mount(<TierListForm onSubmitted={() => {}} />);
    const text = view.host.textContent ?? "";
    assert.match(text, /From my ratings/);
    assert.match(text, /No wines rated yet/);
    assert.ok(
      text.indexOf("Who can see it") < text.indexOf("From my ratings"),
      "under who can see it",
    );
    const toggle = view.host.querySelector('[role="switch"]');
    assert.ok(toggle, "no switch");
    assert.equal(toggle.getAttribute("aria-checked"), "false");
    assert.ok(toggle.hasAttribute("disabled"), "a switch with nothing to add");
    await view.unmount();
  });
});
