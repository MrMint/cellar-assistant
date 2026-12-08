/**
 * `dev:fixture --export-cast <path>` (boards-cast plan, MC-cast): what the app shows each fixture
 * user, read back through the GraphQL API as that user, never from a stage's own data.
 *
 * `owner` and `user` fields carry the fixture user's KEY (`me`, `test`, …), not their uuid, so a
 * board can name them and two applies compare equal once ids are mapped to names.
 *
 * Limits, from what the API offers a viewer: items are the ones in the viewer's cellars and tier
 * lists; ratings are `item.myReview` on those items (there is no "my reviews" list); places are every
 * place the viewer reaches in their own data, their place interactions (saved, visited, rated: what
 * the map's list reads) and the places on their tier lists, by id (FR-5); scans are the viewer's own
 * menu scans (`/map/scans`), empty when the fixture makes none.
 *
 * Every document is `gql`-tagged and substitutes only the module-level constants above it, so
 * `services/client/src/lib/dev-checks/fixture-documents.test.ts` validates each one offline.
 */
import { call, type Data, gql } from "./lib/api.ts";
import type { FixtureUser } from "./types.ts";

export interface Cast {
  fixture: string;
  today: string;
  users: { key: string; id: string; name: string; email: string }[];
  /**
   * `bottleCount` is `Cellar.itemCount`: the bottles still in the cellar, finished ones excluded
   * (CEL-18, H5-23), the number the shelf and the index card show.
   */
  cellars: { id: string; owner: string; name: string; bottleCount: number }[];
  items: {
    id: string;
    type: string;
    name: string;
    producer?: string;
    vintage?: number;
    /** A wine whose vintage is answered non-vintage (`vintage: null`, X19): the boards draw "NV" (H-54). */
    nv?: true;
  }[];
  ratings: { user: string; item: string; score: number }[];
  tierLists: {
    id: string;
    owner: string;
    name: string;
    bands: {
      band: number;
      entries: { kind: string; id: string; name: string }[];
    }[];
  }[];
  places: { id: string; name: string }[];
  recipes: { id: string; name: string }[];
  /**
   * The fixture users' own menu scans; `owner` is the user's key. `{scan:latest}` reads these.
   * `status` is the scan's `processingStatus` (`pending`, `processing`, `completed`, `failed`), so
   * a board of one state can name its scan.
   */
  scans: { id: string; owner: string; status?: string; createdAt?: string }[];
  /** Every maker in the brands index, by name: `{brand:<name>}` (an empty maker has no items). */
  brands: { id: string; name: string }[];
  /** Each fixture user's favourite items (`/favorites`), by user key. */
  favorites: { user: string; item: string }[];
  /** Each fixture user's want-to-try entries (`/want-to-try`): an item, a place or a recipe id. */
  wantToTry: { user: string; kind: string; id: string }[];
  counts: Record<string, number>;
}

const ERR = "... on ActorError { code message }";
const PAGE = 100;

const ITEM = `id type name myReview { score }
  brands(first: 5) { edges { node { isPrimary brand { name } } } }
  ... on Wine { vintage }`;

const ME = gql`query { me { id email profile { displayName } counts { bottles logs places tierLists } }
  needsDetailsCount
  myFriends(first: 1) { __typename ... on FriendConnection { totalCount } ${ERR} } }`;

const MY_CELLARS = gql`query($after: String) { myCellars(first: ${PAGE}, after: $after, section: MINE) {
  __typename ... on CellarConnection { pageInfo { hasNextPage endCursor }
    edges { node { id name createdById itemCount } } } ${ERR} } }`;

const CELLAR_ITEMS = gql`query($id: ID!, $after: String) { cellar(id: $id) { __typename
  ... on Cellar { items(first: ${PAGE}, after: $after) { pageInfo { hasNextPage endCursor }
    edges { node { id item { ${ITEM} } } } } } ${ERR} } }`;

const MY_TIER_LISTS = gql`query($after: String) { myTierLists(first: ${PAGE}, after: $after, section: MINE) {
  __typename ... on TierListConnection { pageInfo { hasNextPage endCursor }
    edges { node { id name createdById } } } ${ERR} } }`;

const TIER_LIST_ITEMS = gql`query($id: ID!, $after: String) { tierList(id: $id) { __typename
  ... on TierList { items(first: ${PAGE}, after: $after) { pageInfo { hasNextPage endCursor }
    edges { node { id band position entryType item { ${ITEM} } place { id name } } } } } ${ERR} } }`;

const MY_PLACES = gql`query($after: String) { myPlaceInteractions(first: ${PAGE}, after: $after) {
  __typename ... on PlaceInteractionConnection { pageInfo { hasNextPage endCursor }
    edges { node { place { id name } } } } ${ERR} } }`;

