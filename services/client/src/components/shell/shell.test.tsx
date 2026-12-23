/**
 * The shell's not-found, error and offline states: the copy decisions
 * (`shell-copy.ts`) and that the markup actually carries them.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars" });

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { renderToStaticMarkup } = await import("react-dom/server");
const { stripStyleBlocks } = await import("@/test-support/markup");
const { BoundaryError } = await import("./BoundaryError");
const { NotFoundMessage } = await import("./NotFoundMessage");
const { LoadingShell } = await import("@/components/app/LoadingShell");
const { OfflineStrip } = await import("@/components/app/overlays/OfflineStrip");
const { describeLoadFailure, LoadError, LoadErrorRow, StalledLoad } =
  await import("./ShellMessage");
const { describeBoundaryError, errorReference, NOT_FOUND_COPY } =
  await import("./shell-copy");

const render = (node: React.ReactNode) =>
  stripStyleBlocks(renderToStaticMarkup(node)).replaceAll("&#x27;", "'");

describe("NOT_FOUND_COPY (D24)", () => {
  test("one message that never says which of missing or private it is", () => {
    // CROSS-LOT: one wording for gone and private alike.
    assert.equal(NOT_FOUND_COPY.title, "Can't open this page");
    assert.equal(
      NOT_FOUND_COPY.body,
      "It's gone, or it isn't shared with you.",
    );
    const text = `${NOT_FOUND_COPY.title} ${NOT_FOUND_COPY.body}`;
    // Words that would confirm a private row exists.
    assert.doesNotMatch(text, /\bprivate\b|\bpermission\b|\bforbidden\b|404/i);
  });
});

describe("NotFoundMessage", () => {
  test("in the shell: the D24 copy and a way home", () => {
    const html = render(<NotFoundMessage />);
    assert.ok(html.includes(NOT_FOUND_COPY.title), html);
    assert.match(html, /<h1[^>]*>Can't open this page</);
    assert.ok(html.includes('href="/"'));
    assert.ok(html.includes("Go home"));
  });

  test("signed out: the same copy, and sign-in rather than a home that bounces", () => {
    const html = render(<NotFoundMessage signedIn={false} />);
    assert.ok(html.includes(NOT_FOUND_COPY.title));
    assert.ok(html.includes('href="/sign-in"'));
    assert.ok(!html.includes('href="/"'));
  });
});

describe("describeBoundaryError", () => {
  test("online, the failure is ours and a retry is offered", () => {
    const copy = describeBoundaryError({ online: true });
    // combined-error-01: what happened and the one way out, no apology.
    assert.equal(copy.title, "Couldn't load this page");
    assert.doesNotMatch(`${copy.title} ${copy.body}`, /sorry|wrong|our side/i);
  });

  test("offline, it says so — the one cause the viewer can fix", () => {
    const copy = describeBoundaryError({ online: false });
    assert.equal(copy.title, "You're offline");
    assert.equal(copy.body, "It opens by itself when you're back");
  });
});

describe("errorReference", () => {
  test("shows a server error's digest, so a report matches the log", () => {
    assert.equal(errorReference("12345"), "Reference: 12345");
  });
  test("nothing for a client error, which has no digest", () => {
    assert.equal(errorReference(undefined), null);
    assert.equal(errorReference(""), null);
  });
});

describe("BoundaryError", () => {
  test("first paint assumes online, so server and client agree", () => {
    const error = Object.assign(new Error("secret internals"), {
      digest: "abc123",
    });
    const html = render(<BoundaryError error={error} retry={() => {}} />);
    assert.ok(html.includes("Couldn't load this page"));
    assert.ok(html.includes("Try again"));
    // An installed PWA has no browser chrome: a way home (touch audit 9).
    assert.match(html, /<a href="\/"[^>]*>Go home<\/a>/);
    assert.ok(html.includes("Reference: abc123"));
    // Never the error's own message.
    assert.ok(!html.includes("secret internals"));
  });
});

/** Render into a live DOM (effects run), and a way to tear it down. */
async function mount(node: React.ReactNode) {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(node));
  return {
    host,
    unmount: async () => {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

/** Set what `navigator.onLine` says, and tell the listeners. */
function setOnline(online: boolean): void {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => online,
  });
  window.dispatchEvent(new Event(online ? "online" : "offline"));
}

describe("describeLoadFailure (MC-error)", () => {
  test("says what failed in the viewer's words, and offline when that is why", () => {
    assert.deepEqual(describeLoadFailure({ what: "places", offline: false }), {
      title: "Couldn't load places",
      body: "",
    });
    assert.deepEqual(describeLoadFailure({ what: "places", offline: true }), {
      title: "Couldn't load places",
      body: "You're offline",
    });
  });
});

