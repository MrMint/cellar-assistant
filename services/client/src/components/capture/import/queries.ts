import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";

/**
 * MC-import: each row's verdict against the catalogue. The client sends at
 * most 100 rows a call, so one page of `first: 100` reads every answer.
 */
export const ImportMatchesQuery = graphql(
  `
  query ImportMatches($cellarId: ID!, $rows: [ImportRowInput!]!) {
    importMatches(cellarId: $cellarId, rows: $rows) {
      __typename
      ... on ImportMatches {
        totalCount
        matches(first: 100) {
          edges {
            node {
              rowIndex
              status
              inCellar
              draftWaiting
              candidates(first: 3) {
                edges {
                  node {
                    itemId
                    name
                    itemType
                    vintage
                    maker
                    score
                  }
                }
              }
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * MC-import's write: matched rows become bottles, the rest drafts (source
 * `import`). Idempotent on (importId, rowIndex); at most 100 rows a call
 * here, so one page of `rows` names every row's bottle.
 */
export const ImportCellarItemsMutation = graphql(
  `
  mutation ImportCellarItems($input: ImportCellarItemsInput!) {
    importCellarItems(input: $input) {
      __typename
      ... on ImportCellarItemsPayload {
        added
        toFinish
        rows(first: 100) {
          edges {
            node {
              rowIndex
              cellarItemId
              cellarItemIds
              draftId
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * CAPTURE-15: Undo for an add of several bottles. Leaves any opened or
 * logged since, and says which.
 */
export const TakeBackCellarItemsMutation = graphql(
  `
  mutation TakeBackCellarItems($cellarId: ID!, $cellarItemIds: [ID!]!) {
    takeBackCellarItems(cellarId: $cellarId, cellarItemIds: $cellarItemIds) {
      __typename
      ... on TakenBackCellarItems {
        removedIds
        keptIds
        missingIds
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * VF-3: Undo for the drafts an import made. Leaves any changed or finished
 * since, and says which.
 */
export const TakeBackImportDraftsMutation = graphql(
  `
  mutation TakeBackImportDrafts($draftIds: [ID!]!) {
    takeBackImportDrafts(draftIds: $draftIds) {
      __typename
      ... on TakenBackImportDrafts {
        removedIds
        keptIds
        missingIds
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);
