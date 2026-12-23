import type { ReactNode } from "react";
import { ChevronRight } from "@/components/app/icons";
import { LabelPlate } from "@/components/app/LabelPlate";
import { Link } from "@/components/app/Link";
import { Page } from "@/components/app/Page";
import { TypeGlyph } from "@/components/app/TypeChip";
import { ItemCocktails } from "@/components/bar/ItemCocktails";
import { blockNoun } from "@/components/cellar/bottle-state";
import { YourLog } from "@/components/drink-log/YourLog";
import { AddReview } from "@/components/review/AddReview";
import { WantToTryButton } from "@/components/want-to-try/WantToTryButton";
import { cn } from "@/lib/utils";
import type { ItemCellar, ItemView } from "./adapter";
import { BrewGuideSection } from "./BrewGuideSection";
import { FlavorSection } from "./FlavorSection";
import { ItemActionsProvider } from "./ItemActions";
import { shownItemBrand } from "./ItemBrands";
import { ItemFacts } from "./ItemFacts";
import { CheckCard, ItemHero } from "./ItemHero";
import { ItemImage } from "./ItemImage";
import { ItemImageWithCaptureClient } from "./ItemImageWithCaptureClient";
import { type ItemRecipeIngredient, ItemRecipes } from "./ItemRecipes";
import { ItemReviews } from "./ItemReviews";
import { type ItemTierListEntry, ItemTierLists } from "./ItemTierLists";
import {
  cookingRecipes,
  defaultLogBottle,
  heldCount,
  heroMetaLine,
  makerLink,
  menuNextUp,
  tasteCells,
  type YourBottle,
} from "./item-page-model";
import { LoveButton } from "./LoveButton";
import { AddToListButton } from "./parts/AddToListButton";
import { ItemPageKeys } from "./parts/ItemPageKeys";
import { ItemTop } from "./parts/ItemTop";
import { PaneLead } from "./parts/PaneLead";
import { VisitorBottle } from "./parts/VisitorBottle";
import { SeenAtSection } from "./SeenAtSection";
import { TasteHeader } from "./TasteHeader";
import { YourBottles } from "./YourBottles";

/** The bottle a bottle URL names (`/cellars/<c>/<type>s/<bottleId>`). */
export type SelectedBottle = YourBottle & {
  /** Creator or co-owner of its cellar: may pour, log from, delete it. */
  isOwner: boolean;
  displayImage: { url: string; placeholder: string | null } | null;
  /** Its cellar's owner, for a visitor's "<name>'s <cellar>" (F-199). */
  owner?: { displayName: string | null; avatarUrl: string | null } | null;
  /** Live sealed bottles of this item in its cellar (F-208): "2 sealed". */
  sealedHere?: number | null;
};

export type ItemPageViewProps = {
  item: ItemView;
  /** X09 "Your bottles": yours, still in your cellars, open first. */
  bottles: YourBottle[];
  bottlesTotal?: number | null;
  /** The bottle the URL names, on a bottle's URL; null on the item's. */
  selected?: SelectedBottle | null;
  /** Where Back goes on a cold deep link. */
  parent: string;
  /**
   * Cellars you may see holding a bottle (G9). The page no longer draws them:
   * no board draws a "Located in" card (F-106, FR-12); your own cellars are
   * the bottle block's cellar rows. Kept for the loader's shape.
   */
  cellars?: ItemCellar[];
  cellarsTotal?: number | null;
  /** `?photo=1` (H5-164): open the plate's camera on arrival. */
  startPhoto?: boolean;
  tierLists: ItemTierListEntry[];
  tierListsTotal?: number | null;
  recipes: ItemRecipeIngredient[];
  /** The viewer's cellars "Add to cellar" offers. */
  addableCellars: { id: string; name: string }[];
  /** The creator's edit page (D7), or null. */
  editHref: string | null;
  /** Inside the desktop pane (MC-panes): no bar, no bleed; `⋯` alone. */
  pane?: boolean;
  /** The page's foot: the shelf's Previous / Next (RSH-10), when opened from one. */
  foot?: ReactNode;
  /**
   * The cellar the page was opened in when no bottle is selected (a pane
   * opened from a shelf, F-123): the menu's add opens on it.
   */
  cellarId?: string | null;
  /**
   * The list the page was opened from (`?list=`, H5-47, F-124): its rank
   * leads Your rank, and the rank sits right under the rating, as the list's
   * subject page draws it (Social-Lists `add-drink`, F-122). Undefined: Your
   * rank reads `?list=` itself after mount, in its usual place.
   */
  fromListId?: string | null;
  /**
   * F-201 (Home-desktop `search`): the search pane's lead — under the title,
   * Check in (solid) and Add to a list, then In your cellars, then the
   * rating and note. Only with `pane`.
   */
  paneLead?: boolean;
};

