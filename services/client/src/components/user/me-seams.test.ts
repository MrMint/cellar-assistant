/**
 * H5C-seams-4 (A113, L5): AppBar's `breadcrumbs` is ignored, kept only so
 * screens that still passed one compiled. The people screens (Friends, a
 * friend's profile, Compare) pass none.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

const src = join(import.meta.dirname, "..", "..");

describe("no breadcrumbs on the people screens (H5C-seams-4)", () => {
  for (const file of [
    "app/(authenticated)/users/[userId]/compare/page.tsx",
    "components/friend/FriendsClient.tsx",
    "components/profile/FriendProfile.tsx",
  ]) {
    test(file, () => {
      const source = readFileSync(join(src, file), "utf8");
      assert.ok(!/\bbreadcrumbs=/.test(source), `${file} passes breadcrumbs=`);
    });
  }
});
