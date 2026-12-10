/**
 * Decisions build, part F: flavour profiles on the read side.
 *
 * - `Item.flavourProfile` — the item's stored profile, one level per axis of
 *   its type, read by SQL in `FlavourProfileActor` (keyed like `ItemActor`).
 *   No model runs here: profiles are computed by the outbox after an item is
 *   created (L35), so this is not a model-backed field.
 * - `PersonFlavourProfile` — a person's lean per axis, per type, as
 *   `TasteActor.profile` computes it; `taste.ts` puts it on `TasteProfile`.
 *
 * Each axis carries the lexicon's own words (`label`, `low`, `high`) from
 * `FLAVOUR_AXES`, so the client never keeps a copy. An axis the lexicon no
 * longer names is dropped rather than shown without words.
 *
 * Both are null while the deployment does not serve flavour profiles
 * (`viewer.aiCapabilities.flavourProfiles`), so a client cannot show a
 * feature the deployment has switched off by asking for the field anyway.
 *
 * The axis and type lists are connections: §1.5 allows a list of objects only
 * as a connection's edges, even one the lexicon bounds (N27).
 */
import type {
  FlavourAxis,
  ItemFlavourProfileDto,
  ItemType,
  PersonFlavourProfileDto,
} from "@cellar-assistant/contracts";
import {
  FLAVOUR_AXES,
  FlavourProfileActorDescriptor,
  flavourProfileActorId,
  offsetPage,
  UserActorDescriptor,
} from "@cellar-assistant/contracts";
import type { ApiContext } from "../context.ts";
import { builder } from "./builder.ts";
import { ItemInterface, ItemTypeEnum } from "./item.ts";
import { connectionFromPage, toPageArgs } from "./pagination.ts";

/**
 * Whether this deployment serves flavour profiles to a signed-in viewer.
 * `false` for a signed-out caller, without asking any actor.
 */
export const flavourProfilesOn = async (
  context: ApiContext,
): Promise<boolean> => {
  const viewerId = context.ctx.viewerId;
  if (viewerId === null) return false;
  const capabilities = await context
    .actor(UserActorDescriptor, viewerId)
    .aiCapabilities();
  return capabilities.flavourProfiles;
};

type Worded<T> = T & {
  readonly label: string;
  readonly low: string;
  readonly high: string;
};

/** Each entry with its lexicon axis's words; an unknown axis is dropped. */
const worded = <T extends { readonly axis: string }>(
  type: ItemType,
  entries: readonly T[],
): Worded<T>[] => {
  const byId = new Map<string, FlavourAxis>(
    FLAVOUR_AXES[type].map((axis) => [axis.id, axis]),
  );
  return entries.flatMap((entry) => {
    const axis = byId.get(entry.axis);
    return axis === undefined
      ? []
      : [{ ...entry, label: axis.label, low: axis.low, high: axis.high }];
  });
};

type AxisLevel = Worded<ItemFlavourProfileDto["axes"][number]>;
type ItemFlavourProfile = {
  readonly axes: readonly AxisLevel[];
  readonly lexiconVersion: number;
};

const FlavourAxisLevelType = builder
  .objectRef<AxisLevel>("FlavourAxisLevel")
  .implement({
    description: "One flavour axis of an item, with the lexicon's words.",
    fields: (t) => ({
      axis: t.exposeString("axis", { description: "The lexicon's axis id." }),
      label: t.exposeString("label", { description: 'The axis: "Body".' }),
      low: t.exposeString("low", { description: "Its low end's words." }),
      high: t.exposeString("high", { description: "Its high end's words." }),
      level: t.int({
        nullable: true,
        description:
          "0 (the low end) to 4 (the high end); null when the model was not " +
          "sure. Show null as no reading, never as a middle value.",
        resolve: (axis) => axis.level,
      }),
    }),
  });

const FlavourAxisLevelConnection = builder.connectionObject(
  { type: FlavourAxisLevelType, name: "FlavourAxisLevelConnection" },
  { name: "FlavourAxisLevelEdge" },
);

