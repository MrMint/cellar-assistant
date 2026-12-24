import type { ResultOf, VariablesOf } from "gql.tada";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { ItemFormValues } from "@/components/item/ItemForm";
import { entryPath, type FormEntry } from "@/components/item/itemFormLayout";
import {
  ITEM_FORM_RULES,
  isNonVintageText,
} from "@/components/item-api/itemFormRules";
import { SIGNED_OUT_MESSAGE, unwrapResult } from "@/lib/api/result";
import type { ShotFacts } from "./actors/types";
import { confirmInputFrom } from "./adapter";
import { CellarRefused } from "./draft-bottles";
import type { SaveDraftMutation } from "./queries";

/** `enum VintageAnswer` (MC-drafts). */
export type VintageAnswer = "VINTAGE" | "NON_VINTAGE" | "UNANSWERED";

/**
 * DECISIONS 34 (3): "No vintage" is an answer, kept apart from "not said".
 * Only a type whose vintage field takes "No vintage" (wine) is ever asked;
 * beer never is, so a beer is always `UNANSWERED`, whatever its form holds.
 */
export const vintageAnswerFor = (
  type: ApiItemType,
  values: ItemFormValues,
): VintageAnswer => {
  if (type === "BEER") return "UNANSWERED";
  const field = ITEM_FORM_RULES[type].attributes.find(
    (candidate) => candidate.nonVintage === true,
  );
  if (field === undefined) return "UNANSWERED";
  const value = (values.attributes[field.key] ?? "").trim();
  if (value === "") return "UNANSWERED";
  return isNonVintageText(value) ? "NON_VINTAGE" : "VINTAGE";
};

/** Whether this type's add form asks for a vintage at all (never beer). */
export const asksVintage = (type: ApiItemType, key: string): boolean =>
  !(type === "BEER" && key === "vintage");

/**
 * A form path (`name`, `brandName`, `attributes.vintage`) as the server names
 * a guessed field: the key of `defaults.fieldConfidence` (`vintage`).
 */
export const serverFieldName = (path: string): string =>
  path.startsWith("attributes.") ? path.slice("attributes.".length) : path;

/**
 * DECISIONS 34: a guess counts as confirmed only once the person touched it —
 * edited it, chose a chip, or said "Looks right". `guessed` are the form
 * paths the read filled; `touched` the paths the person handled.
 *
 * R-324: a `name` they typed counts whatever the read made of it: left it
 * empty, or was sure of another. On a draft with a photo it is the only proof
 * somebody stood behind the name (`draftNeedOf`'s `CHECK_NAME`).
 *
 * R-557: so does any other they typed: `typed`, the paths that hold what the
 * read didn't say.
 */
export const confirmedFieldsFrom = (
  guessed: Iterable<string>,
  touched: ReadonlySet<string>,
  name: string,
  typed: Iterable<string> = [],
): string[] =>
  Array.from(
    new Set(
      [
        ...Array.from(guessed),
        ...(name.trim() === "" ? [] : ["name"]),
        ...Array.from(typed),
      ]
        .filter((path) => touched.has(path))
        .map(serverFieldName),
    ),
  ).sort();

/** `SaveDraftInput.fields`: the confirm input's item fields, any of them missing. */
export const draftFieldsFrom = (
  type: ApiItemType,
  values: ItemFormValues,
  brandName: string,
): Record<string, unknown> => {
  const input = confirmInputFrom(type, values, brandName);
  const fields: Record<string, unknown> = {};
  if (input.name !== "") fields.name = input.name;
  if (input.description !== null) fields.description = input.description;
  if (input.country !== null) fields.country = input.country;
  if (input.brandName !== null) fields.brandName = input.brandName;
  if (input.attributes !== undefined && input.attributes !== null) {
    fields.attributes = input.attributes;
  }
  return fields;
};

/** urql's `useMutation(SaveDraftMutation)` executor, or a test's stub. */
export type SaveDraft = (
  variables: VariablesOf<typeof SaveDraftMutation>,
) => Promise<{ data?: ResultOf<typeof SaveDraftMutation> | null }>;

