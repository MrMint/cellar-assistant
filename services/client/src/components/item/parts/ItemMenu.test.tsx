/**
 * R-50: a photo saved from the menu closes only the sheet that started it.
 * The menu is the real one; its sheets are stand-ins that say if they're open.
 */
import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { MenuBottle } from "./ItemMenu";

GlobalRegistrator.register({ url: "http://localhost/item" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import("react");
const { act, useEffect, useRef } = React;
const { createRoot } = await import("react-dom/client");

const said: string[] = [];
const notifyReal = await import("@/components/app/notify");
mock.module("@/components/app/notify", () => ({
  ...notifyReal,
  notify: (words: string) => said.push(words),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, prefetch: () => {} }),
  usePathname: () => "/item",
}));
mock.module("@/components/app/BottomSheet", () => ({
  BottomSheet: ({
    open,
    onClosed,
    children,
  }: {
    open: boolean;
    onClosed?: () => void;
    children: React.ReactNode;
  }) => {
    const was = useRef(open);
    useEffect(() => {
      if (was.current && !open) onClosed?.();
      was.current = open;
    });
    return open ? children : null;
  },
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({
    push: () => {},
    replace: (href: string) => wentTo.push(href),
  }),
}));
const wentTo: string[] = [];
let refreshes = 0;
const pane = await import("./pane-refresh");
mock.module("./pane-refresh", () => ({
  ...pane,
  useRefreshAfterWrite: () => () => {
    refreshes += 1;
  },
  paneQuery: () => async () => null,
}));
const files = await import("@/lib/api/files");
let uploaded: () => void = () => {};
mock.module("@/lib/api/files", () => ({
  ...files,
  uploadFile: () =>
    new Promise<string>((resolve) => {
      uploaded = () => resolve("file-1");
    }),
}));
const urql = await import("urql");
mock.module("urql", () => ({
  ...urql,
  useClient: () => ({}),
  useMutation: () => [
    {},
    async () => ({
      data: { attachItemImage: { __typename: "ItemImage", id: "image-1" } },
    }),
  ],
}));
type Photo = {
  open: boolean;
  onClose: () => void;
  onCapture: (image: File) => Promise<void>;
};
let photo: Photo = {
  open: false,
  onClose: () => {},
  onCapture: async () => {},
};
mock.module("../AddPhoto", () => ({
  AddPhotoModal: (props: Photo) => {
    photo = props;
    return null;
  },
}));
let listOpen = false;
mock.module("@/components/tier-list/AddToTierListModal", () => ({
  AddToTierListModal: ({ open }: { open: boolean }) => {
    listOpen = open;
    return null;
  },
}));
/** What was put into each sheet's own state: gone if the sheet is made anew. */
function Sheet({ name, open }: { name: string; open: boolean }) {
  const [words, setWords] = React.useState("");
  return open ? (
    <input
      aria-label={name}
      value={words}
      onChange={(event) => setWords(event.target.value)}
    />
  ) : null;
}
mock.module("../AddToCellarActions", () => ({
  AddToCellarSheet: ({ open }: { open: boolean }) => (
    <Sheet name="add" open={open} />
  ),
}));
mock.module("../ItemForm", () => ({ ItemEditSheet: () => null }));
mock.module("../ItemShare", () => ({
  ItemShareSheet: ({ open }: { open: boolean }) => (
    <Sheet name="share" open={open} />
  ),
}));
let wide = false;
const widened = new Set<() => void>();
const media = await import("@/hooks/useMediaQuery");
mock.module("@/hooks/useMediaQuery", () => ({
  ...media,
  useMediaQuery: () =>
    React.useSyncExternalStore(
      (tell) => {
        widened.add(tell);
        return () => widened.delete(tell);
      },
      () => wide,
      () => false,
    ),
}));
mock.module("@/components/shell/DesktopHeader", () => ({
  DesktopHeaderContent: ({ actions }: { actions: React.ReactNode }) => (
    <header>{actions}</header>
  ),
}));

const writes = await import("./item-writes");
mock.module("./item-writes", () => ({
  ...writes,
  removeBottle: async () => ({ ok: true, undo: async () => ({ ok: true }) }),
}));

const { ItemMenu } = await import("./ItemMenu");
const { ItemTop } = await import("./ItemTop");

let root: ReturnType<typeof createRoot>;
let container: HTMLElement;
let setOpen: (open: boolean) => void = () => {};
const BOTTLE: MenuBottle = {
  id: "b-1",
  cellarId: "c-1",
  isOwner: true,
  openAt: null,
  emptyAt: null,
  percentageRemaining: 100,
};
function Page({ nextUp = null }: { nextUp?: MenuBottle | null }) {
  const [open, set] = React.useState(false);
  setOpen = set;
  return (
    <ItemMenu
      open={open}
      onOpenChange={set}
      itemId="item-1"
      itemType="WINE"
      itemName="Krug"
      editHref={null}
      addableCellars={[]}
      held={1}
      selected={null}
      nextUp={nextUp}
      myReview={null}
    />
  );
}

const choose = async (label: RegExp) => {
  await act(async () => setOpen(true));
  const row = [...container.querySelectorAll("button")].find((one) =>
    label.test(one.textContent ?? ""),
  );
  if (row === undefined) throw new Error(`no ${label} row`);
  await act(async () => row.click());
};
/** Take a photo; resolves once its save has ended. */
const shoot = () => {
  const saved = photo.onCapture(new File(["x"], "label.jpg"));
  return async () => {
    await act(async () => {
      uploaded();
      await saved;
    });
  };
};

