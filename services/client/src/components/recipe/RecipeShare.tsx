"use client";

import { PanelLeft as PreviewGlyph, QrCode as QrGlyph } from "lucide-react";
import Image from "next/image";
import { useCallback, useState, useSyncExternalStore } from "react";
import type { AppBarOverflowItem } from "@/components/app/AppBar";
import {
  type AppIcon,
  CopyLink,
  Edit,
  ICON_STROKE,
  Lock,
  ShareOut,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { PRESS_CLASS, pressFeedback } from "@/components/app/overlays/press";
import { QrCode } from "@/components/app/overlays/QrCode";
import { copyLink, useCanShare } from "@/components/app/overlays/ShareSheet";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { absoluteUrl, canonicalPath } from "@/lib/share/routes";
import { recipeShareBlock } from "@/lib/share/share-rules";
import { cn } from "@/lib/utils";
import { RecipePlate } from "./RecipePlate";

/** The share sheet's words: the drink's name first, then where it lives. */
export const recipeShareText = (recipeName: string): string =>
  `${recipeName}: the recipe, on Cellar Assistant`;

/**
 * Who the link opens for, under the sheet's title (Recipes-Page 07, 08). A
 * friends-only recipe opens for its author's friends, so someone sharing
 * another person's recipe is told whose friends (F-108).
 */
export const recipeShareSubtitle = (
  privacy: string | undefined,
  {
    isOwner = true,
    authorName,
  }: { isOwner?: boolean; authorName?: string | null } = {},
): string => {
  if (privacy !== "FRIENDS") return "Anyone with the link";
  if (isOwner) return "Your friends can open the link";
  const whose =
    authorName != null && authorName.trim() !== ""
      ? `${authorName.trim()}’s`
      : "The author’s";
  return `${whose} friends can open the link`;
};

/** A recipe's shared page: L2's `/share/recipes/<id>`, public when the recipe is. */
export const recipeShareUrl = (origin: string, recipeId: string): string =>
  absoluteUrl(origin, canonicalPath({ kind: "recipe", id: recipeId }));

const noop = () => () => {};

/** The page's origin, after hydration (none on the server). */
function useOrigin(): string {
  return useSyncExternalStore(
    noop,
    () => window.location.origin,
    () => "",
  );
}

/**
 * A recipe's Share in the page's More menu (X17). It always opens the recipe
 * share sheet; on a recipe nobody else may open (private, or a draft: X15 /
 * D22) the sheet says how to make it shareable instead of handing out a link
 * that 404s for everyone else (F-191, Cellars-Bottles `recipe-draft`,
 * `recipe-private`).
 */
export function useRecipeShareItem({
  onOpen,
}: {
  /** Opens the share sheet. */
  onOpen: () => void;
}): AppBarOverflowItem {
  const onSelect = useCallback(() => onOpen(), [onOpen]);
  return { label: "Share", onSelect };
}

export type RecipeShareBlocked = {
  glyph: "edit" | "lock";
  title: string;
  line: string;
  /** The primary: its words and where it goes. */
  action: { label: string; href: string };
};

/**
 * What the share sheet says in place of the link, or null when it may share
 * (`recipeShareBlock` decides who may). A draft sends you to finish it; a
 * private recipe to who sees it, which the editor holds.
 */
export const recipeShareBlocked = ({
  recipeId,
  privacy = "PUBLIC",
  isDraft = false,
  isOwner = false,
}: {
  recipeId: string;
  privacy?: string;
  isDraft?: boolean;
  isOwner?: boolean;
}): RecipeShareBlocked | null => {
  if (recipeShareBlock(privacy, isDraft, isOwner) === null) return null;
  const href = `/recipes/${encodeURIComponent(recipeId)}/edit`;
  return isDraft
    ? {
        glyph: "edit",
        title: "Still a draft",
        line: "Finish it, then share it.",
        action: { label: "Edit recipe", href },
      }
    : {
        glyph: "lock",
        title: "Only you can see it",
        line: "Let others see it first.",
        action: { label: "Who sees it", href },
      };
};

/**
 * The blocked sheet's body: a glyph disc, the title, a line and one primary
 * (Cellars-Bottles `.blk2`).
 */
export function RecipeShareBlockedBody({
  blocked,
  onWhoSeesIt,
}: {
  blocked: RecipeShareBlocked;
  /** Opens the "Who can see it" sheet; the edit page without it. */
  onWhoSeesIt?: () => void;
}) {
  const Glyph = blocked.glyph === "edit" ? Edit : Lock;
  return (
    <div
      data-slot="recipe-share-blocked"
      role="status"
      className="flex flex-col items-center gap-2.5 px-2 pt-3 pb-1 text-center"
    >
      <span className="flex size-16 items-center justify-center rounded-full bg-raised text-ink-2">
        <Glyph aria-hidden strokeWidth={ICON_STROKE} className="size-7" />
      </span>
      <span className="t-title text-ink">{blocked.title}</span>
      <span className="t-body text-ink-2">{blocked.line}</span>
      {blocked.glyph === "lock" && onWhoSeesIt !== undefined ? (
        <Button
          type="button"
          size="lg"
          className="w-full self-stretch"
          onClick={onWhoSeesIt}
        >
          {blocked.action.label}
        </Button>
      ) : (
        <Button asChild size="lg" className="w-full self-stretch">
          <Link href={blocked.action.href} underline="none">
            {blocked.action.label}
          </Link>
        </Button>
      )}
    </div>
  );
}

/** The card's kicker: what kind of recipe it is ("Cocktail", "Food"). */
export const recipeKindWord = (type: string | null | undefined): string =>
  type === "cocktail" ? "Cocktail" : type === "food" ? "Food" : "Recipe";

export type RecipeSharePreview = {
  type?: string | null;
  authorName?: string | null;
  /** The recipe's one-line description, when it has one. */
  about?: string | null;
  photoUrl?: string | null;
};

function ShareWay({
  icon: Icon,
  label,
  onSelect,
}: {
  icon: AppIcon;
  label: string;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        {...pressFeedback()}
        onClick={() => {
          feedback("tick");
          onSelect();
        }}
        className={cn(
          "t-body relative flex min-h-13 w-full items-center gap-4 rounded-md px-1 text-left text-ink outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring",
          PRESS_CLASS,
        )}
      >
        <Icon
          aria-hidden
          strokeWidth={ICON_STROKE}
          className="size-5 shrink-0 text-act-ink"
        />
        <span>{label}</span>
      </button>
    </li>
  );
}

/**
 * The link preview card (Social-Lists `recipe-share`): how the link unfurls,
 * so one look, dark. Kind, name, who wrote it, a line about it, and the
 * photo, or the recipe's plate when it has none.
 */
function RecipePreviewCard({
  name,
  preview,
}: {
  name: string;
  preview: RecipeSharePreview;
}) {
  const by = preview.authorName?.trim();
  const about = preview.about?.trim();
  return (
    <div
      data-slot="recipe-share-preview"
      className="keep-dark flex min-h-44 overflow-hidden rounded-lg border border-edge bg-background text-ink"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-4">
        <p className="t-cap m-0 text-ink-2">{recipeKindWord(preview.type)}</p>
        <p className="t-head m-0 line-clamp-2 break-words">{name}</p>
        {by !== undefined && by !== "" && (
          <p className="t-cap m-0 truncate text-ink-2">{`by ${by}`}</p>
        )}
        {about !== undefined && about !== "" && (
          <p className="t-cap m-0 mt-1 line-clamp-2 text-ink">{about}</p>
        )}
        <p className="t-cap m-0 mt-auto flex items-center gap-2 pt-2 text-ink-2">
          <span aria-hidden className="h-0.5 w-4 rounded-full bg-act" />
          Cellar Assistant
        </p>
      </div>
      <div className="relative w-[38%] shrink-0 bg-raised">
        {preview.photoUrl != null && preview.photoUrl !== "" ? (
          <Image
            src={preview.photoUrl}
            alt=""
            fill
            sizes="(min-width: 900px) 200px, 38vw"
            className="object-cover"
          />
        ) : (
          <RecipePlate
            name={name}
            type={preview.type === "food" ? "food" : "cocktail"}
          />
        )}
      </div>
    </div>
  );
}

/**
 * The sheet's body, without the sheet (and so drawn by its test): the
 * preview card or the QR code, then Copy link, Show code / Show preview and
 * More ways (the system share sheet, where there is one).
 */
export function RecipeShareBody({
  name,
  url,
  preview,
}: {
  name: string;
  url: string;
  preview: RecipeSharePreview;
}) {
  const canShare = useCanShare();
  const [showCode, setShowCode] = useState(false);
  return (
    <div data-slot="recipe-share" className="flex flex-col gap-4 pb-2">
      {showCode ? (
        <QrCode
          value={url}
          label={`QR code for ${name}`}
          className="mx-auto w-54 max-w-full"
        />
      ) : (
        <RecipePreviewCard name={name} preview={preview} />
      )}
      <ul className="m-0 flex list-none flex-col p-0">
        <ShareWay
          icon={CopyLink}
          label="Copy link"
          onSelect={() => {
            void copyLink(url);
          }}
        />
        <ShareWay
          icon={showCode ? PreviewGlyph : QrGlyph}
          label={showCode ? "Show preview" : "Show code"}
          onSelect={() => setShowCode((value) => !value)}
        />
        {canShare && (
          <ShareWay
            icon={ShareOut}
            label="More ways"
            onSelect={() => {
              navigator.share({ title: name, url }).catch(() => {
                /* The person closed the system sheet: nothing to say. */
              });
            }}
          />
        )}
      </ul>
    </div>
  );
}

/**
 * The recipe share sheet (L14, L34; H5-123, Social-Lists `recipe-share`):
 * titled "Share", with who the link opens for under it, then the preview
 * card and its ways (`RecipeShareBody`).
 */
export function RecipeShareSheet({
  open,
  onOpenChange,
  recipeId,
  recipeName,
  privacy,
  isDraft = false,
  isOwner = true,
  authorName,
  type,
  about,
  photoUrl,
  onWhoSeesIt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipeId: string;
  recipeName: string;
  privacy?: string;
  isDraft?: boolean;
  /** Whether the viewer wrote it: "your friends" only for the author. */
  isOwner?: boolean;
  authorName?: string | null;
  onWhoSeesIt?: () => void;
} & Omit<RecipeSharePreview, "authorName">) {
  const origin = useOrigin();
  const blocked = recipeShareBlocked({ recipeId, privacy, isDraft, isOwner });
  if (blocked !== null) {
    return (
      <ResponsiveDialog open={open} onOpenChange={onOpenChange} title="Share">
        {open && (
          <RecipeShareBlockedBody blocked={blocked} onWhoSeesIt={onWhoSeesIt} />
        )}
      </ResponsiveDialog>
    );
  }
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Share"
      description={recipeShareSubtitle(privacy, { isOwner, authorName })}
    >
      {open && (
        <RecipeShareBody
          name={recipeName}
          url={recipeShareUrl(origin, recipeId)}
          preview={{ type, authorName, about, photoUrl }}
        />
      )}
    </ResponsiveDialog>
  );
}
