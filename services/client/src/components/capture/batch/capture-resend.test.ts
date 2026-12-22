/** R-36: a bottle whose add got no answer is sent again, and only that. */
import { expect, mock, test } from "bun:test";
import type { Client } from "urql";
import { emptyDefaults } from "@/components/common/OnboardingWizard/adapter";
import * as catalogMatch from "@/components/common/OnboardingWizard/catalog-match";
import * as files from "@/lib/api/files";

const uploads: string[] = [];
const reads: string[] = [];
mock.module("@/lib/api/files", () => ({
  ...files,
  uploadFile: async (_: unknown, file: File) => {
    uploads.push(file.name);
    return `file-${uploads.length}`;
  },
}));
mock.module(
  "@/components/common/OnboardingWizard/actors/fetchDefaults",
  () => ({
    readDefaults: async (input: { itemOnboardingId: string }) => {
      reads.push(input.itemOnboardingId);
      const defaults = emptyDefaults();
      defaults.values.name = "Corralejo Reposado";
      return {
        defaults,
        itemOnboardingId: input.itemOnboardingId,
        itemType: "SPIRIT",
        confidence: 1,
        labelSent: true,
      };
    },
  }),
);
mock.module("@/components/common/OnboardingWizard/catalog-match", () => ({
  ...catalogMatch,
  findCatalogMatch: () => ({
    item: { itemId: "item-1", name: "Corralejo Reposado" },
    type: "SPIRIT",
    source: "search",
    exact: true,
  }),
}));
const { captureDepsFor } = await import("./capture-deps");

test("Try again after a lost answer adds the same bottle, with no second upload or read", async () => {
  const added: string[] = [];
  let down = true;
  const client = {
    query: () => ({
      toPromise: async () => ({
        data: { itemSearch: { __typename: "ItemSearchConnection", edges: [] } },
      }),
    }),
    mutation: (
      _: unknown,
      variables: { input?: { cellarItemId?: string } },
    ) => ({
      toPromise: async () => {
        const id = variables.input?.cellarItemId;
        if (id === undefined) return {};
        added.push(id);
        return down
          ? {}
          : { data: { addItemToCellar: { __typename: "CellarItem", id } } };
      },
    }),
  } as unknown as Client;
  const { capture } = captureDepsFor(client, "SPIRIT", async () => null);
  const file = new File(["x"], "label.heic", { type: "image/heic" });
  const at = { cellarId: "c1", rowId: "r1" };

  expect(await capture(file, at)).toMatchObject({
    kind: "stop",
    title: "The connection dropped",
  });
  down = false;
  expect(await capture(file, at)).toMatchObject({
    kind: "added",
    onboardingId: reads[0],
    cellarItemId: added[0],
  });
  // Once and its retry, then the resend: one bottle throughout.
  expect(added).toHaveLength(3);
  expect(new Set(added).size).toBe(1);
  expect(uploads).toEqual(["label.heic"]);
  expect(reads).toHaveLength(1);
});
