"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "urql";
import {
  AddPlace,
  Check,
  ErrorIcon,
  LocationOff,
  Place,
  Restaurant,
} from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { useNavigate } from "@/components/app/useNavigate";
import { usePlaceActions } from "@/components/map/actions";
import { useGeolocation } from "@/components/map/hooks/useGeolocation";
import { formatCategoryName } from "@/components/map/places/place-utils";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useUnits } from "@/components/user/units";
import { isOffered, useAiCapabilities } from "@/lib/ai/capabilities";
import {
  formatDistance,
  type KnownPlace,
  menuPlaceHint,
  nearestKnownPlace,
  otherPlaces,
} from "@/lib/capture/menu-place";
import { findPage, flattenPage } from "@/lib/capture/page-image";
import type { Quad } from "@/lib/capture/page-quad";
import { dataUrlToFile } from "@/lib/items/data-url";
import { CaptureCamera } from "./CaptureCamera";
import {
  CaptureHeader,
  CapturePhotoPreview,
  CaptureScope,
} from "./CaptureChrome";
import { type CreatedPlace, NewPlaceSheet } from "./NewPlaceSheet";
import { nearbyWithCreated, offerNewPlace } from "./new-place";
import { PageFrame } from "./PageFrame";
import { PlacePickerSheet } from "./place/PlacePickerSheet";
import { CaptureNearbyPlacesQuery } from "./queries";

/**
 * D14's one line for the scanner, said on the place card before the
 * browser asks: why a menu wants the position (the board's words).
 */
export const MENU_LOCATION_PRE_PROMPT_COPY = "Your location finds the place.";

/** How many nearby places the question and the picker look at. */
const NEARBY_LIMIT = 8;

/** Where a menu is filed: a place the person picked or confirmed. */
type Chosen = Pick<KnownPlace, "id" | "name">;

type Sending =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "failed"; reason: string };

export type MenuCaptureProps = {
  /** Before the title: the surface's Close. */
  leading?: ReactNode;
  /** Right under the picture: the surface's mode row. */
  modeRow?: ReactNode;
  /** A photo carried in (a label read that said "menu"): no new shot. */
  initialPhoto?: string;
  /**
   * Decisions I: the router's claim over the picture (`✦ Looks like a
   * menu` · `Not a menu?`), under the title on every step.
   */
  notice?: ReactNode;
  /**
   * `menu-no-reading`'s `Add an item`: over to the label mode. Omitted, it
   * opens `/add` on that mode afresh.
   */
  onAddItem?: () => void;
  /**
   * H5-79: a place already settled (`/add?place=`, where ＋ was pressed): the
   * menu is filed there with no question, and Change still picks another.
   */
  place?: { id: string; name: string };
};

/**
 * F-24 (FI1-21): the menu viewfinder is full-bleed, as the label camera's
 * is: the scope cancels the page's 16 px padding and adds none back (the
 * header and the viewfinder's footer keep their own insets).
 */
export const MENU_SCOPE_CLASS = "-mx-4 flex flex-col gap-2 pb-3";

/**
 * Menu mode of the capture surface (X06): **scan a menu from anywhere**, not
 * only from its place's page.
 *
 * A scan is filed on a place, so the place is settled before the scan is
 * sent — but never silently. The person's position (D14: our one line, then
 * the browser's prompt) finds the nearest place the app knows, and the card
 * under the camera asks "At Cork & Barrel?": one tap confirms it. "Somewhere
 * else" (or no place nearby, or no location) opens a picker: the other
 * places nearby, a search by name, and "add the place" for one the app has
 * never seen.
 *
 * The shutter never waits on the question: a photo taken before the place is
 * settled is held, and the tap that settles it sends the scan. Once sent,
 * the results page takes over (`/map/scans/[id]` shows the read and the
 * matching land, N06a). The scan's `placeHint` carries the confirmed place,
 * and where the person stood when that place is one of those around them
 * (`lib/capture/menu-place.ts`).
 */
