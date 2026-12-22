import { UploadRejectedError } from "@/lib/api/files";
import type { ApiFailure } from "@/lib/api/result";

/**
 * Why a save was refused, in words for the person (L9): never the server's
 * message, which names columns. Only what is yours offers these saves, so
 * one refused as not yours most likely means you are no longer signed in.
 */
export const saveWords = (code: ApiFailure["code"]): string => {
  switch (code) {
    case "NOT_FOUND":
    case "FORBIDDEN":
      return "You may be signed out. Sign in again; what you typed is still here.";
    case "VALIDATION":
      return "Some details can’t be saved as they are. Check them and try again.";
    case "TRANSPORT":
      return "Couldn’t reach the server. Check your connection and try again.";
    default:
      return "That didn’t go through. Try again in a moment.";
  }
};

/** A photo's save, refused with one of the API's codes. */
export class PhotoRefusedError extends Error {
  readonly code: ApiFailure["code"];
  constructor(code: ApiFailure["code"]) {
    super(code);
    this.name = "PhotoRefusedError";
    this.code = code;
  }
}

/** What Add photo says when `cause` stopped a save (CAPTURE-22). */
export const photoSaveWords = (cause: unknown): string => {
  const code =
    cause instanceof PhotoRefusedError
      ? cause.code
      : cause instanceof UploadRejectedError
        ? cause.failure.code
        : null;
  if (code === null) return "That didn’t go through. Try again in a moment.";
  if (code === "VALIDATION") {
    return "That file isn’t a photo this app can use. Choose another.";
  }
  if (code === "NOT_FOUND" || code === "FORBIDDEN") {
    return "You may be signed out. Sign in again, then add it.";
  }
  return saveWords(code);
};
