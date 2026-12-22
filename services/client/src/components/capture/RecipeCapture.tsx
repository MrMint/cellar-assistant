"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { ErrorIcon, Info, Paste, Pour } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { useNavigate } from "@/components/app/useNavigate";
import {
  type RecipePhotoPhase,
  recipePhotoStep,
  useRecipePhotoJob,
} from "@/components/recipe/useRecipePhotoJob";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { isOffered, useAiCapabilities } from "@/lib/ai/capabilities";
import { describeUploadBlockers } from "@/lib/api/files";
import { RECIPE_READ_TRIES } from "@/lib/api/recipe-photos";
import { dataUrlToFile } from "@/lib/items/data-url";
import { DockSlot } from "./add/DockSlot";
import { useNoCamera } from "./add/no-camera";
import { CaptureCamera } from "./CaptureCamera";
import {
  CaptureHeader,
  CapturePhotoPreview,
  CaptureScope,
} from "./CaptureChrome";

export type RecipeCaptureProps = {
  /** Before the title: the surface's Close. */
  leading?: ReactNode;
  /** Right under the picture: the surface's mode row. */
  modeRow?: ReactNode;
  /** A photo carried in from another surface: no new shot. */
  initialPhoto?: string;
  /** Decisions I: the router sent `initialPhoto` here: read it at once. */
  readNow?: boolean;
  /** The router's claim (`✦ Looks like a recipe` · `Not a recipe?`). */
  notice?: ReactNode;
};

/**
 * FR-8: a read refused by an allowance. The job's `lastError` (and a refused
 * start's reason) is one sentence from a closed set; every budget sentence
 * keeps "allowance for AI processing is used up" (`failure-summary.ts`, the
 * e2e menu spec reads it the same way), and a refused start is worded by
 * `aiOutcome` ("You can try again …" for this account, "AI features are
 * paused" for the service).
 */
export const isCapRefusal = (text: string | null | undefined): boolean =>
  text !== null &&
  text !== undefined &&
  (/allowance for AI processing is used up/i.test(text) ||
    /^AI features are paused/.test(text) ||
    /^You can try again/.test(text));

/** FR-8: whether this phase is a read the cap refused, said once. */
export const recipeReadCapped = (phase: RecipePhotoPhase): boolean =>
  (phase.kind === "running" && isCapRefusal(phase.lastError)) ||
  (phase.kind === "failed" && isCapRefusal(phase.reason));

/**
 * F-17 (CC-6): a photo the router sent here is read at once, but only when
 * recipe reading is offered: with it off, the screen is `recipe-no-reading`
 * and nothing is uploaded or started.
 */
export const readsRoutedPhoto = (input: {
  readNow: boolean;
  initialPhoto: string | undefined;
  canRead: boolean;
}): boolean =>
  input.readNow && input.initialPhoto !== undefined && input.canRead;

/**
 * Recipe mode of the capture surface (X06): snap a recipe card or a page and
 * it is read into a recipe — the same job as the recipe drafter
 * (`useRecipePhotoJob`), started at the shutter instead of behind "Choose
 * Photo" and "Extract Recipes". The read's stages show over the photo, with
 * Stop; when it lands, the new draft opens in the recipe editor (an AI-read
 * recipe is a private draft its author edits before sharing, X15/D22).
 */
