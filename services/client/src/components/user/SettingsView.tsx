"use client";

import { type ReactNode, useEffect, useState } from "react";
import { useMutation, useQuery } from "urql";
import { Check, ChevronRight, ICON_STROKE } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { UserAvatar } from "@/components/app/UserAvatar";
import { useGeolocation } from "@/components/map/hooks/useGeolocation";
import {
  isStandalone,
  openInstallSheet,
  useInstallOffer,
} from "@/components/pwa/install-offer";
import { Switch } from "@/components/ui/switch";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { unwrapResult } from "@/lib/api/result";
import {
  readCapturePrefs,
  rememberCapturePrefs,
} from "@/lib/capture/capture-prefs";
import { feedback, useFeedbackSettings } from "@/lib/feedback";
import type { ThemeChoice } from "@/lib/theme";
import { useThemeChoice } from "@/lib/theme/client";
import { cn } from "@/lib/utils";
import { EditProfileSheet } from "./EditProfileSheet";
import {
  type CellarPrivacy,
  EDIT_PROFILE_LINE,
  SetDefaultCellarPrivacyMutation,
  type SettingsData,
  SettingsQuery,
  settingsFromResult,
  type Use,
  usageLine,
} from "./me-hub-data";
import type { EditableProfile } from "./ProfileEditor";
import { type Units, useUnits, useUnitsKnown } from "./units";

const APPEARANCE = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "phone", label: "Phone" },
] as const satisfies readonly { value: ThemeChoice; label: string }[];

/**
 * The same choices in a computer's words (DSA-27): "phone" follows the
 * system's theme, which on a computer is the system, not a phone.
 */
const APPEARANCE_DESKTOP = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "phone", label: "System" },
] as const satisfies readonly { value: ThemeChoice; label: string }[];

/** Sounds' line on a phone; a computer has no silent switch (DSA-27). */
export const SOUNDS_PHONE_LINE = "Follow the iPhone's silent switch";

const UNITS = [
  { value: "km", label: "Kilometers" },
  { value: "mi", label: "Miles" },
] as const satisfies readonly { value: Units; label: string }[];

/** One block of the settings card: a row of its own, rules between. */
function Block({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3 px-3.5 py-3">{children}</div>;
}

/**
 * A label (2 to 4 words) over a subtitle (6 at most), a control at the
 * right. The whole row is the label (A11Y-10, KIT Switch): its 56 high box
 * toggles the switch, not only the 52x32 switch itself.
 */
function SwitchRow({
  id,
  label,
  subtitle,
  checked,
  disabled,
  onCheckedChange,
}: {
  id: string;
  label: string;
  subtitle?: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div
      data-slot="switch-row"
      className="relative flex min-h-14 items-center gap-3 px-3.5 py-2 has-[label]:active:bg-raised"
    >
      <label
        htmlFor={id}
        className="flex min-w-0 flex-1 cursor-pointer flex-col after:absolute after:inset-0"
      >
        <span className="t-body text-ink">{label}</span>
        {subtitle !== undefined && (
          <span className="t-cap text-ink-2">{subtitle}</span>
        )}
      </label>
      <Switch
        className="relative z-10"
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}

/** A whole-row button with a chevron (Edit profile, Install the app). */
function DoorRow({
  leading,
  label,
  subtitle,
  value,
  onPress,
}: {
  leading?: ReactNode;
  label: string;
  subtitle?: string;
  /** The current choice, in ink-2 before the chevron ("Friends"). */
  value?: string;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      onPointerDown={() => feedback("press", { phase: "down" })}
      onPointerUp={() => feedback("press", { phase: "up" })}
      onClick={onPress}
      className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-act-ink active:bg-raised"
    >
      {leading}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-body truncate text-ink">{label}</span>
        {subtitle !== undefined && (
          <span className="t-cap truncate text-ink-2">{subtitle}</span>
        )}
      </span>
      {value !== undefined && (
        <span className="t-body shrink-0 text-ink-2">{value}</span>
      )}
      <ChevronRight
        aria-hidden
        className="size-5 shrink-0 text-glyph"
        strokeWidth={ICON_STROKE}
      />
    </button>
  );
}

/**
 * Use my location (PEOPLE-16): a switch only while it can do something, which
 * is asking (the browser's own prompt, from this tap). A site's permission
 * cannot be taken back from a page, so once it is given or refused the row
 * says which, and where to change it, with no switch that can't turn.
 */
function LocationRow() {
  const geo = useGeolocation();
  const label = "Use my location";
  if (geo.permission === "granted" || geo.permission === "denied") {
    const on = geo.permission === "granted";
    return (
      <div
        data-slot="settings-location"
        className="flex min-h-14 items-center gap-3 px-3.5 py-2"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-body text-ink">{label}</span>
          <span className="t-cap text-ink-2">
            {on
              ? "Turn it off in your browser's settings"
              : "Allow it in your browser's settings"}
          </span>
        </span>
        <span className="t-body shrink-0 text-ink-2">{on ? "On" : "Off"}</span>
      </div>
    );
  }
  return (
    <SwitchRow
      id="settings-location"
      label={label}
      subtitle="Distances and the map"
      checked={false}
      disabled={geo.permission === "unsupported"}
      onCheckedChange={() => geo.request()}
    />
  );
}

/**
 * Auto-shutter (`lib/camera/steady-shot.ts`): after a barcode, the camera
 * takes the label photo itself once the picture is steady. Off by default;
 * a per-browser convenience, so it lives in the capture prefs.
 */
function AutoShutterRow() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(readCapturePrefs().autoShutter === true);
  }, []);
  return (
    <SwitchRow
      id="settings-auto-shutter"
      label="Photo after a barcode"
      subtitle="Once the picture is steady"
      checked={on}
      onCheckedChange={(next) => {
        setOn(next);
        rememberCapturePrefs({ autoShutter: next });
      }}
    />
  );
}

