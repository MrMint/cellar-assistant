import type {
  SearchLook,
  SearchRow,
  SearchSection,
  SectionModel,
} from "./universal-search";

/**
 * Rows a preview shows from `md` up: three, as on a phone (Home-desktop
 * `search` draws one column of three a kind, then See all; DSA-30).
 */
export const DESKTOP_PREVIEW_SIZE = 3;

/** What the desktop pane and keys need of a row (serialisable). */
export type LookRow = {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly thumb: SearchRow["thumb"];
  readonly look?: SearchLook;
};

/**
 * The rows J and K (and ↑ ↓) move through on desktop, in the order the page
 * shows them: each section's preview (six), or every row of the one opened.
 * A row with nowhere to go (a person you are not connected to) is skipped.
 */
export const lookOrder = (
  sections: readonly SectionModel[],
  focus: SearchSection | null,
): LookRow[] =>
  sections
    .filter((model) => focus === null || model.section === focus)
    .flatMap((model) =>
      focus === null ? model.rows.slice(0, DESKTOP_PREVIEW_SIZE) : model.rows,
    )
    .flatMap((row): LookRow[] =>
      row.href === undefined
        ? []
        : [
            {
              key: row.key,
              title: row.title,
              href: row.href,
              thumb: row.thumb,
              ...(row.look !== undefined ? { look: row.look } : {}),
            },
          ],
    );
