import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";

/**
 * K2 · "To finish" (MC-tofinish, RA-1): what blocks landing — the viewer's
 * saved drafts and un-retried failed reads, each with its `toFinishReason` —
 * and the writes that finish one. Every draft is owner-only on the server (§2.1): the list,
 * the count, `saveDraft` and `confirmItemOnboarding` all answer someone
 * else's onboarding as not found, so nothing here can reach another person's
 * bottle by naming its id.
 */

/** One saved draft, as its row and the finish-one sheet read it. */
export const NeedsDetailsDraftFragment = graphql(`
  fragment NeedsDetailsDraft on ItemOnboarding @_unmask {
    __typename
    id
    itemType
    status
    cellarId
    noCellar
    displayName
    displayMaker
    draftFields
    confirmedFields
    vintageAnswer
    imageId
    frontLabelImageId
    imageUrl
    updatedAt
    toFinishReason
    need
    kindUnknown
    matchCount
    readFailure
    confidence
    quantity
    photoTakenAt
    place {
      __typename
      id
      name
      displayName
      primaryCategory
    }
  }
`);

/**
 * A page of drafts (newest first) and the count across every kind. `needs`
 * narrows the page to a chip's; the count stays the whole. `first` is
 * at most 100 (the API's page cap); one page of one flat connection costs
 * 100 rows, well under the 10,000-row limit (`queries-cost.test.ts`).
 */
export const NeedsDetailsQuery = graphql(
  `
  query NeedsDetails(
    $cellarId: ID
    $needs: [DraftNeed!]
    $first: Int!
    $after: String
  ) {
    toFinishCount(cellarId: $cellarId)
    toFinish(
      cellarId: $cellarId
      needs: $needs
      first: $first
      after: $after
    ) {
      __typename
      ... on ToFinishConnection {
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            ...NeedsDetailsDraft
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [NeedsDetailsDraftFragment, ActorErrorFieldsFragment],
);

/**
 * L73 (FR-7): the viewer's scans with matches still to confirm, one row each
 * on To finish beside the drafts. Every cellar's view only: a scan is aimed
 * at no cellar. 50 scans is more than anyone leaves pending.
 */
export const ToFinishMenuMatchesQuery = graphql(
  `
  query ToFinishMenuMatches {
    toFinishMenuMatches(first: 50) {
      __typename
      ... on ToFinishMenuMatchConnection {
        edges {
          node {
            menuScanId
            placeName
            count
            latestAt
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** The cellar `?cellar=` names, for the subtitle ("12 bottles · Home"). */
export const NeedsDetailsCellarQuery = graphql(
  `
  query NeedsDetailsCellar($cellarId: ID!) {
    cellar(id: $cellarId) {
      __typename
      ... on Cellar {
        id
        name
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** One draft as the server has it now (R-101). */
export const NeedsDetailsDraftQuery = graphql(
  `
  query NeedsDetailsDraftNow($onboardingId: ID!) {
    itemOnboarding(id: $onboardingId) {
      __typename
      ... on ItemOnboarding {
        ...NeedsDetailsDraft
      }
      ...ActorErrorFields
    }
  }
`,
  [NeedsDetailsDraftFragment, ActorErrorFieldsFragment],
);

/** Keep what the person filled in; the draft stays listed until confirmed. */
export const SaveNeedsDetailsDraftMutation = graphql(
  `
  mutation SaveNeedsDetailsDraft($input: SaveDraftInput!) {
    saveDraft(input: $input) {
      __typename
      ... on ItemOnboarding {
        ...NeedsDetailsDraft
      }
      ...ActorErrorFields
    }
  }
`,
  [NeedsDetailsDraftFragment, ActorErrorFieldsFragment],
);

/**
 * File a finished draft as a bottle. `cellarId` is left out on purpose: the
 * draft's own cellar, which `saveDraft` authorised against its owner.
 */
export const ConfirmNeedsDetailsDraftMutation = graphql(
  `
  mutation ConfirmNeedsDetailsDraft(
    $onboardingId: ID!
    $input: ConfirmItemOnboardingInput!
  ) {
    confirmItemOnboarding(onboardingId: $onboardingId, input: $input) {
      __typename
      ... on ConfirmedItemOnboarding {
        onboardingId
        itemId
        itemType
        cellarItemId
        cellarItemIds
        alreadyFinished
        batchId
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * Delete a draft (F-65, H-133): the session becomes `DISCARDED`, which is
 * listed and counted nowhere. Undo is `reopenDraft`.
 */
export const DiscardNeedsDetailsDraftMutation = graphql(
  `
  mutation DiscardNeedsDetailsDraft($onboardingId: ID!) {
    discardDraft(onboardingId: $onboardingId) {
      __typename
      ... on ItemOnboarding {
        id
        status
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** A draft Undo left filed, so "See them" can name it and open its drink. */
export const StayedDraftQuery = graphql(
  `
  query StayedDraft($onboardingId: ID!) {
    itemOnboarding(id: $onboardingId) {
      __typename
      ... on ItemOnboarding {
        id
        itemType
        itemId
        displayName
        cellarId
        imageUrl
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);
