import { barcodeActorId } from "@cellar-assistant/contracts/barcodes";
import type { Client } from "urql";
import { notify } from "@/components/app/notify";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { itemTypeLabel } from "@/components/cellar-api/itemTypes";
import { readDraftNow } from "@/components/common/OnboardingWizard/draft-bottles";
import { attributesFrom } from "@/components/item-api/itemFormRules";
import { readFragment } from "@/lib/api/graphql";
import {
  ItemAttributesFragment,
  ItemCoreFragment,
  ItemSummaryQuery,
} from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { readsSoon } from "./read-soon";

/** What a drink the catalog had already did not take of a new one (LB28). */
export type Unsaved = { readonly code: boolean; readonly details: boolean };

const isSame = (typed: string, held: string | undefined): boolean => {
  const [a, b] = [typed.trim(), (held ?? "").trim()];
  return a === b || (b !== "" && Number(a) === Number(b));
};

/** By form path. The name, maker and year are what the two were matched by. */
const isMatchedBy = (path: string): boolean =>
  path === "name" || path === "brandName" || /vintage/i.test(path);

/**
 * LB28: a new drink was filed onto one the catalog had. The server gave that
 * one the draft's scanned code where it could; `link` is asked for a code typed
 * on the form, which only the drink's creator can add to it. What neither took
 * is the answer, with whether anything of `typed` isn't on the drink.
 *
 * `null`: it made a drink of its own, or nothing says it didn't.
 */
export const readUnsaved = async (
  client: Client,
  {
    onboardingId,
    item,
    typed = {},
    typedCode = "",
    link,
  }: {
    onboardingId: string;
    item: { id: string | undefined; type: ApiItemType };
    typed?: Readonly<Record<string, string>>;
    typedCode?: string;
    link?: () => Promise<unknown>;
  },
): Promise<Unsaved | null> => {
  const reads = readsSoon(client);
  const draft = await readDraftNow(reads, onboardingId).catch(() => null);
  if (draft?.status !== "MATCHED" || item.id === undefined) return null;
  const response = await reads
    .query(
      ItemSummaryQuery,
      { itemId: item.id, type: item.type },
      { requestPolicy: "network-only" },
    )
    .toPromise();
  const found = unwrapResult(response.data?.item, "QueryItemSuccess");
  const core = found.ok
    ? readFragment(ItemCoreFragment, found.data.data)
    : null;
  const held: Record<string, string> =
    found.ok && core !== null
      ? {
          description: core.description ?? "",
          country: core.country ?? "",
          ...Object.fromEntries(
            Object.entries(
              attributesFrom(
                readFragment(
                  ItemAttributesFragment,
                  found.data.data,
                ) as unknown as Record<string, unknown>,
                item.type,
              ),
            ).map(([key, value]) => [`attributes.${key}`, value]),
          ),
        }
      : {};

  const scanned = draft.barcode ?? null;
  const code =
    typedCode !== ""
      ? barcodeActorId(typedCode, null)
      : scanned === null
        ? null
        : barcodeActorId(scanned, draft.barcodeType ?? null);
  const isCodeThere = async (): Promise<boolean> => {
    if (code === null || core?.barcode === code) return true;
    if (core === null || core.barcode !== null || typedCode === "")
      return false;
    return (
      (await link?.().then(
        () => true,
        () => false,
      )) ?? false
    );
  };
  return {
    code: !(await isCodeThere()),
    details: Object.entries(typed).some(
      ([path, value]) =>
        value.trim() !== "" && !isMatchedBy(path) && !isSame(value, held[path]),
    ),
  };
};

const lostWords = (
  { code, details }: Unsaved,
  barcode: "barcode" | "barcodes",
): string =>
  [...(code ? [barcode] : []), ...(details ? ["details"] : [])].join(" and ");

/** Said once, and only where something was lost. */
export const sayUnsaved = (
  itemType: ApiItemType,
  unsaved: Unsaved | null,
): void => {
  if (unsaved === null || !(unsaved.code || unsaved.details)) return;
  const lost = lostWords(unsaved, "barcode");
  notify(
    `This ${itemTypeLabel(itemType).toLowerCase()} was already in the catalog. Your ${lost} ${
      lost === "barcode" ? "wasn’t" : "weren’t"
    } saved.`,
  );
};

/** R-463: the same for a run of adds, in one line with how many lost any. */
export const sayUnsavedOfMany = (each: readonly (Unsaved | null)[]): void => {
  const some = each.flatMap((one) =>
    one !== null && (one.code || one.details) ? [one] : [],
  );
  if (some.length === 0) return;
  const all = {
    code: some.some(({ code }) => code),
    details: some.some(({ details }) => details),
  };
  const one = some.length === 1;
  const lost = lostWords(all, one ? "barcode" : "barcodes");
  notify(
    `${one ? "1 drink was" : `${some.length} drinks were`} already in the catalog. Your ${lost} for ${one ? "it" : "them"} ${
      lost === "barcode" ? "wasn’t" : "weren’t"
    } saved.`,
  );
};