/** Who sees a new cellar (lot-cellars-shelves-03's three, each with its line). */
const PRIVACY: readonly {
  value: CellarPrivacy;
  label: string;
  note: string;
}[] = [
  { value: "PRIVATE", label: "Private", note: "Only you and co-owners" },
  { value: "FRIENDS", label: "Friends", note: "Your friends can look" },
  { value: "PUBLIC", label: "Public", note: "Anyone can look" },
];

/**
 * "Who sees new cellars" (FR-21, H-126): the account's default privacy for
 * the cellars made from now on. A row with the current choice, into a sheet
 * of the three. It writes `setDefaultCellarPrivacy` and nothing else: the
 * cellars that already exist keep their own privacy, and the sheet says so.
 */
function CellarPrivacyRow({ value }: { value: CellarPrivacy | null }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<CellarPrivacy | null>(null);
  const [{ fetching }, write] = useMutation(SetDefaultCellarPrivacyMutation);
  const current = chosen ?? value;
  const label = PRIVACY.find((option) => option.value === current)?.label;

  const choose = async (next: CellarPrivacy) => {
    if (next === current) {
      setOpen(false);
      return;
    }
    const result = unwrapResult(
      (await write({ privacy: next })).data?.setDefaultCellarPrivacy,
      "UserSettings",
    );
    if (!result.ok) {
      feedback("refuse");
      notify("Couldn't change who sees new cellars", { tone: "error" });
      return;
    }
    setChosen(result.data.defaultCellarPrivacy);
    feedback("success");
    setOpen(false);
  };

  return (
    <>
      <DoorRow
        label="Who sees new cellars"
        value={label}
        onPress={() => setOpen(true)}
      />
      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        title="Who sees new cellars"
        description="For new cellars. The ones you have keep their own."
      >
        <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0 pb-2">
          <legend className="sr-only">Who sees new cellars</legend>
          {PRIVACY.map((option) => {
            const selected = option.value === current;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={selected}
                disabled={fetching}
                onPointerDown={() => feedback("press", { phase: "down" })}
                onPointerUp={() => feedback("press", { phase: "up" })}
                onClick={() => {
                  feedback("tick");
                  void choose(option.value);
                }}
                className="flex min-h-14 w-full items-center gap-3 rounded-md px-1 text-left outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring active:bg-raised disabled:opacity-60"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-body text-ink">{option.label}</span>
                  <span className="t-cap text-ink-2">{option.note}</span>
                </span>
                {selected && (
                  <Check
                    aria-hidden
                    className="size-5 shrink-0 text-act-ink"
                    strokeWidth={ICON_STROKE}
                  />
                )}
              </button>
            );
          })}
        </fieldset>
      </ResponsiveDialog>
    </>
  );
}

const atLimit = (use: Use): boolean => use.used >= use.limit;

/**
 * Usage (FR-22, H-132): this month's AI use and Places use, each on its own
 * line under the heading (FRESH-20), so a "Limit reached" anywhere has a
 * visible reason. Left out until read, and when there is neither. Each
 * decision meter has its own cap (F-61, FR-3); they mean little to a person,
 * so they fold behind "AI checks" (FRESH-21), which says when one is full.
 */
function UsageRow({ usage }: { usage: SettingsData["usage"] }) {
  const parts = [
    { key: "ai", label: "AI", use: usage.ai },
    { key: "places", label: "Places", use: usage.places },
  ].flatMap(({ use, ...part }) => (use === null ? [] : [{ ...part, use }]));
  if (parts.length === 0 && usage.checks.length === 0) return null;
  return (
    <div data-slot="settings-usage" className="flex flex-col px-3.5 py-2">
      <span className="t-body text-ink">Usage</span>
      <span className="t-cap text-ink-2">This month</span>
      <UseLines lines={parts} className="pt-2" />
      {usage.checks.length > 0 && (
        <details data-slot="settings-usage-checks" className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <span className="t-body flex-1 text-ink">AI checks</span>
            {usage.checks.some(atLimit) && (
              <span className="t-cap text-danger">Limit reached</span>
            )}
            <ChevronRight
              aria-hidden
              className="size-5 shrink-0 text-glyph group-open:rotate-90"
              strokeWidth={ICON_STROKE}
            />
          </summary>
          <UseLines
            lines={usage.checks.map((check) => ({
              key: check.kind,
              label: check.label,
              use: check,
            }))}
            className="pb-1"
          />
        </details>
      )}
    </div>
  );
}

