import {
  type AnyVariables,
  type Client,
  createRequest,
  type OperationResult,
  type TypedDocumentNode,
} from "urql";

/** An answer that takes longer than this is no answer. */
export const READ_WITHIN_MS = 4000;

let reads = 0;

/**
 * A read made before a bottle is filed. It always asks the server, and one
 * that hangs is let go after {@link READ_WITHIN_MS}, as an answer with no data.
 *
 * Each has a key of its own. With the page's key it would share the page's own
 * `useQuery`: that keeps a hung read alive after this lets go, and a failed one
 * takes the look-alikes off the page. The keys urql makes are never negative.
 */
export const readSoon = <Data, Variables extends AnyVariables>(
  client: Client,
  document: TypedDocumentNode<Data, Variables>,
  variables: Variables,
): Promise<Partial<OperationResult<Data, Variables>>> => {
  reads += 1;
  const answer = client.executeQuery<Data, Variables>(
    { ...createRequest(document, variables), key: -reads },
    { requestPolicy: "network-only" },
  );
  return new Promise((resolve) => {
    const late = setTimeout(() => {
      asked.unsubscribe();
      resolve({});
    }, READ_WITHIN_MS);
    const asked = answer.subscribe((result) => {
      if (result.stale || result.hasNext) return;
      clearTimeout(late);
      resolve(result);
      // Its own key, so nothing else ends it.
      queueMicrotask(() => asked.unsubscribe());
    });
  });
};

/** `client`, whose every read is a {@link readSoon}: for the draft's helpers. */
export const readsSoon = (client: Client): Client =>
  Object.create(client, {
    query: {
      value: (
        document: TypedDocumentNode<unknown, AnyVariables>,
        variables: AnyVariables,
      ) => ({ toPromise: () => readSoon(client, document, variables) }),
    },
  }) as Client;
