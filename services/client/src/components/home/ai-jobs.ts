/**
 * The viewer's AI work (`me.aiJobs`, X10) as the job tray, the "Waiting on
 * you" inbox and the finish toasts say it.
 *
 * One table of words per kind and status, so the three surfaces never
 * disagree, and failures worded by N07's mapper (`lib/ai/outcome.ts`) from
 * the typed `failureCode` / `failureReason` / `retryAt` — the API sends no
 * message to show, by design.
 *
 * Pure — `ai-jobs.test.ts`.
 */
import { itemTypeLabel } from "@/components/cellar-api/itemTypes";
import { type AiOutcome, aiOutcome } from "@/lib/ai/outcome";
import type { ResultOf } from "@/lib/api/graphql";
import type { AiJobFieldsFragment } from "./queries";

export type AiJob = ResultOf<typeof AiJobFieldsFragment>;
export type AiJobStatus = AiJob["status"];

/** What a person would call the thing being read. */
const subjectOf = (job: AiJob): string => {
  switch (job.kind) {
    case "LABEL_READ":
      return job.itemType === null
        ? "label"
        : `${itemTypeLabel(job.itemType).toLowerCase()} label`;
    case "MENU_SCAN":
      return job.placeName === null ? "menu" : `menu at ${job.placeName}`;
    case "RECIPE_PHOTO":
      return job.recipeName ?? "recipe photo";
    case "TIER_LIST_INSIGHTS":
      return job.tierListName ?? "your list";
  }
};

/** Where the job's result (or its retry) lives, or null when nowhere yet. */
export const aiJobHref = (job: AiJob): string | null => {
  switch (job.kind) {
    case "LABEL_READ": {
      const query = new URLSearchParams({ draft: job.subjectId });
      if (job.itemType !== null) query.set("type", job.itemType);
      return `/add?${query.toString()}`;
    }
    case "MENU_SCAN":
      return `/map/scans/${job.subjectId}`;
    case "RECIPE_PHOTO":
      if (job.status === "READY") {
        // X15: what the reader wrote is a private draft, reviewed in its
        // editor before it is a recipe.
        return job.recipeId === null
          ? "/recipes"
          : `/recipes/${job.recipeId}/edit`;
      }
      // The reader has no page of its own per job; a failure is retried
      // from New recipe › Photo (X15).
      return job.status === "FAILED" ? "/recipes/new?from=photo" : null;
    case "TIER_LIST_INSIGHTS":
      return `/tier-lists/${job.subjectId}`;
  }
};

/** N07's wording for a failed job. */
export const aiJobOutcome = (
  job: AiJob,
  options: { now?: Date } = {},
): AiOutcome => {
  const outcome = aiOutcome(
    {
      code: job.failureCode,
      reason: job.failureReason,
      retryAt: job.retryAt,
    },
    options,
  );
  // W-22: insights are background work nobody asked for, and a list too new
  // (or too thin) to read is not an error. Only a limit keeps its own words;
  // everything else is a calm line, never red, never "Try again" — the next
  // change to the list asks again by itself (tierListInsightsStatus).
  if (
    job.kind === "TIER_LIST_INSIGHTS" &&
    outcome.kind !== "user-cap" &&
    outcome.kind !== "service-budget"
  ) {
    return {
      kind: outcome.kind,
      title: "Not yet",
      message: "Insights come as the list grows.",
      retryAt: null,
      canRetry: false,
      tone: "neutral",
    };
  }
  return outcome;
};

/** The tray's line while a job runs: "Reading the menu at Cork & Barrel". */
export const runningLine = (job: AiJob): string => {
  switch (job.kind) {
    case "LABEL_READ":
      return `Reading your ${subjectOf(job)}`;
    case "MENU_SCAN":
      return `Reading the ${subjectOf(job)}`;
    case "RECIPE_PHOTO":
      return "Reading your recipe photo";
    case "TIER_LIST_INSIGHTS":
      return `Finding what ${subjectOf(job)} says about you`;
  }
};

/** The inbox's line for a result that waits: "Your wine draft is ready". */
export const readyLine = (job: AiJob): string => {
  switch (job.kind) {
    case "LABEL_READ":
      // Landing `ai-busy` (HOM-12): "Your wine label is read".
      return `Your ${
        job.itemType === null
          ? ""
          : `${itemTypeLabel(job.itemType).toLowerCase()} `
      }label is read`;
    case "MENU_SCAN":
      return job.placeName === null
        ? "Your menu is read"
        : `The menu at ${job.placeName} is read`;
    case "RECIPE_PHOTO":
      return job.recipeName === null
        ? "Your recipe is ready"
        : `${job.recipeName} is ready`;
    case "TIER_LIST_INSIGHTS":
      return `New insights on ${subjectOf(job)}`;
  }
};

