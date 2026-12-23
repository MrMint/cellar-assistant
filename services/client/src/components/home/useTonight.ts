"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Client, useClient } from "urql";
import { notify } from "@/components/app/notify";
import { useWhereCellars, useWherePick } from "@/components/capture/where";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import {
  clearTonightSkips,
  DrinkTonightQuery,
  type SkipResult,
  skipTonight,
  unskipTonight,
} from "@/lib/api/tonight";
import { now } from "@/lib/clock";
import { browserTimeZone } from "@/lib/time-zone/client";
import {
  settled,
  swapped,
  type TonightAnswer,
  type TonightBottle,
  type TonightScope,
  threePicks,
  tonightAnswer,
  tonightScope,
} from "./drink-tonight";

type Tonight = {
  readonly picks: readonly TonightBottle[];
  /** Everything that fits, once this browser has read it. */
  readonly pool: readonly TonightBottle[] | null;
  readonly skipped: number;
  /** The cellar the picks are for; null for all of yours. */
  readonly cellarId: string | null;
  /** The last "Not tonight", while its line and Undo stand. */
  readonly was: ({ readonly bottle: TonightBottle } & Shown) | null;
};

/** The three up, and what they were picked from. */
type Shown = Pick<Tonight, "picks" | "pool" | "cellarId">;

/** Back to `was`: its picks, and its cellar's list if that has been left. */
const back = (held: Tonight, was: Shown): Tonight => ({
  ...held,
  picks: was.picks,
  pool: held.cellarId === was.cellarId ? held.pool : was.pool,
  cellarId: was.cellarId,
});

const served = ({ bottles, skipped }: TonightAnswer): Tonight => ({
  picks: bottles.slice(0, 3),
  pool: null,
  skipped,
  cellarId: null,
  was: null,
});

/** What fits here and now, by this browser's zone; null when nothing answered. */
export const askTonight = async (
  client: Client,
  cellarId: string | null,
): Promise<TonightAnswer | null> => {
  const timeZone = browserTimeZone() ?? "UTC";
  const { data } = await client.query(
    DrinkTonightQuery,
    { timeZone, cellarId },
    { requestPolicy: "network-only" },
  );
  return tonightAnswer(data, now(), timeZone);
};

/**
 * Drink tonight's state, for the row on Home and the sheet over it. The
 * server reads every cellar of yours; a cellar picked in "Where are you?"
 * lives in this browser, so its picks are read here and take the row's place
 * (T2). `first` is the server's three.
 */
