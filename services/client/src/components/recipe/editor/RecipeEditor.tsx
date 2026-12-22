"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useMutation } from "urql";
import { ActionBar } from "@/components/app/ActionBar";
import { AIDraftField } from "@/components/app/AIDraftField";
import { AppBar } from "@/components/app/AppBar";
import { ConfirmSheet } from "@/components/app/ConfirmSheet";
import { IconButton } from "@/components/app/IconButton";
import { Add, AI, Check, Close } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { Page } from "@/components/app/Page";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { useNavigate } from "@/components/app/useNavigate";
import { ApiError } from "@/components/cellar-api/ApiError";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  type ApiFailure,
  failureFromTransport,
  unwrapResult,
} from "@/lib/api/result";
import { useKeptDraft } from "@/lib/drafts/use-kept-draft";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import {
  CreateRecipeMutation,
  DeleteRecipeMutation,
  SetRecipeIngredientsMutation,
  SetRecipeInstructionsMutation,
  UpdateRecipeMutation,
} from "./documents";
import {
  blankForm,
  changedParts,
  confirmAllMatches,
  confirmMatch,
  createFields,
  type DraftIngredient,
  emptyIngredient,
  emptyStep,
  type FormProblem,
  formProblems,
  ingredientInputs,
  isDirty,
  type KeptRecipe,
  PRIVACY_COPY,
  pendingMatches,
  RECIPE_PRIVACIES,
  type RecipeForm,
  type RecipePrivacy,
  readKeptRecipe,
  recipeFields,
  rejectMatch,
  stepInputs,
  widenAfterCreate,
} from "./recipe-draft";
import { useFreshVisit } from "./useFreshVisit";

export type RecipeEditorProps =
  | { readonly mode: "new"; readonly initial: RecipeForm }
  | {
      readonly mode: "edit";
      readonly recipeId: string;
      readonly isDraft: boolean;
      readonly initial: RecipeForm;
    };

type SaveFailure = { readonly step: string; readonly failure: ApiFailure };

const TYPE_OPTIONS = [
  { value: "cocktail", label: "Drink" },
  { value: "food", label: "Food" },
] as const;

/**
 * The recipe editor (X15): New (Type), a draft the AI read off a photo or out
 * of pasted text, and editing your own recipe — one form.
 *
 * - **A draft's ingredient matches are proposals.** Each line the search
 *   matched to a catalog item carries the AI mark and two buttons, Keep and
 *   Not this. Save is never blocked by them (lead's ruling): it keeps its
 *   verb with an "n to check" chip beside it, and an unchecked match saves
 *   as the words, never the model's item (`ingredientInputs`). "Keep all" is
 *   one explicit tap for the lot (D6, D22).
 * - **Private first.** A new recipe starts Private; the control says who
 *   sees it in a sentence, and only Public has a share link.
 * - Saving is three writes in order — the recipe, its ingredients, its
 *   method — and a draft is published by the *last* one, so a save that
 *   fails half-way leaves a draft, never a half-written public recipe. A new
 *   recipe whose later write fails is taken back, so nothing is half saved.
 * - **An edit sends only what changed** (`changedParts`).
 */
export function RecipeEditor(props: RecipeEditorProps) {
  const { visit, finish } = useFreshVisit();
  return <EditorForm key={visit} {...props} onFinished={finish} />;
}

