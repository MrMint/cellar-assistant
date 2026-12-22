/**
 * Settings (Shell-Me): Appearance writes the theme through MC-theme — the
 * `theme` cookie the pre-paint script reads (L45) and `<html data-theme>` at
 * once — and Sound and haptics write MC-feedback's device settings. Driven
 * through the real controls, so a control wired to the wrong setter fails.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

// A phone by default (390 wide); the computer's copy is tested by resizing.
GlobalRegistrator.register({
  url: "http://localhost/me/settings",
  width: 390,
  height: 844,
});
const setViewport = (width: number, height: number) =>
  (
    window as unknown as {
      happyDOM: { setViewport: (v: { width: number; height: number }) => void };
    }
  ).happyDOM.setViewport({ width, height });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, refresh: () => {}, push: () => {} }),
  usePathname: () => "/me/settings",
}));
let permission = "prompt";
mock.module("@/components/map/hooks/useGeolocation", () => ({
  useGeolocation: () => ({
    permission,
    request: () => {},
    dismiss: () => {},
  }),
}));
mock.module("./SignOutButton", () => ({
  SignOutButton: () => <button type="button">Sign out</button>,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider } = await import("urql");
const { fetchExchange } = await import("@urql/core");
const { SettingsView } = await import("./SettingsView");
const { feedbackSettings } = await import("@/lib/feedback/settings");
const { readUnits } = await import("./units");

/** Every operation the page sent: its name and variables. */
let sent: { name: string; variables: Record<string, unknown> }[] = [];
let privacy = "FRIENDS";

const answer = (name: string, variables: Record<string, unknown>) => {
  if (name === "SetDefaultCellarPrivacy") {
    privacy = String(variables.privacy);
    return {
      setDefaultCellarPrivacy: {
        __typename: "UserSettings",
        defaultCellarPrivacy: privacy,
      },
    };
  }
  return {
    me: {
      __typename: "Viewer",
      id: "me",
      settings: { __typename: "UserSettings", defaultCellarPrivacy: privacy },
    },
    myAiQuota: {
      __typename: "AiQuotaConnection",
      edges: [
        ["ai_model/tier_list_insights", "AI_MODEL", 3, 20],
        ["ai_model/label_read", "AI_MODEL", 12, 40],
        ["ai_model/photo_decision", "AI_MODEL", 9, 9],
        ["google_places", "GOOGLE_PLACES", 30, 500],
      ].map(([kind, service, used, limit]) => ({
        __typename: "AiQuotaEdge",
        node: {
          __typename: "AiQuota",
          kind,
          service,
          used,
          limit,
          resetsAt: "2026-12-01T00:00:00.000Z",
        },
      })),
    },
  };
};

