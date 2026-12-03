/**
 * Per-request timing: `Server-Timing` on every GraphQL response, one
 * `graphql.request` event (operation, wall time, actor calls), and a
 * `traceparent` on every actor call so Tempo shows the request as one trace.
 *
 * No OTel SDK: a W3C trace context is three hex fields, and the sidecar
 * (Dapr `tracing.samplingRate`) already exports the spans it makes.
 *
 * The counter is request-scoped (L1): it lives in an `AsyncLocalStorage`
 * store entered in `onRequest`, which `invokeActor` (`dapr.ts`) reads, and in
 * a request-keyed `WeakMap` the response hook reads. `enterWith` carries into
 * the resolvers under Bun as well as Node; `request-timing.test.ts` holds
 * that, concurrent requests included.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { getOperationAST } from "graphql";
import type { Plugin } from "graphql-yoga";
import { config } from "./config.ts";
import { reportGraphqlRequest } from "./events.ts";
import { requestIdFor } from "./request-id.ts";

type Timing = {
  readonly traceId: string;
  readonly sampled: boolean;
  readonly start: number;
  parseMs: number;
  validateMs: number;
  executeMs: number;
  actorCalls: number;
  actorMs: number;
  /** Set once Yoga has the params; `undefined` for a request that had none. */
  operationName?: unknown;
  operationType?: string;
};

const store = new AsyncLocalStorage<Timing>();
const byRequest = new WeakMap<Request, Timing>();
const TRACEPARENT = /^00-([0-9a-f]{32})-[0-9a-f]{16}-([0-9a-f]{2})$/;

/** `traceparent` for the current request's next actor call; `{}` outside one. */
export const traceHeaders = (): Record<string, string> => {
  const t = store.getStore();
  if (!t) return {};
  const span = randomBytes(8).toString("hex");
  return { traceparent: `00-${t.traceId}-${span}-${t.sampled ? "01" : "00"}` };
};

/**
 * Call before an actor fetch; the returned function stops the clock. Outside
 * a request (a boot probe, a test) it counts nothing.
 */
export const startActorTiming = (): (() => void) => {
  const t = store.getStore();
  if (!t) return () => {};
  const at = performance.now();
  t.actorCalls += 1;
  return () => {
    t.actorMs += performance.now() - at;
  };
};

const ms = (value: number): string => value.toFixed(1);

/** The `Server-Timing` value for a finished request. */
export const serverTimingHeader = (t: Timing, totalMs: number): string =>
  [
    `parse;dur=${ms(t.parseMs)}`,
    `validate;dur=${ms(t.validateMs)}`,
    `execute;dur=${ms(t.executeMs)}`,
    `actors;dur=${ms(t.actorMs)};desc="${t.actorCalls} calls"`,
    `total;dur=${ms(totalMs)}`,
  ].join(", ");

const addTo = (key: "parseMs" | "validateMs") => (): (() => void) => {
  const t = store.getStore();
  const at = performance.now();
  return () => {
    if (t) t[key] += performance.now() - at;
  };
};

export const useRequestTiming = (
  sample: number = config.apiTraceSample,
): Plugin => ({
  onRequest({ request }) {
    // Continue the caller's trace (Vercel/Next may send one); else start one.
    const m = TRACEPARENT.exec(request.headers.get("traceparent") ?? "");
    const timing: Timing = {
      traceId: m?.[1] ?? randomBytes(16).toString("hex"),
      sampled: m ? m[2] === "01" : Math.random() < sample,
      start: performance.now(),
      parseMs: 0,
      validateMs: 0,
      executeMs: 0,
      actorCalls: 0,
      actorMs: 0,
    };
    // Yoga runs the rest of the request inside this store.
    store.enterWith(timing);
    byRequest.set(request, timing);
  },
  onParams({ params, request }) {
    const t = byRequest.get(request);
    if (t) t.operationName = params.operationName ?? null;
  },
  onParse: addTo("parseMs"),
  onValidate: addTo("validateMs"),
  onExecute({ args }) {
    const t = store.getStore();
    const at = performance.now();
    if (t) {
      const operation = getOperationAST(
        args.document,
        args.operationName ?? undefined,
      );
      t.operationName = operation?.name?.value ?? t.operationName;
      t.operationType = operation?.operation;
    }
    return {
      onExecuteDone() {
        if (t) t.executeMs += performance.now() - at;
      },
    };
  },
  onResponse({ request, response }) {
    const t = byRequest.get(request);
    if (!t) return;
    byRequest.delete(request);
    // A GraphiQL page or a CORS preflight carries no params: no header and no
    // event, so the event count is the GraphQL request count.
    if (t.operationName === undefined) return;
    const total = performance.now() - t.start;
    response.headers.set("Server-Timing", serverTimingHeader(t, total));
    reportGraphqlRequest({
      requestId: requestIdFor(request),
      operationName: t.operationName,
      operationType: t.operationType ?? "unknown",
      status: response.status,
      totalMs: total,
      actorCalls: t.actorCalls,
      actorMs: t.actorMs,
      traceId: t.traceId,
      sampled: t.sampled,
    });
  },
});
