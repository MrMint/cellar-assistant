/**
 * The photo router's answer, as the capture surface acts on it (decisions I,
 * `Capture-Scan`). Plain module (`route-photo.test.ts`).
 *
 * The server keeps the floor (`ROUTER_FLOOR`, 0.9): below it `kind` and
 * `itemType` come back null. Here only the binding rule is applied: a label,
 * a menu or a recipe moves the photo; `OTHER` at any confidence, `null`, and
 * every failure of the call show the ask (`What is it?`, L46, L47). It never
 * shows a number.
 */
import type { Client } from "urql";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { uploadFile } from "@/lib/api/files";
import { dataUrlToFile } from "@/lib/items/data-url";

export type RouteAnswer =
  /** A label: read it, in the kind the photo shows when the router named one. */
  | { to: "label"; itemType: ApiItemType | null }
  | { to: "menu" }
  | { to: "recipe" }
  /** Could not tell, or the call failed: the person picks. */
  | { to: "ask" };

type Classified =
  | {
      __typename: "CapturePhotoClassification";
      kind: string | null;
      itemType: string | null;
    }
  | { __typename: string };

/** One answer of `classifyCapturePhoto` (or none at all) as a route. */
export const routeOf = (answer: Classified | null | undefined): RouteAnswer => {
  if (
    answer === null ||
    answer === undefined ||
    answer.__typename !== "CapturePhotoClassification" ||
    !("kind" in answer)
  ) {
    return { to: "ask" };
  }
  switch (answer.kind) {
    case "LABEL":
      return {
        to: "label",
        itemType: (answer.itemType as ApiItemType | null) ?? null,
      };
    case "MENU":
      return { to: "menu" };
    case "RECIPE":
      return { to: "recipe" };
    default:
      // OTHER, null (below the floor), or a kind this client does not know.
      return { to: "ask" };
  }
};

/** The `useMutation(ClassifyCapturePhotoMutation)` executor. */
export type Classify = (variables: { fileId: string }) => Promise<{
  data?: { classifyCapturePhoto?: Classified | null } | null;
}>;

/** Ask the router about an uploaded file. Never throws: a failure asks. */
export const classifyFile = async (
  classify: Classify,
  fileId: string,
): Promise<RouteAnswer> => {
  try {
    const response = await classify({ fileId });
    return routeOf(response.data?.classifyCapturePhoto);
  } catch {
    return { to: "ask" };
  }
};

export type Routed = { answer: RouteAnswer; fileId?: string };

/**
 * Upload the photo as a label file (the label read takes the same file, so
 * a label is uploaded once), then ask the router. Never throws: an upload
 * that failed asks too, with no file.
 */
export const routePhoto = async (
  client: Client,
  classify: Classify,
  photo: string,
  upload: typeof uploadFile = uploadFile,
): Promise<Routed> => {
  const file = dataUrlToFile(photo, "front-label.jpg");
  if (file === null) return { answer: { to: "ask" } };
  let fileId: string;
  try {
    fileId = await upload(client, file, "label-front");
  } catch {
    return { answer: { to: "ask" } };
  }
  return { answer: await classifyFile(classify, fileId), fileId };
};
