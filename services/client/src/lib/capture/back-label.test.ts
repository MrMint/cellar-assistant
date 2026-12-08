import { describe, expect, it } from "bun:test";
import { BACK_LABEL_PARAM, backLabelHref, wantsBackLabel } from "./back-label";

describe("back-label param (H5-5)", () => {
  it("builds the link that reopens a draft with its back-label camera", () => {
    const href = backLabelHref({ draftId: "d-1", itemType: "WINE" });
    const url = new URL(href, "https://x.test");
    expect(url.pathname).toBe("/add");
    expect(url.searchParams.get("draft")).toBe("d-1");
    expect(url.searchParams.get("type")).toBe("WINE");
    expect(url.searchParams.get(BACK_LABEL_PARAM)).toBe("1");
  });

  it("reads only back=1 as the ask", () => {
    expect(wantsBackLabel("1")).toBe(true);
    expect(wantsBackLabel(["1", "0"])).toBe(true);
    expect(wantsBackLabel(undefined)).toBe(false);
    expect(wantsBackLabel("true")).toBe(false);
    expect(wantsBackLabel("")).toBe(false);
  });
});
