/**
 * The capture ask sheets as drawn (fix round capask): F-27 Which one?'s head,
 * F-29 What is it?, F-30 the Photos sheet's Done, F-28 the not-yours sheet.
 * The sheet chrome is stubbed to render inline, so the markup is the body.
 */
import { describe, expect, mock, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/add",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/app/BottomSheet", () => ({
  BottomSheet: (props: {
    title: string;
    hideTitle?: boolean;
    children?: ReactNode;
    footer?: ReactNode;
  }) => (
    <section data-title={props.title} data-hide-title={props.hideTitle}>
      {props.children}
      <footer>{props.footer}</footer>
    </section>
  ),
}));

const { KindSheet, KIND_SHEET_ORDER } = await import("./KindSheet");
const { PhotosSheet } = await import("./PhotosSheet");
const { NotYoursSheet } = await import("./NotYoursSheet");
const { WhichOneSheet } = await import("./WhichOneSheet");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  renderToStaticMarkup(<Provider value={client}>{node}</Provider>);
const noop = () => {};

/** F-189: the head's title, light like every sheet title (`.sheet .t-title`). */
const askTitleClass = (html: string): string =>
  html.match(/<p[^>]*data-slot="ask-title"[^>]*class="([^"]*)"/)?.[1] ?? "";

describe("Which one? (F-27, FI1-5)", () => {
  const html = render(
    <WhichOneSheet
      open
      onOpenChange={noop}
      onboardingId="o-1"
      photo="data:image/png;base64,AA=="
      read={{ itemType: "SPIRIT", maker: "Arcos", name: "Reposado" }}
    />,
  );

  test("the head names what the strip read, never 'No name read'", () => {
    expect(html).not.toContain("No name read");
    expect(html).toContain("Spirit · Arcos");
    expect(html).toContain("Read from the label");
  });

  test("photo left of the title, the title drawn in the head", () => {
    const head = html.slice(html.indexOf('data-slot="ask-head"'));
    expect(head.indexOf("<img")).toBeLessThan(head.indexOf("Which one?"));
    expect(html).toContain('data-hide-title="true"');
  });

  test("the title is light, not bold (F-189)", () => {
    expect(askTitleClass(html)).toContain("font-light");
  });
});

describe("What is it? (F-29, FI1-18)", () => {
  const html = render(
    <KindSheet
      open
      onOpenChange={noop}
      photo="data:image/png;base64,AA=="
      name="House Reserve"
      onPick={noop}
    />,
  );

  test("Couldn't tell from the label, photo left of the title", () => {
    expect(html).toContain("Couldn’t tell from the label");
    const head = html.slice(html.indexOf('data-slot="ask-head"'));
    expect(head.indexOf("<img")).toBeLessThan(head.indexOf("What is it?"));
  });

  test("the title is light, not bold (F-189)", () => {
    expect(askTitleClass(html)).toContain("font-light");
  });

  test("the board's kind order, ink glyphs", () => {
    expect(KIND_SHEET_ORDER).toEqual([
      "BEER",
      "WINE",
      "SPIRIT",
      "COFFEE",
      "TEA",
      "SAKE",
    ]);
    const words = [...html.matchAll(/<span class="t-head">(\w+)<\/span>/g)].map(
      (match) => match[1],
    );
    expect(words).toEqual(["Beer", "Wine", "Spirit", "Coffee", "Tea", "Sake"]);
    const glyphs = [...html.matchAll(/<svg[^>]*data-slot="type-glyph"[^>]*>/g)];
    expect(glyphs).toHaveLength(6);
    for (const glyph of glyphs) {
      expect(glyph[0]).toContain("text-glyph");
    }
  });
});

describe("the Photos sheet (F-30, FI1-19)", () => {
  test("Done is the solid sheet primary", () => {
    const html = render(
      <PhotosSheet
        open
        onOpenChange={noop}
        entries={[{ id: "a", status: "reading" }]}
        onFinish={noop}
        onAddNew={noop}
        onUndo={noop}
        onRetake={noop}
        onDone={noop}
      />,
    );
    const done = html.match(/<button[^>]*>Done<\/button>/)?.[0] ?? "";
    expect(done).toContain('data-variant="default"');
  });
});

describe("the not-yours sheet (F-28, FI1-6, W1-12)", () => {
  const html = render(
    <NotYoursSheet
      sheet={{
        title: "Wine Rack is Sam’s",
        body: "Only Sam adds bottles here.",
        addText: "Add to Home Cellar",
        addHref: "/add?cellar=c-mine",
      }}
      closeHref="/cellars/c-1"
    />,
  );

  test("Close keeps a boundary, in ink", () => {
    const close = html.match(/<a[^>]*>Close<\/a>/)?.[0] ?? "";
    expect(close).toContain('data-variant="outline"');
    expect(close).toContain("text-ink");
  });

  test("the solid spans the sheet", () => {
    const add = html.match(/<a[^>]*>Add to Home Cellar<\/a>/)?.[0] ?? "";
    expect(add).toContain("w-full");
  });
});
