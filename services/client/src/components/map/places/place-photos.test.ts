/**
 * F-75 (H5-86) — Add a photo on the place page: which photo is the hero, and
 * what the client sends. The server's wrong-write refusals (someone else's
 * upload, someone else's photo, a place you can't see) are tested in
 * `place-actor.test.ts` and `place.test.ts`.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { print } from "graphql";
import { CombinedError } from "urql";
import {
  PhotoRefusedError,
  photoSaveWords,
} from "@/components/item/save-words";
import {
  AddPlacePhotoMutation,
  PlaceDetailsQuery,
  RemovePlacePhotoMutation,
} from "../queries";
import { attachedPhoto, placeHeroPhoto } from "./PlacePhotos";
import { actionSlotOne } from "./PlaceSections";

const google = (url: string | null) => ({
  id: `g-${url}`,
  url,
  displayOrder: 0,
  attributions: [],
});
const photo = (url: string | null, mine: boolean) => ({
  id: `u-${url}`,
  fileId: `f-${url}`,
  mine,
  url,
});

describe("placeHeroPhoto (F-75)", () => {
  test("no photo at all: no hero photo (no empty plate)", () => {
    assert.equal(placeHeroPhoto({ googlePhotos: [], userPhotos: [] }), null);
    assert.equal(
      placeHeroPhoto({
        googlePhotos: [google(null)],
        userPhotos: [photo(null, true)],
      }),
      null,
    );
  });

  test("your own newest photo first, and it is the one Remove names", () => {
    const hero = placeHeroPhoto({
      googlePhotos: [google("g.jpg")],
      userPhotos: [photo("theirs.jpg", false), photo("mine.jpg", true)],
    });
    assert.equal(hero?.url, "mine.jpg");
    assert.equal(hero?.own?.id, "u-mine.jpg");
    // Not Google's, so no Google photo attribution rides with it.
    assert.equal(hero?.google, null);
  });

  test("then Google's, with its attribution; then someone else's", () => {
    const withGoogle = placeHeroPhoto({
      googlePhotos: [google("g.jpg")],
      userPhotos: [photo("theirs.jpg", false)],
    });
    assert.equal(withGoogle?.url, "g.jpg");
    assert.equal(withGoogle?.google?.id, "g-g.jpg");
    assert.equal(withGoogle?.own, null);

    const theirs = placeHeroPhoto({
      googlePhotos: [],
      userPhotos: [photo("theirs.jpg", false)],
    });
    assert.equal(theirs?.url, "theirs.jpg");
    // Someone else's photo is never offered for removal.
    assert.equal(theirs?.own, null);
  });
});

describe("actionSlotOne (F-75)", () => {
  test("Want to try until visited or yours, then Add photo", () => {
    const can = { canAddPhoto: true };
    assert.equal(
      actionSlotOne({ mine: false, visited: false, ...can }),
      "want-to-try",
    );
    assert.equal(
      actionSlotOne({ mine: false, visited: true, ...can }),
      "add-photo",
    );
    assert.equal(
      actionSlotOne({ mine: true, visited: false, ...can }),
      "add-photo",
    );
    assert.equal(
      actionSlotOne({ mine: true, visited: false, canAddPhoto: false }),
      null,
    );
  });
});

describe("the place photo operations (F-75)", () => {
  test("the place read carries its added photos", () => {
    const doc = print(PlaceDetailsQuery);
    assert.match(doc, /userPhotos\(first: \$photos\)/);
    assert.match(doc, /\bmine\b/);
  });

  test("add names the place and the upload; remove names the photo", () => {
    assert.match(
      print(AddPlacePhotoMutation),
      /addPlacePhoto\(placeId: \$placeId, fileId: \$fileId\)/,
    );
    assert.match(
      print(RemovePlacePhotoMutation),
      /removePlacePhoto\(placeId: \$placeId, photoId: \$photoId\)/,
    );
  });
});

describe("a refused attach (H5-86)", () => {
  // Before: `attach` threw the ApiFailure object itself, which is not an
  // Error, so the dialog's `cause instanceof Error` dropped the server's
  // words for "Couldn’t add the photo." and Undo's toast had no description.
  test("a transport error throws an Error with the server's words", () => {
    assert.throws(
      () =>
        attachedPhoto({
          error: new CombinedError({
            graphQLErrors: [{ message: "That upload is not yours" }],
          }),
        }),
      (error: unknown) =>
        error instanceof PhotoRefusedError &&
        !photoSaveWords(error).includes("not yours"),
    );
  });

  test("a typed refusal is said in the app’s words, never the server’s (H-38)", () => {
    assert.throws(
      () =>
        attachedPhoto({
          data: {
            addPlacePhoto: {
              __typename: "ForbiddenError",
              code: "FORBIDDEN",
              message: "You can't add photos to this place",
            },
          } as never,
        }),
      (error: unknown) =>
        error instanceof PhotoRefusedError &&
        /Sign in again/.test(photoSaveWords(error)),
    );
  });
});