/** Meters, a line each: the name, then how much of its limit is used. */
function UseLines({
  lines,
  className,
}: {
  lines: readonly { key: string; label: string; use: Use }[];
  className?: string;
}) {
  return (
    <dl className={cn("m-0 flex flex-col gap-1", className)}>
      {lines.map(({ key, label, use }) => (
        <div key={key} className="flex items-baseline justify-between gap-3">
          <dt className="t-cap min-w-0 text-ink-2">{label}</dt>
          <dd
            className={cn(
              "t-cap tabular m-0 shrink-0",
              atLimit(use) ? "text-danger" : "text-ink",
            )}
          >
            {usageLine(use)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * `/me/settings` (Shell-Me, Settings): everything about the app rather than
 * the collection, in one card. Appearance writes the theme through MC-theme
 * (the `theme` cookie the pre-paint script reads, L45); Sounds and Haptics
 * through MC-feedback, on this device. Who sees new cellars and Usage are
 * the account's (one read, `SettingsQuery`). Sign out is at the foot of Me
 * (HOM-38), not here.
 */
export function SettingsView({ profile }: { profile: EditableProfile | null }) {
  const [theme, setTheme] = useThemeChoice();
  const sound = useFeedbackSettings();
  const [units, setUnits] = useUnits();
  const unitsKnown = useUnitsKnown();
  const install = useInstallOffer();
  const [editing, setEditing] = useState(false);
  // From `md` the copy is a computer's (DSA-27); the server draws the phone's.
  const desktop = useMediaQuery(breakpointUp("md"));
  const [settingsRead] = useQuery({ query: SettingsQuery });
  const settings = settingsFromResult(settingsRead.data);
  // Where the browser can't install the app the row stays, with how to do it
  // by hand (H-93); it goes only once the app is installed. After mount, so
  // the server's markup and the first client render agree.
  const [installed, setInstalled] = useState(true);
  useEffect(() => setInstalled(isStandalone(window)), []);

  return (
    <>
      <div className="flex flex-col divide-y divide-rule overflow-hidden rounded-md border border-edge bg-card">
        {profile !== null && (
          <DoorRow
            leading={
              <UserAvatar
                aria-hidden
                avatarUrl={profile.avatarUrl}
                displayName={profile.displayName}
                size="md"
              />
            }
            label="Edit profile"
            subtitle={EDIT_PROFILE_LINE}
            onPress={() => setEditing(true)}
          />
        )}
        <Block>
          <span id="settings-appearance" className="t-body text-ink">
            Appearance
          </span>
          <SegmentedControl
            aria-label="Appearance"
            options={desktop ? APPEARANCE_DESKTOP : APPEARANCE}
            value={theme}
            cue="detent"
            onValueChange={setTheme}
          />
        </Block>
        <div className="flex flex-col">
          <h2 className="t-head m-0 px-3.5 pt-3 text-ink">Sound and haptics</h2>
          <SwitchRow
            id="settings-sounds"
            label="Sounds"
            subtitle={desktop ? undefined : SOUNDS_PHONE_LINE}
            checked={sound.sounds}
            onCheckedChange={(sounds) => sound.set({ sounds })}
          />
          {/* F-54: Haptics is on/off like Sounds, so the same switch; a
              computer has no haptics to turn on, so it isn't offered. */}
          {!desktop && (
            <SwitchRow
              id="settings-haptics"
              label="Haptics"
              checked={sound.haptics}
              onCheckedChange={(haptics) => sound.set({ haptics })}
            />
          )}
        </div>
        <Block>
          <span className="flex flex-col">
            <span className="t-body text-ink">Units</span>
            <span className="t-cap text-ink-2">For distances to places</span>
          </span>
          <SegmentedControl
            aria-label="Units"
            options={UNITS}
            value={units}
            cue="detent"
            onValueChange={setUnits}
            // START-26: the server can't know them; no flip from km on load.
            className={unitsKnown ? undefined : "invisible"}
          />
        </Block>
        {/* F-54: location sits with Units (both distances), not under Camera. */}
        <LocationRow />
        <div className="flex flex-col">
          <h2 className="t-head m-0 px-3.5 pt-3 text-ink">Camera</h2>
          <AutoShutterRow />
        </div>
        <CellarPrivacyRow value={settings.defaultCellarPrivacy} />
        {install.kind !== null ? (
          <DoorRow
            label="Install the app"
            subtitle="Opens full screen, like any app"
            onPress={openInstallSheet}
          />
        ) : (
          !installed && (
            <div className="flex min-h-14 flex-col justify-center px-3.5 py-2">
              <span className="t-body text-ink">Install the app</span>
              <span className="t-cap text-ink-2">
                In your browser's menu, choose Install or Add to Home Screen
              </span>
            </div>
          )
        )}
        <UsageRow usage={settings.usage} />
      </div>
      {profile !== null && (
        <EditProfileSheet
          open={editing}
          onOpenChange={setEditing}
          profile={profile}
        />
      )}
    </>
  );
}
