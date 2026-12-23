import { SlidersVertical as SettingsGlyph } from "lucide-react";
import type { ReactNode } from "react";
import { People, Person } from "@/components/app/icons";
import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Page } from "@/components/app/Page";
import { PersonRow } from "@/components/app/parts/PersonRow";
import { StatCell, StatStrip } from "@/components/app/parts/StatTile";
import { activityHref } from "@/components/home/activity-chips";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ServerUser } from "@/utilities/auth-server";
import { AddYourName } from "./AddYourName";
import { MeHeader, MeInviteRow, MeRequestRow } from "./MeLinks";
import { MeLinkRow, MeSection, SeeAllLink } from "./MeRow";
import { MeTaste, MeTasteRows } from "./MeTaste";
import {
  countTiles,
  EDIT_PROFILE_LINE,
  EMPTY_ME_EXTRAS,
  EMPTY_ME_HUB,
  friendsLine,
  type MeCounts,
  type MeExtras,
  type MeHubData,
  SETTINGS_LINE,
} from "./me-hub-data";
import { PressLink } from "./PressLink";
import { SignOutButton } from "./SignOutButton";

export type { MeLink } from "./MeRow";

/** The Settings row's label; the row opens `/me/settings`. */
export const SETTINGS_LABEL = "Settings";

/**
 * Where each number opens (W3-13: every tile alike): check-ins open the
 * Activity page on your own check-ins (You · Had, H5-118); places open the
 * map (FR-6; there is no `/places` index) filtered to the places you have
 * been, which is what the number counts (`UserActor.counts`: visited, or
 * named on a check-in). Unfiltered, the map's list is every place in view
 * (F-70, WALK-B-20).
 */
export const TILE_HREF: Readonly<Partial<Record<keyof MeCounts, string>>> = {
  bottles: "/cellars",
  logs: activityHref("You", "Had"),
  places: "/map?visitStatuses=visited",
  tierLists: "/tier-lists",
};

/**
 * The hub's numbers (HOM-33): one strip, "225 items · 300 check-ins ·
 * 49 places · 5 lists", a zero left out (design §3.7). Each number with a
 * list of its own opens it.
 */