export type SaveDraftArgs = {
  save: SaveDraft;
  type: ApiItemType;
  /** This session's own onboarding; the server refuses anyone else's. */
  onboardingId: string;
  /** The cellar the bottle is aimed at, from the viewer's addable cellars. */
  cellarId: string | null;
  values: ItemFormValues;
  brandName: string;
  guessed: Iterable<string>;
  touched: ReadonlySet<string>;
  /** R-557: the paths that hold what the read didn't say. */
  typed?: Iterable<string>;
  /**
   * Keep the session's kind: a read that named none is kept as it stands
   * (the camera's `What is it?`), not given the kind the form defaulted to.
   */
  keepKind?: boolean;
  /** H-77: the count it lands as. Absent keeps the draft's own. */
  quantity?: number;
  /** VH-11: with no cellar, the person chose that; else nobody did. */
  noCellar?: boolean;
  /**
   * LB42: the person said "Not this" or "None of these". Only that clears the
   * draft's match, so left out, the save says to keep it.
   */
  noneOfThese?: boolean;
  /** R-510: the drink the page told them it is; To finish asks about it. */
  match?: { readonly type: ApiItemType; readonly id: string };
  /** C11: what is known of its shot. Left out, the draft keeps its own. */
  shot?: ShotFacts;
  /**
   * VH-4: called when the draft is closed already. Throws in words when that
   * is so; the general refusal stands otherwise.
   */
  onConflict?: () => Promise<void>;
};

/** {@link ShotFacts} as the server takes them. */
export const shotInput = ({ place, photoTakenAt }: ShotFacts = {}): {
  placeId?: string;
  photoTakenAt?: string;
} => ({
  ...(place === undefined ? {} : { placeId: place.id }),
  ...(photoTakenAt === undefined ? {} : { photoTakenAt }),
});

/** What the form holds, as `saveDraft` takes it. */
export const draftInputFrom = ({
  type,
  onboardingId,
  cellarId,
  values,
  brandName,
  guessed,
  touched,
  typed,
  keepKind = false,
  quantity,
  noCellar = false,
  noneOfThese = false,
  match,
  shot,
}: Omit<SaveDraftArgs, "save" | "onConflict">): VariablesOf<
  typeof SaveDraftMutation
>["input"] => ({
  onboardingId,
  cellarId,
  ...(cellarId === null && noCellar ? { noCellar } : {}),
  // H5-22: the kind the draft sheet holds. An `UNKNOWN_KIND` draft
  // (the read named none) is finished as this kind; for any other
  // draft it is the kind it already has.
  ...(keepKind ? {} : { itemType: type }),
  ...(quantity === undefined ? {} : { quantity }),
  fields: {
    ...draftFieldsFrom(type, values, brandName),
    // Always said: a save that doesn't, as 1.12.0's, clears the match.
    noneOfThese,
    ...(match === undefined ? {} : { match }),
  },
  confirmedFields: confirmedFieldsFrom(guessed, touched, values.name, typed),
  vintageAnswer: vintageAnswerFor(type, values),
  ...shotInput(shot),
});

/**
 * "Finish later" (MC-drafts, L41): `saveDraft`, and nothing else. It never
 * files a bottle or creates an item. A refusal — someone else's onboarding,
 * a cellar the viewer cannot write — throws with a plain sentence, so the
 * caller never reports a save that did not happen.
 */
