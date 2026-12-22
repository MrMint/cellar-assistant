/**
 * DESK-9: the add dialog's button was scrolled out of sight under a long
 * list. The fix is the shared dialog's, so this drives the shared dialog.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register();
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("ResponsiveDialog footer (DESK-9)", () => {
  test("from md a footer stays put: only the body scrolls", async () => {
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { ResponsiveDialog } =
      await import("@/components/app/ResponsiveDialog");
    const root = createRoot(
      document.body.appendChild(document.createElement("div")),
    );
    const show = (footer?: string) =>
      act(async () =>
        root.render(
          <ResponsiveDialog
            open
            onOpenChange={() => {}}
            title="Add a wine"
            {...(footer === undefined ? {} : { footer })}
          >
            Rows
          </ResponsiveDialog>,
        ),
      );
    const classes = (slot: string) =>
      (
        document
          .querySelector(`[data-slot="${slot}"]`)
          ?.getAttribute("class") ?? ""
      ).split(" ");
    await show("Add 1 wine");
    assert.ok(classes("dialog-content").includes("overflow-hidden"));
    assert.ok(classes("dialog-body").includes("overflow-y-auto"));
    await show();
    assert.ok(classes("dialog-content").includes("overflow-y-auto"));
    await act(async () => root.unmount());
  });
});
