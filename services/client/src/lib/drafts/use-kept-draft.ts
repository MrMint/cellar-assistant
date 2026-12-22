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

/** How many deliberate sign-outs this page has seen: each ends a seat. */
let signOuts = 0;

const alsoForgotten = new Set<() => void>();
/** For what a draft holds outside the store (a check-in's photo). */
export const onForgetKeptDrafts = (forget: () => void): void => {
  alsoForgotten.add(forget);
};

/** A deliberate sign-out: nothing typed is left on the phone, whoever typed. */
export const forgetKeptDrafts = (): void => {
  signOuts += 1;
  sweep([PREFIX, ...OLD_PREFIXES]);
  for (const forget of alsoForgotten) forget();
};

export const dropOldDrafts = (): void => sweep(OLD_PREFIXES);

/**
 * Whose drafts these are. A session that ends leaves the form theirs, so
 * what they type before they notice is kept for them too; only a deliberate
 * sign-out or somebody else signing in changes it, and `turn` with it: key a
 * form by `turn` to give the next person an untouched one.
 */
export function useDraftOwner(): { owner: string | null; turn: number } {
  const viewerId = useSession().session?.user?.id ?? null;
  const [seat, setSeat] = useState({ owner: viewerId, turn: 0, signOuts });
  if (seat.signOuts !== signOuts) {
    const left = { owner: viewerId, turn: seat.turn + 1, signOuts };
    setSeat(left);
    return left;
  }
  if (viewerId === null || viewerId === seat.owner) return seat;
  const next = {
    owner: viewerId,
    turn: seat.owner === null ? seat.turn : seat.turn + 1,
    signOuts,
  };
  setSeat(next);
  return next;
}

type TextField = HTMLInputElement | HTMLTextAreaElement;

/** A field's own value for the server's text: a textarea's has "\n" alone. */
const served = (field: TextField): string =>
  field.tagName === "TEXTAREA"
    ? field.defaultValue.replace(/\r\n?/g, "\n")
    : field.defaultValue;

/**
 * What each textarea holds that differs from the server's text, read before
 * React adopts it (R-275): adopting one that has text sets it back to that
 * text. The page is read as a form first renders, and typing between that and
 * its first effect is heard here.
 */
type Typed = { text: string; caret: readonly [number | null, number | null] };
const typedInArea = new WeakMap<Element, Typed>();
const asTyped = (field: TextField): Typed => ({
  text: field.value,
  caret: [field.selectionStart, field.selectionEnd],
});
let hearing = false;
const hearTextareas = (): void => {
  if (typeof document === "undefined") return;
  for (const area of document.querySelectorAll("textarea")) {
    if (area.value !== served(area)) typedInArea.set(area, asTyped(area));
  }
  if (hearing) return;
  hearing = true;
  document.addEventListener(
    "input",
    ({ target }) => {
      if (target instanceof HTMLTextAreaElement) {
        typedInArea.set(target, asTyped(target));
      }
    },
    true,
  );
};
const TEXT_FIELDS =
  "input:not([type=file], [type=checkbox], [type=radio]), textarea";

/** Puts `text` in a controlled field as typing does, so React hears it. */
const say = (field: TextField, text: string): void => {
  // The prototype's setter is the one React does not watch.
  Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(field),
    "value",
  )?.set?.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
};

/**
 * React puts a controlled field's old value back before it renders an event
 * sent from inside an effect, so a handler that reads the field late, or one
 * of two for the same row, loses its text. After the effects it renders each
 * event at once, as it does a key press.
 */
const afterEffects = (run: () => void): void => queueMicrotask(run);

/**
 * What was typed before the page was ready (H-102). A server-rendered field
 * takes keys at once, but React is not listening yet: the field shows the
 * text and the form's state still holds what the server sent. On mount, each
 * text field that no longer holds the server's value (`defaultValue`) says
 * so again, as the `input` event React missed. Call it after the form's own
 * state hooks. The ref it returns holds those fields and their text.
 *
 * The form must turn the browser's own refill off, or Back puts old text, and
 * one field's text in another, where this takes it for typing (R-39, R-41):
 * `autoComplete="off"` on the form, and on any field that names its own
 * (WebKit refills those even in a form that is off).
 */
