/**
 * The photo router's answer as the camera acts on it (decisions I, L46,
 * L47): a label, a menu or a recipe moves the photo; OTHER at any
 * confidence, null and every failure ask.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Client } from "urql";
import { classifyFile, routeOf, routePhoto } from "./route-photo";

const classified = (kind: string | null, itemType: string | null = null) => ({
  __typename: "CapturePhotoClassification",
  kind,
  itemType,
  kindConfidence: 0.95,
  itemTypeConfidence: 0.95,
});

const answering = (answer: unknown) =>
  ({
    mutation: () => ({
      toPromise: async () => ({ data: { classifyCapturePhoto: answer } }),
    }),
  }) as unknown as Client;

// A 1×1 PNG, enough for `dataUrlToFile`.
const PHOTO =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/AnqzKkAAAAASUVORK5CYII=";

describe("routeOf: where a photo goes", () => {
  test("a label goes to the label read, in the kind the photo shows", () => {
    assert.deepEqual(routeOf(classified("LABEL", "BEER")), {
      to: "label",
      itemType: "BEER",
    });
  });

  test("a label with no sure kind is still a label, read in the camera's kind", () => {
    assert.deepEqual(routeOf(classified("LABEL", null)), {
      to: "label",
      itemType: null,
    });
  });

  test("a menu moves to Menu, a recipe to Recipe", () => {
    assert.deepEqual(routeOf(classified("MENU")), { to: "menu" });
    assert.deepEqual(routeOf(classified("RECIPE")), { to: "recipe" });
  });

  test("OTHER asks, at any confidence (L47)", () => {
    assert.deepEqual(routeOf(classified("OTHER", "WINE")), { to: "ask" });
  });

  test("kind null (below the floor) asks", () => {
    assert.deepEqual(routeOf(classified(null, "WINE")), { to: "ask" });
  });

  test("an error answer asks: AI_UNCONFIGURED, a budget, a validation", () => {
    for (const __typename of [
      "ConflictError",
      "BudgetExceededError",
      "ValidationError",
      "NotFoundError",
    ]) {
      assert.deepEqual(routeOf({ __typename }), { to: "ask" });
    }
  });

  test("no answer at all asks", () => {
    assert.deepEqual(routeOf(null), { to: "ask" });
    assert.deepEqual(routeOf(undefined), { to: "ask" });
  });
});

describe("classifyFile and routePhoto never throw: a failure asks (L46)", () => {
  test("a transport failure asks", async () => {
    const client = {
      mutation: () => ({
        toPromise: async () => {
          throw new Error("offline");
        },
      }),
    } as unknown as Client;
    assert.deepEqual(await classifyFile(client, "f1"), { to: "ask" });
  });

  test("routing off (AI_UNCONFIGURED) asks", async () => {
    const client = answering({
      __typename: "ConflictError",
      code: "CONFLICT",
      reason: "AI_UNCONFIGURED",
      message: "routing is off",
    });
    assert.deepEqual(await classifyFile(client, "f1"), { to: "ask" });
  });

  test("the photo is uploaded once, as a label file, and that file is kept", async () => {
    const kinds: string[] = [];
    const routed = await routePhoto(
      answering(classified("LABEL", "WINE")),
      PHOTO,
      async (_client, _file, kind) => {
        kinds.push(kind);
        return "file-1";
      },
    );
    assert.deepEqual(kinds, ["label-front"]);
    assert.deepEqual(routed, {
      answer: { to: "label", itemType: "WINE" },
      fileId: "file-1",
    });
  });

  test("an upload that failed asks, with no file", async () => {
    const routed = await routePhoto(
      answering(classified("MENU")),
      PHOTO,
      async () => {
        throw new Error("no upload target");
      },
    );
    assert.deepEqual(routed, { answer: { to: "ask" } });
  });
});