const ItemFlavourProfileType = builder
  .objectRef<ItemFlavourProfile>("ItemFlavourProfile")
  .implement({
    description:
      "An item's flavour, one level per axis of its type, in lexicon order.",
    fields: (t) => ({
      axes: t.field({
        type: FlavourAxisLevelConnection,
        args: t.arg.connectionArgs(),
        resolve: (profile, args) =>
          connectionFromPage(offsetPage(profile.axes, toPageArgs(args))),
      }),
      lexiconVersion: t.exposeInt("lexiconVersion"),
    }),
  });

builder.interfaceField(ItemInterface, "flavourProfile", (t) =>
  t.field({
    type: ItemFlavourProfileType,
    nullable: true,
    description:
      "Decisions part F: the item's flavour profile. Null when it has none " +
      "yet, for a signed-out caller, and while " +
      "`viewer.aiCapabilities.flavourProfiles` is false. For item detail " +
      "only: each item is one actor call, so no list selects it. Reads, " +
      "calls no model.",
    resolve: async (item, _args, context) => {
      if (!(await flavourProfilesOn(context))) return null;
      const profile = await context
        .actor(FlavourProfileActorDescriptor, flavourProfileActorId(item))
        .profile();
      if (profile === null) return null;
      return {
        axes: worded(item.type, profile.axes),
        lexiconVersion: profile.lexiconVersion,
      };
    },
  }),
);

type TypeLean = PersonFlavourProfileDto["byType"][number];
type Lean = Worded<TypeLean["axes"][number]>;

const FlavourLeanType = builder.objectRef<Lean>("FlavourLean").implement({
  description:
    "Which way a person leans on one axis, with the lexicon's words.",
  fields: (t) => ({
    axis: t.exposeString("axis", { description: "The lexicon's axis id." }),
    label: t.exposeString("label"),
    low: t.exposeString("low"),
    high: t.exposeString("high"),
    lean: t.exposeFloat("lean", {
      description: "From -1 (toward `low`) to 1 (toward `high`).",
    }),
  }),
});

const FlavourLeanConnection = builder.connectionObject(
  { type: FlavourLeanType, name: "FlavourLeanConnection" },
  { name: "FlavourLeanEdge" },
);

const TypeFlavourLeanType = builder
  .objectRef<TypeLean>("TypeFlavourLean")
  .implement({
    description:
      "A person's flavour lean for one item type they have rated. `axes` is " +
      "empty below the floor (8 rated items with a flavour profile), and " +
      "holds only axes at least 8 of those items have a level for.",
    fields: (t) => ({
      type: t.field({ type: ItemTypeEnum, resolve: (lean) => lean.type }),
      items: t.exposeInt("items", {
        description: "Rated items of this type that have a flavour profile.",
      }),
      rated: t.exposeInt("rated", {
        description:
          "Rated items of this type, with a flavour profile or not. Beside " +
          "`items` it tells the two floors apart: rate more, or wait for reads.",
      }),
      axes: t.field({
        type: FlavourLeanConnection,
        args: t.arg.connectionArgs(),
        resolve: (lean, args) =>
          connectionFromPage(
            offsetPage(worded(lean.type, lean.axes), toPageArgs(args)),
          ),
      }),
    }),
  });

const TypeFlavourLeanConnection = builder.connectionObject(
  { type: TypeFlavourLeanType, name: "TypeFlavourLeanConnection" },
  { name: "TypeFlavourLeanEdge" },
);

export const PersonFlavourProfileType = builder
  .objectRef<PersonFlavourProfileDto>("PersonFlavourProfile")
  .implement({
    description:
      "A person's flavour lean, one entry per item type they have rated.",
    fields: (t) => ({
      byType: t.field({
        type: TypeFlavourLeanConnection,
        args: t.arg.connectionArgs(),
        resolve: (profile, args) =>
          connectionFromPage(offsetPage(profile.byType, toPageArgs(args))),
      }),
    }),
  });
