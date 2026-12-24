/**
 * Delete cellar (lot-cellars-shelves-02, -09): refused while the cellar
 * holds bottles, in it or finished (A30, H5-20); an empty one goes at once,
 * back to the index, with an Undo toast that restores it under its own id.
 *
 * And Edit/New cellar's writes (J-14): nothing is written while unnamed,
 * Save writes the cellar the sheet was opened for, only owners get a form,
 * and only the creator gets Delete.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1/edit" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const pushed: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => pushed.push(href),
    replace: () => {},
    refresh: () => {},
    back: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/cellars/c1/edit",
  useSearchParams: () => new URLSearchParams(),
}));

const calls: { op: string; vars: unknown }[] = [];
mock.module("@/components/cellar/useAllFriends", () => ({
  useAllFriends: () => ({ loading: false, failure: null, rows: [] }),
}));

/** The viewer's cellars, as MyCellarNames answers. */
let named: { id: string; name: string }[] = [];
const answers: Record<string, () => unknown> = {
  MyCellarNames: () => ({
    myCellars: {
      __typename: "CellarConnection",
      edges: named.map((node) => ({ node })),
    },
  }),
  CellarLocation: () => ({
    cellar: {
      __typename: "Cellar",
      id: "c1",
      createdBy: { __typename: "UserProfile", id: "me", displayName: "Maya" },
      place: null,
    },
  }),
  LeaveCellar: () => ({ leaveCellar: { __typename: "LeftCellar", id: "c1" } }),
  RestoreCellar: () => ({
    restoreCellar: { __typename: "Cellar", id: "c1", name: "Home" },
  }),
};
type Doc = { definitions?: { name?: { value: string } }[] };
const answer = (doc: Doc) =>
  answers[doc.definitions?.[0]?.name?.value ?? ""]?.();

mock.module("urql", () => ({
  useClient: () => ({}),
  useQuery: ({ query }: { query: Doc }) => [
    { fetching: false, data: answer(query) },
  ],
  useMutation: (doc: Doc) => {
    const op = doc.definitions?.[0]?.name?.value ?? "?";
    return [
      { fetching: false },
      async (vars: unknown) => {
        calls.push({ op, vars });
        if (op === "DeleteCellar") {
          return {
            data: { deleteCellar: { __typename: "DeletedCellar", id: "c1" } },
          };
        }
        if (op === "UpdateCellar") {
          return {
            data: { updateCellar: { __typename: "Cellar", id: "c1" } },
          };
        }
        if (answers[op] !== undefined) return { data: answer(doc) };
        return {
          data: { createCellar: { __typename: "Cellar", id: "c9" } },
        };
      },
    ];
  },
}));

