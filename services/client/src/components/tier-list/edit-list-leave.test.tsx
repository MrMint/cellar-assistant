/** LB49 (R-559): List details as a page is left once, however slow its save. */
import { expect, mock, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/tier-lists/l1/edit" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const moves: string[] = [];
const navigate = {
  push: () => moves.push("push"),
  replace: () => moves.push("replace"),
  back: () => moves.push("back"),
};
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => navigate,
}));
mock.module("@/lib/cache/invalidate-pages", () => ({
  invalidatePages: async () => {},
}));
/** The save's answer. */
let saved = () => {};
mock.module("./lists/ListSheets", () => ({
  ListDetailsForm: ({ onSubmitted }: { onSubmitted: () => void }) => {
    saved = onSubmitted;
    return <form onSubmit={(event) => event.preventDefault()} />;
  },
}));

const { act, Activity } = await import("react");
const { createRoot } = await import("react-dom/client");
const { recordNavigation } = await import("@/components/app/nav-history");
const { EditTierListClient } = await import("./EditTierListClient");

test("saved on it, it goes back; left meanwhile, it doesn't again", async () => {
  for (const path of ["/tier-lists", "/tier-lists/l1", "/tier-lists/l1/edit"])
    recordNavigation(path);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const show = (mode: "visible" | "hidden") =>
    act(async () =>
      root.render(
        <Activity mode={mode}>
          <EditTierListClient tierList={{ id: "l1" } as never} />
        </Activity>,
      ),
    );
  const submit = () =>
    act(async () => host.querySelector("form")?.requestSubmit());
  await show("visible");
  await submit();
  await show("hidden");
  saved();
  expect(moves).toEqual([]);
  await show("visible");
  await submit();
  saved();
  expect(moves).toEqual(["back"]);
  await act(async () => root.unmount());
});
