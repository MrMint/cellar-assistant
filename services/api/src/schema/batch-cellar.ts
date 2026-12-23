/**
 * "12 to Home": bottles and the cellar they go to, as a batch says it and as
 * To finish's head does. A module of its own, because `bottle-batch.ts` reads
 * `item-onboarding.ts` and both draw it.
 */
import type { BatchCellarDto } from "@cellar-assistant/contracts";
import { NotFoundError } from "@cellar-assistant/contracts";
import type { ApiContext } from "../context.ts";
import { builder } from "./builder.ts";
import { CellarLoadable, CellarType } from "./cellar.ts";

/** Null for a cellar that is gone, or that the viewer may no longer see. */
const cellarOrNull = async (cellarId: string, context: ApiContext) => {
  try {
    return await CellarLoadable.getDataloader(context).load(cellarId);
  } catch (cause) {
    if (cause instanceof NotFoundError) return null;
    throw cause;
  }
};

const BatchCellarType = builder
  .objectRef<BatchCellarDto>("BatchCellar")
  .implement({
    description: "Bottles, and the cellar they went or would go into.",
    fields: (t) => ({
      cellar: t.field({
        type: CellarType,
        nullable: true,
        description: "Null once it is deleted, or no longer yours to see.",
        resolve: (row, _args, context) => cellarOrNull(row.cellarId, context),
      }),
      bottles: t.exposeInt("bottles"),
    }),
  });

export const BatchCellarConnection = builder.connectionObject(
  { type: BatchCellarType, name: "BatchCellarConnection" },
  { name: "BatchCellarEdge" },
);
