/**
 * Polish performance § 3: the desktop list's F and 1 to 5 draw their answer
 * in the frame they are pressed, put it back when the write is refused, and
 * re-read the page in the background, never as part of the visible result.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1/items" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let refreshes = 0;
mock.module("next/navigation", () => ({
  useRouter: () => ({
    refresh: () => {
      refreshes += 1;
    },
  }),
}));

const toasts: { message: string; tone?: string; undo?: () => void }[] = [];
mock.module("@/components/app/notify", () => ({
  notify: (message: string, options?: { tone?: string; undo?: () => void }) => {
    toasts.push({ message, tone: options?.tone, undo: options?.undo });
    return message;
  },
}));

const opName = (doc: unknown): string =>
  (doc as { definitions?: { name?: { value?: string } }[] }).definitions?.[0]
    ?.name?.value ?? "";
type Answer = (vars: Record<string, unknown>) => Promise<unknown>;
/** Each write's answer, by operation; a test swaps one for a refusal. */
const answers: Record<string, Answer> = {};
const sent: { op: string; vars: Record<string, unknown> }[] = [];
/** The selected item's review, as the paused-then-read query has it. */
let myReview: { id: string; score: number } | null = null;
mock.module("urql", () => ({
  useQuery: ({ variables }: { variables: { itemId?: string } }) => [
    {
      fetching: false,
      data: {
        item: {
          __typename: "QueryItemSuccess",
          data: { __typename: "Beer", id: variables.itemId, myReview },
        },
      },
    },
    () => {},
  ],
  useMutation: (doc: unknown) => [
    {},
    async (vars: Record<string, unknown>) => {
      const op = opName(doc);
      sent.push({ op, vars });
      return (answers[op] ?? (async () => ({ data: undefined })))(vars);
    },
  ],
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useBottleKeyWrites, useListOverlay } = await import("./rate");
type Bottle = Parameters<typeof useListOverlay>[0][number];

const bottle: Bottle = {
  key: "b1",
  itemId: "i1",
  type: "BEER",
  name: "Demo Ale",
  maker: null,
  year: null,
  makerId: null,
  style: null,
  photoUrl: null,
  photoPlaceholder: null,
  plate: null,
  rating: null,
  publicScore: null,
  publicCount: null,
  favorite: false,
  open: false,
  percent: 100,
  count: 1,
  match: null,
  note: null,
  noteDate: null,
  addedAt: null,
  href: "/cellars/c1/beers/b1",
};

/** Gates a write's answer until the test lets it through. */
function gate<T>(value: T) {
  let release: () => void = () => {};
  const held = new Promise<T>((resolve) => {
    release = () => resolve(value);
  });
  return { answer: () => held, release };
}

let writes: ReturnType<typeof useBottleKeyWrites>;
let shown: Bottle | undefined;
function Probe({ bottles }: { bottles: readonly Bottle[] }) {
  const overlay = useListOverlay(bottles);
  shown = overlay.bottles[0];
  writes = useBottleKeyWrites(shown, overlay);
  return null;
}

const container = document.createElement("div");
document.body.append(container);
const root = createRoot(container);
/** Each test mounts its own instance: the hook remembers reviews it added. */
let mount = 0;
const render = (bottles: readonly Bottle[]) =>
  act(async () => root.render(<Probe key={mount} bottles={bottles} />));
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

const favorited = (value: boolean) => ({
  data: {
    setFavorite: {
      __typename: "SetFavoritePayload",
      favorited: value,
      itemId: "i1",
    },
  },
});
const review = (id: string, score: number) => ({
  data: {
    addItemReview: { __typename: "ItemReview", id, score },
    updateItemReview: { __typename: "ItemReview", id, score },
  },
});
const refused = (field: string) => ({
  data: {
    [field]: {
      __typename: "ValidationError",
      code: "VALIDATION",
      message: "Nope",
    },
  },
});

describe("the list's key writes (polish § 3)", () => {
  beforeEach(async () => {
    refreshes = 0;
    toasts.length = 0;
    sent.length = 0;
    myReview = null;
    for (const key of Object.keys(answers)) delete answers[key];
    mount += 1;
    await render([{ ...bottle }]);
  });

  test("F draws the heart at once and refreshes only after the write", async () => {
    const write = gate(favorited(true));
    answers.SetItemFavorite = write.answer;
    await act(async () => writes.favourite(bottle));
    assert.equal(shown?.favorite, true, "the heart fills in the same frame");
    assert.equal(refreshes, 0);
    write.release();
    await settle();
    assert.equal(shown?.favorite, true, "nothing flickers back");
    assert.equal(refreshes, 1, "the page re-reads in the background");
    assert.equal(toasts.at(-1)?.message, "Favorited · Demo Ale");
  });

  test("a refused favourite puts the heart back and says so", async () => {
    answers.SetItemFavorite = async () => refused("setFavorite");
    await act(async () => writes.favourite(bottle));
    await settle();
    assert.equal(shown?.favorite, false);
    assert.equal(toasts.at(-1)?.tone, "error");
    assert.equal(refreshes, 0);
  });

  test("a landed write gives way to the next page from the server", async () => {
    answers.SetItemFavorite = async () => favorited(true);
    await act(async () => writes.favourite(bottle));
    await settle();
    await render([{ ...bottle, favorite: false }]);
    assert.equal(shown?.favorite, false, "the server's page is the truth");
  });

  test("1 to 5 draw the score at once; a second press updates, never adds twice", async () => {
    const first = gate(review("r1", 4));
    answers.AddItemReview = first.answer;
    await act(async () => writes.rate(bottle, 4));
    assert.equal(shown?.rating, 4, "the stars change in the same frame");
    await act(async () => writes.rate(bottle, 3));
    assert.equal(shown?.rating, 3);
    first.release();
    answers.UpdateItemReview = async () => review("r1", 3);
    await settle();
    const ops = sent.map((s) => s.op);
    assert.deepEqual(ops, ["AddItemReview", "UpdateItemReview"]);
    assert.equal(
      sent[1]?.vars.reviewId,
      (sent[0]?.vars.input as { reviewId?: string } | undefined)?.reviewId,
      "the second press updates the review the first added",
    );
    assert.equal(shown?.rating, 3);
    assert.equal(refreshes, 2);
  });

  test("a refused rating puts the old score back", async () => {
    myReview = { id: "r0", score: 2 };
    await render([{ ...bottle, rating: 2 }]);
    const write = gate(refused("updateItemReview"));
    answers.UpdateItemReview = write.answer;
    await act(async () => writes.rate({ ...bottle, rating: 2 }, 5));
    assert.equal(shown?.rating, 5);
    write.release();
    await settle();
    assert.equal(shown?.rating, 2);
    assert.equal(toasts.at(-1)?.message, "Couldn't save your rating");
    assert.equal(sent.at(-1)?.vars.reviewId, "r0");
  });

  test("the tile's rating sheet: ready once your own review is read, and only that item is written (H5-27)", async () => {
    myReview = { id: "r0", score: 2 };
    await render([{ ...bottle, rating: 2 }]);
    assert.equal(writes.ready, true);
    // A bottle other than the one whose review was read writes nothing.
    await act(async () =>
      writes.rate({ ...bottle, key: "b2", itemId: "i2" }, 5),
    );
    assert.deepEqual(sent, []);
    answers.UpdateItemReview = async () => review("r0", 4);
    await act(async () => writes.rate({ ...bottle, rating: 2 }, 4));
    await settle();
    assert.deepEqual(
      sent.map((s) => [s.op, s.vars.itemId, s.vars.reviewId]),
      [["UpdateItemReview", "i1", "r0"]],
    );
  });

  test("H5-147: a re-rating's toast has Undo, which puts the old score back", async () => {
    myReview = { id: "r0", score: 2 };
    await render([{ ...bottle, rating: 2 }]);
    answers.UpdateItemReview = async (vars) =>
      review("r0", (vars.input as { score: number }).score);
    await act(async () => writes.rate({ ...bottle, rating: 2 }, 4));
    await settle();
    const rated = toasts.at(-1);
    assert.equal(rated?.message, "Rated 4.0 · Demo Ale");
    assert.ok(rated?.undo !== undefined, "the rating toast has no Undo");
    await act(async () => rated.undo?.());
    await settle();
    assert.equal(shown?.rating, 2);
    assert.deepEqual(
      sent.map((s) => [s.op, s.vars.reviewId, s.vars.input]),
      [
        ["UpdateItemReview", "r0", { score: 4 }],
        ["UpdateItemReview", "r0", { score: 2 }],
      ],
    );
    assert.equal(toasts.at(-1)?.message, "Change undone");
  });

  test("H5-147: Undo of a first rating deletes the review it added", async () => {
    answers.AddItemReview = async () => review("r1", 4);
    answers.DeleteItemReview = async () => ({
      data: { deleteItemReview: { __typename: "DeletedItemReview", id: "x" } },
    });
    await act(async () => writes.rate(bottle, 4));
    await settle();
    await act(async () => toasts.at(-1)?.undo?.());
    await settle();
    assert.equal(shown?.rating, null, "the tile is unrated again");
    const added = (sent[0]?.vars.input as { reviewId?: string } | undefined)
      ?.reviewId;
    assert.deepEqual(
      sent.map((s) => s.op),
      ["AddItemReview", "DeleteItemReview"],
    );
    assert.equal(sent[1]?.vars.reviewId, added);
  });
});
