import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { dockHeights } from "../core/dock";
import {
  chromePadding,
  DESK_CHIP_ROW_BOTTOM,
  DETAIL_PANEL_WIDTH,
  deskFitPadding,
  drawerOffsetFor,
  FIT_MARK_ROOM,
  phoneFitPadding,
} from "./layout";

describe("drawerOffsetFor", () => {
  test("the desktop panel is the kit's 440 px DesktopPane (F-194)", () => {
    assert.equal(DETAIL_PANEL_WIDTH, 440);
    assert.deepEqual(
      drawerOffsetFor({
        isDesktop: true,
        hasSidebar: true,
        viewportHeight: 900,
        insets: { left: 80, bottom: 0 },
      }),
      [220, 0],
    );
  });

  test("measured desktop: the panel covers the map's first 440 px, whatever the rail", () => {
    // The map starts beside the 80 px SideRail; so does the panel.
    assert.deepEqual(
      drawerOffsetFor({
        isDesktop: true,
        hasSidebar: true,
        viewportHeight: 900,
        insets: { left: 80, bottom: 0 },
      }),
      [DETAIL_PANEL_WIDTH / 2, 0],
    );
  });

  test("measured phone: the half sheet covers the bottom half of the map above the tab bar", () => {
    // 390x844: the map ends 83 px up (49 px bar + 34 px home indicator), so
    // it is 761 px tall and the half sheet 380.5 px; the visible top part's
    // centre is 190.25 px above the map's.
    assert.deepEqual(
      drawerOffsetFor({
        isDesktop: false,
        hasSidebar: false,
        viewportHeight: 844,
        insets: { left: 0, bottom: 83 },
      }),
      [0, -190.25],
    );
  });

  test("before the first measurement: the old shell's 56 px rail and 50 px bar", () => {
    assert.deepEqual(
      drawerOffsetFor({
        isDesktop: true,
        hasSidebar: true,
        viewportHeight: 900,
        insets: null,
      }),
      [(56 + DETAIL_PANEL_WIDTH) / 2, 0],
    );
    assert.deepEqual(
      drawerOffsetFor({
        isDesktop: false,
        hasSidebar: false,
        viewportHeight: 850,
      }),
      [0, -(50 + 400) / 2],
    );
  });
});

describe("chromePadding (F-20) and deskFitPadding (F-21)", () => {
  test("desktop's camera starts under the town chips' row", () => {
    assert.equal(chromePadding({ desktop: true }).top, DESK_CHIP_ROW_BOTTOM);
    assert.equal(chromePadding({ desktop: false }).top, 0);
  });

  test("the Add a place sheet's padding is kept", () => {
    assert.deepEqual(
      chromePadding({
        desktop: true,
        placing: { top: 0, bottom: 0, left: 300, right: 0 },
      }),
      { top: DESK_CHIP_ROW_BOTTOM, bottom: 0, left: 300, right: 0 },
    );
  });

  test("a desktop fit leaves a name's room at each side", () => {
    const p = deskFitPadding();
    assert.ok(p.left >= 140 && p.right >= 140);
  });
});

test("LISTS-17: a phone fit keeps a pin's name and the location button clear", () => {
  const pad = phoneFitPadding(760);
  // A name runs either side of its pin; the button is 44 on 12 px margins.
  assert.ok(Math.min(pad.left, pad.right) >= 100);
  assert.ok(pad.bottom >= dockHeights(760).rest + 12 + 44, String(pad.bottom));
  // A small phone still has map left between the paddings.
  assert.ok(phoneFitPadding(560).top + phoneFitPadding(560).bottom < 560 - 100);
});

test("VB-7: a fit clears the list's own bar and the dock as they stand", () => {
  const { rest } = dockHeights(779);
  const pad = phoneFitPadding(779, { top: 68, dock: rest });
  assert.ok(pad.top >= 68 + FIT_MARK_ROOM, String(pad.top));
  assert.ok(pad.bottom >= rest + 56, String(pad.bottom));
  // A dock dragged full is on its way down; a short map keeps a strip.
  assert.equal(phoneFitPadding(779, { top: 68, dock: 700 }).bottom, pad.bottom);
  const short = phoneFitPadding(420, { top: 68, dock: rest });
  assert.ok(short.top + short.bottom <= 420 - 120);
  assert.ok(short.bottom >= 0);
});
