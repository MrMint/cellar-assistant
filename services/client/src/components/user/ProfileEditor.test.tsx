/**
 * Edit profile's Save (F-131, CE-6): a refused save is never silent, the
 * sheet stays open while a save runs, and a Save after a partial failure
 * (the photo landed, the name was refused) does not upload the photo again.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered)
  GlobalRegistrator.register({ url: "http://localhost/me/settings" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;
URL.createObjectURL = () => "blob:photo";
URL.revokeObjectURL = () => {};
let readable = true;
globalThis.createImageBitmap = (async () => {
  if (!readable) throw new Error("The source image could not be decoded.");
  return { close: () => {} };
}) as unknown as typeof createImageBitmap;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/me/settings",
  useSearchParams: () => new URLSearchParams(),
}));

type Notice = { message: string; tone?: string };
let notices: Notice[] = [];
mock.module("@/components/app/notify", () => ({
  notify: (message: string, options: Omit<Notice, "message"> = {}) => {
    notices.push({ message, ...options });
  },
}));

let viewerId = "u1";
let signedIn = true;
mock.module("@/lib/api/auth-client", () => ({
  useSession: () => ({ session: { user: { id: viewerId } }, status: "ready" }),
  authClient: {
    getSession: async () => ({
      data: signedIn ? { user: { id: "u1" } } : null,
      error: null,
    }),
  },
}));

let uploads = 0;
let uploadError: string | null = null;
let releaseUpload: (() => void) | null = null;
let holdUpload = false;
// Without --isolate, Bun's module mocks leak into avatar.test.ts, which
// tests the real saveAvatar: this one counts and holds the upload only inside
// this file's tests (`fake`), and is the real function everywhere else.
let fake = false;
const realAvatar = { ...(await import("./avatar")) };
mock.module("./avatar", () => ({
  ...realAvatar,
  saveAvatar: async (...args: Parameters<typeof realAvatar.saveAvatar>) => {
    if (!fake) return realAvatar.saveAvatar(...args);
    uploads += 1;
    if (uploadError !== null) throw new Error(uploadError);
    if (holdUpload) await new Promise<void>((r) => (releaseUpload = r));
    return "file1";
  },
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { ProfileEditor } = await import("./ProfileEditor");
const { EditProfileSheet } = await import("./EditProfileSheet");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
let nameWrites = 0;
let refuseName = 0;

beforeEach(() => {
  notices = [];
  uploads = 0;
  uploadError = null;
  readable = true;
  signedIn = true;
  viewerId = "u1";
  window.sessionStorage.clear();
  nameWrites = 0;
  refuseName = 0;
  holdUpload = false;
  releaseUpload = null;
  fake = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  fake = false;
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const fakeFetch = async (_url: unknown, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body));
  if (!/updateProfile/.test(body.query)) throw new Error("unexpected call");
  nameWrites += 1;
  const refused = refuseName > 0;
  if (refused) refuseName -= 1;
  const payload = refused
    ? {
        __typename: "ValidationError",
        message: "That name is taken",
        code: "INVALID",
        reason: null,
      }
    : { __typename: "UserProfile", id: "u1", displayName: "New" };
  return new Response(JSON.stringify({ data: { updateProfile: payload } }), {
    headers: { "content-type": "application/json" },
  });
};

const client = () =>
  new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    fetch: fakeFetch as typeof fetch,
  });

const profile = { displayName: "Old", avatarUrl: null };

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

const typeName = async (value: string) => {
  const input = document.querySelector<HTMLInputElement>(
    'input[name="displayName"]',
  );
  if (input === null) throw new Error("no name field");
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const pickPhoto = async () => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await act(async () => {
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [new File(["x"], "me.jpg", { type: "image/jpeg" })],
    });
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
  });
};

const save = async () => {
  const button = [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === "Save",
  );
  if (button === undefined) throw new Error("no Save button");
  await act(async () => {
    button.click();
    await settle();
  });
};

describe("ProfileEditor email (FR-1)", () => {
  test("the sign-in email is shown, read only: no field that could send it", async () => {
    await act(async () =>
      root.render(
        <Provider value={client()}>
          <ProfileEditor profile={{ ...profile, email: "old@example.test" }} />
        </Provider>,
      ),
    );
    const row = document.querySelector('[data-slot="profile-email"]');
    assert.ok(row, "no email row");
    assert.ok(row.textContent?.includes("Email"));
    assert.ok(row.textContent?.includes("old@example.test"));
    assert.equal(row.querySelector("input"), null);
  });
});

describe("ProfileEditor save (F-131)", () => {
  test("a refused name says so once, in the form (RESILIENCE-16)", async () => {
    refuseName = 1;
    await act(async () =>
      root.render(
        <Provider value={client()}>
          <ProfileEditor profile={profile} />
        </Provider>,
      ),
    );
    await typeName("New");
    await save();
    assert.match(
      container.ownerDocument.body.textContent ?? "",
      /Couldn't save your name\. Try again\./,
    );
    assert.deepEqual(notices, []);
  });

  test("the photo landed and the name was refused: Save again sends only the name", async () => {
    refuseName = 1;
    await act(async () =>
      root.render(
        <Provider value={client()}>
          <ProfileEditor profile={profile} />
        </Provider>,
      ),
    );
    await pickPhoto();
    await typeName("New");
    await save();
    assert.equal(uploads, 1);
    assert.equal(nameWrites, 1);
    await save();
    assert.equal(uploads, 1, "the photo is not uploaded twice");
    assert.equal(nameWrites, 2);
    assert.ok(notices.some((n) => n.message === "Profile saved"));
  });
});

describe("ProfileEditor in plain words (PEOPLE-5, RESILIENCE-26)", () => {
  const show = () =>
    act(async () =>
      root.render(
        <Provider value={client()}>
          <ProfileEditor profile={profile} />
        </Provider>,
      ),
    );
  const text = () => document.body.textContent ?? "";
  const saveButton = () =>
    [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Save",
    );

  test("a file that is no photo is refused when picked, with no preview", async () => {
    readable = false;
    await show();
    await pickPhoto();
    assert.match(text(), /That file isn't a photo we can read\. Try another\./);
    assert.equal(document.querySelector('img[src^="blob:"]'), null);
    assert.equal(saveButton()?.disabled, true);
    readable = true;
    await pickPhoto();
    assert.doesNotMatch(text(), /isn't a photo/);
  });

  test("a refused upload says what to do, not what the server said", async () => {
    uploadError = "file 88bb75a9: the uploaded object's format is refused";
    await show();
    await pickPhoto();
    await save();
    assert.match(text(), /Couldn't save your photo\. Try another one\./);
    assert.doesNotMatch(text() + JSON.stringify(notices), /88bb75a9/);
  });

  test("an ended session says Sign in again, and keeps the name typed", async () => {
    uploadError = "The server did not answer.";
    signedIn = false;
    await show();
    await pickPhoto();
    await typeName("New");
    await save();
    assert.match(text(), /You’re signed out\. Sign in again\./);
    assert.equal(
      document.querySelector<HTMLInputElement>('input[name="displayName"]')
        ?.value,
      "New",
    );
  });

  test("RESILIENCE-12: a half-typed name comes back, for its writer alone", async () => {
    await show();
    await typeName("New na");
    await act(async () => root.unmount());
    const name = () =>
      document.querySelector<HTMLInputElement>('input[name="displayName"]')
        ?.value;
    viewerId = "u2";
    root = createRoot(container);
    await show();
    assert.notEqual(name(), "New na");
    await act(async () => root.unmount());
    viewerId = "u1";
    root = createRoot(container);
    await show();
    assert.equal(name(), "New na");
    assert.match(text(), /Your draft/);
  });

  test("a name too long, or an email, is refused on the field and not sent", async () => {
    await show();
    await typeName("a".repeat(201));
    assert.match(text(), /Keep it to 200 characters/);
    await save();
    await typeName("me@example.test");
    assert.match(text(), /Can't be an email address/);
    await save();
    assert.equal(nameWrites, 0);
  });
});

describe("EditProfileSheet while saving (F-131)", () => {
  test("Escape does not close it mid-save; it closes once the save is done", async () => {
    holdUpload = true;
    const changes: boolean[] = [];
    await act(async () =>
      root.render(
        <Provider value={client()}>
          <EditProfileSheet
            open
            onOpenChange={(open) => changes.push(open)}
            profile={profile}
          />
        </Provider>,
      ),
    );
    await pickPhoto();
    await save();
    assert.equal(uploads, 1);
    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      await settle();
    });
    assert.deepEqual(changes, [], "still open while saving");
    await act(async () => {
      releaseUpload?.();
      await settle();
    });
    assert.deepEqual(changes, [false], "closed by the finished save");
  });
});

describe("ProfileEditor's kept draft (R-92)", () => {
  const show = async (key: string) => {
    await act(async () => {
      root.render(
        <Provider value={client()}>
          <ProfileEditor key={key} profile={profile} />
        </Provider>,
      );
      await settle();
    });
  };
  const name = () =>
    document.querySelector<HTMLInputElement>('input[name="displayName"]')
      ?.value;
  const discard = () =>
    [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Discard",
    );

  const heldAs = async (displayName: string) => {
    await act(async () => {
      root.render(
        <Provider value={client()}>
          <ProfileEditor key="held" profile={{ ...profile, displayName }} />
        </Provider>,
      );
      await settle();
    });
  };
  const drafts = () =>
    Object.keys({ ...window.sessionStorage }).filter((key) =>
      key.startsWith("ca.draft:"),
    );

  test("R-317: a name changed elsewhere is not typed: no draft, and a photo's save does not send the old one", async () => {
    await heldAs("Old");
    await heldAs("Newer");
    assert.equal(name(), "Newer", "an untouched field follows it");
    assert.deepEqual(drafts(), []);
    await pickPhoto();
    await save();
    assert.equal(uploads, 1);
    assert.equal(nameWrites, 0);
  });

  test("R-317: a name typed before it changed elsewhere stays typed, and Discard shows the newer", async () => {
    await heldAs("Old");
    await typeName("Mine");
    await heldAs("Newer");
    assert.equal(name(), "Mine");
    assert.equal(drafts().length, 1);
    await show("again");
    assert.ok(discard());
    await typeName("Old");
    assert.deepEqual(drafts(), [], "back to what it opened on");
    await heldAs("Old");
    await typeName("Mine");
    await heldAs("Newer");
    await heldAs("Newest");
    await save();
    assert.equal(nameWrites, 1);
    assert.deepEqual(drafts(), [], "saved, it is no draft");
  });

  test("Discard brings the saved profile back, for good", async () => {
    await show("one");
    await typeName("");
    await show("two");
    assert.equal(name(), "", "the draft came back");
    assert.match(document.body.textContent ?? "", /Needs a name/);
    await act(async () => discard()?.click());
    assert.equal(name(), "Old");
    assert.doesNotMatch(
      document.body.textContent ?? "",
      /Needs a name|Your draft/,
    );
    assert.equal(discard(), undefined);
    await show("three");
    assert.equal(name(), "Old");
    assert.equal(nameWrites, 0);
  });
});
