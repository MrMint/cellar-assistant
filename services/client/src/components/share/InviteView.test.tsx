/** START-9: both ends of an invite say so when your name is still a code. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    refresh: () => {},
    back: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/invite/tok",
  useSearchParams: () => new URLSearchParams(),
}));

const urql = await import("urql");
mock.module("urql", () => ({
  ...urql,
  useMutation: () => [{ fetching: false }, async () => ({})],
}));

let displayName = "";
const real = await import("@/components/app/overlays/ShellViewer");
mock.module("@/components/app/overlays/ShellViewer", () => ({
  ...real,
  useShellViewer: () => ({ displayName }),
}));

const { InviteView } = await import("./InviteView");
const { InviteSheetContent } = await import("./InviteFriendsCard");

const accepting = () =>
  renderToStaticMarkup(
    <InviteView
      token="tok"
      inviterDisplayName="Riley"
      inviterAvatarUrl={null}
      status="CAN_ACCEPT"
    />,
  );
const sending = () =>
  renderToStaticMarkup(
    <InviteSheetContent
      url="https://cellar.example/invite/tok"
      failed={false}
      canShare
      onDone={() => {}}
      onRetry={() => {}}
      onReset={() => {}}
    />,
  );

beforeEach(() => {
  displayName = "member-1a2b3c";
});

describe("a name that is still a code", () => {
  test("is said when accepting, and Accept is still there", () => {
    const html = accepting();
    assert.match(html, /Friends see you as member-1a2b3c\./);
    assert.match(html, /href="\/users\/edit"/);
    const button = /<button[^>]*>(?:(?!<\/button>).)*Accept<\/button>/.exec(
      html,
    );
    assert.ok(button);
    assert.doesNotMatch(button[0], / disabled=""/);
  });

  test("is said when sending, and the link can still be shared", () => {
    const html = sending();
    assert.match(html, /Friends see you as member-1a2b3c\./);
    assert.match(html, /Copy link/);
    assert.match(html, /Reset link/);
  });

  test("a real name is asked nothing at either end", () => {
    displayName = "Jane";
    assert.doesNotMatch(accepting(), /add-your-name/);
    assert.doesNotMatch(sending(), /add-your-name/);
  });
});
