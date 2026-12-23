import { barcodeActorId } from "@cellar-assistant/contracts/barcodes";
import type { Client } from "urql";
import { notify } from "@/components/app/notify";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { itemTypeLabel } from "@/components/cellar-api/itemTypes";
import { readDraftNow } from "@/components/common/OnboardingWizard/draft-bottles";
import { DraftItemQuery } from "@/components/common/OnboardingWizard/queries";
import { attributesFrom } from "@/components/item-api/itemFormRules";
import { readFragment } from "@/lib/api/graphql";
import {
  EnsureBarcodeMutation,
  ItemAttributesFragment,
  ItemCoreFragment,
  ItemSummaryQuery,
  LinkBarcodeItemMutation,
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

const readItem = async (
  reads: Client,
  item: { id: string; type: ApiItemType },
) => {
  const response = await reads
    .query(
      ItemSummaryQuery,
      { itemId: item.id, type: item.type },
      { requestPolicy: "network-only" },
    )
    .toPromise();
  return unwrapResult(response.data?.item, "QueryItemSuccess");
};

/** Whether the code is on the drink now. Only its creator can put one there. */
export const linkCode = async (
  client: Client,
  code: string,
  item: { id: string; type: ApiItemType },
): Promise<boolean> => {
  const ensured = await client
    .mutation(EnsureBarcodeMutation, { code, type: null })
    .toPromise();
  if (!unwrapResult(ensured.data?.ensureBarcode, "Barcode").ok) return false;
  const linked = await client
    .mutation(LinkBarcodeItemMutation, {
      code,
      itemId: item.id,
      itemType: item.type,
    })
    .toPromise();
  return unwrapResult(linked.data?.linkBarcodeItem, "LinkedBarcodeItem").ok;
};

/**
 * R-469: a drink the catalog had was added or checked in with a code in hand.
 * The drink takes it if it is the person's own and has none; if not, that is
 * said, once (LB28). Never throws: what it was for is done.
 */
export const keepCode = async (
  client: Client,
  {
    onboardingId,
    item: known,
    code: inHand,
  }: {
    /** The draft it was, if one was started. */
    onboardingId?: string;
    /** Left out, what the draft was filed as. */
    item?: { id: string; type: ApiItemType };
    /** Off the form or the scanner, "" for none; left out, the draft's. */
    code?: { readonly text: string; readonly type?: string | null };
  },
): Promise<void> => {
  const reads = readsSoon(client);
  let item = known;
  let isNew = false;
  try {
    let barcode = inHand;
    if (barcode === undefined && onboardingId !== undefined) {
      const draft = await readDraftNow(reads, onboardingId);
      barcode = {
        text: draft?.barcode ?? "",
        type: draft?.barcodeType ?? null,
      };
    }
    if (barcode === undefined || barcode.text.trim() === "") return;
    if (item === undefined && onboardingId !== undefined) {
      const { data } = await reads
        .query(
          DraftItemQuery,
          { onboardingId },
          { requestPolicy: "network-only" },
        )
        .toPromise();
      const draft = unwrapResult(data?.itemOnboarding, "ItemOnboarding");
      if (
        draft.ok &&
        draft.data.itemId != null &&
        draft.data.itemType != null
      ) {
        item = { id: draft.data.itemId, type: draft.data.itemType };
        isNew = draft.data.status !== "MATCHED";
      }
    }
    if (item === undefined) return;
    const code = barcodeActorId(barcode.text.trim(), barcode.type ?? null);
    const found = await readItem(reads, item);
    if (found.ok) {
      const held = readFragment(ItemCoreFragment, found.data.data).barcode;
      if (held === code) return;
      // Linking would take the place of the one it has.
      if (held == null && (await linkCode(client, code, item))) return;
    }
  } catch {
    // Said below.
  }
  if (item === undefined) return;
  if (isNew) notify("Your barcode wasn’t saved.");
  else sayUnsaved(item.type, { code: true, details: false });
};

/**
 * LB28: a new drink was filed onto one the catalog had. The server gave that
 * one the draft's scanned code where it could; one typed on the form is linked
 * here, if the drink is the person's own. What it didn't take is the answer, with whether anything of `typed` isn't on the drink.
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
  }: {
    onboardingId: string;
    item: { id: string | undefined; type: ApiItemType };
    typed?: Readonly<Record<string, string>>;
    typedCode?: string;
  },
): Promise<Unsaved | null> => {
  const reads = readsSoon(client);
  const draft = await readDraftNow(reads, onboardingId).catch(() => null);
  if (draft?.status !== "MATCHED" || item.id === undefined) return null;
  const found = await readItem(reads, { id: item.id, type: item.type });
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
  const id = item.id;
  // One with no code yet may be about to get the scanned one: the link is the
  // outbox's to bring. Asked for again it is no second link, and it is refused
  // on a drink that isn't the person's own.
  const isCodeThere = async (): Promise<boolean> =>
    code === null ||
    core?.barcode === code ||
    (core !== null &&
      core.barcode === null &&
      (await linkCode(client, code, { id, type: item.type }).catch(
        () => false,
      )));
  return {
    code: !(await isCodeThere()),
    details: Object.entries(typed).some(
      ([path, value]) =>
        value.trim() !== "" && !isMatchedBy(path) && !isSame(value, held[path]),
    ),
  };
};

/** Said once, and only where something was lost. */
export const sayUnsaved = (
  itemType: ApiItemType,
  unsaved: Unsaved | null,
): void => {
  if (unsaved === null || !(unsaved.code || unsaved.details)) return;
  const lost = [
    ...(unsaved.code ? ["barcode"] : []),
    ...(unsaved.details ? ["details"] : []),
  ].join(" and ");
  notify(
    `This ${itemTypeLabel(itemType).toLowerCase()} was already in the catalog. Your ${lost} ${
      lost === "barcode" ? "wasn’t" : "weren’t"
    } saved.`,
  );
};
