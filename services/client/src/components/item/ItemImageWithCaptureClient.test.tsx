/**
 * W2-4 (F-100): the item page's hero hands `fallback={null}`, so a photo
 * that failed to load left a blank 240 px button that opened the camera on
 * a tap. A failed load now draws the no-photo plate, the type's glyph over
 * "Add photo", the same as a bottle with none.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const opName = (doc: unknown): string =>
  (doc as { definitions?: { name?: { value?: string } }[] }).definitions?.[0]
    ?.name?.value ?? "";
/** Each write sent, by operation name. */
const sent: { op: string; vars: Record<string, unknown> }[] = [];
let refreshes = 0;
/** What the upload waits for. */
let upload: Promise<void> | undefined;
mock.module("urql", () => ({
  useClient: () => ({
    query: () => ({
      toPromise: async () => ({
        data: {
          cellar: {
            __typename: "Cellar",
            item: { __typename: "CellarItem", displayImageId: "img0" },
          },
        },
      }),
    }),
  }),
  useMutation: (doc: unknown) => [
    { fetching: false },
    async (vars: Record<string, unknown>) => {
      sent.push({ op: opName(doc), vars });
      return {
        data: {
          attachItemImage: { __typename: "ItemImage", id: "img1" },
          updateCellarItem: { __typename: "CellarItem", id: "b1" },
          detachItemImage: { __typename: "DetachedItemImage", id: "img1" },
        },
      };
    },
  ],
}));
mock.module("@/lib/api/files", () => ({
  uploadFile: async () => {
    await upload;
    return "f1";
  },
  UploadRejectedError: class extends Error {},
}));
const toasts: { title: string; undo?: () => void }[] = [];
mock.module("@/components/app/notify", () => ({
  notify: (title: string, options?: { undo?: () => void }) => {
    toasts.push({ title, undo: options?.undo });
  },
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({
    refresh: () => {
      refreshes += 1;
    },
    push: () => {},
  }),
}));
mock.module("next/image", () => ({
  default: ({
    src,
    alt,
    onError,
  }: {
    src: string;
    alt: string;
    onError?: () => void;
  }) => (
    // biome-ignore lint/performance/noImgElement: a stand-in for next/image.
    <img src={src} alt={alt} onError={onError} data-testid="photo" />
  ),
}));
const { resetLayers, useOverlayLayer } =
  await import("@/components/app/overlays/layers");
// The camera sheet as a button that "takes" a photo, drawn only while open,
// with the real sheet's history entry.
mock.module("./AddPhoto", () => ({
  AddPhotoModal: ({
    open,
    onClose,
    onCapture,
  }: {
    open: boolean;
    onClose: () => void;
    onCapture: (file: File) => Promise<void>;
  }) => {
    useOverlayLayer(open, onClose);
    return open ? (
      <button
        type="button"
        data-testid="camera"
        onClick={() => void onCapture(new File(["x"], "label.jpg"))}
      />
    ) : null;
  },
}));

/** A history whose Back lands later and brings its own address back. */
const entries: { state: unknown; url: string }[] = [];
const at = (url: string) => {
  entries.length = 0;
  entries.push({ state: null, url: "/lists" }, { state: null, url });
  realReplace(null, "", url);
};
const realReplace = window.history.replaceState.bind(window.history);
const fakeHistory = {
  get state() {
    return entries.at(-1)?.state ?? null;
  },
  pushState(state: unknown, _: string, url?: string) {
    entries.push({ state, url: url ?? entries.at(-1)?.url ?? "/" });
  },
  replaceState(state: unknown, _: string, url?: string) {
    entries[entries.length - 1] = {
      state,
      url: url ?? entries.at(-1)?.url ?? "/",
    };
    if (url !== undefined) realReplace(null, "", url);
  },
  back() {
    setTimeout(() => {
      entries.pop();
      realReplace(null, "", entries.at(-1)?.url ?? "/");
      window.dispatchEvent(new Event("popstate"));
    }, 5);
  },
};
Object.defineProperty(window, "history", {
  value: fakeHistory,
  configurable: true,
});
at("/");

const { act, cloneElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ItemImageWithCaptureClient } =
  await import("./ItemImageWithCaptureClient");

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  // Let the camera's own Back land before the next test's history.
  await new Promise((resolve) => setTimeout(resolve, 20));
  resetLayers();
});

const hero = (
  <ItemImageWithCaptureClient
    url="https://files.test/i.jpg"
    fallback={null}
    name="Barolo"
    itemId="i1"
    itemType="WINE"
    cellarId="c1"
    cellarItemId="b1"
  />
);