const toasts: { message: string; undo?: () => void }[] = [];
mock.module("@/components/app/notify", () => ({
  notify: (message: string, options: { undo?: () => void } = {}) => {
    toasts.push({ message, undo: options.undo });
    return toasts.length;
  },
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { DeleteCellarButton } = await import("./DeleteCellarButton");
const { CellarForm, EditCellarBody } =
  await import("@/components/cellar/CellarForm");

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  pushed.length = 0;
  calls.length = 0;
  toasts.length = 0;
  named = [];
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const mount = (itemCount: number, finishedCount = 0) =>
  act(async () =>
    root.render(
      <DeleteCellarButton
        cellarId="c1"
        cellarName="Home"
        itemCount={itemCount}
        finishedCount={finishedCount}
      />,
    ),
  );

const button = () =>
  [...container.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Delete cellar"),
  );

describe("delete cellar", () => {
  test("holding bottles: off from the start (A30), with the reason; a tap writes nothing", async () => {
    await mount(240);
    assert.equal(button()?.getAttribute("aria-disabled"), "true");
    assert.equal(button()?.disabled, false, "focusable, not disabled");
    const why = button()?.getAttribute("aria-describedby") ?? "";
    assert.equal(
      document.getElementById(why)?.textContent,
      "Holds 240 bottles. Empty it first.",
    );
    await act(async () => button()?.click());
    assert.deepEqual(calls, []);
  });

  test("H5-20: only finished bottles left still refuses; a tap writes nothing", async () => {
    await mount(0, 2);
    assert.equal(button()?.getAttribute("aria-disabled"), "true");
    assert.match(container.textContent ?? "", /Holds 2 finished bottles\./);
    // CELLAR-16: and the way to them.
    assert.notEqual(
      container.querySelector('a[href="/cellars/c1/items?status=finished"]'),
      null,
    );
    await act(async () => button()?.click());
    assert.deepEqual(calls, []);
  });

  test("CELLAR-13, -14: empty deletes at once; Undo restores that cellar and says so", async () => {
    await mount(0);
    assert.equal(button()?.hasAttribute("aria-disabled"), false);
    await act(async () => button()?.click());
    assert.deepEqual(
      calls.map((c) => c.op),
      ["DeleteCellar"],
    );
    assert.deepEqual(pushed, ["/cellars"]);
    assert.equal(toasts[0]?.message, "Deleted Home");

    await act(async () => toasts[0]?.undo?.());
    assert.deepEqual(calls[1], {
      op: "RestoreCellar",
      vars: { cellarId: "c1" },
    });
    assert.equal(toasts[1]?.message, "Home is back");
  });
});

const cellar = {
  id: "c1",
  name: "Home",
  privacy: "PRIVATE" as const,
  createdById: "me",
  coOwnerIds: ["u2"],
  coOwners: [{ id: "u2", displayName: "Bo", avatarUrl: null }],
  itemCount: 27,
  finishedCount: 2,
};

const submit = () =>
  container.querySelector<HTMLButtonElement>('button[type="submit"]');

describe("cellar sheets' writes", () => {
  test("CEL-13: unnamed, Make cellar writes nothing", async () => {
    await act(async () =>
      root.render(
        <CellarForm friends={[]} onSubmitted={() => {}} onCancel={() => {}} />,
      ),
    );
    assert.equal(submit()?.getAttribute("aria-disabled"), "true");
    await act(async () => submit()?.click());
    assert.deepEqual(calls, []);
  });

  const type = (input: HTMLInputElement | null, value: string) =>
    act(async () => {
      assert.ok(input, "the field is drawn");
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const nameField = () =>
    container.querySelector<HTMLInputElement>('input[aria-label="Name"]');
  const placeField = () =>
    container.querySelector<HTMLInputElement>('input[type="search"]');
  const mountNew = () =>
    act(async () =>
      root.render(
        <CellarForm friends={[]} onSubmitted={() => {}} onCancel={() => {}} />,
      ),
    );

  test("CELLAR-42: over 200 characters says so on the field and writes nothing", async () => {
    await mountNew();
    await type(nameField(), "x".repeat(201));
    assert.match(container.textContent ?? "", /Use 200 characters or fewer/);
    assert.equal(submit()?.getAttribute("aria-disabled"), "true");
    await act(async () => submit()?.click());
    assert.deepEqual(calls, []);
    await type(nameField(), "x".repeat(200));
    assert.equal(submit()?.hasAttribute("aria-disabled"), false);
  });

  test("CELLAR-43: a name in use is said, and still made", async () => {
    named = [{ id: "c2", name: "Garage" }];
    await mountNew();
    await type(nameField(), "garage ");
    assert.match(
      container.textContent ?? "",
      /You already have a cellar called this/,
    );
    await act(async () => submit()?.click());
    assert.deepEqual(
      calls.map((c) => c.op),
      ["CreateCellar"],
    );
  });

  test("CELLAR-20: a place typed and not picked stops the save, and stays", async () => {
    await mountNew();
    await type(nameField(), "Garage");
    await type(placeField(), "My basement");
    await act(async () => submit()?.click());
    assert.deepEqual(calls, []);
    assert.match(container.textContent ?? "", /Pick a place from the list/);
    assert.equal(placeField()?.value, "My basement");
    await type(placeField(), "");
    assert.doesNotMatch(container.textContent ?? "", /Pick a place/);
    await act(async () => submit()?.click());
    assert.equal(calls.length, 1);
  });

  test("RESILIENCE-8: Save writes the sheet's cellar, and only the change", async () => {
    let saved = 0;
    await act(async () =>
      root.render(
        <EditCellarBody
          cellar={cellar}
          viewerId="me"
          onSaved={() => saved++}
          onCancel={() => {}}
        />,
      ),
    );
    assert.match(container.textContent ?? "", /27 bottles/, "CEL-17 count");
    await type(nameField(), "Garage");
    await act(async () => submit()?.click());
    assert.deepEqual(calls, [
      {
        op: "UpdateCellar",
        vars: { cellarId: "c1", input: { name: "Garage" } },
      },
    ]);
    assert.equal(saved, 1);
  });

  test("not an owner: no form, nothing to write", async () => {
    await act(async () =>
      root.render(
        <EditCellarBody
          cellar={cellar}
          viewerId="stranger"
          onSaved={() => {}}
          onCancel={() => {}}
        />,
      ),
    );
    assert.equal(container.querySelector("form"), null);
    assert.equal(button(), undefined);
    assert.match(container.textContent ?? "", /Only its owners can edit/);
  });

  test("a co-owner edits, but only the creator gets Delete", async () => {
    await act(async () =>
      root.render(
        <EditCellarBody
          cellar={cellar}
          viewerId="u2"
          onSaved={() => {}}
          onCancel={() => {}}
        />,
      ),
    );
    assert.notEqual(container.querySelector("form"), null);
    assert.equal(button(), undefined);
    // CELLAR-18: who shares it, as text, and who can change that.
    assert.equal(container.querySelector('[data-slot="co-owner-row"]'), null);
    assert.match(
      container.querySelector('[data-slot="co-owners-text"]')?.textContent ??
        "",
      /Bo.*Only Maya can change this/,
    );
    // CELLAR-19: their way out, behind a confirm.
    const leave = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Leave this cellar"),
    );
    await act(async () => leave?.click());
    assert.deepEqual(calls, []);
    const sheet = document.querySelector('[role="alertdialog"]');
    assert.match(sheet?.textContent ?? "", /only Maya can add you back/);
    const confirm = [...(sheet?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Leave",
    );
    await act(async () => confirm?.click());
    assert.deepEqual(calls, [{ op: "LeaveCellar", vars: { cellarId: "c1" } }]);
    assert.equal(toasts[0]?.message, "You left Home");

    await act(async () =>
      root.render(
        <EditCellarBody
          cellar={cellar}
          viewerId="me"
          onSaved={() => {}}
          onCancel={() => {}}
        />,
      ),
    );
    assert.equal(button()?.getAttribute("aria-disabled"), "true");
    assert.match(
      container.textContent ?? "",
      /Holds 27 bottles and 2 finished\. Empty it first\./,
    );
  });
});