export function RecipeCapture({
  leading,
  modeRow,
  initialPhoto,
  readNow = false,
  notice,
}: RecipeCaptureProps) {
  const navigate = useNavigate();
  const noCamera = useNoCamera().reason !== null;
  const capabilities = useAiCapabilities();
  const [photo, setPhoto] = useState<string | null>(initialPhoto ?? null);
  const { phase, start, stop, reset } = useRecipePhotoJob({
    // Into the draft editor, as the Bar's New recipe › Photo lands (X15):
    // its matches are confirmed there before the recipe is shared.
    onDone: (recipeId) => navigate.push(`/recipes/${recipeId}/edit`),
  });
  const blockers = describeUploadBlockers();
  const canRead =
    isOffered(capabilities, "recipePhoto") && blockers.length === 0;
  // FR-8: a cap refusal is final for the month. Held once seen, so the
  // stop it triggers does not then read as "Stopped".
  const [capped, setCapped] = useState(false);
  // VF-14: a read that failed this many times is stopped. Its reason is held,
  // so the stop does not then read as "Stopped".
  const [gaveUp, setGaveUp] = useState<string | null>(null);
  // A capture that does not decode to a file has nothing to send: say so
  // rather than leave "Read this recipe" doing nothing.
  const [unreadable, setUnreadable] = useState(false);

  // The shoot row's `Paste it` (Capture-Camera: `Type it` in recipe mode).
  const pasteIt = (
    <DockSlot
      glyph={<Paste />}
      word="Paste it"
      onClick={() => navigate.push("/recipes/new?from=paste")}
    />
  );

  const read = (shot: string) => {
    setPhoto(shot);
    setGaveUp(null);
    const file = dataUrlToFile(shot, `recipe-${Date.now()}.jpg`);
    setUnreadable(file === null);
    if (file !== null) void start(file);
  };

  // Decisions I: a photo the router sent here is read as it arrives, once.
  const started = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once for the routed photo; `read` is recreated every render.
  useEffect(() => {
    if (
      started.current ||
      initialPhoto === undefined ||
      !readsRoutedPhoto({ readNow, initialPhoto, canRead })
    ) {
      return;
    }
    started.current = true;
    read(initialPhoto);
  }, []);

  // FR-8: a refusal by the cap stops the job's retries and is said once.
  const refusedByCap = recipeReadCapped(phase);
  useEffect(() => {
    if (!refusedByCap) return;
    setCapped(true);
    if (phase.kind === "running") void stop();
  }, [refusedByCap, phase.kind, stop]);

  const spent =
    phase.kind === "running" &&
    !phase.cancelRequested &&
    !refusedByCap &&
    phase.attempts >= RECIPE_READ_TRIES
      ? phase.lastError
      : null;
  useEffect(() => {
    if (spent === null) return;
    setGaveUp(spent);
    void stop();
  }, [spent, stop]);

  if (!canRead) {
    // `recipe-no-reading` (ADD-36): the kit's frame in the viewfinder's
    // place; `Write a recipe` opens the editor, and `Paste it` stays.
    return (
      <CaptureScope className="-mx-4 flex flex-col gap-2 px-4 pb-3">
        <CaptureHeader leading={leading} title="Snap a recipe" />
        <CaptureCamera
          onCapture={() => {}}
          shutterLabel="Take the photo"
          modeRow={modeRow}
          subject="page"
          library={false}
          leftAction={pasteIt}
          unavailable={{
            glyph: <Pour />,
            title: "Recipe reading isn’t set up",
            body:
              blockers.length > 0
                ? blockers.join(" ")
                : "You can still write one.",
            main: {
              word: "Write a recipe",
              look: "solid",
              onClick: () => navigate.push("/recipes/new?from=type"),
            },
          }}
        />
      </CaptureScope>
    );
  }

  const inFlight =
    !capped &&
    gaveUp === null &&
    (phase.kind === "uploading" || phase.kind === "running");
  const again = phase.kind === "running" && phase.lastError !== null;
  const label = again ? "Trying again" : recipePhotoStep(phase).label;
  const failure =
    gaveUp ?? (!capped && phase.kind === "failed" ? phase.reason : null);

  return (
    <div data-slot="recipe-capture" className="flex flex-col gap-3">
      {photo === null ? (
        // Capture-Camera: dark while it has a picture (`CaptureScope`).
        <CaptureScope className="-mx-4 flex flex-col gap-2 px-4 pb-3">
          <CaptureHeader leading={leading} title="Snap a recipe" />
          <CaptureCamera
            onCapture={read}
            shutterLabel="Take the photo"
            modeRow={modeRow}
            subject="page"
            leftAction={pasteIt}
            overlay={notice}
          />
        </CaptureScope>
      ) : (
        <>
          <CaptureHeader leading={leading} title="Snap a recipe" />
          {notice}
          <CapturePhotoPreview
            photo={photo}
            alt="Your recipe, as snapped"
            onRetake={
              inFlight
                ? undefined
                : () => {
                    setPhoto(null);
                    setUnreadable(false);
                    setCapped(false);
                    setGaveUp(null);
                    reset();
                  }
            }
          >
            {inFlight ? (
              // FR-8: words and a spinner, never a percentage.
              <p role="status" className="flex items-center gap-2 t-cap">
                <Spinner aria-hidden role="presentation" />
                <span>{label}</span>
              </p>
            ) : unreadable || capped ? null : phase.kind === "idle" ? (
              <Button onClick={() => read(photo)}>Read this recipe</Button>
            ) : failure !== null || phase.kind === "cancelled" ? (
              <Button onClick={() => read(photo)}>Try again</Button>
            ) : null}
          </CapturePhotoPreview>
          {/* Not while the read is in flight: a switch would stop watching it. */}
          {!inFlight && modeRow}
        </>
      )}

      {unreadable && (
        <Alert variant="destructive" className="border-danger/60">
          <ErrorIcon aria-hidden />
          <AlertDescription className="text-danger">
            {noCamera
              ? "The photo could not be read. Choose another one."
              : "The photo could not be read. Retake it."}
          </AlertDescription>
        </Alert>
      )}

      {capped && (
        <Alert data-slot="recipe-capped">
          <Info aria-hidden />
          <AlertTitle>This month&rsquo;s recipe reads are used up</AlertTitle>
          <AlertDescription>
            <p>You can still type it in.</p>
            <Button
              variant="outline"
              onClick={() => navigate.push("/recipes/new?from=type")}
            >
              Type it
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {inFlight && phase.kind === "running" && (
        <div className="flex flex-col items-center gap-1 text-center">
          <Button
            variant="ghost"
            disabled={phase.cancelRequested}
            onClick={() => void stop()}
          >
            {phase.cancelRequested ? "Stopping…" : "Stop"}
          </Button>
        </div>
      )}

      {failure !== null && (
        <Alert variant="destructive" className="border-danger/60">
          <ErrorIcon aria-hidden />
          <AlertTitle>The recipe wasn&rsquo;t read</AlertTitle>
          <AlertDescription className="text-danger">
            <p>{failure}</p>
            {/* H-61: the photo may never read; the words still can. */}
            <Button
              variant="outline"
              onClick={() => navigate.push("/recipes/new?from=paste")}
            >
              Paste it
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {!capped && gaveUp === null && phase.kind === "cancelled" && (
        <Alert>
          <Info aria-hidden />
          <AlertDescription>Stopped. Nothing was saved.</AlertDescription>
        </Alert>
      )}
      {phase.kind === "stalled" && (
        <Alert>
          <Info aria-hidden />
          <AlertTitle>Still reading</AlertTitle>
          <AlertDescription>
            <p>
              This is taking longer than usual, so we&rsquo;ve stopped watching.
              Nothing was cancelled; the recipe will be at{" "}
              <Link
                href={`/recipes/${phase.recipeId}`}
                underline="always"
                className="text-ink"
              >
                its page
              </Link>{" "}
              once it&rsquo;s read.
            </p>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
