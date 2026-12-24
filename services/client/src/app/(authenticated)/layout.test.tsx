/**
 * The shell's viewer comes from the saved profile, not the session's copy of
 * it, which is up to a minute old (PEOPLE-3, PEOPLE-4); the session stands in
 * when the profile can't be read.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { isValidElement, type ReactElement, type ReactNode } from "react";

let read: () => Promise<unknown> = async () => ({});
mock.module("@/components/shell/AppShell", () => ({ AppShell: () => null }));
mock.module("@/lib/api/urql-server", () => ({ apiServerQuery: () => read() }));
mock.module("@/utilities/auth-server", () => ({
  getServerUser: async () => ({
    id: "u1",
    email: "a@example.test",
    displayName: "Old",
    avatarUrl: "old.jpg",
  }),
}));

const { TimeZoneSync } = await import("@/components/cellar/TimeZoneSync");
const { default: Layout } = await import("./layout");

type Holder = ReactElement<{ children: ReactNode }>;

/** What stands in the shell beside the page: the zone's sync, then the gate. */
const feeds = () => {
  const shell = Layout({ children: null }) as ReactElement<{
    viewerFeed: ReactElement<{ children: [ReactElement, Holder] }>;
  }>;
  return shell.props.viewerFeed.props.children;
};

/** What the layout's gate hands the shell. */
const fed = async () => {
  const gate = feeds()[1].props.children;
  assert.ok(isValidElement(gate));
  const feed = await (gate.type as () => Promise<ReactElement>)();
  return feed.props;
};

describe("the shell's viewer", () => {
  beforeEach(() => {
    read = async () => ({
      me: { id: "u1", profile: { displayName: "New", avatarUrl: "new.jpg" } },
    });
  });

  test("is the saved profile's", async () => {
    assert.deepEqual(await fed(), { displayName: "New", avatarUrl: "new.jpg" });
  });

  test("a removed picture is not brought back by the session", async () => {
    read = async () => ({
      me: { id: "u1", profile: { displayName: "New", avatarUrl: null } },
    });
    assert.deepEqual(await fed(), { displayName: "New", avatarUrl: null });
  });

  test("falls back to the session when the read fails", async () => {
    read = async () => {
      throw new Error("down");
    };
    assert.deepEqual(await fed(), { displayName: "Old", avatarUrl: "old.jpg" });
  });
});

test("R-352: every signed-in page tells the server the person's time zone", () => {
  assert.equal(feeds()[0].type, TimeZoneSync);
});
