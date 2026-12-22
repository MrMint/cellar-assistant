import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { prepareZXingModule } from "barcode-detector/ponyfill";
import {
  playVideo,
  ReaderUnavailableError,
  WASM_URL,
  wasmDetector,
} from "./useBarcodeScanner.ts";

describe("the self-hosted barcode reader (V3-9)", () => {
  test("is the installed package's own file, by version and by bytes", () => {
    const from = createRequire(import.meta.url).resolve(
      "barcode-detector/ponyfill",
    );
    const main = createRequire(from).resolve("zxing-wasm/reader");
    let root = dirname(main);
    while (!root.endsWith("zxing-wasm")) root = dirname(root);
    const { version } = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    ) as { version: string };
    assert.equal(WASM_URL, `/zxing/zxing_reader-${version}.wasm`);
    const ours = readFileSync(
      new URL(`../../public${WASM_URL}`, import.meta.url),
    );
    const installed = readFileSync(join(root, "dist/reader/zxing_reader.wasm"));
    assert.ok(ours.equals(installed), "refresh public/zxing from the package");
  });

  test("links against the installed glue", async () => {
    const wasmBinary = new Uint8Array(
      readFileSync(new URL(`../../public${WASM_URL}`, import.meta.url)),
    ).buffer;
    await prepareZXingModule({
      overrides: { wasmBinary },
      fireImmediately: true,
    });
  });
});

const named = (name: string) => {
  const err = new Error(name);
  err.name = name;
  return err;
};

const video = (play: () => Promise<void>) => ({ play });

describe("a reader that cannot be loaded (V3-9)", () => {
  const image = {} as ImageBitmapSource;

  test("is said once in the log, and every read refuses", async () => {
    const said: unknown[] = [];
    const real = console.error;
    console.error = (...args: unknown[]) => said.push(args[0]);
    let loads = 0;
    const detector = wasmDetector(
      async () => {
        loads += 1;
        throw new Error("LinkError");
      },
      { detect: async () => [] },
    );
    try {
      for (let i = 0; i < 3; i += 1) {
        await assert.rejects(detector.detect(image), ReaderUnavailableError);
      }
    } finally {
      console.error = real;
    }
    assert.equal(said.length, 1);
    assert.equal(loads, 1);
  });

  test("a loaded one reads", async () => {
    const code = { rawValue: "1", format: "ean_13" };
    const detector = wasmDetector(async () => {}, {
      detect: async () => [code],
    });
    assert.deepEqual(await detector.detect(image), [code]);
  });
});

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
