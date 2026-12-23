/**
 * `CellarTile`'s photo blurs in from its stored placeholder: the cellar grid,
 * Home's "Continue", Favourites and brand shelves all draw their photos
 * through it, and before this it took a URL alone — so on a slow network each
 * photo painted top-down over a flat surface with nothing behind it.
 *
 * Server-rendered on purpose: the point of the placeholder is that it is in
 * the first HTML, before any script runs.
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { renderToStaticMarkup } from "react-dom/server";
import { rgbaToThumbHash } from "thumbhash";
import { CellarTile } from "./CellarTile";

/** A 4×3 amber image, hashed and stored as the actor host stores it. */
const storedThumbHash = (): string => {
  const rgba = new Uint8Array(4 * 3 * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([200, 140, 40, 255], i);
  return `th:${btoa(String.fromCharCode(...rgbaToThumbHash(4, 3, rgba)))}`;
};

const tile = (photoPlaceholder: string | null) =>
  renderToStaticMarkup(
    <CellarTile
      name="Demo Ale"
      photoUrl="/demo-photo.jpg"
      photoPlaceholder={photoPlaceholder}
    />,
  );

describe("CellarTile — photo placeholder", () => {
  test("a stored ThumbHash is the photo's blurred background in the first HTML", () => {
    const html = tile(storedThumbHash());
    assert.match(
      html,
      /<img[^>]*background-image:url\(&quot;data:image\/png;base64,/,
    );
  });

  test("a legacy plaiceholder body still blurs in", () => {
    const html = tile("png;base64,iVBORw0KGgo=");
    assert.match(
      html,
      /background-image:url\(&quot;data:image\/png;base64,iVBORw0KGgo=/,
    );
  });

  test("no placeholder, no background", () => {
    assert.doesNotMatch(tile(null), /background-image/);
  });
});

describe("CellarTile — where it is (All bottles)", () => {
  test("the cellar takes the maker's line, on one line, its glyph unread", () => {
    const html = renderToStaticMarkup(
      <CellarTile name="Clos" maker="Demo Valley" where="Lake House" />,
    );
    assert.doesNotMatch(html, /Demo Valley/);
    assert.match(
      html,
      /data-slot="cellar-tile-where"[^>]*>\s*<svg[^>]*aria-hidden="true".*<span class="truncate">Lake House</,
    );
  });

  test("without it the maker's line is as it was", () => {
    const html = renderToStaticMarkup(
      <CellarTile name="Clos" maker="Demo Valley" />,
    );
    assert.doesNotMatch(html, /cellar-tile-where/);
    assert.match(html, /<span class="t-cap truncate[^"]*">Demo Valley<\/span>/);
  });
});

describe("CellarTile — anatomy (CEL-23, CEL-43, CEL-45)", () => {
  const html = (over: Partial<Parameters<typeof CellarTile>[0]> = {}) =>
    renderToStaticMarkup(
      <CellarTile
        name="Vigna Alta"
        year="2016"
        style="Barbera"
        maker="Cascina Tessaro"
        photoUrl="/p.jpg"
        heart={<button type="button">heart</button>}
        {...over}
      />,
    );

  test("FI2-23 (H5-160): a one-line name leaves no blank line above the meta", () => {
    // The board's `.tile .nm2` is height:auto (max two lines): the name
    // takes the lines it needs, so no reserved second line sits empty
    // between a short name and its meta. Bottom-aligned, the foot stays put.
    const out = html({ year: null, name: "Short" });
    const name = out.match(/<h3 class="([^"]*)"/);
    assert.ok(name, "the name is drawn");
    assert.doesNotMatch(name[1], /\bmin-h-/);
    assert.match(name[1], /\bline-clamp-2\b/);
    // No year: the style moves up, with no stray separator.
    assert.match(out, />Barbera</);
    assert.doesNotMatch(out, /> · Barbera</);
  });

  test("no outline; meta reads year · style, then the maker", () => {
    const out = html({ rating: 4 });
    assert.doesNotMatch(out, /<article[^>]*border-edge/);
    assert.ok(out.indexOf("2016 · Barbera") < out.indexOf("Cascina Tessaro"));
  });

  test("the heart is the foot's last mark, after the stars and score", () => {
    const out = html({ rating: 4 });
    const foot = out.slice(out.indexOf('data-slot="cellar-tile-foot"'));
    assert.ok(foot.indexOf("4.0") < foot.indexOf("heart"));
  });

  test("F-127 (FI2-9): a rated foot keeps the heart inside the tile", () => {
    const out = html({ rating: 4.5 });
    const foot = out.slice(out.indexOf('data-slot="cellar-tile-foot"'));
    // The board's tile foot: 75-wide stars (15 each), 6 apart, so stars,
    // score and the 44 heart fit a 171 tile; 18 stars pushed it out.
    assert.match(foot, /size-\[15px\]/);
    assert.doesNotMatch(foot, /size-\[18px\]/);
    assert.match(out, /data-slot="cellar-tile-foot" class="[^"]*\bgap-1\.5\b/);
    assert.match(
      foot,
      /class="[^"]*\brelative z-10 -mr-1\.5 ml-auto flex shrink-0\b/,
    );
  });

  test("V1-22: only the heart takes a tap over the tile's link, not its box's corners", () => {
    const foot = html({ rating: 4.5 });
    assert.match(
      foot,
      /class="pointer-events-none relative z-10[^"]*\*:pointer-events-auto"><button/,
    );
  });

  test("an unrated tile draws no stars: the foot holds just the heart", () => {
    const out = html({ rating: null });
    const foot = out.slice(out.indexOf('data-slot="cellar-tile-foot"'));
    assert.doesNotMatch(foot, /role="img"|Not rated/);
    assert.match(foot, /heart/);
  });

  test("a verdict slot stands in for the stars (H5-27)", () => {
    const out = html({
      rating: 4,
      verdict: <button type="button">rate</button>,
    });
    assert.match(out, /<button type="button">rate<\/button>/);
  });
});

