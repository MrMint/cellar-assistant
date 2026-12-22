/**
 * The recipe editor over several visits. A left page is hidden, not unmounted
 * (Cache Components), which `<Activity>` does here as Next does: what was
 * saved must not come back, and what was not saved must, and say so.
 *
 * happy-dom and a real urql client whose `fetch` records each write.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) {
  GlobalRegistrator.register({ url: "http://localhost/recipes/new" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = false;

const viewer = { id: "a" as string | null };
const realAuth = { ...(await import("@/lib/api/auth-client")) };
mock.module("@/lib/api/auth-client", () => ({
  ...realAuth,
  useSession: () => ({
    session: viewer.id === null ? null : { user: { id: viewer.id } },
    status: "ready",
  }),
}));

const { Activity } = await import("react");
const { createRoot, hydrateRoot } = await import("react-dom/client");
const { renderToString } = await import("react-dom/server");
const { Client, Provider, fetchExchange } = await import("urql");
const { AppRouterContext } =
  await import("next/dist/shared/lib/app-router-context.shared-runtime");
const { resetLayers } = await import("@/components/app/overlays/layers");
const { NewRecipeButton } = await import("./NewRecipeButton");
const { RecipeDetails } = await import("../RecipeDetails");
const { RecipeEditor } = await import("./RecipeEditor");
const { blankForm, emptyIngredient } = await import("./recipe-draft");

type Write = { op: string; variables: Record<string, unknown> };
let writes: Write[];
/** Operations the server refuses. */
let refused: Set<string>;

const TYPES: Record<string, [string, string]> = {
  CreateRecipeFromEditor: ["createRecipe", "Recipe"],
  UpdateRecipeFromEditor: ["updateRecipe", "Recipe"],
  SetRecipeIngredients: ["setRecipeIngredients", "RecipeIngredientsPayload"],
  SetRecipeInstructions: ["setRecipeInstructions", "RecipeInstructionsPayload"],
  DeleteRecipe: ["deleteRecipe", "DeletedRecipe"],
};

const answer = (async (_url: unknown, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body));
  const name: string = body.operationName ?? "";
  const known = Object.entries(TYPES).find(([key]) => name.startsWith(key));
  if (known === undefined) {
    return new Response(JSON.stringify({ data: {} }), {
      headers: { "content-type": "application/json" },
    });
  }
  const [op, type] = known[1];
  writes.push({ op, variables: body.variables });
  const id = `r${writes.filter((write) => write.op === "createRecipe").length}`;
  return new Response(
    JSON.stringify({
      data: {
        [op]: refused.has(op)
          ? { __typename: "ValidationError", message: "No." }
          : { __typename: type, id },
      },
    }),
    { headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [fetchExchange],
  fetch: answer,
  preferGetMethod: false,
});
const router = {
  push: () => {},
  replace: () => {},
  back: () => {},
  forward: () => {},
  refresh: () => {},
  prefetch: () => {},
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  writes = [];
  refused = new Set();
  window.sessionStorage.clear();
  viewer.id = "a";
  resetLayers();
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  root.unmount();
  await wait(20);
  document.body.innerHTML = "";
});

const show = async (page: React.ReactNode, visible = true) => {
  root.render(
    <AppRouterContext.Provider value={router as never}>
      <Provider value={client}>
        <Activity mode={visible ? "visible" : "hidden"}>{page}</Activity>
      </Provider>
    </AppRouterContext.Provider>,
  );
  await wait(60);
};

const field = (selector: string) => {
  const found = document.querySelector<HTMLInputElement>(selector);
  assert.ok(found, `${selector} renders`);
  return found;
};
const nameField = () => field("form input");
const ingredient = (n: number) => field(`[aria-label="Ingredient ${n}"]`);