export function MenuCapture({
  leading,
  modeRow,
  initialPhoto,
  onAddItem,
  place,
  notice,
}: MenuCaptureProps) {
  const navigate = useNavigate();
  const capabilities = useAiCapabilities();
  const geo = useGeolocation();
  const { uploadAndProcessMenuScan } = usePlaceActions();

  const location = geo.location;
  const [{ data: nearbyData, fetching: nearbyFetching }] = useQuery({
    query: CaptureNearbyPlacesQuery,
    variables: {
      location: {
        lat: location?.latitude ?? 0,
        lng: location?.longitude ?? 0,
      },
      limit: NEARBY_LIMIT,
    },
    pause: location === null,
  });
  const nearby = useMemo<KnownPlace[]>(
    () =>
      (nearbyData?.me?.nearbyPlaces.edges ?? []).map(({ node }) => ({
        id: node.place.id,
        name: node.place.name,
        distanceMeters: node.distanceMeters,
        category: node.place.primaryCategory,
      })),
    [nearbyData],
  );
  const nearest = useMemo(() => nearestKnownPlace(nearby), [nearby]);
  // L10: nothing the app knows within 50 m — offer to add the place inline.
  const offerAdd = offerNewPlace({
    location,
    nearby,
    searching: nearbyFetching,
  });

  // The photo that is sent: the flattened page, or the shot as it was.
  const [photo, setPhoto] = useState<string | null>(null);
  // A shot whose page is being looked for (a moment), then framed for the
  // person to adjust when one was found.
  const [finding, setFinding] = useState<string | null>(initialPhoto ?? null);
  const [framing, setFraming] = useState<{
    shot: string;
    corners: Quad;
  } | null>(null);
  const [flattening, setFlattening] = useState(false);
  const lookup = useRef(0);
  const [chosen, setChosen] = useState<Chosen | null>(
    place === undefined ? null : { id: place.id, name: place.name },
  );
  const [declined, setDeclined] = useState(false);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState<Sending>({ kind: "idle" });

  // A send outlives this surface (Close, or a tab, mid-upload): it must not
  // then pull the person onto the results page from wherever they went.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const send = async (
    shot: string,
    place: Chosen,
    around: readonly KnownPlace[] = nearby,
  ) => {
    const file = dataUrlToFile(shot, `menu-scan-${Date.now()}.jpg`);
    if (file === null) {
      setSending({
        kind: "failed",
        reason: "The photo could not be read. Retake it.",
      });
      return;
    }
    setSending({ kind: "sending" });
    const result = await uploadAndProcessMenuScan(
      file,
      menuPlaceHint({ confirmed: place, nearby: around, location }),
    );
    if (result.success && result.scanId !== undefined) {
      const href = `/map/scans/${result.scanId}`;
      if (mounted.current) {
        navigate.push(href);
      } else {
        notify(`The menu from ${place.name} is being read`, {
          undo: () => navigate.push(href),
          actionLabel: "See it",
          durationMs: 15_000,
        });
      }
      return;
    }
    if (!mounted.current) {
      notify("The menu wasn't sent", {
        description: result.error ?? "The scan could not be started.",
        tone: "error",
      });
      return;
    }
    setSending({
      kind: "failed",
      reason: result.error ?? "The scan could not be started.",
    });
  };

  /** A place settled: remembered, and a held photo goes at once. */
  const choose = (place: Chosen) => {
    setChosen(place);
    setPicking(false);
    if (photo !== null) void send(photo, place);
  };

  /**
   * L10: a place made inline (Under review) is settled the moment it exists,
   * and a held photo goes filed on it — with the position, since the place
   * was pinned where the person stands (L24: settled before upload).
   */
  const created = (place: CreatedPlace) => {
    const settled = { id: place.id, name: place.name };
    const around = nearbyWithCreated(nearby, place);
    setChosen(settled);
    setAdding(false);
    if (photo !== null) void send(photo, settled, around);
  };

  /** The photo settled: it is held, or sent when the place is known. */
  const accept = (shot: string) => {
    setFraming(null);
    setFinding(null);
    setPhoto(shot);
    setSending({ kind: "idle" });
    if (chosen !== null) {
      void send(shot, chosen);
      return;
    }
    // Nothing to ask "At …?" about: add the place when none is here, or pick.
    if (nearest === null && offerAdd) setAdding(true);
    else if (nearest === null || declined) setPicking(true);
  };

  /**
   * The shutter (or the library): look for the menu page. Found with
   * confidence, its corners are framed for the person to adjust; otherwise
   * the photo goes on as it was, and nothing says a page was looked for.
   */
  const onShutter = (shot: string) => {
    const ticket = ++lookup.current;
    setSending({ kind: "idle" });
    setFinding(shot);
    void findPage(shot).then((corners) => {
      if (!mounted.current || ticket !== lookup.current) return;
      if (corners === null) accept(shot);
      else {
        setFinding(null);
        setFraming({ shot, corners });
      }
    });
  };

  const flattenAndUse = async () => {
    if (framing === null) return;
    const ticket = lookup.current;
    setFlattening(true);
    const flat = await flattenPage(framing.shot, framing.corners);
    setFlattening(false);
    if (!mounted.current || ticket !== lookup.current) return;
    accept(flat);
  };

  const retake = () => {
    lookup.current += 1;
    setFraming(null);
    setFinding(null);
    setFlattening(false);
    setPhoto(null);
    setSending({ kind: "idle" });
  };

  // A photo carried in is looked over like a fresh shot, once.
  const carried = useRef(initialPhoto);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once for the carried-in photo; `onShutter` is recreated every render.
  useEffect(() => {
    if (carried.current !== undefined) onShutter(carried.current);
    carried.current = undefined;
  }, []);

  if (!isOffered(capabilities, "menuScan")) {
    // `menu-no-reading` (ADD-35): the kit's frame in the viewfinder's
    // place, the dock kept, the camera never asked for.
    return (
      <CaptureScope className={MENU_SCOPE_CLASS}>
        <CaptureHeader leading={leading} title="Scan a menu" />
        <CaptureCamera
          onCapture={() => {}}
          shutterLabel="Shoot this page"
          modeRow={modeRow}
          subject="page"
          library={false}
          unavailable={{
            glyph: <Restaurant />,
            title: "Menu reading isn’t set up",
            body: "Labels and places still work.",
            main: {
              word: "Add an item",
              look: "solid",
              onClick: () => {
                if (onAddItem !== undefined) onAddItem();
                else window.location.assign("/add?mode=bottle");
              },
            },
          }}
        />
      </CaptureScope>
    );
  }

  const busy = sending.kind === "sending";

  const placeCard = (
    <PlaceCard
      chosen={chosen}
      nearest={declined ? null : nearest}
      declined={declined && nearest !== null}
      geo={geo}
      searching={location !== null && nearbyFetching}
      disabled={busy}
      onConfirm={choose}
      onDecline={() => {
        setDeclined(true);
        setPicking(true);
      }}
      onPick={() => setPicking(true)}
      onAdd={offerAdd ? () => setAdding(true) : undefined}
    />
  );
  const live = photo === null && framing === null && finding === null;

  return (
    <div data-slot="menu-capture" className="flex flex-col gap-3">
      {framing !== null ? (
        <>
          <CaptureHeader leading={leading} title="Frame the menu" />
          {notice}
          <PageFrame
            photo={framing.shot}
            corners={framing.corners}
            onChange={(corners) =>
              setFraming((now) => (now === null ? now : { ...now, corners }))
            }
            onUse={() => void flattenAndUse()}
            onUseAsIs={() => accept(framing.shot)}
            onRetake={retake}
            flattening={flattening}
          />
        </>
      ) : finding !== null ? (
        <>
          <CaptureHeader leading={leading} title="Scan a menu" />
          {notice}
          <CapturePhotoPreview
            photo={finding}
            alt="Your menu, as snapped"
            fit="contain"
          />
        </>
      ) : photo === null ? (
        // Capture-Camera: dark while it has a picture (`CaptureScope`).
        <CaptureScope className={MENU_SCOPE_CLASS}>
          <CaptureHeader leading={leading} title="Scan a menu" />
          <CaptureCamera
            onCapture={onShutter}
            shutterLabel="Shoot this page"
            modeRow={modeRow}
            subject="page"
            overlay={notice}
            // ADD-31: the place card sits on the picture, above the modes.
            footer={placeCard}
          />
        </CaptureScope>
      ) : (
        <>
          <CaptureHeader leading={leading} title="Scan a menu" />
          {notice}
          <CapturePhotoPreview
            photo={photo}
            alt="Your menu, as snapped"
            fit="contain"
            onRetake={busy ? undefined : retake}
          >
            {busy ? (
              <p role="status" className="flex items-center gap-2 t-cap">
                <Spinner aria-hidden className="size-4" />
                Sending the menu…
              </p>
            ) : sending.kind === "failed" ? (
              // ADD-33 (`menu-not-sent`): the strip says it, with a retry.
              <div
                role="alert"
                data-slot="menu-not-sent"
                className="keep-dark flex w-full flex-col gap-3 rounded-lg bg-card p-3 text-left text-ink"
              >
                <p className="flex items-start gap-2 t-body">
                  <ErrorIcon
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0 text-danger"
                  />
                  <span className="flex flex-col">
                    The menu wasn&rsquo;t sent
                    <span className="t-cap text-ink-2">{sending.reason}</span>
                  </span>
                </p>
                {chosen !== null && (
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => void send(photo, chosen)}
                  >
                    Try again
                  </Button>
                )}
              </div>
            ) : chosen === null ? (
              <p className="t-cap">
                Where&rsquo;s this menu from? It&rsquo;s read as soon as you
                say.
              </p>
            ) : null}
          </CapturePhotoPreview>
          {/* Not while the photo is going up: a switch would drop it mid-send. */}
          {!busy && modeRow}
        </>
      )}

      {!live && sending.kind !== "failed" && placeCard}

      <PlacePickerSheet
        open={picking}
        onOpenChange={setPicking}
        // "Somewhere else" means not the guess: it is left out either way,
        // and leads the list only while it is still a candidate.
        nearby={otherPlaces(nearby, nearest?.id ?? null)}
        guess={declined ? null : nearest}
        onChoose={choose}
        onAdd={
          location === null
            ? undefined
            : () => {
                setPicking(false);
                setAdding(true);
              }
        }
      />

      <NewPlaceSheet
        open={adding}
        onOpenChange={setAdding}
        location={location}
        hasPhoto={photo !== null || framing !== null || finding !== null}
        onCreated={created}
        onPickInstead={() => {
          setAdding(false);
          setPicking(true);
        }}
        // Capture-Place 07: a name a nearby place has asks "On the map?".
        nearby={nearby}
        onChooseExisting={(place) => {
          setAdding(false);
          choose(place);
        }}
      />
    </div>
  );
}

