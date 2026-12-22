/**
 * The content parts (F2b): their pure helpers, and the one class each part
 * promises (gold only for the owner's verdict, ink-2 for everyone else's).
 * Markup only: interaction is the kit page's to show.
 *
 *   bun test --isolate src/components/app/parts
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { stripTags } from "@/test-support/markup";
import { initialsOf } from "../UserAvatar";
import { BandSheetContent, bandCount } from "./BandSheet";
import { barShares } from "./Chart";
import { countLine } from "./CountStrip";
import { parseDecimal } from "./Field";
import { HistoryList, HistoryRow } from "./HistoryRow";
import { BANDS, bandName, RankChip } from "./Rank";
import { bandAt, bandStarts, indexAtFraction, Scrubber } from "./Scrubber";
import { formatKitScore, PublicRating, Stars } from "./Stars";
import { StatCell, StatStrip, StatTile } from "./StatTile";

const html = (node: React.ReactNode) => renderToStaticMarkup(node);

describe("Stars", () => {
  test("the owner's stars are gold; someone else's are ink-2", () => {
    assert.match(html(<Stars value={4} />), /text-gold/);
    const other = html(<Stars value={4} tone="other" />);
    assert.match(other, /text-ink-2/);
    assert.doesNotMatch(other, /text-gold/);
  });
  test("named as a sentence, filled by fraction", () => {
    const m = html(<Stars value={3.5} />);
    assert.match(m, /role="img"/);
    assert.match(m, /data-fraction="0.5"/);
  });
  test("one decimal for the score", () => {
    assert.equal(formatKitScore(4), "4.0");
    assert.equal(formatKitScore(4.25), "4.3");
  });
  test("public rating: value and count, nothing when unrated", () => {
    const m = html(<PublicRating value={4.7} count={240} />);
    assert.match(m, /4.7/);
    assert.match(m, /\(240\)/);
    assert.equal(html(<PublicRating value={null} count={0} />), "");
  });
});

describe("Rank", () => {
  test("five bands, best first, in the kit's words", () => {
    assert.deepEqual(
      BANDS.map((b) => b.name),
      ["Outstanding", "Very good", "Good", "Mediocre", "Bad"],
    );
    assert.equal(bandName(3), "Good");
  });
  test("a rank chip says its band to a reader; the crown only on #1", () => {
    const m = html(<RankChip rank={1} band={5} crown />);
    assert.match(m, /#?1/);
    assert.match(m, /Outstanding/);
    assert.match(m, /text-gold/);
    assert.doesNotMatch(html(<RankChip rank={6} band={4} />), /text-gold/);
  });
});

describe("Scrubber helpers", () => {
  const bands = [
    { band: 5, count: 2 },
    { band: 4, count: 0 },
    { band: 3, count: 3 },
  ] as const;
  test("bandAt: which band holds a rank", () => {
    assert.equal(bandAt(bands, 0), 5);
    assert.equal(bandAt(bands, 1), 5);
    assert.equal(bandAt(bands, 2), 3);
    assert.equal(bandAt(bands, 99), 3);
  });
  test("bandStarts skips empty bands", () => {
    assert.deepEqual(bandStarts(bands), [0, 2]);
  });
  test("indexAtFraction clamps to the rail", () => {
    assert.equal(indexAtFraction(5, -1), 0);
    assert.equal(indexAtFraction(5, 0.5), 2);
    assert.equal(indexAtFraction(5, 1), 4);
    assert.equal(indexAtFraction(0, 0.5), 0);
  });
  test("LST-5: the thumb is a round grip with no number; the rank is the value text", () => {
    const m = html(
      <Scrubber bands={bands} value={3} onValueChange={() => undefined} />,
    );
    const thumb =
      /data-slot="scrubber-thumb"[^>]*>([\s\S]*?)<\/span><\/div>/.exec(m);
    assert.ok(thumb, "no thumb");
    assert.match(m, /data-slot="scrubber-thumb"[^>]*rounded-full/);
    assert.doesNotMatch(stripTags(thumb[1] ?? ""), /\d/);
    assert.match(m, /aria-valuetext="#4, Good"/);
  });
});

describe("Field", () => {
  test("a decimal takes a comma or a point", () => {
    assert.equal(parseDecimal("8,2"), 8.2);
    assert.equal(parseDecimal(" 6.25 "), 6.25);
    assert.equal(parseDecimal("8."), null);
    assert.equal(parseDecimal("abc"), null);
  });
});

describe("Count strip", () => {
  test("how many, in what order, and how many match", () => {
    assert.equal(countLine(240, "bottles", "A–Z"), "240 bottles · A–Z");
    assert.equal(
      countLine(1240, "bottles", "A–Z", 12),
      "12 of 1,240 bottles · A–Z",
    );
  });
});

describe("Chart", () => {
  test("bar shares are fractions of the tallest; zeros stay zero", () => {
    assert.deepEqual(barShares([0, 2, 4]), [0, 0.5, 1]);
    assert.deepEqual(barShares([0, 0]), [0, 0]);
  });
});

describe("Avatar initials", () => {
  test("two letters, first and last word; one for a single word", () => {
    assert.equal(initialsOf("Maya Chen"), "MC");
    assert.equal(initialsOf("Omar  Haddad"), "OH");
    assert.equal(initialsOf("Test"), "T");
  });
});

describe("History and stats", () => {
  test("the owner's row is gold; others are glyph", () => {
    const m = html(
      <HistoryList>
        <HistoryRow glyph={<svg />} date="Mar 3" owner>
          You rated it
        </HistoryRow>
      </HistoryList>,
    );
    assert.match(m, /<ol/);
    assert.match(m, /text-gold/);
  });
  test("a stat tile is the number in t-score over its label", () => {
    const m = html(<StatTile value="240" label="Bottles" />);
    assert.match(m, /t-score[^>]*>240/);
    assert.match(m, /Bottles/);
  });
  // HOM-33: Me's numbers are one strip, not four tiles.
  test("a strip is one card of cells, number over noun", () => {
    const m = html(
      <StatStrip>
        <StatCell value={225} label="items" />
        <StatCell value={300} label="check-ins" />
      </StatStrip>,
    );
    assert.equal(m.match(/data-slot="stat-strip"/g)?.length, 1);
    assert.equal(m.match(/data-slot="stat-cell"/g)?.length, 2);
    assert.match(m, /225<\/span><span[^>]*>items/);
    assert.doesNotMatch(m, /stat-tile/);
  });
});

describe("BandSheet (pour #848)", () => {
  const sheet = (over: Partial<Parameters<typeof BandSheetContent>[0]> = {}) =>
    html(
      <BandSheetContent
        open
        onOpenChange={() => {}}
        subject="Sencha"
        rank={3}
        band={4}
        listName="Teas"
        listType="tea"
        counts={{ 5: 1, 4: 9 }}
        onChoose={() => {}}
        onRemove={() => {}}
        {...over}
      />,
    );

  test("A5: each band's count carries its noun, and the row is named by it", () => {
    assert.equal(bandCount(1, "BEER"), "1 beer");
    assert.equal(bandCount(1240, ""), "1,240 drinks");
    assert.equal(bandCount(2, "place"), "2 places");
    const markup = sheet();
    assert.match(markup, /aria-label="Outstanding, 1 tea"/);
    assert.match(markup, /aria-label="Very good, 9 teas, Sencha is here"/);
    assert.match(markup, />9 teas</);
    assert.match(markup, /aria-label="Bad, 0 teas"/);
  });

  test("A4: Remove from list is an outlined danger button", () => {
    const remove =
      /<button[^>]*data-slot="band-sheet-remove"[^>]*class="([^"]*)"|<button[^>]*class="([^"]*)"[^>]*data-slot="band-sheet-remove"/.exec(
        sheet(),
      );
    assert.ok(remove, "no Remove button");
    const classes = remove[1] ?? remove[2] ?? "";
    assert.match(classes, /\bborder-destructive\b/);
    assert.match(classes, /\btext-destructive\b/);
    assert.match(classes, /\bw-full\b/);
  });
});
