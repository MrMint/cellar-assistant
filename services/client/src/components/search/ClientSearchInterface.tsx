"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useClient } from "urql";
import {
  Barcode,
  Camera,
  Close,
  ICON_STROKE,
  Photo,
  Search,
} from "@/components/app/icons";
import {
  onOverlayEntry,
  useOverlayLayer,
} from "@/components/app/overlays/layers";
import { pressFeedback } from "@/components/app/overlays/press";
import { useNavigate } from "@/components/app/useNavigate";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useOnHide } from "@/hooks/useOnHide";
import { isOffered, useAiCapabilities } from "@/lib/ai/capabilities";
import {
  captureHrefWithPhoto,
  photoHandoff,
} from "@/lib/capture/photo-handoff";
import { feedback } from "@/lib/feedback";
import { uploadSearchPhoto } from "@/lib/items/image-search";
import { createLatestOnly, runLatest } from "@/lib/latest-only";
import { cn } from "@/lib/utils";
import { BarcodeScanner, type ScanMode } from "../common/BarcodeScanner";
import { barcodeSearchHref, imageSearchHref } from "./adapter";
import { useSearchNavigation } from "./SearchNavigation";
import { type SearchNavigation, textSearchHref } from "./search-navigation";
import { SECTION_LABELS, type SearchKind } from "./universal-search";
import { useSearchQuery } from "./useSearchQuery";

/** What the field holds in place of words: a scanned code or a photo. */
export type SearchToken = "barcode" | "photo" | null;

interface ClientSearchInterfaceProps {
  /**
   * The `?q=` the page was rendered for. Not just the initial value: the box
   * follows it when the URL changes under it (Back, Forward, a link).
   */
  urlQuery?: string | null;
  /** A barcode or photo search: the field shows its token (Recipes-Search 33). */
  token?: SearchToken;
  /** `?in=`: the field says what it looks in ("Search places"). */
  scope?: SearchKind | null;
  /**
   * `?with=`: Home's Scan or Photo — the sheet opens on arrival, and `with`
   * leaves the URL so Back or a reload doesn't open it again (F-102).
   */
  openWith?: ScanMode | null;
}

// R-542: under 360 px the segments, the glyph and Cancel give up what the
// field's word needs.
const SEGMENT =
  "flex min-h-11 w-[60px] max-[359px]:w-12 shrink-0 flex-col items-center justify-center gap-0.5 border-edge border-l text-ink transition-transform duration-(--ca-dur-micro) ease-standard active:scale-97 motion-reduce:active:scale-100 disabled:opacity-40";

/**
 * Search's field (KIT § 2 "Search field"; Recipes-Search 01, 08, 33): 44
 * tall, r8, edge, the glyph at 12, focus ring in act-ink, Clear while there
 * is something to clear, and Scan and Photo as segments at its end (Scan
 * is phone only: DECISIONS 40d). `/` focuses it from anywhere in the app
 * that is not already typing.
 *
 * Typing navigates to `?q=` after a 300 ms debounce and never remounts the
 * box (N01; `useSearchQuery`, `search-navigation.ts`). A scan navigates to
 * `?barcode=`; a photo is uploaded and navigates to `?image=<fileId>` (G32)
 * — or, where nothing can search by photo, goes to Add to be read as a
 * label (X06). Uploads answer by sequence (`lib/latest-only.ts`): an upload
 * that finishes after the sheet closed, or after a newer photo, is dropped.
 */
