/** R-565 (LB50): the page goes while photos of a desktop run are being read. */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import { type DocumentNode, getOperationAST } from "graphql";
import type { Client } from "urql";
import * as catalogMatch from "@/components/common/OnboardingWizard/catalog-match";
import {
  KeepReadMutation,
  SaveDraftMutation,
} from "@/components/common/OnboardingWizard/queries";
import { DiscardNeedsDetailsDraftMutation } from "@/components/drafts/queries";
import * as files from "@/lib/api/files";
import type { CaptureDeps } from "./captures";
import { createCaptureQueue } from "./captures";
import { endCaptures, startCaptures } from "./registry";

mock.module("@/lib/api/files", () => ({
  ...files,
  uploadFile: async (_: unknown, file: File) => file.name,
}));
let known = false;
mock.module("@/components/common/OnboardingWizard/catalog-match", () => ({
  ...catalogMatch,
  findCatalogMatch: () =>
    known
      ? {
          item: { itemId: "item-1", name: "Corralejo Reposado" },
          type: "SPIRIT",
          source: "search",
          exact: true,
        }
      : null,
}));
const { captureDepsFor } = await import("./capture-deps");

const page = globalThis as { document?: unknown; window?: unknown };
const before = { document: page.document, window: page.window };
beforeEach(() => {
  page.document = Object.assign(new EventTarget(), {
    visibilityState: "visible",
  });
  page.window = new EventTarget();
});
afterEach(() => {
  page.document = before.document;
  page.window = before.window;
});

type Sent = {
  onboardingId?: string;
  save?: { onboardingId: string };
  input?: { onboardingId?: string; cellarItemId?: string };
};
type Going = { at: string; how: "closed" | "broken off"; landed: boolean };

/** Drafts and bottles as the server holds them; it does what it is asked in turn. */
const server = (going: Going) => {
  const drafts = new Map<string, string>();
  const bottles = new Set<string>();
  let gone = false;
  const start = (id: string) => {
    if (!drafts.has(id)) drafts.set(id, "COMPLETED");
    return {
      startItemOnboarding: {
        __typename: "ItemOnboarding",
        id,
        itemType: "SPIRIT",
        detectedItemType: "SPIRIT",
        status: drafts.get(id),
        defaults: { name: "Corralejo Reposado" },
        confidence: 1,
      },
    };
  };
  /** `#keepRead`. */
  const keep = (id: string) => {
    if (drafts.get(id) !== "MATCHED") {
      const filed = bottles.has(draftBottleId(id, 0));
      drafts.set(id, filed ? "MATCHED" : "NEEDS_DETAILS");
    }
    return {
      saveDraft: { __typename: "ItemOnboarding", id, status: drafts.get(id) },
    };
  };
  const add = (id: string) => {
    bottles.add(id);
    return { addItemToCellar: { __typename: "CellarItem", id } };
  };
  const close = (id: string) => {
    drafts.set(id, "MATCHED");
    return { closeItemOnboarding: { __typename: "ItemOnboarding", id } };
  };
  const answer = (name: string, sent: Sent): object => {
    const id =
      sent.onboardingId ??
      sent.save?.onboardingId ??
      sent.input?.onboardingId ??
      "";
    const bottle = sent.input?.cellarItemId ?? "";
    switch (name) {
      case "OnboardingStart":
        return start(id);
      case "KeepRead":
        return { ...start(id), ...keep(id) };
      case "AddItemToCellarFromItem":
        return add(bottle);
      case "SettleBottle":
        return { ...add(bottle), ...keep(id) };
      case "SaveOnboardingDraft":
        return keep(id);
      case "CloseItemOnboarding":
        return close(id);
      default:
        return {
          itemSearch: { __typename: "ItemSearchConnection", edges: [] },
        };
    }
  };
  const go = () => {
    gone = true;
    (page.window as EventTarget).dispatchEvent(new Event("pagehide"));
  };
  const send = async (
    document: DocumentNode,
    sent: Sent,
    context?: { fetchOptions?: { keepalive?: boolean } },
  ) => {
    const name = getOperationAST(document)?.name?.value ?? "";
    if (context?.fetchOptions?.keepalive === true) {
      return { data: answer(name, sent) };
    }
    // A page that went sends nothing more of its own.
    if (gone) return await new Promise<never>(() => {});
    await new Promise((resolve) => setTimeout(resolve));
    if (name !== going.at) return { data: answer(name, sent) };
    if (going.landed) answer(name, sent);
    if (going.how === "closed") {
      if (!gone) go();
      return await new Promise<never>(() => {});
    }
    // To another address: the request is broken off before the page says so.
    setTimeout(() => gone || go(), 20);
    return { error: { networkError: new Error("aborted") } };
  };
  const run = (...args: Parameters<typeof send>) => {
    const result = send(...args);
    return Object.assign(result, { toPromise: () => result });
  };
  return {
    client: { query: run, mutation: run } as unknown as Client,
    drafts,
    bottles,
    isGone: () => gone,
  };
};

