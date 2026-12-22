"use client";

/**
 * One draft per form and person (L7): what is typed is kept as it is typed,
 * and the form opens on it again after a close, a Back, a reload, a resize
 * that remounts the form, or signing in again.
 *
 * It lives in this tab's `sessionStorage`, never the server. The key carries
 * the account's id, so whoever signs in next on the same phone never opens
 * it, and signing out on purpose forgets it (`forgetKeptDrafts`). Photos are
 * not kept: a blob URL does not outlive its page.
 */
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useSession } from "@/lib/api/auth-client";

/**
 * Every draft store's keys start with this and then the account's id, so one
 * sweep at sign-out finds them all: use {@link draftKey} for a new one.
 */
const PREFIX = "ca.draft:";

export const draftKey = (userId: string, form: string): string =>
  `${PREFIX}${userId}:${form}`;

/**
 * Keys from before. The lists' two name nobody, so nothing says whose they
 * are: they are removed and never opened.
 */
const OLD_PREFIXES = [
  "ca:new-list-draft",
  "ca:list-details-draft:",
  "ca.checkIn.draft:",
];

const storage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    // Storage can be refused (private mode, a sandboxed frame).
    return null;
  }
};

const read = (key: string): unknown => {
  try {
    return JSON.parse(storage()?.getItem(key) ?? "null");
  } catch {
    return null;
  }
};

const write = (key: string, text: string | null): void => {
  try {
    if (text === null) storage()?.removeItem(key);
    else storage()?.setItem(key, text);
  } catch {
    // A full or refused store: the draft lives as long as the form does.
  }
};

const sweep = (prefixes: readonly string[]): void => {
  try {
    const store = storage();
    if (store === null) return;
    const keys = Array.from({ length: store.length }, (_, i) => store.key(i));
    for (const key of keys) {
      if (key !== null && prefixes.some((prefix) => key.startsWith(prefix))) {
        store.removeItem(key);
      }
    }
  } catch {
    // Nothing to forget.
  }
};

/** A deliberate sign-out: nothing typed is left on the phone, whoever typed. */
export const forgetKeptDrafts = (): void => sweep([PREFIX, ...OLD_PREFIXES]);

export const dropOldDrafts = (): void => sweep(OLD_PREFIXES);

/**
 * Whose drafts these are. A session that ends leaves the form theirs, so
 * what they type before they notice is kept for them too; only somebody
 * else signing in changes it, and `turn` with it: key a form by `turn` to
 * give the next person an untouched one.
 */
export function useDraftOwner(): { owner: string | null; turn: number } {
  const viewerId = useSession().session?.user?.id ?? null;
  const [seat, setSeat] = useState({ owner: viewerId, turn: 0 });
  if (viewerId === null || viewerId === seat.owner) return seat;
  const next = {
    owner: viewerId,
    turn: seat.owner === null ? seat.turn : seat.turn + 1,
  };
  setSeat(next);
  return next;
}

/**
 * What was typed before the page was ready (H-102). A server-rendered field
 * takes keys at once, but React is not listening yet: the field shows the
 * text and the form's state still holds what the server sent. On mount, each
 * text field that no longer holds the server's value (`defaultValue`) says
 * so again, as the `input` event React missed. Call it after the form's own
 * state hooks. The ref it returns says whether anything was typed that early.
 */
export function useTypedEarly(
  form: RefObject<HTMLFormElement | null>,
): RefObject<boolean> {
  const early = useRef(false);
  const looked = useRef(false);
  useEffect(() => {
    if (looked.current || form.current === null) return;
    looked.current = true;
    for (const field of form.current.querySelectorAll<
      HTMLInputElement | HTMLTextAreaElement
    >("input:not([type=file], [type=checkbox], [type=radio]), textarea")) {
      const typed = field.value;
      if (typed === field.defaultValue) continue;
      early.current = true;
      const caret = [field.selectionStart, field.selectionEnd] as const;
      // React drops an `input` event whose value it has already seen, so it
      // sees the server's first; the prototype's setter is the one it does
      // not watch.
      field.value = field.defaultValue;
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(field),
        "value",
      )?.set?.call(field, typed);
      if (caret[0] !== null) field.setSelectionRange(...caret);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }, [form]);
  return early;
}

/**
 * Keeps `draft` under `form` for the signed-in person. `null` is a form with
 * nothing worth keeping, which forgets what was kept.
 *
 * `restore` gets what was kept, once, after mount (so the first render is the
 * server's). It is stored text: read it as unknown, and return false for
 * something this form can't open. It gets `null` when somebody else signs in
 * over a form still on the page: go back to an untouched form. `restored`
 * says the form opened on a draft; `forget` drops it once it is saved or
 * thrown away. `element` is the form, for what was typed into it before the
 * page was ready ({@link useTypedEarly}): that stands over an older draft.
 */
export function useKeptDraft(
  form: string,
  draft: object | null,
  restore: (kept: unknown) => boolean,
  element: RefObject<HTMLFormElement | null>,
): { restored: boolean; forget: () => void } {
  const { owner } = useDraftOwner();
  const early = useTypedEarly(element);
  const key = owner === null ? null : draftKey(owner, form);
  const text = draft === null ? null : JSON.stringify(draft);
  const [restored, setRestored] = useState(false);
  const latest = useRef({ text, restore });
  latest.current = { text, restore };
  const opened = useRef<{ owner: string; key: string } | null>(null);
  /** The text not to write: just restored to (`undefined`), or forgotten. */
  const skip = useRef<string | null | undefined>(null);

  useEffect(() => {
    if (key === null || owner === null) return;
    const before = opened.current;
    opened.current = { owner, key };
    if (before !== null && before.owner !== owner) {
      // Never what the last person typed.
      skip.current = latest.current.text;
      setRestored(false);
      latest.current.restore(null);
    } else if (latest.current.text !== null || early.current) {
      // Typed before the session answered, or a page shown again: it stands.
      return;
    }
    const kept = read(key);
    if (kept === null || !latest.current.restore(kept)) return;
    setRestored(true);
    skip.current = undefined;
  }, [early, key, owner]);

  useEffect(() => {
    if (key === null) return;
    const skipped = skip.current;
    skip.current = null;
    // Restored: this render's form is still the empty one.
    if (skipped === undefined) return;
    if (text !== null && text === skipped) {
      skip.current = text;
      return;
    }
    write(key, text);
    if (text === null) setRestored(false);
  }, [key, text]);

  const forget = useCallback(() => {
    skip.current = latest.current.text;
    setRestored(false);
    if (key !== null) write(key, null);
  }, [key]);

  return { restored, forget };
}
