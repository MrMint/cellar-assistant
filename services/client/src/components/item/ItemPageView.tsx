import type { ReactNode } from "react";
import { LabelPlate } from "@/components/app/LabelPlate";
import { Page } from "@/components/app/Page";
import { TypeGlyph } from "@/components/app/TypeChip";
import { ItemCocktails } from "@/components/bar/ItemCocktails";
import { YourLog } from "@/components/drink-log/YourLog";
import { AddReview } from "@/components/review/AddReview";
import { WantToTryButton } from "@/components/want-to-try/WantToTryButton";
import type { ItemView } from "./adapter";
import { BrewGuideSection } from "./BrewGuideSection";
import { ChangeBrand } from "./ChangeBrand";
import { ItemActionsProvider } from "./ItemActions";
import { shownItemBrand } from "./ItemBrands";
import { type ItemCellar, ItemCellars } from "./ItemCellars";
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
  heroMetaLine,
  makerLink,
  tasteCells,
  type YourBottle,
} from "./item-page-model";
import { LoveButton } from "./LoveButton";
import { AddToListButton } from "./parts/AddToListButton";
import { ItemTop } from "./parts/ItemTop";
import { VisitorBottle } from "./parts/VisitorBottle";
import { SeenAtSection } from "./SeenAtSection";
import { TasteHeader } from "./TasteHeader";
import { YourBottles } from "./YourBottles";

/** The bottle a bottle URL names (`/cellars/<c>/<type>s/<bottleId>`). */
export type SelectedBottle = YourBottle & {
  /** Creator or co-owner of its cellar: may pour, log from, delete it. */
  isOwner: boolean;
  displayImage: { url: string; placeholder: string | null } | null;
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
  /** "Located in" — cellars you may see holding a bottle (G9). */
  cellars: ItemCellar[];
  /** Exact counts where the API stops a list at 100 rows (null: unknown). */
  cellarsTotal?: number | null;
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
};

