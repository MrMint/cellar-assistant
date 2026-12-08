// Suite for the fake camera (L72): the checked-in still matches its generator, every
// chromium.launch in board-shot takes it, and a browser launched that way gets a live feed of it
// with the camera already granted.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import {
  CONTEXT_PERMISSIONS,
  FAKE_CAMERA_FILE,
  FAKE_CAMERA_SIZE,
  fakeCameraArgs,
  fakeCameraY4m,
  launchOptions,
  stillLuma,
} from "./fake-camera.ts";

describe("fake camera still", () => {
  it("is the generator's output, checked in", () => {
    assert.ok(
      readFileSync(FAKE_CAMERA_FILE).equals(fakeCameraY4m()),
      "assets/fake-camera.y4m differs: run node src/fake-camera.ts --write",
    );
  });

  it("is a one-frame upright YUV4MPEG2 still with no CR or LF in its pixels", () => {
    const buf = fakeCameraY4m();
    const { width, height } = FAKE_CAMERA_SIZE;
    const header = `YUV4MPEG2 W${width} H${height} F30:1 Ip A1:1 C420jpeg\nFRAME\n`;
    assert.equal(buf.subarray(0, header.length).toString("latin1"), header);
    const pixels = buf.subarray(header.length);
    assert.equal(pixels.length, width * height * 1.5);
    assert.ok(!pixels.includes(10) && !pixels.includes(13));
  });

  it("draws a dark bottle with a pale label on a grey field", () => {
    const { width, height } = FAKE_CAMERA_SIZE;
    const field = stillLuma(10, height / 2);
    const glass = stillLuma(width / 2, height * 0.45);
    const label = stillLuma(width / 2, height * 0.65);
    assert.ok(glass < field && field < label, `${glass} ${field} ${label}`);
  });
});

describe("board-shot launches", () => {
  it("passes the fake camera to every chromium.launch and grants it to route contexts", () => {
    const src = readFileSync(
      fileURLToPath(new URL("./board-shot.ts", import.meta.url)),
      "utf8",
    );
    const launches = src.match(/chromium\.launch\(/g) ?? [];
    const faked = src.match(/chromium\.launch\(launchOptions\(\)\)/g) ?? [];
    assert.ok(launches.length >= 3);
    assert.equal(faked.length, launches.length);
    assert.match(src, /permissions: CONTEXT_PERMISSIONS/);
    assert.deepEqual(CONTEXT_PERMISSIONS, ["camera"]);
  });

  it("names the Chromium fake-device flags and the checked-in file", () => {
    assert.deepEqual(launchOptions().args, fakeCameraArgs());
    assert.deepEqual(fakeCameraArgs("/x.y4m"), [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--use-file-for-fake-video-capture=/x.y4m",
    ]);
  });
});

describe("a browser launched with the fake camera", () => {
  let server: Server;
  let base = "";
  before(async () => {
    server = createServer((_req, res) => {
      res.setHeader("content-type", "text/html");
      res.end(
        "<!doctype html><title>cam</title><video autoplay muted playsinline></video>",
      );
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const addr = server.address();
    base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  });
  after(() => new Promise<void>((done) => server.close(() => done())));

  it("plays the still as the camera, granted with no prompt", async () => {
    const browser = await chromium.launch(launchOptions());
    try {
      const context = await browser.newContext({
        permissions: CONTEXT_PERMISSIONS,
      });
      const page = await context.newPage();
      await page.goto(base);
      const seen = await page.evaluate(async () => {
        const state = (
          await navigator.permissions.query({
            name: "camera" as PermissionName,
          })
        ).state;
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
        });
        const video = document.querySelector("video") as HTMLVideoElement;
        video.srcObject = stream;
        await new Promise<void>((done) => {
          if (video.readyState >= 2) done();
          else video.onloadeddata = () => done();
        });
        // The first decoded frame can be black; give the device a few frames.
        await new Promise((done) => setTimeout(done, 500));
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
        ctx.drawImage(video, 0, 0);
        const at = (fx: number, fy: number) =>
          ctx.getImageData(
            Math.round(canvas.width * fx),
            Math.round(canvas.height * fy),
            1,
            1,
          ).data[0] ?? 0;
        return {
          state,
          width: video.videoWidth,
          height: video.videoHeight,
          field: at(0.03, 0.5),
          glass: at(0.5, 0.45),
          label: at(0.5, 0.65),
        };
      });
      assert.equal(seen.state, "granted");
      assert.equal(seen.width, FAKE_CAMERA_SIZE.width);
      assert.equal(seen.height, FAKE_CAMERA_SIZE.height);
      assert.ok(
        seen.glass < seen.field && seen.field < seen.label,
        JSON.stringify(seen),
      );
    } finally {
      await browser.close();
    }
  });
});
