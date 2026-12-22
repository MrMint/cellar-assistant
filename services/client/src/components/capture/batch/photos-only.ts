import { notify } from "@/components/app/notify";

/** The photos among `files`; what isn't one is left out, and said (CAPTURE-24). */
export const photosOnly = (files: Iterable<File>): File[] => {
  const all = Array.from(files);
  const photos = all.filter((file) => file.type.startsWith("image/"));
  const left = all.length - photos.length;
  if (left > 0) {
    notify(
      left === 1
        ? "This file isn't a photo. Choose a JPEG, PNG or HEIC."
        : `${left} files aren't photos. Choose JPEG, PNG or HEIC.`,
      { tone: "error" },
    );
  }
  return photos;
};
