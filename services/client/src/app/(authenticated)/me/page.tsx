import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { MeHub } from "@/components/user/MeHub";
import {
  EMPTY_ME_EXTRAS,
  EMPTY_ME_HUB,
  FRIEND_REQUESTS_PAGE,
  MeCountsQuery,
  MeExtrasQuery,
  MeHubQuery,
  meCountsFromResult,
  meExtrasFromResult,
  meHubFromResult,
  PINNED_TIER_LISTS,
} from "@/components/user/me-hub-data";
import { apiServerQuery } from "@/lib/api/urql-server";
import { getServerUser } from "@/utilities/auth-server";
import { MeBack } from "./MeBack";

export const metadata: Metadata = { title: "Me" };
/**
 * `/me` — the Me hub (Shell-Home Me, RA-18): pushed from the avatar. The
 * header and the stat strip, Friends (requests to answer, Friends, Invite a
 * friend), Your taste, Account, Sign out. The viewer comes from the session
 * the group's layout has already checked; the pending-request count, the
 * strip's counts (X18) and the hub's extras are three reads side by side,
 * and the hub still renders, with plain rows or no strip, if any fails.
 * Next's own signals (a prerender stopping at a read) are not failures (V3-35).
 */
export default async function MePage() {
  const [user, hub, counts, extras] = await Promise.all([
    getServerUser(),
    apiServerQuery(MeHubQuery, {
      pinned: PINNED_TIER_LISTS,
      requests: FRIEND_REQUESTS_PAGE,
    })
      .then(meHubFromResult)
      .catch((error: unknown) => {
        unstable_rethrow(error);
        console.error("Me hub read failed:", error);
        return EMPTY_ME_HUB;
      }),
    apiServerQuery(MeCountsQuery)
      .then(meCountsFromResult)
      .catch((error: unknown) => {
        unstable_rethrow(error);
        console.error("Me counts read failed:", error);
        return null;
      }),
    apiServerQuery(MeExtrasQuery)
      .then(meExtrasFromResult)
      .catch((error: unknown) => {
        unstable_rethrow(error);
        console.error("Me extras read failed:", error);
        return EMPTY_ME_EXTRAS;
      }),
  ]);
  return (
    <>
      <MeBack />
      <MeHub user={user} data={{ ...hub, counts }} extras={extras} />
    </>
  );
}
