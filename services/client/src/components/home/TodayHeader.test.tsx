/**
 * Home's greeting takes the shell's viewer, read from the saved profile, over
 * the session's name, which can be a minute old (PEOPLE-3), and greets
 * without a name when all there is is a code (START-9).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ShellViewerContext } from "@/components/app/overlays/ShellViewer";

let header: Record<string, unknown> = {};
mock.module("@/components/search/useHasMounted", () => ({
  useHasMounted: () => true,
}));
mock.module("@/components/app/TabBar", () => ({ MeAvatar: () => null }));
mock.module("@/components/shell/DesktopHeader", () => ({
  DesktopHeaderContent: (props: Record<string, unknown>) => {
    header = props;
    return null;
  },
}));

const { TodayHeader } = await import("./TodayHeader");

const heading = (session: string | undefined, saved?: string) =>
  renderToStaticMarkup(
    <ShellViewerContext.Provider value={{ displayName: saved }}>
      <TodayHeader displayName={session} />
    </ShellViewerContext.Provider>,
  )
    .match(/<h1[^>]*>(.*?)<\/h1>/)?.[1]
    ?.split(/<[^>]+>/)
    .join("");

describe("TodayHeader's name", () => {
  test("the saved name wins; the session's stands in until it is here", () => {
    assert.match(heading("Old", "New") ?? "", /^Good \w+, New$/);
    assert.match(heading("Old") ?? "", /^Good \w+, Old$/);
  });

  test("a code is nobody's name", () => {
    assert.match(heading("member-c38853") ?? "", /^Good \w+$/);
  });

  test("the loading shell, given no name, greets with none", () => {
    assert.match(heading(undefined, "New") ?? "", /^Good \w+$/);
  });
});

test("from md the count's 36 px door is beside the greeting, not a third of the header under it (R-578)", () => {
  renderToStaticMarkup(<TodayHeader desktopLine="225 bottles" />);
  assert.equal(header.meta, undefined);
  assert.ok(renderToStaticMarkup(<>{header.beside}</>).includes("225 bottles"));
});