function EditorForm({
  onFinished,
  ...props
}: RecipeEditorProps & {
  /** The recipe was saved or deleted: the next visit starts over. */
  onFinished: () => void;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  /** The recipe as this form opened it, which a save is compared against. */
  const [opened, setOpened] = useState<RecipeForm>(props.initial);
  const [form, setForm] = useState<RecipeForm>(props.initial);
  const dirty = isDirty(opened, form);
  // A newer read of the recipe replaces a form nobody has typed in.
  const [seen, setSeen] = useState<RecipeForm>(props.initial);
  if (props.mode === "edit" && props.initial !== seen) {
    setSeen(props.initial);
    if (!dirty) {
      setOpened(props.initial);
      setForm(props.initial);
    }
  }
  // The page is hidden, not unmounted, when it is left: say so when typing
  // from an earlier visit is still here.
  const [returned, setReturned] = useState(false);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => setReturned(dirtyRef.current), []);
  // A reload or a full page left (L7): what was typed comes back too.
  const formRef = useRef<HTMLFormElement>(null);
  const { restored, forget } = useKeptDraft(
    `recipe:${props.mode === "edit" ? props.recipeId : "new"}`,
    dirty ? ({ opened, form } satisfies KeptRecipe) : null,
    (kept, typed) => {
      const recipe = readKeptRecipe(kept, typed as KeptRecipe | null);
      const fresh = props.mode === "new" ? blankForm() : props.initial;
      setOpened(recipe?.opened ?? fresh);
      setForm(recipe?.form ?? fresh);
      return recipe !== null;
    },
    formRef,
  );
  const [recipeId, setRecipeId] = useState<string | null>(
    props.mode === "edit" ? props.recipeId : null,
  );
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailure, setDeleteFailure] = useState<ApiFailure | null>(null);

  const [, createRecipe] = useMutation(CreateRecipeMutation);
  const [, updateRecipe] = useMutation(UpdateRecipeMutation);
  const [, setIngredients] = useMutation(SetRecipeIngredientsMutation);
  const [, setInstructions] = useMutation(SetRecipeInstructionsMutation);
  const [, deleteRecipe] = useMutation(DeleteRecipeMutation);

  const nameId = useId();
  const notesId = useId();
  const isDraft = props.mode === "edit" && props.isDraft;
  const problems = formProblems(form);
  const pending = pendingMatches(form);
  const shownProblems = attempted ? problems : [];
  const nameProblem = shownProblems.find((p) => p.field === "name");
  const rowProblems = (key: string) =>
    shownProblems.filter((p) => p.field !== "name" && p.key === key);

  const updateLine = (
    key: string,
    next: (line: DraftIngredient) => DraftIngredient,
  ) =>
    setForm((current) => ({
      ...current,
      ingredients: current.ingredients.map((line) =>
        line.key === key ? next(line) : line,
      ),
    }));

  const title =
    props.mode === "new"
      ? "New recipe"
      : isDraft
        ? "Review draft"
        : "Edit recipe";

  // A second submit (a double tap, Return in a field) while one is in
  // flight would create a second recipe: `createRecipe` mints its own id.
  const inFlight = useRef(false);
  const save = async () => {
    if (problems.length > 0) {
      // Drawn now, so the first box with a problem can take the focus.
      flushSync(() => setAttempted(true));
      const first = formRef.current?.querySelector<HTMLElement>(
        '[aria-invalid="true"]',
      );
      first?.focus({ preventScroll: true });
      first?.scrollIntoView({ block: "center" });
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setFailure(null);
    try {
      let id = recipeId;
      const fields = recipeFields(form);
      // A draft's lists are always written: an unchecked match is stored as
      // the AI's item and saves as the words. A new recipe has nothing yet.
      const changed =
        props.mode === "edit" && !isDraft ? changedParts(opened, form) : null;
      // A new recipe whose ingredients or method were refused is deleted, so
      // leaving here never leaves half of it. If that fails too, the id stays
      // and a retry writes to the same recipe.
      const takeBack = async (recipe: string) => {
        if (props.mode !== "new") return;
        const gone = unwrapResult(
          (await deleteRecipe({ recipeId: recipe })).data?.deleteRecipe,
          "DeletedRecipe",
        );
        if (gone.ok) setRecipeId(null);
      };
      // A new recipe is written Private and shared last (`createFields`), so
      // a later write that fails never leaves a half-written shared recipe —
      // on a retry too, since the row this editor created is still Private
      // until the final write lands.
      const shareLast = props.mode === "new" && widenAfterCreate(form);
      if (id === null) {
        const created = unwrapResult(
          (await createRecipe({ input: createFields(form) })).data
            ?.createRecipe,
          "Recipe",
        );
        if (!created.ok) {
          setFailure({ step: "save the recipe", failure: created.error });
          return;
        }
        id = created.data.id;
        // A retry after a later step fails edits this recipe, never a second.
        setRecipeId(id);
      } else if (
        !isDraft &&
        (changed === null || Object.keys(changed.fields).length > 0)
      ) {
        const updated = unwrapResult(
          (
            await updateRecipe({
              recipeId: id,
              input: changed === null ? createFields(form) : changed.fields,
            })
          ).data?.updateRecipe,
          "Recipe",
        );
        if (!updated.ok) {
          setFailure({ step: "save the recipe", failure: updated.error });
          return;
        }
      }

      if (changed?.ingredients !== false) {
        const lines = unwrapResult(
          (
            await setIngredients({
              recipeId: id,
              ingredients: ingredientInputs(form),
            })
          ).data?.setRecipeIngredients,
          "RecipeIngredientsPayload",
        );
        if (!lines.ok) {
          setFailure({ step: "save the ingredients", failure: lines.error });
          await takeBack(id);
          return;
        }
      }
      if (changed?.steps !== false) {
        const steps = unwrapResult(
          (
            await setInstructions({
              recipeId: id,
              instructions: stepInputs(form),
            })
          ).data?.setRecipeInstructions,
          "RecipeInstructionsPayload",
        );
        if (!steps.ok) {
          setFailure({ step: "save the method", failure: steps.error });
          await takeBack(id);
          return;
        }
      }

      if (isDraft || shareLast) {
        // Last: publishing a draft, or sharing a new recipe, is what makes it
        // more than its author's.
        const published = unwrapResult(
          (
            await updateRecipe({
              recipeId: id,
              input: isDraft
                ? { ...fields, isDraft: false }
                : { privacy: form.privacy },
            })
          ).data?.updateRecipe,
          "Recipe",
        );
        if (!published.ok) {
          setFailure({ step: "save the recipe", failure: published.error });
          return;
        }
      }

      notify(
        form.privacy === "PRIVATE" ? "Saved. Only you can see it." : "Saved.",
        { tone: "success" },
      );
      forget();
      onFinished();
      navigate.replace(`/recipes/${id}`);
      router.refresh();
    } catch (thrown) {
      console.error("Saving the recipe failed:", thrown);
      setFailure({
        step: "save",
        failure: failureFromTransport({
          message: "That didn’t go through. Try again in a moment.",
        }),
      });
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const remove = async () => {
    if (recipeId === null) return;
    setDeleting(true);
    setDeleteFailure(null);
    const result = unwrapResult(
      (await deleteRecipe({ recipeId })).data?.deleteRecipe,
      "DeletedRecipe",
    );
    setDeleting(false);
    if (!result.ok) {
      setDeleteFailure(result.error);
      return;
    }
    // R-249: close first (now, not at the next render), then leave once the
    // sheet is off the history, or Back from Recipes opens the deleted recipe.
    flushSync(() => setConfirmingDelete(false));
    forget();
    onFinished();
    notify(isDraft ? "Draft discarded." : "Recipe deleted.");
    afterHistorySettles(() => {
      navigate.replace("/recipes");
      router.refresh();
    });
  };

  return (
    <Page withActionBar>
      <AppBar
        title={title}
        parent={recipeId === null ? "/recipes" : `/recipes/${recipeId}`}
        overflow={
          props.mode === "edit"
            ? [
                {
                  label: isDraft ? "Discard draft" : "Delete recipe",
                  onSelect: () => setConfirmingDelete(true),
                  destructive: true,
                },
              ]
            : undefined
        }
      />

      {isDraft && (
        <AIDraftField source="suggested" drafted>
          <p className="pr-24 t-cap text-ink-2">
            The AI read this. Check it over, then save. Nothing is shared until
            you do.
          </p>
        </AIDraftField>
      )}

      {(returned || restored) && dirty && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-md border border-edge bg-card py-2 pr-2 pl-4"
        >
          <p className="t-cap m-0 min-w-0 flex-1 text-ink-2">
            {props.mode === "new"
              ? "This is the recipe you started earlier."
              : "These are changes you haven't saved."}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const fresh = props.mode === "new" ? blankForm() : props.initial;
              if (props.mode === "new") setRecipeId(null);
              setOpened(fresh);
              setForm(fresh);
              setAttempted(false);
              setFailure(null);
            }}
          >
            Start over
          </Button>
        </div>
      )}

      <form
        ref={formRef}
        autoComplete="off"
        className="flex flex-col gap-6"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field data-invalid={nameProblem !== undefined || undefined}>
          <FieldLabel htmlFor={nameId}>Name</FieldLabel>
          <Input
            id={nameId}
            value={form.name}
            autoComplete="off"
            enterKeyHint="next"
            placeholder="Recipe name"
            aria-invalid={nameProblem !== undefined || undefined}
            aria-describedby={
              nameProblem === undefined ? undefined : `${nameId}-problem`
            }
            onChange={(event) =>
              setForm((current) => ({ ...current, name: event.target.value }))
            }
          />
          {nameProblem !== undefined && (
            <Problem id={`${nameId}-problem`}>{nameProblem.message}</Problem>
          )}
        </Field>

        <div className="flex flex-col gap-2">
          <p className="t-cap m-0 px-1 text-ink-2">What it makes</p>
          <SegmentedControl
            aria-label="What it makes"
            value={form.type}
            onValueChange={(type) =>
              setForm((current) => ({ ...current, type }))
            }
            options={TYPE_OPTIONS}
          />
        </div>

        <section
          className="flex flex-col gap-3"
          aria-labelledby={`${nameId}-ingredients`}
        >
          <div className="flex items-end justify-between gap-2 px-1">
            <h2 id={`${nameId}-ingredients`} className="t-head">
              Ingredients
            </h2>
            {pending > 1 && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => setForm(confirmAllMatches)}
              >
                <Check aria-hidden />
                Keep all {pending}
              </Button>
            )}
          </div>
          <ul className="flex flex-col gap-3">
            {form.ingredients.map((line, index) => (
              <IngredientRow
                key={line.key}
                line={line}
                position={index + 1}
                problems={rowProblems(line.key)}
                onChange={(next) => updateLine(line.key, () => next)}
                onRemove={() =>
                  setForm((current) => ({
                    ...current,
                    ingredients:
                      current.ingredients.length === 1
                        ? [emptyIngredient()]
                        : current.ingredients.filter(
                            (row) => row.key !== line.key,
                          ),
                  }))
                }
              />
            ))}
          </ul>
          <Button
            type="button"
            variant="ghost"
            className="self-start"
            onClick={() =>
              setForm((current) => ({
                ...current,
                ingredients: [...current.ingredients, emptyIngredient()],
              }))
            }
          >
            <Add aria-hidden />
            Add ingredient
          </Button>
        </section>

        <section
          className="flex flex-col gap-3"
          aria-labelledby={`${nameId}-method`}
        >
          <h2 id={`${nameId}-method`} className="px-1 t-head">
            Method
          </h2>
          <ol className="flex flex-col gap-3">
            {form.steps.map((step, index) => {
              const problem = rowProblems(step.key)[0];
              return (
                <li key={step.key} className="flex items-start gap-2">
                  <span
                    aria-hidden
                    className="tabular mt-2.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-raised t-micro text-ink"
                  >
                    {index + 1}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <Textarea
                      aria-label={`Step ${index + 1}`}
                      aria-invalid={problem !== undefined || undefined}
                      aria-describedby={
                        problem === undefined
                          ? undefined
                          : `${step.key}-problem`
                      }
                      value={step.text}
                      rows={2}
                      className="min-h-11"
                      placeholder={
                        index === 0 ? "Stir with ice, then strain." : ""
                      }
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          steps: current.steps.map((row) =>
                            row.key === step.key
                              ? { ...row, text: event.target.value }
                              : row,
                          ),
                        }))
                      }
                    />
                    {problem !== undefined && (
                      <Problem id={`${step.key}-problem`}>
                        {problem.message}
                      </Problem>
                    )}
                  </div>
                  <IconButton
                    type="button"
                    variant="ghost"
                    aria-label={`Remove step ${index + 1}`}
                    onClick={() => {
                      feedback("tick");
                      setForm((current) => ({
                        ...current,
                        steps:
                          current.steps.length === 1
                            ? [emptyStep()]
                            : current.steps.filter(
                                (row) => row.key !== step.key,
                              ),
                      }));
                    }}
                  >
                    <Close aria-hidden />
                  </IconButton>
                </li>
              );
            })}
          </ol>
          <Button
            type="button"
            variant="ghost"
            className="self-start"
            onClick={() =>
              setForm((current) => ({
                ...current,
                steps: [...current.steps, emptyStep()],
              }))
            }
          >
            <Add aria-hidden />
            Add step
          </Button>
        </section>

        <Field>
          <FieldLabel htmlFor={notesId}>Notes</FieldLabel>
          <Textarea
            id={notesId}
            value={form.description}
            rows={2}
            placeholder="Where it's from, how you like it"
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                description: event.target.value,
              }))
            }
          />
        </Field>

        <Field>
          <FieldLabel id={`${nameId}-privacy`}>Who sees it</FieldLabel>
          <SegmentedControl<RecipePrivacy>
            aria-label="Who sees it"
            value={form.privacy}
            onValueChange={(privacy) =>
              setForm((current) => ({ ...current, privacy }))
            }
            options={RECIPE_PRIVACIES.map((value) => ({
              value,
              label: PRIVACY_COPY[value].label,
            }))}
          />
          <FieldDescription>{PRIVACY_COPY[form.privacy].line}</FieldDescription>
        </Field>

        <ActionBar className="flex-wrap">
          {/* In the bar, so it is on screen wherever the page is scrolled. */}
          {failure !== null && (
            <div className="w-full shrink-0">
              <ApiError
                title={`Couldn't ${failure.step}`}
                error={failure.failure}
              />
            </div>
          )}
          <Button
            type="submit"
            disabled={saving}
            aria-busy={saving || undefined}
          >
            {saving && <Spinner aria-hidden />}
            {isDraft
              ? "Save recipe"
              : props.mode === "new"
                ? "Save recipe"
                : "Save changes"}
          </Button>
          {/* Lead's ruling: unchecked AI matches never block Save; the
              button keeps its verb and this says how many are left. */}
          {pending > 0 && (
            <span
              data-slot="to-check"
              className="t-cap inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-ai/15 px-3 text-ai"
            >
              <AI aria-hidden className="size-3.5" />
              {pending} to check
            </span>
          )}
        </ActionBar>
      </form>

      <ConfirmSheet
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={isDraft ? "Discard this draft?" : "Delete this recipe?"}
        description={
          isDraft
            ? "What the AI read is thrown away."
            : "Its reviews, votes and favorites go with it."
        }
        confirmLabel={isDraft ? "Discard" : "Delete"}
        cancelLabel="Keep it"
        pending={deleting}
        onConfirm={() => void remove()}
      >
        {deleteFailure !== null && (
          <ApiError title="Couldn't delete" error={deleteFailure} />
        )}
      </ConfirmSheet>
    </Page>
  );
}

