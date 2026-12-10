import { graphql } from "@/lib/api/graphql";

/**
 * Add-desktop `add-run`'s footer, "3 earlier to finish ›": what already waits
 * in To finish for the run's cellar (drafts, failed reads, menu matches).
 */
export const CaptureRunToFinishQuery = graphql(`
  query CaptureRunToFinish($cellarId: ID) {
    toFinishCount(cellarId: $cellarId)
  }
`);
