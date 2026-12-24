/**
 * qa2 PR 2, Drink tonight: bottles of yours worth opening tonight, one reason
 * each, and what a person put away for the day.
 *
 * `CellarsCollectionActor.drinkTonight` finds them; a skip is `UserActor`'s
 * and lasts until 5 in the morning where the person is.
 */
import type {
  DrinkTonightDto,
  DrinkTonightPickDto,
} from "@cellar-assistant/contracts";
import {
  CellarsCollectionActorDescriptor,
  DRINK_TONIGHT_MAX,
  DRINK_TONIGHT_REASONS,
  ForbiddenError,
  offsetPage,
  UserActorDescriptor,
  viewerCollectionActorId,
} from "@cellar-assistant/contracts";
import type { ApiContext } from "../context.ts";
import { builder } from "./builder.ts";
import {
  CellarItemType,
  CellarType,
  DrinkWindowSourceEnum,
  ItemRefInput,
  sourceOf,
  toItemRef,
} from "./cellar.ts";
import { connectionFromPage, toPageArgs } from "./pagination.ts";
import { present } from "./patch.ts";
import { Viewer } from "./viewer.ts";

const DrinkTonightReasonEnum = builder.enumType("DrinkTonightReason", {
  description:
    "OPEN: it is open and will not keep. CLOSING: its window is ending. " +
    "RATED: you rated it highly. A drink has the first that fits.",
  values: DRINK_TONIGHT_REASONS,
});

const DrinkTonightPickType = builder
  .objectRef<DrinkTonightPickDto>("DrinkTonightPick")
  .implement({
    description: "One drink, by the one bottle of it to open.",
    fields: (t) => ({
      bottle: t.field({
        type: CellarItemType,
        resolve: (pick) => pick.bottle,
      }),
      cellar: t.field({ type: CellarType, resolve: (pick) => pick.cellarId }),
      sameHere: t.exposeInt("sameHere", {
        description: "Bottles of it in that cellar, this one counted.",
      }),
      reason: t.field({
        type: DrinkTonightReasonEnum,
        resolve: (pick) => pick.reason,
      }),
      openDays: t.exposeInt("openDays", {
        nullable: true,
        description: "OPEN: days since it was opened.",
      }),
      openLifeFromDays: t.exposeInt("openLifeFromDays", {
        nullable: true,
        description: "OPEN: how long its kind keeps once open, at least.",
      }),
      openLifeUntilDays: t.exposeInt("openLifeUntilDays", {
        nullable: true,
        description: "OPEN: and at most.",
      }),
      until: t.expose("until", {
        type: "Date",
        nullable: true,
        description: "CLOSING: the last day to drink it.",
      }),
      untilSource: t.field({
        type: DrinkWindowSourceEnum,
        nullable: true,
        resolve: (pick) => sourceOf(pick.untilSource),
      }),
      typicalFor: t.exposeString("typicalFor", {
        nullable: true,
        description: 'What a TYPICAL date is typical for: "Rosé".',
      }),
      rating: t.exposeFloat("rating", {
        nullable: true,
        description: "Your own.",
      }),
      gotOn: t.expose("gotOn", {
        type: "Date",
        nullable: true,
        description: "The day you got the bottle.",
      }),
    }),
  });

const DrinkTonightPickConnection = builder.connectionObject(
  { type: DrinkTonightPickType, name: "DrinkTonightPickConnection" },
  { name: "DrinkTonightPickEdge" },
);

const DrinkTonightType = builder
  .objectRef<DrinkTonightDto>("DrinkTonight")
  .implement({
    fields: (t) => ({
      picks: t.field({
        type: DrinkTonightPickConnection,
        args: { ...t.arg.connectionArgs() },
        description:
          "By reason, OPEN then CLOSING then RATED, best first in each. One " +
          `\`first\` of ${DRINK_TONIGHT_REASONS.length * DRINK_TONIGHT_MAX} ` +
          "reads them all.",
        resolve: (tonight, args) =>
          connectionFromPage(offsetPage(tonight.picks, toPageArgs(args))),
      }),
      skipped: t.exposeInt("skipped", {
        description: "Drinks you put away for the day, in every cellar.",
      }),
    }),
  });

builder.objectField(Viewer, "drinkTonight", (t) =>
  t.field({
    type: DrinkTonightType,
    description:
      "Bottles worth opening tonight, in the cellars you created or co-own.",
    args: {
      timeZone: t.arg.string({
        required: true,
        description: "Your IANA zone ('Europe/Paris'): whose tonight it is.",
      }),
      cellarId: t.arg.id({
        required: false,
        description:
          "One you created or co-own: only your cellars at its place, or it " +
          "alone when it has none.",
      }),
      first: t.arg.int({
        required: false,
        defaultValue: DRINK_TONIGHT_MAX,
        description: `Of each reason, at most ${DRINK_TONIGHT_MAX}.`,
      }),
    },
    resolve: (viewer, args, context) =>
      context
        .actor(
          CellarsCollectionActorDescriptor,
          viewerCollectionActorId(viewer.id),
        )
        .drinkTonight({
          timeZone: args.timeZone,
          cellarId: present(args.cellarId) ? String(args.cellarId) : null,
          first: args.first ?? null,
        }),
  }),
);

/* -------------------------------------------------------------------------- */
/* Not tonight                                                                 */
/* -------------------------------------------------------------------------- */

type TonightSkips = { readonly skipped: number };

const TonightSkipsType = builder
  .objectRef<TonightSkips>("TonightSkips")
  .implement({
    fields: (t) => ({
      skipped: t.exposeInt("skipped", {
        description: "Drinks put away for the day now: `DrinkTonight.skipped`.",
      }),
    }),
  });

const requireViewer = (context: ApiContext): string => {
  const { viewerId } = context.ctx;
  if (viewerId === null) throw new ForbiddenError("sign in first");
  return viewerId;
};

builder.mutationField("skipTonight", (t) =>
  t.field({
    type: TonightSkipsType,
    description:
      '"Not tonight": leaves the drink out of `drinkTonight` until 5 in the ' +
      "morning.",
    errors: {},
    args: {
      item: t.arg({ type: ItemRefInput, required: true }),
      timeZone: t.arg.string({ required: true }),
    },
    resolve: async (_root, args, context) => ({
      skipped: await context
        .actor(UserActorDescriptor, requireViewer(context))
        .skipTonight({ item: toItemRef(args.item), timeZone: args.timeZone }),
    }),
  }),
);

builder.mutationField("unskipTonight", (t) =>
  t.field({
    type: TonightSkipsType,
    description: "Undoes `skipTonight` for one drink.",
    errors: {},
    args: { item: t.arg({ type: ItemRefInput, required: true }) },
    resolve: async (_root, args, context) => ({
      skipped: await context
        .actor(UserActorDescriptor, requireViewer(context))
        .unskipTonight(toItemRef(args.item)),
    }),
  }),
);

builder.mutationField("clearTonightSkips", (t) =>
  t.field({
    type: TonightSkipsType,
    description: "Brings back every drink you put away for the day.",
    errors: {},
    resolve: async (_root, _args, context) => ({
      skipped: await context
        .actor(UserActorDescriptor, requireViewer(context))
        .clearTonightSkips(),
    }),
  }),
);