describe("LoadError / LoadErrorRow (MC-error)", () => {
  test("the frame is an alert with the title, the reason and Try again", () => {
    const html = render(
      <LoadError what="this place" offline onRetry={() => {}} />,
    );
    assert.match(html, /role="alert"/);
    assert.ok(html.includes("Couldn't load this place"), html);
    assert.ok(html.includes("You're offline"));
    assert.match(html, /<button[^>]*>.*Try again/);
    // Never a transport's words.
    assert.doesNotMatch(html, /Network|Failed to fetch/);
  });

  test("online, no reason line: it says what failed and the way out", () => {
    const html = render(
      <LoadError what="places" offline={false} onRetry={() => {}} />,
    );
    assert.ok(html.includes("Couldn't load places"));
    assert.ok(!html.includes("You're offline"));
  });

  test("the row is one alert line with a quiet Try again", () => {
    const html = render(
      <LoadErrorRow what="places" offline onRetry={() => {}} />,
    );
    assert.match(html, /role="alert"[^>]*data-slot="load-error-row"/);
    assert.ok(html.includes("Couldn't load places"));
    assert.ok(html.includes("Try again"));
  });

  test("Try again runs the retry in place", async () => {
    let retried = 0;
    const { host, unmount } = await mount(
      <LoadError
        what="places"
        offline={false}
        onRetry={() => (retried += 1)}
      />,
    );
    const button = host.querySelector("button");
    assert.ok(button);
    await act(async () => button.click());
    assert.equal(retried, 1);
    await unmount();
  });
});

describe("StalledLoad (STATES-9)", () => {
  test("nothing on the server: a load that answers in time never shows a failure", () => {
    const html = render(<StalledLoad what="cellars" afterMs={10} />);
    assert.equal(html, "");
  });

  test("online, the wait ends in the frame; Try again waits again", async () => {
    setOnline(true);
    const { host, unmount } = await mount(
      <StalledLoad what="your cellars" afterMs={30} />,
    );
    assert.equal(host.textContent, "", "nothing while it may still answer");
    await wait(60);
    assert.ok(host.textContent?.includes("Couldn't load your cellars"));
    assert.ok(!host.textContent?.includes("You're offline"));
    const button = host.querySelector("button");
    assert.ok(button);
    await act(async () => button.click());
    assert.equal(host.textContent, "", "the retry begins the wait again");
    await wait(60);
    assert.ok(host.textContent?.includes("Couldn't load your cellars"));
    await unmount();
  });

  test("offline, a loading shell says so at once instead of waiting", async () => {
    setOnline(false);
    try {
      const { host, unmount } = await mount(
        <LoadingShell label="cellars">
          <h1>Cellars</h1>
          <div data-slot="shell-blocks" />
        </LoadingShell>,
      );
      const frame = host.querySelector("[data-load-stalled]");
      assert.ok(frame, "the shell's wait is bounded");
      assert.ok(frame.textContent?.includes("Couldn't load cellars"));
      assert.ok(frame.textContent?.includes("You're offline"));
      // The chrome stays; the frame hides the placeholders (CSS :has).
      assert.ok(host.textContent?.includes("Cellars"));
      await unmount();
    } finally {
      setOnline(true);
    }
  });
});

describe("outlines and placement (H5-96, H5-108)", () => {
  test("Go home is an outlined control, not bare teal text (F-25/W1-13)", () => {
    const html = render(
      <BoundaryError error={new Error("x")} retry={() => {}} />,
    );
    const home = /<a href="\/"[^>]*class="([^"]*)"/.exec(html);
    assert.ok(home, "no Go home link");
    assert.match(home[1] ?? "", /\bborder\b/);
    assert.match(home[1] ?? "", /\bborder-edge-2\b/);
  });

  test("a placed strip marks itself so the shell's strip steps aside (FI1-8)", () => {
    const placed = render(<OfflineStrip placed />);
    assert.match(placed, /data-offline-slot=""/);
    assert.doesNotMatch(render(<OfflineStrip />), /data-offline-slot/);
  });
});

describe("one offline signal (STATES-1)", () => {
  test("R-506: the shell's strip ends 16 clear, what a sticky bar pulls up by", async () => {
    const { MotionGlobalConfig } = await import("motion/react");
    MotionGlobalConfig.skipAnimations = true;
    setOnline(false);
    try {
      for (const [strip, gap] of [
        [<OfflineStrip key="shell" />, "mb-4"],
        [<OfflineStrip key="placed" placed />, "mb-3"],
      ] as const) {
        const { host, unmount } = await mount(strip);
        const drawn = host.querySelector('[data-slot="offline-strip"]');
        assert.ok(drawn?.classList.contains(gap), drawn?.className);
        await unmount();
      }
    } finally {
      setOnline(true);
      MotionGlobalConfig.skipAnimations = false;
    }
  });

  test("offline, the strip and a failed load say the same thing", async () => {
    // happy-dom's Web Animations reject on cancel; the strip's motion is
    // beside the point here.
    const { MotionGlobalConfig } = await import("motion/react");
    MotionGlobalConfig.skipAnimations = true;
    setOnline(false);
    try {
      const { host, unmount } = await mount(
        <>
          <OfflineStrip />
          <LoadError what="your lists" onRetry={() => {}} />
        </>,
      );
      assert.ok(host.querySelector('[data-slot="offline-strip"]'));
      assert.ok(
        host.textContent?.includes("Offline. You can look, but not save."),
      );
      assert.ok(host.textContent?.includes("You're offline"));
      await unmount();
    } finally {
      setOnline(true);
    }
  });
});

describe("BoundaryError offline (STATES-1)", () => {
  test("it opens by itself when the connection comes back, as it says", async () => {
    setOnline(false);
    let retried = 0;
    const { host, unmount } = await mount(
      <BoundaryError error={new Error("x")} retry={() => (retried += 1)} />,
    );
    assert.ok(host.textContent?.includes("You're offline"));
    await act(async () => setOnline(true));
    assert.equal(retried, 1);
    await unmount();
  });
});