beforeEach(async () => {
  said.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<Page />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

test("a saved photo closes its own sheet", async () => {
  await choose(/photo/i);
  expect(photo.open).toBe(true);
  await shoot()();
  expect(photo.open).toBe(false);
  expect(said).toEqual(["Photo saved to your photos"]);
});

test("R-50: it leaves another sheet, opened while it saved, alone", async () => {
  await choose(/photo/i);
  const ends = shoot();
  await act(async () => photo.onClose());
  await choose(/list/i);
  expect(listOpen).toBe(true);
  await ends();
  expect(listOpen).toBe(true);
  expect(said).toEqual(["Photo saved to your photos"]);
});

test("R-50: and the photo sheet, opened again for a second photo", async () => {
  await choose(/photo/i);
  const ends = shoot();
  await act(async () => photo.onClose());
  await choose(/photo/i);
  await ends();
  expect(photo.open).toBe(true);
});

for (const [where, isPane, expected] of [
  [
    "the item's page goes to the bottle's cellar",
    false,
    ["/cellars/c-1/items"],
  ],
  ["R-462: the pane stays in the list it was opened from", true, []],
] as const) {
  test(`Remove: ${where}`, async () => {
    wentTo.length = 0;
    refreshes = 0;
    const page = <Page nextUp={BOTTLE} />;
    await act(async () =>
      root.render(
        isPane ? (
          <pane.PaneRefreshProvider value={() => {}}>
            {page}
          </pane.PaneRefreshProvider>
        ) : (
          page
        ),
      ),
    );
    await choose(/^Remove/);
    await act(async () => new Promise((done) => setTimeout(done, 50)));
    expect(wentTo).toEqual([...expected]);
    expect(refreshes).toBe(1);
  });
}

const turn = (to: boolean) =>
  act(async () => {
    wide = to;
    for (const tell of widened) tell();
  });
const press = (name: RegExp) =>
  act(async () => {
    const found = [...document.querySelectorAll("button")].find((one) =>
      name.test(one.getAttribute("aria-label") ?? one.textContent ?? ""),
    );
    if (found === undefined) throw new Error(`no ${name}`);
    found.click();
  });

for (const from of ["phone", "desktop"] as const) {
  test(`R-274: a sheet from More stays, with its text, as the bar changes (${from})`, async () => {
    wide = from === "desktop";
    await act(async () =>
      root.render(
        <ItemTop
          parent="/cellars/c-1"
          itemId="item-1"
          itemType="WINE"
          itemName="Krug"
          editHref={null}
          addableCellars={[{ id: "c-1", name: "Garage" }]}
          held={1}
          selected={null}
          myReview={null}
        />,
      ),
    );
    for (const [row, name] of [
      [/^Share$/, "share"],
      [/^Add another/, "add"],
    ] as const) {
      await press(/^More/);
      await press(row);
      const field = () =>
        document.querySelector<HTMLInputElement>(`input[aria-label=${name}]`);
      await act(async () => {
        const input = field();
        if (input === null) throw new Error(`no ${name} sheet`);
        Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(input),
          "value",
        )?.set?.call(input, "Two");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await turn(from === "phone");
      expect(field()?.value).toBe("Two");
      await turn(from === "desktop");
      expect(field()?.value).toBe("Two");
    }
    await press(/^More/);
    await press(/private photo/);
    await turn(from === "phone");
    expect(photo.open).toBe(true);
    wide = false;
  });
}

test("R-543: without keys the desktop menu draws none", async () => {
  wide = true;
  await act(async () =>
    root.render(
      <ItemMenu
        open
        onOpenChange={() => {}}
        itemId="item-1"
        itemType="WINE"
        itemName="Krug"
        editHref={null}
        addableCellars={[{ id: "c-1", name: "Garage" }]}
        held={1}
        selected={null}
        myReview={null}
        trigger={<button type="button">More</button>}
        keys={false}
      />,
    ),
  );
  const menu = document.querySelector('[role="menu"]');
  expect(menu).not.toBeNull();
  expect(menu?.querySelector("kbd, [data-slot=kbd]")).toBeNull();
  wide = false;
});

test("R-543: over a pane, the open menu's keys are its own", async () => {
  wide = true;
  const reached: string[] = [];
  await act(async () =>
    root.render(
      // biome-ignore lint/a11y/noStaticElementInteractions: the app element.
      <div onKeyDown={(event) => reached.push(event.key)}>
        <ItemMenu
          open
          onOpenChange={() => {}}
          itemId="item-1"
          itemType="WINE"
          itemName="Krug"
          editHref={null}
          addableCellars={[{ id: "c-1", name: "Garage" }]}
          held={1}
          selected={null}
          myReview={null}
          trigger={<button type="button">More</button>}
          keys={false}
        />
      </div>,
    ),
  );
  const lines = [
    ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
  ];
  const type = (key: string) =>
    act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    });
  lines[0]?.focus();
  await type("ArrowDown");
  expect(document.activeElement === lines[1]).toBe(true);
  await type("ArrowUp");
  await type("ArrowUp");
  expect(document.activeElement === lines.at(-1)).toBe(true);
  await type("h");
  expect(reached).toEqual([]);
  wide = false;
});

test("R-498: every line of the desktop More menu leads with its icon", async () => {
  wide = true;
  await act(async () =>
    root.render(
      <ItemTop
        parent="/cellars/c-1"
        itemId="item-1"
        itemType="WINE"
        itemName="Krug"
        editHref={null}
        addableCellars={[{ id: "c-1", name: "Garage" }]}
        held={1}
        selected={null}
        myReview={null}
      />,
    ),
  );
  await press(/^More/);
  const lines = [...document.querySelectorAll('[role="menuitem"]')];
  expect(lines.length).toBeGreaterThan(2);
  for (const line of lines) {
    expect(line.firstElementChild?.tagName.toLowerCase()).toBe("svg");
    expect(line.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
  }
  wide = false;
});
