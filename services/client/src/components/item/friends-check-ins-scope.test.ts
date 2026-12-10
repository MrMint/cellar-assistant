/**
 * F-86 (H5C-be-read-4): the item page's "Friends' check-ins" reads
 * `Item.checkIns` with scope FRIENDS (H5-155: entries whose drinker is one of
 * the viewer's friends), as the board's Friends region draws. Under ALL the
 * 100 rows read were yours, your companions' and any visible cellar's too,
 * so a busy item's friends' entries could fall outside them.
 */
import { describe, expect, test } from "bun:test";
import { ItemFriendsCheckInsQuery } from "./fragments";

type Node = { kind?: string; name?: { value?: string } } & Record<
  string,
  unknown
>;

/** Every `checkIns` field in the document, with its arguments. */
const checkInsFields = (node: unknown, found: Node[] = []): Node[] => {
  if (Array.isArray(node)) {
    for (const child of node) checkInsFields(child, found);
  } else if (node !== null && typeof node === "object") {
    const n = node as Node;
    if (n.kind === "Field" && n.name?.value === "checkIns") found.push(n);
    for (const value of Object.values(n)) checkInsFields(value, found);
  }
  return found;
};

const argument = (field: Node, name: string): unknown => {
  const args = (field.arguments ?? []) as {
    name: { value: string };
    value: { value?: unknown };
  }[];
  return args.find((arg) => arg.name.value === name)?.value.value;
};

describe("Friends' check-ins (F-86)", () => {
  test("reads the item's check-ins with scope FRIENDS", () => {
    const fields = checkInsFields(ItemFriendsCheckInsQuery);
    expect(fields).toHaveLength(1);
    const [field] = fields;
    expect(field && argument(field, "scope")).toBe("FRIENDS");
  });
});
