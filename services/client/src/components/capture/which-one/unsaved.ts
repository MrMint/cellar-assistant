import { barcodeActorId } from "@cellar-assistant/contracts/barcodes";
import type { Client } from "urql";
import { notify } from "@/components/app/notify";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { itemTypeLabel } from "@/components/cellar-api/itemTypes";
import { linkCode } from "@/components/common/OnboardingWizard/actors/createItem";
import {
  type DraftNow,
  readDraftNow,
  readFiledItem,
} from "@/components/common/OnboardingWizard/draft-bottles";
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

/** What was typed, by form path. */
export type TypedDetails = Readonly<Record<string, string>>;

/** The part of a saved draft the person typed or confirmed. */
const confirmedOf = (draft: DraftNow | null): TypedDetails => {
  const confirmed = new Set(draft?.confirmedFields ?? []);
  const { attributes, ...rest } = (draft?.draftFields ?? {}) as Record<
    string,
    unknown
  >;
  return Object.fromEntries(
    [
      ...Object.entries(rest).map(([key, value]) => [key, key, value] as const),
      ...Object.entries(attributes ?? {}).map(
        ([key, value]) => [key, `attributes.${key}`, value] as const,
      ),
    ].flatMap(([key, path, value]) =>
      confirmed.has(key) &&
      (typeof value === "string" || typeof value === "number")
        ? [[path, String(value)]]
        : [],
    ),
  );
};

/** What the matching didn't go by: that much can be lost. */
const canBeLost = (typed: TypedDetails): [string, string][] =>
  Object.entries(typed).filter(
    ([path, value]) => value.trim() !== "" && !isMatchedBy(path),
  );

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

type FoundItem = Extract<Awaited<ReturnType<typeof readItem>>, { ok: true }>;

/** What the drink says, by form path. */
const heldBy = (found: FoundItem, type: ApiItemType): TypedDetails => {
  const core = readFragment(ItemCoreFragment, found.data.data);
  return {
    description: core.description ?? "",
    country: core.country ?? "",
    ...Object.fromEntries(
      Object.entries(
        attributesFrom(
          readFragment(
            ItemAttributesFragment,
            found.data.data,
          ) as unknown as Record<string, unknown>,
          type,
        ),
      ).map(([key, value]) => [`attributes.${key}`, value]),
    ),
  };
};

const isLost = (typed: TypedDetails, held: TypedDetails): boolean =>
  canBeLost(typed).some(([path, value]) => !isSame(value, held[path]));

/**
 * R-469: a drink the catalog had was added or checked in with a code in hand.
 * The drink takes it if it is the person's own and has none; if not, that is
 * said, and so is anything typed that isn't on it (R-511): once, in one line
 * (LB28). Never throws: what it was for is done.
 */
export const keepCode = async (
  client: Client,
  {
    onboardingId,
    item: known,
    code: inHand,
    typed: onForm = {},
  }: {
    /** The draft it was, if one was started. */
    onboardingId?: string;
    /** Left out, what the draft was filed as. */
    item?: { id: string; type: ApiItemType };
    /** Off the form or the scanner, "" for none; left out, the draft's. */
    code?: { readonly text: string; readonly type?: string | null };
    /** Off the form, on top of what its draft was saved with. */
    typed?: TypedDetails;
  },
): Promise<void> => {
  const reads = readsSoon(client);
  let item = known;
  let isNew = false;
  let unsaved: Unsaved = { code: false, details: false };
  try {
    const draft =
      onboardingId === undefined
        ? null
        : await readDraftNow(reads, onboardingId).catch((error: unknown) => {
            // Only its code can't be known without it.
            if (inHand === undefined) throw error;
            return null;
          });
    const { text, type = null } = inHand ?? {
      text: draft?.barcode ?? "",
      type: draft?.barcodeType,
    };
    const code = text.trim() === "" ? null : barcodeActorId(text.trim(), type);
    const typed = { ...confirmedOf(draft), ...onForm };
    unsaved = { code: code !== null, details: canBeLost(typed).length > 0 };
    if (!unsaved.code && !unsaved.details) return;
    if (item === undefined && onboardingId !== undefined) {
      const filed = await readFiledItem(reads, onboardingId);
      if (filed !== null) {
        item = { id: filed.id, type: filed.type };
        isNew = !filed.isMatch;
      }
    }
    if (item === undefined) return;
    const found = await readItem(reads, item);
    if (found.ok) {
      unsaved = {
        ...unsaved,
        details: isLost(typed, heldBy(found, item.type)),
      };
      const held = readFragment(ItemCoreFragment, found.data.data).barcode;
      // Linking would take the place of the one it has.
      if (
        code !== null &&
        (held === code ||
          (held == null && (await linkCode(client, code, item))))
      ) {
        unsaved = { ...unsaved, code: false };
      }
    }
  } catch {
    // Said below.
  }
  if (item === undefined) return;
  if (!isNew) sayUnsaved(item.type, unsaved);
  else if (unsaved.code) notify("Your barcode wasn’t saved.");
};

/**
 * LB28: a new drink was filed onto one the catalog had. The server gave that
 * one the draft's scanned code where it could; one typed on the form is linked
 * here, if the drink is the person's own. What it didn't take is the answer,
 * with whether anything of `typed` isn't on the drink.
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
    typed?: TypedDetails;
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
  const held = found.ok ? heldBy(found, item.type) : {};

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
    details: isLost(typed, held),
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
