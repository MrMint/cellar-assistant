"use client";

import { type ReactNode, useState } from "react";
import { useClient } from "urql";
import { ChevronLeft } from "@/components/app/icons";
import { canGoBack } from "@/components/app/nav-history";
import { notify } from "@/components/app/notify";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { useNavigate } from "@/components/app/useNavigate";
import { Button } from "@/components/ui/button";
import { landedHref } from "../batch/landing";
import type { AddableCellar } from "../CellarPicker";
import { importSender } from "./api";
import { type Plan, runImport, targetCellarOf } from "./plan";
import { SheetImport } from "./SheetImport";
import { TypeTable } from "./TypeTable";

export type ImportMode = "type" | "import";

/** `?mode=type` is the table; anything else is the spreadsheet import. */
export const importModeOf = (mode: string | undefined): ImportMode =>
  mode === "type" ? "type" : "import";

/** What the footer's commit does, and what it says. */
export type Commit = {
  plan: Plan;
  /** Rows not yet answered by the catalogue: commit waits. */
  waiting: boolean;
  /** Why commit is off, when it is ("Pick a kind for row 6"). */
  why: string | null;
};

const newImportId = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

/** "Add 5 to Home Cellar"; with nothing to add, the drafts' own words. */
export const commitWords = (plan: Plan, cellarName: string): string =>
  plan.adds > 0 || plan.drafts === 0
    ? `Add ${plan.adds} to ${cellarName}`
    : `Send ${plan.drafts} to To finish`;

/**
 * J-44 · Add-desktop `type-table` and `import-map`: the 880 dialog Add's
 * "Type it" and "Import a spreadsheet" open (`/add/import?mode=`). One
 * cellar per file (Q-30), the carried one by default, else the home cellar
 * (FR-27), and only ever one the viewer may add to. A finished import goes
 * to that cellar's shelf with `?landed=` (MC-landed).
 */
export function ImportScreen({
  mode,
  cellars,
  carriedCellarId,
}: {
  mode: ImportMode;
  cellars: readonly AddableCellar[];
  carriedCellarId: string | undefined;
}) {
  const navigate = useNavigate();
  const client = useClient();
  const [cellarId, setCellarId] = useState<string | null>(() =>
    targetCellarOf(cellars, carriedCellarId),
  );
  const [importId, setImportId] = useState(newImportId);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const cellar = cellars.find((c) => c.id === cellarId);
  const title = mode === "type" ? "Type it" : "Import a spreadsheet";

  const leave = () => {
    if (canGoBack()) navigate.back();
    else
      navigate.replace(cellar === undefined ? "/" : landedHref(cellar.id, []));
  };

  const commit = async (plan: Plan) => {
    if (busy || cellar === undefined || plan.rows.length === 0) return;
    setBusy(true);
    setFailed(null);
    const outcome = await runImport({
      cellarId: cellar.id,
      importId,
      rows: plan.rows,
      send: importSender(client),
    });
    setBusy(false);
    if (!outcome.ok) {
      setFailed(outcome.message);
      return;
    }
    const drafts = plan.drafts;
    notify(
      outcome.added > 0
        ? `Added ${outcome.added} to ${cellar.name}`
        : `${drafts} in To finish`,
      drafts > 0 && outcome.added > 0
        ? {
            description: `${drafts} kept in To finish`,
            actionLabel: "View",
            undo: () => navigate.push("/to-finish"),
          }
        : {},
    );
    navigate.replace(landedHref(cellar.id, outcome.cellarItemIds));
  };

  const footer = (commitState: Commit, lead: ReactNode) => (
    <footer className="flex min-h-18 items-center gap-3 border-hair border-t px-6 pt-3 pb-5">
      {lead}
      <span className="grow" />
      {failed !== null && (
        <span role="alert" className="t-cap text-ink">
          {failed}
        </span>
      )}
      <Button
        aria-disabled={
          busy ||
          cellar === undefined ||
          commitState.waiting ||
          commitState.why !== null ||
          commitState.plan.rows.length === 0
        }
        aria-describedby={
          commitState.why === null ? undefined : "import-commit-why"
        }
        onClick={() => {
          if (commitState.waiting || commitState.why !== null) return;
          void commit(commitState.plan);
        }}
      >
        {busy ? "Adding…" : commitWords(commitState.plan, cellar?.name ?? "")}
      </Button>
      {commitState.why !== null && (
        <span id="import-commit-why" className="sr-only">
          {commitState.why}
        </span>
      )}
    </footer>
  );

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open) leave();
      }}
      title={title}
      hideTitle
      className="gap-0 p-0 sm:max-w-[880px]"
    >
      <div data-slot="import-screen" className="flex max-h-[844px] flex-col">
        <header className="flex min-h-18 items-center gap-1 pt-4 pr-14 pb-2 pl-3">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back to Add"
            onClick={leave}
          >
            <ChevronLeft aria-hidden className="size-6" />
          </Button>
          <h2 className="t-title line-clamp-1 text-ink">{title}</h2>
        </header>
        {mode === "type" ? (
          <TypeTable cellarId={cellar?.id ?? null} renderFooter={footer} />
        ) : (
          <SheetImport
            cellars={cellars}
            cellarId={cellar?.id ?? null}
            onCellarChange={setCellarId}
            onNewFile={() => {
              setImportId(newImportId());
              setFailed(null);
            }}
            renderFooter={footer}
          />
        )}
      </div>
    </ResponsiveDialog>
  );
}