export const ClientSearchInterface = ({
  urlQuery,
  token = null,
  scope = null,
  openWith = null,
}: ClientSearchInterfaceProps) => {
  const nav = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  // The page's shared transition when there is one (the results dim while
  // it runs); a local one otherwise.
  const [localPending, localStartTransition] = useTransition();
  const shared = useSearchNavigation();
  const isNavigating = shared?.isPending ?? localPending;
  const startNavigation = shared?.startTransition ?? localStartTransition;

  const navigate = useCallback(
    ({ method, href }: SearchNavigation) =>
      startNavigation(() => {
        if (method === "push") nav.push(href);
        else nav.replace(href);
      }),
    [nav, startNavigation],
  );
  const {
    value: searchQuery,
    onChange,
    commit,
    clear,
  } = useSearchQuery({ urlQuery, navigate, isNavigating, scope });

  const urqlClient = useClient();
  // N07/D25: photo search is not offered where the deployment's embedding
  // model cannot embed a photo. X06: Photo stays where a label can still be
  // read — its fallback reads the photo as a label in Add.
  const capabilities = useAiCapabilities();
  const photoSearchOffered = isOffered(capabilities, "imageSearch");
  const photoOffered =
    photoSearchOffered || isOffered(capabilities, "labelRead");

  const [sheet, setSheet] = useState<ScanMode | null>(null);
  const [working, setWorking] = useState<ScanMode | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  // A scan or photo is on its way to its results: the sheet is closed, but
  // its Back entry is held until the navigation replaces it.
  const [leaving, setLeaving] = useState(false);
  const uploads = useMemo(createLatestOnly, []);

  // The work indicator ends with the navigation it started: when a pending
  // navigation settles, not while an upload has yet to start one.
  const wasNavigating = useRef(false);
  useEffect(() => {
    if (wasNavigating.current && !isNavigating) {
      setWorking(null);
      setLeaving(false);
    }
    wasNavigating.current = isNavigating;
  }, [isNavigating]);

  // Opened once per arrival: the replace below clears `with`, so this does
  // not run again for the same link.
  useEffect(() => {
    if (openWith === null) return;
    setSheet(openWith);
    nav.replace(textSearchHref(urlQuery ?? "", scope));
  }, [openWith, nav, urlQuery, scope]);

  // Next keeps this page mounted, hidden, while you are elsewhere (Cache
  // Components' Activity), so a sheet left open — Back with the camera up —
  // was open again on the next visit, and a plain text search met the
  // camera. Leaving puts the sheet and any upload it started away.
  useOnHide(() => {
    uploads.invalidate();
    setSheet(null);
    setWorking(null);
    setLeaving(false);
  });

  const closeSheet = () => {
    uploads.invalidate();
    setSheet(null);
    setWorking(null);
    setLeaving(false);
    inputRef.current?.focus();
  };

  // Back closes the camera and stays on search (KIT § 4), like every other
  // sheet: without a layer, Back left search with the camera still up.
  // BarcodeScanner handles its own Escape. On a `?with=` arrival the entry
  // waits for `with` to leave the URL: Next's replace would overwrite an
  // entry pushed before it lands, and Back would reach `?with=` again.
  // While a scan or photo is `leaving`, Back cancels it (closeSheet).
  useOverlayLayer((sheet !== null || leaving) && openWith === null, closeSheet);

  /**
   * To a scan's or photo's results. From the sheet's own Back entry the
   * results replace it, so Back from them is search, not the camera; popping
   * the entry first and then pushing raced Next's popstate and could drop
   * the push.
   */
  const goTo = (href: string) => {
    const replace = onOverlayEntry();
    startNavigation(() => (replace ? nav.replace(href) : nav.push(href)));
  };

  const handleBarcode = (barcode: { text: string }) => {
    const href = barcodeSearchHref(barcode.text);
    setSheet(null);
    if (href === null) {
      feedback("refuse");
      return;
    }
    feedback("success");
    setWorking("barcode");
    setLeaving(true);
    goTo(href);
  };

  const handlePhoto = (image: string) => {
    setSheet(null);
    setPhotoError(null);
    if (!photoSearchOffered) {
      // X06: nothing here can search by photo, so the photo goes straight to
      // its fallback — read as a label in Add, with the same bytes.
      uploads.invalidate();
      const href = captureHrefWithPhoto("bottle", photoHandoff.put(image));
      setLeaving(true);
      goTo(href);
      return;
    }
    setWorking("photo");
    setLeaving(true);
    runLatest(
      uploads,
      () => uploadSearchPhoto(urqlClient, image),
      (fileId) => {
        const href = imageSearchHref(fileId);
        if (href === null) throw new Error("The photo could not be uploaded.");
        // Kept for the results' "Read the label" (X06), under the search
        // file's id — the one thing the results page knows.
        photoHandoff.put(image, fileId);
        goTo(href);
      },
    ).catch(() => {
      setWorking(null);
      setLeaving(false);
      feedback("refuse");
      setPhotoError("Couldn't send the photo");
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && searchQuery !== "") {
      e.preventDefault();
      clear();
      return;
    }
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    commit();
    // On a phone, Search on the keyboard should reveal the results.
    if (window.matchMedia?.("(pointer: coarse)").matches) {
      inputRef.current?.blur();
    }
  };

  // No `/` of its own (J-41): from `md` the header's field is the search
  // box, and `/` opens its popover on this page as everywhere else.

  const handleClear = () => {
    feedback("tick");
    if (token !== null && searchQuery === "") {
      startNavigation(() => nav.replace("/search"));
    } else {
      clear();
    }
    inputRef.current?.focus();
  };

  const press = pressFeedback();
  const placeholder =
    // HOME-23: the word alone; "Search places" is cut off beside Scan and Photo.
    scope === null ? "Search" : SECTION_LABELS[scope];
  const showToken = token !== null && searchQuery === "";
  const canClear = searchQuery !== "" || token !== null;

  return (
    <div className="flex flex-col gap-2">
      {/* From md the header's field holds the words (J-41, Home-desktop
          `search`); a barcode or photo search keeps its token here. */}
      <div
        data-search-field
        className={cn(
          "flex min-h-11 items-stretch overflow-hidden rounded-md border border-edge bg-card transition-[border-color,box-shadow] duration-(--ca-dur-short) ease-standard focus-within:border-act-ink focus-within:ring-1 focus-within:ring-act-ink",
          !showToken && "md:hidden",
        )}
      >
        <span className="flex w-10 shrink-0 items-center justify-end pr-1 text-glyph max-[359px]:w-8">
          <Search aria-hidden strokeWidth={ICON_STROKE} className="size-5" />
        </span>
        {showToken && (
          <span
            data-search-token={token}
            className="t-cap my-1.5 ml-1 inline-flex shrink-0 items-center gap-1.5 rounded-sm bg-sel px-2 text-ink"
          >
            {token === "barcode" ? (
              <Barcode
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-4"
              />
            ) : (
              <Photo aria-hidden strokeWidth={ICON_STROKE} className="size-4" />
            )}
            {token === "barcode" ? "Barcode" : "Photo"}
          </span>
        )}
        <input
          ref={inputRef}
          // W-12: an empty search opens ready to type, so a phone brings its
          // keyboard up. Opened on `?q=`, the results are what you came for.
          // The box never remounts while you type (N01), so this fires once.
          // biome-ignore lint/a11y/noAutofocus: W-12, the search screen's one job is typing.
          autoFocus={!urlQuery && token === null && openWith === null}
          type="search"
          aria-label="Search items, places, lists"
          enterKeyHint="search"
          placeholder={showToken ? "" : placeholder}
          value={searchQuery}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={() => commit()}
          className="t-body min-w-0 flex-1 bg-transparent px-2 text-ink outline-none placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
        />
        {canClear && (
          <button
            type="button"
            aria-label="Clear search"
            // Keep focus in the box: a blur here would commit the old text
            // a moment before clear commits "". iOS honours a cancelled
            // pointerdown, not a cancelled mousedown (touch audit 11), and
            // the mousedown stays for desktop browsers that focus on it.
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleClear}
            onPointerDown={(e) => {
              e.preventDefault();
              press.onPointerDown(e);
            }}
            onPointerUp={press.onPointerUp}
            className="flex min-h-11 w-11 shrink-0 items-center justify-center text-glyph"
          >
            <Close aria-hidden strokeWidth={ICON_STROKE} className="size-5" />
          </button>
        )}
        {/* Shell-Home "Search": Scan and Photo sit in the empty field; with
            words in it, Clear takes their place ("Search results"). */}
        {!canClear && (
          <button
            type="button"
            aria-label="Scan a barcode"
            disabled={working !== null}
            onClick={() => setSheet("barcode")}
            {...press}
            className={cn(SEGMENT, "md:hidden")}
          >
            {working === "barcode" ? (
              <Spinner aria-hidden className="size-5" />
            ) : (
              <Barcode
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-5 text-act-ink"
              />
            )}
            <span className="t-micro">Scan</span>
          </button>
        )}
        {!canClear && photoOffered && (
          <button
            type="button"
            aria-label={
              photoSearchOffered ? "Search by photo" : "Photo of a label"
            }
            disabled={working !== null}
            onClick={() => setSheet("photo")}
            {...press}
            className={SEGMENT}
          >
            {working === "photo" ? (
              <Spinner aria-hidden className="size-5" />
            ) : (
              <Camera
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-5 text-act-ink"
              />
            )}
            <span className="t-micro">Photo</span>
          </button>
        )}
      </div>

      {/* F-50: from md the words live in the header's field, so an empty
          search would draw nothing here. Say where to type, and keep Photo
          and Scan one press away, as the phone's field does. */}
      {!urlQuery && token === null && scope === null && (
        <section
          aria-label="Ways to search"
          data-search-desk-landing
          className="hidden flex-col gap-3 pt-6 md:flex"
        >
          <p className="t-body m-0 text-ink-2">
            Type in the search field above to find items, places, lists, recipes
            and people.
          </p>
          <div className="flex items-center gap-2">
            {photoOffered && (
              <Button
                variant="outline"
                disabled={working !== null}
                onClick={() => setSheet("photo")}
              >
                <Photo aria-hidden strokeWidth={ICON_STROKE} />
                Photo
              </Button>
            )}
            <Button
              variant="outline"
              disabled={working !== null}
              onClick={() => setSheet("barcode")}
            >
              <Barcode aria-hidden strokeWidth={ICON_STROKE} />
              Scan
            </Button>
          </div>
        </section>
      )}

      {photoError !== null && working === null && (
        <p role="alert" className="t-cap m-0 text-danger">
          {photoError}
        </p>
      )}

      {sheet !== null && (
        <BarcodeScanner
          mode={sheet}
          onModeChange={setSheet}
          photoOffered={photoOffered}
          // F-64: the sheet names Add before a photo goes there (X06).
          photoTo={photoSearchOffered ? "search" : "add"}
          onBarcode={handleBarcode}
          onPhoto={handlePhoto}
          onClose={closeSheet}
        />
      )}
    </div>
  );
};
