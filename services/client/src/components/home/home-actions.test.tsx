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
