"use client";

import { useCallback } from "react";
import {
  type AnyVariables,
  type OperationContext,
  type OperationResult,
  type TypedDocumentNode,
  useMutation,
} from "urql";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";

/**
 * V1-10, V2-4: `useMutation` for a write that puts a draft on To finish or
 * takes one off it. "N to finish" on Home and on the cellar's page are read
 * by the server, so once the write is through, the pages are read again. A
 * write that failed changed nothing, and reads nothing.
 */
export function useDraftWrite<Data, Variables extends AnyVariables>(
  mutation: TypedDocumentNode<Data, Variables>,
): (
  variables: Variables,
  context?: Partial<OperationContext>,
) => Promise<OperationResult<Data, Variables>> {
  const [, run] = useMutation<Data, Variables>(mutation);
  const refresh = useBackgroundRefresh();
  return useCallback(
    async (variables, context) => {
      const result = await run(variables, context);
      if (result.error === undefined) refresh();
      return result;
    },
    [run, refresh],
  );
}