function PageBody({ children }: { children: ReactNode }) {
  return <Page className="gap-6">{children}</Page>;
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
  cellars,
  cellarsTotal,
  tierLists,
  tierListsTotal,
  recipes,
  addableCellars,
  editHref,
  pane = false,
  foot = null,
  cellarId = null,
  fromListId,
}: ItemPageViewProps) {
  const producer = shownItemBrand(item.brands);
  const owned = selected?.isOwner;
  // A selected bottle of yours leads the list — a finished one too, so its
  // Put back is where its row is — and the others follow in the API's
  // order: still in the cellar, open first, then finished (H5-44).
  const shownBottles = owned
    ? [selected, ...bottles.filter((bottle) => bottle.id !== selected.id)]
    : bottles;
  const logBottle = defaultLogBottle(shownBottles, owned ? selected.id : null);
  // What you hold: the bottles still in a cellar, not the finished rows.
  const held = bottles.filter((bottle) => bottle.emptyAt === null).length;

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

  const heroShape =
    "h-[240px] rounded-none md:aspect-square md:h-auto md:rounded-lg";
  const picture =
    photoUrl === null ? null : photoBottle !== null ? (
      <ItemImageWithCaptureClient
        url={photoUrl}
        placeholder={photoPlaceholder}
        fallback={null}
        itemId={item.itemId}
        itemType={item.type}
        cellarId={photoBottle.cellarId}
        cellarItemId={photoBottle.id}
        className={heroShape}
      />
    ) : (
      <ItemImage
        url={photoUrl}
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
      />
    );
  const plate =
    photoBottle !== null ? (
      <ItemImageWithCaptureClient
        url={null}
        fallback={
          // The board's plate: the type's glyph over "Add photo".
          <span className="flex size-full flex-col items-center justify-center gap-1.5 bg-raised">
            <TypeGlyph type={item.type} className="size-7 text-glyph" />
            <span className="t-micro text-act-ink">Add photo</span>
          </span>
        }
        itemId={item.itemId}
        itemType={item.type}
        cellarId={photoBottle.cellarId}
        cellarItemId={photoBottle.id}
        className="h-24 w-[72px] shrink-0 rounded-lg"
      />
    ) : (
      // D19: no photo and not yours to photograph — the glyph, no words.
      <span
        data-slot="item-plate"
        className="flex h-24 w-[72px] shrink-0 items-center justify-center rounded-lg bg-raised"
      >
        <TypeGlyph type={item.type} className="size-7 text-glyph" />
      </span>
    );

  const checks = item.checks ?? [];
  // X08's Want to try, labelled (CEL-70), only while it means something:
  // saved, or nothing yet says you have tried it.
  const offerWantToTry =
    item.isWantToTry ||
    (held === 0 && item.myReview === null && selected === null);

  const Body = pane ? PaneBody : PageBody;

  // Your rank (O-2): after the bottle block (Cellars-Pour), or right under
  // the rating when the page was opened from a list (F-122).
  const rankLeads = fromListId != null && fromListId !== "";
  const rank = (
    <ItemTierLists
      entries={tierLists}
      total={tierListsTotal}
      itemName={item.name}
      fromListId={fromListId}
      add={
        <AddToListButton
          itemId={item.itemId}
          itemType={item.type}
          itemName={item.name}
        />
      }
    />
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
          cellarName={selected?.cellarName ?? undefined}
          itemId={item.itemId}
          itemType={item.type}
          itemName={item.name}
          editHref={editHref}
          cellarId={selected?.cellarId ?? cellarId}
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
                  createdAt: selected.createdAt ?? null,
                }
          }
          myReview={item.myReview}
        />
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
        {/* The verdict: "Your rating · Nov 5" and the figures to compare
            it with, then your stars with the heart at their end (CEL-70)
            and your note. */}
        <div
          data-slot="item-verdict"
          // F-120 (FI2-10): the score beside your stars is the board's hero
          // numeral, 64/60 at the thin weight, not the kit's bold t-score.
          className="-mt-2 flex flex-col gap-1.5 [&_.t-score]:font-extralight [&_.t-score]:text-[64px] [&_.t-score]:leading-[60px] [&_.t-score]:tracking-[-0.04em]"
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
          />
          <div className="relative">
            <AddReview
              itemId={item.itemId}
              type={item.type}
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
          {offerWantToTry && (
            <WantToTryButton
              target={{
                kind: "ITEM",
                itemType: item.type,
                itemId: item.itemId,
              }}
              saved={item.isWantToTry}
              name={item.name}
              variant="button"
              className="self-start"
            />
          )}
        </div>
        {rankLeads && rank}

        {selected !== null && !selected.isOwner && (
          <VisitorBottle itemType={item.type} bottle={selected} />
        )}
        {(shownBottles.length > 0 || selected === null || selected.isOwner) && (
          <YourBottles
            itemId={item.itemId}
            itemType={item.type}
            itemName={item.name}
            bottles={shownBottles}
            addableCellars={addableCellars}
            total={bottlesTotal ?? null}
            selectedId={owned ? selected.id : null}
          />
        )}
        {!rankLeads && rank}
        <ItemReviews
          reviews={item.reviews}
          itemId={item.itemId}
          type={item.type}
          endCursor={item.reviewsEndCursor}
          hasNextPage={item.reviewsHasNextPage}
          everyone={item.everyone}
        />
        {/* L38: C3's "Your log", where the board draws the dated history. */}
        <YourLog
          subject={{
            itemType: item.type,
            itemId: item.itemId,
            itemName: item.name,
          }}
        />
        <SeenAtSection item={item} />
        <ItemFacts
          facts={item.facts}
          flavorProfile={item.flavorProfile}
          ingredients={item.ingredients}
          maker={makerLink(producer)}
          editHref={editHref}
        />
        {editHref !== null && (
          // D8: the creator corrects the maker in one tap (the Maker row
          // above opens the maker's page).
          <ChangeBrand
            type={item.type}
            itemId={item.itemId}
            itemName={item.name}
            shown={producer}
            linkedBrandIds={item.brands.map((link) => link.brand.id)}
          />
        )}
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
        <ItemCellars cellars={cellars} total={cellarsTotal} />
        {foot}
      </Body>
    </ItemActionsProvider>
  );
}
