/**
 * The one rule for what was typed before the session said whose draft to open
 * (R-43): the older draft comes back, and each field `now` that says something
 * else than the `blank` form is laid over it.
 */
export const layOver = <T extends object>(
  kept: T,
  now: T,
  blank: Partial<T>,
): T => ({
  ...kept,
  ...Object.fromEntries(
    Object.entries(now).filter(
      ([field, value]) =>
        JSON.stringify(value) !== JSON.stringify(blank[field as keyof T]),
    ),
  ),
});
