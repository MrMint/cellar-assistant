/**
 * The blurred stand-in a photo shows while it loads: a ThumbHash
 * (https://evanw.github.io/thumbhash/), stored in `item_image.placeholder`.
 *
 * ## Why a ThumbHash, and why here
 *
 * Before the 2026-10 migration a Hasura event posted every new image to an
 * external plaiceholder service and stored the PNG data URL it answered (a few
 * hundred bytes). That function did not survive the move, so every photo
 * uploaded since has no placeholder and pops in. A ThumbHash is ~25 bytes for
 * the same job, keeps more colour and the image's aspect ratio, and needs no
 * service: `sharp` shrinks the photo and `thumbhash` encodes it, in this
 * process.
 *
 * ## The stored format
 *
 * `th:` + the hash in base64. The prefix is what tells the client
 * (`getNextPlaceholder`) a hash it must decode from a legacy plaiceholder data
 * URL it can use as it is. Both stay valid; a backfill
 * (`MaintenanceActor.backfillImagePlaceholders`) replaces the legacy ones.
 */
import sharp from "sharp";
import { rgbaToThumbHash } from "thumbhash";
import { THUMBHASH_PREFIX } from "./thumbhash-format.ts";

export {
  isThumbHashPlaceholder,
  THUMBHASH_PREFIX,
} from "./thumbhash-format.ts";

/** ThumbHash's encoder takes at most 100×100 pixels. */
const MAX_SIDE = 100;

/**
 * Encode one image's bytes as a stored placeholder (`th:<base64>`).
 *
 * `rotate()` with no argument applies the EXIF orientation first, so a phone
 * photo's blur is the right way up — the same orientation `/_next/image`
 * serves the photo itself in. Throws whatever `sharp` throws for bytes it
 * cannot decode; the caller decides whether that is fatal.
 */
export const encodeImagePlaceholder = async (
  bytes: Uint8Array,
): Promise<string> => {
  const { data, info } = await sharp(bytes)
    .rotate()
    .resize(MAX_SIDE, MAX_SIDE, { fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const hash = rgbaToThumbHash(info.width, info.height, data);
  return THUMBHASH_PREFIX + Buffer.from(hash).toString("base64");
};
