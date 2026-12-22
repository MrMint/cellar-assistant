import { describe, expect, test } from "bun:test";
import { failedDraftDoors } from "./resume-failed";

describe("failedDraftDoors (Capture-Place resume-failed)", () => {
  test("Try again reads the stored label again, into the draft's own cellar", () => {
    const doors = failedDraftDoors({
      id: "d-1",
      itemType: "WINE",
      cellarId: "c-mine",
      imageId: "f-1",
    });
    expect(doors.retryHref).toBe("/add?retry=f-1&type=WINE&cellar=c-mine");
    expect(doors.typeHref).toBe("/add?draft=d-1&type=WINE");
  });

  test("a draft with no cellar names none", () => {
    const doors = failedDraftDoors({
      id: "d-1",
      itemType: "BEER",
      cellarId: null,
      imageId: "f-1",
    });
    expect(doors.retryHref).toBe("/add?retry=f-1&type=BEER");
  });

  test("WM-2: Don't add to a cellar is said, and no cellar beside it", () => {
    const doors = failedDraftDoors({
      id: "d-1",
      itemType: "BEER",
      cellarId: null,
      noCellar: true,
      imageId: "f-1",
    });
    expect(doors.retryHref).toBe("/add?retry=f-1&type=BEER&cellar=");
  });

  test("no stored photo: nothing to read again, only Type it", () => {
    const doors = failedDraftDoors({
      id: "d-1",
      itemType: "WINE",
      cellarId: "c-mine",
      imageId: null,
    });
    expect(doors.retryHref).toBeUndefined();
    expect(doors.typeHref).toBe("/add?draft=d-1&type=WINE");
  });
});
