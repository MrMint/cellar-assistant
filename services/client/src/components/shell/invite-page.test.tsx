/**
 * R-18: the invite page tells its shell who is signed in, so "Add your name"
 * is there for someone whose name is still a code (START-9). The page and the
 * viewer provider are the real ones; only the reads are stand-ins.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/invite/tok" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};
mock.module("next/navigation", () => ({
  useServerInsertedHTML: noop,
  useRouter: () => ({
    push: noop,
    replace: noop,
    refresh: noop,
    back: noop,
    prefetch: noop,
  }),
  usePathname: () => "/invite/tok",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("not found");
  },
}));

const urql = await import("urql");
const idle = { fetching: false, stale: false, data: undefined };
mock.module("urql", () => ({
  ...urql,
  useQuery: () => [idle, noop],
  useMutation: () => [{ fetching: false }, async () => ({})],
}));
// The chrome and what floats beside it read far more than this page's name.
mock.module("@/components/app/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => children,
}));
mock.module("@/components/common/InstallPwaDialog", () => ({
  InstallPwaDialog: () => null,
}));
mock.module("@/components/home/AiJobWatcher", () => ({
  AiJobWatcher: () => null,
}));
mock.module("@/components/providers/ApiUrqlProvider", () => ({
  ApiUrqlProvider: ({ children }: { children: React.ReactNode }) => children,
}));

/** The session's copy of the name, up to a minute old. */
let sessionName = "member-1a2b3c";
/** The profile's, or null when it can't be read. */
let profileName: string | null = "member-1a2b3c";
mock.module("@/utilities/auth-server", () => ({
  getOptionalServerUser: async () => ({ id: "me", displayName: sessionName }),
}));
const preview = {
  friendInvitePreview: {
    __typename: "FriendInvitePreview",
    inviterDisplayName: "Riley",
    inviterAvatarUrl: null,
    status: "CAN_ACCEPT",
  },
};
const { MyProfileQuery } = await import("@/components/user/fragments");
mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async (query: unknown) => {
    if (query !== MyProfileQuery) return preview;
    if (profileName === null) throw new Error("down");
    return {
      me: { id: "me", profile: { displayName: profileName, avatarUrl: null } },
    };
  },
}));
mock.module("@/lib/api/urql-anonymous", () => ({
  anonymousApiQuery: async () => preview,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { default: InvitePage } = await import("@/app/invite/[token]/page");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const words = async () => {
  const page = await InvitePage({ params: Promise.resolve({ token: "tok" }) });
  await act(async () => root.render(page));
  return container.textContent ?? "";
};

beforeEach(() => {
  sessionName = "member-1a2b3c";
  profileName = "member-1a2b3c";
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("/invite/<token>, signed in (R-18)", () => {
  test("a name that is still a code is said, with the way to change it", async () => {
    assert.match(await words(), /Friends see you as member-1a2b3c\./);
    assert.ok(container.querySelector('a[href="/users/edit"]'));
  });

  test("a name just saved asks nothing, though the session has the old one", async () => {
    profileName = "Jane";
    assert.doesNotMatch(await words(), /Friends see you as/);
    assert.match(container.textContent ?? "", /Accept/);
  });

  test("a profile that can't be read leaves the session's name", async () => {
    profileName = null;
    assert.match(await words(), /Friends see you as member-1a2b3c\./);
  });
});
