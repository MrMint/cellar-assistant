/**
 * The `/me` hub (Shell-Home Me, RA-18): the header, one stat strip, Friends,
 * Your taste, Account, then Sign out at the foot (HOM-33, HOM-38). Lists
 * are the Lists tab's (J-31); the stamps grid is its own page (HOM-35).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/me",
}));
mock.module("next/image", () => ({
  default: (props: { alt: string }) => (
    <span data-next-image="avatar" data-alt={props.alt} />
  ),
}));

const { MeHub, MeHubShell, SETTINGS_LABEL } = await import("./MeHub");
const { MeTasteRows } = await import("./MeTaste");
const { EMPTY_ME_EXTRAS } = await import("./me-hub-data");
const { textOf } = await import("@/test-support/markup");

const client = new Client({ url: "http://localhost/graphql", exchanges: [] });
const render = (node: ReactNode) =>
  renderToStaticMarkup(<Provider value={client}>{node}</Provider>);

const user = { id: "u1", email: "pat@example.test", displayName: "Pat" };
const html = render(<MeHub user={user} />);

/** Every link, in document order, as "label -> href" (unlabelled ones by aria-label). */
const linksOf = (markup: string) =>
  [...markup.matchAll(/<a\b([^>]*)href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(
    ([, attrs, href, inner]) => {
      const text =
        textOf(inner ?? "") ||
        (attrs?.match(/aria-label="([^"]*)"/)?.[1] ?? "");
      return `${text} -> ${href}`;
    },
  );
const links = linksOf(html);

const noData = {
  pinnedTierLists: [],
  tierListCount: 0,
  pendingFriendRequests: 0,
};

const headsOf = (markup: string) =>
  [...markup.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map(([, inner]) =>
    textOf(inner ?? ""),
  );

describe("MeHub (Shell-Home Me)", () => {
  test("the viewer's name is the page heading, plain; the email under it", () => {
    assert.match(html, /<h1\b[^>]*>Pat<\/h1>/);
    assert.ok(html.includes("pat@example.test"));
  });

  test("the board's order: Friends, Your taste, Account, then Sign out", () => {
    assert.deepEqual(headsOf(html), ["Friends", "Your taste", "Account"]);
    assert.deepEqual(links, [
      "See all -> /friends",
      "Friends -> /friends",
      "Taste profile -> /taste-profile",
      "Your recap -> /recap",
      "Stamps -> /me/stamps",
      `${SETTINGS_LABEL} -> /me/settings`,
      "Edit profile -> /users/edit",
    ]);
    assert.ok(html.lastIndexOf("Sign out") > html.indexOf("Edit profile"));
  });

  test("DSA-21: Friends, Your taste and Account are three columns from lg, one column below", () => {
    const columns = html.match(
      /<div data-slot="me-columns" class="([^"]*)">([\s\S]*)$/,
    );
    assert.ok(columns, "no me-columns");
    const [, cls = "", inner = ""] = columns;
    assert.match(cls, /(?:^| )flex-col(?: |$)/);
    assert.match(cls, /(?:^| )lg:grid(?: |$)/);
    assert.match(cls, /(?:^| )lg:grid-cols-3(?: |$)/);
    assert.deepEqual(headsOf(inner), ["Friends", "Your taste", "Account"]);
    // The page uses the content width on a computer, the 720 column on a phone.
    assert.match(html, /data-slot="page" class="[^"]*lg:max-w-none/);
  });

  test("Friends' head ends in See all from lg only (the phone board draws none)", () => {
    assert.match(
      html,
      /<h2 id="me-friends"[\s\S]*?<a [^>]*data-slot="me-see-all"[^>]*class="[^"]*\bhidden\b[^"]*lg:flex[^"]*"[^>]*>See all/,
    );
  });

  test("DSA-26: Sign out sits under Account, outlined, its own width from lg", () => {
    const account = html.indexOf('data-section="account"');
    const signOut = html.lastIndexOf(">Sign out");
    assert.ok(account > 0 && signOut > account);
    assert.match(
      html,
      /<button\b[^>]*class="[^"]*border-edge-2[^"]*lg:w-auto[^"]*"[^>]*>Sign out/,
    );
  });

  test("the header row: from lg the four counts sit right of the name, 560 wide", () => {
    const counted = render(
      <MeHub
        user={user}
        data={{
          ...noData,
          counts: { bottles: 225, logs: 300, places: 49, tierLists: 5 },
        }}
      />,
    );
    assert.match(
      counted,
      /data-slot="me-top" class="[^"]*lg:flex-row[^"]*">[\s\S]*?<header id="me-head"[\s\S]*?<section [^>]*data-slot="me-counts" class="[^"]*lg:w-\[560px\]/,
    );
    // DSA-24: the board's nouns.
    for (const noun of ["bottles", "check-ins", "places", "lists"])
      assert.ok(textOf(counted).includes(noun), noun);
  });

  test("HOM-38: Sign out is an outlined button at the foot, no confirm", () => {
    assert.match(
      html,
      /<button\b[^>]*class="[^"]*border-edge-2[^"]*"[^>]*>Sign out/,
    );
    assert.doesNotMatch(html, /aria-haspopup="[^"]*"[^>]*>Sign out/);
  });

  test("J-31: no list rows on Me (Favorites, Want to try, Top rated, pinned lists)", () => {
    for (const href of [
      "/favorites",
      "/want-to-try",
      "/rankings",
      "/tier-lists",
    ])
      assert.ok(!links.some((link) => link.endsWith(`-> ${href}`)), href);
    assert.ok(!html.includes("band-strip"));
  });

  test("no gear: Settings is one row under Account", () => {
    assert.equal(
      links.filter((link) => link.endsWith("-> /me/settings")).length,
      1,
    );
  });

  test("HOM-33: one stat strip in the board's nouns; zeros left out; every tile opens its list (W3-13)", () => {
    const counted = render(
      <MeHub
        user={user}
        data={{
          ...noData,
          counts: { bottles: 225, logs: 300, places: 0, tierLists: 1 },
        }}
      />,
    );
    assert.equal(counted.match(/data-slot="stat-strip"/g)?.length, 1);
    assert.ok(!counted.includes('data-slot="stat-tile"'));
    const cells = [
      ...counted.matchAll(/data-slot="stat-cell"[^>]*>([\s\S]*?)<\/div>/g),
    ].map(([, inner]) => textOf(inner ?? "").replace(/\s+/g, " "));
    assert.deepEqual(cells, ["225 bottles", "300 check-ins", "1 list"]);
    const counts = linksOf(counted).filter((link) => /^\d/.test(link));
    assert.deepEqual(counts, [
      "225 bottles -> /cellars",
      // Your own check-ins (H5-118): You · Had on /activity.
      "300 check-ins -> /activity?who=you&amp;kind=had",
      "1 list -> /tier-lists",
    ]);
  });

  test("FR-1: Account rows say what Settings and Edit profile hold, in the board's words", () => {
    assert.ok(html.includes("Theme, sound, units"));
    assert.ok(html.includes("Name, photo, email"));
  });

  test("the saved profile's name and picture win over the session's old copy (PEOPLE-3, PEOPLE-4)", () => {
    const markup = render(
      <MeHub
        user={user}
        data={noData}
        extras={{
          ...EMPTY_ME_EXTRAS,
          profile: { displayName: "Patricia", avatarUrl: null },
        }}
      />,
    );
    assert.match(markup, /<h1\b[^>]*>Patricia<\/h1>/);
    assert.doesNotMatch(markup, />Pat</);
  });

  test("a code for a name asks for one (START-9)", () => {
    const markup = render(
      <MeHub user={{ ...user, displayName: "member-c38853" }} data={noData} />,
    );
    assert.ok(linksOf(markup).includes("Add your name -> /users/edit"));
    assert.ok(!html.includes("Add your name"));
  });

  test("H5C-me-1: from lg the Friends column draws the people, each opening their profile", () => {
    const markup = render(
      <MeHub
        user={user}
        data={noData}
        extras={{
          ...EMPTY_ME_EXTRAS,
          friends: 3,
          people: [
            {
              userId: "u2",
              displayName: "Maya",
              avatarUrl: null,
              line: "Friends since Mar 2026",
            },
            {
              userId: "u9",
              displayName: "Theo",
              avatarUrl: null,
              line: "Request sent",
            },
          ],
        }}
      />,
    );
    const people = linksOf(markup).filter((link) =>
      /\/users\/u\d+$/.test(link),
    );
    assert.deepEqual(people, ["Maya -> /users/u2", "Theo -> /users/u9"]);
    assert.ok(textOf(markup).includes("Friends since Mar 2026"));
    assert.ok(textOf(markup).includes("Request sent"));
    // The people are the desktop column's; a phone keeps the one Friends row,
    // which the desktop column draws as the head's See all instead.
    assert.match(
      markup,
      /data-slot="me-friend-people"[^>]*class="[^"]*hidden[^"]*lg:flex/,
    );
    assert.match(
      markup,
      /data-slot="me-friends-row"[^>]*class="[^"]*lg:hidden/,
    );
  });

  test("FI1-14: section titles, name and avatar in the board's style; its glyphs", () => {
    // Section heads: the board's light 22/26 title, not the bold t-head.
    const heads = [...html.matchAll(/<h2\b[^>]*class="([^"]*)"/g)].map(
      ([, cls]) => cls ?? "",
    );
    assert.ok(heads.length >= 3);
    for (const cls of heads) {
      assert.ok(cls.includes("t-section"), cls);
      assert.ok(!cls.includes("t-head"), cls);
    }
    // The name is regular weight (t-screen), not bold t-title.
    assert.match(html, /<h1\b[^>]*class="t-screen[^"]*"[^>]*>Pat<\/h1>/);
    // A filled disc (bg-sel), not the outlined raised one.
    assert.match(html, /data-slot="user-avatar"[^>]*class="[^"]*bg-sel/);
    // Settings is the sliders, Taste profile the pie (no gear, no compass).
    assert.ok(html.includes("lucide-sliders-vertical"));
    assert.ok(html.includes("lucide-chart-pie"));
    assert.ok(!html.includes("lucide-settings"));
    assert.ok(!html.includes("lucide-compass"));
  });

  test("no counts (unread, or all zero) is no strip", () => {
    assert.ok(!html.includes('data-slot="me-counts"'));
  });

  test("Friends: the count by the head, the board's line, and Invite a friend", () => {
    const markup = render(
      <MeHub
        user={user}
        data={{ ...noData, pendingFriendRequests: 0 }}
        extras={{ ...EMPTY_ME_EXTRAS, friends: 3, sent: 1 }}
      />,
    );
    assert.match(markup, /data-slot="me-section-count"[^>]*>3</);
    assert.ok(textOf(markup).includes("3 friends · 1 sent"));
    assert.ok(!markup.includes("Add a friend"));
    // RA-17: it opens the invite sheet, so a button with no chevron.
    assert.match(
      markup,
      /<button[^>]*aria-haspopup="dialog"[^>]*>Invite a friend</,
    );
  });

  test("HOM-38: no teal count badge on Friends; requests are rows", () => {
    const markup = render(
      <MeHub user={user} data={{ ...noData, pendingFriendRequests: 2 }} />,
    );
    assert.ok(!markup.includes('data-slot="count-badge"'));
  });

  test("L50: a request waiting on you is a row above Friends, with an outlined Accept", () => {
    const markup = render(
      <MeHub
        user={user}
        data={{ ...noData, pendingFriendRequests: 5 }}
        extras={{
          ...EMPTY_ME_EXTRAS,
          friends: 2,
          requests: [
            { id: "r1", userId: "u2", displayName: "Rory", avatarUrl: null },
          ],
        }}
      />,
    );
    assert.ok(markup.indexOf("Rory") < markup.indexOf(">Friends</a>"));
    assert.ok(markup.includes("Wants to be friends"));
    assert.match(markup, /aria-label="Accept Rory"[^>]*>Accept</);
    // Four more than the row shows wait on Friends.
    assert.ok(textOf(markup).includes("2 friends · 4 more requests"));
    assert.ok(!html.includes("Wants to be friends"));
  });

  test("the avatar beside the name is hidden from assistive tech (no second reading)", () => {
    assert.match(html, /aria-hidden="true"><span>P<\/span>/);
  });

  test("no display name: the email stands in, once", () => {
    const bare = render(
      <MeHub user={{ id: "u2", email: "sam@example.test", displayName: "" }} />,
    );
    assert.match(bare, /<h1\b[^>]*>sam@example\.test<\/h1>/);
    assert.equal(bare.split("sam@example.test").length - 1, 1);
  });

  test("the loading shell draws the same heads and rows", () => {
    const shell = render(<MeHubShell />);
    assert.deepEqual(headsOf(shell), ["Friends", "Your taste", "Account"]);
    assert.ok(linksOf(shell).includes("Stamps -> /me/stamps"));
    // The same layout as the page, so nothing jumps when it lands.
    assert.match(shell, /data-slot="me-top" class="[^"]*lg:flex-row/);
    assert.match(shell, /data-slot="me-columns" class="[^"]*lg:grid-cols-3/);
  });
});

