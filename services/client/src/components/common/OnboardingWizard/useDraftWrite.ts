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
import { signedOutOf } from "@/lib/api/result";

/**
 * V1-10, V2-4: `useMutation` for a write that puts a draft on To finish or
 * takes one off it. "N to finish" on Home and on the cellar's page are read
 * by the server, so once the write is through, the pages are read again. A
 * write that failed changed nothing, and reads nothing.
 *
 * VH-13: nor does one refused because the session ended. Reading the pages
 * again then moved the person to a plain `/sign-in`, away from the form and
 * the toast that says so, with no way back.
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
      if (result.error === undefined && !signedOutOf(result.data)) refresh();
      return result;
    },
    [run, refresh],
  );
}
