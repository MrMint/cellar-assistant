type Photo = {
  placeholder?: string | null;
  file?: { url: string } | null;
} | null;

/**
 * A bottle's picture: its own chosen photo (G15), else the drink's first
 * (VK-2). One rule for the cellar's tiles, Home's Open and Drink soon.
 */
export const bottlePhotoOf = (bottle: {
  displayImage?: Photo;
  item?: { images?: { edges: readonly { node: Photo }[] } | null } | null;
}): { url: string; placeholder: string | null } | null => {
  const own = bottle.displayImage;
  const photo = own?.file ? own : bottle.item?.images?.edges[0]?.node;
  return photo?.file
    ? { url: photo.file.url, placeholder: photo.placeholder ?? null }
    : null;
};
