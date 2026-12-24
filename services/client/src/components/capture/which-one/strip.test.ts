import { describe, expect, test } from "bun:test";
import { unreadableReason } from "@/components/common/OnboardingWizard/machines";
import {
  failedHint,
  isToFinish,
  leadLine,
  rowAction,
  rowLabel,
  rowStatus,
  type StripCheckIn,
  type StripEntry,
  secondRow,
  stripOrder,
  stripSum,
  undoLabel,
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
    expect(stripSum([e("r", "reading"), e("a", "added")])).toBe("1 reading");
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

  test("R-473: while nothing can be read, the hint is what still works", () => {
    const failed = (outcome: Parameters<typeof unreadableReason>[0]) =>
      e("f", "failed", { reason: unreadableReason(outcome) });
    const retryAt = "2026-12-23T12:00:00Z";
    for (const noCamera of [false, true]) {
      for (const kind of [
        "user-cap",
        "service-budget",
        "unavailable",
      ] as const) {
        const outcome = { kind, retryAt } as unknown as Parameters<
          typeof unreadableReason
        >[0];
        expect(failedHint(failed(outcome), noCamera)).toBe(
          "Type it, or finish it later in To finish",
        );
      }
    }
    // A photo that was read and came out blurred: shoot it again.
    expect(failedHint(e("f", "failed"), false)).toBe("Shoot it again");
    expect(failedHint(e("f", "failed"), true)).toBe(
      "Choose another photo or type it",
    );
  });

  test("F-63: a failed photo says why: blurry by default, or the reader failed", () => {
    expect(leadLine(e("f", "failed")).status).toBe("Too blurry to read");
    expect(
      leadLine(e("f", "failed", { reason: "Couldn't read the label" })).status,
    ).toBe("Couldn't read the label");
  });

  test("New reads New · kind · maker; its two buttons are under it", () => {
    const line = leadLine(
      e("n", "new", { name: "Thing", itemType: "BEER", maker: "Maker" }),
    );
    expect(line.status).toBe("New · Beer · Maker");
    expect(line.action).toBeNull();
  });

  test("a sheet row is named by its place and status", () => {
    expect(rowLabel(3, 6, e("r", "reading"))).toBe("Photo 3 of 6, reading");
  });

  test("offline, a photo waits to send: counted as waiting, never to finish (ADD-53)", () => {
    const waiting = e("q", "waiting");
    expect(isToFinish(waiting)).toBe(false);
    expect(leadLine(waiting)).toEqual({
      name: "Waiting to send",
      status: "Offline",
      action: null,
    });
    expect(
      stripSum([e("q", "waiting"), e("p", "waiting"), e("a", "added")]),
    ).toBe("2 waiting");
    expect(stripSum([e("q", "waiting"), e("w", "which")])).toBe("1 to finish");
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
  });

  test("an add of six counts six", () => {
    expect(stripSum([e("a", "added", { count: 6 }), e("b", "added")])).toBe(
      "7 added",
    );
  });
});

describe("Check in and Add under a photo (Check-in-from-add)", () => {
  const glass: StripCheckIn = {
    entryId: "log",
    score: 4,
    rating: { itemId: "i", type: "BEER", score: 4 },
    sealed: null,
    placed: true,
  };
  const at = { cellarId: "home", name: "Geuze" };

  test("only the fill moves: at a bar Check in is solid, at home Add is", () => {
    expect(secondRow(e("m", "answer", at))).toEqual({
      checkIn: "solid",
      add: { word: "Add", solid: false },
      counts: false,
    });
    expect(secondRow(e("n", "new", { ...at, checkInLeads: true }))).toEqual({
      checkIn: "solid",
      add: { word: "Add new", solid: false },
      counts: false,
    });
    expect(secondRow(e("n", "new", at))).toEqual({
      checkIn: "outline",
      add: { word: "Add new", solid: true },
      counts: false,
    });
    expect(secondRow(e("a", "added"))).toEqual({
      checkIn: "outline",
      counts: true,
    });
  });

  test("with no cellar there is Check in, and Add new for a new drink", () => {
    const loose = { cellarId: undefined };
    expect(secondRow(e("a", "added", loose))).toEqual({
      checkIn: "solid",
      counts: false,
    });
    expect(secondRow(e("n", "new", loose))?.add?.word).toBe("Add new");
    expect(
      secondRow(e("c", "checked", { ...loose, checkIn: glass })),
    ).toBeNull();
  });

  test("checked in: its place stays empty, and Undo is of the check-in", () => {
    const done = e("c", "checked", { ...at, checkIn: glass });
    expect(leadLine(done)).toEqual({
      name: "Geuze",
      status: "Checked in",
      score: 4,
      offer: "rate",
      action: "undo",
    });
    expect(secondRow(done)).toEqual({
      checkIn: "spent",
      add: { word: "Add", solid: false },
      counts: false,
    });
    expect(undoLabel(done)).toBe("Undo the check-in");
    expect(isToFinish(done)).toBe(false);
    expect(stripSum([done, done])).toBe("2 checked in");
  });

  test("a sealed bottle offers Open it before the rating", () => {
    const checkIn = { ...glass, sealed: { id: "b", cellarId: "home" } };
    const done = e("a", "added", { ...at, itemType: "BEER", checkIn });
    expect(leadLine(done).offer).toBe("open");
    expect(rowStatus(done)).toBe("1 beer · Checked in");
    expect(secondRow(done)).toEqual({ checkIn: "spent", counts: true });
  });

  test("added after it: the bottle is what Undo takes back first", () => {
    const checkIn = { ...glass, under: true };
    const both = e("a", "added", { ...at, itemType: "BEER", checkIn });
    expect(leadLine(both).status).toBe("Added");
    expect(leadLine(both).offer).toBeUndefined();
    expect(undoLabel(both)).toBe("Undo, take 1 beer back out");
    expect(secondRow(both)).toEqual({ checkIn: "spent", counts: true });
  });
});