/** The second line under {@link readyLine}. */
export const readyDetail = (job: AiJob): string | null => {
  switch (job.kind) {
    case "LABEL_READ":
      // The toast is one line and View (Landing `ai-busy`).
      return null;
    case "MENU_SCAN":
      return job.count === null || job.count === 0
        ? null
        : `${job.count} ${job.count === 1 ? "line" : "lines"} read`;
    case "RECIPE_PHOTO":
      return "Read from your photo";
    case "TIER_LIST_INSIGHTS":
      return null;
  }
};

/** The tray's line for a failure: the subject, then N07's title. */
export const failedLine = (job: AiJob): string => {
  switch (job.kind) {
    case "LABEL_READ":
      return `Your ${subjectOf(job)} wasn't read`;
    case "MENU_SCAN":
      return `The ${subjectOf(job)} wasn't read`;
    case "RECIPE_PHOTO":
      return "Your recipe photo wasn't read";
    case "TIER_LIST_INSIGHTS":
      return `No insights for ${subjectOf(job)} yet`;
  }
};

/**
 * F-32: the tray's one row for failures folded together — only list
 * insights fold, so "No insights for 4 lists yet".
 */
export const failedGroupLine = (jobs: readonly AiJob[]): string => {
  const [first] = jobs;
  if (first === undefined) return "";
  return jobs.length === 1
    ? failedLine(first)
    : `No insights for ${jobs.length} lists yet`;
};

export type JobToast = {
  readonly message: string;
  readonly description: string | null;
  readonly href: string | null;
  readonly actionLabel: string;
  readonly tone: "success" | "error" | undefined;
};

/** What the watcher says when a job it saw running settles. */
export const toastFor = (job: AiJob, now?: Date): JobToast | null => {
  const href = aiJobHref(job);
  if (job.status === "READY") {
    return {
      message: readyLine(job),
      description: readyDetail(job),
      href,
      actionLabel: job.kind === "LABEL_READ" ? "View" : "Open",
      tone: "success",
    };
  }
  if (job.status === "FAILED") {
    const outcome = aiJobOutcome(job, now === undefined ? {} : { now });
    return {
      message: failedLine(job),
      description: outcome.message,
      href,
      actionLabel: outcome.canRetry ? "Try again" : "Open",
      // A limit is not an error (N07): only a real failure is red.
      tone: outcome.tone === "danger" ? "error" : undefined,
    };
  }
  return null;
};

/**
 * Whether the page at `pathname` already shows this job finishing — its own
 * result page, or the screen that started it and watches it to the end (the
 * place page's scanner, the recipe drafter). A toast there would say twice
 * what the screen just said. A label read is the add flow's to announce
 * while you are in it, and To finish lists it; anywhere else — Home above
 * all (HOM-12) — the toast says it is read, with View.
 */
export const isWatchedAt = (job: AiJob, pathname: string): boolean => {
  if (job.kind === "LABEL_READ") {
    return /^\/(add|to-finish)(\/|$)/.test(pathname);
  }
  const href = aiJobHref(job);
  if (href !== null && pathname === href.split("?")[0]) return true;
  switch (job.kind) {
    case "MENU_SCAN":
      return job.placeId !== null && pathname === `/places/${job.placeId}`;
    case "RECIPE_PHOTO":
      return pathname === "/recipes/new";
    default:
      return false;
  }
};

/** Each job's status, by id — what the watcher compares the next poll to. */
export type JobSnapshot = ReadonlyMap<string, AiJobStatus>;

export const snapshotOf = (jobs: readonly AiJob[]): JobSnapshot =>
  new Map(jobs.map((job) => [job.id, job.status]));

/**
 * The jobs that were running in `before` and have settled in `jobs` — the
 * only ones worth a toast. A job first seen already settled finished while
 * nobody was watching; the inbox has it, a toast would be news from the past.
 */
export const settledSince = (
  before: JobSnapshot,
  jobs: readonly AiJob[],
): AiJob[] =>
  jobs.filter(
    (job) => before.get(job.id) === "RUNNING" && job.status !== "RUNNING",
  );

/** Whether anything is still running — the watcher polls only while so. */
export const anyRunning = (jobs: readonly AiJob[]): boolean =>
  jobs.some((job) => job.status === "RUNNING");