describe("Your taste (Shell-Home Me)", () => {
  test("HOM-36: the recap row names and opens the last complete month", () => {
    const markup = render(
      <MeTasteRows
        ratings={149}
        kinds={6}
        month={{ kind: "month", year: 2026, month: 11 }}
      />,
    );
    const text = textOf(markup);
    assert.ok(text.includes("November"));
    assert.ok(!text.includes("December"));
    assert.ok(linksOf(markup).includes("Your recap -> /recap?period=2026-11"));
    assert.ok(text.includes("149 ratings, check-ins included"));
    assert.ok(text.includes("6 kinds tried"));
  });

  test("before the reads land: plain rows, no numbers", () => {
    const markup = render(
      <MeTasteRows ratings={null} kinds={null} month={null} />,
    );
    assert.ok(!/\d/.test(textOf(markup)));
  });
});

describe("Me's Stamps page (HOM-35, LST-22)", async () => {
  const { MeStampsView } = await import("./MeStamps");
  const stamp = (kind: string, count: number) =>
    ({ kind, tier: 1, count }) as never;

  test('a "3 of 4" count, the stamps, no gold ring', () => {
    const markup = render(
      <MeStampsView
        stamps={[stamp("STYLES", 12), stamp("REGIONS", 5), stamp("RECIPES", 3)]}
        passport={null}
      />,
    );
    assert.match(textOf(markup), /3 of 4/);
    assert.equal(markup.match(/data-slot="recap-stamp"/g)?.length, 3);
    assert.doesNotMatch(markup, /gold/);
    assert.ok(!markup.includes('data-slot="me-passport"'));
  });

  test("no stamps yet: says what stamps are", () => {
    const markup = render(<MeStampsView stamps={[]} passport={null} />);
    assert.match(textOf(markup), /Stamps count new styles/);
    // PEOPLE-22, START-24: what each stamp needs, and somewhere to start.
    assert.equal(markup.match(/data-slot="me-stamp-locked"/g)?.length, 4);
    assert.match(markup, /aria-label="Not yet: 5 styles"/);
    assert.ok(
      linksOf(markup).some((link) =>
        link.endsWith("Find a drink to check in -> /search"),
      ),
    );
  });

  test("the Palate passport and its badges, from the viewer's ranked places", async () => {
    const { TooltipProvider } = await import("@/components/ui/tooltip");
    const markup = render(
      <TooltipProvider>
        <MeStampsView
          stamps={null}
          passport={[
            {
              id: "p1",
              band: 5,
              name: "A",
              countryCode: "US",
              region: "CA",
              primaryCategory: "bar",
            },
            {
              id: "p2",
              band: 4,
              name: "B",
              countryCode: "FR",
              region: "IDF",
              primaryCategory: "restaurant",
            },
          ]}
        />
      </TooltipProvider>,
    );
    assert.ok(markup.includes('data-slot="me-passport"'));
    assert.ok(textOf(markup).includes("Palate passport"));
    assert.ok(textOf(markup).includes("Badges"));
    // PEOPLE-20, FRESH-40: each badge says what earns it, at full contrast.
    const text = textOf(markup).replace(/\s+/g, " ");
    assert.match(text, /Globe trotter\s*Ranked places from 5\+ countries/);
    assert.match(text, /2 of 5/);
    assert.match(text, /2 more (kinds of place|bands) for /);
    assert.doesNotMatch(markup, /opacity-45|text-success/);
  });

  test("W3-4: the passport's numbers are real at first paint, plural-right, and say they count places", async () => {
    const { TooltipProvider } = await import("@/components/ui/tooltip");
    const place = (id: string, region: string) => ({
      id,
      band: 4,
      name: id,
      countryCode: "US",
      region,
      primaryCategory: "bar",
    });
    const markup = render(
      <TooltipProvider>
        <MeStampsView
          stamps={null}
          passport={[place("p1", "CA"), place("p2", "CA")]}
        />
      </TooltipProvider>,
    );
    const tile = (key: string) =>
      textOf(
        markup.match(
          new RegExp(`data-passport="${key}"[^>]*>([\\s\\S]*?)</div></div>`),
        )?.[1] ?? "",
      ).replace(/\s+/g, " ");
    // Not a count-up from 0: the static render already says 1.
    assert.match(tile("countries"), /1\s*country/);
    assert.match(tile("countries"), /Most visited: United States/);
    assert.match(tile("regions"), /1\s*state or area\b/);
    assert.ok(!/Regions|Countries/.test(textOf(markup)));
    assert.match(tile("kinds"), /1\s*kind of place/);
    assert.ok(textOf(markup).includes("The places on your lists"));
  });
});