/**
 * The question under the camera, in whichever form the position allows:
 * D14's one-line reason before the browser is asked, "At …?" with a nearest
 * place, the confirmed place with Change, or a way to pick one by hand.
 */
function PlaceCard({
  chosen,
  nearest,
  declined,
  geo,
  searching,
  disabled,
  onConfirm,
  onDecline,
  onPick,
  onAdd,
}: {
  chosen: Chosen | null;
  nearest: KnownPlace | null;
  /** The nearest place was there, and the person said "Somewhere else". */
  declined: boolean;
  geo: ReturnType<typeof useGeolocation>;
  searching: boolean;
  disabled: boolean;
  onConfirm: (place: Chosen) => void;
  onDecline: () => void;
  onPick: () => void;
  /** L10: no place within 50 m — add it here. */
  onAdd?: () => void;
}) {
  const [units] = useUnits();
  const shell = (body: ReactNode, actions?: ReactNode, glyph?: ReactNode) => (
    <section
      aria-label="Where this menu is from"
      data-slot="menu-place"
      className="flex flex-col gap-3 rounded-lg bg-card p-4"
    >
      <div className="flex items-start gap-3">
        {glyph ?? (
          <Place
            aria-hidden
            className="mt-0.5 size-5 shrink-0 text-ink-2"
            strokeWidth={1.75}
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">{body}</div>
      </div>
      {actions !== undefined && (
        <div className="flex flex-wrap gap-2">{actions}</div>
      )}
    </section>
  );

  if (chosen !== null) {
    return shell(
      <>
        <p className="t-head flex items-center gap-1.5 text-ink">
          <Check aria-hidden className="size-4 shrink-0 text-act-ink" />
          <span className="truncate">At {chosen.name}</span>
        </p>
        <p className="t-cap">The menu is filed here.</p>
      </>,
      <Button variant="outline" size="sm" onClick={onPick} disabled={disabled}>
        Change
      </Button>,
    );
  }

  // The shutter is the screen's one solid (ADD-31): every button on the
  // card is an outline.
  if (nearest !== null) {
    return shell(
      <>
        <p className="t-head truncate text-ink">At {nearest.name}?</p>
        <p className="t-cap">
          {[
            nearest.category ? formatCategoryName(nearest.category) : null,
            `${formatDistance(nearest.distanceMeters, units)} away`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </>,
      <>
        <Button
          variant="outline"
          className="flex-1"
          onClick={() => onConfirm(nearest)}
          disabled={disabled}
        >
          I&rsquo;m here
        </Button>
        <Button
          variant="outline"
          className="flex-1"
          onClick={onDecline}
          disabled={disabled}
        >
          Somewhere else
        </Button>
      </>,
    );
  }

  const pick = (word: string) => (
    <Button
      variant="outline"
      className="flex-1"
      onClick={onPick}
      disabled={disabled}
    >
      {word}
    </Button>
  );

  // D14: our one line first (the board's "Where's this menu from?"); the
  // browser's prompt only from `Use location`. `Pick it` is the way past it.
  if (geo.permission === "prompt" && !geo.requested) {
    return shell(
      <>
        <p className="t-head text-ink">Where&rsquo;s this menu from?</p>
        <p className="t-cap">{MENU_LOCATION_PRE_PROMPT_COPY}</p>
      </>,
      <>
        {pick("Pick it")}
        <Button
          variant="outline"
          className="flex-1"
          onClick={geo.request}
          disabled={disabled}
        >
          Use location
        </Button>
      </>,
    );
  }

  // Still asking the browser what it would say, a watch with no fix yet, or
  // the nearby read in flight: never "no place here" before we know.
  if (
    searching ||
    geo.permission === "unknown" ||
    (geo.requested && geo.loading)
  ) {
    return shell(
      <p role="status" className="t-cap flex items-center gap-2 text-ink-2">
        <Spinner aria-hidden className="size-4" />
        Finding the place
      </p>,
      pick("Pick the place"),
    );
  }

  // `menu-location-off`: no position to go on.
  if (geo.location === null) {
    return shell(
      <>
        <p className="t-head text-ink">Location is off</p>
        <p className="t-cap">Pick where this menu is from.</p>
      </>,
      pick("Pick the place"),
      <LocationOff
        aria-hidden
        className="mt-0.5 size-5 shrink-0 text-ink-2"
        strokeWidth={1.75}
      />,
    );
  }

  return shell(
    <>
      <p className="t-head text-ink">Which place is this menu from?</p>
      <p className="t-cap">
        {declined
          ? "Pick it, or add it if it isn't listed."
          : "No place we know is right here. Pick it, or add it."}
      </p>
    </>,
    <>
      {onAdd !== undefined && (
        <Button
          variant="outline"
          className="flex-1"
          onClick={onAdd}
          disabled={disabled}
        >
          <AddPlace aria-hidden />
          Add this place
        </Button>
      )}
      {pick("Pick the place")}
    </>,
  );
}