const client = () =>
  new Client({
    url: "http://localhost/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
    fetch: (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const name = String(body.operationName ?? "");
      sent.push({ name, variables: body.variables ?? {} });
      return new Response(
        JSON.stringify({ data: answer(name, body.variables ?? {}) }),
        { headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch,
  });

/** Lets the mocked fetches answer and React commit what they bring. */
const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

const radio = (group: string, name: string): HTMLElement => {
  const groupEl = container.querySelector(`[aria-label="${group}"]`);
  assert.ok(groupEl, `no ${group} group`);
  const found = [
    ...groupEl.querySelectorAll<HTMLElement>('[role="radio"]'),
  ].find((el) => el.textContent?.trim() === name);
  assert.ok(found, `no ${name} in ${group}`);
  return found;
};

const press = async (el: HTMLElement) => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};

beforeEach(async () => {
  // biome-ignore lint/suspicious/noDocumentCookie: clearing what setThemeChoice wrote.
  document.cookie = "theme=; max-age=0; path=/";
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-theme-choice");
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  sent = [];
  privacy = "FRIENDS";
  permission = "prompt";
  setViewport(390, 844);
  await mount();
});

const mount = async () => {
  await act(async () => {
    root.render(
      <Provider value={client()}>
        <SettingsView profile={{ displayName: "Test One", avatarUrl: null }} />
      </Provider>,
    );
  });
  await settle();
};

/** Draws the page again at a computer's size (Home-desktop, 1440×900). */
const remountAsComputer = async () => {
  await act(async () => root.unmount());
  setViewport(1440, 900);
  root = createRoot(container);
  await mount();
};

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("Appearance (MC-theme)", () => {
  test("Light writes the theme cookie and paints light at once", async () => {
    await press(radio("Appearance", "Light"));
    assert.match(document.cookie, /(?:^|; )theme=light(?:;|$)/);
    assert.equal(document.documentElement.getAttribute("data-theme"), "light");
    assert.equal(
      radio("Appearance", "Light").getAttribute("aria-checked"),
      "true",
    );
  });

  test("Dark and Phone are written as chosen", async () => {
    await press(radio("Appearance", "Dark"));
    assert.match(document.cookie, /(?:^|; )theme=dark(?:;|$)/);
    await press(radio("Appearance", "Phone"));
    assert.match(document.cookie, /(?:^|; )theme=phone(?:;|$)/);
    assert.equal(
      document.documentElement.getAttribute("data-theme-choice"),
      "phone",
    );
  });
});

describe("Settings in a computer's words (DSA-27)", () => {
  test("on a phone: Phone follows the system, and Sounds follow the silent switch", () => {
    radio("Appearance", "Phone");
    assert.ok(container.textContent?.includes("silent switch"));
  });

  test("on a computer: no Phone label, System in its place, writing the same choice", async () => {
    await remountAsComputer();
    const names = [
      ...container.querySelectorAll<HTMLElement>(
        '[aria-label="Appearance"] [role="radio"]',
      ),
    ].map((el) => el.textContent?.trim());
    assert.deepEqual(names, ["Dark", "Light", "System"]);
    await press(radio("Appearance", "Dark"));
    assert.match(document.cookie, /(?:^|; )theme=dark(?:;|$)/);
    await press(radio("Appearance", "System"));
    assert.match(document.cookie, /(?:^|; )theme=phone(?:;|$)/);
  });

  test("on a computer: no Haptics, which a computer can't do (F-54)", async () => {
    await remountAsComputer();
    assert.equal(container.querySelector("#settings-haptics"), null);
    assert.equal(container.querySelector('[aria-label="Haptics"]'), null);
  });

  test("on a computer: no iPhone silent-switch line under Sounds", async () => {
    await remountAsComputer();
    assert.ok(container.querySelector("#settings-sounds"));
    assert.ok(!container.textContent?.includes("iPhone"));
    assert.ok(!container.textContent?.includes("silent switch"));
  });
});

describe("Sound and haptics (MC-feedback)", () => {
  test("the Sounds switch turns sounds off on this device, and only sounds", async () => {
    const sounds = container.querySelector<HTMLElement>("#settings-sounds");
    assert.ok(sounds);
    assert.equal(sounds.getAttribute("aria-checked"), "true");
    await press(sounds);
    assert.equal(feedbackSettings().sounds, false);
    assert.equal(feedbackSettings().haptics, true);
  });

  test("the Haptics switch turns haptics off, and on again (F-54)", async () => {
    const haptics = container.querySelector<HTMLElement>("#settings-haptics");
    assert.ok(haptics, "Haptics is a switch, like Sounds");
    assert.equal(haptics.getAttribute("role"), "switch");
    assert.equal(haptics.getAttribute("aria-checked"), "true");
    await press(haptics);
    assert.equal(feedbackSettings().haptics, false);
    assert.equal(feedbackSettings().sounds, true);
    await press(haptics);
    assert.equal(feedbackSettings().haptics, true);
  });
});

describe("Use my location is not a Camera setting (F-54)", () => {
  test("it comes before the Camera heading", () => {
    const text = container.textContent ?? "";
    const location = text.indexOf("Use my location");
    const camera = text.indexOf("Camera");
    assert.ok(location >= 0 && camera >= 0);
    assert.ok(location < camera, "Use my location sits above Camera");
  });
});

describe("Use my location, once answered (PEOPLE-16)", () => {
  for (const [answered, word] of [
    ["granted", "On"],
    ["denied", "Off"],
  ] as const) {
    test(`${answered}: a plain line, no switch that can't turn`, async () => {
      permission = answered;
      await act(async () => root.unmount());
      root = createRoot(container);
      await mount();
      const row = container.querySelector('[data-slot="settings-location"]');
      assert.ok(row, "no location row");
      assert.equal(container.querySelector("#settings-location"), null);
      assert.match(row.textContent ?? "", /browser's settings/);
      assert.ok(row.textContent?.endsWith(word));
    });
  }
});

describe("Units (FR-1)", () => {
  test("the locale's units until chosen (START-26: en-US, miles); a choice writes this device's", async () => {
    assert.equal(radio("Units", "Miles").getAttribute("aria-checked"), "true");
    await press(radio("Units", "Kilometers"));
    assert.equal(readUnits(), "km");
    await press(radio("Units", "Miles"));
    assert.equal(readUnits(), "mi");
    assert.equal(radio("Units", "Miles").getAttribute("aria-checked"), "true");
    await press(radio("Units", "Kilometers"));
    assert.equal(readUnits(), "km");
  });
});

describe("rows", () => {
  test("Edit profile and Use my location are there; Install stays, with how-to words, where the browser cannot install", () => {
    const text = container.textContent ?? "";
    for (const label of [
      "Edit profile",
      "Name, photo, email",
      "Use my location",
    ]) {
      assert.ok(text.includes(label), label);
    }
    // HOM-38: Sign out is at the foot of Me, not in Settings.
    assert.ok(!text.includes("Sign out"));
    // happy-dom is no iPhone and has no install prompt: the row says how to
    // do it by hand rather than hiding (H-93).
    assert.ok(text.includes("Install the app"));
    assert.ok(text.includes("Add to Home Screen"));
  });
});

const button = (name: string): HTMLElement => {
  const found = [
    ...document.querySelectorAll<HTMLElement>('button, [role="radio"]'),
  ].find((el) => el.textContent?.includes(name));
  assert.ok(found, `no ${name} button`);
  return found;
};

describe("Who sees new cellars (FR-21, H-126)", () => {
  test("the row reads the account default", () => {
    const row = button("Who sees new cellars");
    assert.match(row.textContent ?? "", /Friends/);
  });

  test("choosing Public writes the default, and nothing about existing cellars", async () => {
    await press(button("Who sees new cellars"));
    await settle();
    // The sheet says what the choice reaches: new cellars only.
    assert.match(document.body.textContent ?? "", /new cellars/i);
    await press(button("Public"));
    await settle();
    const writes = sent.filter((op) => op.name !== "Settings");
    assert.deepEqual(writes, [
      { name: "SetDefaultCellarPrivacy", variables: { privacy: "PUBLIC" } },
    ]);
    assert.match(button("Who sees new cellars").textContent ?? "", /Public/);
  });
});

describe("Usage (FR-22, H-132)", () => {
  test("this month's AI use and Places use, side by side", () => {
    const usage = container.querySelector('[data-slot="settings-usage"]');
    assert.ok(usage, "no Usage row");
    const text = usage.textContent ?? "";
    // AI: every AI kind together (3 + 12 of 20 + 40); Places its own row.
    assert.match(text, /AI\s*15 of 60(?! calls)/);
    assert.match(text, /Places\s*30 of 500/);
  });

  test("W3-13: digits grouped", async () => {
    const { usageLine } = await import("./me-hub-data");
    assert.equal(usageLine({ used: 2143, limit: 56200 }), "2,143 of 56,200");
  });

  test("the meters fold behind AI checks, which says one is full (FRESH-21)", () => {
    const checks = container.querySelector<HTMLDetailsElement>(
      'details[data-slot="settings-usage-checks"]',
    );
    assert.ok(checks, "no fold");
    assert.equal(checks.open, false);
    assert.match(
      checks.querySelector("summary")?.textContent ?? "",
      /AI checks\s*Limit reached/,
    );
    assert.match(checks.textContent ?? "", /Sorting photos\s*9 of 9/);
  });
});
