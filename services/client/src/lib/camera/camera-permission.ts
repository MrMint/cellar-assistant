/**
 * Whether to explain the camera before asking for it.
 *
 * The system prompt is the browser's, and on an iOS home-screen app it can
 * come back on later visits. The first time — when the person has never
 * given this app the camera — the app says in its own words what the camera
 * is for, and asks only after a tap. After that the app stays out of the
 * way: a camera already granted, or once seen working in this browser,
 * starts straight away; one refused is asked anyway, so the browser's own
 * answer reaches the existing "camera is blocked" message (N04).
 *
 * `navigator.permissions.query({ name: "camera" })` answers in Chrome and in
 * Safari 16+, throws in Firefox, and is missing in older browsers; every
 * answer it cannot give is "unknown", and the remembered success decides.
 *
 * Plain module: the query and the storage are passed in (tests use fakes).
 */

export type CameraPermission = "granted" | "denied" | "prompt" | "unknown";

/** As much of `navigator.permissions` as this reads. */
export type PermissionsLike = {
  query(descriptor: { name: string }): Promise<{ state: string }>;
};

/** The two calls of `Storage` this needs. */
export type FlagStorage = Pick<Storage, "getItem" | "setItem">;

/** Set once a camera has streamed in this browser. */
export const CAMERA_SEEN_KEY = "ca.camera.seen.v1";

export const queryCameraPermission = async (
  permissions: PermissionsLike | undefined,
): Promise<CameraPermission> => {
  if (permissions === undefined) return "unknown";
  try {
    const { state } = await permissions.query({ name: "camera" });
    return state === "granted" || state === "denied" || state === "prompt"
      ? state
      : "unknown";
  } catch {
    return "unknown";
  }
};

const readSeen = (storage: FlagStorage | null): boolean => {
  try {
    return storage?.getItem(CAMERA_SEEN_KEY) === "1";
  } catch {
    return false;
  }
};

/** Remember that a camera streamed here: the explanation is not shown again. */
export const rememberCameraSeen = (storage: FlagStorage | null): void => {
  try {
    storage?.setItem(CAMERA_SEEN_KEY, "1");
  } catch {
    // A storage that throws: the explanation shows again next time.
  }
};

/** `true`: show the app's explanation and wait for a tap before asking. */
export const shouldExplainCamera = (
  permission: CameraPermission,
  storage: FlagStorage | null,
): boolean => {
  if (permission === "granted" || permission === "denied") return false;
  return !readSeen(storage);
};
