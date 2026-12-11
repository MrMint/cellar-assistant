/**
 * F-51 (WALK-A-21, WALK-B-7): an avatar whose picture fails to load shows
 * the person's initials, not the broken-image icon with its alt text
 * spilling out of the circle. A new picture gets its own try.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/friends" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { UserAvatar } = await import("./UserAvatar");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const render = (avatarUrl: string) =>
  act(async () =>
    root.render(<UserAvatar avatarUrl={avatarUrl} displayName="Maya Chen" />),
  );

const fail = () =>
  act(async () => {
    container.querySelector("img")?.dispatchEvent(new Event("error"));
  });

describe("UserAvatar falls back to initials (F-51)", () => {
  test("a picture that loads is shown", async () => {
    await render("/avatars/maya.png");
    assert.ok(container.querySelector("img"));
  });

  test("a picture that fails shows MC, with no img left", async () => {
    await render("/avatars/maya.png");
    await fail();
    assert.equal(container.querySelector("img"), null);
    assert.equal(container.textContent, "MC");
  });

  test("a new picture after a failure gets its own try", async () => {
    await render("/avatars/maya.png");
    await fail();
    await render("/avatars/maya-2.png");
    assert.ok(container.querySelector("img"));
  });
});
