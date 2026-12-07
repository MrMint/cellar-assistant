/**
 * Where `/brands` goes now (L19, CEL-51): `/makers`, the index, with no
 * term; `/search` with the Brands section when an old `?q=` carries one.
 */
export const brandsRedirectHref = (q: string | string[] | undefined) => {
  const term = ((Array.isArray(q) ? q[0] : q) ?? "").trim();
  if (term === "") return "/makers";
  const params = new URLSearchParams({ in: "brands", q: term });
  return `/search?${params.toString()}`;
};

/** A maker's page (L19): `/makers/[id]`; `/brands/[id]` redirects here. */
export const makerHref = (id: string): string =>
  `/makers/${encodeURIComponent(id)}`;