export const saveOnboardingDraft = async ({
  save,
  onConflict,
  ...draft
}: SaveDraftArgs): Promise<{ status: string; reopenCount: number }> => {
  const result = unwrapResult(
    (await save({ input: draftInputFrom(draft) })).data?.saveDraft,
    "ItemOnboarding",
  );
  if (!result.ok) {
    // C11: a place gone, or a clock ahead of ours, never costs the draft.
    if (
      draft.shot !== undefined &&
      (result.error.code === "NOT_FOUND" || result.error.code === "VALIDATION")
    ) {
      const { shot: _shot, ...rest } = draft;
      return saveOnboardingDraft({
        save,
        ...(onConflict === undefined ? {} : { onConflict }),
        ...rest,
      });
    }
    if (result.error.code === "CONFLICT") await onConflict?.();
    if (
      result.error.code === "NOT_FOUND" &&
      result.error.reason !== "SIGNED_OUT"
    ) {
      const words = "That draft or cellar isn't yours to save to.";
      throw draft.cellarId === null
        ? new Error(words)
        : new CellarRefused(words);
    }
    throw new Error(
      result.error.reason === "SIGNED_OUT"
        ? SIGNED_OUT_MESSAGE
        : result.error.code === "TRANSPORT"
          ? "Couldn't reach the server. Try again when you're online."
          : "The draft wasn't saved. Try again in a moment.",
    );
  }
  const { status, reopenCount } = result.data;
  return { status, reopenCount };
};

/** The floor (DECISIONS 34 (1)): the name and every starred field. */
export const floorPaths = (layout: readonly FormEntry[]): string[] =>
  layout
    .filter(
      (entry) =>
        entry.kind === "name" ||
        (entry.kind === "description" && entry.required === true) ||
        (entry.kind === "attribute" && entry.required),
    )
    .map(entryPath);

/**
 * The floor fields still open, in the form's order: empty, or holding a guess
 * the person never touched (a guess counts only once touched).
 */
export const openFloorPaths = (
  layout: readonly FormEntry[],
  flat: Readonly<Record<string, string>>,
  guessed: ReadonlySet<string>,
  touched: ReadonlySet<string>,
): string[] =>
  floorPaths(layout).filter(
    (path) =>
      (flat[path] ?? "").trim() === "" ||
      (guessed.has(path) && !touched.has(path)),
  );

/** Name and maker, compared as a person would type them. */
const same = (a: string | undefined, b: string | undefined): boolean =>
  (a ?? "").trim().toLowerCase().replace(/\s+/g, " ") ===
  (b ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * DECISIONS 34 (2): after "Not this", the same name (and maker, when the
 * declined match has one) typed again is a duplicate — warned, not stopped.
 */
export const isDuplicateOfDeclined = (
  declined: { name: string; brandName?: string } | undefined,
  name: string,
  brandName: string,
): boolean =>
  declined !== undefined &&
  name.trim() !== "" &&
  same(declined.name, name) &&
  (declined.brandName === undefined ||
    declined.brandName.trim() === "" ||
    same(declined.brandName, brandName));

/**
 * "It's a different drink" needs one differing field: any field other than
 * the name and maker changed since the person said so.
 */
export const differsFrom = (
  snapshot: Readonly<Record<string, string>>,
  flat: Readonly<Record<string, string>>,
): boolean =>
  Object.keys({ ...snapshot, ...flat }).some(
    (path) =>
      path !== "name" &&
      path !== "brandName" &&
      (snapshot[path] ?? "").trim() !== (flat[path] ?? "").trim(),
  );

export const TO_FINISH_HREF = "/to-finish";

/**
 * ADD-63: the toast after "Finish later" — "Kept in To finish · View", per
 * the board. Nothing was added to a cellar (it is a draft), so the toast
 * never says so, and its one action is View, which opens To finish, rather
 * than an Undo that only reopened the draft (no surprise actions). The
 * draft's cellar and resume link stay in the arguments for the caller.
 *
 * F-21 (C-7): `action` is null when the app is about to land on To finish
 * anyway (`landsOn`), since View would go nowhere; and View is the one word
 * for it wherever a draft is kept (Add, a menu line). `actionLabel` and
 * `undoHref` are the action's parts for a caller that always shows it.
 */
export const finishLaterToast = (draft: {
  cellarName?: string | undefined;
  resumeHref?: string;
  /** Where the app goes right after the save, if anywhere. */
  landsOn?: string | undefined;
}): {
  message: string;
  actionLabel: string;
  undoHref: string;
  action: { label: string; href: string } | null;
} => ({
  message: "Kept in To finish",
  actionLabel: "View",
  undoHref: TO_FINISH_HREF,
  action:
    draft.landsOn === TO_FINISH_HREF
      ? null
      : { label: "View", href: TO_FINISH_HREF },
});