const type = async (element: HTMLInputElement, value: string) => {
  const proto = Object.getPrototypeOf(element);
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  await wait(5);
};
const press = async (name: string) => {
  const button = [...document.querySelectorAll("button")].find(
    (each) =>
      each.textContent?.trim() === name ||
      each.getAttribute("aria-label") === name,
  );
  assert.ok(button, `${name} renders`);
  button.click();
  await wait(80);
};
const submit = async () => {
  field("form").dispatchEvent(
    new Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(80);
};
const ops = () => writes.map((write) => write.op);

const typed = () => <RecipeEditor mode="new" initial={blankForm()} />;

test("the next New recipe is blank, and saves a second recipe (RECIPES-1)", async () => {
  await show(typed());
  await type(nameField(), "Negroni");
  await type(ingredient(1), "Gin");
  await submit();
  assert.deepEqual(ops(), [
    "createRecipe",
    "setRecipeIngredients",
    "setRecipeInstructions",
  ]);

  await show(typed(), false);
  await show(typed());
  assert.equal(nameField().value, "");
  assert.equal(ingredient(1).value, "");

  writes = [];
  await type(nameField(), "Daiquiri");
  await type(ingredient(1), "Rum");
  await submit();
  assert.equal(ops()[0], "createRecipe");
  assert.ok(!ops().includes("updateRecipe"), "the first is not overwritten");
});

test("an unfinished recipe is kept, says so, and can start over (RECIPES-1)", async () => {
  await show(typed());
  await type(nameField(), "Negroni");
  assert.doesNotMatch(document.body.textContent ?? "", /started earlier/);
  await show(typed(), false);
  await show(typed());
  assert.equal(nameField().value, "Negroni");
  assert.match(document.body.textContent ?? "", /started earlier/);
  await press("Start over");
  assert.equal(nameField().value, "");
});

test("a refused method takes the new recipe back; the retry creates it again (RESILIENCE-11)", async () => {
  refused.add("setRecipeInstructions");
  await show(typed());
  await type(nameField(), "Negroni");
  await type(ingredient(1), "Gin");
  await submit();
  assert.equal(ops().at(-1), "deleteRecipe");
  assert.match(document.body.textContent ?? "", /Couldn't save the method/);

  refused.clear();
  writes = [];
  await submit();
  assert.equal(ops()[0], "createRecipe");
});

test("a row with an amount and no name stops the save and takes the focus (RECIPES-9, RECIPES-10)", async () => {
  await show(typed());
  await type(nameField(), "Negroni");
  await type(field('[aria-label^="Amount of"]'), "2 oz");
  await submit();
  assert.deepEqual(ops(), []);
  assert.equal(document.activeElement, ingredient(1));
  const message = ingredient(1).getAttribute("aria-describedby");
  assert.match(
    document.getElementById(message ?? "")?.textContent ?? "",
    /Say what this ingredient is/,
  );
});

const saved = {
  ...blankForm(),
  name: "Negroni",
  ingredients: [{ ...emptyIngredient(), name: "Gin", amount: "1 oz" }],
};

test("an edit sends only what changed (RESILIENCE-7)", async () => {
  await show(
    <RecipeEditor mode="edit" recipeId="r9" isDraft={false} initial={saved} />,
  );
  await type(nameField(), "White Negroni");
  await submit();
  assert.deepEqual(writes, [
    {
      op: "updateRecipe",
      variables: { recipeId: "r9", input: { name: "White Negroni" } },
    },
  ]);
});

test("a newer read replaces an untouched form, never typed text", async () => {
  const edit = (initial: typeof saved) => (
    <RecipeEditor mode="edit" recipeId="r9" isDraft={false} initial={initial} />
  );
  await show(edit(saved));
  await show(edit({ ...saved, name: "Renamed elsewhere" }));
  assert.equal(nameField().value, "Renamed elsewhere");
  await type(nameField(), "Mine");
  await show(edit({ ...saved, name: "Again" }));
  assert.equal(nameField().value, "Mine");
});

test("the New recipe sheet is closed when its page comes back (RECIPES-11)", async () => {
  await show(<NewRecipeButton />);
  await press("New recipe");
  assert.ok(document.querySelector('[role="dialog"]'), "the sheet opens");
  await show(<NewRecipeButton />, false);
  await show(<NewRecipeButton />);
  await wait(300);
  assert.equal(document.querySelector('[role="dialog"]'), null);
});

const mine: Parameters<typeof RecipeDetails>[0]["recipe"] = {
  id: "r9",
  name: "Negroni",
  description: null,
  type: "cocktail",
  difficulty_level: null,
  prep_time_minutes: null,
  serving_size: null,
  image_url: null,
  version: 1,
  instructions: [],
  ingredients: [],
  recipe_reviews: [],
  created_by_id: "me",
  privacy: "PRIVATE",
  is_draft: false,
};

test("Change opens who sees it and writes only that; a refusal puts it back (FRESH-17)", async () => {
  await show(<RecipeDetails recipe={mine} viewerId="me" />);
  await press("Change who sees it");
  const option = (label: string) => {
    const found = [
      ...document.querySelectorAll<HTMLElement>('[role="radio"]'),
    ].find((each) => each.textContent?.trim() === label);
    assert.ok(found, `${label} renders`);
    return found;
  };
  option("Friends").click();
  await wait(80);
  assert.deepEqual(writes, [
    {
      op: "updateRecipe",
      variables: { recipeId: "r9", input: { privacy: "FRIENDS" } },
    },
  ]);
  refused.add("updateRecipe");
  option("Public").click();
  await wait(80);
  assert.equal(option("Friends").getAttribute("aria-checked"), "true");
});

test("RESILIENCE-12: a reload keeps a new recipe for the person who typed it", async () => {
  await show(typed());
  await type(nameField(), "Negroni");
  await type(ingredient(1), "Gin");
  const reload = async () => {
    root.unmount();
    await wait(20);
    const container = document.createElement("div");
    document.body.replaceChildren(container);
    root = createRoot(container);
    await show(typed());
  };
  viewer.id = "b";
  await reload();
  assert.equal(nameField().value, "");
  viewer.id = "a";
  await reload();
  assert.equal(nameField().value, "Negroni");
  assert.equal(ingredient(1).value, "Gin");
  assert.match(document.body.textContent ?? "", /started earlier/);
  await submit();
  await reload();
  assert.equal(nameField().value, "", "a saved recipe is not a draft");
});

test("R-21: Back to a half-typed recipe keeps it all when the browser fills only Notes", async () => {
  await show(typed());
  await type(nameField(), "Smoky Negroni");
  await type(ingredient(1), "Mezcal");
  await press("Add ingredient");
  await type(ingredient(2), "Campari");
  root.unmount();
  await wait(20);

  const page = (
    <AppRouterContext.Provider value={router as never}>
      <Provider value={client}>{typed()}</Provider>
    </AppRouterContext.Provider>
  );
  const container = document.createElement("div");
  container.innerHTML = renderToString(page);
  document.body.replaceChildren(container);
  const notes = [...container.querySelectorAll("textarea")].at(-1);
  assert.ok(notes);
  notes.value = "From Ana";
  root = hydrateRoot(container, page);
  await wait(60);
  assert.equal(nameField().value, "Smoky Negroni");
  assert.equal(ingredient(1).value, "Mezcal");
  assert.equal(ingredient(2).value, "Campari");
  assert.ok(
    [...container.querySelectorAll("textarea")].some(
      (each) => each.value === "From Ana",
    ),
    "the filled field stands",
  );
  assert.match(document.body.textContent ?? "", /started earlier/);
  assert.match(
    window.sessionStorage.getItem("ca.draft:a:recipe:new") ?? "",
    /Smoky Negroni.*Campari/,
  );
});

test("R-43: what is typed before the session answers goes over the kept recipe, rows and all", async () => {
  await show(typed());
  await type(nameField(), "Smoky Negroni");
  await type(ingredient(1), "Mezcal");
  root.unmount();
  await wait(20);
  const container = document.createElement("div");
  document.body.replaceChildren(container);
  root = createRoot(container);
  viewer.id = null;
  await show(typed());
  assert.equal(nameField().value, "");
  await type(nameField(), "N");
  await type(ingredient(1), "Campari");
  viewer.id = "a";
  await show(typed());
  assert.equal(nameField().value, "N");
  assert.equal(ingredient(1).value, "Mezcal");
  assert.equal(ingredient(2).value, "Campari");
  assert.match(
    window.sessionStorage.getItem("ca.draft:a:recipe:new") ?? "",
    /Mezcal.*Campari/,
  );
});

test("R-249: deleted from the editor, it leaves once the confirm is off the history", async () => {
  const left: { href: string; onSheet: boolean }[] = [];
  const { replace } = router;
  router.replace = ((href: string) => {
    const state = window.history.state as { caOverlay?: unknown } | null;
    left.push({ href, onSheet: state?.caOverlay !== undefined });
  }) as typeof replace;
  try {
    await show(
      <RecipeEditor mode="edit" recipeId="r9" isDraft={true} initial={saved} />,
    );
    field('[aria-label="More actions"]').dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    await wait(80);
    field('[role="menuitem"]').click();
    await wait(300);
    await press("Discard");
    await wait(200);
    assert.equal(ops().at(-1), "deleteRecipe");
    assert.deepEqual(left, [{ href: "/recipes", onSheet: false }]);
  } finally {
    router.replace = replace;
  }
});
