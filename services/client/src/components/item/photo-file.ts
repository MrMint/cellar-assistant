import { libraryImageToDataUrl } from "@/lib/camera/library-image";
import { dataUrlToFile } from "@/lib/items/data-url";

/** The largest photo the server takes (`MAX_UPLOAD_BYTES`, file-actor.ts). */
const MAX_PHOTO_BYTES = 20 * 1024 * 1024;

/** A photo to look at, then save. */
export type PhotoDraft = { readonly file: File; readonly url: string };

/** Whether a file's first bytes are a picture's. */
const looksLikePhoto = async (file: File): Promise<boolean> => {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const head = String.fromCharCode(...bytes);
  return (
    head.startsWith("\xff\xd8\xff") ||
    head.startsWith("\x89PNG") ||
    head.startsWith("GIF8") ||
    (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") ||
    head.startsWith("BM") ||
    head.startsWith("II*\0") ||
    head.startsWith("MM\0*") ||
    /^ftyp(?:hei|hev|mif1|msf1|avi[fs])/.test(head.slice(4))
  );
};

/**
 * A file picked from the library, checked and made capture-sized on the
 * phone (CAPTURE-22), or why it can't be used.
 */
export const pickedPhoto = async (
  picked: File,
): Promise<PhotoDraft | string> => {
  if (!(await looksLikePhoto(picked))) {
    return "That file isn’t a photo. Choose another.";
  }
  const url = await libraryImageToDataUrl(picked);
  // Where the browser can't decode it, the URL holds the file as it was.
  const file = dataUrlToFile(url, picked.name) ?? picked;
  return file.size > MAX_PHOTO_BYTES
    ? "That photo is too big (20 MB at most). Choose another."
    : { file, url };
};
