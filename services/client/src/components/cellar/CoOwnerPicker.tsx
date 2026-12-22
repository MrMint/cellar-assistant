"use client";

import { Check, ChevronRight } from "@/components/app/icons";
import { UserAvatar } from "@/components/app/UserAvatar";
import { cn } from "@/lib/utils";

type Friend = { id: string; displayName: string; avatarUrl: string };

/**
 * What the Co-owners row reads (CEL-14): the chosen friends' names in the
 * list's order, or "None". An id with no friend to name (not in `friends`)
 * is left out rather than shown as an id.
 */
export function coOwnerSummary(
  friends: readonly Friend[],
  value: readonly string[],
): string {
  const names = friends
    .filter((friend) => value.includes(friend.id))
    .map((friend) => friend.displayName);
  return names.length === 0 ? "None" : names.join(", ");
}

/** One tap on a friend: on if off, off if on; the order of the rest kept. */
export function toggleCoOwner(value: readonly string[], id: string): string[] {
  return value.includes(id)
    ? value.filter((other) => other !== id)
    : [...value, id];
}

/**
 * The form's Co-owners row (Cellars-Shelves `add`, CEL-14): a chevron row
 * that opens the people step in the same sheet. It reads who is chosen.
 */
export function CoOwnerRow({
  id,
  friends,
  value,
  onOpen,
  disabled,
}: {
  /** The row's id, for the field's `<label htmlFor>`. */
  id?: string;
  friends: readonly Friend[];
  value: readonly string[];
  onOpen: () => void;
  disabled?: boolean;
}) {
  const summary = coOwnerSummary(friends, value);
  return (
    <button
      id={id}
      type="button"
      data-slot="co-owner-row"
      aria-label={`Co-owners: ${summary === "None" ? "none" : summary}`}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onOpen();
      }}
      className="flex h-11 w-full items-center gap-2 rounded-md border border-edge-2 bg-card pr-2.5 pl-3 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 active:bg-raised aria-disabled:opacity-40"
    >
      <span className="t-body min-w-0 flex-1 truncate">{summary}</span>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
    </button>
  );
}

/**
 * The people step (Cellars-Shelves `add` › Co-owners): every friend as a
 * checkbox row, avatar and name, tick when on. Any number may be on; the
 * sheet's Done goes back to the form.
 */
export function CoOwnerList({
  friends,
  value,
  onChange,
}: {
  friends: readonly Friend[];
  value: readonly string[];
  onChange: (ids: string[]) => void;
}) {
  if (friends.length === 0) {
    return (
      <p className="t-body m-0 text-ink-2">
        No friends yet. Co-owners are chosen from your friends.
      </p>
    );
  }
  return (
    <ul aria-label="Co-owners" className="m-0 flex list-none flex-col p-0">
      {friends.map((friend) => {
        const on = value.includes(friend.id);
        return (
          <li key={friend.id}>
            {/* biome-ignore lint/a11y/useSemanticElements: the board's row is a checkbox button with the avatar and tick inside */}
            <button
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => onChange(toggleCoOwner(value, friend.id))}
              className="flex min-h-14 w-full items-center gap-3 rounded-md px-1 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 active:bg-raised"
            >
              {/* Hidden: the checkbox is named by the name beside it. */}
              <span aria-hidden className="shrink-0">
                <UserAvatar
                  avatarUrl={friend.avatarUrl}
                  displayName={friend.displayName}
                  size="md"
                />
              </span>
              <span className="t-head min-w-0 flex-1 truncate">
                {friend.displayName}
              </span>
              <span
                aria-hidden
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full border-[1.5px]",
                  on ? "border-act bg-act text-on-act" : "border-edge-2",
                )}
              >
                {on && <Check className="size-4" />}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
