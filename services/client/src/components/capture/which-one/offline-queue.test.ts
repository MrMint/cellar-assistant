import { describe, expect, test } from "bun:test";
import {
  nextToSend,
  sendEvents,
  shouldWait,
  waitingEntry,
} from "./offline-queue";
import type { StripEntry } from "./strip";

describe("offline queue (ADD-53)", () => {
  test("offline, a label shot waits; online, it is read now", () => {
    expect(shouldWait(false, { frontLabelDataUrl: "data:x" })).toBe(true);
    expect(shouldWait(true, { frontLabelDataUrl: "data:x" })).toBe(false);
  });

  test("a barcode or a picked item is never queued", () => {
    expect(
      shouldWait(false, { frontLabelDataUrl: "data:x", barcode: "123" }),
    ).toBe(false);
    expect(
      shouldWait(false, { frontLabelDataUrl: "data:x", existingItemId: "i" }),
    ).toBe(false);
    expect(shouldWait(false, {})).toBe(false);
  });

  test("a waiting shot keeps the kind and cellar it was shot for", () => {
    const waiting = waitingEntry({
      photo: "data:x",
      itemType: "WINE",
      cellarId: "cellar-mine",
    });
    expect(waiting.status).toBe("waiting");
    expect(waiting.cellarId).toBe("cellar-mine");
    expect(sendEvents(waiting)).toEqual([
      { type: "SET_TYPE", itemType: "WINE" },
      { type: "SET_CELLAR", cellarId: "cellar-mine" },
    ]);
  });

  test("C11: it keeps where and when it was shot", () => {
    const shot = {
      place: { id: "bar", name: "Bar" },
      photoTakenAt: "2026-12-22T18:00:00.000Z",
    };
    expect(
      waitingEntry({ photo: "p", itemType: "BEER", cellarId: "c", shot }).shot,
    ).toEqual(shot);
  });

  test("shot with no cellar, it is sent with none, never the camera's cellar now", () => {
    const waiting = waitingEntry({
      photo: "data:x",
      itemType: undefined,
      cellarId: undefined,
    });
    expect(sendEvents(waiting)).toEqual([
      { type: "SET_CELLAR", cellarId: null },
    ]);
  });

  test("p-camera-1: no cellar the person picked is sent as their pick", () => {
    const waiting = waitingEntry({
      photo: "data:x",
      itemType: undefined,
      cellarId: undefined,
      noCellar: true,
      replaces: "failed-1",
    });
    expect(sendEvents(waiting)).toEqual([
      { type: "SET_CELLAR", cellarId: null, chosen: true },
    ]);
    expect(waiting.replaces).toBe("failed-1");
  });

  test("online again, the first shot waiting goes first; offline, none", () => {
    const entries: StripEntry[] = [
      { id: "a", status: "added" },
      { id: "q1", status: "waiting", photo: "1" },
      { id: "q2", status: "waiting", photo: "2" },
    ];
    expect(nextToSend(entries, true)?.id).toBe("q1");
    expect(nextToSend(entries, false)).toBeUndefined();
    expect(nextToSend([{ id: "a", status: "added" }], true)).toBeUndefined();
  });

  test("each waiting shot has its own id", () => {
    const one = waitingEntry({
      photo: "1",
      itemType: undefined,
      cellarId: undefined,
    });
    const two = waitingEntry({
      photo: "2",
      itemType: undefined,
      cellarId: undefined,
    });
    expect(one.id).not.toBe(two.id);
  });
});
