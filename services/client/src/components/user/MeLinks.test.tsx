/**
 * F-225 (V2-b-10): on Me a request waiting on you names a person, and their
 * name opens their profile, as the other people rows in Friends do; its
 * Accept stays a button above that link.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/me" });

mock.module("urql", () => ({
  useQuery: () => [{ fetching: false, data: undefined }, () => {}],
  useMutation: () => [{ fetching: false }, async () => ({ data: undefined })],
}));
mock.module("@/components/share/InviteFriendsCard", () => ({
  InviteSheet: () => null,
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {} }),
  usePathname: () => "/me",
  useSearchParams: () => new URLSearchParams(),
}));

const { renderToStaticMarkup } = await import("react-dom/server");
const { MeRequestRow } = await import("./MeLinks");

describe("Me's request row (F-225)", () => {
  test("the name links to /users/<id>; Accept stays a button", () => {
    const html = renderToStaticMarkup(
      <MeRequestRow
        request={{
          id: "r-1",
          userId: "u-9",
          displayName: "Lena Okafor",
          avatarUrl: null,
        }}
      />,
    );
    assert.match(html, /<a [^>]*href="\/users\/u-9"[^>]*>Lena Okafor<\/a>/);
    assert.match(html, /<button[^>]*aria-label="Accept Lena Okafor"/);
    assert.match(html, /Wants to be friends/);
  });
});
