/**
 * F-4 (H-7): the cellar add pages (`PinnedCellarCapture`) take the viewer's
 * id from the request's token (`getViewerId`, C3); the header read is the
 * only API call they make.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

type Document = {
  definitions?: { kind?: string; name?: { value?: string } }[];
};

const asked: string[] = [];
const canAddWith: (string | null)[] = [];

mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async (document: Document) => {
    const name =
      document.definitions?.find((d) => d.kind === "OperationDefinition")?.name
        ?.value ?? "";
    asked.push(name);
    if (name === "CellarHeader") {
      return {
        cellar: { __typename: "Cellar", id: "c1", name: "Home Cellar" },
      };
    }
    throw new Error(`unexpected ${name}`);
  },
}));
mock.module("@/utilities/auth-server", () => ({
  getViewerId: async () => "u-1",
}));
mock.module("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
mock.module("@/components/cellar/adapter", () => ({
  canAddToCellar: (_cellar: unknown, viewerId: string | null) => {
    canAddWith.push(viewerId);
    return true;
  },
}));
mock.module("@/components/cellar/AddItemClient", () => ({
  AddItemClient: () => null,
}));
mock.module("@/components/common/OnboardingWizard/ItemOnboarding", () => ({
  ItemOnboarding: () => null,
}));
mock.module("@/components/capture/CaptureChrome", () => ({
  CaptureClose: () => null,
  CaptureScope: () => null,
}));

const { PinnedCellarCapture } = await import(
  "@/components/capture/PinnedCellarCapture"
);

describe("PinnedCellarCapture viewer (F-4)", () => {
  test("reads the viewer from the token, not a Viewer query", async () => {
    await PinnedCellarCapture({ cellarId: "c1", type: "WINE" });
    assert.deepEqual(asked, ["CellarHeader"]);
    assert.deepEqual(canAddWith, ["u-1"]);
  });
});
