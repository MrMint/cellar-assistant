/**
 * List details: what you typed survives a dismissal (LISTS-9), and deleting
 * the list leaves its page once, by replacing it (LISTS-2).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/tier-lists/tl-1" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const moves: string[] = [];
const toasts: string[] = [];
const edits: unknown[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    refresh: () => moves.push("refresh"),
    replace: () => {},
    push: () => {},
  }),
  usePathname: () => "/tier-lists/tl-1",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({
    push: (href: string) => moves.push(`push ${href}`),
    replace: (href: string) => moves.push(`replace ${href}`),
    back: () => moves.push("back"),
  }),
}));
mock.module("@/components/app/notify", () => ({
  notify: (text: string) => toasts.push(text),
}));
const { validateTierListInput } = await import("../actions");
mock.module("../actions", () => ({
  validateTierListInput,
  useTierListActions: () => ({
    addTierListAction: () => Promise.resolve({ success: true }),
    editTierListAction: (...args: unknown[]) => {
      edits.push(args);
      return Promise.resolve({ success: true });
    },
  }),
}));

const viewer = { id: "u-1" as string | null };
const realAuth = { ...(await import("@/lib/api/auth-client")) };
mock.module("@/lib/api/auth-client", () => ({
  ...realAuth,
  useSession: () => ({
    session: viewer.id === null ? null : { user: { id: viewer.id } },
    status: "ready",
  }),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, fetchExchange, Provider } = await import("urql");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { ListDetailsForm } = await import("./ListSheets");
const { DeleteTierListButton } = await import("../DeleteTierListButton");
const { detailsDraftKey, draftStorage, readDraft } =
  await import("./new-list-draft");

const FORBIDDEN = {
  __typename: "ForbiddenError",
  code: "FORBIDDEN",
  message: "That isn't yours to change.",
};
let deleted: object = { __typename: "DeletedTierList", id: "tl-1" };
const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [fetchExchange],
  fetch: (async () =>
    new Response(JSON.stringify({ data: { deleteTierList: deleted } }), {
      headers: { "content-type": "application/json" },
    })) as never,
});

const list = {
  id: "tl-1",
  name: "Fridge beers",
  description: null,
  privacy: "PRIVATE",
  listType: "beer",
  itemCount: 3,
} as never;

const mount = async (node: React.ReactNode) => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <Provider value={client}>
        <TooltipProvider>{node}</TooltipProvider>
      </Provider>,
    ),
  );
  return () => act(async () => root.unmount());
};
const nameField = () => {
  const input = document.querySelector<HTMLInputElement>("input[id$='-name']");
  assert.ok(input, "no name field");
  return input;
};
const type = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input),
      "value",
    )?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = (label: string) =>
  act(async () => {
    const button = Array.from(document.querySelectorAll("button")).findLast(
      (b) => b.textContent?.trim().startsWith(label),
    );
    assert.ok(button, `no ${label}`);
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

beforeEach(() => {
  moves.length = 0;
  toasts.length = 0;
  viewer.id = "u-1";
  edits.length = 0;
  deleted = { __typename: "DeletedTierList", id: "tl-1" };
  window.sessionStorage.clear();
  document.body.innerHTML = "";
});

describe("List details keeps what you typed (LISTS-9)", () => {
  const form = () => (
    <ListDetailsForm
      tierList={list}
      onSubmitted={() => {}}
      onCancel={() => {}}
    />
  );
  test("a dismissed edit comes back as Your draft; Cancel forgets it", async () => {
    let unmount = await mount(form());
    assert.equal(nameField().value, "Fridge beers");
    await type(nameField(), "Garage beers");
    await unmount();

    unmount = await mount(form());
    assert.equal(nameField().value, "Garage beers");
    assert.match(document.body.textContent ?? "", /Your draft/);
    assert.deepEqual(edits, [], "a draft was saved to the list");
    await press("Cancel");
    assert.equal(
      readDraft(draftStorage(), detailsDraftKey("u-1", "tl-1")),
      null,
    );
    await unmount();

    unmount = await mount(form());
    assert.equal(nameField().value, "Fridge beers");
    await unmount();
  });
  test("somebody else signing in opens the saved details", async () => {
    let unmount = await mount(form());
    await type(nameField(), "Garage beers");
    await unmount();
    viewer.id = "u-2";
    unmount = await mount(form());
    assert.equal(nameField().value, "Fridge beers");
    await unmount();
  });
  test("RESILIENCE-18: a name over the limit is refused on the field and not sent", async () => {
    const unmount = await mount(form());
    await type(nameField(), "x".repeat(201));
    await press("Save");
    assert.match(document.body.textContent ?? "", /200 characters or less/);
    assert.equal(nameField().getAttribute("aria-invalid"), "true");
    assert.deepEqual(edits, []);
    await unmount();
  });
  test("another list never opens on this one's draft", async () => {
    const unmount = await mount(form());
    await type(nameField(), "Garage beers");
    await unmount();
    assert.equal(
      readDraft(draftStorage(), detailsDraftKey("u-1", "tl-2")),
      null,
    );
  });
});

describe("Delete this list (LISTS-2)", () => {
  const button = (
    <DeleteTierListButton tierListId="tl-1" name="Fridge beers" itemCount={3} />
  );
  test("says so and replaces the deleted list's page, once", async () => {
    const unmount = await mount(button);
    await press("Delete this list");
    await press("Delete");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    assert.deepEqual(moves, ["replace /tier-lists"]);
    assert.deepEqual(toasts, ["Deleted Fridge beers"]);
    await unmount();
  });
  test("a refusal stays on the list and says why", async () => {
    deleted = FORBIDDEN;
    const unmount = await mount(button);
    await press("Delete this list");
    await press("Delete");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    assert.deepEqual(moves, []);
    assert.deepEqual(toasts, []);
    await unmount();
  });
});
