/**
 * X17's public pages, rendered on the server as a signed-out viewer gets
 * them: what is on them, and — as much — what is not. The data shapes are
 * the anonymous `shared*` reads'.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { APP_PITCH } from "@/components/shell/shell-copy";
import { inviteShareRequest } from "./InviteFriendsCard";
import { acceptFailureCopy, InviteHero, inviteCopy } from "./InviteHero";
import { recipeDescription, tierListDescription } from "./metadata";
import {
  SharedItemView,
  sharedItemStyle,
  sharedItemSubtitle,
} from "./SharedItemView";
import { SharedNotFound } from "./SharedNotFound";
import {
  formatAmount,
  recipeFacts,
  SharedRecipeView,
  safeImageUrl,
} from "./SharedRecipeView";
import { displayLocation, SharedTierListView } from "./SharedTierListView";
import { ShareFrame } from "./ShareFrame";

const entry = (
  id: string,
  band: number,
  position: number,
  extra: Partial<{
    name: string | null;
    notes: string | null;
    entryType: string;
    imageUrl: string | null;
    location: string | null;
    category: string | null;
    streetAddress: string | null;
  }> = {},
) => ({
  id,
  band,
  position,
  notes: null,
  entryType: "BEER",
  name: `Beer ${id}`,
  location: null,
  imageUrl: null,
  ...extra,
});

describe("ShareFrame", () => {
  test("sign-in and sign-up both come back to the page", () => {
    const html = renderToStaticMarkup(
      <ShareFrame
        canonicalPath="/tier-lists/abc"
        cta="Join"
        pitch="Rank what you drink, too."
      >
        <p>content</p>
      </ShareFrame>,
    );
    assert.match(html, /href="\/sign-in\?returnTo=%2Ftier-lists%2Fabc"/);
    assert.match(html, /href="\/sign-up\?returnTo=%2Ftier-lists%2Fabc"/);
    assert.match(html, />Join</);
    assert.match(html, />Rank what you drink, too\.</);
    assert.match(html, />Sign in</);
    // No tab bar: there is no app to navigate yet.
    assert.doesNotMatch(html, /data-slot="tab-bar"/);
  });
});

describe("X21: a main landmark, the skip link's target", () => {
  test("the share frame's content is the page's main", () => {
    const html = renderToStaticMarkup(
      <ShareFrame canonicalPath="/tier-lists/abc" cta="Join">
        <p>content</p>
      </ShareFrame>,
    );
    assert.equal(html.match(/<main\b/g)?.length, 1);
    assert.match(html, /<main[^>]*id="main-content"[^>]*tabindex="-1"/i);
  });

  test("so is a shared link's not-found message, which has no frame", () => {
    const html = renderToStaticMarkup(<SharedNotFound />);
    assert.match(html, /<main[^>]*id="main-content"/);
  });

  test("LST-68: a list's gone link per Social-Lists shared-gone", () => {
    const html = renderToStaticMarkup(<SharedNotFound noun="list" />);
    // The title in the large light style, the one line under it.
    assert.match(
      html,
      /<h1 class="[^"]*\bt-title\b[^"]*font-light[^"]*">Can’t open this list<\/h1>/,
    );
    assert.match(html, /It’s gone, or it isn’t shared with you\./);
    assert.ok(html.includes(APP_PITCH), "START-30: what the app is");
    // Sign in sits in the top bar, outlined; the body has no button.
    const [top, body] = html.split("<main");
    assert.match(top ?? "", /href="\/sign-in"[^>]*>Sign in</);
    assert.match(top ?? "", /border/);
    assert.doesNotMatch(body ?? "", /Sign in/);
    // The glyph in a disc, not the search-x of the app's not-found.
    assert.match(html, /rounded-full bg-card/);
  });
});

describe("SharedTierListView", () => {
  test("a country enum in an entry's location reads as words, as in the app", () => {
    assert.equal(displayLocation("UNITED_STATES"), "United States");
    assert.equal(
      displayLocation("Sonoma, UNITED_STATES"),
      "Sonoma, United States",
    );
    // A place's two-letter code and free text pass through untouched.
    assert.equal(displayLocation("Madison, WI, US"), "Madison, WI, US");
    assert.equal(displayLocation("Champagne"), "Champagne");
  });

  test("START-21: a place gives its kind and street, and opens in maps", () => {
    const places = renderToStaticMarkup(
      <SharedTierListView
        name="Madison"
        description={null}
        listType="place"
        ownerDisplayName="Riley"
        entries={[
          entry("p", 5, 0, {
            entryType: "PLACE",
            name: "The Wine Bar",
            category: "wine_bar",
            streetAddress: "12 State St",
            location: "Madison, WI, US",
          }),
          // One its creator alone can see: the row stays as it was.
          entry("own", 4, 0, { entryType: "PLACE", name: null }),
        ]}
        itemCount={2}
        moreCount={0}
      />,
    );
    assert.match(places, /Wine bar · 12 State St, Madison, WI, US/);
    const links = [...places.matchAll(/<a [^>]*>/g)].map((m) => m[0]);
    assert.equal(links.length, 1, "only the public place opens in maps");
    const link = links[0] ?? "";
    assert.ok(
      link.includes(
        `query=${encodeURIComponent("The Wine Bar, 12 State St, Madison, WI, US")}"`,
      ),
      link,
    );
    // Nothing says who shared the list, nor where the tap came from.
    assert.doesNotMatch(link, /Riley/);
    assert.match(link, /rel="noopener noreferrer"/);
    assert.match(places, />Unavailable</);
  });

  const html = renderToStaticMarkup(
    <SharedTierListView
      name="Fridge beers"
      description="What I keep cold"
      listType="beer"
      ownerDisplayName="Riley"
      entries={[
        entry("b", 5, 1),
        entry("a", 5, 0, {
          notes: "crisp",
          imageUrl: "https://files.example/a.jpg",
        }),
        entry("p", 3, 0, { entryType: "PLACE", name: "Corner Bar" }),
        entry("u", 0, 0),
      ]}
      itemCount={6}
      moreCount={2}
    />,
  );

  test("title, author and the bands in board order", () => {
    assert.match(html, />Fridge beers</);
    assert.match(html, />Riley · 6 beers</);
    assert.match(html, />Ranked beers</);
    const order = ["Outstanding", "Good", "Unrated"].map((label) =>
      html.indexOf(`aria-label="${label}"`),
    );
    assert.ok(order.every((index) => index >= 0));
    assert.deepEqual(
      [...order].sort((x, y) => x - y),
      order,
    );
  });

  test("derived ranks, notes and photos", () => {
    assert.ok(html.indexOf("Beer a") < html.indexOf("Beer b"));
    assert.match(html, /“crisp”/);
    assert.match(
      html,
      /src="\/_next\/image\?url=https%3A%2F%2Ffiles\.example%2Fa\.jpg&amp;w=\d+/,
    );
    assert.match(html, />Corner Bar</);
    assert.match(html, /And 2 more/);
  });

  test("nothing to edit, rank or reveal", () => {
    for (const absent of [
      /Arrange/,
      /Add entry/,
      /Insights/,
      /aria-label="Edit/,
    ]) {
      assert.doesNotMatch(html, absent);
    }
  });
});

describe("SharedItemView", () => {
  const props = {
    type: "WINE" as const,
    name: "Ridge Monte Bello",
    maker: "Ridge Vineyards",
    description: "Cabernet from the Santa Cruz Mountains.",
    country: "US",
    attributes: {
      vintage: "2016-01-01",
      style: "RED",
      variety: "CABERNET_SAUVIGNON",
      region: "Santa Cruz Mountains",
    },
    imageUrl: null,
    scoreAverage: 4.5,
    scoreCount: 12,
  };
  const html = renderToStaticMarkup(<SharedItemView {...props} />);

  test("name, facts and everyone's score", () => {
    assert.match(html, /Monte Bello/);
    // START-20: who made it leads the facts line; none, no stray dot.
    assert.match(html, />Ridge Vineyards · 2016/);
    assert.match(
      renderToStaticMarkup(<SharedItemView {...props} maker={null} />),
      />2016/,
    );
    assert.match(html, /2016/);
    assert.match(html, /Santa Cruz Mountains/);
    assert.match(html, />Wine · Red</);
    assert.equal(sharedItemStyle({ style: "PALE_ALE" }), "Pale ale");
    assert.equal(sharedItemStyle({ style: "IPA, hazy" }), "IPA");
    assert.equal(sharedItemStyle({}), "");
    assert.match(html, /aria-label="People rate it 4\.5 out of 5, 12 ratings"/);
  });

  test("the subtitle reads the shared, unaliased style", () => {
    const subtitle = sharedItemSubtitle(
      "BEER",
      { name: "x", country: null },
      { style: "IPA", vintage: null },
    );
    assert.match(subtitle, /ipa/i);
  });

  test("no score line before anyone has rated it", () => {
    const unrated = renderToStaticMarkup(
      <SharedItemView {...props} scoreAverage={null} scoreCount={0} />,
    );
    assert.doesNotMatch(unrated, /data-slot="public-rating"/);
  });
});

describe("SharedRecipeView", () => {
  const props = {
    name: "Negroni",
    description: null,
    type: "cocktail",
    difficultyLevel: 1,
    prepTimeMinutes: 3,
    servingSize: 1,
    imageUrl: "javascript:alert(1)",
    ingredients: [
      { name: "Campari", quantity: 1, unit: "oz", isOptional: false },
      { name: "Orange peel", quantity: null, unit: null, isOptional: true },
    ],
    instructions: [{ stepNumber: 1, text: "Stir with ice." }],
  };
  const html = renderToStaticMarkup(<SharedRecipeView {...props} />);

  test("ingredients, method and the facts line", () => {
    assert.match(html, />Negroni</);
    assert.match(html, />Cocktail · 3 min · Very Easy · Serves 1</);
    assert.match(html, /Campari/);
    assert.match(html, />1 oz</);
    assert.match(html, /· optional/);
    assert.match(html, />Stir with ice\.</);
  });

  test("a free-text image URL that is not a web URL is never rendered", () => {
    assert.doesNotMatch(html, /javascript:/);
    assert.equal(safeImageUrl("javascript:alert(1)"), null);
    assert.equal(safeImageUrl("not a url"), null);
    assert.equal(
      safeImageUrl("https://img.example/n.jpg"),
      "https://img.example/n.jpg",
    );
  });

  test("amounts: fractions as glyphs, units kept", () => {
    assert.equal(formatAmount(1.5, "oz"), "1½ oz");
    assert.equal(formatAmount(0.25, "cup"), "¼ cup");
    assert.equal(formatAmount(30, "ml"), "30 ml");
    assert.equal(formatAmount(null, "dash"), "dash");
    assert.equal(formatAmount(2, null), "2");
    assert.equal(
      recipeFacts({ type: "food", prepTimeMinutes: null, servingSize: 4 }),
      "Food · Serves 4",
    );
  });
});

describe("invites", () => {
  test("one sentence per state, naming the inviter", () => {
    assert.match(inviteCopy("Riley", "SIGNED_OUT").title, /Riley invited you/);
    assert.match(inviteCopy("Riley", "CAN_ACCEPT").title, /to be friends/);
    assert.match(inviteCopy("Riley", "ALREADY_FRIENDS").title, /already/);
    assert.match(inviteCopy("Riley", "ACCEPTED").title, /are friends/);
    assert.match(inviteCopy("Riley", "OWN_INVITE").title, /your invite link/);
  });

  test("a failed accept says what to do, never the actor's message", () => {
    // A link reset between opening the page and tapping Add.
    const gone = acceptFailureCopy("Riley", { code: "NOT_FOUND" });
    assert.match(gone, /doesn't work any more/);
    assert.match(gone, /Ask Riley for a new one/);
    assert.doesNotMatch(gone, /has no row|UserActor/);
    assert.match(
      acceptFailureCopy("Riley", { code: "TRANSPORT" }),
      /connection/,
    );
    assert.equal(
      acceptFailureCopy("Riley", { code: "CONFLICT" }),
      "Couldn't add Riley just now. Try again.",
    );
  });

  test("the hero marks a friendship with a check", () => {
    const friends = renderToStaticMarkup(
      <InviteHero name="Riley" avatarUrl={null} state="ACCEPTED" />,
    );
    const pending = renderToStaticMarkup(
      <InviteHero name="Riley" avatarUrl={null} state="CAN_ACCEPT" />,
    );
    assert.match(friends, /bg-success/);
    assert.doesNotMatch(pending, /bg-success/);
  });

  test("the share sheet carries the invite URL", () => {
    assert.deepEqual(inviteShareRequest("https://cellar.example", "tok"), {
      url: "https://cellar.example/invite/tok",
      title: "Join me on Cellar Assistant",
      text: "Add me as a friend on Cellar Assistant:",
    });
  });
});

describe("preview text", () => {
  test("a tier list names its author and top three", () => {
    assert.equal(
      tierListDescription({
        ownerDisplayName: "Riley",
        entries: [
          { band: 5, position: 0, name: "A" },
          { band: 4, position: 0, name: "B" },
          { band: 4, position: 1, name: "C" },
          { band: 3, position: 0, name: "D" },
        ],
      }),
      "A ranked list by Riley: #1 A, #2 B, #3 C.",
    );
    assert.equal(
      tierListDescription({ ownerDisplayName: null, entries: [] }),
      "A ranked list on Cellar Assistant.",
    );
  });

  test("a recipe says what it is made with when it has no description", () => {
    assert.equal(
      recipeDescription({
        description: null,
        ingredients: [{ name: "Gin" }, { name: null }, { name: "Campari" }],
      }),
      "Made with Gin, Campari.",
    );
  });
});

/**
 * The og cards run on the server only, through satori, which calls every
 * function component itself. A component from a `"use client"` module is a
 * client reference there, and calling one throws ("Attempted to call the
 * default export of … Icon.mjs from the server"), so the card route answers
 * 200 with no body and the link shows no preview. That shipped once, with
 * lucide-react's icons in `og-cards.tsx`. This walks the cards' whole import
 * graph, packages included, and fails on any `"use client"` module.
 */
