import { People, Person, PersonAdd, Settings } from "@/components/app/icons";
import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Page } from "@/components/app/Page";
import { StatCell, StatStrip } from "@/components/app/parts/StatTile";
import { Skeleton } from "@/components/ui/skeleton";
import type { ServerUser } from "@/utilities/auth-server";
import { MeHeader, MeRequestRow } from "./MeLinks";
import { MeLinkRow, MeSection } from "./MeRow";
import { MeTaste, MeTasteRows } from "./MeTaste";
import {
  countTiles,
  EMPTY_ME_EXTRAS,
  EMPTY_ME_HUB,
  friendsLine,
  type MeCounts,
  type MeExtras,
  type MeHubData,
} from "./me-hub-data";
import { PressLink } from "./PressLink";
import { SignOutButton } from "./SignOutButton";

export type { MeLink } from "./MeRow";

/** The Settings row's label; the row opens `/me/settings`. */
export const SETTINGS_LABEL = "Settings";

/** Where each number opens; check-ins have no list of their own. */
const TILE_HREF: Readonly<Partial<Record<keyof MeCounts, string>>> = {
  bottles: "/cellars",
  places: "/places",
  tierLists: "/tier-lists",
};

/**
 * The hub's numbers (HOM-33): one strip, "225 items · 300 check-ins ·
 * 49 places · 5 lists", a zero left out (design §3.7). Each number with a
 * list of its own opens it.
 */
export function MeCountRow({
  counts,
}: {
  counts: MeCounts | null | undefined;
}) {
  const tiles = countTiles(counts);
  if (tiles.length === 0) return null;
  return (
    <section aria-label="Your numbers" data-slot="me-counts">
      <StatStrip>
        {tiles.map((tile) => {
          const href = TILE_HREF[tile.key];
          return href === undefined ? (
            <div key={tile.key} data-count={tile.key} className="flex flex-1">
              <StatCell value={tile.value} label={tile.noun} />
            </div>
          ) : (
            <PressLink
              key={tile.key}
              data-count={tile.key}
              href={href}
              underline="none"
              className="flex flex-1 rounded-none outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-act-ink"
            >
              <StatCell value={tile.value} label={tile.noun} />
            </PressLink>
          );
        })}
      </StatStrip>
    </section>
  );
}

/** Account (Shell-Home Me, scrolled): Settings, then Edit profile. */
function AccountRows() {
  return (
    <>
      <MeLinkRow
        label={SETTINGS_LABEL}
        href="/me/settings"
        icon={Settings}
        description="Theme, sound, units"
      />
      <MeLinkRow
        label="Edit profile"
        href="/users/edit"
        icon={Person}
        description="Name, photo, email"
      />
    </>
  );
}

/**
 * The `/me` hub (Shell-Home Me, RA-18): pushed from the avatar, so Back
 * (the page draws it). Who you are, one strip of numbers, Friends (requests
 * to answer in place, then Friends and Invite a friend), Your taste, Account,
 * and Sign out at the foot (HOM-38). Lists are the Lists tab's (J-31).
 */
export function MeHub({
  user,
  data = EMPTY_ME_HUB,
  extras = EMPTY_ME_EXTRAS,
}: {
  user: ServerUser;
  data?: MeHubData;
  extras?: MeExtras;
}) {
  const name = user.displayName?.trim() || user.email;
  const moreRequests = Math.max(
    0,
    data.pendingFriendRequests - extras.requests.length,
  );
  return (
    <Page>
      <MeHeader
        name={name}
        email={user.email}
        avatarUrl={user.avatarUrl ?? null}
      />
      <MeCountRow counts={data.counts} />
      <MeSection id="friends" label="Friends" count={extras.friends}>
        {extras.requests.map((request) => (
          <MeRequestRow key={request.id} request={request} />
        ))}
        <MeLinkRow
          label="Friends"
          href="/friends"
          icon={People}
          description={friendsLine({
            friends: extras.friends,
            sent: extras.sent,
            moreRequests,
          })}
        />
        <MeLinkRow
          label="Invite a friend"
          href="/friends#invite-friends"
          icon={PersonAdd}
        />
      </MeSection>
      <MeTaste />
      <MeSection id="account" label="Account">
        <AccountRows />
      </MeSection>
      <SignOutButton />
    </Page>
  );
}

/**
 * `/me` while it loads (X24). Everything but the viewer's own header and
 * numbers is fixed, so the shell draws it for real: the same sections and
 * rows, live links included; the counts and second lines wait for the page.
 */
export function MeHubShell() {
  return (
    <LoadingShell label="your profile">
      <Page>
        <ShellBlocks className="flex items-center gap-4 pt-2">
          <Skeleton className="size-16 shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-7 w-[60%]" />
            <Skeleton className="h-4 w-[45%]" />
          </div>
        </ShellBlocks>
        {/* The stat strip: one card, a number over its noun. */}
        <ShellBlocks className="h-[66px]">
          <Skeleton className="size-full rounded-md" />
        </ShellBlocks>
        <MeSection id="friends" label="Friends">
          <MeLinkRow label="Friends" href="/friends" icon={People} />
          <MeLinkRow
            label="Invite a friend"
            href="/friends#invite-friends"
            icon={PersonAdd}
          />
        </MeSection>
        <MeTasteRows ratings={null} kinds={null} month={null} />
        <MeSection id="account" label="Account">
          <AccountRows />
        </MeSection>
      </Page>
    </LoadingShell>
  );
}
