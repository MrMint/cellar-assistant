/**
 * The photo loader (boards-cast plan, MC-photos and L4). Every file listed in
 * `../photos/ATTRIBUTION.json` is uploaded through the app's own path (`createUploadTarget`, a PUT
 * to the presigned URL, `verifyUpload`) and attached to the corpus item it names
 * (`attachItemImage`). With the list empty, as it ships, nothing happens and every item shows the
 * app's placeholder.
 *
 * `../photos/WANTED.json` (`[{ item, query }]`) is the list the lead shows the owner before any
 * download: the items that should carry a photo, with a search phrase each. No stream downloads.
 */
import { existsSync, readFileSync } from "node:fs";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { fixtureId, gql, run } from "./api.ts";
import { exists, sql } from "./db.ts";

export type Attribution = {
  readonly file: string;
  /** A corpus item key. */
  readonly item: string;
  readonly source: string;
  readonly author: string;
  readonly licence: string;
};

export type Wanted = { readonly item: string; readonly query: string };

export const PHOTOS_DIR = fileURLToPath(new URL("../photos/", import.meta.url));

export const readAttribution = (): Attribution[] =>
  JSON.parse(
    readFileSync(`${PHOTOS_DIR}ATTRIBUTION.json`, "utf8"),
  ) as Attribution[];

export const readWanted = (): Wanted[] =>
  JSON.parse(readFileSync(`${PHOTOS_DIR}WANTED.json`, "utf8")) as Wanted[];

const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

const CREATE_UPLOAD_TARGET = gql`
  mutation FixtureCreateUploadTarget($fileId: ID, $input: CreateUploadTargetInput!) {
    createUploadTarget(fileId: $fileId, input: $input) {
      __typename
      ... on UploadTarget { fileId uploadUrl }
      ... on Error { message }
    }
  }
`;
const VERIFY_UPLOAD = gql`
  mutation FixtureVerifyUpload($fileId: ID!) {
    verifyUpload(fileId: $fileId) {
      __typename
      ... on File { id }
      ... on Error { message }
    }
  }
`;
const ATTACH_ITEM_IMAGE = gql`
  mutation FixtureAttachItemImage($itemId: ID!, $type: ItemType!, $input: AttachItemImageInput!) {
    attachItemImage(itemId: $itemId, type: $type, input: $input) {
      __typename
      ... on ItemImage { id }
      ... on Error { message }
    }
  }
`;

/**
 * Upload and attach every listed photo as `email`. `item` resolves a corpus key to its row; an
 * unknown key, or a listed file that is not on disk, is an error. Returns how many were attached.
 */
export async function loadPhotos(
  email: string,
  item: (key: string) => { readonly id: string; readonly type: string },
): Promise<number> {
  let attached = 0;
  for (const a of readAttribution()) {
    const path = `${PHOTOS_DIR}${a.file}`;
    if (!existsSync(path))
      throw new Error(`ATTRIBUTION.json lists ${a.file}, not in photos/`);
    const contentType = CONTENT_TYPES[extname(a.file).toLowerCase()];
    if (contentType === undefined)
      throw new Error(`${a.file}: not a jpeg, png or webp`);
    const target = item(a.item);
    const fileId = fixtureId(`photo:${a.file}`);
    if (
      !(await exists(
        sql`select 1 from files where id = ${fileId}::uuid and verified_at is not null`,
      ))
    ) {
      const t = await run(
        email,
        CREATE_UPLOAD_TARGET,
        { fileId, input: { kind: "item-image", contentType } },
        "UploadTarget",
      );
      const put = await fetch(String(t?.uploadUrl), {
        method: "PUT",
        headers: { "content-type": contentType },
        body: readFileSync(path),
      });
      if (!put.ok)
        throw new Error(`${a.file} PUT: ${put.status} ${await put.text()}`);
      await run(email, VERIFY_UPLOAD, { fileId }, "File");
    }
    await run(
      email,
      ATTACH_ITEM_IMAGE,
      {
        itemId: target.id,
        type: target.type,
        input: {
          fileId,
          imageId: fixtureId(`item-image:${a.file}`),
          isPublic: true,
        },
      },
      "ItemImage",
      { conflictOk: true },
    );
    attached++;
  }
  return attached;
}