/** What is wrong with one box, under it. */
function Problem({ id, children }: { id: string; children: ReactNode }) {
  return (
    <FieldError id={id} className="t-cap text-danger">
      {children}
    </FieldError>
  );
}

/**
 * One ingredient: the amount, then what it is. A line the search matched to
 * a catalog item shows the item, and while it is the AI's suggestion it
 * wears the AI mark with Keep / Not this. A kept match can still be unlinked.
 */
function IngredientRow({
  line,
  position,
  problems,
  onChange,
  onRemove,
}: {
  line: DraftIngredient;
  position: number;
  problems: readonly FormProblem[];
  onChange: (next: DraftIngredient) => void;
  onRemove: () => void;
}) {
  const label = line.name.trim() === "" ? `ingredient ${position}` : line.name;
  const suggested = line.match?.state === "suggested";
  const invalid = (part: "name" | "amount") =>
    problems.some((p) => p.field === "ingredient" && p.part === part)
      ? { "aria-invalid": true, "aria-describedby": `${line.key}-problem` }
      : {};
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-edge bg-card p-3">
      <div className="flex items-center gap-2">
        <Input
          aria-label={`Amount of ${label}`}
          {...invalid("amount")}
          value={line.amount}
          placeholder="1 oz"
          className="w-24 shrink-0"
          onChange={(event) =>
            onChange({ ...line, amount: event.target.value })
          }
        />
        {line.match === null ? (
          <Input
            aria-label={`Ingredient ${position}`}
            {...invalid("name")}
            value={line.name}
            placeholder="Gin"
            className="min-w-0 flex-1"
            onChange={(event) =>
              onChange({ ...line, name: event.target.value })
            }
          />
        ) : (
          <p className="min-w-0 flex-1 truncate px-1 t-body">
            {line.match.label}
          </p>
        )}
        <IconButton
          type="button"
          variant="ghost"
          aria-label={`Remove ${label}`}
          onClick={() => {
            feedback("tick");
            onRemove();
          }}
        >
          <Close aria-hidden />
        </IconButton>
      </div>
      {problems.length > 0 && (
        <Problem id={`${line.key}-problem`}>
          {problems.map((p) => p.message).join(" ")}
        </Problem>
      )}
      {line.match !== null && (
        <AIDraftField source="suggested" drafted={suggested}>
          <div
            className={cn(
              "flex flex-wrap items-center gap-2",
              suggested && "pr-24",
            )}
          >
            <p className="min-w-0 flex-1 t-cap text-ink-3">
              {suggested ? (
                <>
                  <AI aria-hidden className="mr-1 inline size-3.5 text-ai" />
                  Matched to a bottle in the catalog
                </>
              ) : (
                "Linked to this bottle"
              )}
            </p>
          </div>
          <div className="mt-1 flex gap-2">
            {suggested && (
              <Button
                type="button"
                variant="secondary"
                aria-label={`Keep ${line.match.label}`}
                onClick={() => onChange(confirmMatch(line))}
              >
                <Check aria-hidden />
                Keep
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              aria-label={
                suggested
                  ? `Not ${line.match.label}`
                  : `Unlink ${line.match.label}`
              }
              onClick={() => onChange(rejectMatch(line))}
            >
              <Close aria-hidden />
              {suggested ? "Not this" : "Unlink"}
            </Button>
          </div>
        </AIDraftField>
      )}
    </li>
  );
}