test("CELLAR-3: a long note is cut to the tile's height", () => {
  const out = renderToStaticMarkup(
    <CellarTile name="Clos" wide={{ note: "word ".repeat(200) }} />,
  );
  assert.match(out, /<p class="t-quote[^"]*\bline-clamp-6\b/);
});

describe("VD-1: the name reads over any photo", () => {
  const out = renderToStaticMarkup(
    <CellarTile name="Vigna Alta" photoUrl="/p.jpg" rating={4.5} />,
  );
  const caption = /<div class="([^"]*)"><h3/.exec(out)?.[1] ?? "";
  const contrastOnWhite = (black: number) => {
    const channel = 1 - black;
    const light =
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    return 1.05 / (light + 0.05);
  };

  test("the fade is the caption's own, 4.5:1 for white over white where the name starts", () => {
    const via = Number(/via-black\/(\d+)/.exec(caption)?.[1]) / 100;
    assert.ok(contrastOnWhite(via) >= 4.5, `via-black/${via * 100}`);
    // It reaches that 40 px below the caption's top; the name starts at 44.
    assert.match(caption, /via-\[calc\(100%-2\.5rem\)\]/);
    assert.match(caption, /\bpt-11\b/);
  });

  test("the caption stays unpositioned, so the link still covers the tile (OWNER-1)", () => {
    assert.doesNotMatch(caption, /\b(relative|absolute|isolate)\b|@container/);
  });

  test("the heart's outline is the light one in both themes", () => {
    assert.match(caption, /\[--ca-glyph:var\(--ca-on-glass\)\]/);
  });
});

test("VD-2: a tile too narrow for stars, score and heart drops the score", () => {
  const out = renderToStaticMarkup(<CellarTile name="Clos" rating={4.5} />);
  assert.match(out, /<article[^>]*@container\/tile/);
  assert.match(out, /@max-\[9\.5rem\]\/tile:hidden[^"]*">4\.5</);
});

describe("V1-21: a photo that does not load", () => {
  // Last in the file: the tests above render without a DOM.
  before(() => {
    GlobalRegistrator.register({ url: "http://localhost/" });
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
  });
  after(() => GlobalRegistrator.unregister());

  test("leaves the plain plate, not a broken image; a new photo is tried again", async () => {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const draw = (photoUrl: string) =>
      act(async () =>
        root.render(<CellarTile name="Demo Ale" photoUrl={photoUrl} />),
      );
    await draw("/gone.jpg");
    const photo = host.querySelector("img");
    assert.ok(photo);
    await act(async () => {
      photo.dispatchEvent(new Event("error"));
    });
    assert.equal(host.querySelector("img"), null);
    assert.match(host.textContent ?? "", /Demo Ale/);
    await draw("/new.jpg");
    assert.ok(host.querySelector("img"));
    await act(async () => root.unmount());
    host.remove();
  });
});