const SRC = fileURLToPath(new URL("../..", import.meta.url));

/**
 * What satori renders: the cards, and everything they import. The routes
 * also import helpers from the page views (`recipeFacts`,
 * `sharedItemSubtitle`), whose modules import icons for the pages; importing
 * those is harmless, since nothing there is called as a component.
 */
const ENTRIES = ["components/share/og-cards.tsx"];

/** Packages the routes need that cannot reach a client module: not walked. */
const SKIP = /^(next|react|react-dom|graphql|gql\.tada|urql|@urql\/|node:)/;

const IMPORT =
  /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/g;

/** A bare package's ESM entry, as Next's bundler picks it (`module`). */
const packageEntry = (specifier: string, from: string): string | null => {
  const name = specifier.startsWith("@")
    ? specifier.split("/").slice(0, 2).join("/")
    : (specifier.split("/")[0] ?? specifier);
  if (name !== specifier) return null;
  try {
    const manifest = Bun.resolveSync(`${name}/package.json`, dirname(from));
    const { module } = JSON.parse(readFileSync(manifest, "utf8")) as {
      module?: string;
    };
    return module === undefined ? null : join(dirname(manifest), module);
  } catch {
    return null;
  }
};

const resolve = (specifier: string, from: string): string | null => {
  const local = specifier.startsWith("@/") || specifier.startsWith(".");
  if (!local) {
    const entry = packageEntry(specifier, from);
    if (entry !== null) return entry;
  }
  const spec = specifier.startsWith("@/")
    ? `${SRC}${specifier.slice(2)}`
    : specifier;
  try {
    return Bun.resolveSync(spec, dirname(from));
  } catch {
    return null;
  }
};

const clientModules = (entry: string): string[] => {
  const seen = new Set<string>();
  const found: string[] = [];
  const stack = [entry];
  while (stack.length > 0) {
    const file = stack.pop() ?? "";
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(m?[jt]sx?|cjs)$/.test(file)) continue;
    const source = readFileSync(file, "utf8");
    const head = source
      .replace(
        /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/|["']use strict["'];?|\s)*/,
        "",
      )
      .slice(0, 20);
    if (/^["']use client["']/.test(head)) {
      found.push(file.replace(SRC, "src/"));
      continue;
    }
    for (const match of source.matchAll(IMPORT)) {
      const specifier = match[1] ?? "";
      if (SKIP.test(specifier)) continue;
      const next = resolve(specifier, file);
      if (next !== null) stack.push(next);
    }
  }
  return found;
};

describe("the og cards import no client module", () => {
  for (const entry of ENTRIES) {
    test(entry, () => {
      assert.deepEqual(clientModules(`${SRC}${entry}`), []);
    });
  }
});
