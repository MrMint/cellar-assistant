/**
 * X01: every landing goes to `/`, and the submit spinner persists until the
 * navigation is under way — no frame where a successful sign-in shows an idle
 * "Sign in" button again.
 *
 * Driven through happy-dom with the page's `location` stood in for: the form's
 * busy flag is recorded on every render, together with whether the page
 * has been asked to leave yet.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/sign-in" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const replaced: string[] = [];
let routed = 0;
const viaRouter = () => {
  routed += 1;
};
const router = {
  push: viaRouter,
  replace: viaRouter,
  refresh: viaRouter,
  back: () => {},
  forward: () => {},
  prefetch: () => {},
};
mock.module("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/sign-in",
  useSearchParams: () => new URLSearchParams(),
}));
window.location.replace = (href: string | URL) => {
  replaced.push(String(href));
};

// `useAuthAction` re-reads the session after a success; answer "signed in".
globalThis.fetch = (async () =>
  new Response(JSON.stringify(null), {
    status: 200,
    headers: { "content-type": "application/json" },
  })) as unknown as typeof fetch;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { useAuthAction } = await import("@/lib/api/auth-client");
const { useLanding } = await import("./useLanding");
const { HOME_PATH } = await import("@/utilities/sanitize-return-to");

type Frame = { busy: boolean; left: boolean };

function Form({
  action,
  destination,
  frames,
  expose,
}: {
  action: () => Promise<{ data: unknown; error: { message: string } | null }>;
  destination: string;
  frames: Frame[];
  expose: (submit: () => Promise<boolean>) => void;
}) {
  const { run, pending } = useAuthAction(action);
  const { land, landing } = useLanding(destination);
  frames.push({ busy: pending || landing, left: replaced.length > 0 });
  expose(() => run(undefined, land));
  return null;
}

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  replaced.length = 0;
  routed = 0;
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const mount = async (
  action: () => Promise<{ data: unknown; error: { message: string } | null }>,
  destination = HOME_PATH,
) => {
  const frames: Frame[] = [];
  let submit: () => Promise<boolean> = async () => false;
  await act(async () =>
    root.render(
      <Form
        action={action}
        destination={destination}
        frames={frames}
        expose={(fn) => {
          submit = fn;
        }}
      />,
    ),
  );
  return { frames, submit: () => submit() };
};

describe("landing (X01)", () => {
  test("a sign-in with nowhere else to go lands on Home, /", () => {
    assert.equal(HOME_PATH, "/");
  });

  test("busy from the tap until the page is asked to leave — never idle between", async () => {
    let resolve: (value: { data: unknown; error: null }) => void = () => {};
    const { frames, submit } = await mount(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    let ok: Promise<boolean> = Promise.resolve(false);
    await act(async () => {
      ok = submit();
    });
    await act(async () => {
      resolve({ data: {}, error: null });
      await ok;
    });

    assert.equal(await ok, true);
    assert.deepEqual(replaced, ["/"]);
    const firstBusy = frames.findIndex((frame) => frame.busy);
    assert.ok(firstBusy > 0, "the form went busy on submit");
    const idleBeforeLeaving = frames
      .slice(firstBusy)
      .filter((frame) => !frame.busy && !frame.left);
    assert.deepEqual(
      idleBeforeLeaving,
      [],
      "a frame showed an idle button after a successful sign-in",
    );
  });

  test("a returnTo is where it lands instead", async () => {
    const { submit } = await mount(
      async () => ({ data: {}, error: null }),
      "/cellars/abc/items",
    );
    await act(async () => {
      await submit();
    });
    assert.deepEqual(replaced, ["/cellars/abc/items"]);
  });

  test("R-267: it is a page load, never the router, which remembers being sent here", async () => {
    const { frames, submit } = await mount(
      async () => ({ data: {}, error: null }),
      "/tier-lists",
    );
    await act(async () => {
      await submit();
    });
    assert.deepEqual(replaced, ["/tier-lists"]);
    assert.equal(routed, 0);
    assert.equal(frames.at(-1)?.busy, true, "busy until the page is gone");
  });

  test("a refused sign-in goes idle again and goes nowhere", async () => {
    const { frames, submit } = await mount(async () => ({
      data: null,
      error: { message: "Invalid email or password" },
    }));
    let ok = true;
    await act(async () => {
      ok = await submit();
    });
    assert.equal(ok, false);
    assert.deepEqual(replaced, []);
    assert.equal(frames.at(-1)?.busy, false);
  });

  /** The tab's history, the last entry current, and where Back was sent. */
  const withHistory = async (
    entries: { url: string; sameDocument?: boolean }[],
    destination: string,
  ) => {
    const list = entries.map((entry, index) => ({
      sameDocument: false,
      ...entry,
      url: `http://localhost${entry.url}`,
      index,
    }));
    const went: (number | undefined)[] = [];
    const { go } = window.history;
    Object.assign(window, {
      navigation: { entries: () => list, currentEntry: list.at(-1) },
    });
    window.history.go = (by) => {
      went.push(by);
    };
    try {
      const { submit } = await mount(
        async () => ({ data: {}, error: null }),
        destination,
      );
      await act(submit);
    } finally {
      window.history.go = go;
      Reflect.deleteProperty(window, "navigation");
    }
    return went;
  };

  test("XB-2: the page already behind this one is stepped back to, not added again", async () => {
    const signIn = { url: "/sign-in?returnTo=%2Fcellars" };
    assert.deepEqual(
      await withHistory(
        [{ url: "/" }, { url: "/cellars" }, signIn],
        "/cellars",
      ),
      [-1],
    );
    assert.deepEqual(replaced, []);
    // Through sign-up too.
    assert.deepEqual(
      await withHistory(
        [{ url: "/cellars" }, signIn, { url: "/sign-up" }],
        "/cellars",
      ),
      [-2],
    );
    assert.deepEqual(replaced, []);
  });

  test("XB-2: with a pane open there, it goes back to the page and not the pane's copy", async () => {
    assert.deepEqual(
      await withHistory(
        [
          { url: "/" },
          { url: "/cellars" },
          { url: "/cellars" },
          { url: "/sign-in" },
        ],
        "/cellars",
      ),
      [-2],
    );
  });

  test("XB-2: another page behind it is left there", async () => {
    assert.deepEqual(
      await withHistory([{ url: "/" }, { url: "/sign-in" }], "/cellars"),
      [],
    );
    assert.deepEqual(replaced, ["/cellars"]);
  });

  test("XB-2: one this document drew is loaded anew once there", async () => {
    assert.deepEqual(
      await withHistory(
        [{ url: "/cellars", sameDocument: true }, { url: "/sign-in" }],
        "/cellars",
      ),
      [-1],
    );
    assert.deepEqual(replaced, []);
    window.dispatchEvent(new Event("popstate"));
    assert.deepEqual(replaced, ["/cellars"]);
  });
});
