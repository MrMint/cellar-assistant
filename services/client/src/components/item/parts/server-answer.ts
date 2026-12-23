"use client";

import { useEffect, useRef, useState } from "react";
import {
  type AnyVariables,
  type DocumentInput,
  type OperationResult,
  useClient,
} from "urql";

/**
 * The server's first answer to this showing of a query, or null until it
 * comes: for a part that must not act on, or open on, an older one.
 *
 * Heard from the read itself, not from a drawn `result.stale`: another read's
 * answer can turn this one stale again before React draws it, and graphcache
 * may then send nothing more, which left the part waiting for good. Beside a
 * `useQuery` for the same read it shares that request, so nothing is asked
 * twice: call it after, with the same query, variables, pause and policy.
 *
 * `showing` names what is waited for: a new one waits for a new answer.
 */
export function useServerAnswer<Data, Variables extends AnyVariables>(
  query: DocumentInput<Data, Variables>,
  variables: Variables,
  {
    showing,
    pause = false,
    requestPolicy,
  }: {
    showing: string;
    pause?: boolean;
    requestPolicy: "cache-and-network" | "network-only";
  },
): OperationResult<Data, Variables> | null {
  type Heard = { showing: string; answer: OperationResult<Data, Variables> };
  const client = useClient();
  const latest = useRef({ query, variables });
  latest.current = { query, variables };
  const [heard, setHeard] = useState<Heard | null>(null);
  if (heard !== null && heard.showing !== showing) setHeard(null);
  useEffect(() => {
    if (pause) return;
    const { query, variables } = latest.current;
    const read = client
      .query(query, variables, { requestPolicy })
      .subscribe((answer) => {
        if (answer.stale) return;
        setHeard((was) =>
          was?.showing === showing ? was : { showing, answer },
        );
      });
    return () => read.unsubscribe();
  }, [client, showing, pause, requestPolicy]);
  return heard?.showing === showing ? heard.answer : null;
}