export function useTypedEarly(
  form: RefObject<HTMLFormElement | null>,
): RefObject<Map<TextField, string>> {
  const early = useRef(new Map<TextField, string>());
  const looked = useRef(false);
  useState(hearTextareas);
  useEffect(() => {
    if (looked.current || form.current === null) return;
    looked.current = true;
    const typed: [TextField, string, Typed["caret"]][] = [];
    for (const field of form.current.querySelectorAll<TextField>(TEXT_FIELDS)) {
      const { text, caret } = typedInArea.get(field) ?? asTyped(field);
      if (text === served(field)) continue;
      early.current.set(field, text);
      typed.push([field, text, caret]);
    }
    afterEffects(() => {
      for (const [field, text, caret] of typed) {
        // React drops an `input` event whose value it has already seen, so it
        // sees the server's first.
        field.value = field.defaultValue;
        say(field, text);
        if (caret[0] !== null) field.setSelectionRange(...caret);
      }
    });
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
 * over a form still on the page: go back to an untouched form. `typed` is the
 * draft so far when the session answered after the form was in use: lay what
 * is not a text field over `kept` (`layOver`). `restored`
 * says the form opened on a draft; `forget` drops it once it is saved or
 * thrown away. `element` is the form, for what was typed into it before the
 * page was ready ({@link useTypedEarly}) or before the session answered: the
 * draft is restored, then those fields are laid over it. A field the restored
 * form no longer draws (a row keyed anew) is the draft's.
 */
export function useKeptDraft(
  form: string,
  draft: object | null,
  restore: (kept: unknown, typed: unknown) => boolean,
  element: RefObject<HTMLFormElement | null>,
): { restored: boolean; forget: () => void } {
  const { owner } = useDraftOwner();
  const early = useTypedEarly(element);
  const key = owner === null ? null : draftKey(owner, form);
  const text = draft === null ? null : JSON.stringify(draft);
  const [restored, setRestored] = useState(false);
  const latest = useRef({ key, text, restore });
  latest.current = { key, text, restore };
  /** The early text to lay over the draft once its render is on the page. */
  const [over, setOver] = useState<ReadonlyMap<TextField, string> | null>(null);
  const opened = useRef<{ owner: string; key: string } | null>(null);
  /** The text not to write: just restored to (`undefined`), or forgotten. */
  const skip = useRef<string | null | undefined>(null);

  // Until the session answers, whatever is typed joins the early text.
  useEffect(() => {
    const target = element.current;
    if (key !== null || target === null) return;
    const hear = ({ target: field }: Event) => {
      if ((field as Element).matches(TEXT_FIELDS)) {
        early.current.set(field as TextField, (field as TextField).value);
      }
    };
    target.addEventListener("input", hear);
    return () => target.removeEventListener("input", hear);
  }, [early, element, key]);

  useEffect(() => {
    if (key === null || owner === null) return;
    const before = opened.current;
    let typed: unknown = null;
    opened.current = { owner, key };
    if (before !== null && before.owner !== owner) {
      // Never what the last person typed.
      skip.current = latest.current.text;
      setRestored(false);
      latest.current.restore(null, null);
    } else if (latest.current.text !== null) {
      // A page shown again: it stands.
      if (before !== null) return;
      typed = JSON.parse(latest.current.text);
    }
    const kept = read(key);
    if (kept === null) return;
    const opens = latest.current.restore(kept, typed);
    if (before === null && early.current.size > 0) {
      setOver(new Map(early.current));
    }
    if (!opens) return;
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

  useEffect(() => {
    if (over === null) return;
    setOver(null);
    afterEffects(() => {
      for (const [field, typed] of over) {
        if (field.isConnected && field.value !== typed) say(field, typed);
      }
    });
  }, [over]);

  const forget = useCallback(() => {
    skip.current = latest.current.text;
    setRestored(false);
    // A save sent before the session answered ends after it.
    const now = key ?? latest.current.key;
    if (now !== null) write(now, null);
  }, [key]);

  return { restored, forget };
}
