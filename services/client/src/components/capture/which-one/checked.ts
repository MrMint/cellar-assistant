/**
 * F-9 (FR-2, CC-4): whether the duplicate check answered for this read. Only
 * then is a look-alike's `confidence` the check's probability that it is the
 * same item, and only then may Which one say `Sure` or `Likely`. With no
 * decider, no front-label photo, or a degraded call, it is name closeness:
 * no claim.
 */
import { useQuery } from "urql";
import { graphql } from "@/lib/api/graphql";

export const DuplicateCheckedQuery = graphql(`
  query WhichOneChecked($onboardingId: ID!) {
    itemOnboarding(id: $onboardingId) {
      __typename
      ... on ItemOnboarding {
        id
        duplicateChecked
      }
    }
  }
`);

/** `true` only once the server says the check ran on this read. */
export const useDuplicateChecked = (
  onboardingId: string,
  open: boolean,
): boolean => {
  const [{ data }] = useQuery({
    query: DuplicateCheckedQuery,
    variables: { onboardingId },
    pause: !open,
  });
  const onboarding = data?.itemOnboarding;
  return (
    onboarding?.__typename === "ItemOnboarding" &&
    onboarding.duplicateChecked === true
  );
};
