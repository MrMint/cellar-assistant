import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { playVideo } from "./useBarcodeScanner.ts";

const named = (name: string) => {
  const err = new Error(name);
  err.name = name;
  return err;
};

const video = (play: () => Promise<void>) => ({ play });

describe("playVideo (F-5)", () => {
  test("an interrupted play (AbortError) settles quietly", async () => {
    const seen: unknown[] = [];
    await playVideo(
      video(() => Promise.reject(named("AbortError"))),
      (e) => seen.push(e),
    );
    assert.deepEqual(seen, []);
  });

  test("any other refusal reaches the hook's failure path", async () => {
    const refusal = named("NotAllowedError");
    const seen: unknown[] = [];
    await playVideo(
      video(() => Promise.reject(refusal)),
      (e) => seen.push(e),
    );
    assert.deepEqual(seen, [refusal]);
  });

  test("a play that starts reports nothing", async () => {
    const seen: unknown[] = [];
    await playVideo(
      video(() => Promise.resolve()),
      (e) => seen.push(e),
    );
    assert.deepEqual(seen, []);
  });

  test("never rejects, so voiding it leaves no unhandled rejection", async () => {
    await assert.doesNotReject(
      playVideo(
        video(() => Promise.reject(named("AbortError"))),
        () => {},
      ),
    );
  });
});
