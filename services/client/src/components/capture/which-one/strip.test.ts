import { describe, expect, test } from "bun:test";
import {
  countLine,
  isToFinish,
  leadLine,
  offers,
  rowAction,
  rowLabel,
  type StripEntry,
  stripOrder,
  stripSum,
} from "./strip";

const e = (
  id: string,
  status: StripEntry["status"],
  extra = {},
): StripEntry => ({
  id,
  status,
  // R-38: a bottle in a cellar, unless a test says there is none.
  ...(status === "added" ? { cellarId: "home" } : {}),
  ...extra,
});

describe("strip model (ADD-38/39/44/49)", () => {
  test("asks first, then reading, then added, in the order taken", () => {
    const order = stripOrder([
      e("a", "added"),
      e("r", "reading"),
      e("w", "which"),
      e("f", "failed"),
      e("k", "what"),
    ]).map((entry) => entry.id);
    expect(order).toEqual(["w", "f", "k", "r", "a"]);
  });

  test("the sum says to finish, else reading, else added", () => {
    expect(stripSum([e("a", "added"), e("w", "which")])).toBe("1 to finish");
    expect(stripSum([e("a", "added"), e("r", "reading")])).toBe("1 reading");
    expect(stripSum([e("a", "added"), e("b", "added")])).toBe("2 added");
  });

  test("a photo still reading is never counted as to finish", () => {
    expect(isToFinish(e("r", "reading"))).toBe(false);
    expect(
      countLine([e("r", "reading"), e("w", "what"), e("a", "added")]),
    ).toBe("1 to finish · 1 reading · 1 added");
  });

  test("R-38: with no cellar it is saved, never Added, with nothing to undo", () => {
    const loose = e("l", "added", { name: "Thing", cellarId: undefined });
    expect(leadLine(loose)).toEqual({
      name: "Thing",
      status: "Saved, not in a cellar",
      action: null,
    });
    expect(rowAction(loose)).toBeNull();
    expect(rowLabel(1, 2, loose)).toBe("Photo 1 of 2, saved");
    expect(stripSum([loose])).toBe("1 saved");
    expect(countLine([loose, e("a", "added")])).toBe("1 added · 1 saved");
  });

  test("an added line names the cellar and offers Undo", () => {
    expect(
      leadLine(e("a", "added", { name: "Thing", cellarName: "Home Cellar" })),
    ).toEqual({
      name: "Thing",
      status: "Added to Home Cellar",
      action: "undo",
    });
    // How many went in is the button beside it (Capture-Quantity `one`).
    expect(leadLine(e("a", "added", { name: "Thing", count: 3 })).status).toBe(
      "Added",
    );
    expect(stripSum([e("a", "added", { count: 3 }), e("b", "added")])).toBe(
      "4 added",
    );
  });

  test("an ask offers Finish; a failed photo has no action (the shutter retakes)", () => {
    expect(leadLine(e("w", "which", { maker: "Maker" }))).toEqual({
      name: "Maker",
      status: "Which one?",
      action: "finish",
    });
    expect(leadLine(e("k", "what")).action).toBe("finish");
    expect(leadLine(e("f", "failed")).action).toBeNull();
    expect(rowAction(e("f", "failed"))).toBe("retake");
  });

  test("F-63: a failed photo says why: blurry by default, or the reader failed", () => {
    expect(leadLine(e("f", "failed")).status).toBe("Too blurry to read");
    expect(
      leadLine(e("f", "failed", { reason: "Couldn't read the label" })).status,
    ).toBe("Couldn't read the label");
  });

  test("New reads New · kind · maker and offers Add new", () => {
    const line = leadLine(
      e("n", "new", { name: "Thing", itemType: "BEER", maker: "Maker" }),
    );
    expect(line.status).toBe("New · Beer · Maker");
    expect(line.action).toBe("add-new");
  });

  test("a sheet row is named by its place and status", () => {
    expect(rowLabel(3, 6, e("r", "reading"))).toBe("Photo 3 of 6, reading");
  });

  test("offline, a photo waits to send: counted as waiting, never to finish (ADD-53)", () => {
    const waiting = e("q", "waiting");
    expect(isToFinish(waiting)).toBe(false);
    expect(leadLine(waiting)).toEqual({
      name: null,
      status: "Waiting to send · Offline",
      action: null,
    });
    expect(
      stripSum([e("q", "waiting"), e("p", "waiting"), e("a", "added")]),
    ).toBe("2 waiting");
    expect(stripSum([e("q", "waiting"), e("w", "which")])).toBe("1 to finish");
    expect(countLine([e("q", "waiting"), e("r", "reading")])).toBe(
      "1 waiting · 1 reading",
    );
    expect(rowLabel(1, 2, waiting)).toBe("Photo 1 of 2, waiting");
  });
});

describe("the router on the strip (decisions I)", () => {
  test("a photo being sorted reads as reading, with the AI's words", () => {
    const line = leadLine(e("r", "routing"));
    expect(line.status).toBe("Reading the photo");
    expect(isToFinish(e("r", "routing"))).toBe(false);
  });

  test("a routed label names the kind the photo showed", () => {
    const line = leadLine(
      e("r", "reading", { routed: true, itemType: "WINE" }),
    );
    expect(line.status).toContain("Wine");
  });

  test("a photo the router could not tell asks What is it?, marked as the AI's", () => {
    const line = leadLine(e("k", "what", { routed: true }));
    expect(line.name).toBe("What is it?");
    expect(line.status).toBe("Couldn’t tell");
    expect(line.fromAi).toBe(true);
    expect(line.action).toBe("finish");
  });

  test("a near match asks Is this it?, ahead of the reads", () => {
    const line = leadLine(e("i", "isthis", { name: "Reposado" }));
    expect(line.name).toBe("Is this it?");
    expect(line.status).toBe("Reposado");
    expect(isToFinish(e("i", "isthis"))).toBe(true);
    const order = stripOrder([e("r", "routing"), e("i", "isthis")]);
    expect(order.map((x) => x.id)[0]).toBe("i");
  });
});

describe("a match to answer, and counted adds (C2, Q1)", () => {
  const answer = e("m", "answer", {
    name: "Geuze",
    maker: "Boon",
    itemType: "BEER",
  });

  test("it comes first and is counted by itself", () => {
    const all = [e("w", "which"), e("a", "added"), answer];
    expect(stripOrder(all).map(({ id }) => id)).toEqual(["m", "w", "a"]);
    expect(stripSum(all)).toBe("1 to answer");
    expect(countLine(all)).toBe("1 to answer · 1 to finish · 1 added");
    expect(isToFinish(answer)).toBe(true);
  });

  test("its row has the name, and two buttons in place of one", () => {
    expect(leadLine(answer)).toEqual({
      name: "Geuze",
      status: "Beer · Boon",
      action: null,
    });
    expect(rowAction(answer)).toBeNull();
    expect(rowLabel(1, 3, answer)).toContain("not saved yet");
    expect(offers(answer)).toEqual(["check-in", "add"]);
    expect(offers(e("n", "new"))).toEqual(["check-in", "add-new"]);
    expect(offers(e("a", "added"))).toEqual([]);
  });

  test("an add of six counts six", () => {
    expect(stripSum([e("a", "added", { count: 6 }), e("b", "added")])).toBe(
      "7 added",
    );
  });
});
