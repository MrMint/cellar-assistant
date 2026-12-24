/**
 * Home's writes, in a DOM (fix-b12): the To finish row stands alone where
 * the friend request's Accept was (L50). Drink soon and its one-tap Open left
 * Home (F-34). urql, the router, the toasts and the cues are stood in for.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

type Toast = {
  message: string;
  options: {
    undo?: () => void | Promise<void>;
    onAutoClose?: () => void;
    onClose?: () => void;
    tone?: string;
  };
};

const calls: { name: string; variables: unknown }[] = [];
const toasts: Toast[] = [];
const cues: string[] = [];
/** Each operation's answer; a pending promise holds the request open. */
const answers: Record<string, () => Promise<unknown>> = {};

type Line = {
  status: string;
  bottlesDone: number;
  bottlesTotal: number;
  action?: string;
};
let line: Line | null = null;
/** One stopped behind the last. */
let behind: Line | null = null;
const full = (of: Line | null) =>
  of && { action: "IMPORT", bottlesFailed: 0, bottlesSkipped: 0, ...of };
const asked: unknown[] = [];
mock.module("@/components/batch/useLastBatch", () => ({
  useLastBatch: (options: unknown) => {
    asked.push(options);
    return { batch: full(line) };
  },
  useStoppedBatch: ({ start }: { start: unknown }) => ({
    batch: start ?? full(behind),
  }),
}));
mock.module("urql", () => ({
  useMutation: (document: {
    definitions?: { kind?: string; name?: { value?: string } }[];
  }) => {
    const name =
      document.definitions?.find(
        (definition) => definition.kind === "OperationDefinition",
      )?.name?.value ?? "";
    return [
      { fetching: false },
      async (variables: unknown) => {
        calls.push({ name, variables });
        return (await answers[name]?.()) ?? { data: undefined };
      },
    ];
  },
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    refresh: () => {},
    back: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("next/image", () => ({
  default: () => null,
}));
mock.module("@/components/app/notify", () => ({
  notify: (message: string, options: Toast["options"] = {}) => {
    toasts.push({ message, options });
    return message;
  },
  dismissNotification: () => {},
  pauseToasts: () => () => {},
  UNDO_TOAST_MS: 5000,
}));
const realFeedback = await import("@/lib/feedback");
mock.module("@/lib/feedback", () => ({
  ...realFeedback,
  feedback: (name: string) => {
    cues.push(name);
  },
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { HomeInbox } = await import("./HomeInbox");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  calls.length = 0;
  asked.length = 0;
  line = null;
  behind = null;
  toasts.length = 0;
  cues.length = 0;
  for (const key of Object.keys(answers)) delete answers[key];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = async (ms = 20) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};

const render = async (node: React.ReactNode) => {
  await act(async () => root.render(node));
  await settle(10);
};

describe("HomeInbox: one To finish row, no friend request (HOM-5, HOM-6, L50)", () => {
  test("the row links to /to-finish with the server's count, and nothing else", async () => {
    await render(<HomeInbox initialJobs={[]} toFinish={4} />);
    const links = [...container.querySelectorAll("a")];
    assert.deepEqual(
      links.map((link) => [link.textContent, link.getAttribute("href")]),
      [["4 to finish", "/to-finish"]],
    );
    // The AI tray and the friend request's Accept are gone from Home.
    assert.equal(container.querySelectorAll("button").length, 0);
    assert.doesNotMatch(container.textContent ?? "", /Waiting on you|friends/);
  });

  test("nothing waits: no row at all", async () => {
    await render(<HomeInbox initialJobs={[]} toFinish={0} />);
    assert.equal(container.querySelectorAll("a").length, 0);
  });
});

describe("HomeInbox passes the row its breakdown (H5-100, H5-95, FR-7)", () => {
  type Job = Parameters<typeof HomeInbox>[0]["initialJobs"][number];
  const labelRead = (id: string, status: Job["status"] = "RUNNING"): Job => ({
    __typename: "AiJob",
    id: `LABEL_READ:${id}`,
    kind: "LABEL_READ",
    status,
    subjectId: id,
    itemType: "WINE",
    placeId: null,
    placeName: null,
    count: null,
    tierListName: null,
    recipeId: null,
    recipeName: null,
    startedAt: "2026-10-09T12:00:00.000Z",
    finishedAt: null,
    failureCode: null,
    failureReason: null,
    retryAt: null,
  });
  const row = () => container.querySelector('a[data-slot="to-finish-row"]');
  const sub = () =>
    container.querySelector('[data-slot="to-finish-sub"]')?.textContent;
  const setOnline = (online: boolean) =>
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => online,
    });
  afterEach(() => setOnline(true));

  test("Landing `home`: one label reading and the menu matches", async () => {
    await render(
      <HomeInbox
        initialJobs={[labelRead("d1"), labelRead("d0", "READY")]}
        toFinish={4}
        menuMatches={2}
      />,
    );
    assert.equal(row()?.getAttribute("data-state"), "idle");
    assert.equal(sub(), "Reading 1 label · 2 menu matches");
    assert.equal(
      row()?.getAttribute("aria-label"),
      "4 to finish Reading 1 label · 2 menu matches",
    );
  });

  test("Finish-many `back`: drinks going in together say how far", async () => {
    line = { status: "RUNNING", bottlesDone: 311, bottlesTotal: 402 };
    await render(<HomeInbox initialJobs={[]} toFinish={200} menuMatches={2} />);
    assert.equal(sub(), "Adding 311 of 402 bottles");
    assert.equal(
      row()?.getAttribute("aria-label"),
      "200 to finish Adding 311 of 402 bottles",
    );
    assert.deepEqual(asked[0], { actions: ["CONFIRM_DRAFTS", "IMPORT"] });
  });

  test("the last of them going in still has a row", async () => {
    line = { status: "RUNNING", bottlesDone: 311, bottlesTotal: 402 };
    await render(<HomeInbox initialJobs={[]} toFinish={0} />);
    assert.equal(row()?.textContent, "Adding 311 of 402 bottles");
  });

  test("a batch that is over, stopped or being undone isn't adding", async () => {
    for (const status of ["COMPLETED", "STOPPED", "FAILED", "UNDOING"]) {
      line = { status, bottlesDone: 311, bottlesTotal: 402 };
      await render(<HomeInbox initialJobs={[]} toFinish={4} key={status} />);
      assert.equal(row()?.textContent, "4 to finish", status);
    }
  });

  test("R-448 (LB32): a stopped import has the row when nothing else waits", async () => {
    line = { status: "STOPPED", bottlesDone: 10, bottlesTotal: 60 };
    await render(<HomeInbox initialJobs={[]} toFinish={0} />);
    assert.equal(row()?.textContent, "50 bottles not added");
    assert.equal(row()?.getAttribute("href"), "/to-finish");
    assert.equal(row()?.querySelector('[role="status"]') === null, true);
  });

  test("R-448: so has one behind a newer batch; an Add with no draft left has none", async () => {
    line = {
      status: "STOPPED",
      bottlesDone: 1,
      bottlesTotal: 4,
      action: "CONFIRM_DRAFTS",
    };
    await render(<HomeInbox initialJobs={[]} toFinish={0} key="add" />);
    assert.equal(row() === null, true);
    line = { status: "COMPLETED", bottlesDone: 4, bottlesTotal: 4 };
    behind = { status: "STOPPED", bottlesDone: 59, bottlesTotal: 60 };
    await render(<HomeInbox initialJobs={[]} toFinish={0} key="behind" />);
    assert.equal(row()?.textContent, "1 bottle not added");
  });

  test("HOM-12 `ai-busy`: a burst of reads spins and says who needs you", async () => {
    await render(
      <HomeInbox
        initialJobs={[labelRead("d1"), labelRead("d2")]}
        toFinish={4}
        menuMatches={1}
      />,
    );
    assert.equal(row()?.getAttribute("data-state"), "reading");
    assert.equal(sub(), "Reading 2 now · 2 need you");
  });

  test("FI1-8 `offline-top`: the row waits for a connection", async () => {
    setOnline(false);
    await render(
      <HomeInbox
        initialJobs={[labelRead("d1")]}
        toFinish={3}
        menuMatches={1}
      />,
    );
    assert.equal(row()?.getAttribute("data-state"), "offline");
    assert.equal(sub(), "Waits for a connection");
  });
});
