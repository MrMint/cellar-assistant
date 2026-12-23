import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import type { Client } from "urql";
import { chunk } from "@/components/capture/import/plan";
import {
  readUnsaved,
  type Unsaved,
} from "@/components/capture/which-one/unsaved";
import { readDraftNow } from "@/components/common/OnboardingWizard/draft-bottles";
import { findBottle } from "@/components/common/OnboardingWizard/finished-draft";
import { unwrapResult } from "@/lib/api/result";
import { draftOf, fieldsOf, typedOf } from "./needs";
import { NeedsDetailsDraftQuery } from "./queries";

/** Drafts looked at together. */
const AT_ONCE = 6;

const readOne = async (
  client: Client,
  onboardingId: string,
): Promise<Unsaved | null> => {
  const now = await readDraftNow(client, onboardingId);
  // One that made its own drink lost nothing, and needs no other read.
  if (now?.status !== "MATCHED") return null;
  const [bottle, { data }] = await Promise.all([
    findBottle(client, draftBottleId(onboardingId, now.reopenCount, 0)),
    client
      .query(
        NeedsDetailsDraftQuery,
        { onboardingId },
        { requestPolicy: "network-only" },
      )
      .toPromise(),
  ]);
  const found = unwrapResult(data?.itemOnboarding, "ItemOnboarding");
  if (bottle === null || !found.ok) return null;
  const draft = draftOf(found.data);
  return await readUnsaved(client, {
    onboardingId,
    item: bottle.item,
    typed: typedOf(draft, {
      save: {
        fields: fieldsOf(draft.draftFields),
        confirmedFields: draft.confirmedFields,
      },
    }),
  });
};

/**
 * R-463 (LB28): what each of these finished drafts did not get onto the drink
 * the catalog already had. One that couldn't be read says nothing.
 */
export const readUnsavedOfMany = async (
  client: Client,
  draftIds: readonly string[],
): Promise<(Unsaved | null)[]> => {
  const all: (Unsaved | null)[] = [];
  for (const some of chunk(draftIds, AT_ONCE)) {
    all.push(
      ...(await Promise.all(
        some.map((id) => readOne(client, id).catch(() => null)),
      )),
    );
  }
  return all;
};
