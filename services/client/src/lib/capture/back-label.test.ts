import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import {
  BACK_LABEL_PARAM,
  backLabelHref,
  opensBackLabel,
  wantsBackLabel,
} from "./back-label";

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

  it("is server-safe: /add's server page calls it (no use client)", () => {
    const source = readFileSync(
      new URL("./back-label.ts", import.meta.url),
      "utf8",
    );
    expect(source.includes('"use client"')).toBe(false);
  });

  it("opens the back-label camera once, on the reopened form with a front label", () => {
    const at = {
      asked: true,
      opened: false,
      atForm: true,
      labelSent: true,
      hasBackLabel: false,
    };
    expect(opensBackLabel(at)).toBe(true);
    expect(opensBackLabel({ ...at, asked: false })).toBe(false);
    expect(opensBackLabel({ ...at, opened: true })).toBe(false);
    expect(opensBackLabel({ ...at, atForm: false })).toBe(false);
    expect(opensBackLabel({ ...at, labelSent: false })).toBe(false);
    expect(opensBackLabel({ ...at, hasBackLabel: true })).toBe(false);
  });

  it("H5-107: the draft sheet's Back label opens the back-label camera", async () => {
    const { backLabelResumeHref, resumeHref } = await import(
      "@/components/drafts/FinishOneSheet"
    );
    const row = {
      draft: { id: "d-2", itemType: "BEER" },
    } as unknown as Parameters<typeof backLabelResumeHref>[0];
    const url = new URL(backLabelResumeHref(row), "https://x.test");
    expect(url.pathname).toBe("/add");
    expect(url.searchParams.get("draft")).toBe("d-2");
    expect(url.searchParams.get("type")).toBe("BEER");
    expect(url.searchParams.get(BACK_LABEL_PARAM)).toBe("1");
    // More fields stays the plain resume, with no camera.
    expect(
      new URL(resumeHref(row), "https://x.test").searchParams.has(
        BACK_LABEL_PARAM,
      ),
    ).toBe(false);
    // The sheet's Back label button uses it.
    const source = readFileSync(
      new URL("../../components/drafts/FinishOneSheet.tsx", import.meta.url),
      "utf8",
    );
    expect(source).toMatch(
      /href=\{backLabelResumeHref\(row\)\}[\s\S]{0,200}Back label/,
    );
  });
});
