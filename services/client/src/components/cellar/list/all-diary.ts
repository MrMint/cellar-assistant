import type { FragmentOf, ResultOf } from "@/lib/api/graphql";
import { diaryEntry } from "../adapter";
import type { DiaryRowEntry } from "../FinishedDiary";
import type {
  AllBottlesDiaryQuery,
  CellarDiaryEntryFragment,
} from "../fragments";

/** A finished bottle, and the cellar it was in. */
export type AllDiaryEntry = DiaryRowEntry & {
  cellar: { id: string; name: string };
};

type DiaryNode = Omit<
  NonNullable<
    ResultOf<typeof AllBottlesDiaryQuery>["me"]
  >["itemGroups"]["edges"][number]["node"],
  "group"
> & {
  group: {
    bottleIds: readonly string[];
    bottleOpenAt: readonly (string | null)[];
    bottleEmptyAt: readonly (string | null)[];
  } & FragmentOf<typeof CellarDiaryEntryFragment>;
};

/**
 * Groups of identical finished bottles, parted into one entry each. What you
 * logged is read for a group's lead bottle alone, so the others say nothing
 * of a log rather than repeat the lead's.
 */
export const diaryEntriesOf = (nodes: readonly DiaryNode[]): AllDiaryEntry[] =>
  nodes
    .flatMap(({ cellar, group }) => {
      const { cell, log } = diaryEntry(group);
      return group.bottleIds.map((id, at) => {
        const openAt = group.bottleOpenAt[at] ?? null;
        const emptyAt = group.bottleEmptyAt[at] ?? null;
        return {
          id,
          openAt,
          emptyAt,
          cell: {
            ...cell,
            item: { ...cell.item, id },
            bottle: { ...cell.bottle, openAt, emptyAt },
          },
          log: id === cell.item.id ? log : null,
          cellar: { id: cellar.id, name: cellar.name },
        };
      });
    })
    .sort(
      (a, b) => Date.parse(b.emptyAt ?? "") - Date.parse(a.emptyAt ?? "") || 0,
    );
