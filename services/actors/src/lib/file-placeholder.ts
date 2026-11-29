/**
 * `ItemActor`'s edge to `FileActor.placeholder` — the ThumbHash of one stored
 * image. Its own module for the same reason as `file-verification.ts`: the
 * download and the decode happen in `FileActor`, which owns the object, so an
 * `ItemActor` turn makes no outbound call of its own (§8.5,
 * `no-external-calls.test.ts`). Injected as a type so a test can answer
 * without a sidecar.
 */
import type { Ctx, FilePlaceholder } from "@cellar-assistant/contracts";
import { FileActorDescriptor } from "@cellar-assistant/contracts";
import { internal } from "./internal-client.ts";

export type PlaceholderOf = (
  ctx: Ctx,
  fileId: string,
) => Promise<FilePlaceholder>;

export const daprPlaceholderOf: PlaceholderOf = (ctx, fileId) =>
  internal(ctx)(FileActorDescriptor, fileId).placeholder();
