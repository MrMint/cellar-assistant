const PRIVACY_WORDS = {
  PRIVATE: "Private",
  FRIENDS: "Friends",
  PUBLIC: "Everyone",
} as const;

/**
 * The list bar's meta line on `/map?list=<id>` (PLC-20): who sees the list,
 * then its size. H5-91: an empty list says only who sees it, never
 * "· 0 places".
 */
export function listBarMeta(
  privacy: keyof typeof PRIVACY_WORDS,
  count: number,
): string {
  const who = PRIVACY_WORDS[privacy];
  if (count <= 0) return who;
  return `${who} · ${count} ${count === 1 ? "place" : "places"}`;
}