function PageBody({ children }: { children: ReactNode }) {
  // DSA-86: from `md` the page is the board's two columns, 400 and 720
  // with a 48 gap (Cellars-desktop `item`), not the 720 reading column.
  return <Page className="gap-6 md:max-w-[1168px]">{children}</Page>;
}

/**
 * DSA-86's columns. On a phone both are `display: contents`, so their parts
 * stay one column in the phone board's order (the page's own gap spaces
 * them). From `md` they are the board's left 400 (the hero, the verdict and
 * the bottle block) and right 720 (the description and facts, Your rank,
 * Your log, then Friends and everyone), the right one in the desktop
 * board's order through `md:order-*`. The pane keeps one column.
 */
function Columns({
  pane,
  left,
  right,
}: {
  pane: boolean;
  left: ReactNode;
  right: ReactNode;
}) {
  if (pane) {
    return (
      <>
        {left}
        {right}
      </>
    );
  }
  return (
    <div
      data-slot="item-columns"
      className="contents md:grid md:grid-cols-[minmax(0,400px)_minmax(0,720px)] md:items-start md:justify-between md:gap-x-12"
    >
      <div
        data-slot="item-left"
        className={cn(
          "contents md:flex md:flex-col md:gap-6",
          // The description is the right column's (below).
          "md:[&_[data-slot=item-description]]:hidden",
        )}
      >
        {left}
      </div>
      <div
        data-slot="item-right"
        className="contents md:flex md:flex-col md:gap-6"
      >
        {right}
      </div>
    </div>
  );
}

/** The right column's slot, in the desktop board's order. */
function Slot({ order, children }: { order: string; children: ReactNode }) {
  // `order` does nothing on a `display: contents` box, so from `md` the slot
  // is a box of its own, in the right column's flex order.
  return (
    <div className={cn("contents md:flex md:flex-col md:gap-6", order)}>
      {children}
    </div>
  );
}

/** The pane's column: its own padding, the pane's width. */
function PaneBody({ children }: { children: ReactNode }) {
  return (
    <div data-testid="item-pane-body" className="flex flex-col gap-6 p-4">
      {children}
    </div>
  );
}

/**
 * X09 — **one item page**. The item route and the bottle route both render
 * this; on a bottle's URL that bottle is *selected* (marked in "Your
 * bottles", its level inline, its photo in the hero, Delete in `⋯`) — a
 * bottle id keeps meaning a bottle (D-gating answer 1), it just stops being
 * a different page.
 *
 * One column, phone first, in the board's order (Cellars-Pour, RA-14; H5-47):
 * the hero (photo or plate, title, one meta line, the description) with the
 * check card (RA-11); the verdict — "Your rating", the compare figures, the
 * stars with the heart at their end (CEL-70) and the note; the bottle block;
 * Your rank; Everyone; Your log; Seen at; About (facts, the Maker row and
 * Edit details; D8's maker change for the creator under it); then brewing,
 * cocktails and food recipes, the cellars holding it, and the shelf's pager
 * at the foot (RSH-10). There is no bottom bar (Cellars-Bottles 01): Check
 * in sits in the bottle block and everything else in the bar's `⋯` menu
 * (`parts/ItemMenu`). With `pane` the same body renders at pane width,
 * without the full-bleed hero (`ItemPane`).
 */