export function useTonight(first: TonightAnswer) {
  const client = useClient();
  const pick = useWherePick();
  // A bar is no cellar: only a cellar picked narrows this (T6).
  const cellarId = pick?.kind === "cellar" ? pick.id : null;
  const cellars = useWhereCellars();
  const refresh = useBackgroundRefresh();

  const [tonight, setTonight] = useState(() => served(first));
  const [open, setOpenState] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The picked cellar ran out in the sheet: the others are being read. */
  const [widening, setWidening] = useState(false);
  /** The picked cellar the last read was for, answered or not. */
  const [readFor, setReadFor] = useState<string | null>(null);
  const openNow = useRef(false);
  /** Put away here: a read sent before the write must not bring one back. */
  const gone = useRef(new Set<string>());
  const reads = useRef(0);
  /** The read a skip started, and that skip's drink. */
  const widened = useRef<{ readonly read: number; readonly itemId: string }>(
    null,
  );
  const wrote = useRef(false);
  /** One write at a time, in the order tapped: Undo never passes its skip. */
  const writes = useRef<Promise<unknown>>(Promise.resolve());

  const fits = useCallback(
    (pool: readonly TonightBottle[]) =>
      pool.filter((bottle) => !gone.current.has(bottle.itemId)),
    [],
  );

  /**
   * What fits, asked once every write sent is answered. A write's answer drops
   * the picks from the cache, and one that is out with them (R-403): so a read
   * a write overtook is sent again.
   */
  const ask = useCallback(
    async (id: string | null, mine: number): Promise<TonightAnswer | null> => {
      for (;;) {
        const before = writes.current;
        await before;
        if (mine !== reads.current) return null;
        const answer = await askTonight(client, id).catch(() => null);
        if (writes.current === before) return answer;
      }
    },
    [client],
  );

  /** Reads again; whether it answered. Nothing it can't answer changes. */
  const read = useCallback(
    async (id: string | null, fresh = false): Promise<boolean> => {
      reads.current += 1;
      const mine = reads.current;
      let from = id;
      let answer = await ask(id, mine);
      // Nothing left at that cellar, put away or not: every cellar's picks
      // stand (T2). Skips are counted over them all, so they say nothing of it.
      if (id !== null && answer !== null && fits(answer.bottles).length === 0) {
        from = null;
        answer = await ask(null, mine);
      }
      if (mine !== reads.current) return true;
      setReadFor(id);
      if (answer === null) return false;
      const { bottles: pool, skipped } = answer;
      setTonight((held) => ({
        picks:
          fresh || held.cellarId !== from
            ? threePicks(fits(pool))
            : settled(fits(pool), held.picks),
        pool,
        skipped: Math.max(skipped, gone.current.size),
        cellarId: from,
        was: fresh ? null : held.was,
      }));
      return true;
    },
    [ask, fits],
  );

  // The server's answer is new (Home came back, or was refreshed): it stands,
  // but never under an open sheet.
  const last = useRef(first);
  useEffect(() => {
    if (last.current === first || openNow.current) return;
    last.current = first;
    gone.current = new Set();
    reads.current += 1;
    setTonight(served(first));
    setReadFor(null);
  }, [first]);

  useEffect(() => {
    if (openNow.current) return;
    if (cellarId !== null && readFor !== cellarId) void read(cellarId);
    if (cellarId === null && readFor !== null) {
      reads.current += 1;
      setReadFor(null);
      setTonight(served(last.current));
    }
  }, [cellarId, readFor, read]);

  const write = (run: () => Promise<SkipResult>): Promise<boolean> => {
    const sent = writes.current
      .then(run)
      .then(({ ok }) => ok)
      .catch(() => false);
    writes.current = sent;
    void sent.then((ok) => {
      if (ok) wrote.current = true;
    });
    return sent;
  };

  const setOpen = useCallback(
    (next: boolean) => {
      if (openNow.current === next) return;
      openNow.current = next;
      setOpenState(next);
      if (next) {
        void read(cellarId);
        return;
      }
      setTonight((held) => (held.was === null ? held : { ...held, was: null }));
      // The server's Home still holds what was put away.
      void writes.current.then(() => {
        if (!wrote.current) return;
        wrote.current = false;
        refresh();
      });
    },
    [cellarId, read, refresh],
  );

  // A tap in the sheet goes to a page, and Home is kept hidden behind it: it
  // comes back with the sheet closed.
  const close = useRef(setOpen);
  close.current = setOpen;
  useEffect(() => () => close.current(false), []);

  /** The last at the picked cellar is put away: there may be some elsewhere. */
  const widen = (from: string, itemId: string) => {
    setWidening(true);
    const answered = read(from);
    const mine = { read: reads.current, itemId };
    widened.current = mine;
    void answered.finally(() => {
      if (widened.current === mine) setWidening(false);
    });
  };

  /** That drink is back up, so what its skip asked for never lands (R-371). */
  const unwiden = (itemId: string) => {
    if (widened.current?.itemId !== itemId) return;
    if (widened.current.read === reads.current) reads.current += 1;
    widened.current = null;
    setWidening(false);
  };

  const itemOf = ({ itemId, type }: TonightBottle) => ({ id: itemId, type });

  const skip = (bottle: TonightBottle) => {
    const slot = tonight.picks.findIndex((up) => up.itemId === bottle.itemId);
    if (slot === -1) return;
    gone.current.add(bottle.itemId);
    const { picks: before, pool, cellarId: from } = tonight;
    const picks = swapped(fits(pool ?? before), before, slot);
    setTonight({
      ...tonight,
      picks,
      skipped: tonight.skipped + 1,
      was: { bottle, picks: before, pool, cellarId: from },
    });
    const sent = write(() =>
      skipTonight(client, itemOf(bottle), browserTimeZone() ?? "UTC"),
    );
    // After the skip is sent, so its read waits for the answer.
    if (picks.length === 0 && from !== null) widen(from, bottle.itemId);
    void sent.then((ok) => {
      if (ok) return;
      gone.current.delete(bottle.itemId);
      unwiden(bottle.itemId);
      setTonight((held) => ({
        ...(held.was?.bottle.itemId === bottle.itemId
          ? { ...back(held, held.was), was: null }
          : held),
        skipped: Math.max(0, held.skipped - 1),
      }));
      notify(`Couldn't skip ${bottle.name}. Try again.`, { tone: "error" });
    });
  };

  const undo = () => {
    const { was } = tonight;
    if (was === null) return;
    const { bottle } = was;
    gone.current.delete(bottle.itemId);
    unwiden(bottle.itemId);
    setTonight({
      ...back(tonight, was),
      skipped: Math.max(0, tonight.skipped - 1),
      was: null,
    });
    void write(() => unskipTonight(client, itemOf(bottle))).then((ok) => {
      if (ok) return;
      gone.current.add(bottle.itemId);
      setTonight((held) => ({
        ...back(held, tonight),
        skipped: held.skipped + 1,
        was: held.was ?? was,
      }));
      if (tonight.picks.length === 0 && tonight.cellarId !== null) {
        widen(tonight.cellarId, bottle.itemId);
      }
      notify(`Couldn't bring back ${bottle.name}. Try again.`, {
        tone: "error",
      });
    });
  };

  const showAgain = async () => {
    setBusy(true);
    const put = gone.current;
    const cleared = await write(() => clearTonightSkips(client));
    if (cleared) gone.current = new Set();
    const shown = cleared && (await read(cellarId, true));
    if (!shown) {
      if (!cleared) gone.current = put;
      notify("Couldn't show them again. Try again.", { tone: "error" });
    }
    setBusy(false);
  };

  // R-496: with nothing left anywhere, it is the picked cellar that is named.
  const scopeId = tonight.picks.length === 0 ? cellarId : tonight.cellarId;
  const scope: TonightScope = useMemo(
    () => tonightScope(cellars, scopeId),
    [cellars, scopeId],
  );

  return {
    picks: tonight.picks,
    skipped: tonight.skipped,
    /** The line under the title says a drink was put away, with Undo. */
    undoable: tonight.was !== null,
    scope,
    open,
    setOpen,
    /** The picked cellar's own picks, or the others', are on their way. */
    waiting: widening || (cellarId !== null && readFor !== cellarId),
    busy,
    skip,
    undo,
    showAgain,
  };
}