describe("a failed hero photo (W2-4)", () => {
  test("loaded: the photo and its Update photo chip, no plate", async () => {
    await act(async () => root.render(hero));
    assert.ok(host.querySelector('[data-testid="photo"]') !== null);
    assert.ok(host.querySelector('[data-slot="update-photo"]') !== null);
    assert.equal(host.querySelector('[data-slot="add-photo-plate"]'), null);
  });

  test("failed: the no-photo plate with Add photo, never a blank tile", async () => {
    await act(async () => root.render(hero));
    const photo = host.querySelector('[data-testid="photo"]');
    assert.ok(photo !== null);
    await act(async () => {
      photo.dispatchEvent(new Event("error"));
    });
    assert.equal(host.querySelector('[data-testid="photo"]'), null);
    const plate = host.querySelector('[data-slot="add-photo-plate"]');
    assert.ok(plate !== null, "a failed photo left the tile blank");
    assert.equal(plate.textContent, "Add photo");
    assert.ok(plate.querySelector("svg") !== null, "the type's glyph");
    // The tap the words promise: the plate is the Add a photo button.
    assert.ok(plate.closest('button[aria-label="Add photo"]') !== null);
  });

  test("a newly saved photo shows after the last one failed (R-16)", async () => {
    await act(async () => root.render(hero));
    await act(async () => {
      host
        .querySelector('[data-testid="photo"]')
        ?.dispatchEvent(new Event("error"));
    });
    assert.equal(host.querySelector('[data-testid="photo"]'), null);
    await act(async () =>
      root.render(cloneElement(hero, { url: "https://files.test/new.jpg" })),
    );
    assert.equal(
      host.querySelector('[data-testid="photo"]')?.getAttribute("src"),
      "https://files.test/new.jpg",
    );
  });

  test("a caller's own fallback still wins", async () => {
    await act(async () =>
      root.render(
        <ItemImageWithCaptureClient
          url={null}
          fallback={<span data-testid="own" />}
          name="Barolo"
          itemId="i1"
          itemType="BEER"
          cellarId="c1"
          cellarItemId="b1"
        />,
      ),
    );
    assert.ok(host.querySelector('[data-testid="own"]') !== null);
    assert.equal(host.querySelector('[data-slot="add-photo-plate"]'), null);
  });
});