// H-121 / F-93: the invite sheet (share-pages.test.tsx is another stream's;
// this bucket owns InviteFriendsCard but not that file, FR-19).
describe("InviteSheet content (H-121, F-93)", async () => {
  const { InviteSheetContent, inviteMailto } =
    await import("../share/InviteFriendsCard");
  const url = "https://cellar.example/invite/tok";
  const sheet = (canShare: boolean) =>
    render(
      <InviteSheetContent
        url={url}
        failed={false}
        canShare={canShare}
        onDone={() => {}}
        onRetry={() => {}}
        onReset={() => {}}
      />,
    );

  test("Done in the header, before the code", () => {
    const markup = sheet(false);
    const done = markup.search(/<button[^>]*>Done<\/button>/);
    assert.ok(done >= 0, "no Done button");
    assert.ok(done < markup.indexOf("QR code for"));
  });

  test("a More ways row even without the system share sheet, then Reset link", () => {
    const words = textOf(sheet(false));
    assert.equal(words.match(/More ways/g)?.length, 1);
    assert.ok(words.indexOf("More ways") < words.indexOf("Reset link"));
  });

  test("without a share sheet, More ways is an email carrying the link", () => {
    const mail = inviteMailto(url);
    assert.match(mail, /^mailto:\?subject=Join%20me/);
    assert.equal(
      new URL(mail).searchParams.get("body"),
      `Add me as a friend on Cellar Assistant: ${url}`,
    );
  });
});

describe("MeStampsView labels (FS-3)", async () => {
  const { MeStampsView } = await import("./MeStamps");
  test("each stamp's item fills its grid cell so its label cannot run into the next", () => {
    const markup = render(
      <MeStampsView
        stamps={
          [
            { kind: "STYLES", tier: 1, count: 12 },
            { kind: "RECIPES", tier: 1, count: 3 },
          ] as never
        }
        passport={null}
      />,
    );
    assert.match(markup, /<li class="flex w-full min-w-0 justify-center"/);
  });
});
