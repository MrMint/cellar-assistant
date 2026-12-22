/**
 * Capture-Camera's no-feed pages, in the board's words (R8 §4, round 8):
 * what the frame says for each reason the camera shows no picture, and
 * which of its two actions leads. A way forward is solid; a retry is an
 * outline; the second action is quiet text.
 *
 * Pure; the frames that use it: `camera-frames.test.tsx`.
 */
import type { CameraFailure } from "@/lib/camera/camera-status";

/** What a no-feed page's actions do; the camera wires each to its handler. */
export type NoFeedAction = "allow" | "library" | "retry" | "help" | "skip";

export type NoFeedWords = {
  glyph: "camera" | "camera-off";
  title: string;
  body: string;
  main: { word: string; does: NoFeedAction; look: "solid" | "outline" };
  second?: { word: string; does: NoFeedAction };
};

const ASK_WORDS = {
  bottle: {
    title: "Read labels with the camera",
    body: "Only while you scan.",
  },
  page: { title: "Read pages with the camera", body: "Only while you scan." },
  // VG-11: Add photo's camera, which reads nothing.
  photo: {
    title: "Take a photo of the drink",
    body: "The camera is on only while you take it.",
  },
} as const;

/** The first ask, before the browser's own prompt (`first-ask`). */
export const firstAskWords = (
  subject: "bottle" | "page" | "photo",
  canSkip: boolean,
): NoFeedWords => ({
  glyph: "camera",
  ...ASK_WORDS[subject],
  main: { word: "Allow camera", does: "allow", look: "solid" },
  ...(canSkip ? { second: { word: "Not now", does: "skip" } } : {}),
});

/**
 * The camera refused, is missing, busy or slow (`blocked`, `no-camera`,
 * `busy`, `slow-start`). "Use a photo" leads where nothing will change by
 * trying again; a camera that may come back leads with "Try again".
 */
export const failureWords = (reason: CameraFailure): NoFeedWords => {
  switch (reason) {
    case "blocked":
      return {
        glyph: "camera-off",
        title: "Camera is off",
        body: "Turn it on in Settings to scan.",
        main: { word: "Use a photo", does: "library", look: "solid" },
        // A web app cannot open Settings: the steps sheet says how (L2-05).
        second: { word: "How to turn it on", does: "help" },
      };
    case "missing":
    case "unsupported":
      return {
        glyph: "camera-off",
        title: "No camera here",
        body: "Use a photo, or type it in.",
        main: { word: "Use a photo", does: "library", look: "solid" },
      };
    case "busy":
      return {
        glyph: "camera-off",
        title: "Camera is in use",
        body: "Another app has it.",
        main: { word: "Try again", does: "retry", look: "outline" },
        second: { word: "Use a photo", does: "library" },
      };
    case "timeout":
      return {
        glyph: "camera-off",
        title: "Camera didn’t start",
        body: "It took too long.",
        main: { word: "Try again", does: "retry", look: "outline" },
        second: { word: "Use a photo", does: "library" },
      };
    case "unknown":
      return {
        glyph: "camera-off",
        title: "Camera didn’t start",
        body: "Try again, or use a photo.",
        main: { word: "Try again", does: "retry", look: "outline" },
        second: { word: "Use a photo", does: "library" },
      };
  }
};

/** The steps sheet `How to turn it on` opens (`blocked-help`). */
export const CAMERA_HELP_STEPS = [
  "Open Settings, then Apps",
  "Tap Safari, then Camera",
  "Choose Allow",
] as const;

/**
 * F-202 (Cellars-Bottles `photo-denied-help`): Add photo's own steps. Where
 * two boards draw the steps, each surface follows its own board (FR-13).
 */
export const PHOTO_HELP_STEPS = [
  "Open Settings on this phone",
  "Apps › Safari › Camera",
  "Choose Allow",
] as const;

/** Reading that is not available here is "isn’t set up" (Capture-Camera rules). */
export const LABEL_READING_OFF = "Label reading isn’t set up";
