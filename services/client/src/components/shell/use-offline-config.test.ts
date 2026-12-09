/**
 * H5-16: `ShellMessage`'s `useConnectionLost` reads Next's `useOffline()`,
 * which only reports a dropped connection when `experimental.useOffline` is
 * on in `next.config.mjs`. Off, the offline strip never shows for a router
 * that lost the network while the browser still says it is online.
 */
import { expect, test } from "bun:test";
import nextConfig from "../../../next.config.mjs";

test("next.config turns on experimental.useOffline (H5-16)", () => {
  const config = nextConfig as { experimental?: { useOffline?: boolean } };
  expect(config.experimental?.useOffline).toBe(true);
});
