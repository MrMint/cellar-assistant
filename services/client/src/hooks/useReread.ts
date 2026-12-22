"use client";

import { useCallback, useRef } from "react";
import {
  type AnyVariables,
  type Client,
  createRequest,
  type DocumentInput,
  type Operation,
  useClient,
} from "urql";

/**
 * Every operation the client lets through, until the returned function is
 * called. A wonka source, read by hand (`wonka` is urql's own dependency, not
 * ours): it starts with a talkback (`1` closes it), then pushes.
 */
const watchOperations = (
  client: Client,
  see: (operation: Operation) => void,
): (() => void) => {
  let close: (() => void) | undefined;
  client.operations$((signal) => {
    if (signal === 0) return;
    if (signal.tag === 0) close = () => signal[0](1);
    else see(signal[0]);
  });
  return () => close?.();
};

/**
 * Read a `useQuery` again after a write: one call, one request.
 *
 * Not urql's `reexecute` (H-12). That starts its request inside a state
 * updater, which React replays on every render while a transition is pending,
 * so a write beside a page refresh sent thousands of requests. This asks the
 * client directly, outside React state; the answer reaches the `useQuery` with
 * the same document and variables as any other result for it does.
 *
 * One write often tells the page and its pane in the same breath; calls made
 * together share one request, as `reexecute`'s batched state updates did.
 *
 * VE-3: it asks whatever became of the last request. After a read failed, a
 * second `useQuery` for it that mounts beside the first asks cache-first;
 * graphcache drops that request, and the client waits for its answer for good
 * and ignores every later request for the same query. When this one was
 * ignored it is re-executed twice: the second finds the first still queued,
 * which ends that wait, and one request is sent.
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
  const asked = useRef<Promise<Data | undefined> | null>(null);
  return useCallback(() => {
    asked.current ??= Promise.resolve().then(async () => {
      asked.current = null;
      const { query, variables } = latest.current;
      const again = client.createRequestOperation(
        "query",
        createRequest(query, variables),
        { requestPolicy: "network-only" },
      );
      let sent = false;
      const unwatch = watchOperations(client, (operation) => {
        if (operation.key === again.key && operation.kind === "query")
          sent = true;
      });
      const answer = client
        .query(query, variables, { requestPolicy: "network-only" })
        .toPromise();
      unwatch();
      if (!sent) {
        client.reexecuteOperation(again);
        client.reexecuteOperation(again);
      }
      const result = await answer;
      return result.error === undefined ? result.data : undefined;
    });
    return asked.current;
  }, [client]);
}
