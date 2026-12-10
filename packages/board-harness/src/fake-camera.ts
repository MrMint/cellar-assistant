// The camera every board-shot browser has (L72): Chromium's fake media-stream device playing a
// checked-in still, with the camera already granted, so /add shows a live feed under the harness
// the way it does on a phone. A step's `camera <mode>` setup still stubs getUserMedia over it.
//
// The still is generated here, never a photo: a neutral grey field with a dark bottle shape and a
// pale label, no text (L72; no owner data in the harness, L1). Regenerate the checked-in file with
//   node packages/board-harness/src/fake-camera.ts --write
// and the suite fails while the file and this generator disagree.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The still's size: a phone camera held upright. */
export const FAKE_CAMERA_SIZE = { width: 360, height: 640 } as const;

/** The checked-in still Chromium loops as the camera. */
export const FAKE_CAMERA_FILE = fileURLToPath(
  new URL("../assets/fake-camera.y4m", import.meta.url),
);

/** Chromium flags: a fake camera device playing `file`, and no permission prompt. */
export function fakeCameraArgs(file: string = FAKE_CAMERA_FILE): string[] {
  return [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-video-capture=${file}`,
  ];
}

/** Options for every `chromium.launch` in board-shot. */
export function launchOptions(file: string = FAKE_CAMERA_FILE): {
  args: string[];
} {
  return { args: fakeCameraArgs(file) };
}

/** Permissions every route context is granted: the camera, as a person who said yes once. */
export const CONTEXT_PERMISSIONS: string[] = ["camera"];

/** Luma of the still at (x, y), in video range (16..235, so no byte reads as CR or LF). */
export function stillLuma(x: number, y: number): number {
  const { width, height } = FAKE_CAMERA_SIZE;
  const cx = width / 2;
  // Background: a soft top-to-bottom fall-off, like a wall under a ceiling light.
  let luma = 150 - Math.round((y / height) * 40);
  // Bottle: neck, shoulder taper, body.
  const neckTop = height * 0.14;
  const shoulderTop = height * 0.26;
  const bodyTop = height * 0.42;
  const bodyBottom = height * 0.9;
  const bodyHalf = width * 0.17;
  const neckHalf = width * 0.05;
  let half = 0;
  if (y >= bodyTop && y <= bodyBottom) half = bodyHalf;
  else if (y >= shoulderTop && y < bodyTop)
    half =
      neckHalf +
      (bodyHalf - neckHalf) * ((y - shoulderTop) / (bodyTop - shoulderTop));
  else if (y >= neckTop && y < shoulderTop) half = neckHalf;
  if (half > 0 && Math.abs(x - cx) <= half) {
    luma = 40;
    // Label: a pale band across the body, inset from its edges.
    if (
      y >= height * 0.55 &&
      y <= height * 0.75 &&
      Math.abs(x - cx) <= bodyHalf - width * 0.02
    )
      luma = 200;
  }
  return Math.max(16, Math.min(235, luma));
}

/** The still as a one-frame YUV4MPEG2 file (4:2:0, chroma neutral). */
export function fakeCameraY4m(): Buffer {
  const { width, height } = FAKE_CAMERA_SIZE;
  const header = Buffer.from(
    `YUV4MPEG2 W${width} H${height} F30:1 Ip A1:1 C420jpeg\nFRAME\n`,
    "latin1",
  );
  const luma = Buffer.alloc(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) luma[y * width + x] = stillLuma(x, y);
  const chroma = Buffer.alloc((width / 2) * (height / 2) * 2, 128);
  return Buffer.concat([header, luma, chroma]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write")) {
    writeFileSync(FAKE_CAMERA_FILE, fakeCameraY4m());
    console.log(`fake-camera: wrote ${FAKE_CAMERA_FILE}`);
  } else {
    const same = readFileSync(FAKE_CAMERA_FILE).equals(fakeCameraY4m());
    console.log(
      `fake-camera: ${FAKE_CAMERA_FILE} ${same ? "matches" : "differs"}`,
    );
    process.exitCode = same ? 0 : 1;
  }
}
