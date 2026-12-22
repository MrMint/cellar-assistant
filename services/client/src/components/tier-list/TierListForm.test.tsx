/**
 * F-154 (lindex F-106): New list's Kind chips are one radio group, as
 * SegmentedControl is: `role="radiogroup"` named "Kind", each chip a
 * `role="radio"` with `aria-checked`, and only the checked chip a tab stop.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/tier-lists" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** The ratings' answer, landed by the test; and each list created. */
let land: (counts: Record<string, number>) => void = () => {};
const created: unknown[][] = [];
const realUrql = { ...(await import("urql")) };
mock.module("urql", () => ({
  ...realUrql,
  useQuery: () => {
    const [data, setData] = useState<unknown>();
    land = (counts) =>
      setData({
        me: {
          tierListTemplates: {
            edges: Object.entries(counts).map(([listType, ratedCount]) => ({
              node: { listType, ratedCount },
            })),
          },
        },
      });
    return [{ fetching: false, data }, () => {}];
  },
}));
const { validateTierListInput } = await import("./actions");
mock.module("./actions", () => ({
  validateTierListInput,
  useTierListActions: () => ({
    addTierListAction: async (...args: unknown[]) => {
      created.push(args);
      return { success: true, tierListId: "tl-new" };
    },
    editTierListAction: async () => ({ success: true }),
  }),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/tier-lists",
  useSearchParams: () => new URLSearchParams(),
}));

// After the DOM is there: React looks for it once, as it loads.
const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { renderToStaticMarkup } = await import("react-dom/server");
const { Client, Provider } = realUrql;
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { TierListForm } = await import("./TierListForm");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const html = () =>
  renderToStaticMarkup(
    <Provider value={client}>
      <TooltipProvider>
        <TierListForm onSubmitted={() => {}} onCancel={() => {}} />
      </TooltipProvider>
    </Provider>,
  );

/** The Kind group's opening tag: the radiogroup labelled by `…-kind`. */
const kindGroup = (markup: string) =>
  markup
    .match(/<div[^>]*>/g)
    ?.find((tag) => tag.includes('role="radiogroup"') && /-kind"/.test(tag)) ??
  "";
/** The opening tag of each radio inside the Kind group. */
const radios = (markup: string) => {
  const group = kindGroup(markup);
  if (group === "") return [];
  const body = markup.slice(markup.indexOf(group) + group.length);
  return (
    body
      .slice(0, body.indexOf("</div>"))
      .match(/<button[^>]*role="radio"[^>]*>/g) ?? []
  );
};

describe("TierListForm Kind (F-154)", () => {
  test("the chips are a radiogroup labelled Kind, not a group of buttons", () => {
    const markup = html();
    const group = kindGroup(markup);
    assert.ok(group !== "", "a radiogroup holds the chips");
    const labelledBy = group.match(/aria-labelledby="([^"]+)"/)?.[1] ?? "";
    assert.match(markup, new RegExp(`id="${labelledBy}"[^>]*>Kind<`));
    assert.doesNotMatch(markup, /<fieldset/);
  });

  test("each kind is a radio; one is checked and is the only tab stop", () => {
    const chips = radios(html());
    assert.ok(chips.length >= 6, `six or more kinds, got ${chips.length}`);
    const checked = chips.filter((tag) => tag.includes('aria-checked="true"'));
    assert.equal(checked.length, 1);
    assert.ok(chips.every((tag) => !tag.includes("aria-pressed")));
    const stops = chips.filter((tag) => !tag.includes('tabindex="-1"'));
    assert.deepEqual(stops, checked);
  });
});

describe("New list's suggested name follows the kind, never the caret", () => {
  const mount = async () => {
    created.length = 0;
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <TooltipProvider>
          <TierListForm onSubmitted={() => {}} />
        </TooltipProvider>,
      ),
    );
    const field = host.querySelector("input");
    assert.ok(field);
    const chip = (label: string) =>
      [...host.querySelectorAll<HTMLElement>('[role="radio"]')].find(
        (radio) => radio.textContent?.trim() === label,
      );
    return {
      field,
      /** Focus, the tap's own caret at the end, then its click. */
      tap: () =>
        act(async () => {
          field.focus();
          field.setSelectionRange(field.value.length, field.value.length);
          field.click();
        }),
      blur: () => act(async () => field.blur()),
      type: (text: string) =>
        act(async () => {
          Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "value",
          )?.set?.call(field, text);
          field.dispatchEvent(new Event("input", { bubbles: true }));
        }),
      chip,
      kind: (label: string) => act(async () => chip(label)?.click()),
      submit: () =>
        act(async () => {
          host
            .querySelector("form")
            ?.dispatchEvent(
              new Event("submit", { bubbles: true, cancelable: true }),
            );
          await new Promise((resolve) => setTimeout(resolve, 5));
        }),
      picked: () =>
        field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0),
      done: async () => {
        await act(async () => root.unmount());
        host.remove();
      },
    };
  };

  test("i-lists-3: the ratings' answer leaves a focused name selected, and leaving it brings it up to date", async () => {
    const form = await mount();
    await form.tap();
    await act(async () => land({ beer: 9 }));
    assert.equal(form.field.value, "My wines");
    assert.equal(form.picked(), "My wines");
    await form.blur();
    assert.equal(form.field.value, "My beers");
    await form.tap();
    assert.equal(form.picked(), "My beers");
    await form.done();
  });

  test("R-190: a suggestion that changes just after the focus is selected again", async () => {
    const form = await mount();
    await act(async () => {
      // The focus lands before the new kind's name is drawn.
      form.chip("Beers")?.click();
      form.field.focus();
      form.field.select();
    });
    assert.equal(form.field.value, "My beers");
    assert.equal(form.picked(), "My beers");
    await form.type("Fridays");
    form.field.setSelectionRange(2, 2);
    await act(async () => land({ tea: 9 }));
    assert.equal(form.picked(), "", "a typed name was selected");
    await form.done();
  });

  test("i-lists-3: created from the focused field, it has the kind's name", async () => {
    const form = await mount();
    await form.tap();
    await act(async () => land({ beer: 9 }));
    await form.submit();
    assert.deepEqual(
      [created.length, created[0]?.[0], created[0]?.[3]],
      [1, "My beers", "beer"],
    );
    await form.done();
  });

  test("i-lists-3: a name typed there is kept", async () => {
    const form = await mount();
    await form.tap();
    await act(async () => land({ beer: 9 }));
    await form.type("Fridays");
    await form.blur();
    assert.equal(form.field.value, "Fridays");
    await form.done();
  });

  test("i-lists-4: a name the form filled in again is selected again", async () => {
    const form = await mount();
    await form.tap();
    await form.type("");
    await form.blur();
    assert.equal(form.field.value, "");
    await form.kind("Beers");
    assert.equal(form.field.value, "My beers");
    await form.tap();
    assert.equal(form.picked(), "My beers");
    await form.done();
  });

  test("i-lists-4: a name you typed is never swapped, even the form's own words", async () => {
    const form = await mount();
    await form.type("Fridays");
    await form.type("My wines");
    await form.blur();
    await form.kind("Beers");
    assert.equal(form.field.value, "My wines");
    await form.done();
  });
});
