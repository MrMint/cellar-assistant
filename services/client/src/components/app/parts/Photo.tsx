"use client";

import Image, { type ImageProps } from "next/image";
import { type ReactNode, useState } from "react";

/**
 * A photo's URL until it fails to load, then null, so the caller draws its
 * no-photo face and not the browser's broken-image icon.
 */
export const usePhoto = (
  url: string | null | undefined,
): { url: string | null; onError: () => void } => {
  const [failed, setFailed] = useState<string | null>(null);
  return {
    url: url && url !== failed ? url : null,
    onError: () => setFailed(url ?? null),
  };
};

type PhotoProps = {
  url: string | null | undefined;
  /** The no-photo face: the kind's glyph or plate. */
  fallback: ReactNode;
};

/** A decorative photo filling its box, or `fallback` without one (VJ-6). */
export function Photo({
  url,
  fallback,
  ...image
}: PhotoProps & Omit<ImageProps, "src" | "alt" | "fill" | "onError">) {
  const photo = usePhoto(url);
  if (photo.url === null) return fallback;
  return (
    <Image
      key={photo.url}
      {...image}
      src={photo.url}
      alt=""
      fill
      onError={photo.onError}
    />
  );
}

/** The same for a free-form URL, which `next/image` would need allowlisted. */
export function ExternalPhoto({
  url,
  fallback,
  className,
}: PhotoProps & { className?: string }) {
  const photo = usePhoto(url);
  if (photo.url === null) return fallback;
  return (
    // biome-ignore lint/performance/noImgElement: a free-form URL; next/image would need its host allowlisted.
    <img
      // One that failed before hydration never fires `error` again.
      ref={(node) => {
        if (node?.complete && node.naturalWidth === 0) photo.onError();
      }}
      src={photo.url}
      alt=""
      loading="lazy"
      decoding="async"
      onError={photo.onError}
      className={className}
    />
  );
}
