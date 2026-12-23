"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useClient, useMutation } from "urql";
import { Camera, Close, ICON_STROKE } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { FormField } from "@/components/app/parts/Field";
import { UserAvatar } from "@/components/app/UserAvatar";
import { ApiError } from "@/components/cellar-api/ApiError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/api/auth-client";
import { failureFromTransport, SIGNED_OUT_MESSAGE } from "@/lib/api/result";
import { useKeptDraft } from "@/lib/drafts/use-kept-draft";
import { feedback } from "@/lib/feedback";
import { avatarDeps, saveAvatar } from "./avatar";
import { EMAIL_SHAPED } from "./email-shaped";
import {
  RemoveAvatarMutation,
  SetAvatarMutation,
  UpdateProfileMutation,
} from "./fragments";

export type EditableProfile = {
  displayName: string;
  avatarUrl: string | null;
  /**
   * The sign-in email (FR-1: the board's "Name, photo, email"). Shown, not
   * edited: there is no email change, so it is text, never a field.
   */
  email?: string | null;
};

/** The server's own limit (`MAX_DISPLAY_NAME` in `services/actors`). */
export const MAX_NAME = 200;

const UNREADABLE_PHOTO = "That file isn't a photo we can read. Try another.";

/** What is wrong with a name, in words, or undefined. */
const nameProblem = (name: string): string | undefined => {
  if (name === "") return "Needs a name";
  if (name.length > MAX_NAME) return `Keep it to ${MAX_NAME} characters`;
  if (EMAIL_SHAPED.test(name)) return "Can't be an email address";
  return undefined;
};

/** Whether the browser can draw this file. Yes when it has no way to tell. */
const isReadablePhoto = async (file: File): Promise<boolean> => {
  if (typeof createImageBitmap !== "function") return true;
  try {
    (await createImageBitmap(file)).close();
    return true;
  } catch {
    return false;
  }
};

/**
 * A failed save in our words, never the server's (PEOPLE-5): which part
 * failed and what to do. An upload's error carries no code, so whether the
 * session ended is asked, not read out of its message.
 */
const saveFailure = async (part: "photo" | "name"): Promise<string> => {
  const session = await authClient.getSession();
  if (session.error === null && session.data === null) {
    return SIGNED_OUT_MESSAGE;
  }
  return part === "photo"
    ? "Couldn't save your photo. Try another one."
    : "Couldn't save your name. Try again.";
};

/**
 * Edit profile (Shell-Me, profile): the picture, then the name, and one
 * Save that lights up only once something changed. A picture is uploaded as
 * the viewer's own `avatar` file and set by id (MC-avatar); the name goes
 * through `updateProfile`. Both write the viewer's own row and nobody
 * else's: neither document names a person (`avatar.test.ts`).
 *
 * `onCancel` draws the sheet's quiet "Not now" at the left of the footer;
 * `onDone` runs after a save (the sheet closes, the page stays);
 * `onSavingChange` tells the sheet a save is running, so it can't be closed
 * under it (F-131).
 *
 * A refused save says so in the form, once (RESILIENCE-16). Each write is done once:
 * when the photo lands and the name is then refused, Save again sends only
 * the name, never a second upload (F-131).
 */
