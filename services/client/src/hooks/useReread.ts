"use client";

import { useCallback, useRef } from "react";
import { type AnyVariables, type DocumentInput, useClient } from "urql";

/**
 * Read a `useQuery` again after a write: one call, one request.
 *
 * Not urql's `reexecute` (H-12). That starts its request inside a state
 * updater, which React replays on every render while a transition is pending,
 * so a write beside a page refresh sent thousands of requests. This asks the
 * client directly, outside React state; the answer reaches the `useQuery` with
 * the same document and variables as any other result for it does.
 *
 * The function is stable and reads the latest render's variables. It resolves
 * to the answer's data, or undefined when the read failed.
 */
export function useReread<Data, Variables extends AnyVariables>(
  query: DocumentInput<Data, Variables>,
  variables: Variables,
): () => Promise<Data | undefined> {
  const client = useClient();
  const latest = useRef({ query, variables });
  latest.current = { query, variables };
  return useCallback(async () => {
    const result = await client
      .query(latest.current.query, latest.current.variables, {
        requestPolicy: "network-only",
      })
      .toPromise();
    return result.error === undefined ? result.data : undefined;
  }, [client]);
}