describe("?photo=1 and the none page (H5-164, F-106)", () => {
  const plate = (over: { startOpen?: boolean; bottle?: boolean } = {}) => (
    <ItemImageWithCaptureClient
      url={null}
      name="Barolo"
      itemId="i1"
      itemType="WINE"
      cellarId={over.bottle === false ? null : "c1"}
      cellarItemId={over.bottle === false ? null : "b1"}
      startOpen={over.startOpen}
    />
  );

  test("startOpen opens the camera on arrival; without it, only a tap does", async () => {
    await act(async () => root.render(plate()));
    assert.equal(host.querySelector('[data-testid="camera"]'), null);
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(plate({ startOpen: true })));
    assert.ok(
      host.querySelector('[data-testid="camera"]') !== null,
      "?photo=1 did not open the camera",
    );
  });

  test("the first photo takes the plate's place, and its focus goes to Update photo (VD-6)", async () => {
    const page = (saved: boolean) => (
      <main>
        {saved ? (
          <section>{hero}</section>
        ) : (
          <div>{plate({ bottle: false })}</div>
        )}
      </main>
    );
    await act(async () => root.render(page(false)));
    const add = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Add photo"]',
    );
    assert.ok(add !== null);
    await act(async () => {
      add.focus();
      add.click();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="camera"]')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(document.activeElement, add);
    await act(async () => root.render(page(true)));
    assert.equal(
      document.activeElement,
      host.querySelector('[data-slot="update-photo"]'),
    );
  });

  test("no bottle of yours: the photo is the item's public picture, no bottle write", async () => {
    sent.length = 0;
    refreshes = 0;
    await act(async () =>
      root.render(plate({ startOpen: true, bottle: false })),
    );
    const camera = host.querySelector<HTMLButtonElement>(
      '[data-testid="camera"]',
    );
    assert.ok(camera !== null);
    await act(async () => {
      camera.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.deepEqual(
      sent.map((write) => write.op),
      ["AttachItemImage"],
    );
    assert.deepEqual(sent[0]?.vars.input, { fileId: "f1", isPublic: true });
    assert.equal(refreshes, 1);
  });
});

describe("Undo on a display photo (CAPTURE-23)", () => {
  test("puts the photo before it back, then takes the new one off the item", async () => {
    sent.length = 0;
    toasts.length = 0;
    at("/wines/i1?photo=1");
    await act(async () =>
      root.render(
        <ItemImageWithCaptureClient
          url={null}
          name="Barolo"
          itemId="i1"
          itemType="WINE"
          cellarId="c1"
          cellarItemId="b1"
          startOpen
        />,
      ),
    );
    const settle = () =>
      new Promise<void>((resolve) => setTimeout(resolve, 40));
    const urls: unknown[] = [];
    const replace = window.history.replaceState.bind(window.history);
    window.history.replaceState = (data, unused, url) => {
      urls.push(url);
      replace(data, unused, url);
    };
    try {
      await act(async () => {
        host
          .querySelector<HTMLButtonElement>('[data-testid="camera"]')
          ?.click();
        await settle();
      });
      // The camera closes as that act ends; its entry comes off after it.
      await act(settle);
    } finally {
      window.history.replaceState = replace;
    }
    // V2-8: Serwist posts it to the service worker, which can't clone a URL.
    assert.deepEqual(urls, ["http://localhost/wines/i1"]);
    assert.deepEqual(
      toasts.map((toast) => toast.title),
      ["Photo saved"],
    );
    // R-10: the camera's entry is off and the page's own is clean, so one Back
    // leaves the page.
    assert.deepEqual(
      entries.map((entry) => entry.url),
      ["/lists", "http://localhost/wines/i1"],
    );
    assert.equal(entries.at(-1)?.state, null);
    // Undo leaves no photo; `?photo=1` must not open the camera again.
    assert.equal(window.location.search, "");
    sent.length = 0;
    await act(async () => {
      toasts[0]?.undo?.();
      await settle();
    });
    assert.deepEqual(sent, [
      {
        op: "SetCellarItemDisplayImage",
        vars: { cellarId: "c1", cellarItemId: "b1", displayImageId: "img0" },
      },
      {
        op: "DetachItemImage",
        vars: { imageId: "img1", itemId: "i1", type: "WINE" },
      },
    ]);
  });
});

describe("the camera closed while it saves (R-26)", () => {
  const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 40));
  const plate = (
    <ItemImageWithCaptureClient
      url={null}
      name="Barolo"
      itemId="i1"
      itemType="WINE"
      cellarId="c1"
      cellarItemId="b1"
      startOpen
    />
  );
  const camera = () =>
    host.querySelector<HTMLButtonElement>('[data-testid="camera"]');

  test("Back while it says Saving: the photo lands and the address is answered", async () => {
    toasts.length = 0;
    at("/wines/i1?photo=1");
    let land = () => {};
    upload = new Promise((resolve) => {
      land = resolve;
    });
    await act(async () => root.render(plate));
    await act(async () => camera()?.click());
    await act(async () => {
      window.history.back();
      await wait();
    });
    assert.equal(camera(), null);
    // Nothing is saved yet: the link still asks for a photo.
    assert.equal(window.location.search, "?photo=1");
    await act(async () => {
      land();
      await wait();
    });
    upload = undefined;
    assert.deepEqual(
      toasts.map((toast) => toast.title),
      ["Photo saved"],
    );
    assert.equal(window.location.search, "");
    assert.deepEqual(
      entries.map((entry) => entry.url),
      ["/lists", "http://localhost/wines/i1"],
    );
  });

  test("R-45: a sheet open when it lands keeps its entry; the address is answered once it closes", async () => {
    at("/wines/i1?photo=1");
    let land = () => {};
    upload = new Promise((resolve) => {
      land = resolve;
    });
    function Sheet({ open }: { open: boolean }) {
      useOverlayLayer(open, () => {});
      return null;
    }
    const page = (sheet: boolean) =>
      act(async () => {
        root.render(
          <>
            {plate}
            <Sheet open={sheet} />
          </>,
        );
        await wait();
      });
    await page(false);
    await act(async () => camera()?.click());
    await act(async () => {
      window.history.back();
      await wait();
    });
    await page(true);
    await act(async () => {
      land();
      await wait();
    });
    upload = undefined;
    assert.equal(entries.length, 3);
    assert.notEqual(entries.at(-1)?.state, null, "the sheet lost its mark");
    await page(false);
    await act(wait);
    assert.deepEqual(
      entries.map((entry) => entry.url),
      ["/lists", "http://localhost/wines/i1"],
    );
    assert.equal(window.location.search, "");
  });
});