const depsOf = (client: Client): CaptureDeps =>
  captureDepsFor(client, "SPIRIT", async () => null, {
    save: (variables, context) =>
      client.mutation(SaveDraftMutation, variables, context).toPromise(),
    keep: (variables, context) =>
      client.mutation(KeepReadMutation, variables, context).toPromise(),
    drop: (variables, context) =>
      client
        .mutation(DiscardNeedsDetailsDraftMutation, variables, context)
        .toPromise(),
  });

const photos = (count: number) =>
  Array.from(
    { length: count },
    (_, n) => new File(["x"], `${n}.heic`, { type: "image/heic" }),
  );

describe("R-565: closed, or gone to another address, each photo is one draft or one bottle", () => {
  const steps = [
    ["OnboardingStart", false],
    ["OnboardingCatalogMatches", false],
    ["SaveOnboardingDraft", false],
    ["OnboardingStart", true],
    ["OnboardingCatalogMatches", true],
    ["AddItemToCellarFromItem", true],
    ["CloseItemOnboarding", true],
  ] as const;
  for (const [at, sure] of steps) {
    for (const how of ["closed", "broken off"] as const) {
      for (const landed of [true, false]) {
        for (const count of [1, 2]) {
          test(`${count}, ${sure ? "sure" : "new"}, ${how} during ${at}${landed ? ", which landed" : ""}`, async () => {
            known = sure;
            const { client, drafts, bottles, isGone } = server({
              at,
              how,
              landed,
            });
            const queue = createCaptureQueue("c1", depsOf(client));
            queue.add(photos(count));
            await new Promise((resolve) => setTimeout(resolve, 80));
            expect(isGone()).toBe(true);
            const waiting = [...drafts].filter(
              ([, status]) => status === "NEEDS_DETAILS",
            );
            expect(waiting.length + bottles.size).toBe(count);
            expect(drafts.size).toBe(count);
            // None is left where To finish doesn't list it.
            expect([...drafts.values()]).not.toContain("COMPLETED");
            for (const [id] of waiting) {
              expect(bottles.has(draftBottleId(id, 0))).toBe(false);
            }
          });
        }
      }
    }
  }
});

test("a photo still only here is asked about before the page goes", async () => {
  const asks = () => {
    const event = new Event("beforeunload", { cancelable: true });
    (page.window as EventTarget).dispatchEvent(event);
    return event.defaultPrevented;
  };
  let sent = () => {};
  const run = startCaptures(photos(1), "c1", {
    capture: (_, { onSent }) => {
      sent = () => onSent?.();
      return new Promise(() => {});
    },
    undo: async () => {},
  });
  expect(asks()).toBe(true);
  sent();
  // The server has it now, and keeps it.
  expect(asks()).toBe(false);
  endCaptures(run);
});
