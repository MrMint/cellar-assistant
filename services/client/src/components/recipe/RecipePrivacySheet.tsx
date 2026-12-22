"use client";

import { useEffect, useState } from "react";
import { useMutation } from "urql";
import { notify } from "@/components/app/notify";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { UpdateRecipeMutation } from "./editor/documents";
import {
  PRIVACY_COPY,
  RECIPE_PRIVACIES,
  type RecipePrivacy,
} from "./editor/recipe-draft";

/**
 * Who can see your recipe, changed where it is read (FRESH-17): the list
 * share sheet's control, written at once. A refused write puts it back.
 */
export function RecipePrivacySheet({
  open,
  onOpenChange,
  recipeId,
  privacy: saved,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipeId: string;
  privacy: RecipePrivacy;
  onChanged: () => void;
}) {
  const [privacy, setPrivacy] = useState(saved);
  useEffect(() => setPrivacy(saved), [saved]);
  const [, updateRecipe] = useMutation(UpdateRecipeMutation);

  const change = async (next: RecipePrivacy) => {
    if (next === privacy) return;
    const before = privacy;
    setPrivacy(next);
    const result = unwrapResult(
      (await updateRecipe({ recipeId, input: { privacy: next } })).data
        ?.updateRecipe,
      "Recipe",
    );
    if (!result.ok) {
      setPrivacy(before);
      feedback("refuse");
      notify("Couldn't change who can see it. Try again.", { tone: "error" });
      return;
    }
    onChanged();
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Who can see it"
      description={PRIVACY_COPY[privacy].line}
    >
      <div className="pb-4">
        <SegmentedControl<RecipePrivacy>
          aria-label="Who can see it"
          value={privacy}
          onValueChange={(next) => void change(next)}
          options={RECIPE_PRIVACIES.map((value) => ({
            value,
            label: PRIVACY_COPY[value].label,
          }))}
        />
      </div>
    </ResponsiveDialog>
  );
}
