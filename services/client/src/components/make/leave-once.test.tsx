/**
 * LB49 (R-559): an edit page is left once. Next only hides a left page, so its
 * save still answers, and that must not go back again.
 */
import { expect, mock, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/beers/b1/edit" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const calls: string[] = [];
mock.module("@/lib/cache/invalidate-pages", () => ({
  invalidatePages: async () => {
    calls.push("refresh");
  },
}));
const { act, Activity } = await import("react");
const { createRoot } = await import("react-dom/client");
const { recordNavigation } = await import("@/components/app/nav-history");
const { useLeaveOnce } = await import("./leave");

const navigate = {
  push: () => calls.push("push"),
  replace: (href: string) => calls.push(`replace ${href}`),
  back: () => calls.push("back"),
} as unknown as Parameters<typeof useLeaveOnce>[0];

let page: ReturnType<typeof useLeaveOnce>;
function Page() {
  page = useLeaveOnce(navigate);
  return null;
}
const opened = async () => {
  calls.length = 0;
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/beers/b1/edit");
  for (const path of ["/", "/beers/b1", "/beers/b1/edit"])
    recordNavigation(path);
  const root = createRoot(document.createElement("div"));
  const show = (mode: "visible" | "hidden") =>
    act(async () =>
      root.render(
        <Activity mode={mode}>
          <Page />
        </Activity>,
      ),
    );
  await show("visible");
  return { show, end: () => act(async () => root.unmount()) };
};
const soon = () => new Promise((resolve) => setTimeout(resolve, 5));
const popTo = async (path: string) => {
  window.history.replaceState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  await soon();
};

test("still on it when the save answers, it goes back, once", async () => {
  const { end } = await opened();
  const saved = page.begin();
  saved("/beers/b1");
  page.leave("/beers/b1");
  expect(calls).toEqual(["back"]);
  await popTo("/beers/b1");
  expect(calls).toEqual(["back", "refresh"]);
  await end();
});

test("Back meanwhile is the leave: hidden, the save only refreshes", async () => {
  const { show, end } = await opened();
  const saved = page.begin();
  await popTo("/beers/b1");
  await show("hidden");
  saved("/beers/b1");
  expect(calls).toEqual(["refresh"]);
  await end();
});

test("so it is before the page behind has drawn", async () => {
  const { end } = await opened();
  const saved = page.begin();
  await popTo("/beers/b1");
  saved("/beers/b1");
  expect(calls).toEqual(["refresh"]);
  await end();
});

test("so is its own Close, and the refresh waits for the page behind", async () => {
  const { end } = await opened();
  const saved = page.begin();
  page.leave("/beers/b1");
  page.leave("/beers/b1");
  saved("/beers/b1");
  expect(calls).toEqual(["back"]);
  await popTo("/beers/b1");
  expect(calls).toEqual(["back", "refresh"]);
  await end();
});

test("left and opened again, the old save doesn't close it", async () => {
  const { show, end } = await opened();
  const saved = page.begin();
  await show("hidden");
  await show("visible");
  saved("/beers/b1");
  expect(calls).not.toContain("back");
  // This visit's own save does.
  page.begin()("/beers/b1");
  expect(calls).toContain("back");
  await end();
});

test("Back that only closed a sheet on it leaves it open to be left", async () => {
  const { end } = await opened();
  page.leave("/beers/b1");
  await popTo("/beers/b1/edit");
  page.leave("/beers/b1");
  expect(calls.filter((call) => call === "back").length).toBe(2);
  await end();
});
