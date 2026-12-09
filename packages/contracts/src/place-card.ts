/**
 * The map's quick card in one call (phase 5A MC-placecard):
 * `PlaceActor.card` answers it and `Query.placeCard` serves it.
 * `yourRank` follows owner call O-2 (ruling L32): the list you came from,
 * else your biggest list of that kind, named. Read only.
 */
export type PlaceCardArgs = {
  /**
   * The list the viewer opened the card from. Honoured only when it is one
   * of the viewer's own place lists holding this place; anything else (a
   * stranger's list, a list without the place, a typo) falls back to the
   * biggest list, so a foreign list id reads nothing about that list.
   */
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
  /**
   * The place's first mirrored photo. The actor answers the file id; the API
   * signs it into `PlaceCard.photoUrl` (presigning is `FileActor`'s, read
   * through the request's file loader), null when the file will not sign.
   */
  readonly photoFileId: string | null;
  /** The street line, as the map's list shows it. */
  readonly address: string | null;
  readonly rating: number | null;
  readonly ratingCount: number;
  readonly isFavorite: boolean;
  /** The viewer has been here (their own interaction row's `is_visited`). */
  readonly isVisited: boolean;
  /** The place is on the viewer's Want to try (their row's `want_to_visit`). */
  readonly wantToTry: boolean;
  /** The band on `fromListId` when honoured, else the best across the viewer's place lists. */
  readonly myBand: number | null;
  readonly yourRank: PlaceCardRank | null;
  /** How many of the viewer's place lists hold this place. */
  readonly onListsCount: number;
  readonly location: { readonly lat: number; readonly lng: number };
};