const MY_RECIPES = gql`query($after: String) { myRecipes(first: ${PAGE}, after: $after) {
  __typename ... on RecipeConnection { pageInfo { hasNextPage endCursor }
    edges { node { id name isDraft } } } ${ERR} } }`;

const MY_SCANS = gql`query($after: String) { myMenuScans(first: ${PAGE}, after: $after) {
  __typename ... on MenuScanConnection { pageInfo { hasNextPage endCursor }
    edges { node { id createdAt scannedAt processingStatus } } } ${ERR} } }`;

const BRANDS = gql`query($after: String) { brands(first: ${PAGE}, after: $after) {
  __typename ... on BrandConnection { pageInfo { hasNextPage endCursor }
    edges { node { id name } } } ${ERR} } }`;

const MY_RATED = gql`query($after: String) { rankings(scope: ME, first: ${PAGE}, after: $after) {
  __typename ... on RankingsConnection { pageInfo { hasNextPage endCursor }
    edges { node { item { ${ITEM} } } } } ${ERR} } }`;

const MY_FAVORITES = gql`query($after: String) { me { favorites(first: ${PAGE}, after: $after) {
  pageInfo { hasNextPage endCursor } edges { node { ${ITEM} } } } } }`;

const MY_WANT_TO_TRY = gql`query($after: String) { me { wantToTry(first: ${PAGE}, after: $after) {
  pageInfo { hasNextPage endCursor }
  edges { node { kind item { ${ITEM} } place { id name } recipe { id name } } } } } }`;

interface Conn {
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
  edges: { node: Data }[];
}

/** The connection at `pick(data)`, or a thrown error naming the actor error. */
function unwrap(label: string, value: Data | undefined, ok: string): Data {
  if (value === undefined || value === null) {
    throw new Error(`${label}: no result`);
  }
  if (value.__typename !== ok) {
    throw new Error(
      `${label}: ${value.__typename} ${value.code ?? ""} ${value.message ?? ""}`,
    );
  }
  return value;
}

async function pages(
  email: string,
  label: string,
  query: string,
  vars: Record<string, unknown>,
  pick: (d: Data) => Conn,
): Promise<Data[]> {
  const nodes: Data[] = [];
  let after: string | null = null;
  for (;;) {
    const conn = pick(await call(email, query, { ...vars, after }));
    for (const e of conn.edges) nodes.push(e.node);
    if (!conn.pageInfo.hasNextPage || conn.pageInfo.endCursor === null) break;
    after = conn.pageInfo.endCursor;
    if (nodes.length > 10_000) throw new Error(`${label}: runaway paging`);
  }
  return nodes;
}

function producerOf(item: Data): string | undefined {
  const edges = (item.brands?.edges ?? []) as { node: Data }[];
  const primary = edges.find((e) => e.node.isPrimary === true) ?? edges.at(0);
  const name = primary?.node.brand?.name;
  return typeof name === "string" ? name : undefined;
}

/** A wine answered non-vintage: the Wine fragment read, and its vintage null (X19). */
export function isNonVintage(item: Data): boolean {
  return "vintage" in item && item.vintage === null;
}

function vintageOf(item: Data): number | undefined {
  const v = item.vintage;
  if (typeof v !== "string" || v.length < 4) return undefined;
  const y = Number.parseInt(v.slice(0, 4), 10);
  return Number.isNaN(y) ? undefined : y;
}

