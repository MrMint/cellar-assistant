/**
 * R-525, R-526: a saved edit form goes back to the page behind it, and only
 * then asks for it afresh: a Server Action in flight cancels a `back()`.
 */
import { expect, mock, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/tier-lists/l1/edit" });

const calls: string[] = [];
mock.module("@/lib/cache/invalidate-pages", () => ({
  invalidatePages: async () => {
    calls.push("refresh");
  },
}));
const { leaveSaved } = await import("./leave");

const navigate = {
  push: () => calls.push("push"),
  replace: (href: string) => calls.push(`replace ${href}`),
  back: () => calls.push("back"),
} as unknown as Parameters<typeof leaveSaved>[0];
const soon = () => new Promise((resolve) => setTimeout(resolve, 5));

test("goes back, then refreshes once the page behind is on screen", async () => {
  calls.length = 0;
  leaveSaved(navigate, "/tier-lists/l1", true);
  await soon();
  expect(calls).toEqual(["back"]);
  window.dispatchEvent(new PopStateEvent("popstate"));
  await soon();
  window.dispatchEvent(new PopStateEvent("popstate"));
  await soon();
  expect(calls).toEqual(["back", "refresh"]);
});

test("opened directly, it takes the form's place with the parent", async () => {
  calls.length = 0;
  leaveSaved(navigate, "/tier-lists/l1", false);
  await soon();
  expect(calls).toEqual(["replace /tier-lists/l1", "refresh"]);
});
