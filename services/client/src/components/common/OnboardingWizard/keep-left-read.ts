import type { ResultOf, VariablesOf } from "gql.tada";
import type { OperationContext } from "urql";
import type { DiscardNeedsDetailsDraftMutation } from "@/components/drafts/queries";
import { unwrapResult } from "@/lib/api/result";
import type {
  KeepReadMutation,
  SaveDraftMutation,
  SettleAddMutation,
} from "./queries";

/** What `useMutation` of `Mutation` runs. */
type Run<Mutation> = (
  variables: VariablesOf<Mutation>,
  context?: Partial<OperationContext>,
) => Promise<{ data?: ResultOf<Mutation> | null }>;

/** LB36: the page's own writes, for a read it is left with. */
export type LeftReads = {
  readonly save: Run<typeof SaveDraftMutation>;
  readonly keep: Run<typeof KeepReadMutation>;
  readonly drop: Run<typeof DiscardNeedsDetailsDraftMutation>;
};

const OUTLIVES = { fetchOptions: { keepalive: true } } as const;

type Start = {
  readonly onboardingId: string;
  readonly input: VariablesOf<typeof KeepReadMutation>["start"];
};

/**
 * LB36: a read nobody answered, put on To finish. The server knows how it
 * ended: one that couldn't be read or asks something lists by itself, and one
 * whose bottle is in is no draft. Asked twice, it is the same draft.
 */
export const keepRead = async (
  { save }: Pick<LeftReads, "save">,
  onboardingId: string,
): Promise<void> => {
  const { data } = await save({ input: { onboardingId } }, OUTLIVES);
  if (!unwrapResult(data?.saveDraft, "ItemOnboarding").ok) {
    throw new Error("not kept");
  }
};

/**
 * Runs `go` once, when the page is hidden or closed: a phone that ends it
 * later says nothing more. At once when it is hidden already.
 */
export const whenPageGoes = (go: () => void): (() => void) => {
  if (typeof document === "undefined") return () => {};
  const stop = () => {
    document.removeEventListener("visibilitychange", hidden);
    window.removeEventListener("pagehide", gone);
  };
  const gone = () => {
    stop();
    go();
  };
  const hidden = () => {
    if (document.visibilityState === "hidden") gone();
  };
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", gone);
  hidden();
  return stop;
};

/**
 * `keepRead` for a page on its way out. A save sent in the middle of a read
 * would wait behind it and give up, so the same start goes first: it waits as
 * long as the read does, and reads nothing twice.
 */
const keepAsPageGoes = ({ keep }: LeftReads, { onboardingId, input }: Start) =>
  void keep({ onboardingId, start: input, save: { onboardingId } }, OUTLIVES);

/** The most a browser takes from breaking a request off to leaving. */
const LEAVING_MS = 2_000;

type SettleAdd = Run<typeof SettleAddMutation>;

/**
 * R-457: watches over one add of a draft's bottles, until the draft is
 * answered. `settled` says whether the page went meanwhile and the draft was
 * closed for it, so there is nothing left to answer.
 */
export const watchAdd = (
  settle: SettleAdd,
  onboardingId: string,
  add: VariablesOf<typeof SettleAddMutation>["add"],
): { settled: () => Promise<boolean>; end: (lost: boolean) => void } => {
  let sent: Promise<boolean> | undefined;
  const stop = whenPageGoes(() => {
    sent = settle({ add, save: { onboardingId } }, OUTLIVES).then(
      ({ data }) => {
        const saved = unwrapResult(data?.saveDraft, "ItemOnboarding");
        return saved.ok && saved.data.status === "MATCHED";
      },
      () => false,
    );
  });
  return {
    settled: async () => (await sent) ?? false,
    end: (lost) => {
      if (lost) setTimeout(stop, LEAVING_MS);
      else stop();
    },
  };
};

/**
 * Watches over one read. `end` says whether the page went meanwhile. A read
 * whose connection was `lost` is watched a little longer: a browser on its way
 * to another address breaks the request off before it says the page goes.
 */
export const watchRead = (
  reads: LeftReads,
  start: Start,
): { end: (lost: boolean) => boolean } => {
  let went = false;
  const stop = whenPageGoes(() => {
    went = true;
    keepAsPageGoes(reads, start);
  });
  return {
    end: (lost) => {
      if (lost) setTimeout(stop, LEAVING_MS);
      else stop();
      return went;
    },
  };
};

/** The read went on under another id, which is kept instead of this one. */
export const dropRead = ({ drop }: LeftReads, onboardingId: string): void =>
  void drop({ onboardingId });
