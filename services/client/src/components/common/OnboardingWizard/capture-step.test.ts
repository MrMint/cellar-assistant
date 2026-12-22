/**
 * The capture step, snap-once (X05): one live camera; a barcode read off the
 * picture is looked up while you frame the label; the shutter ends the step
 * at once, so the read starts there. The lookup is stubbed — what is
 * asserted is the routing, and what the step hands on.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Client } from "urql";
import { createActor, fromPromise, waitFor } from "xstate";
import type { SearchByBarcodeInput } from "./actors/types";
import type { ExistingItem } from "./adapter";
import type { OnboardingResult } from "./index";
import { pictureOnboardingMachine } from "./machines";

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});

const known: ExistingItem = {
  item: { id: "b1", itemId: "b1", name: "Spotted Cow" },
  type: "BEER",
};
const alsoKnown: ExistingItem = {
  item: { id: "b2", itemId: "b2", name: "Moon Man" },
  type: "BEER",
};
const code = { text: "0123456789012", type: "EAN_13" } as const;
const other = { text: "0987654321098", type: "EAN_13" } as const;

const step = (
  found: ExistingItem[] | Error | "never",
  done: OnboardingResult[] = [],
  seen: SearchByBarcodeInput[] = [],
) =>
  createActor(
    pictureOnboardingMachine.provide({
      actors: {
        searchByBarcode: fromPromise(
          ({ input }: { input: SearchByBarcodeInput }) => {
            seen.push(input);
            if (found === "never") return new Promise<ExistingItem[]>(() => {});
            if (found instanceof Error) return Promise.reject(found);
            return Promise.resolve(found);
          },
        ),
      },
      actions: {
        handleDone: ({ context }) => {
          done.push({
            barcode: context.barcode,
            frontLabelDataUrl: context.frontLabelDataUrl,
            displayImageDataUrl: context.displayImageDataUrl,
            existingItemId: context.chosen?.item.itemId,
            existingItemType: context.chosen?.type,
            declinedItemIds: context.declinedItemIds,
          });
        },
      },
    }),
    { input: { urqlClient: client, itemType: "WINE" } },
  ).start();

describe("capture step (X05: one camera, the read starts at the shutter)", () => {
  test("the shutter is the front label and ends the step", () => {
    const done: OnboardingResult[] = [];
    const actor = step([], done);
    assert.equal(actor.getSnapshot().value, "framing");
    actor.send({ type: "CAPTURED", image: "data:front" });
    assert.equal(actor.getSnapshot().status, "done");
    assert.equal(done[0]?.frontLabelDataUrl, "data:front");
    assert.equal(done[0]?.existingItemId, undefined);
  });

  test("a barcode nobody knows rides along with the photo", async () => {
    const done: OnboardingResult[] = [];
    const seen: SearchByBarcodeInput[] = [];
    const actor = step([], done, seen);
    actor.send({ type: "BARCODE", barcode: code });
    await waitFor(actor, (s) => s.value === "framing");
    assert.equal(seen[0]?.barcode?.text, code.text);
    actor.send({ type: "CAPTURED", image: "data:front" });
    assert.equal(done[0]?.barcode?.text, code.text);
  });

  test("a barcode naming several offers them; picking one asks only for a photo", async () => {
    const done: OnboardingResult[] = [];
    const actor = step([known, alsoKnown], done);
    actor.send({ type: "BARCODE", barcode: code });
    await waitFor(actor, (s) => s.value === "chooseExisting");
    actor.send({ type: "CHOOSE_ITEM", item: known });
    assert.equal(actor.getSnapshot().value, "photo");
    actor.send({ type: "CAPTURED", image: "data:bottle" });
    assert.equal(done[0]?.existingItemId, "b1");
    assert.equal(done[0]?.existingItemType, "BEER");
    assert.equal(done[0]?.displayImageDataUrl, "data:bottle");
    assert.equal(done[0]?.frontLabelDataUrl, undefined);
  });

  test("the chosen item's photo can be skipped", async () => {
    const done: OnboardingResult[] = [];
    const actor = step([known, alsoKnown], done);
    actor.send({ type: "BARCODE", barcode: code });
    await waitFor(actor, (s) => s.value === "chooseExisting");
    actor.send({ type: "CHOOSE_ITEM", item: known });
    actor.send({ type: "SKIP" });
    assert.equal(done[0]?.existingItemId, "b1");
    assert.equal(done[0]?.displayImageDataUrl, undefined);
  });

  test("None of these: back to framing, those items declined", async () => {
    const done: OnboardingResult[] = [];
    const actor = step([known, alsoKnown], done);
    actor.send({ type: "BARCODE", barcode: code });
    await waitFor(actor, (s) => s.value === "chooseExisting");
    actor.send({ type: "SKIP" });
    assert.equal(actor.getSnapshot().value, "framing");
    actor.send({ type: "CAPTURED", image: "data:front" });
    assert.deepEqual(done[0]?.declinedItemIds, ["b1", "b2"]);
    assert.equal(done[0]?.frontLabelDataUrl, "data:front");
  });

  test("ADD-45: a code naming one item puts it on the card; Add files it, nothing before", async () => {
    const done: OnboardingResult[] = [];
    const actor = step([known], done);
    actor.send({ type: "BARCODE", barcode: code });
    await waitFor(actor, (s) => s.value === "framing");
    assert.equal(actor.getSnapshot().context.card?.item.itemId, "b1");
    assert.equal(done.length, 0, "nothing is added until tapped");
    actor.send({ type: "ADD" });
    assert.equal(done[0]?.existingItemId, "b1");
    assert.equal(done[0]?.displayImageDataUrl, undefined);
    assert.equal(done[0]?.frontLabelDataUrl, undefined);
  });

  test("ADD-45: the shutter adds the card's item with that photo", async () => {
    const done: OnboardingResult[] = [];
    const actor = step([known], done);
    actor.send({ type: "BARCODE", barcode: code });
    await waitFor(actor, (s) => s.value === "framing");
    actor.send({ type: "CAPTURED", image: "data:bottle" });
    assert.equal(done[0]?.existingItemId, "b1");
    assert.equal(done[0]?.displayImageDataUrl, "data:bottle");
    assert.equal(done[0]?.frontLabelDataUrl, undefined);
  });

  test("ADD-47: a second code naming another item replaces the card, and says so", async () => {
    let found: ExistingItem[] = [known];
    const actor = createActor(
      pictureOnboardingMachine.provide({
        actors: {
          searchByBarcode: fromPromise(async () => found),
        },
        actions: { handleDone: () => {} },
      }),
      { input: { urqlClient: client, itemType: "WINE" } },
    ).start();
    actor.send({ type: "BARCODE", barcode: code });
    await waitFor(actor, (s) => s.context.card?.item.itemId === "b1");
    assert.equal(actor.getSnapshot().context.replaced, undefined);
    found = [alsoKnown];
    actor.send({ type: "BARCODE", barcode: other });
    await waitFor(actor, (s) => s.context.card?.item.itemId === "b2");
    assert.equal(actor.getSnapshot().context.replaced, "Spotted Cow");
  });

  test("CAPTURE-6: another code takes the first card down, so Add can't file it", async () => {
    const done: OnboardingResult[] = [];
    let found: ExistingItem[] = [known];
    const actor = createActor(
      pictureOnboardingMachine.provide({
        actors: { searchByBarcode: fromPromise(async () => found) },
        actions: {
          handleDone: ({ context }) => {
            done.push({ existingItemId: context.chosen?.item.itemId });
          },
        },
      }),
      { input: { urqlClient: client, itemType: "WINE" } },
    ).start();
    actor.send({ type: "BARCODE", barcode: code });
    await waitFor(actor, (s) => s.context.card !== undefined);
    found = [];
    actor.send({ type: "BARCODE", barcode: other });
    actor.send({ type: "ADD" });
    await waitFor(actor, (s) => s.value === "framing");
    actor.send({ type: "ADD" });
    assert.equal(actor.getSnapshot().context.card, undefined);
    assert.deepEqual(done, []);
    // CAPTURE-31: and it says the new code names nothing.
    assert.equal(actor.getSnapshot().context.unknown, true);
  });

  test("CAPTURE-31: a lookup that failed does not say the code is unknown", async () => {
    const actor = step(new Error("offline"));
    actor.send({ type: "BARCODE", barcode: code });
    await waitFor(actor, (s) => s.value === "framing");
    assert.notEqual(actor.getSnapshot().context.unknown, true);
  });

  test("ADD without a card does nothing", () => {
    const done: OnboardingResult[] = [];
    const actor = step([], done);
    actor.send({ type: "ADD" });
    assert.equal(actor.getSnapshot().value, "framing");
    assert.equal(done.length, 0);
  });

  test("the shutter wins over a lookup still in flight", () => {
    const done: OnboardingResult[] = [];
    const actor = step("never", done);
    actor.send({ type: "BARCODE", barcode: code });
    assert.equal(actor.getSnapshot().value, "searching");
    actor.send({ type: "CAPTURED", image: "data:front" });
    assert.equal(done[0]?.frontLabelDataUrl, "data:front");
  });

  test("a lookup that fails is one that found nothing", async () => {
    const actor = step(new Error("network"));
    actor.send({ type: "BARCODE", barcode: code });
    await waitFor(actor, (s) => s.value === "framing");
  });

  test("a different barcode replaces the one in hand and looks it up again", async () => {
    const done: OnboardingResult[] = [];
    const seen: SearchByBarcodeInput[] = [];
    const actor = step([], done, seen);
    actor.send({ type: "BARCODE", barcode: code });
    await waitFor(actor, (s) => s.value === "framing");
    actor.send({ type: "BARCODE", barcode: other });
    await waitFor(actor, (s) => s.value === "framing");
    assert.deepEqual(
      seen.map((input) => input.barcode?.text),
      [code.text, other.text],
    );
    actor.send({ type: "CAPTURED", image: "data:front" });
    assert.equal(done[0]?.barcode?.text, other.text);
  });

  test("a different barcode during a lookup restarts it with the new code", async () => {
    const seen: SearchByBarcodeInput[] = [];
    const actor = step("never", [], seen);
    actor.send({ type: "BARCODE", barcode: code });
    assert.equal(actor.getSnapshot().value, "searching");
    actor.send({ type: "BARCODE", barcode: other });
    assert.equal(actor.getSnapshot().value, "searching");
    assert.equal(actor.getSnapshot().context.barcode?.text, other.text);
    assert.deepEqual(
      seen.map((input) => input.barcode?.text),
      [code.text, other.text],
    );
  });

  test("the same barcode read again is not looked up again", async () => {
    const seen: SearchByBarcodeInput[] = [];
    const actor = step([], [], seen);
    actor.send({ type: "BARCODE", barcode: code });
    actor.send({ type: "BARCODE", barcode: { ...code } });
    await waitFor(actor, (s) => s.value === "framing");
    actor.send({ type: "BARCODE", barcode: { ...code } });
    assert.equal(actor.getSnapshot().value, "framing");
    assert.equal(seen.length, 1);
  });

  test("Type it in instead ends the step with no photo", () => {
    const done: OnboardingResult[] = [];
    const actor = step([], done);
    actor.send({ type: "MANUAL" });
    assert.equal(done[0]?.frontLabelDataUrl, undefined);
  });
});
