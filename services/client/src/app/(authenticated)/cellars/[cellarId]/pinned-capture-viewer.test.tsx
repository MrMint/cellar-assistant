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
mock.module("@/components/capture/CaptureSurface", () => ({
  CaptureSurface: () => null,
}));
const DesktopBatchAdd = ({ children }: { children: unknown }) => children;
mock.module("@/components/capture/batch/BatchAdd", () => ({
  DesktopBatchAdd,
}));
mock.module(
  "@/app/(authenticated)/cellars/[cellarId]/items/add/not-yours-view",
  () => ({ NotYoursOverCellar: () => null }),
);

const { PinnedCellarCapture } = await import(
  "@/components/capture/PinnedCellarCapture"
);

describe("PinnedCellarCapture viewer (F-4)", () => {
  test("reads the viewer from the token, not a Viewer query", async () => {
    await PinnedCellarCapture({ cellarId: "c1", type: "WINE" });
    assert.deepEqual(asked, ["CellarHeader"]);
    assert.deepEqual(canAddWith, ["u-1"]);
  });

  test("from md up a fresh visit gets the batch panel; a draft keeps its form", async () => {
    const fresh = (await PinnedCellarCapture({
      cellarId: "c1",
      type: "WINE",
    })) as { type: unknown; props: { cellarId?: string } };
    assert.equal(fresh.type, DesktopBatchAdd);
    assert.equal(fresh.props.cellarId, "c1");
    const resumed = (await PinnedCellarCapture({
      cellarId: "c1",
      type: "WINE",
      draft: "0b9f2c1e-8d4a-4f6b-9c3e-2a1d5e7f8b90",
    })) as { type: unknown };
    assert.notEqual(resumed.type, DesktopBatchAdd);
  });
});
