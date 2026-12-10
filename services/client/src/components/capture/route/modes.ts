/**
 * The mode row with the router on (decisions I, `Capture-Scan` § Modes and
 * the critic round's tab rule, N22 a). Plain module (`modes.test.ts`).
 *
 * - `Auto` leads and is lit while the router sorts each photo.
 * - The router moving a photo lights that tab with the sparkle (`✦ Menu`),
 *   and the shutter keeps sorting: a router-lit tab is still Auto's.
 * - A tab the person taps is theirs: it stops the sorting until `Auto` is
 *   tapped again.
 * - With routing off there is no `Auto`, and nothing sorts: today's modes.
 */
import type { CaptureMode } from "@/lib/capture/capture-prefs";

export type ModeState = {
  /** The screen showing: the label camera, the menu scan or the recipe. */
  mode: CaptureMode;
  /** Each new photo goes to the router first. */
  sorting: boolean;
  /** The router chose `mode` (its tab wears the sparkle). */
  routed: boolean;
};

export type ModeEvent =
  /** `Auto` tapped. */
  | { type: "auto" }
  /** A mode tab tapped by the person. */
  | { type: "pick"; mode: CaptureMode }
  /** The router sent a photo to `mode`. */
  | { type: "routed"; mode: CaptureMode }
  /** The person corrected the router from a sheet (`Not a menu?` → Wine). */
  | { type: "corrected"; mode: CaptureMode };

/** Where the row opens: Auto with the router on, unless an entry asked. */
export const initialModes = ({
  routing,
  mode,
  explicit,
}: {
  routing: boolean;
  /** The mode an entry asked for, else the last used, else the label. */
  mode: CaptureMode;
  /** An entry asked for `mode` (`?mode=`, a draft to resume). */
  explicit: boolean;
}): ModeState =>
  routing && !explicit
    ? { mode: "bottle", sorting: true, routed: false }
    : { mode, sorting: false, routed: false };

export const modesReducer = (
  state: ModeState,
  event: ModeEvent,
  routing: boolean,
): ModeState => {
  switch (event.type) {
    case "auto":
      return routing ? { mode: "bottle", sorting: true, routed: false } : state;
    case "pick":
      return { mode: event.mode, sorting: false, routed: false };
    case "routed":
      // Only a sorting row follows the router; a tapped tab stays put.
      return routing && state.sorting
        ? { mode: event.mode, sorting: true, routed: true }
        : state;
    case "corrected":
      // The person's own answer: like a tap, it is theirs.
      return { mode: event.mode, sorting: false, routed: false };
  }
};

/** The tab drawn lit: `auto`, or a mode. */
export const litTab = (state: ModeState): "auto" | CaptureMode =>
  state.sorting && !state.routed ? "auto" : state.mode;