export async function exportCast(
  fixture: string,
  today: string,
  fixtureUsers: readonly FixtureUser[],
): Promise<Cast> {
  const cast: Cast = {
    fixture,
    today,
    users: [],
    cellars: [],
    items: [],
    ratings: [],
    tierLists: [],
    places: [],
    recipes: [],
    scans: [],
    brands: [],
    favorites: [],
    wantToTry: [],
    counts: {},
  };
  const keyOf = new Map<string, string>(); // user id -> fixture key
  const items = new Map<string, Cast["items"][number]>();
  const ratings = new Map<string, Cast["ratings"][number]>();
  const cellars = new Map<string, Cast["cellars"][number]>();
  const places = new Map<string, Cast["places"][number]>();
  const recipes = new Map<string, Cast["recipes"][number]>();
  const tierLists = new Map<string, Cast["tierLists"][number]>();
  const scans = new Map<string, Cast["scans"][number]>();

  const me = new Map<string, Data>();
  for (const u of fixtureUsers) {
    const d = await call(u.email, ME);
    if (d.me === null || d.me === undefined) {
      throw new Error(`me: no viewer for ${u.email}`);
    }
    me.set(u.key, d);
    keyOf.set(d.me.id, u.key);
    cast.users.push({
      key: u.key,
      id: d.me.id,
      name: d.me.profile.displayName,
      email: d.me.email ?? u.email,
    });
  }
  const owner = (id: string) => keyOf.get(id) ?? id;

  const seeItem = (userKey: string, item: Data) => {
    if (!items.has(item.id)) {
      const producer = producerOf(item);
      const vintage = vintageOf(item);
      items.set(item.id, {
        id: item.id,
        type: String(item.type).toLowerCase(),
        name: item.name,
        ...(producer === undefined ? {} : { producer }),
        ...(vintage === undefined ? {} : { vintage }),
        ...(isNonVintage(item) ? { nv: true as const } : {}),
      });
    }
    const score = item.myReview?.score;
    if (typeof score === "number") {
      ratings.set(`${userKey}\0${item.id}`, {
        user: userKey,
        item: item.id,
        score,
      });
    }
  };

  for (const u of fixtureUsers) {
    const d = me.get(u.key) ?? {};
    for (const [k, v] of Object.entries(d.me.counts ?? {})) {
      if (typeof v === "number") cast.counts[`${u.key}.${k}`] = v;
    }
    cast.counts[`${u.key}.needsDetails`] = d.needsDetailsCount ?? 0;
    cast.counts[`${u.key}.friends`] =
      unwrap("myFriends", d.myFriends, "FriendConnection").totalCount ?? 0;

    const myCellars = await pages(
      u.email,
      "myCellars",
      MY_CELLARS,
      {},
      (r) => unwrap("myCellars", r.myCellars, "CellarConnection") as Conn,
    );
    for (const c of myCellars) {
      if (!cellars.has(c.id)) {
        cellars.set(c.id, {
          id: c.id,
          owner: owner(c.createdById),
          name: c.name,
          bottleCount: c.itemCount,
        });
      }
      const rows = await pages(
        u.email,
        "cellar.items",
        CELLAR_ITEMS,
        { id: c.id },
        (r) => unwrap("cellar", r.cellar, "Cellar").items as Conn,
      );
      for (const row of rows) seeItem(u.key, row.item);
    }

    const lists = await pages(
      u.email,
      "myTierLists",
      MY_TIER_LISTS,
      {},
      (r) => unwrap("myTierLists", r.myTierLists, "TierListConnection") as Conn,
    );
    for (const l of lists) {
      if (tierLists.has(l.id)) continue;
      const entries = await pages(
        u.email,
        "tierList.items",
        TIER_LIST_ITEMS,
        { id: l.id },
        (r) => unwrap("tierList", r.tierList, "TierList").items as Conn,
      );
      const byBand = new Map<
        number,
        { position: number; kind: string; id: string; name: string }[]
      >();
      for (const e of entries) {
        const target: Data | null = e.item ?? e.place;
        if (target === null || target === undefined) continue;
        if (e.item) seeItem(u.key, e.item);
        else places.set(target.id, { id: target.id, name: target.name });
        const band = byBand.get(e.band) ?? [];
        band.push({
          position: e.position,
          kind: String(e.entryType).toLowerCase(),
          id: target.id,
          name: target.name,
        });
        byBand.set(e.band, band);
      }
      tierLists.set(l.id, {
        id: l.id,
        owner: owner(l.createdById),
        name: l.name,
        bands: [...byBand.entries()]
          .sort((a, b) => b[0] - a[0])
          .map(([band, es]) => ({
            band,
            entries: es
              .sort((a, b) => a.position - b.position)
              .map(({ kind, id, name }) => ({ kind, id, name })),
          })),
      });
    }

    const ints = await pages(
      u.email,
      "myPlaceInteractions",
      MY_PLACES,
      {},
      (r) =>
        unwrap(
          "myPlaceInteractions",
          r.myPlaceInteractions,
          "PlaceInteractionConnection",
        ) as Conn,
    );
    for (const i of ints) {
      if (i.place)
        places.set(i.place.id, { id: i.place.id, name: i.place.name });
    }

    const rs = await pages(
      u.email,
      "myRecipes",
      MY_RECIPES,
      {},
      (r) => unwrap("myRecipes", r.myRecipes, "RecipeConnection") as Conn,
    );
    for (const r of rs) recipes.set(r.id, { id: r.id, name: r.name });

    // Rated items outside the viewer's cellars and lists (tea and sake, mostly: H-27).
    const rated = await pages(
      u.email,
      "rankings",
      MY_RATED,
      {},
      (r) => unwrap("rankings", r.rankings, "RankingsConnection") as Conn,
    );
    for (const r of rated) if (r.item) seeItem(u.key, r.item);

    const favs = await pages(
      u.email,
      "me.favorites",
      MY_FAVORITES,
      {},
      (r) => r.me.favorites as Conn,
    );
    for (const f of favs) {
      seeItem(u.key, f);
      cast.favorites.push({ user: u.key, item: f.id });
    }

    const wants = await pages(
      u.email,
      "me.wantToTry",
      MY_WANT_TO_TRY,
      {},
      (r) => r.me.wantToTry as Conn,
    );
    for (const w of wants) {
      const kind = String(w.kind).toLowerCase();
      if (w.item) seeItem(u.key, w.item);
      if (w.place)
        places.set(w.place.id, { id: w.place.id, name: w.place.name });
      if (w.recipe)
        recipes.set(w.recipe.id, { id: w.recipe.id, name: w.recipe.name });
      const target: Data | null | undefined = w.item ?? w.place ?? w.recipe;
      if (target) cast.wantToTry.push({ user: u.key, kind, id: target.id });
    }

    const ss = await pages(
      u.email,
      "myMenuScans",
      MY_SCANS,
      {},
      (r) => unwrap("myMenuScans", r.myMenuScans, "MenuScanConnection") as Conn,
    );
    for (const sc of ss) {
      const at: unknown = sc.scannedAt ?? sc.createdAt;
      scans.set(sc.id, {
        id: sc.id,
        owner: u.key,
        ...(typeof sc.processingStatus === "string"
          ? { status: sc.processingStatus }
          : {}),
        ...(typeof at === "string" ? { createdAt: at } : {}),
      });
    }
  }

  const first = fixtureUsers[0];
  if (first !== undefined) {
    const bs = await pages(
      first.email,
      "brands",
      BRANDS,
      {},
      (r) => unwrap("brands", r.brands, "BrandConnection") as Conn,
    );
    cast.brands = bs
      .map((b) => ({ id: String(b.id), name: String(b.name) }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }
  cast.favorites.sort(
    (a, b) => a.user.localeCompare(b.user) || a.item.localeCompare(b.item),
  );
  cast.wantToTry.sort(
    (a, b) =>
      a.user.localeCompare(b.user) ||
      a.kind.localeCompare(b.kind) ||
      a.id.localeCompare(b.id),
  );
  const byName = <T extends { name: string; id: string }>(a: T, b: T) =>
    a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  cast.cellars = [...cellars.values()].sort(byName);
  cast.items = [...items.values()].sort(byName);
  cast.ratings = [...ratings.values()].sort(
    (a, b) => a.user.localeCompare(b.user) || a.item.localeCompare(b.item),
  );
  cast.tierLists = [...tierLists.values()].sort(byName);
  cast.places = [...places.values()].sort(byName);
  cast.recipes = [...recipes.values()].sort(byName);
  cast.scans = [...scans.values()].sort(
    (a, b) =>
      String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")) ||
      a.id.localeCompare(b.id),
  );
  Object.assign(cast.counts, {
    users: cast.users.length,
    cellars: cast.cellars.length,
    items: cast.items.length,
    ratings: cast.ratings.length,
    tierLists: cast.tierLists.length,
    places: cast.places.length,
    recipes: cast.recipes.length,
    scans: cast.scans.length,
    brands: cast.brands.length,
    favorites: cast.favorites.length,
    wantToTry: cast.wantToTry.length,
  });
  return cast;
}

/**
 * The cast with every uuid replaced by the name of what it names, so two applies of the same
 * fixture (fresh uuids each time) compare equal when they show the same things.
 */
export function castByName(cast: Cast): unknown {
  const names = new Map<string, string>();
  for (const u of cast.users) names.set(u.id, `user:${u.key}`);
  for (const c of cast.cellars) names.set(c.id, `cellar:${c.owner}:${c.name}`);
  for (const i of cast.items) names.set(i.id, `item:${i.type}:${i.name}`);
  for (const p of cast.places) names.set(p.id, `place:${p.name}`);
  for (const r of cast.recipes) names.set(r.id, `recipe:${r.name}`);
  for (const t of cast.tierLists) names.set(t.id, `tier:${t.owner}:${t.name}`);
  for (const b of cast.brands) names.set(b.id, `brand:${b.name}`);
  // A scan has no name; its owner and its place in their oldest-first order stand in for one.
  const nth = new Map<string, number>();
  for (const sc of cast.scans) {
    const n = nth.get(sc.owner) ?? 0;
    nth.set(sc.owner, n + 1);
    names.set(sc.id, `scan:${sc.owner}:${n}`);
  }
  const swap = (v: unknown): unknown => {
    if (typeof v === "string") return names.get(v) ?? v;
    if (Array.isArray(v)) return v.map(swap);
    if (v !== null && typeof v === "object") {
      return Object.fromEntries(
        Object.entries(v).map(([k, x]) => [k, swap(x)]),
      );
    }
    return v;
  };
  const out = swap(cast) as Record<string, unknown[]>;
  const sortStr = (xs: unknown[]) =>
    [...xs].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  for (const k of [
    "cellars",
    "items",
    "ratings",
    "tierLists",
    "places",
    "recipes",
    "scans",
    "brands",
    "favorites",
    "wantToTry",
    "users",
  ]) {
    out[k] = sortStr(out[k] ?? []);
  }
  return out;
}
