/**
 * The Finished diary's row (H5-78; Cellars-Shelves `finished`): CEL-32 keeps
 * the year out of the name, CEL-34 draws the shared row: one tonal panel
 * parted by hairlines, the rating leading the meta, a chevron per row.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { renderToStaticMarkup } from "react-dom/server";
import { textOf } from "@/test-support/markup";

mock.module("next/image", () => ({
  default: () => <span data-next-image="photo" />,
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, prefetch: () => {}, refresh: () => {} }),
  usePathname: () => "/cellars/c1/items",
  useSearchParams: () => new URLSearchParams(),
}));

const { DiaryRow, FinishedDiary } = await import("./FinishedDiary");
type Entry = Parameters<typeof DiaryRow>[0]["entry"];

const entry = (score: number | null): Entry =>
  ({
    id: "b1",
    emptyAt: "2026-03-03T12:00:00Z",
    openAt: null,
    log: null,
    cell: {
      type: "WINE",
      item: {
        id: "b1",
        itemId: "w1",
        name: "Demo Reserva",
        vintage: "2015",
        myScore: score,
      },
      bottle: { openAt: null, emptyAt: "2026-03-03T12:00:00Z" },
    },
  }) as unknown as Entry;

const html = (score: number | null) =>
  renderToStaticMarkup(
    <DiaryRow cellarId="c1" entry={entry(score)} timeZone="UTC" />,
  );

describe("FinishedDiary row (CEL-32, CEL-34)", () => {
  test("the name alone; the year goes in the meta", () => {
    const out = html(4.5);
    assert.match(out, /<a[^>]*>Demo Reserva<\/a>/);
    assert.doesNotMatch(out, /2015 Demo Reserva/);
    assert.match(
      textOf(out.slice(out.indexOf('data-slot="diary-meta"'))),
      /2015 · Finished Mar 3/,
    );
  });

  test("the rating leads the meta as 4.5 ★, and nothing trails the row but a chevron", () => {
    const out = html(4.5);
    const meta = out.slice(out.indexOf('data-slot="diary-meta"'));
    assert.ok(meta.indexOf("4.5") < meta.indexOf("2015"));
    assert.match(meta, /data-slot="diary-rating"/);
    assert.doesNotMatch(meta.slice(0, meta.indexOf("2015")), /·/);
    assert.match(out, /lucide-chevron-right/);
  });

  test("an unrated bottle's meta has no rating", () => {
    assert.doesNotMatch(html(null), /data-slot="diary-rating"/);
  });
});

describe("a row while selecting (Select-phone finished-view)", () => {
  test("has its box in the chevron's place, and no link to leave by", () => {
    const out = renderToStaticMarkup(
      <DiaryRow
        cellarId="c1"
        entry={entry(null)}
        timeZone="UTC"
        mark
        onPick={() => {}}
      />,
    );
    assert.match(out, /aria-label="Select Demo Reserva, Finished Mar 3"/);
    assert.match(out, /type="checkbox"/);
    assert.doesNotMatch(out, /<a |lucide-chevron-right/);
  });
});

describe("a refresh of the page (R-28)", () => {
  test("keeps the pages loaded and reads them again; a new filter replaces them", async () => {
    GlobalRegistrator.register({ url: "http://localhost/cellars/c1/items" });
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { Client, fetchExchange, Provider } = await import("urql");
    let reads = 0;
    const client = new Client({
      url: "http://test.invalid",
      exchanges: [fetchExchange],
      preferGetMethod: false,
      fetch: (() => {
        reads += 1;
        return new Promise(() => {});
      }) as unknown as typeof fetch,
    });
    const named = (id: string): Entry => {
      const base = entry(4);
      return {
        ...base,
        id,
        cell: { ...base.cell, item: { ...base.cell.item, id, name: id } },
      } as unknown as Entry;
    };
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const draw = (ids: string[], more: boolean, search = "") =>
      act(async () =>
        root.render(
          <Provider value={client}>
            <FinishedDiary
              cellarId="c1"
              search={search}
              types={["WINE"]}
              timeZone="UTC"
              canAdd
              initialEntries={ids.map(named)}
              initialCursor={more ? (ids.at(-1) ?? null) : null}
              initialHasNextPage={more}
              totalCount={3}
            />
          </Provider>,
        ),
      );
    const names = () =>
      ["ann", "bo", "cy"].filter((name) => host.textContent?.includes(name));
    await draw(["ann", "bo", "cy"], false);
    await draw(["ann", "bo"], true);
    assert.deepEqual(names(), ["ann", "bo", "cy"]);
    assert.equal(reads, 1);
    await draw(["bo"], true, "b");
    assert.deepEqual(names(), ["bo"]);
    assert.equal(reads, 1);
    await act(async () => root.unmount());
    await GlobalRegistrator.unregister();
  });
});