export function ProfileEditor({
  profile,
  onDone,
  onCancel,
  onSavingChange,
}: {
  profile: EditableProfile;
  onDone?: () => void;
  onCancel?: () => void;
  onSavingChange?: (saving: boolean) => void;
}) {
  const nameId = useId();
  const router = useRouter();
  const client = useClient();
  const [, updateProfile] = useMutation(UpdateProfileMutation);
  const [, removeAvatar] = useMutation(RemoveAvatarMutation);
  const [, setAvatar] = useMutation(SetAvatarMutation);
  const fileInput = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(profile.displayName);
  // R-317: what the form opened on. A name changed elsewhere is not typed: an
  // untouched field follows it, a typed one stays.
  const [opened, setOpened] = useState(profile.displayName);
  const [given, setGiven] = useState(profile.displayName);
  const openOn = (displayName: string) => {
    setOpened(displayName);
    setName(displayName);
  };
  if (given !== profile.displayName) {
    setGiven(profile.displayName);
    if (name === opened) openOn(profile.displayName);
  }
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  // What this editor has already written, so a retry skips it.
  const written = useRef<{ photo: File | null; removed: boolean }>({
    photo: null,
    removed: false,
  });

  useEffect(() => {
    if (photo === null) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const trimmed = name.trim();
  const nameChanged = trimmed !== opened.trim();
  const dirty = nameChanged || photo !== null || removing;
  const shownPhoto = removing ? null : (preview ?? profile.avatarUrl);
  const nameError = nameProblem(trimmed);
  // The name only: a photo's preview does not outlive the page.
  const formRef = useRef<HTMLFormElement>(null);
  const { restored, forget } = useKeptDraft(
    "profile",
    nameChanged ? { name } : null,
    (kept) => {
      const typed = (kept as { name?: unknown } | null)?.name;
      if (typeof typed === "string") setName(typed);
      else openOn(profile.displayName);
      if (kept === null) {
        setPhoto(null);
        setRemoving(false);
      }
      return typeof typed === "string";
    },
    formRef,
  );

  /** R-92: the draft goes, and the saved profile is back in the form. */
  const discard = () => {
    feedback("press");
    forget();
    openOn(profile.displayName);
    setPhoto(null);
    setRemoving(false);
    setError(null);
    setPhotoError(null);
    // The button goes with the draft: focus stays in the form.
    formRef.current?.focus({ preventScroll: true });
  };

  const save = async () => {
    if (nameChanged && nameError !== undefined) {
      feedback("refuse");
      return;
    }
    setSaving(true);
    onSavingChange?.(true);
    setError(null);
    let part: "photo" | "name" = "photo";
    try {
      if (photo !== null && written.current.photo !== photo) {
        await saveAvatar(photo, avatarDeps(client, setAvatar));
        written.current = { photo, removed: false };
      } else if (photo === null && removing && !written.current.removed) {
        const result = await removeAvatar({});
        if (result.data?.removeAvatar.__typename !== "UserProfile") {
          throw new Error(result.error?.message ?? "Couldn't remove the photo");
        }
        written.current = { photo: null, removed: true };
      }
      part = "name";
      if (nameChanged) {
        const result = await updateProfile({ input: { displayName: trimmed } });
        const payload = result.data?.updateProfile;
        if (payload?.__typename !== "UserProfile") {
          throw new Error(
            payload !== undefined && "message" in payload
              ? payload.message
              : (result.error?.message ?? "Couldn't save your name"),
          );
        }
        openOn(trimmed);
      }
      feedback("success");
      notify("Profile saved");
      forget();
      setPhoto(null);
      setRemoving(false);
      router.refresh();
      onDone?.();
    } catch (cause) {
      feedback("refuse");
      console.error("Saving the profile failed:", cause);
      const message = await saveFailure(part);
      setError(message);
    } finally {
      setSaving(false);
      onSavingChange?.(false);
    }
  };

  const pickPhoto = async (file: File) => {
    const readable = await isReadablePhoto(file);
    setPhotoError(readable ? null : UNREADABLE_PHOTO);
    if (!readable) {
      feedback("refuse");
      return;
    }
    setPhoto(file);
    setRemoving(false);
  };

  return (
    <form
      ref={formRef}
      autoComplete="off"
      tabIndex={-1}
      className="flex flex-col gap-6 outline-none"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="flex flex-col items-center gap-3">
        {preview?.startsWith("blob:") ? (
          // A local blob: next/image has nothing to optimise in it.
          // biome-ignore lint/performance/noImgElement: a blob: preview of the chosen file.
          <img
            src={preview}
            alt=""
            className="size-26 rounded-full border border-edge-2 object-cover"
          />
        ) : (
          <UserAvatar
            aria-hidden
            avatarUrl={shownPhoto}
            displayName={trimmed || profile.displayName}
            size="xl"
            className="size-26 text-[2.5rem]"
          />
        )}
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => {
            const file = event.target.files?.[0] ?? null;
            if (file !== null) void pickPhoto(file);
            event.target.value = "";
          }}
        />
        <div className="flex gap-1">
          <Button
            type="button"
            variant="quiet"
            disabled={saving}
            onClick={() => fileInput.current?.click()}
          >
            <Camera aria-hidden strokeWidth={ICON_STROKE} />
            {shownPhoto === null ? "Add photo" : "Change photo"}
          </Button>
          {shownPhoto !== null && (
            <Button
              type="button"
              variant="quiet-muted"
              disabled={saving}
              onClick={() => {
                if (photo !== null) setPhoto(null);
                else setRemoving(true);
              }}
            >
              Remove
            </Button>
          )}
        </div>
        {photoError !== null && (
          <p role="alert" className="t-cap m-0 text-center text-destructive">
            {photoError}
          </p>
        )}
      </div>

      {restored && nameChanged && (
        <div className="-mb-4 flex items-center justify-between gap-3">
          <p className="t-cap m-0 text-ink-2">Your draft</p>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={discard}
          >
            Discard
          </Button>
        </div>
      )}
      <FormField
        label="Name"
        htmlFor={nameId}
        error={nameChanged ? nameError : undefined}
        hint="Anyone using the app can see your name and photo"
      >
        <div className="relative">
          <Input
            id={nameId}
            name="displayName"
            // Not "nickname": WebKit would refill it over the draft (R-39).
            autoComplete="off"
            value={name}
            disabled={saving}
            aria-invalid={nameChanged && nameError !== undefined}
            onChange={(event) => setName(event.target.value)}
            className="pr-11"
          />
          {name !== "" && (
            <button
              type="button"
              aria-label="Clear name"
              disabled={saving}
              onClick={() => {
                feedback("tick");
                setName("");
              }}
              className="absolute inset-y-0 right-0 flex size-11 items-center justify-center text-glyph outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
            >
              <Close aria-hidden className="size-5" strokeWidth={ICON_STROKE} />
            </button>
          )}
        </div>
      </FormField>

      {profile.email !== undefined && profile.email !== null && (
        <div data-slot="profile-email" className="flex flex-col gap-1">
          <span className="t-cap text-ink-2">Email</span>
          <span className="t-body truncate text-ink">{profile.email}</span>
          <span className="t-cap text-ink-2">You sign in with this</span>
        </div>
      )}

      {error !== null && (
        <ApiError error={failureFromTransport({ message: error })} />
      )}

      <div className="flex items-center gap-3">
        {onCancel !== undefined && (
          <Button
            type="button"
            variant="quiet-muted"
            disabled={saving}
            onClick={() => {
              forget();
              onCancel();
            }}
          >
            Not now
          </Button>
        )}
        <Button
          type="submit"
          className="flex-1"
          disabled={!dirty || saving}
          aria-busy={saving || undefined}
        >
          {saving && <Spinner aria-hidden />}
          Save
        </Button>
      </div>
    </form>
  );
}
