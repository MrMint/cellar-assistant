/**
 * H-125: what is typed into Edit item before the page wakes up (its scripts
 * held back) stands, is what Save sends, and nothing else is sent.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/beers/b1/edit" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const moves: string[] = [];
mock.module("@/lib/cache/invalidate-pages", () => ({
  invalidatePages: async () => {},
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => moves.push("push"),
    replace: () => moves.push("replace"),
    refresh: () => {},
    back: () => moves.push("back"),
  }),
  usePathname: () => "/beers/b1/edit",
  useSearchParams: () => new URLSearchParams(),
}));

let answers = false;
const updates: Record<string, unknown>[] = [];
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const body = JSON.parse(String(init?.body));
  if (String(body.query).includes("mutation")) updates.push(body.variables);
  const data = answers
    ? {
        updateItem: {
          __typename: "MutationUpdateItemSuccess",
          data: { __typename: "Beer", id: "b1" },
        },
      }
    : {};
  return new Response(JSON.stringify({ data }), {
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const { act } = await import("react");
const { renderToString } = await import("react-dom/server");
const { createRoot, hydrateRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { recordNavigation } = await import("@/components/app/nav-history");
const { ItemForm } = await import("./ItemForm");

test("H-125: text typed before the page wakes up is kept and saved", async () => {
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
  });
  const form = (
    <Provider value={client}>
      <ItemForm
        id="b1"
        type="BEER"
        defaultValues={{
          name: "Night Stout",
          description: "",
          country: "",
          attributes: { alcoholContentPercentage: "8" },
        }}
        onSavedHref="/beers/b1"
      />
    </Provider>
  );
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(form);
  const field = (name: string) => {
    const input = host.querySelector<HTMLInputElement>(`[name="${name}"]`);
    assert.ok(input, name);
    return input;
  };
  field("name").value = "Night Stout Reserve";
  field("description").value = "Dark and dry";
  let root: ReturnType<typeof hydrateRoot> | undefined;
  await act(async () => {
    root = hydrateRoot(host, form);
  });
  await act(() => new Promise((r) => setTimeout(r, 30)));
  assert.equal(field("name").value, "Night Stout Reserve");
  assert.equal(field("description").value, "Dark and dry");

  await act(async () => host.querySelector("form")?.requestSubmit());
  await act(() => new Promise((r) => setTimeout(r, 50)));
  assert.equal(updates.length, 1);
  const sent = JSON.stringify(updates[0]);
  assert.match(sent, /Night Stout Reserve/);
  assert.match(sent, /Dark and dry/);
  assert.doesNotMatch(sent, /alcohol/i);
  await act(async () => root?.unmount());
});

test("the browser's own refill is off, or Back's old text reads as typed", async () => {
  const source = await Bun.file(
    new URL("./ItemForm.tsx", import.meta.url).pathname,
  ).text();
  assert.match(source, /<form\s+ref=\{formRef\}[\s\S]{0,40}autoComplete="off"/);
});

test("a save goes back to the item, so its Back never reopens the form (R-544)", async () => {
  answers = true;
  window.sessionStorage.clear();
  for (const path of ["/", "/beers/b1", "/beers/b1/edit"])
    recordNavigation(path);
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <Provider value={client}>
        <ItemForm
          id="b1"
          type="BEER"
          defaultValues={{
            name: "Night Stout",
            description: "",
            country: "",
            attributes: { alcoholContentPercentage: "8" },
          }}
          onSavedHref="/beers/b1"
        />
      </Provider>,
    ),
  );
  await act(async () => host.querySelector("form")?.requestSubmit());
  await act(() => new Promise((r) => setTimeout(r, 50)));
  assert.deepEqual(moves, ["back"]);
  await act(async () => root.unmount());
});
