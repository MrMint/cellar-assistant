/**
 * LB43 (R-513): a phone that closes the page while a photo is on its way ends
 * the upload, and the photo with it. Nothing can be kept then, so a mark is
 * put down for as long as it is on its way, and a mark nobody holds any more
 * is a photo that was lost: the account's next visit says so, once.
 *
 * A mark is held by a web lock, which the browser lets go with the page that
 * took it. Without locks one still being sent in another tab can't be told
 * from a lost one, so nothing is marked and nothing is said.
 */
const PREFIX = "ca.photo.going";

const local = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};
const locks = (): LockManager | null => globalThis.navigator?.locks ?? null;

const keysOf = (prefix: string): string[] => {
  const store = local();
  if (store === null || locks() === null) return [];
  try {
    return Array.from({ length: store.length }, (_, i) => store.key(i)).flatMap(
      (key) => (key?.startsWith(`${prefix}:`) ? [key] : []),
    );
  } catch {
    return [];
  }
};

/** Anyone's mark on this device: whose it is takes the session to know. */
export const isAnyPhotoMarked = (): boolean => keysOf(PREFIX).length > 0;

/** `count` photos of this account's are on their way. Returns the end of it. */
export const markPhotos = (userId: string | null, count = 1): (() => void) => {
  const [store, held] = [local(), locks()];
  if (userId === null || store === null || held === null) return () => {};
  const key = `${PREFIX}:${userId}:${crypto.randomUUID()}`;
  let released = false;
  let release = () => {};
  const going = new Promise<void>((resolve) => {
    release = resolve;
  });
  // The mark goes down once it is held, or another tab could take it for lost.
  held
    .request(key, () => {
      if (!released) store.setItem(key, String(count));
      return going;
    })
    .catch(() => {});
  return () => {
    released = true;
    try {
      store.removeItem(key);
    } catch {
      // Storage was taken away: so was the mark.
    }
    release();
  };
};

/** How many of this account's photos were lost. Each is told once. */
export const takeLostPhotos = async (userId: string): Promise<number> => {
  const marked = keysOf(`${PREFIX}:${userId}`);
  if (marked.length === 0) return 0;
  const { held = [] } = (await locks()?.query()) ?? {};
  const going = new Set(held.map(({ name }) => name));
  const store = local();
  let lost = 0;
  for (const key of marked) {
    if (going.has(key)) continue;
    const count = Number(store?.getItem(key) ?? 0);
    store?.removeItem(key);
    lost += count;
  }
  return lost;
};
