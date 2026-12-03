/**
 * The browser half of menu page framing: a capture's data URL in, a page's
 * corners (as fractions of the photo) out, and the flattened page back as a
 * JPEG data URL. The arithmetic is `page-quad.ts`; this only moves pixels
 * between an image, a canvas and typed arrays.
 *
 * Every step fails soft. A photo that cannot be decoded, a canvas that will
 * not give its pixels, or a quad that will not warp all leave the person with
 * the photo they took — the menu is sent uncropped, and nothing says so.
 */
import { LIBRARY_IMAGE_MAX_SIDE } from "@/lib/camera/library-image";
import {
  DETECT_SIDE,
  detectPageQuad,
  flatSize,
  type Quad,
  scaleQuad,
  warpPerspective,
} from "./page-quad";

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The photo could not be read."));
    image.src = src;
  });

const canvasOf = (width: number, height: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  return context === null ? null : { canvas, context };
};

/**
 * The menu page in a photo, as corners in 0–1 of its width and height, or
 * `null` when no page is found with confidence (or the browser cannot look).
 */
export const findPage = async (photo: string): Promise<Quad | null> => {
  if (typeof document === "undefined") return null;
  try {
    const image = await loadImage(photo);
    const { naturalWidth: w, naturalHeight: h } = image;
    if (w === 0 || h === 0) return null;
    const scale = Math.min(1, DETECT_SIDE / Math.max(w, h));
    const dw = Math.max(1, Math.round(w * scale));
    const dh = Math.max(1, Math.round(h * scale));
    const surface = canvasOf(dw, dh);
    if (surface === null) return null;
    surface.context.drawImage(image, 0, 0, dw, dh);
    const { data } = surface.context.getImageData(0, 0, dw, dh);
    const gray = new Float32Array(dw * dh);
    for (let index = 0; index < gray.length; index += 1) {
      const o = index * 4;
      gray[index] =
        0.299 * (data[o] as number) +
        0.587 * (data[o + 1] as number) +
        0.114 * (data[o + 2] as number);
    }
    const found = detectPageQuad(gray, dw, dh);
    return found === null ? null : scaleQuad(found.quad, 1 / dw, 1 / dh);
  } catch {
    return null;
  }
};

/**
 * The page inside `corners` (0–1 fractions) flattened into a rectangle, as a
 * JPEG data URL no larger than a capture; the photo unchanged if anything
 * along the way refuses.
 */
export const flattenPage = async (
  photo: string,
  corners: Quad,
): Promise<string> => {
  if (typeof document === "undefined") return photo;
  try {
    const image = await loadImage(photo);
    const { naturalWidth: w, naturalHeight: h } = image;
    const source = canvasOf(w, h);
    if (source === null) return photo;
    source.context.drawImage(image, 0, 0);
    const pixels = source.context.getImageData(0, 0, w, h);
    const quad = scaleQuad(corners, w, h);
    const size = flatSize(quad, LIBRARY_IMAGE_MAX_SIDE, {
      width: w,
      height: h,
    });
    const flat = warpPerspective(pixels, quad, size);
    if (flat === null) return photo;
    const out = canvasOf(size.width, size.height);
    if (out === null) return photo;
    out.context.putImageData(
      new ImageData(new Uint8ClampedArray(flat), size.width, size.height),
      0,
      0,
    );
    return out.canvas.toDataURL("image/jpeg", 0.92);
  } catch {
    return photo;
  }
};
