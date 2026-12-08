/**
 * Delete cellar (lot-cellars-shelves-02, -09): refused while the cellar
 * holds bottles, in it or finished (A30, H5-20); an empty one goes at once,
 * back to the index, with an Undo toast that makes it again as it was.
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

mock.module("urql", () => ({
  useQuery: () => [{ fetching: false }],
  useMutation: (doc: { definitions?: { name?: { value: string } }[] }) => {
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
const { CellarForm, EditCellarBody } = await import(
  "@/components/cellar/CellarForm"
);

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  pushed.length = 0;
  calls.length = 0;
  toasts.length = 0;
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
        privacy="PRIVATE"
        coOwnerIds={["u2"]}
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
      "Holds 240 items. Empty it first.",
    );
    await act(async () => button()?.click());
    assert.deepEqual(calls, []);
  });

  test("H5-20: only finished bottles left still refuses; a tap writes nothing", async () => {
    await mount(0, 2);
    assert.equal(button()?.getAttribute("aria-disabled"), "true");
    assert.match(container.textContent ?? "", /Holds 2 finished items\./);
    await act(async () => button()?.click());
    assert.deepEqual(calls, []);
  });

  test("empty: deletes at once, then Undo makes it again", async () => {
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
      op: "CreateCellar",
      vars: {
        input: { name: "Home", privacy: "PRIVATE", coOwnerIds: ["u2"] },
      },
    });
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

  test("Save writes the cellar the sheet is for, with its co-owners", async () => {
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
    assert.match(container.textContent ?? "", /27 items/, "CEL-17 count");
    await act(async () => submit()?.click());
    assert.deepEqual(calls, [
      {
        op: "UpdateCellar",
        vars: {
          cellarId: "c1",
          input: { name: "Home", privacy: "PRIVATE", coOwnerIds: ["u2"] },
        },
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
      /Holds 27 items and 2 finished\. Empty it first\./,
    );
  });
});
