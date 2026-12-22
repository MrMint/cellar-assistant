/**
 * No new `useQuery` reexecute in the client (H-12).
 *
 * `const [result, reexecute] = useQuery(…)`: urql starts the request inside a
 * state updater, and React replays that updater on every render while a
 * transition (a page refresh) is pending. A re-read after a write sent about
 * 6,000 requests in four seconds that way. `useReread` (`src/hooks/`) sends
 * exactly one. {@link EXEMPT} is exact: a file that stops using it leaves the
 * list, and a file that starts fails here.
 *
 *   bun run --filter @cellar-assistant/client test
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SRC = fileURLToPath(new URL("../..", import.meta.url));

/** A Try again button: no write and no page refresh runs beside it. */
const RETRY = "Try again after a failed read; nothing else is refreshing.";
/** Still to move to `useReread`: it re-reads after a write or on a poll. */
const TO_CONVERT = "Re-reads after a write or on a poll; move to useReread.";

/** Files under `src/` that may still take `useQuery`'s second element. */
const EXEMPT: Readonly<Record<string, string>> = {
  "components/capture/which-one/useWhichOne.tsx": RETRY,
  "components/friend/FriendPane.tsx": RETRY,
  "components/home/NearbySection.tsx": RETRY,
  "components/item/friends/FriendsRatingsSheet.tsx": RETRY,
  "components/menu-lines/MenuLineSheet.tsx": RETRY,
  "components/recap/RecapDeck.tsx": RETRY,
  "components/taste/TasteProfileView.tsx": RETRY,
  "components/tier-list/AddEntryModal.tsx": RETRY,
  "components/want-to-try/TryThisNext.tsx": RETRY,
  "components/friend/FriendsClient.tsx": TO_CONVERT,
  "components/item/BrewGuideSection.tsx": TO_CONVERT,
  "components/map/discovery/DiscoveryDashboard.tsx": TO_CONVERT,
  "components/map/hooks/useMapList.ts": TO_CONVERT,
  "components/map/hooks/usePlaceDetails.ts": TO_CONVERT,
  "components/map/hooks/usePlaceRanks.ts": TO_CONVERT,
  "components/map/hooks/useRereadPlace.ts": TO_CONVERT,
  "components/map/places/PlaceEntryEdit.tsx": TO_CONVERT,
  "components/map/scanning/HeaderRenameOffer.tsx": TO_CONVERT,
  "components/map/scanning/MenuScanResults.tsx": TO_CONVERT,
  "components/map/scanning/place-scan.ts": TO_CONVERT,
  "components/share/InviteFriendsCard.tsx": TO_CONVERT,
};

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    if (!/\.tsx?$/.test(entry) || /\.test\.tsx?$/.test(entry)) return [];
    return [path];
  });

/** Does this source take the second element of a `useQuery(…)` result? */
const takesReexecute = (name: string, text: string): boolean => {
  if (!text.includes("useQuery")) return false;
  const source = ts.createSourceFile(
    name,
    text,
    ts.ScriptTarget.ESNext,
    true,
    name.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  let found = false;
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer !== undefined &&
      ts.isCallExpression(node.initializer) &&
      ts.isIdentifier(node.initializer.expression) &&
      node.initializer.expression.text === "useQuery"
    ) {
      // `const result = useQuery()` keeps the pair, so it counts as well.
      found ||=
        !ts.isArrayBindingPattern(node.name) || node.name.elements.length > 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

test("the check sees a reexecute under any name, and a kept pair", () => {
  assert.equal(
    takesReexecute("a.ts", "const [{ data }] = useQuery({});"),
    false,
  );
  assert.equal(
    takesReexecute("a.ts", "const [r, again] = useQuery({});"),
    true,
  );
  assert.equal(takesReexecute("a.ts", "const pair = useQuery({});"), true);
});

test("only the listed files use a useQuery reexecute", () => {
  const using = sourceFiles(SRC)
    .filter((file) => takesReexecute(file, readFileSync(file, "utf8")))
    .map((file) => relative(SRC, file))
    .sort();
  assert.deepEqual(
    using,
    Object.keys(EXEMPT).sort(),
    "Read again with useReread (src/hooks/useReread.ts), not useQuery's " +
      "reexecute. If a listed file no longer uses it, take it off EXEMPT.",
  );
});
