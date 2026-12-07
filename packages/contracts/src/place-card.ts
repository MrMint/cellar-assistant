/**
 * The map's quick card in one call (phase 5A MC-placecard). Lead stub: types
 * only; stream `mapcard` implements `PlaceActor.card` and `Query.placeCard`.
 * `yourRank` follows owner call O-2: the list you came from, else your
 * biggest list of that kind, named.
 */
export type PlaceCardArgs = {
  readonly fromListId?: string | null;
};

export type PlaceCardRank = {
  readonly rank: number;
  readonly of: number;
  readonly listId: string;
  readonly listName: string;
};

export type PlaceCardDto = {
  readonly id: string;
  readonly name: string;
  readonly primaryCategory: string | null;
  readonly categories: readonly string[];
  readonly photoUrl: string | null;
  readonly address: string | null;
  readonly rating: number | null;
  readonly ratingCount: number;
  readonly isFavorite: boolean;
  readonly myBand: number | null;
  readonly yourRank: PlaceCardRank | null;
  readonly onListsCount: number;
  readonly location: { readonly lat: number; readonly lng: number };
};
