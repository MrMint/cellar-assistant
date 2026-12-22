/**
 * R-55: Remove friend's dialog names all that goes. What the server hides from
 * someone who is no longer a friend (`packages/policy`): their check-ins
 * (`canSeeCheckIn`), and their FRIENDS cellars, lists and recipes.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => "/users/u-2",
  useSearchParams: () => new URLSearchParams(),
}));
let description = "";
mock.module("@/components/app/ConfirmSheet", () => ({
  ConfirmSheet: (props: { description: string }) => {
    description = props.description;
    return null;
  },
}));
const { RemoveFriend } = await import("./RemoveFriend");

test("the dialog names check-ins, cellars, lists and recipes", () => {
  renderToStaticMarkup(
    <Provider value={new Client({ url: "http://test.invalid", exchanges: [] })}>
      <RemoveFriend userId="u-2" name="Maya" />
    </Provider>,
  );
  assert.equal(
    description,
    "You stop seeing each other’s check-ins, and friends-only cellars, lists and recipes.",
  );
});