export function MeCountRow({
  counts,
  className,
}: {
  counts: MeCounts | null | undefined;
  className?: string;
}) {
  const tiles = countTiles(counts);
  if (tiles.length === 0) return null;
  return (
    <section
      aria-label="Your numbers"
      data-slot="me-counts"
      className={className}
    >
      {/* F-31: the strip's padding moves onto each cell, so a tile's link
          is the strip's full height (63), not the 39 of its text. */}
      <StatStrip className="py-0">
        {tiles.map((tile) => {
          const href = TILE_HREF[tile.key];
          return href === undefined ? (
            <div key={tile.key} data-count={tile.key} className="flex flex-1">
              <StatCell value={tile.value} label={tile.noun} className="py-3" />
            </div>
          ) : (
            <PressLink
              key={tile.key}
              data-count={tile.key}
              href={href}
              underline="none"
              className="flex flex-1 rounded-none outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-act-ink"
            >
              <StatCell value={tile.value} label={tile.noun} className="py-3" />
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
        icon={SettingsGlyph}
        description={SETTINGS_LINE}
      />
      <MeLinkRow
        label="Edit profile"
        href="/users/edit"
        icon={Person}
        description={EDIT_PROFILE_LINE}
      />
    </>
  );
}

/**
 * Who you are and your numbers. From `lg` one row, the strip on the right at
 * 560 (Home-desktop `me`); on a phone the strip sits under the header.
 */
function MeTop({ children }: { children: ReactNode }) {
  return (
    <div
      data-slot="me-top"
      className="flex flex-col gap-6 lg:flex-row lg:items-center lg:gap-4"
    >
      {children}
    </div>
  );
}

/** The counts' place in `MeTop` from `lg`: pushed right, 560 wide. */
const COUNTS_DESKTOP = "lg:ml-auto lg:w-[560px] lg:shrink-0";

/**
 * Friends, Your taste and Account: one column on a phone, three from `lg`
 * (Home-desktop `me`, DSA-21). Sign out sits under Account, so it stays at
 * the phone's foot and under the third column on a computer, where it takes
 * its own width (`.so`).
 */
function MeColumns({
  friends,
  taste,
  account,
}: {
  friends: ReactNode;
  taste: ReactNode;
  account: ReactNode;
}) {
  return (
    <div
      data-slot="me-columns"
      className="flex flex-col gap-6 lg:grid lg:grid-cols-3 lg:items-start lg:gap-8"
    >
      {friends}
      {taste}
      <div className="flex flex-col gap-6 lg:gap-4">{account}</div>
    </div>
  );
}

/** The page's width: the phone's 720 column, the whole content region from `lg`. */
// From `md` its edge is the header title's (R-483).
const ME_PAGE = "md:px-4 lg:max-w-none";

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
  // The saved profile over the session's copy, which can be a minute old
  // (PEOPLE-3, PEOPLE-4).
  const { displayName, avatarUrl } = extras.profile ?? user;
  const name = displayName?.trim() || user.email;
  const moreRequests = Math.max(
    0,
    data.pendingFriendRequests - extras.requests.length,
  );
  return (
    <Page className={ME_PAGE}>
      <MeTop>
        <MeHeader
          name={name}
          email={user.email}
          avatarUrl={avatarUrl ?? null}
        />
        <AddYourName displayName={name} />
        <MeCountRow counts={data.counts} className={COUNTS_DESKTOP} />
      </MeTop>
      <MeColumns
        friends={
          <MeSection
            id="friends"
            label="Friends"
            count={extras.friends}
            action={<SeeAllLink href="/friends" />}
          >
            {extras.requests.map((request) => (
              <MeRequestRow key={request.id} request={request} />
            ))}
            {/* A phone has one Friends row; from lg the column draws the
                people (Home-desktop `me`), and the head's See all opens Friends. */}
            <div data-slot="me-friends-row" className="lg:hidden">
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
            </div>
            {extras.people.length > 0 && (
              <div
                data-slot="me-friend-people"
                className="hidden flex-col divide-y divide-rule lg:flex"
              >
                {extras.people.map((person) => (
                  <PersonRow
                    key={`${person.line}-${person.userId}`}
                    className="pr-2 pl-3.5"
                    name={
                      <PressLink
                        href={`/users/${person.userId}`}
                        overlay
                        underline="none"
                        className="text-ink"
                      >
                        {person.displayName}
                      </PressLink>
                    }
                    displayName={person.displayName}
                    avatarUrl={person.avatarUrl}
                    status={person.line}
                    chevron
                  />
                ))}
              </div>
            )}
            <MeInviteRow />
          </MeSection>
        }
        taste={<MeTaste />}
        account={
          <>
            <MeSection id="account" label="Account">
              <AccountRows />
            </MeSection>
            <SignOutButton className="lg:w-auto lg:self-start" />
          </>
        }
      />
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
      <Page className={ME_PAGE}>
        <MeTop>
          <ShellBlocks className="flex min-w-0 flex-1 items-center gap-4 pt-2">
            <Skeleton className="size-16 shrink-0 rounded-full" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skeleton className="h-7 w-[60%]" />
              <Skeleton className="h-4 w-[45%]" />
            </div>
          </ShellBlocks>
          {/* The stat strip: one card, a number over its noun. */}
          <ShellBlocks className={cn("h-[66px]", COUNTS_DESKTOP)}>
            <Skeleton className="size-full rounded-md" />
          </ShellBlocks>
        </MeTop>
        <MeColumns
          friends={
            <MeSection id="friends" label="Friends">
              <MeLinkRow label="Friends" href="/friends" icon={People} />
              <MeInviteRow />
            </MeSection>
          }
          taste={<MeTasteRows ratings={null} kinds={null} month={null} />}
          account={
            <MeSection id="account" label="Account">
              <AccountRows />
            </MeSection>
          }
        />
      </Page>
    </LoadingShell>
  );
}
