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
 * Stand-in photos (phase 5A seed, CEL-22 / S20): six wines on the lead shelf that have no photo of
 * their own. The boards draw each with another cast wine's photo (their `NEEDS_SEED_PHOTO`), so
 * the seed attaches the same file to them and board and app share a cast. Named by item name, since
 * two are corpus items whose keys the corpus derives. These photos do not show the item's own label
 * (DSA-74), which is why they are not in ATTRIBUTION.json (whose rule is label = item).
 */
export const STAND_INS: readonly {
  readonly name: string;
  readonly file: string;
}[] = [
  { name: "Billecart-Salmon Brut Rosé", file: "x_w034.jpg" },
  { name: "Cascina Tessaro Vigna Alta", file: "x_w048.jpg" },
  { name: "Catena Zapata Malbec Argentino", file: "x_w044.jpg" },
  { name: "Château Guiraud Sauternes", file: "x_w040.jpg" },
  { name: "Château Maucourt Terrasses du Midi", file: "x_w038.jpg" },
  { name: "Cloudy Bay Sauvignon Blanc", file: "x_w050.jpg" },
];

type Target = { readonly id: string; readonly type: string };

/**
 * Upload `file` from photos/ once under `fileKey` (a verified file is not uploaded again), as
 * `email`, in the object-key namespace `kind`. Returns the file id.
 */
export async function uploadPhoto(
  email: string,
  file: string,
  fileKey: string,
  kind = "item-image",
): Promise<string> {
  const path = `${PHOTOS_DIR}${file}`;
  if (!existsSync(path)) throw new Error(`${file} is not in photos/`);
  const contentType = CONTENT_TYPES[extname(file).toLowerCase()];
  if (contentType === undefined)
    throw new Error(`${file}: not a jpeg, png or webp`);
  const fileId = fixtureId(fileKey);
  if (
    !(await exists(
      sql`select 1 from files where id = ${fileId}::uuid and verified_at is not null`,
    ))
  ) {
    const t = await run(
      email,
      CREATE_UPLOAD_TARGET,
      { fileId, input: { kind, contentType } },
      "UploadTarget",
    );
    const put = await fetch(String(t?.uploadUrl), {
      method: "PUT",
      headers: { "content-type": contentType },
      body: readFileSync(path),
    });
    if (!put.ok)
      throw new Error(`${file} PUT: ${put.status} ${await put.text()}`);
    await run(email, VERIFY_UPLOAD, { fileId }, "File");
  }
  return fileId;
}

/** Upload `file` once under `fileKey` and attach it to `target` as `email`. */
async function attachPhoto(
  email: string,
  file: string,
  fileKey: string,
  imageKey: string,
  target: Target,
): Promise<void> {
  const fileId = await uploadPhoto(email, file, fileKey);
  await run(
    email,
    ATTACH_ITEM_IMAGE,
    {
      itemId: target.id,
      type: target.type,
      input: { fileId, imageId: fixtureId(imageKey), isPublic: true },
    },
    "ItemImage",
    { conflictOk: true },
  );
}

/**
 * Upload and attach every listed photo as `email`. `item` resolves a corpus key to its row; an
 * unknown key, or a listed file that is not on disk, is an error. Returns how many were attached.
 */
export async function loadPhotos(
  email: string,
  item: (key: string) => Target,
): Promise<number> {
  let attached = 0;
  for (const a of readAttribution()) {
    await attachPhoto(
      email,
      a.file,
      `photo:${a.file}`,
      `item-image:${a.file}`,
      item(a.item),
    );
    attached++;
  }
  return attached;
}

/**
 * Attach STAND_INS as `email`. `byName` resolves an item name to its row, or undefined; a name it
 * cannot resolve is an error, so a renamed item fails the stage instead of attaching nowhere (or to
 * the wrong item). Each stand-in is its own file and image, never the original's.
 */
export async function loadStandIns(
  email: string,
  byName: (name: string) => Target | undefined,
  list: readonly { readonly name: string; readonly file: string }[] = STAND_INS,
): Promise<number> {
  const targets = list.map((s) => {
    const t = byName(s.name);
    if (t === undefined)
      throw new Error(`stand-in photo for unknown item "${s.name}"`);
    if (t.type !== "WINE")
      throw new Error(`stand-in "${s.name}" is a ${t.type}, not a wine`);
    return { ...s, target: t };
  });
  for (const s of targets)
    await attachPhoto(
      email,
      s.file,
      `photo:stand-in:${s.name}`,
      `item-image:stand-in:${s.name}`,
      s.target,
    );
  return targets.length;
}