export function ItemPageView({
  item,
  bottles,
  bottlesTotal,
  selected = null,
  parent,
  startPhoto = false,
  tierLists,
  tierListsTotal,
  recipes,
  addableCellars,
  editHref,
  pane = false,
  foot = null,
  cellarId = null,
  fromListId,
  paneLead = false,
}: ItemPageViewProps) {
  const lead = pane && paneLead;
  const producer = shownItemBrand(item.brands);
  const owned = selected?.isOwner;
  // A selected bottle of yours leads the list — a finished one too, so its
  // Put back is where its row is — and the others follow in the API's
  // order: still in the cellar, open first, then finished (H5-44).
  const shownBottles = owned
    ? [selected, ...bottles.filter((bottle) => bottle.id !== selected.id)]
    : bottles;
  const logBottle = defaultLogBottle(shownBottles, owned ? selected.id : null);
  const held = heldCount(bottles);
  // The menu's Delete with no bottle of yours on the URL: the block's lead,
  // the next-up bottle (H5-46, H5-143).
  const nextUp = owned ? null : menuNextUp(item.type, shownBottles);

  const photoUrl = selected?.displayImage?.url ?? item.image?.url ?? null;
  const photoPlaceholder =
    selected?.displayImage?.placeholder ?? item.image?.placeholder ?? null;
  // The bottle a new photo goes on: the selected one when it is yours, else
  // your one bottle still in a cellar. Anyone else's plate is the glyph.
  const photoBottle: { cellarId: string; id: string } | null = owned
    ? selected
    : selected === null
      ? (bottles.find((bottle) => bottle.emptyAt === null) ?? null)
      : null;

  // L2: half a phone's screen; from `md` the left column's whole width.
  const heroShape =
    "aspect-auto h-[50svh] rounded-none md:aspect-[4/5] md:h-auto md:rounded-lg";
  const picture =
    photoUrl === null ? null : photoBottle !== null ? (
      <ItemImageWithCaptureClient
        url={photoUrl}
        name={item.name}
        placeholder={photoPlaceholder}
        fallback={null}
        itemId={item.itemId}
        itemType={item.type}
        cellarId={photoBottle.cellarId}
        cellarItemId={photoBottle.id}
        className={heroShape}
        hero
      />
    ) : (
      <ItemImage
        url={photoUrl}
        name={item.name}
        placeholder={photoPlaceholder}
        fallback={
          <LabelPlate
            type={item.type}
            plate={item.plate}
            styleFields={item.plateStyle}
            labelled
          />
        }
        className={heroShape}
        hero
      />
    );
  // The board's plate, the type's glyph over "Add photo": on your bottle,
  // and on the `none` page too (F-106), where the photo is the item's own
  // public picture. Only someone else's bottle draws the glyph alone (D19).
  const plate =
    photoBottle !== null || selected === null ? (
      <ItemImageWithCaptureClient
        url={null}
        name={item.name}
        fallback={
          <span className="flex size-full flex-col items-center justify-center gap-1.5 bg-raised">
            <TypeGlyph type={item.type} className="size-7 text-glyph" />
            <span className="t-micro text-act-ink">Add photo</span>
          </span>
        }
        itemId={item.itemId}
        itemType={item.type}
        cellarId={photoBottle?.cellarId ?? null}
        cellarItemId={photoBottle?.id ?? null}
        className="h-24 w-[72px] shrink-0 rounded-lg"
        // A list's "Add a photo" link (`?photo=1`, H5-164).
        startOpen={startPhoto}
      />
    ) : (
      // D19: someone else's bottle, no photo — the glyph, no words.
      <span
        data-slot="item-plate"
        className="flex h-24 w-[72px] shrink-0 items-center justify-center rounded-lg bg-raised"
      >
        <TypeGlyph type={item.type} className="size-7 text-glyph" />
      </span>
    );

  const checks = item.checks ?? [];
  // The desktop header's "‹ <cellar>" (DSA-86): the bottle's cellar, else
  // the one the page was opened from, else the one cellar your bottles of
  // it are in.
  const live = bottles.filter((bottle) => bottle.emptyAt === null);
  const heldIn = Array.from(new Set(live.map((bottle) => bottle.cellarName)));
  // The menu's add names that one cellar too ("Add another to <cellar>").
  const soleCellarId =
    new Set(live.map((bottle) => bottle.cellarId)).size === 1
      ? (live[0]?.cellarId ?? null)
      : null;
  const headerCellar =
    selected?.cellarName ??
    addableCellars.find((cellar) => cellar.id === cellarId)?.name ??
    (heldIn.length === 1 ? heldIn[0] : null) ??
    null;
  // The board's "Ridge Vineyards ›" under the title, from `md`.
  const makerRow = pane ? null : makerLink(producer);

  const Body = pane ? PaneBody : PageBody;

  // Your rank (O-2): after the bottle block (Cellars-Pour), or right under
  // the rating when the page was opened from a list (F-122).
  const rankLeads = fromListId != null && fromListId !== "";
  const addToList = (
    <AddToListButton
      itemId={item.itemId}
      itemType={item.type}
      itemName={item.name}
    />
  );
  const rank = (
    <ItemTierLists
      entries={tierLists}
      total={tierListsTotal}
      itemName={item.name}
      fromListId={fromListId}
      // F-201: the search pane's lead already offers Add to a list.
      add={lead ? undefined : addToList}
    />
  );

  // The verdict: "Your rating · Nov 5" and the figures to compare it with,
  // then your stars with the heart at their end (CEL-70) and your note.
  const verdict = (
    <div
      data-slot="item-verdict"
      // F-120 (FI2-10): the score beside your stars is the board's hero
      // numeral, 64/60 at the thin weight, not the kit's bold t-score.
      // R-479: its line is the stars' 44, so the heart is on it too, and the
      // stars are drawn 36 wide, 44 apart (the glyph fills 3/4 of its box).
      // R-537: the editor's stars and score stand exactly where these do. Its
      // stars are targets, so 44 apart at every width; under 390 the numeral
      // is its usual size, to stay beside them.
      className={cn(
        "-mt-2 flex flex-col gap-1.5 [&_[data-testid=your-rating]]:gap-2",
        "min-[390px]:[&_.t-score]:t-display [&_.t-score]:leading-11!",
        "[&_[data-slot=stars]]:-my-px [&_[data-slot=stars]]:-ml-1 [&_[data-slot=stars]>*]:-mr-0.5 [&_[data-slot=stars]>*]:size-11.5",
        "[&_[data-star]_[data-slot=star]]:size-11.5 [&_[data-star]_[data-slot=star]]:max-w-none [&_[role=radiogroup]]:-ml-1",
      )}
    >
      <TasteHeader
        itemId={item.itemId}
        itemType={item.type}
        cells={tasteCells({
          mine: item.myReview?.score ?? null,
          friends: item.friends,
          everyone: item.everyone,
        })}
        ratedAt={item.myReview?.ratedAt ?? null}
        wide={!pane}
      />
      {/* VD-2: the row holding the score keeps the heart's room, so at 320 the score
          wraps under the stars instead of running under the heart. */}
      <div className="relative [&_:has(>.t-score)]:flex-wrap [&_:has(>.t-score)]:gap-x-2 [&_:has(>.t-score)]:gap-y-0 [&_:has(>.t-score)]:pr-10">
        <AddReview
          itemId={item.itemId}
          type={item.type}
          name={item.name}
          myReview={item.myReview}
        />
        <div
          data-slot="item-heart"
          className="absolute top-0 right-0 flex h-11 items-center"
        >
          <LoveButton
            itemId={item.itemId}
            type={item.type}
            name={item.name}
            isFavorite={item.isFavorite}
          />
        </div>
      </div>
    </div>
  );

  // FRESH-12 (L14): one tap to save it for later, while you hold none of it.
  const wantToTry =
    held > 0 ? null : (
      <WantToTryButton
        target={{ kind: "ITEM", itemType: item.type, itemId: item.itemId }}
        saved={item.isWantToTry}
        name={item.name}
        variant="button"
      />
    );
  const visiting = selected !== null && !selected.isOwner;
  const bottleBlock = (
    <>
      {visiting && <VisitorBottle itemType={item.type} bottle={selected} />}
      {(shownBottles.length > 0 || selected === null || selected.isOwner) && (
        <YourBottles
          itemId={item.itemId}
          itemType={item.type}
          itemName={item.name}
          bottles={shownBottles}
          addableCellars={addableCellars}
          cellarId={selected?.cellarId ?? cellarId}
          total={bottlesTotal ?? null}
          selectedId={owned ? selected.id : null}
          hideCheckIn={lead}
          cellarsFirst={lead}
          paired={pane}
          freshness={item.freshness ?? null}
          visiting={visiting}
          wantToTry={visiting ? null : wantToTry}
        />
      )}
      {visiting && wantToTry !== null && (
        <div className="flex">{wantToTry}</div>
      )}
    </>
  );

  return (
    <ItemActionsProvider
      subject={{
        itemType: item.type,
        itemId: item.itemId,
        itemName: item.name,
      }}
      defaultBottle={
        logBottle === null
          ? null
          : { cellarId: logBottle.cellarId, cellarItemId: logBottle.id }
      }
    >
      <Body>
        <ItemTop
          pane={pane}
          parent={parent}
          bare={picture === null}
          cellarName={headerCellar ?? undefined}
          itemId={item.itemId}
          itemType={item.type}
          itemName={item.name}
          editHref={editHref}
          cellarId={selected?.cellarId ?? cellarId ?? soleCellarId}
          addableCellars={addableCellars}
          held={held}
          selected={
            selected === null
              ? null
              : {
                  id: selected.id,
                  cellarId: selected.cellarId,
                  isOwner: selected.isOwner,
                  openAt: selected.openAt,
                  emptyAt: selected.emptyAt,
                  percentageRemaining: selected.percentageRemaining,
                  location: selected.location ?? null,
                }
          }
          nextUp={nextUp}
          noun={blockNoun(item.type).one}
          myReview={item.myReview}
        />
        {!pane && <ItemPageKeys />}
        <Columns
          pane={pane}
          left={
            <>
              <ItemHero
                name={item.name}
                meta={heroMetaLine(
                  item.meta ?? item.subTitlePhrases,
                  producer?.name ?? null,
                )}
                picture={picture}
                plate={plate}
                description={item.description}
                bleed={!pane}
                pane={pane}
                after={
                  editHref !== null && checks.length > 0 ? (
                    <CheckCard
                      itemId={item.itemId}
                      type={item.type}
                      fields={checks}
                    />
                  ) : undefined
                }
              />
              {lead && <PaneLead addToList={addToList} />}
              {lead && bottleBlock}
              {verdict}
              {makerRow !== null && (
                <Link
                  href={makerRow.href}
                  data-slot="item-maker-link"
                  className="t-body -mt-4 hidden min-h-11 items-center gap-1 self-start text-ink md:inline-flex"
                >
                  {makerRow.name}
                  <ChevronRight aria-hidden className="size-4 text-ink-3" />
                </Link>
              )}
              {rankLeads && rank}

              {!lead && bottleBlock}
            </>
          }
          right={
            <>
              <Slot order="md:order-2">{!rankLeads && rank}</Slot>
              <Slot order="md:order-4">
                <ItemReviews
                  reviews={item.reviews}
                  itemId={item.itemId}
                  type={item.type}
                  endCursor={item.reviewsEndCursor}
                  hasNextPage={item.reviewsHasNextPage}
                  everyone={item.everyone}
                  friends={item.friends}
                  wide={!pane}
                />
              </Slot>
              <Slot order="md:order-3">
                {/* L38: C3's "Your log", where the board draws the dated history. */}
                <YourLog
                  subject={{
                    itemType: item.type,
                    itemId: item.itemId,
                    itemName: item.name,
                  }}
                  wide={!pane}
                />
              </Slot>
              <Slot order="md:order-5">
                <SeenAtSection item={item} />
              </Slot>
              <Slot order="md:order-1">
                {item.description != null && item.description.trim() !== "" && (
                  <p
                    data-slot="item-description-wide"
                    className="t-body hidden whitespace-pre-line text-ink-2 md:block"
                  >
                    {item.description.trim()}
                  </p>
                )}
                {/* Main's #963: the flavour profile, ahead of the facts. */}
                <FlavorSection item={item} />
                <ItemFacts
                  facts={item.facts}
                  flavorProfile={item.flavorProfile}
                  ingredients={item.ingredients}
                  maker={makerLink(producer)}
                  editHref={editHref}
                  wide={!pane}
                />
              </Slot>
              <Slot order="md:order-5">
                {(item.type === "TEA" || item.type === "COFFEE") && (
                  <BrewGuideSection item={item} />
                )}
                {/* X14: "Cocktails with this" — every type; nothing when none. */}
                <ItemCocktails itemId={item.itemId} type={item.type} />
                <ItemRecipes
                  recipeIngredients={cookingRecipes(recipes)}
                  title="Cook with this"
                  itemName={item.name}
                  // Only the food recipes are drawn, so `recipeIngredients`'
                  // totalCount (every recipe) is not this list's total.
                  total={null}
                />
              </Slot>
            </>
          }
        />
        {foot}
      </Body>
    </ItemActionsProvider>
  );
}
