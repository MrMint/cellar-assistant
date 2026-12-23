/**
 * F-121 (W-b-19): "Saved as …" comes with Undo, and the panel then opens the
 * list it made.
 */
import { describe, expect, it, mock } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PlanSaveButton } from "./PlanPanel";
import { undoPlanList } from "./plan";

describe("Save as list, once saved (F-121)", () => {
  it("offers Save as list before saving", () => {
    const html = renderToStaticMarkup(
      <PlanSaveButton
        saved={null}
        saving={false}
        disabled={false}
        onSave={() => {}}
      />,
    );
    expect(html).toContain("Save as list");
    expect(html).not.toContain("/tier-lists/");
  });

  it("then opens the list it made", () => {
    const html = renderToStaticMarkup(
      <PlanSaveButton
        saved={{ listId: "l1", name: "Night out · Dec 10" }}
        saving={false}
        disabled={false}
        onSave={() => {}}
      />,
    );
    expect(html).toContain('href="/tier-lists/l1"');
    expect(html).toContain("Open the list");
    expect(html).toContain("Open “Night out · Dec 10”");
  });

  it("Undo removes the list it made, and only that list", async () => {
    const removed: string[] = [];
    const error = await undoPlanList(
      { listId: "l1", name: "Night out" },
      {
        deleteList: async (listId) => {
          removed.push(listId);
          return { success: true };
        },
      },
    );
    expect(error).toBeNull();
    expect(removed).toEqual(["l1"]);
    const refused = await undoPlanList(
      { listId: "l1", name: "Night out" },
      { deleteList: async () => ({ success: false, error: "Not yours" }) },
    );
    expect(refused).toBe("Not yours");
  });
});

describe("the Saved as toast (F-169)", () => {
  it("offers Open list beside Undo, each running its own handler", async () => {
    const { savedNotice } = await import("./PlanPanel");
    const ran: string[] = [];
    const [message, options] = savedNotice(
      { listId: "l1", name: "Night out" },
      { undo: () => ran.push("undo"), open: () => ran.push("open") },
    );
    expect(message).toBe("Saved as “Night out”");
    expect(options.actionAriaLabel).toBe("Undo saving “Night out”");
    expect(options.secondAction?.label).toBe("Open list");
    expect(options.secondAction?.ariaLabel).toBe("Open “Night out”");
    options.secondAction?.onClick();
    options.undo?.();
    expect(ran).toEqual(["open", "undo"]);
  });
});

describe("Plan offline (R-533)", () => {
  it("says it is offline, as the list it covers does", async () => {
    mock.module("next/navigation", () => ({
      useRouter: () => ({ push: () => {}, replace: () => {}, back: () => {} }),
      usePathname: () => "/map",
      useSearchParams: () => new URLSearchParams(),
    }));
    const { PlanPanel } = await import("./PlanPanel");
    const { Provider } = await import("urql");
    const html = renderToStaticMarkup(
      <Provider value={{} as React.ComponentProps<typeof Provider>["value"]}>
        <PlanPanel
          stops={[]}
          ranks={new Map()}
          onRemove={() => {}}
          onClose={() => {}}
        />
      </Provider>,
    );
    expect(html).toMatch(/role="status"[^>]*data-offline-slot/);
  });
});
