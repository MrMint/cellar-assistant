/**
 * Removing a friend (X23; Social-Friends 05, 07, 15) lives at the foot of
 * their profile and asks first: being friends again takes a new request the
 * other person must accept, so Undo could not bring it back. Only the
 * confirm's button calls `removeFriend`, and only for the person the profile
 * is of. urql and the router are stood in for; the sheet is the real one.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/users/u-2" });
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

// happy-dom's Back never lands; a browser's does, a moment later.
window.history.back = () => {
  setTimeout(() => {
    window.history.replaceState(null, "");
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, 5);
};

const removed: unknown[] = [];
const toasts: string[] = [];
const pushed: string[] = [];
/** Whether each push left from the closing sheet's own history entry. */
const fromSheet: boolean[] = [];
let refreshes = 0;

mock.module("urql", () => ({
  useQuery: () => [{ data: undefined, fetching: false }, () => {}],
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
        if (name === "RemoveFriendAction") {
          removed.push(variables);
          return {
            data: {
              removeFriend: {
                __typename: "RemoveFriendPayload",
                userId: "u-2",
                removed: true,
              },
            },
          };
        }
        return { data: undefined };
      },
    ];
  },
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => {
      pushed.push(href);
      fromSheet.push(onOverlayEntry());
    },
    replace: () => {},
    refresh: () => {
      refreshes += 1;
    },
    back: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/users/u-2",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/app/notify", () => ({
  notify: (message: string) => {
    toasts.push(message);
    return message;
  },
  dismissNotification: () => {},
  pauseToasts: () => () => {},
  UNDO_TOAST_MS: 5000,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { onOverlayEntry } = await import("@/components/app/overlays/layers");
const { RemoveFriend } = await import("../profile/RemoveFriend");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  removed.length = 0;
  toasts.length = 0;
  pushed.length = 0;
  fromSheet.length = 0;
  refreshes = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const button = (text: string) => {
  const found = [...document.querySelectorAll("button")].find(
    (el) => el.textContent?.trim() === text,
  );
  if (found === undefined) throw new Error(`no button "${text}"`);
  return found;
};

const click = async (el: HTMLElement) => {
  await act(async () => {
    el.click();
    await new Promise((r) => setTimeout(r, 20));
  });
};

describe("removing a friend (X23, Social-Friends 07)", () => {
  test("Remove friend asks first; only the confirm removes, and only this person", async () => {
    await act(async () =>
      root.render(<RemoveFriend userId="u-2" name="Test Two" />),
    );
    await click(button("Remove friend"));
    assert.deepEqual(removed, []);
    const sheet = document.querySelector('[role="alertdialog"]');
    assert.ok(sheet, "no confirm sheet");
    assert.match(sheet?.textContent ?? "", /Remove Test Two\?/);

    await click(button("Remove"));
    assert.deepEqual(removed, [{ userId: "u-2" }]);
    assert.deepEqual(toasts, ["You and Test Two are no longer friends"]);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    assert.deepEqual(pushed, ["/friends"]);
    // PEOPLE-2: a push over the sheet's entry is undone by the sheet's Back.
    assert.deepEqual(fromSheet, [false]);
    assert.equal(refreshes, 1, "the profile they had is read again");
  });

  test("Keep friend leaves the friendship alone", async () => {
    await act(async () =>
      root.render(<RemoveFriend userId="u-2" name="Test Two" />),
    );
    await click(button("Remove friend"));
    await click(button("Keep friend"));
    assert.deepEqual(removed, []);
    assert.deepEqual(pushed, []);
  });

  test("in the desktop pane, onRemoved runs instead of leaving the page", async () => {
    let done = 0;
    await act(async () =>
      root.render(
        <RemoveFriend
          userId="u-3"
          name="Sam"
          onRemoved={() => {
            done += 1;
          }}
        />,
      ),
    );
    await click(button("Remove friend"));
    await click(button("Remove"));
    assert.deepEqual(removed, [{ userId: "u-3" }]);
    assert.equal(done, 1);
    assert.deepEqual(pushed, []);
  });
});
